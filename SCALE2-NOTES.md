# 第二阶段扩容：快照缓存（perf18）

基线 perf17（含第一阶段落库增量）。只改 `server.mjs`，不改前端协议/字段、
玩法、bot、admin。快照内容与 perf17 逐字段一致（顺序相同）。

## 背景

压测（`poker-loadtest/LOADTEST-REPORT.md`，perf16）瓶颈 #2 是快照逐人重建：
500 人档 312 sync/s、短路命中仅约 22%，其余每份从零构建（房间过滤、俱乐部
消息过滤、people、online 扫描 crowd、牌桌 scores/chat/hand）+ JSON 序列化。

## 设计

公共部分缓存为 **JSON 字符串片段**，拼装时字符串拼接，避免重复
`JSON.stringify` 大对象；私有部分逐人现算：

- **牌桌共享片段**（按房间版本缓存，同桌 8-9 人只构建一次）：infoRoom 共享
  前缀、座位、申请列表（管理员版）、战绩 scores、聊天（按拉黑名单哈希区分）、
  保险报价、牌局骨架（公共牌/moves/pots/players 公开版/保险汇总与日志）。
- **大厅**：infoRoom 共享前缀按房间版本缓存，大厅列表逐房拼片段；
  joined/net/hands/watching 逐人追加。
- **俱乐部**：整段按（俱乐部版本、管理员身份、牌桌/大厅截断、拉黑哈希）缓存。
- **people**：profile 片段按用户版本缓存后拼接。
- **me**：按用户版本缓存（牌桌截断版/大厅完整版分开）。
- **presence/online**：crowd 一次扫描建房间索引，500ms TTL（away/watching/
  online 陈旧 ≤500ms，与既有 sync 短路 4 秒陈旧兜底同量级）；online 片段按
  可见集版本 + 500ms 时间桶缓存。
- **gzip**：仍走异步压缩（线程池），未做压缩缓存——片段拼接已消除主要
  序列化成本，压缩缓存收益/风险比低。

### 串人防护（红线）

以下永远逐人计算、绝不进共享缓存：自己底牌/bestCards/currentRank/nameOfHand
（牌局骨架以 viewer="" 构建，所有人底牌按公开规则 show/revealed 下发，
拼装时仅替换本人那一条）、choices、runout.canChoose、hiddenBoard、peeked、
table.admin、me、joined/net/hands、非管理员的申请列表。
保险报价对象与 perf17 行为一致（同桌可见报价、仅买家可操作，服务端
`insure()` 校验买家身份）。

### 失效策略

版本计数器由 `recordTag` 域标签驱动：room/beat  bump 房间版本 + 相关用户
版本；club bump 俱乐部版本（clubTalk 只 bump 俱乐部版本，非 talk 另 bump
俱乐部代际、该会各桌、全体成员）；account bump 操作者/目标用户与社交版本，
profile（改昵称/头像）因名字嵌在历史消息片段里直接全清片段缓存；
create bump 大厅版本；auth/self bump 本人；未知标签全清；commit 回滚全清。
chat/show 类只 bump 房间版本，不误伤其他人的 me/大厅缓存。

缓存上限：片段 6000 条 / 约 48MB（LRU 淘汰），牌局骨架 1024 条。
拼装异常自动回退 perf17 逐人构建并打日志（`[snap-cache] fallback`）。

开关：`RIVER_SNAP_CACHE=0` 关闭（回退现行为）；`RIVER_SNAP_LOG=1`
每 10 秒打印快照数/片段命中率/缓存占用/回退次数。

## 验证（隔离实例）

- 功能回归：4 人建房/入座/开局/行动/聊天/大厅列表正常。
- 串人测试：同桌 4 账号各自底牌可见、他人底牌全隐藏、choices 仅行动者、
  me/admin/peeked 正确；缓存命中路径（二次 sync）同样。
- 保险报价：单挑全下触发报价（3 outs），非买家 `insure` 被拒、买家报价
  二次 sync 稳定、报价期间无 choices、买家拒绝正常。
- 等价性：同一数据库、暂停牌局后，缓存开/关两实例 4 账号快照深比较一致
  （除 time/revision/online/away/watching 等时间驱动字段）。

## 复测（牌桌场景，75 秒/档，同机压测限制同压测报告）

perf18 = 第一阶段落库增量 + 本阶段快照缓存；对比基线为 perf16 报告数字。
判定线 act p95 < 500ms 且错误率 < 1%。

| 人数 | setup perf16→perf18 | act p95 perf16→perf18 | sync p95 | 错误率 | 服务端 CPU | 完成手数 |
|---:|---:|---:|---:|---:|---:|---:|
| 500 | 15.7s → 3.1s | 721ms → 36ms | 17ms | 0% | 28% | 64 |
| 1000 | 148s → 4.1s | 6259ms → 62ms | 35ms | 0% | 51% | 146 |
| 1500 | 397s → 6.7s | 4723ms → 235ms | 188ms | 0% | 78% | 189 |
| 2000 | 293s → 14.8s | 14275ms → 1533ms | 1484ms | 0% | 81% | 131 |

新拐点估计：同机（约 1.5 核、客户端同机）**1500 人健康、2000 人超线**
（act p95 1.5 秒，但错误率 0、牌局正常推进，不再崩坏）；独占多核服务器
预计可负载 2000 人打牌。2000 档剩余瓶颈是单进程事件循环串行处理
（约 983 sync/s + 84 act/s 的请求处理、SSE 相关性扫描、gzip），
第三阶段多进程分片可继续抬升。SSE 上限仍正好 2000，无余量。

原始数据：`poker-loadtest/results/table-perf18.json`、
`table-perf18-1500.json`。

## 部署

停服务端 → 备份数据库（`data/game.sqlite` 含 -wal/-shm，惯例）→
平铺包覆盖根目录 → 重启。无数据迁移，前端无需刷新（协议不变）。

## 回滚

换回 perf17 的 `server.mjs` 重启即可（无数据格式变化）。
或不换文件：`RIVER_SNAP_CACHE=0` 启动即回退逐人构建。

## 实测清单

- 登录/大厅房间列表/进桌/打牌/聊天/保险报价与购买；
- 同桌两人互看底牌不可见、行动按钮只出现在行动者；
- 改昵称后俱乐部/牌桌聊天里名字更新；
- `RIVER_SNAP_LOG=1` 看命中率（牌桌活跃时应显著 >50%）与 fallbacks=0；
- 高峰期操作延迟与 perf17 对比。
