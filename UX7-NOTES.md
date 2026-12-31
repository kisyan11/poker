# perf25：删除按钮鼠标悬停文字提示

基线：perf24（GitHub `6d598a4`）。用户要求删除按钮位置鼠标悬停的文字提示（原生 `title` tooltip）。

## 审计结论

前端没有自定义 tooltip 组件（无 `data-tooltip`/`attr(title)` 悬停样式），悬停文字全部来自原生 `title` 属性。`title` 在代码里大多是弹窗/抽屉/确认框的标题 prop（如「桌面设置 · perf25」），不是悬停提示，保留不动。图片 `alt`、输入框 `placeholder` 未动；`aria-label` 无障碍属性保留或补齐，不影响视觉。

## 移除范围（原生 title 属性）

手写模块：
- `web/live-table.js`：玩家头像按钮（玩家名）、点击亮牌、庄家 D 标（2 处，改 `aria-label`）、弃牌 F / 加注 R·已封注 / 跟注 C 快捷键提示。
- `web/table-ui.js`：剩余时间时钟、复制房间 ID、邀请好友（host 按钮）、牌桌工具图标（菜单/铃铛/购物车/记录/排名/聊天/表情等，`icon()` 统一）、安全卫士盾牌。

Bundle（6 处最小补丁，逐处断言唯一）：
- 标题标记 perf24 → perf25；`table-ui.js?v=43` → `v=44`。
- 旁观者头像按钮 `title:u.name` → `aria-label`。
- 实时排名：积分汇总、玩家名、入池率三处 DOM `title` 删除（`aria-label` 已有）。

版本号：bundle `?table=45` → `46`（`web/index.html`）；`live-table.js?v=32` → `33`（`table-ui.js` import）。服务端未改动。

保留说明：保险面板的 outs/赔率是面板内常驻文字，不是悬停提示，未动；弹窗标题、确认框标题保留。

## 部署

停服 → 项目目录 `git pull` → 重启进程 → 浏览器关标签页重开（防缓存）。
标记：桌面设置标题「桌面设置 · perf25」；桌面端鼠标悬停任意按钮（工具图标、弃牌/加注/跟注、头像、盾牌）不再弹出文字提示。
回滚：revert 本次 commit 或 perf24 扁平包覆盖重启，无数据迁移。

## 验证

- 静态：全部 JS `node --check` 通过；与 perf24 diff 仅 bundle、`web/index.html`、`web/live-table.js`、`web/table-ui.js` + 本说明；grep 确认手写模块无 DOM `title` 残留（仅剩弹窗标题 prop），bundle 三处排名 DOM title 为 0。
- 运行时：隔离实例验证见交付报告。
- 未验证：真机/桌面浏览器实际悬停观感，需用户确认。

## 测试清单

1. 标记「桌面设置 · perf25」。
2. 桌面端悬停右上工具图标、左上菜单、盾牌、头像、弃牌/加注/跟注圆钮、复制房间 ID：无文字提示弹出。
3. 实时排名抽屉悬停积分/玩家名/入池率：无提示。
4. 弹窗标题、确认框、保险面板文字照常；按钮点击功能照常。
5. 保险/发两次/抽屉/设置保存回归。
