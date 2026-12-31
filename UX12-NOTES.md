# perf30 资料卡数据修复 + 删编辑资料按钮

基线：perf29（GitHub e1d52ca）。累积包，单独部署即可。

## 根因

用户截图总手数 0、胜率/入池率/摊牌胜率全「—」，且点自己头像弹
「不能选择自己」toast。两症状同源：`playerCard` 命令在服务端报错，
前端回落到本桌 score（新桌为 0）显示；bundle 的 api() 会把一切
非 sync 错误弹 toast，旧服务端（perf28 及以前，无 playerCard 命令）
对查自己正是回「不能选择自己」。即部署时服务端进程未重启的典型
新前端+旧服务端混合。另 perf29 口径本身也脆弱：只聚合现存房间
score，房间关闭后数据不再可靠，摊牌计数 perf29 前没有。

## 改动

1. **生涯统计挂 user.stats**（hands/won/vpip/sd/sdWon）：房间关闭/
   删除不丢。`complete()` 结算时增量维护（仅已回填用户）。
2. **历史回填**：首次查资料卡时从 SQLite `hands` 归档表扫描该玩家
   全部历史手牌重算（含摊牌胜率，perf29 前的手牌也能算），结果存
   user.stats 并随 commit 落库；之后增量维护，不再全表扫描。
   返回时与现存房间 score 聚合逐项取大，兜底归档缺失的极早期手牌。
   未回填用户结算时不增量（回填会扫到已归档的该手），防重复计数。
3. **删除「编辑资料」按钮**（签名 ✎ 编辑保留）。
4. **playerCard 改静默直连请求**：绕开 api() 的错误 toast，旧服务端
   混合时点自己头像不再弹「不能选择自己」，静默回落本桌 score。

## 实现

- 服务端 `server.mjs`：complete() 生涯增量、playerCard 回填+取大。
- `web/table-ui.js`：删编辑资料按钮、playerCard 静默 fetch。
- Bundle 2 处补丁（各断言唯一）：标题 perf30、`table-ui.js?v=49`。
  版本号 bundle `?table=51`。table.css 未改（v33）。

## 验证

- 静态：server/table-ui/bundle `node --check` 全过；与 perf29 diff
  仅 4 文件 + 本说明。
- 运行时（隔离实例，全量仓库 + perf30 覆盖，临时数据/端口 3508）：
  双人跟注到摊牌打 3 手——先查后打的用户（增量路径）与打后首查的
  用户（归档回填路径）数据均正确（hands=3、vpip/sd/sdWon 与胜负
  一致）；关房后数据仍在；重启服务端后数据仍在；首页与新版
  bundle/table-ui/table.css 全 200，线上 bundle 含 perf30 标记、
  table-ui 无「编辑资料」。
- 未验证：真机资料卡数据观感，需用户截图确认（务必重启服务端）。

## 部署 / 回滚

停服 → 项目目录 `git pull` → **重启进程**（服务端有改动，不重启
正是本次数据为 0 的原因）→ 关标签页重开（防缓存）。
标记「桌面设置 · perf30」。首次打开资料卡会扫一遍归档手牌回填，
手牌很多时可能稍慢，之后即时。
回滚 revert 本次 commit 或 perf29 包覆盖 + 重启；user.stats 数据
保留，旧版忽略，无数据迁移。
