# 第一阶段扩容：落库增量（perf17）

## 改了什么
- 状态拆行持久化：新表 `entities(kind,id,owner,value)` 存 user/room/club/message/session/recent，
  `meta(key,value)` 存 revision/insuranceConfig/adminAudit/insuranceDebtStats 等其余顶层键；
  `hands` 表不变。原有 `PRAGMA journal_mode=WAL; synchronous=NORMAL` 保留。
- 每次 commit 只写脏实体超集，不再把整个状态 JSON.stringify 写 app 单行：
  - 房间命令/beat：该房 + 战绩/座位/房主/操作者/目标用户；
  - 俱乐部命令：该会 + 全体成员（退出/移除另含俱乐部各房）；
  - 账号命令：操作者+目标（profile 另含其座位/战绩各房，dm 另含私聊，改密/撤销另清其他会话）；
  - 登录/登出：用户+会话行（找回密码清该用户全部旧会话）；
  - 后台：对应用户/房间 + adminAudit/insuranceConfig/insuranceDebtStats meta；
  - 无 scope 的 commit 一律全量写兜底（宁可慢不可丢）。
- 删除实体删行（俱乐部解散、会话失效/撤销/禁用清会话）。
- 多行写与业务变更在同一 SQLite 事务内，原子性不变。
- 分片 checkpoint：每 2 秒轮写 400 个实体，兜底 scope 漏圈与 commit 外惰性变更
  （如 sess.seen）；2000 用户+250 房间约 12 秒轮完一遍。正常关机全量写一遍。
- `RIVER_PERSIST_LOG=1` 启动可打印每次落库实体数/字节/耗时，便于线上核对。

## 丢失窗口（与 perf16 相同，未放宽）
- 人类操作与后台操作（含带入/离桌退款/结算/调分/欠款清偿核销）仍**同步落盘**后才返回，
  已确认的资金变动不进合并窗口，崩溃不丢。
- beat 自动动作（发牌/bot/超时/自动结算）沿用 200ms 合并窗口，崩溃最多回滚最近 200ms
  的自动动作并重演，与旧版语义一致。
- checkpoint 只是兜底补写，不承载已确认操作。

## 迁移与回滚
- 部署：停服务端 → **备份 data/game.sqlite（及 -wal/-shm）** → 平铺包覆盖根目录 → 重启。
  首次启动自动把旧 app 单行拆分迁移到 entities/meta，日志打印
  `[persist] 已迁移到增量落库`；app 行保留为迁移时点快照，不再更新。
  迁移失败自动回退旧全量写路径（日志报错），数据不丢，但也没有增量收益。
- 回滚旧版：旧版只读 app 行，直接换回会回到迁移时点数据。正确顺序：
  停服务端 → 备份库 → 在项目根目录运行 `node export-legacy.mjs`
  （把 entities/meta 导回 app 行）→ 换回 perf16 server.mjs → 启动。
  导出脚本会清空 entities/meta，旧版忽略这两张表；再升级 perf17 会以 app 行为准重新迁移。

## 验证（隔离实例实测）
- perf16 建库（注册/建房/带入/开局）→ perf17 启动自动迁移，会话/用户/房间完整；
- 后台调分、保险欠款清偿（预置欠款 133 全额清偿）正常；
- 改昵称后立即 kill -9，重启数据在（同步 commit）；欠款清偿与累计统计重启后一致；
- export-legacy 后 perf16 能读回最新数据（昵称等）；
- node --check 通过。
- 落库量对比（合成状态：2002 用户含账单/通知、251 房间含聊天/战绩）：
  旧版单次操作全量写 **10.7 MB**；新版房间命令写 13 个实体 **约 45 KB、0.5ms**，
  约 1/238。状态越大差距越大；单次落库成本从随总规模增长变为只随本桌规模增长。

## 实测清单（部署后）
1. 启动日志出现迁移提示；登录、进房、打牌、结算正常。
2. 带入/离桌/后台调分/欠款清偿后重启服务端，金额一致。
3. `RIVER_PERSIST_LOG=1` 观察单次操作 entities/bytes 是否为几十 KB 量级。
4. 保险报价/购买、admin/insurance 页面行为不变。
