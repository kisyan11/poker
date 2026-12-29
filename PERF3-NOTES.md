# 第三批移动端性能优化说明（累积版：第一+二+三批）

本包可直接覆盖部署，不必先装前两批。前两批说明见同目录 `PERF-NOTES.md`、`PERF2-NOTES.md`。
本批三项：**SSE 推送替代轮询、操作乐观更新、时钟隔离**。
前提确认：`web/` 即前端全部文件，主应用为压缩 bundle，手写模块未打包——本批实现 =
服务端新端点 + 新手写模块 `web/live-sync.js` + live-table/table-ui 改造 + bundle 定点补丁。
未运行仓库任何代码，只做文本编辑与静态审计；上线前请本地启动后手机实测（清单见文末）。
不改游戏逻辑、不改 `bot.mjs`、无数据格式变化。

## 改动文件清单（共 11 个，相对路径与项目一致）

| 文件 | 本批改动一句话 |
|---|---|
| `server.mjs` | 新增 `GET /events` SSE 信号端点（纯新增 281 行，0 删除） |
| `web/live-sync.js` | **新增**：SSE 客户端模块 `window.RiverSync`（连接/退避/降级） |
| `web/assets/index-6bJcRSRA.js` | bundle 定点补丁 6 处（轮询钩子/时钟/清理）+ table-ui 版本号 v34 |
| `web/index.html` | bundle 前引入 live-sync.js?v=1；版本号 bump（bundle ?table=40、live-table.css v21） |
| `web/live-table.js` | 乐观更新状态机 + 时钟收窄（秒数退出 memo 分桶、环 rAF 覆盖操作区） |
| `web/table-ui.js` | Center 拆分 memo；live-table 引用 v30 |
| `web/live-table.css` | 乐观呈现样式 +3 行 |
| `web/table.css` / `web/game-audio.js` / `web/art/table-faces.webp` | 前两批成果，无本批改动 |
| `PERF-NOTES.md` / `PERF2-NOTES.md` | 前两批说明 |

## 架构：SSE 数据流

```
服务端 commit（人类命令/beat 自动动作/登录登出，统一经 recordTag 钩子）
  → 域标签相关性判断（复用第二批 tagRelevant，view 以 crowd 房间为准）
  → 40ms 防抖合并 → 向相关连接推 event: sync / data: {"revision":N}（纯信号，无业务数据）
客户端 live-sync.js 收到信号（30ms 防抖、sync 中合并待补）
  → 调用 bundle 原有 ne("sync") 拉快照（瘦身/相关性短路/gzip/响应序保护全部复用）
  → 整包替换状态（与轮询时代完全一致）
兜底：SSE 正常时轮询拉长到 10 秒（心跳+对账）；SSE 断开立即恢复原 syncDelay 快速轮询
```

选信号模式而非推快照的理由：复用全部现有数据通路与安全边界（信号不含任何私密信息，
个性化快照仍由 sync 按用户构建）、服务端不为每个连接构建快照、gzip 与瘦身不浪费；
代价是多一次往返（局域网/同城约几十 ms），换可靠性。

## 1. SSE 服务端（server.mjs）

- 端点 `GET /events?view=<6位房间id或空>&tab=<tab id>`，cookie 鉴权复用 session 校验，
  Origin 同源校验同 /api，非 GET 405；无权/不存在房间一律按大厅 view 建连（不泄露存在性）。
- 响应头 `text/event-stream`、`Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`；
  连接即发 `retry: 3000` + 一条 sync 信号补断线缺口；20 秒 `:ping` 心跳。
- 触发：4 处 commit 成功后统一经 `recordTag` → `sseNotify(tag)`；commit 回滚时全员推信号
  强制校准（客户端勿用 revision `>` 判断，须无条件 sync 或 `!==`）。
- 相关性：复用第二批域标签，判定异常/未知 kind 一律判相关（宁可多发）；session 失效的
  连接推信号后关闭（登出/找回/切换立即感知）；操作者本人也收（sync 短路约 30B，换响应丢失自愈）。
- 参数：防抖 40ms 全局窗口；背压 write 返回 false 只留 1 条待发、drain 补发；
  全局连接上限 2000（超 503）、单用户 8（超 429，不踢旧防重连风暴）、同 session+tab 只留最新；
  单连接寿命 30 分钟到期重连重验；1 秒 tick（有连接才跑）刷新 crowd 在线状态与 sess.seen，
  并补发 delayHole 看牌等无 commit 的时间型转换（每手一次）。
- 降级/kill switch：环境变量 `RIVER_SSE=0` 重启即关端点（503），客户端自动回退轮询；
  端点/通知/tick 全 try/catch 隔离，异常不影响 /api 与静态服务；shutdown 先关全部连接。
- 服务端可先于客户端上线（无人连则行为同第二批）；多实例部署不适用（内存注册表）。

## 2. SSE 客户端（live-sync.js + bundle 钩子）

- `window.RiverSync`：`tick/connect/disconnect/isConnected/delay/status`。
  退避重连 1s→30s ±25% 抖动；连续 6 次未 open 成功暂停 3 分钟（旧服务端 404 防空转，
  主动 close 阻止浏览器原生重连）；hidden 断开/visible 重连；hashchange 立即按新 view 重建；
  open 后补一次 sync 覆盖断线期变化；「连上即断」(<5s) 计入失败退避。
- bundle 补丁 6 处（每处原串唯一出现已验证，全部带 `window.RiverSync?.` 存在性检查，
  模块缺失/加载失败时逐字回退原轮询）：
  P1 轮询入口上报 view/tab/触发回调（信号 sync 与轮询共用防重入，忙时返回 false 供重试；
  信号 sync 不带 full、不递增强制全量计数）；P2/P3 防重入所有权修正（原 finally 无条件
  清标记会被信号路径误清导致并发）；P4 调度间隔钩子（SSE 正常 10 秒兜底，断开恢复原
  syncDelay/1800/3800）；P5 根时钟 hidden 跳过 tick；P6 effect 清理断开 SSE。
  另 table-ui.js?v=33→34 版本号。原串/新串明细见整合前 NOTES-client.md（要点已录于此，
  日后有前端源码时按此清单同步：轮询入口 tick 上报、调度 delay 钩子、时钟 hidden 跳过、
  清理 disconnect、防重入所有权）。
- kill switch：浏览器控制台 `localStorage.riverSse='off'` 后刷新，完全禁用 SSE 回退纯轮询；
  删除该键恢复。排查问题时先试这个。
- 部署耦合：客户端须与新服务端配套；客户端先行部署走 404 降级（暂停重连），无功能损失。
  注意：强制全量在 SSE 正常时牌桌约 25 分钟一次，依赖服务端「距上次全量 ≥4 秒必全量」
  规则（第二批），若日后改掉该规则须同步评估。HTTP/1.1 多标签页连接数靠 hidden 自动断开缓解。

## 3. 操作乐观更新（live-table.js）

审计修正了两个前提：Live 与 LiveActions 是兄弟组件（改用工厂闭包共享 store，接口不变）；
act() 不返回 Promise（失败靠 busy 边沿感知）；prefs.confirm 会拦截 allin/可过牌 fold 先弹框。

- 触发：fold/check/call/raise 预设/allin 点击同步写 intent（在 act 之前）→ 按钮区立即换
  禁用「已行动」按钮、hero 头像+动作标签出现、倒计时消失、lt-bet/lt-stack/底池预增。
  confirm 路径只登记 pendingIntent，确认后由 busy 上升边沿补完整 intent；键盘 F/C、预行动
  自动触发、加注滑杆确认由 busy 上升补 generic intent（只隐藏按钮+已行动，不猜 kind/金额——
  滑杆金额在 bundle 组件内拿不到，是本项的降级点）。
- 金额语义与服务端 choices/action/pay 逐行核对：call 增量=choices.call；raise amount 为
  本轮总额，增量=amount−bet；allin 增量=stack；fold/check 为 0。pot 与 hero bet 同增，
  lt-collected 天然不变。标签/样式与真实一致（不加透明度），确认时数值相等无闪烁。
- 确认/回滚：失效键 hand.id|street|moves.length + turn===me + !end，渲染期判无效以服务端
  为准；busy 下降且失效键未变 = 拒绝/网络失败，立即回滚恢复按钮（toast 沿用 bundle 既有）；
  3 秒无确认自动回滚，迟到确认后重点击会被服务端 index 校验拒绝，不重复下注。
  重复点击三重防护；queued 预行动逻辑未动；extend 未接入（有确认框）。
- 音效不提前播，仍由 moves 增长 effect 在确认时播一次，避免重复与失败播错。
- memo 协调：seatPropsEqual 新增 opt 身份比较，intent 只传 hero 座，穿透 memo 刷新 hero，
  其他座位命中不受影响。

## 4. 时钟隔离（live-table/table-ui + bundle P5）

- bundle 根时钟：document.hidden 时跳过 tick（now 消费者逐项审计全为显示/倒计时，
  通知不靠 now）；「仅倒计时 UI 时 tick」bundle 内不可确证，留待源码。
- active 座秒数/环颜色退出 memo 分桶：秒数与环由 Live rAF 50ms 直写 DOM，active 座
  不再被每秒 tick 拖动重渲染；rAF 绘制补上操作区容器，弃牌按钮 conic 环变平滑。
- table-ui Center 拆 CenterView（不订阅 context）+ memo 字段比较：品牌/底池/房间信息
  不再每秒陪跑，内部 Clock 仍订阅 now 照常每秒更新。
- 做不到的：Avatar 内部 useRoom、memo 挡不住，手写侧复制头像表会漂移，需 bundle 源码
  拆 context（me/now 分开）才能消除；Live/Tools 本体每秒重渲染无收益不做。

## 预期收益（估算）

- 空转请求：牌桌等待时轮询约 5 次/秒 → SSE 正常时 0.1 次/秒兜底 + 变化时信号触发；
  大厅 1800ms 轮询 → 10 秒兜底。他人/bot 动作可见延迟：轮询相位 0–200ms → 约 40ms 防抖
  + 一次 sync 往返。
- 操作感知延迟：点击到画面反馈从「等 POST+全量快照」降为 0ms 本地呈现（滑杆/键盘路径
  为按钮即时隐藏）；服务端确认仍走原通路。
- 每秒 tick 重渲染：active 座、Center 不再陪跑；残留 Avatar 小节点与 Live/Tools 本体。

## 风险与回滚

- 风险最高：SSE 相关性漏判（最坏延迟到 10 秒兜底 sync，不会永久陈旧；弱相关变化如他人
  离座本需 30 秒判定）；代理缓冲 SSE（已设 X-Accel-Buffering: no，自建反代需确认不缓冲
  text/event-stream）；乐观更新 generic 路径无标签预测、confirm 取消后 30 秒内键盘行动
  可能误用 pending 标签（快照纠正）。
- 快速止血：服务端 `RIVER_SSE=0` 重启关 SSE；或客户端 localStorage kill switch。
- 整体回滚到第二批：换回 poker-perf2 对应文件并重启（无数据格式变化）；live-sync.js
  可留置不删（index.html 换回后不引用）。乐观更新单独回滚：换回第二批 live-table.js
  并把 table-ui 中引用改回 v29（或保留 v30 请求旧内容无害）。

## 手机实测清单

1. 牌桌：他人/bot 动作是否近实时出现；自己点击 fold/call/raise/allin 是否瞬间有反馈、
   筹码与底池数字是否正确、确认后无闪烁；故意断网点击 → 3 秒内回滚、按钮恢复、toast 正常。
2. 键盘 F/C、预行动、加注滑杆、confirm 确认框（allin/可过牌 fold）各走一遍。
3. 切后台 1 分钟回前台：立即同步、倒计时正确、无重复音效；锁屏解锁同理。
4. 进出房间/切大厅：数据立即刷新不陈旧；多标签页开两桌互不干扰；旁观者视角。
5. 断网 30 秒恢复：自动重连、状态对账正确；服务端重启后客户端自愈。
6. kill switch：localStorage.riverSse='off' 刷新后回退轮询且功能正常；服务端 RIVER_SSE=0 同理。
7. 倒计时环/秒数平滑、下一手倒计时、亮牌 reveal 时序、聊天/表情/音效无回归。
8. 长时间挂机（>30 分钟连接寿命到期重连）无异常；多桌同时活跃时动画流畅度。
