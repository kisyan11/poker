# 第一批低风险移动端性能优化说明

针对症状：移动端动画卡顿、操作响应慢。本批只做传输层、轮询频率、渲染触发与重绘成本的低风险优化，不改游戏逻辑、不改 `bot.mjs`、不削减快照字段。

## 改动文件清单（共 8 个，相对路径与项目一致）

| 文件 | 改动一句话 |
|---|---|
| `server.mjs` | 静态资源 gzip + 内存缓存 + 版本化长缓存；API 大响应改异步 gzip |
| `web/assets/index-6bJcRSRA.js` | bundle 定点替换 3 处（强制全量频率、时钟间隔、table-ui 版本号） |
| `web/index.html` | bump bundle / table.css / live-table.css 版本号强制刷新缓存 |
| `web/table-ui.js` | bump live-table.js / game-audio.js 版本号 |
| `web/live-table.js` | 音效 effect 加依赖数组并拆分倒计时提示；倒计时环 rAF 节流 33ms→50ms |
| `web/game-audio.js` | 只预加载 11 个核心音效且整个会话只预加载一次，语音按需加载 |
| `web/live-table.css` | 触屏设备去掉筹码/结算图/亮牌的 drop-shadow 滤镜 |
| `web/table.css` | 飞筹码加 will-change；触屏下去工具图标滤镜、飞筹码阴影、结算动画去滤镜 |

## 逐项说明

### 1. 服务端静态资源（server.mjs `serve()`）
- JS/CSS/HTML/SVG（>1KB）在客户端支持 gzip 时压缩下发，压缩结果按「路径+mtime+size」缓存在内存 Map（上限 64 条，满了整体清空），每个文件只压缩一次（level 6），之后直接复用；原始内容也缓存，不再每次请求 `readFileSync`。
- 带版本号 query 的文件（`?v=` / `?table=`）和 `assets/` 下文件给 `immutable` 一年长缓存；`index.html` 等无版本号文件保持 `no-cache`，发版后能拿到新入口，再由入口里的新版本号拉新资源。
- 路径穿越防护（`path.startsWith(web + sep)`）保持不变；404 逻辑不变。
- 预期收益：首屏 JS+CSS 传输量约从 590KB 降到约 190KB（见下表）；重复打开时版本化资源直接走浏览器缓存，零请求。
- 风险：低。注意以后改了带 `?v=` 的文件必须 bump 版本号（本次已 bump，见部署步骤），否则浏览器会一直用旧缓存——这正是长缓存的前提。

### 2. 服务端 API 响应（server.mjs `send()`）
- 大响应（>8KB）的 gzip 从 `gzipSync` 同步压缩改为异步 `gzip` 回调，压缩不再阻塞事件循环，bot 决策和其他玩家的请求不会被一次大快照压缩拖住；压缩失败时回退明文发送。level 保持 2。
- **没有**做快照响应缓存：快照含 `time` 字段，客户端用它校准时钟偏移，缓存哪怕 1 秒也会让倒计时显示偏 up to 1 秒；且快照含在线/离线状态，缓存收益小、风险不值。异步压缩已消除主要阻塞。
- **没有**削减快照字段（俱乐部消息、房间列表等）：前端 bundle 在牌桌页是否依赖这些字段无法从压缩代码确证，按低风险原则不动，只做传输层。
- 风险：低。响应时序从同步变异步，调用方均未依赖 `send()` 的同步完成；`res.writableEnded` 已做保护。

### 3. 前端轮询与时钟（bundle 定点替换，均验证唯一出现）
| 原串 | 新串 | 说明 |
|---|---|---|
| `full:R++%(ge==="room"?6:5)===0` | `full:R++%(ge==="room"?150:17)===0` | 强制全量快照：牌桌内约每 1.2 秒一次 → 约每 30 秒兜底一次；大厅约每 9 秒 → 约每 30 秒。首次 sync（R=0）仍为 full，focus 时的 full 刷新保留 |
| `setInterval(()=>E(Date.now()+pe.current),500)` | `setInterval(()=>E(Date.now()+pe.current),1000)` | 根时钟 500ms→1000ms，整页重渲染次数减半。倒计时环由 live-table 的 rAF 独立驱动不受影响；秒数/下一手倒计时本来就是 1 秒粒度 |
| `table-ui.js?v=31` | `table-ui.js?v=32` | 配合 table-ui.js 内容变化刷新缓存 |

- 预期收益：牌局中全量快照的下载+解析+整页重渲染从约每秒 1 次降到约每 30 秒 1 次（有动作时 revision 变化仍会下发全量，这是第二批结构性优化的事）；时钟重渲染减半。这是动画掉帧最直接的缓解。
- 风险：低。强制 full 只是兜底校准，正常增量靠 revision 判断；30 秒兜底足够。时钟变慢可能让「下一手 Xs」、亮牌窗口等秒级显示最多晚 0.5 秒刷新，可接受。
- ⚠️ **必须同步到前端源码**：这两处（强制 full 频率、时钟间隔）在源码里对应轮询逻辑与根组件时钟，下次打包前请在源码里改成同样的值，否则新 bundle 会覆盖掉本次优化。

### 4. live-table.js 音效 effect
- 原来音效 `useEffect` 无依赖数组，每次渲染都执行（含 `preloadGameSounds`）。现拆成两个：
  - 主音效 effect：依赖 `[h.id, h.moves.length, h.turn, h.end, me.id, me.prefs.sound]`，只在手牌/动作数/轮次/结束变化时执行。`soundState` 的 previous/current 比较逻辑原样保留；effect 跳过的渲染不更新 `soundState`，下次执行时 `h.moves.slice(previous.moves)` 仍能拿到期间新增的全部动作，不丢音效。音效开关切换会触发 effect，但 previous 与 current 相同，不会误播。
  - 倒计时 5 秒提示：依赖 `now`，拆为独立 effect，依赖 `[now, h.id, h.end, h.deadline, h.turn, room.paused, me.prefs.sound]`；`now` 每秒更新，5 秒窗口必然命中，`timeWarned` 去重逻辑不变。
- 倒计时环 rAF 节流 33ms→50ms（约 30fps→20fps 重绘 conic-gradient），环的平滑度肉眼无差，重绘成本降约 1/3。
- 风险：低。音效触发语义保持一致；唯一变化是音效 effect 不再在无关渲染时空转。

### 5. CSS 重绘成本（仅触屏 `pointer:coarse`，桌面视觉不变）
- `live-table.css`：`.lt-chip`（每桌多个筹码图标）、`.lt-award`、亮牌 `.lt-card` 去掉 `filter:drop-shadow`。
- `table.css`：飞筹码 `.lt-chip-flight` 加 `will-change:translate,scale,opacity`（动画实际用的就是这三个属性）促成独立合成层；触屏下工具图标去滤镜、飞筹码去 box-shadow、结算余额动画改用只动 opacity 的 `lt-stack-arrive-lite`。
- 不改变任何布局尺寸；触屏下视觉差异仅为少一层投影。
- 风险：极低。

### 6. game-audio.js 预加载
- 原来 `preloadGameSounds` 一次性加载解码全部 25 个音效（约 378KB，含 14 个语音文件约 248KB），且每次渲染都被调用（靠内部 guard 去重）。现改为：
  - 只预加载 11 个核心音效（发牌/翻牌/转牌河牌/轮到你/筹码入池/下注/让牌/弃牌/超时警告/倒计时提示，约 130KB）；
  - 语音类（`voice-*`，含入座/离座语音）首次播放时由 `playGameSound` 现有按需加载路径加载（已确认该路径存在：未缓冲时 `load(name)` + `<audio>` 兜底播放，首次语音可能略有延迟，之后走缓冲）；
  - `preloaded` 标志保证整个会话只预加载一次；音效关闭时调用不置位，之后开启仍可预加载。
- 预期收益：进桌时少下载/解码约 248KB 音频，移动网络与 CPU 都更轻。
- 风险：低。首次听到某句语音时可能比原来晚几百毫秒（走 `<audio>` 兜底，通常仍能及时播）。

## 关键数字

静态资源 gzip 前后（level 6，python 实测）：

| 文件 | 原始 | gzip 后 |
|---|---:|---:|
| assets/index-6bJcRSRA.js | 405,596 | 135,905（34%） |
| assets/index-C3oGkNnl.css | 73,544 | 18,831（26%） |
| table.css | 33,506 | 8,066（24%） |
| live-table.css | 24,508 | 6,627（27%） |
| rebuy.css | 2,995 | 1,231（41%） |
| table-ui.js | 12,999 | 5,246（40%） |
| live-table.js | 24,034 | 8,427（35%） |
| game-audio.js | 5,525 | 2,083（38%） |
| rebuy.js | 4,986 | 2,198（44%） |
| drag-touch.js | 4,169 | 1,327（32%） |
| 合计 | 591,862 | 189,941（32%） |

- 轮询强制全量：牌桌内约 1.2 秒/次 → 约 30 秒/次；大厅约 9 秒/次 → 约 30 秒/次。普通 sync 间隔（牌桌 120–200ms）未改。
- 根时钟重渲染：2 次/秒 → 1 次/秒。
- 音效预加载：约 378KB / 25 个文件 → 约 130KB / 11 个文件。
- 倒计时环重绘：约 30fps → 约 20fps。

## 跳过项及原因
- 快照响应缓存：含 `time`/在线状态，时钟偏移风险，跳过（用异步 gzip 替代）。
- 快照字段削减（牌桌页不带俱乐部消息等）：无法从压缩 bundle 确证前端依赖，跳过，留待有前端源码时做。
- React.memo / 组件级渲染隔离、乐观更新、SSE/WebSocket 推送、服务端增量落库：属第二批结构性优化，需要前端源码，本批不动。

## 部署步骤
1. 把本目录 8 个文件按相对路径覆盖到项目对应位置（`server.mjs`、`web/index.html`、`web/table-ui.js`、`web/live-table.js`、`web/game-audio.js`、`web/live-table.css`、`web/table.css`、`web/assets/index-6bJcRSRA.js`）。`bot.mjs` 不用动。
2. 版本号已全部 bump（bundle `?table=38`、table.css `?v=18`、live-table.css `?v=20`、table-ui `?v=32`、live-table `?v=28`、game-audio `?v=8`），玩家刷新页面即可拿到新文件，无需清缓存；服务端重启后生效。
3. 以后每次改带 `?v=`/`?table=` 的文件，记得 bump 版本号，否则长缓存会让玩家一直用旧文件。

## 回滚
- 任一文件出问题，单独换回仓库原文件即可，各改动互不依赖；但注意版本号：若只回滚某个 JS/CSS 而保留 bump 后的引用，浏览器会按新版本号请求旧内容（无害，只是多一次下载）。整体回滚则 8 个文件全部换回原版并重启服务端。

## 验证情况
- 所有替换均先验证原串在文件中唯一出现（bundle 3 处、其余文件逐处 assert），改动后 diff 逐项核对过；原文件 CRLF/LF 换行风格保持不变。
- JS 文件做了括号平衡粗检（{}、()、[] 计数相等）。
- 未运行仓库任何代码（按约束只做静态检查），上线前建议本地启动后在手机上实测一局：发牌/飞筹码动画、倒计时环、音效与语音、操作响应。
