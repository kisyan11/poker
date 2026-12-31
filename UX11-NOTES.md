# perf29 玩家资料卡 + 弹窗半透明

基线：perf28（GitHub 4370efc）。累积包，单独部署即可。

## 改动

1. **点击头像资料卡**（自己/他人/陪练统一，bundle `wy` 委托手写模块
   `RiverTable.PlayerCard`，模块缺失回落旧弹窗）：深绿半透明圆角卡片，
   大头像 + 性别图标（男♂蓝/女♀粉，保密不显示）+ 昵称、ID + 钻石数、
   签名（空时显示「这家伙很懒，什么信息都没留」）；数据条
   总手数/胜率/入池率/摊牌胜率（青色数值）；下部两行 5 个大表情，
   点击发到牌桌聊天并关闭弹窗（不在牌桌时不显示表情区）。
   - 自己：签名旁 ✎ 可直接编辑保存（`profile` 命令）；底部「编辑资料」。
   - 他人：保留加好友/发消息、备注（昵称/笔记/标签）、屏蔽入口。
   - 陪练：显示「电脑陪练」，数据用本桌 score，无签名/钻石。
2. **数据口径**：服务端新增只读命令 `playerCard`（允许查自己），返回
   性别/签名/钻石与生涯聚合数据——聚合该玩家在全部房间 score 的
   hands/won/vpip/sd/sdWon。胜率=赢池手数/总手数，入池率=VPIP/总手数，
   摊牌胜率=摊牌赢池/进入摊牌。score 新增 `sd/sdWon` 字段，结算时
   摊牌未弃牌计数；**历史手牌没有摊牌计数，摊牌胜率从本版起累计**，
   旧数据分母为 0 时显示「—」。房间被删除后其 score 不再计入聚合。
3. **弹窗半透明**：桌面设置、规则说明弹窗改深色 rgba 背景 +
   `backdrop-filter: blur(10px) saturate(1.2)` 毛玻璃，内部卡片同步
   半透明；资料卡同风格（blur 12px）。模糊半径克制，保移动端性能。

## 实现

- 服务端 `server.mjs`：score 建字段 sd/sdWon、complete() 摊牌计数、
  accountAction 新增 playerCard（在「不能选择自己」校验之前）。
- `web/table-ui.js`：新增 PlayerCard 组件并导出。
- `web/table.css`：pc-* 资料卡样式 + 三弹窗半透明覆盖（文件末尾追加）。
- Bundle 3 处补丁（各断言唯一）：标题 perf29、`table-ui.js?v=48`、
  `wy` 开头委托 PlayerCard。版本号 bundle `?table=50`、table.css v33。

## 验证

- 静态：server/table-ui/bundle `node --check` 全过；与 perf28 diff
  仅 5 文件 + 本说明。
- 运行时（隔离实例，全量仓库 + perf29 覆盖，临时数据/端口 3507）：
  首页与新版 table-ui/table.css/bundle 全 200 且含 perf29/PlayerCard/pc-card；
  注册后 playerCard 查自己返回性别/签名/钻石 3/零数据；profile 改签名
  后 playerCard 同步；双人跟注到摊牌一手后双方 stats 正确
  （hands=1，入池方 vpip=1，双方 sd=1，赢家 won=1/sdWon=1）；
  表情 chat 命令无错误。
- 未验证：真机半透明/毛玻璃观感与文字对比度、资料卡布局，需截图确认。

## 部署 / 回滚

停服 → 项目目录 `git pull` → 重启进程 → 关标签页重开（防缓存）。
标记「桌面设置 · perf29」。服务端有改动，必须重启进程。
回滚 revert 本次 commit 或 perf28 包覆盖 + 重启；sd/sdWon 数据保留，
旧版忽略，无数据迁移。
