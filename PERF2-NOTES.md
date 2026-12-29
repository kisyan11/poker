# 第二批结构性移动端性能优化说明（累积版）

本包 = 第一批 + 第二批，可直接覆盖部署，不必先装第一批。第一批说明见同目录 `PERF-NOTES.md`。
针对症状：移动端动画卡顿、操作响应慢。本批不改游戏逻辑、不改 `bot.mjs`。
未运行仓库任何代码，只做文本编辑与静态分析；上线前请本地启动后手机实测（清单见文末各节）。

## 改动文件清单（共 9 个，相对路径与项目一致）

| 文件 | 改动一句话 |
|---|---|
| `server.mjs` | 快照瘦身（牌桌 view 截断）+ revision 相关性短路 + beat 落库节流（另含第一批静态 gzip/异步压缩） |
| `web/live-table.js` | Seat/Card/Chip memo（拆 context 传 props + 自定义比较），含第一批音效 effect/环节流 |
| `web/table.css` | 表情精灵图改 WebP 引用，含第一批触屏去滤镜/will-change |
| `web/art/table-faces.webp` | 新增：表情精灵图 WebP（187KB→47KB） |
| `web/assets/index-6bJcRSRA.js` | bundle 定点替换：第一批 2 处 + table-ui 版本号 v32→v33 |
| `web/index.html` | 版本号 bump（bundle ?table=39、table.css ?v=19 等） |
| `web/table-ui.js` | bump live-table.js 版本号 v28→v29 |
| `web/game-audio.js` | 第一批：核心音效预加载、语音按需 |
| `web/live-table.css` | 第一批：触屏去 drop-shadow |

## 第二批逐项结论

1. **快照瘦身（实施）**：仅牌桌 view、只截断不删字段——rooms 只留本桌、俱乐部 messages 最近 20 条、table.chat 最近 30 条（保留开场白）、me.ledger/notices 最近 30 条；大厅全量不变。典型场景快照原始体积估算 100KB→38KB（-62%），重载语音场景约 7.4MB→1.5MB。唯一功能回退：牌桌聊天抽屉只能回看最近 30 条（服务端仍存 100 条，N 可调）。
2. **revision 相关性（实施，保守版）**：每次 commit 打域标签，sync 时无相关变化 + view 未切换 + 距上次全量 <4 秒才短路回 `{ok,time}`，协议不变。误判最坏陈旧约 4 秒+一次轮询，不会永久 stale；本桌/本人相关变化立即下发。他桌活跃、本桌等待时全量份数约降 75%。代价：安静场景强制全量由约 30 秒一次变为 4 秒一次（换取时间型状态不陈旧）。
3. **落库节流（实施，仅 beat）**：beat 自动动作写盘合并到 200ms 窗口；人类命令/登录/登出仍同步写盘并顺带 flush，shutdown 先 flush。崩溃最多重演最近 200ms 的 beat 动作（积分/通知不重复）。全量合并因已确认人类操作可能被崩溃丢弃而否决。
4. **牌桌 memo（实施）**：Seat 本体不再读 context，me/now 改 props 传入后 memo + 自定义比较（seat/player 全字段、room/hand/me 实际用到的派生值、now 分桶）；Card/Chip/Ring/FaceCard memo。无变化同步轮次 0 个 Seat/Card 重渲染，now tick 只有行动中座位渲染。残留：Avatar 组件内部仍订阅 context（bundle 内），头像小节点仍随 context 重渲染，需源码消除。
5. **资源瘦身（实施+建议）**：table-faces.png→WebP 省 140KB 运行时流量。`web/assets/emoji/` 112 张 PNG（2.51MB）全仓零引用，实际表情走精灵图——**建议整目录删除**（确认仓外无直链后），本包不含其 WebP 版（转码后 658KB，如需保留素材可再提供）。开发残留 menu-font-options.png 等 450KB 零引用建议删。sounds 死文件约 380KB 建议清理（清单见资源节）。

## 部署步骤

1. 9 个文件按相对路径覆盖（`web/art/table-faces.webp` 为新增），重启服务端，玩家刷新即生效（版本号已 bump）。
2. 旧 `web/art/table-faces.png` 建议保留一个版本周期再删（防旧缓存页面引用）。
3. 可选清理（人工确认后）：删 `web/assets/emoji/` 整目录、menu-font-* 残留、sounds 死文件。
4. 以后改带 `?v=`/`?table=` 的文件必须 bump 版本号。

## 回滚

- 整体回滚：换回原版对应文件并重启。注意耦合：revision 相关性的 view 切换强制全量是快照瘦身的安全网，**回滚 revision 必须连快照瘦身一起回滚**（都在 server.mjs，整文件换回第一批版或原版即可）；落库节流可一行独立停用（beat 处去掉 `true`，见服务端节）。
- live-table.js 可单独换回第一批版（版本号引用 v29 请求旧内容无害）。

## 需同步到前端源码的 bundle 补丁清单

| 原串 | 新串 | 说明 |
|---|---|---|
| `full:R++%(ge==="room"?6:5)===0` | `full:R++%(ge==="room"?150:17)===0` | 强制全量频率（第一批） |
| `setInterval(()=>E(Date.now()+pe.current),500)` | `setInterval(()=>E(Date.now()+pe.current),1000)` | 根时钟间隔（第一批） |
| `table-ui.js?v=31` | `table-ui.js?v=33` | 版本号（两批累计） |

## 需前端源码才能做的下一批（方案概要）

1. **SSE 推送替代轮询**：服务端新增 `GET /events`（cookie 鉴权），commit 后按域标签（本批已打好 room/club/account 标签）向相关 session 推 `{revision, domains}` 或直接推瘦身快照；前端 EventSource 收到后按需 sync 一次或直接 setState。保留轮询作断线兜底（30 秒）。收益：动作可见延迟从 120–200ms 轮询降到近实时，空闲零请求。注意移动浏览器后台断连与重连退避。
2. **乐观更新**：act() 点击后先本地预测（自己座位显示已行动/筹码变动、按钮禁用），服务端响应快照到达后整包对齐，失败回滚并 toast。需 act 闭包与状态管理源码；服务端已有 nonce 幂等，预测与确认可按 nonce 对账。
3. **时钟隔离**：根组件 now state 拆到独立小组件/context，只有倒计时/下一手/亮牌窗口订阅；其余组件不随每秒 tick 重渲染。Avatar 等 bundle 组件同理拆 context（me/now 分开）。
4. **快照增量协议**：sync 带上次 revision，服务端只下发变化域（table/me/clubs 分开版本号），前端 merge 而非整包替换。需前后端一起改，是根治全量解析的方案；本批域标签可复用为分域版本号基础。
5. **聊天历史分页接口**：`cmd:"chatHistory"` 按 room/club + before 游标拉更早消息，配合本批截断，恢复聊天抽屉无限回看。

---

以下为三条线的详细审计与改动说明（服务端 / live-table memo / 资源）。

# 第二批移动端性能优化 · 服务端部分说明

基线：`~/workspace/poker-perf/server.mjs`（第一批成果）。本批只改 `server.mjs` 一个文件，
成果为同目录 `server.mjs`。三项全部实施，但每项都按保守口径收窄（见各节「改了什么/为何收窄」）。
未运行仓库任何代码，只做文本编辑与静态分析（grep/python 构造估算）；括号平衡粗检通过，
原文件 CRLF 换行风格保持（2661 行全 CRLF）。上线前请本地实测（文末清单）。

总览：

| 项 | 结论 | 一句话 |
|---|---|---|
| 1 快照瘦身 | 实施 | 牌桌 view 只截断长度不删字段：rooms 只留本桌、俱乐部 messages 最近 20 条、table.chat 最近 30 条（保留开场白）、me.ledger/notices 最近 30 条 |
| 2 revision 相关性 | 实施（保守版） | 每次 commit 打域标签；sync 时无相关变化且距上次全量 <4 秒、view 未切换则回 `{ok,time}`；误判最坏陈旧约 4 秒+一次轮询，不会永久 stale |
| 3 落库节流 | 实施（仅 beat） | beat 自动动作的写盘合并到 200ms 固定窗口；人类命令/登录/登出仍同步写盘并顺带刷掉待写状态；崩溃最多重演最近 200ms 的 beat 动作 |

三项的共同前提（审计确证）：前端 bundle 每次请求都带 `view`（牌桌页为房间 id，其余为 `""`），
服务端据此知道客户端在牌桌还是大厅；客户端整包替换状态（`K.current=Ne, o(Ne)`），
且 sync 短路时不更新任何状态——所以瘦身快照若在切页后不刷新，会一直停留在截断数据上。
本批在服务端按 tab（`crowd` 的 `token.tab` 条目，tab id 为每标签页随机 UUID）记录
上次下发快照的 view，**view 一切换就强制全量**，这是第 1 项能安全截断的关键。

---

## 1. 快照瘦身

### 审计结论

`snapshot()` 下发：`me`（`publicMe` 全量用户对象）、`rooms`（`infoRoom` 列表）、`clubs`
（成员俱乐部的完整对象）、`people`（profile 列表）、`table`（`table()`，含 seats/scores/
hand/chat/requests/watchers）、`online`、`revision/time/day/inviteOrigin/snippets:[]`。

各字段的服务端上限与前端实际用法（grep bundle + table-ui.js/live-table.js/rebuy.js）：

| 字段 | 服务端上限/增长 | 前端用法（确证） | 牌桌 view 是否渲染 |
|---|---|---|---|
| `rooms[]`（含完整 `rules` 41 键，单条约 960B） | 房间从不删除，`listed` 或有 scores 的全部下发，无上限 | `.rooms` 仅出现在 home/clubs/club/career/record/replay/gifts/history 组件 | 否 |
| `clubs[].messages` | `addMessage` 上限 100 条/俱乐部；语音一条 audio 上限 22 万字符，12 秒语音 base64 约 64KB | `.messages` 仅俱乐部页聊天抽屉 `Fo({lines:i.messages})`；无未读计数依赖它（未读是 `me.notices.some(n=>!n.read)`） | 否 |
| `table.chat` | 上限 100 条，含语音同上 | 聊天抽屉 `TableChat`（`room.chat`）、最新一条飞字 `room.chat.at(-1)`、规则抽屉与进桌提示找 `kind==="notice"` 的开场白（建房时俱乐部 greeting，是第一条） | 是 |
| `me.ledger` | `entry()` 只 unshift 不截断，**无上限**（活跃度每手一条） | 仅钱包页账单明细 | 否 |
| `me.notices` | 上限 200 条 | 通知页列表、未读红点 `some(!read)`、新通知 toast 只用 `notices[0]` 与旧列表 id 去重、DM 页找 `link==="dm/…"` | 仅 toast |
| `table.scores` | 本桌所有历史玩家 | 积分榜 `kv()` 全量排序+`reduce` 总带入/活跃度、鱿鱼 fish、SNG rank、补码 cap 判断、rebuy.js | 是（抽屉） |
| `table.hand.moves` | 本手全部动作 | live-table 找本街动作/飞筹码/音效 `slice(previous.moves)`、本手记录列表；且客户端 `act` 带 `index=h.moves.length`，服务端校验相等 | 是 |
| `people` / `online` | profile 约 47B/人；online 为 id 列表 | `person()` 查人（座位/旁观/分享好友）、分享与好友页在线状态 | 是（分享弹窗） |
| `me.favorites/handNotes/notes/friends` | 小 | 牌谱收藏/标记、座位备注别名、分享好友 | 部分是 |

关键判断：

- 删字段危险、截断安全：所有字段保留、类型不变，前端任何 `.length/.find/.map` 都不会崩；
  最坏是某列表暂时只显示最近 N 条，且 view 切换强制全量后恢复。
- `moves` 与 `scores` 不能动：前者是动作校验与音效/动画的依据，后者是积分榜全量口径。
- 大厅 view 不能截断俱乐部 messages / ledger / notices：服务端只知道「不在牌桌」，
  不知道用户正停在俱乐部页还是钱包页，截断就是功能回退。故只截牌桌 view。
- 语音消息是体积炸弹：一条约 64KB（gzip 后约 49KB，base64 几乎压不动），
  俱乐部+牌桌聊天各 100 条上限，理论快照可达 MB 级，且每次相关 revision 变化全量重发。

### 改了什么

`snapshot()` 先算 `atTable`（`client.room` 存在且 `listed`），牌桌 view 时：

- `rooms`：只保留本桌一条 `infoRoom`（数组字段保留）。`people` 的可见集改用截断前的
  `home` 算房主，people 内容与改前完全一致。
- `clubs[].messages`：最近 20 条（字段保留，大厅仍全量 100 条）。
- `me.ledger` / `me.notices`：各最近 30 条（均为最新在前；toast 与未读判断不受影响，
  未读红点在牌桌页不渲染，离桌全量刷新）。
- `table.chat`（在 `table()` 内）：最近 30 条；开场白 notice 若在窗口外则额外保留在最前
  （规则抽屉/进桌提示靠它），故最多 31 条。服务端仍保留 100 条，只是快照不带更早的。

未改：`scores`、`hand.moves/players`、`seats/watchers/requests`、`people`、`online`、
`me` 其余字段、大厅 view 的一切。

### 收益量化（python 构造估算，注明假设）

按真实字段形状构造快照（rules 41 键、uuid 长度、中文名等），JSON 紧凑序列化 + gzip level 2：

| 场景 | 假设 | 改前 | 改后 | 降幅 |
|---|---|---:|---:|---:|
| 轻量 | 3 房间、1 俱乐部 10 条消息、ledger 50、notices 10、chat 10 | 26.2KB（gz 2.6KB） | 22.4KB（gz 2.5KB） | 原始 −14%，gz −3% |
| 典型文本 | 12 房间、2 俱乐部（60+20 条文本）、ledger 300、notices 80、chat 80、scores 12、moves 35 | 100.1KB（gz 3.7KB） | 38.3KB（gz 3.0KB） | 原始 −62%，gz −20% |
| 重载语音 | 60 房间、5 俱乐部各 100 条（各含 20 条语音）、chat 100（含 10 条语音）、ledger 1000、notices 200 | 约 7.37MB（gz 约 5.46MB） | 约 1.53MB（gz 约 1.17MB） | 原始 −79%，gz −79% |

注：合成文本重复度高，gzip 数字偏乐观；原始字节数与客户端 JSON 解析/整包替换成本
按原始体积走，典型场景每份全量快照少解析约 62KB。语音场景按语音均匀分布、
单条语音 raw 64KB/gz 49KB（随机 base64 实测）折算；若最近 20/30 条里语音更多，
改后体积相应更大，但上限被窗口锁死（俱乐部每家 ≤20 条、牌桌 ≤30 条）。

### 风险

- **牌桌聊天抽屉只能回看最近 30 条**（+开场白）：服务端保留 100 条但没有拉取更早
  聊天的接口，等于更早记录在 UI 上不可见。这是本项唯一的功能回退，N=30 在
  `table()` 一处可调。若介意，可调大到 50，代价是语音场景体积上限同步变大。
- 离桌瞬间（到下一次 sync 前，牌桌轮询 120–560ms，故通常 <0.6 秒；页面隐藏时
  轮询 3.8 秒）大厅/俱乐部/钱包页可能短暂显示截断数据（房间列表只有本桌、俱乐部
  聊天 20 条、账单 30 条），随后 view 切换强制全量自动恢复，不会闪空或崩溃。
  从牌桌直达 record/replay 页同理短暂显示「未找到」类空态后恢复。
- 建房/进桌命令的响应快照本身就是牌桌瘦身版（`client.room` 已切到新房），
  若用户停留在大厅不进桌，下一次 sync 因 view 不一致强制全量恢复。

### 回滚

单独还原 `snapshot()` 与 `table()` 两处即可，与第 2、3 项无耦合；但注意第 2 项的
view 切换强制全量同时是瘦身的安全网，若只回滚第 2 项必须连第 1 项一起回滚。

---

## 2. revision 相关性（最高风险项，保守实施）

### 审计结论

现状：全局 `s.revision`，每次 `commit()` 的 `save()` 递增；sync 时
`b.revision === s.revision && !full` 才短路，否则全量。任何一桌的 bot 动作
（beat 每 50ms 检查、每桌 bot 至少间隔 950ms）都会让所有客户端下次 sync 拿全量。
牌桌 sync 间隔 120–560ms（live-table `syncDelay`），大厅 1.8 秒，隐藏 3.8 秒；
第一批已把客户端强制 full 降到约 30 秒一次。

全部状态变更路径（grep `commit(`/`save(` 调用点共 4 处 + 非 commit 路径）：

| 路径 | 是否 commit | 影响面 |
|---|---|---|
| beat `tick()`（发牌/bot/超时/结算/关房/升盲） | 是（due 多桌合并一次） | due 房间；`complete()` 给手牌玩家发活跃度积分（`entry`）、`closeRoom()` 通知所有 scores 用户 |
| 人类命令（`command()` 分发：create/club*/room/account/favorite/handNote） | 是（nonce 去重后） | 跨域副作用多：clubLeave/Remove 清各房 requests、profile 改各桌 seats/scores 名字、transfer/friend/dm 改对方、buy 通知房主、decide 通知申请人、clubEdit 公告通知全体成员等 |
| login/restore/signup/switch/boot 建号、logout | 是 | 本人 session；restore 删本人全部 session；他人仅 online 变化 |
| 直达命令 `messages/devices/findUser/clubFind` | 否 | 只读（`messages` 会 `??=` 建空 DM 列表，不进快照）；响应本身带全量快照给操作者 |
| `reviews/history/details` | 否 | 只读，不回快照 |
| 每请求 `sess.seen=now`、crowd 心跳（`client.last/room/ip`） | 否 | 驱动 `online`（24 秒）、座位 `away`/旁观者（30 秒）等时间型字段；现状同样不靠 revision 更新，靠强制 full |
| session 过期删除（30 天） | 否（随后 login commit 或 401） | 仅本人 session |
| commit 失败回滚 `s=load()` | — | revision 可能倒退，客户端 revision 不等会自动全量 |
| 时间驱动：`deadline/next`（绝对时间戳，客户端本地倒计时）、`delayHole` 4 秒后看牌、`day` 跨天、online/away 过期 | 否 | 需周期性全量兜底 |

结论：能做保守版。核心安全网是**强制全量兜底**——任何误判（把相关判成无关）
最坏只陈旧约 4 秒 + 一次轮询间隔，之后全量校准；不会永久 stale，也不会丢动作
（动作校验在服务端，`act` 带 moves 下标，不符会报错刷新）。本桌与本人相关的
变化保持立即下发，牌局体验不降级。

### 改了什么

协议不变（客户端仍上报 `revision/full/view/tab`，短路响应仍是 `{ok,time}`）：

- 每次成功 commit 记录一条域标签到内存环（上限 512 条）：
  `room{room,cmd,actor,target}` / `club{club,cmd,actor,target,users}`（users 仅
  clubDelete 预记成员名单）/ `account{cmd,actor,target}` / `create{actor,club}` /
  `self`（favorite/handNote）/ `auth{actor}` / `beat{rooms:[due 房间]}`。
  标签分类与 `command()` 分发顺序一致，在 `api()` 打标、commit 成功后入环。
- 服务端按 tab 在 crowd 条目上记录 `sentView/gen/lastFull`（上次下发快照的 view、
  代次、时间）。sync 短路条件改为全部满足才短路：
  非 `full`、view 未切换、代次未变、距上次全量 <4 秒、客户端 revision 不超前，
  且自客户端 revision 以来的标签**全部**与该用户/当前 view 无关。
- 相关性判定（`tagRelevant`，宁可多发不可漏发）：
  - actor/target/users 含我 → 相关（覆盖通知/钱包/好友/DM/被踢/被审核等）；
  - room 标签：本桌 → 相关；`chat/peek/show/showCard/exit/hide` 在别桌 → 无关
    （只改该桌 chat/hand 或操作者自己的 view/access，代码可证）；别桌但我是房主
    或在 scores 内 → 相关（buy 通知、结算/活跃度）；大厅 view 且该房 `listed` → 相关；
  - beat 标签：due 含本桌，或任一 due 房我是房主/scores 内，或大厅且 listed → 相关；
  - club 标签：牌桌 view 的 `clubTalk` → 无关（不渲染、不通知、已截断，离桌全量恢复）；
    本桌所属俱乐部 → 相关（table.admin/requests）；我是成员 → 相关；
  - create：我是该俱乐部成员 → 相关；account：`profile` 对所有人相关
    （改 people 与各桌名字），其余靠 actor/target；auth/self 对他人无关
    （online 变化靠 4 秒兜底）；未知 kind → 相关（fail-safe）。
- 回滚时清标签环并 `commitGen++`，所有客户端下次 sync 强制全量；
  服务端重启后 crowd 为空、gen 不匹配，首次 sync 必全量；
  标签环被挤出（512 条）后旧 revision 客户端自动全量。
- 4 秒强制全量同时兜底时间型变化（online/away/delayHole 看牌/跨天），
  比第一批的约 30 秒客户端强制 full 更及时；客户端自己的 full 请求照常全量。

### 收益量化（场景估算）

- 他桌有 bot 活跃（commit 约 1 次/秒）、本桌等待中（对手思考/等人）：改前本桌客户端
  约 1 份全量/秒；改后仅 4 秒兜底 1 份 + 本桌/本人相关变化。**全量份数约降 75%**，
  每份体积再叠加第 1 项瘦身（典型 100KB→38KB 原始）。sync 请求本身不变
  （短路响应约 30 字节），省的是下载、JSON 解析、整包替换与整页重渲染。
- 本桌 bot 活跃时：本桌 commit 本就相关，全量频率不变（约 1/秒），收益只剩第 1 项瘦身。
- 大厅用户：`listed` 房间的动作仍判相关（房间列表的局数/人数/总底池要更新），
  收益小于牌桌；与自己无关的俱乐部聊天、他人好友/钱包/登录不再触发全量。
- 代价：全场无任何 commit 的安静场景，强制全量从约 30 秒一次变为 4 秒一次
  （任务要求的最长 5 秒兜底口径；牌桌陈旧上限约 4.6 秒、大厅约 5.8 秒含轮询间隔）。
  安静时快照通常较小，且换来 online/away/看牌的及时性。

### 风险

- 误判面已逐路径审计（上表），且有 4 秒兜底封顶；最坏表现是某条与我弱相关的
  变化（如别桌结算通知、俱乐部公告 toast）晚到约 4–6 秒，不丢、不错位。
  本桌动作/chat/补码/暂停/关房、DM/好友/转账通知、俱乐部公告（大厅）均立即。
- 牌桌 view 时俱乐部聊天不实时（本就不渲染）；离桌全量恢复。
- 标签环与 crowd 记录都在内存：多实例部署不适用（现状本就是单进程单库，
  第一批说明已注明单实例前提）。512 条环在极端多桌高频 commit 下可能不足 4 秒，
  后果只是提前全量（安全方向）。
- `client.lastFull` 以服务端收到请求时间为准，客户端时钟偏差不影响判定。

### 回滚

还原 `api()` sync 判断为原单行条件、删标签记录与 `tagRelevant/recordTag` 即可；
但如上所述，回滚本项必须同时回滚第 1 项瘦身（否则切页停留在截断数据至客户端
约 30 秒强制 full）。第 3 项可独立保留。

---

## 3. 落库节流

### 审计结论

`save()`：`revision++` 后把**整个状态**（全部 users/sessions/clubs/rooms/messages/
recent + inactiveRooms）`JSON.stringify` 并 `insert.run` 写 SQLite 单行；
`commit()` 用 `BEGIN IMMEDIATE … COMMIT` 包住业务函数 + save，失败 ROLLBACK 并
`s=load()` 全量重读。`archive()` 的 handPut 在同一事务内。WAL + `synchronous=NORMAL`。

- 写放大随状态体积线性增长：ledger 无上限、房间/DM 列表只增不减，状态只会变大；
  每次 commit 全量序列化+写盘，同步阻塞事件循环（拖累所有 sync 响应）。
- commit 频率：beat bot 动作每桌约 950ms 一次、多桌错峰可达数次/秒，
  加人类动作/chat；sync/boot/只读命令不 commit。
- 全量合并（≤200ms 内所有 commit 只写一次）的隐患：人类动作已回响应却未落盘，
  崩溃即回滚已确认的操作（下注/转账/带入）；且失败命令的 `s=load()` 会把
  窗口内先前成功的 commit 一并丢弃（内存状态被旧库覆盖）。故不做全量合并。

### 改了什么（安全子集：仅 beat）

- `commit(fn, deferSave)`：仅 beat 调用传 `true`。`save(defer)` 仍立即
  `revision++`（客户端看到的 revision 语义不变），但写盘预约到 200ms **固定窗口**
  （不顺延）后合并执行；窗口内多次 beat 只写一次，写的是执行时刻的最新状态。
- 人类命令/登录/登出的 commit 仍同步写盘，且 `flushSave()` 会顺带刷掉待写的
  beat 状态——人类操作确认即落盘的语义完全不变。
- `shutdown()`（SIGTERM/SIGINT）在关库前 flush；定时器 `unref` 不拖住进程退出；
  flush 失败记日志并保留待写标记，5 秒后重试一次，之后靠下次 commit/shutdown 再刷。
- 回滚路径清掉待写标记与定时器：被回滚的 beat 变化由 tick 按旧状态重演。

### 崩溃丢数据窗口（明示）

- 正常关机：不丢（shutdown flush）。
- 崩溃/断电/`kill -9`：最多丢失最近 **200ms 内的 beat 自动动作**
  （发牌、bot 动作、超时自动弃牌、结算、关房）。重启后 tick 按旧状态重演：
  超时弃牌结果不变；**新发的牌、bot 的选择可能与崩溃前玩家已看到的不同**；
  结算的活跃度积分/关房通知因 app 状态一并回滚只重演一次，不重复入账；
  `hands` 表中已归档的牌谱行可能短暂与 app 状态不一致，重演结算时同 id 覆盖，
  牌谱列表以 app 的 `logs` 为准，不会露出孤儿牌谱。
- 人类动作不在窗口内：其 commit 同步写盘，且会把窗口内 beat 状态一并刷下。

### 收益量化

- beat 写盘上限约 5 次/秒（200ms 窗口），多桌错峰时把数次/秒的全量序列化+写盘
  合并为至多 5 次/秒；人类 commit 触发的 flush 不在此限（语义优先）。
- 单桌场景 bot commit 约 950ms 一次，本来就超过窗口，**写盘次数不减少**，
  只是推迟 ≤200ms 执行——收益主要在多桌/突发场景，单桌近乎中性。这点不夸大。
- 状态体积越大单次写盘越贵（全量 stringify+SQLite 写），合并的绝对收益随之放大；
  未实测具体毫秒数（未运行代码），不编造数字。

### 风险

- 上述崩溃重演语义是主要代价；若运营上不可接受「崩溃后牌面变化」，可将 beat
  的 `commit(..., true)` 改回 `commit(...)` 一行禁用本项，其余两项不受影响。
- flush 在定时器里同步 stringify+写盘，仍会短暂阻塞事件循环，只是次数被合并；
  真正的增量落库（拆表/只写变更域）属更大改造，本批不做。

### 回滚

beat 处去掉 `true` 参数即停用节流（`save/flushSave` 退化为原同步写盘）；
或整体还原 `save/commit/shutdown` 三处。

---

## 部署与实测清单

1. 只替换 `server.mjs` 一个文件（在第一批成果之上），重启服务端；前端不用改、
   不用 bump 版本号（协议与字段不变）。
2. 实测：① 牌桌内他桌 bot 活跃时本桌动画/操作是否更顺；② 离桌回大厅/俱乐部/
   钱包，列表是否在 1 秒内恢复完整（房间列表、俱乐部聊天 100 条、账单）；
   ③ 牌桌聊天抽屉回看 30 条、开场白仍在规则抽屉；④ 他人 DM/好友/转账/俱乐部
   公告的 toast 是否及时（牌桌内俱乐部聊天不 toast 是预期）；⑤ delayHole 局
   4 秒后底牌是否自动出现；⑥ 正常关机重启后状态完整；⑦ 多标签页同账号
   一桌一厅互不串扰。
3. 回滚：换回第一批 `server.mjs` 并重启即可，三项一起回滚；单独停用第 3 项
   见该节。注意不要只回滚第 2 项而保留第 1 项。

## 验证情况

- 所有替换均先验证原串唯一出现，改后 diff 逐项核对；CRLF 保持，括号平衡
  （{} 448/448、() 1827/1827、[] 326/326）。
- 前端字段用法、commit 调用点、非 commit 变更路径均以 grep 全量核对
  （bundle `.rooms/.clubs/.messages/.people/.online/.notices/.ledger/.scores/.chat`
  出现位置逐个归属到页面组件；手写 JS 查 chat/scores/moves）。
- 未运行仓库任何代码；体积数字为 python 构造估算，假设已注明。
# live-table.js memo 优化说明（第二批）

基线：`~/workspace/poker-perf/web/live-table.js`（第一批版，429 行）。
成果：同目录 `live-table.js`（506 行）。只改这一个文件，导出不变
（`{Live, LiveActions, presetAmount, roundResult, canReveal}`），
`table-ui.js` 与 bundle 无需改动。未运行仓库代码，仅文本编辑 + 静态分析；
括号平衡粗检通过（基线与新版均为 balanced），换行保持 LF、原有紧凑风格。

## 关键结论

1. **Seat 直接加 `React.memo` 是无效的，必须先拆 context。**
   bundle 里只有一个 context（`Km`，`useRoom` 即 `useContext(Km)`），
   Provider 的 `value` 是每次根渲染新建的内联对象
   `{s, me, route, page, param, now, go, back, api, tell, ask, openPlayer, share, ping, help, person}`，
   且 `now` 由 `setInterval(...,1000)` 每秒更新，房间状态同步
   （`syncDelay` 在对局中约 200ms、runout/投票期更短）也会让整棵树重渲染。
   React 的 memo 挡不住 context 变化：Seat 只要自己 `useRoom()`，
   每次 context 换新都会被强制重渲染，比较函数根本不会被咨询。
   因此本次把 Seat 改为不订阅 context 的 `SeatView`，`me/now` 由已经订阅
   context 的 `Live` 以 props 传入，再用 `React.memo(SeatView, seatPropsEqual)`
   包回 `Seat`。Live 是 Seat 的唯一调用方（已核对），接口变化不外泄。
2. **Card/Chip/Ring/FaceCard 加 memo**（见下）。
3. **LiveActions/Award/ChipFlights/Center/Live 不做 memo**（理由见下），
   低风险优先。

## 改动一览

- `FaceCard`：`React.memo`，默认浅比较（只有 `rank` 字符串）。
- `Card`：`React.memo` + 自定义比较，只比实际用到的
  `code`、`!!marked`、`prefs.back`（牌背）、`prefs.four`（四色）。
  `prefs` 每次同步都是新对象，不能按引用比；明牌时 back 变化、暗牌时
  four 变化会多渲染一次，无害。
- `Chip`、`Ring`：无 props，memo 后首次渲染外永不重渲染。
- `Seat` → `SeatView`（props 新增 `me, now`，删除内部 `useRoom()`），
  外层 `const Seat = React.memo(SeatView, seatPropsEqual)`；
  Live 调用处补传 `me, now`（Live 本来就已从 context 取到）。
- 新增三个比较辅助函数：`sameFields`、`seatActionKind`、`seatNowKey`，
  及比较函数 `seatPropsEqual`。Seat 本体逻辑、JSX、hooks 一字未改。

## seatPropsEqual 覆盖字段清单

原则：宁可多渲染不可漏字段。逐项核对 SeatView（含它调用的
`canReveal`、`timerVars`、`Avatar`、`Card`）实际读取的每个字段后如下。

### seat / player：全部自有字段逐项比较

`sameFields(a.seat, b.seat)`、`sameFields(a.player, b.player)`：
取两边 key 并集逐项 `Object.is` 比较；数组值逐元素比较
（`player.hole`、`player.revealedCards`、`player.bestCards`）；
嵌套对象引用不同则判定变化、照常重渲染（安全兜底）。
这样将来服务端给 seat/player 新增字段也不会漏。
当前实际用到的字段包括（但不限于）：
seat 的 `id/seat/name/avatar/bot/leaving/out/away/stack/pendingBuy/topUpSeq/topUpAmount`，
player 的 `folded/won/stack/start/bet/hole/show/revealedCards/bestCards/currentRank/nameOfHand`。
`player` 在「未入局」与「入局」之间切换（undefined ↔ 对象）也会被检出。
Avatar 读的 `seat.avatar/seat.name` 在此覆盖内。

### room / hand：只比 Seat 实际用到的，尽量用派生值

- `room.id`、`room.admin`：Seat 本体不用，但 `showPlayer` 闭包捕获了它们
  （bundle 里 `ca = ie => pe && ie.id !== o.id ? I(ie) : u(ie)`，
  `pe` 即 `room.admin`），不纳入比较会留下旧闭包、点头像打开错误的资料页。
- `room.paused`、`room.insurance`：影响 active 与亮牌可用性。
- `room.rules.mode`（鱿鱼鱼数标签）、`room.rules.turnTime`（倒计时环分母）。
- 本座的鱿鱼数派生值 `room.scores?.find(s => s.id === seat.id)?.fish || 0`
  （用了可选链，避免非鱿鱼模式下 scores 缺失时比较函数新增抛错路径；
  Seat 本体只在 squid 模式读 scores）。
- `hand.id`（`showCard` 闭包捕获，漏了会在新一手点亮牌时发旧 hand id）、
  `hand.end`（原值比较，结算期只变一次，全座陪跑一次可接受）、
  `hand.street`（动作标签按街重置）、`hand.dealer`、`hand.bb`
  （`amount` 闭包捕获，与 showBB 一起决定金额显示）。
- `hand.turn` 只比派生布尔值 `turn === seat.id`（是否轮到本座）；
  `hand.choices` 只比派生布尔值「本座是 hero 且有 choices」（acting 判定）。
  若比原始值，每次有人行动全部座位都要陪跑，优化大打折扣。
- `hand.moves` 只比派生值 `seatActionKind`：本座在本街最后一个带标签
  动作的 kind（tag 的唯一来源）；无 player 时恒为 `''`。
- `hand.deadline`、`hand.revealUntil`、`room.next` 不比原始值，
  只经 `seatNowKey` 的桶进入比较（见下）。deadline 每次行动都重置，
  比原始值同样会让全座陪跑。

### me：只比 Seat 实际用到的

- `me.id`（hero 判定、showPlayer 闭包）。
- 本座别名派生值 `me.notes[seat.id]?.alias || ''`（空串与缺失显示相同，归一化）。
- `me.prefs.back`、`me.prefs.four`（经 Card）、`me.prefs.showBB`
  （amount 闭包）、`me.prefs.language`（`t()` 的语言是 bundle 模块级
  全局变量、由该偏好驱动；漏了切语言后座位文案不更新）。
- `prefs.sound/felt/quiet/confirm` 等 Seat 不读，不比。

### 其余 props

- `index`、`point[0]`、`point[1]`（point 每次渲染是新数组，比坐标值）。
- `motion` 按引用比较：开始/结束飞筹码必须重渲染（receiving 类、
  bet 锚点、补码 effect 依赖都看它）。`useChipMotion` 每次都新建
  motion 对象与 bets Map、从不原地修改，引用相同即内容相同。
- `amount/showPlayer/showCard` 不比函数引用（每次渲染都是新闭包），
  但其捕获值已全部纳入上述比较：amount←showBB+bb，
  showCard←hand.id+room.id，showPlayer←admin+me.id+seat 全字段
  （点击时传入的 seat 快照若有任何字段变化都会先触发重渲染刷新闭包）。
  `t/format/cardName/Avatar/Back` 是工厂参数、生命周期内稳定。

## now / context 的处理

`now` 每秒变化，但只通过三个离散结果影响 Seat，`seatNowKey` 把它们
取桶后比较，now 本身变化不触发重渲染：

1. **active 秒数与环颜色档**：仅 active 座位显示秒数/倒计时环，
   桶为 `ceil((deadline-now)/1000)` 与颜色档（≤5s 红 / ≤12s 黄 / 其余绿）。
   active 座位因此每秒重渲染一次（与基线一致，秒数文字与环的连续角度
   另有 Live 的 rAF 直接写 DOM，不依赖这次渲染）；非 active 座位恒为 -1。
   延时 +15s 使 deadline 跳变时秒数桶必然变化，会立即重渲染。
2. **亮牌窗口**：`now < (hand.revealUntil ?? room.next)` 的布尔值。
   窗口关闭瞬间翻转、强制重渲染，hero 的亮牌按钮与「点击单张亮牌」
   标签随之消失，不会漏。窗口的其余条件（end/show/paused/revealedCards）
   都在字段比较内。
3. **waitTopUp**：`hand.end && player.won > 0 && !motion && now < hand.end + 1700`
   的布尔值，翻转时重渲染让补码 layout effect 执行（见下）。

下一手倒计时（`room.next`）显示在 Live 的 note 里，不在 Seat；
Live 仍订阅 context、每秒重渲染，该倒计时不受影响。

残留：Seat 内的 `Avatar`（bundle 组件）自己也 `useRoom()`（取 openPlayer，
Seat 里未传 click 实际用不到），context 变化会绕过 Seat 的 memo 让每个
头像 span 单独重渲染。开销很小（一个 span），但意味着「座位完全零渲染」
达不到；要消除需改 bundle 里 Avatar 的订阅方式，属下一批、跨文件改动，
本次不动。

## hooks / 补码动画不会被跳过

memo 只拦截父组件 props 驱动的渲染，内部 `setState` 照常重渲染。
SeatView 的三个补码相关 effect 逐项核对：

- `useLayoutEffect(..., [topUpSeq])`：`topUpSeq/topUpAmount` 在 seat
  全字段比较内，变化必先重渲染、effect 必执行；effect 读取的
  `hand.end/player.stack/seat.stack` 也都在比较内。
- `useLayoutEffect(..., [topUpPending, waitTopUp, motion, hand.end, player.won])`：
  `topUpPending` 是内部 state（set 时自渲染）；`waitTopUp` 是 now 桶；
  `motion` 比引用；`hand.end/player.won` 在字段比较内。任一变化都先
  重渲染再跑 effect，含「等飞筹码到达再滚动」的 setTimeout 分支
  （motion.payout 由 motion 引用变化保证新鲜）。
- `useEffect(..., [topUpRoll])` + rAF tick：纯内部 state，
  650ms 滚动动画期间该座位照常逐帧重渲染，memo 不拦截。

结算期也没有一刀切禁用 memo：receiving 类、win 标签、庄家标、
亮牌窗口、waitTopUp 都已被比较覆盖，字段/桶/motion 任一变化都会
重渲染；无变化的同步则可安全跳过。

## 未做 memo 的组件及理由

- **Live**：牌桌根组件，必须每次渲染来分发 props；room 每次同步是
  新对象且自身订阅 context，memo 无意义。
- **LiveActions**：只有一个实例、约 8 个按钮，收益小；且风险高——
  它自己 `useRoom()` 取 now（memo 会被 context 绕过），props 里的
  `act/openRaise/extend` 是 bundle/Tools 的闭包，捕获了 hand.id、
  moves.length、busy、prefs.confirm、wallet 等不在 props 里的值，
  跳过渲染极易留下旧闭包（如发错 index 的行动）。不做。
- **Award**：只在结算几秒出现、单个组件，且订阅 context 取
  `me.wallet.peek`。不做。
- **ChipFlights**：只在 motion 期间出现，layout effect 要量 DOM 锚点，
  memo 有动画错位风险，收益小。不做。
- **Center**：在 `table-ui.js` 不在本文件，且内部 Clock 订阅 now
  显示剩余时间，本来就该每秒更新。不在本批范围。

## 预期减少的渲染（静态估算，未实测）

基线：每次根渲染（now 每秒 1 次 + 对局同步约每 200ms 1 次 + 各种
state 变化）都会重渲染 Live + 全部座位（最多 9 个 Seat，含各自的
手牌 Card SVG）+ 公共牌 Card + Chip。

改后：

- 无变化的同步轮次：0 个 Seat、0 张公共牌 Card 重渲染
  （Live/Center/Tools/LiveActions/各 Avatar span 仍渲染，见残留说明）。
- now 每秒 tick：只有 active 座位重渲染 1 次（秒数桶），其余座位跳过。
- 有人行动的同步：通常只有行动者（bet/stack/标签变化）与下一位
  active（turn 派生值翻转）重渲染，hero 的 choices 翻转只影响 hero 座；
  其余座位跳过。
- 换街/结算开始/飞筹码开始结束/改偏好/切语言：全部座位重渲染一次
  （本就应该）。
- Card（公共牌 5 张 + 手牌最多 18 张）在 code/marked/back/four
  不变时全部跳过；Chip/Ring/FaceCard 首次后永不重渲染。

比较函数本身的开销：每座位每轮做 seat/player 全字段浅比较 +
scores 查找 + moves 从尾部找本座动作（基线 Seat 本体每轮也要做
同样的 findLast）。量级远小于省下的元素创建与 DOM diff；
moves 很长且本座本街无动作时会扫完整条 moves，与基线行为相同。

## 风险与注意点

1. **seat/player 若含嵌套对象字段**且每次同步都是新引用，
   `sameFields` 会判定变化、该座位照常每轮重渲染——正确性无碍，
   只是该座位吃不到优化。上线后若发现座位仍全量渲染，先查服务端
   seat/player 是否带嵌套对象，再考虑对该字段做派生比较。
2. **motion 必须保持不可变**：若将来有人原地修改 motion.bets/payout
   而不换引用，Seat 会漏渲染。当前 `useChipMotion` 满足不可变。
3. **闭包捕获清单依赖当前 bundle**：showPlayer/showCard/amount 的
   捕获值是按当前 bundle 核对的；若 bundle 改了这三个回调的捕获
   （如 showPlayer 改读别的 room 字段），需同步把新捕获加入比较，
   否则可能留下旧闭包。
4. 比较函数与 Seat 本体同文件相邻放置并写了注释；将来给 Seat 加
   新的 room/hand/me 读取时，必须同步加进 `seatPropsEqual`
   （seat/player 新字段自动覆盖，无需改）。
5. 部署提醒：`table-ui.js` 以 `./live-table.js?v=28` 引用本文件，
   上线时记得同步 bump 版本号（或等效的缓存失效手段），
   否则移动端可能继续用旧缓存——这一步不在本文件内。

## 建议手测场景（无法在此运行验证）

- 轮转行动：active 秒数/环颜色、标签（让/跟/加/全下/弃）只在相关座位更新。
- 延时 +15s、暂停/保险期间 active 消失与恢复。
- 结算：win 标签金额、庄家标、飞筹码 receiving、亮牌窗口到期按钮消失、
  hero 单张亮牌、新一手开始后亮牌发的是新 hand id。
- 补码：对局中补码滚动、获奖者结算期补码等飞筹码后滚动、
  prefers-reduced-motion 下不滚动但金额正确。
- 鱿鱼模式鱼数、别名备注、待离座/暂离/离线/陪练标签、pendingBuy 待生效。
- 对局中切换牌背/四色/BB 显示/语言，座位与牌面立即更新。
- 管理员与非管理员点击头像打开的资料页一致如旧；SNG 升盲后金额显示正确。

## 回滚

直接用基线 `live-table.js` 覆盖即可：无接口变化（Seat 的 props
变化是文件内部的，唯一调用方 Live 同文件），table-ui/bundle 未动，
无数据/存储格式变化。若只想保留低风险部分，可单独保留
Card/Chip/Ring/FaceCard 的 memo、回退 Seat 部分（恢复 Seat 内部
`useRoom()` 与原调用处），两部分互不依赖。
# 第二批移动端性能优化 · 资源瘦身说明

基线：第一批改动 `~/workspace/poker-perf/web/`（index.html / table.css 等），原版资源 `~/workspace/poker-repo/web/`。
成果目录 `/tmp/perf2-res/` 内文件按 web 相对路径放置，可直接覆盖到 web/ 对应位置。
转码工具：Python PIL 10.2.0，WebP `quality=85, method=6`，保尺寸、保透明（RGBA）。

## 结论速览

| 项 | 原体积 | 新体积 | 节省 | 运行时是否加载 |
|---|---|---|---|---|
| `assets/emoji/` 112 张 PNG | 2,510,596 B（2.39 MiB） | WebP 657,744 B（-73.8%）；**建议整目录删除 → 0** | 删：-2,510,596 B | **从不加载**（全仓零引用，见 §1） |
| `art/table-faces.png` 精灵图 | 187,370 B | `art/table-faces.webp` 47,126 B | -140,244 B（-74.8%） | 是，打开表情面板/表情气泡时 |
| menu 开发残留 3 文件 | 450,117 B | 建议删除（未删，见 §3） | -450,117 B | 从不加载 |
| web/ 总体积（原版） | 5,187,966 B | 上述全做 ≈ 2,087,009 B | **约 -60%** | — |

注意区分：emoji 目录和 menu 残留从不被浏览器请求，删它们省的是部署包/仓库/静态目录体积，不直接省首屏流量；真正省运行时流量的是 table-faces.webp（每次新访客打开表情面板少下 140 KB）。

## 1. assets/emoji/ 112 张 PNG：零引用，建议整目录删除（WebP 版已备作后路）

### 引用方式核查（结论：没有任何引用）

对全仓（`poker-repo/` 含 server.mjs、bot.mjs、web/ 全部 js/css/html/json/md）及第一批基线 `poker-perf/web/` 做了模式检索：

- `assets/emoji`、`emoji/`、`emoji\d`（如 emoji0、emoji32）：**0 处命中**。bundle `assets/index-6bJcRSRA.js` 内 `.png` 仅 1 处，是邀请卡下载文件名 `邀请卡.png`，与表情无关；手写 JS/CSS 中无 emoji 路径拼接。
- 实际表情渲染走精灵图：`table-ui.js` 的 `faces` 数组 35 个表情，`Face` 组件渲染 `<span class="rf-face">`，用 `backgroundPosition:(i%7)*100/6+'% '+Math.floor(i/7)*25+'%'` 定位；`table.css:465` 的 `.rf-face` 以 `background-image:url(./art/table-faces.png);background-size:700% 500%`（7×5 格）加载。爱心表情 tab（`love` 数组）直接渲染 Unicode 文本，不用图片。
- 因此这 112 张图（107 张 128×128、5 张 64×64，均为 RGBA）疑似制作精灵图前的素材/旧方案残留，占 web/ 总体积 48.4%，但运行时零请求。

### 处置（二选一，推荐 A）

- **A（推荐）：整目录删除 `web/assets/emoji/`**，省 2,510,596 B，零代码改动、零风险（无引用）。删除前请人工再确认一次：是否有仓外页面/外部直链在用这些 URL（仓内已确认无）。
- **B（若要保留素材）：用成果中的 WebP 版替换**，`assets/emoji/emoji0.webp` … `emoji111.webp` 共 112 张，2,510,596 B → 657,744 B（-1,852,852 B，-73.8%），尺寸/透明不变。因无引用，无需改任何代码；将来若有代码引用，路径拼接只需把后缀 `.png` 改 `.webp`。

PNG 本身再压缩无意义：实测 `PIL optimize` 后反而略大（如 emoji32.png 29,408 → 28,787 B，table-faces.png 187,370 → 187,564 B），原图已是优化过的。

## 2. art/table-faces.png → WebP（已实施）

- 原图 448×320 RGBA（7×5 格，每格 64×64），187,370 B → `art/table-faces.webp` **47,126 B（-74.8%）**，尺寸不变，alpha 通道逐像素与原图一致（实测 100% 相同）；可见像素 RGB 平均绝对差 6.5/255（q90 为 6.0、54,346 B，收益递减，故取 q85）；已目视检查转码图，35 个表情清晰、无边缘光晕/色块。
- 引用改动（基于第一批基线，字节级单行替换，CRLF 行尾保留）：
  - `table.css:465`：`url(./art/table-faces.png)` → `url(./art/table-faces.webp?v=1)`（该串在文件中唯一，grep 计数 = 1）
  - `index.html:12`：`./table.css?v=18` → `./table.css?v=19`（bump 版本号使旧缓存失效；webp 本身带 `?v=1`，与 table-felt.webp?v=6 的既有写法一致）
- bundle 未动，无需同步前端源码（引用在手写 CSS 里，不在 bundle 内）。

## 3. 疑似开发残留：建议删除（未直接删）

全仓 grep 文件名（js/mjs/css/html/json/md）**零引用**：

| 文件 | 体积 | 判断 |
|---|---|---|
| `web/menu-font-options.png`（2520×860 截图） | 419,723 B | 字体方案对比截图，开发残留 |
| `web/menu-after.png`（810×700 截图） | 24,303 B | 改版后截图，开发残留 |
| `web/menu-font-preview.html`（标题「牌桌菜单字体方案对比」） | 6,091 B | 一次性对比页；它引用 table.css 和两个字体，但无人引用它 |

三件合计 450,117 B，建议一并删除。若想留档，移出 web/（如 docs/）即可，不要放在静态部署目录里。

## 4. 其他大资源盘点（只评估，未改）

- **art/*.webp（19 张，合计 572,010 B）**：已是 WebP。引用方式是 bundle 内动态拼接 `wl=i=>"./art/"+i+".webp"`（holdem/squid/mushroom/omaha/short/sng 等模式图 40–55 KB/张，254×224），最大单张 `table-felt.webp` 138,350 B（741×1218 牌桌背景，table.css 引用带 ?v=6）。体积与用途匹配，不建议再压；若要动，table-felt 降 q 或缩到 640 宽可再省约三成，但它是全屏背景，画质敏感，收益/风险比低。
- **art/ 其余 PNG（可选小优化，未实施）**：`win-title.png` 16,655 B → WebP q85 约 7,430 B；`table-tools.png` 6,550 → 约 4,210 B；`table-menu.png` 4,489 → 约 2,458 B。三者合计可省约 13.6 KB，但 win-title 引用在 live-table.js，改它要连带 bump table-ui.js 的 import 版本链，为 13 KB 不值得本批动；可攒到下次改 live-table.js 时顺手做。
- **sounds/（合计 757,480 B）**：运行时只预加载 11 个核心音效共 130,437 B（game-audio.js `coreSounds`），语音按需加载，策略已合理。可清理的死文件（均只被 sounds/index.json 或试听页引用，运行时不用）：
  - `win.mp3` 52,262 B + `loss.mp3` 87,556 B：game-audio.js 里已被注释掉；
  - `showdown.wav` 58,112 B：仅 audio-preview.html 引用，index.json 都未登记；
  - 旧版 `voice-{allin,bet,call,fold,raise}-{boy,girl}.mp3` 共 10 个 163,904 B：已被 `sounds/cn/` 版取代（game-audio.js 指向 cn/），仅 voice-check-* 仍在用根目录版；
  - `time-warning.mp3` 与 `voice_timeOver.mp3` 内容完全相同（MD5 一致，各 26,375 B），但 game-audio.js 两个 key 分别引用，合并需改代码，省 26 KB，可选；
  - 试听页 `audio-preview.html`、`cn/试听_cn.html`、`index.json` 合计约 17 KB，开发工具，建议移出部署目录。
  - 以上死文件合计约 380 KB，删前确认 index.json/试听页是否还要保留（删音频需同步改 index.json 条目，否则试听页 404）。
- **fonts/（89,568 B）**：`river-menu-500.woff2` 42,380 B 被 table.css @font-face 引用（菜单字体子集，已是 woff2 子集，无优化空间）；`river-menu-600.woff2` 42,720 B 仅被 menu-font-preview.html 引用——若删预览页（§3），这个字体也可一并删，省 42,720 B。`OFL-NotoSansSC.txt` 4,468 B 是字体许可证，**保留**（合规需要）。

## 部署

1. 覆盖/新增：`web/art/table-faces.webp`（新）、`web/table.css`（覆盖第一批版）、`web/index.html`（覆盖第一批版）。
2. 删除（人工确认后）：`web/assets/emoji/` 整目录（或按 §1-B 换成 WebP 版）、`web/menu-font-options.png`、`web/menu-after.png`、`web/menu-font-preview.html`；可选再删 §4 的 sounds 死文件与 `river-menu-600.woff2`。
3. 旧 `web/art/table-faces.png`：新 CSS 上线后可删；建议先保留一个版本周期再删，以防有客户端缓存着旧 table.css（v=18）仍请求 png——保留期间无副作用。
4. 无服务器/接口改动，静态文件替换即可；确认静态服务对 `.webp` 返回 `image/webp`（主流静态服务器默认支持；若自研 server.mjs 按扩展名映射 MIME，需确认 webp 在映射表内——art/ 下已有 19 张 webp 在线上用，说明已支持）。

## 风险

- **WebP 兼容性**：现代移动浏览器均支持（Chrome/Android WebView 32+、Safari 14+ / iOS 14+，2020 年后机型全覆盖）；且本项目 art/ 已在用 19 张 WebP（牌桌背景、模式图），无新增兼容面。极老设备（iOS <14）表情图会空白，但那些设备看牌桌背景图同样已受影响，非本批引入。
- table-faces 为有损转码（q85），大屏/高分屏下表情气泡（11cqw）可能略软于原图；原图每格仅 64px 本就非高清，实测差异可忽略。如不放心可换 q90 版（54,346 B，仍省 71%），只需重转一文件、无需改引用（记得把 ?v=1 bump 到 ?v=2）。
- 删除类建议均基于仓内 grep；仓外直链（如把 emoji 图 URL 发到群里）无法从仓内确认，删 emoji 目录和 menu 残留前请人工过一遍。

## 回滚

- table-faces：把 `table.css` 中 `table-faces.webp?v=1` 改回 `table-faces.png` 并 bump index.html 的 table.css 版本号（v=19→v=20）即可；旧 png 若已删，从仓库历史恢复。webp 文件留着无害。
- 删除类：全部可从仓库历史恢复，无代码依赖。

## 成果清单（/tmp/perf2-res/，按 web 相对路径）

- `art/table-faces.webp`（47,126 B）
- `assets/emoji/emoji0.webp` … `emoji111.webp`（112 张，合计 657,744 B；仅 §1-B 方案需要，推荐方案 A 不部署）
- `table.css`（第一批基线 + 1 行改动）、`index.html`（第一批基线 + 版本号 bump）
- `res-notes.md`（本文件）

---

## 上线前手机实测清单（汇总）

- 牌局：发牌/飞筹码动画、倒计时环与秒数、补码滚动动画、结算与亮牌窗口、音效与语音。
- 操作：跟注/加注/弃牌响应、预行动按钮、延时、保险/跑两次投票。
- 切页：牌桌↔大厅↔俱乐部↔钱包来回切，房间列表/俱乐部聊天/账单在 1 秒内恢复全量。
- 聊天：牌桌聊天抽屉（只回看 30 条为预期）、俱乐部聊天、最新消息飞字、表情面板（精灵图 WebP 显示正常）。
- 多桌/多 bot：他桌活跃时本桌等待不卡；本桌 bot 行动及时可见。
- 重启服务端后首 sync 正常；断网重连、切后台再回来状态正确。
