# perf31 聊天发送后关闭抽屉

基线：perf30（GitHub dd21086）。累积包，单独部署即可。

## 审计

- 牌桌聊天是左侧抽屉（`TableChat`，手写模块 table-ui.js），内容为
  bundle 的 `Chat` 组件。文字（回车/发送按钮同为表单 submit）、
  快捷语、抽屉内表情、语音四条发送路径最终都走同一个 `send`
  回调；输入法组合中回车不触发 submit，空内容在表单层拦截
  （`v.trim()` 判断 + 发送按钮 disabled）。
- 俱乐部聊天、私聊也用同一 `Chat` 组件，但不在抽屉里，未改。
- 资料卡表情、表情弹窗（Reactions）发送后本就关闭，未改。
- `cmd` 失败时 api() 弹 toast 并抛错；bundle Chat 只在
  `await send` 成功后才清空输入、收起表情区。

## 改动

`TableChat` 的 send 包装：`await cmd('chat', message)` 成功后
自动关闭抽屉——优先点抽屉自带关闭键，走其滑出动画（215ms
后卸载），找不到时回落 `close()`。失败抛错不关闭、输入保留，
可改后重发。文字/快捷语/表情/语音一致关闭。

## 实现

- `web/table-ui.js`：仅 `TableChat` send 包装。
- Bundle 2 处补丁（各断言唯一）：标题 perf31、`table-ui.js?v=50`。
  版本号 bundle `?table=52`。服务端未改。

## 验证

- 静态：table-ui/bundle/server `node --check` 全过；与 perf30
  diff 仅 3 文件 + 本说明。
- 运行时（隔离实例，全量仓库 + perf31 覆盖，临时数据/端口
  3509）：首页与新版 bundle/table-ui/table.css 全 200，含
  perf31 标记与关闭逻辑；API 建桌后文字/表情 chat 均 200，
  错误房间 chat 回 400 错误（前端据此抛错不关闭）。
- 未验证：真机抽屉滑出观感与输入法回车，需用户截图确认。

## 部署 / 回滚

停服 → 项目目录 `git pull` → 重启进程 → 关标签页重开（防缓存）。
标记「桌面设置 · perf31」。服务端未改，重启是为防旧进程混跑。
回滚 revert 本次 commit 或 perf30 包覆盖，无数据迁移。
