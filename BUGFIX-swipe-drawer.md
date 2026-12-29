# Bug 修复：移动端牌局内左右滑动展开抽屉（2026-12-29）

## 问题
移动端牌局内从左向右滑，返回到好友桌界面；正确行为是展开左侧抽屉。右侧向左滑同样应展开右侧抽屉。

## 根源
`web/drag-touch.js` 的手势逻辑只接受鼠标（`pointerType !== 'mouse'` 直接 return），
它是给桌面端拖拽模拟用的。移动端触摸没有任何打开抽屉的手势处理，
左边缘右滑被浏览器当作历史后退（hash 路由回退到好友桌）。

## 修复
1. `web/drag-touch.js`：接受 touch 指针。牌局内在左 40% 区域向右滑（≥48px、横向主导）
   打开左侧抽屉（战绩，`.rf-rank`），右 40% 区域向左滑打开右侧抽屉（牌谱，`.rf-history`），
   与桌面端拖拽逻辑一致。滑动中 preventDefault  claim 手势，阻止浏览器后退；
   触摸的原生纵向滚动不受影响，抽屉打开后反向滑动关闭仍走抽屉原有 touch 处理。
   滑动结束抑制误触 click。输入框/滑杆上不触发。
2. `web/table.css`：`html, body {overscroll-behavior-x: none}`，阻止横向滚动链到浏览器导航。
3. `web/index.html`：drag-touch v3、table.css v20，玩家刷新生效。

## 注意
- 屏幕正中 20% 区域滑动不触发（与桌面端一致，避免误触操作按钮）。
- iOS Safari 从屏幕最边缘起手的系统返回手势可能仍优先于网页手势；
  从稍靠内侧起手即可。若实测仍被系统手势抢占，可再考虑 history 守卫方案。

## 部署
覆盖 web/drag-touch.js、web/table.css、web/index.html（本包为累积版，含前三批性能优化+发两次修复）。
