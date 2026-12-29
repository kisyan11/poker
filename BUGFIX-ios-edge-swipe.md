# iOS Safari 边缘返回手势守卫（2026-12-29）

## 背景
iOS Safari 从屏幕最边缘起手的系统返回手势在浏览器层处理，网页无法 preventDefault 拦截。
上一版的触摸手势只能处理稍靠内侧起手的滑动。

## 方案：history 守卫（web/drag-touch.js 新增段）
- 在牌局内（hash 路由 room/*）时，额外压入一条与当前 hash 相同的 history 记录（守卫条目，
  state 带 riverGuard 标记，depth 与应用路由逻辑兼容）。
- 边缘右滑/浏览器后退先弹出守卫条目，路由仍停留在本房间；脚本检测到守卫被弹出后
  重新布防，并打开左侧抽屉——效果与页面内右滑一致，不再退回好友桌。
- 通过房间菜单离开走 replaceState 到 home，不受守卫影响；房间外守卫不工作。
- 副作用：牌局内按浏览器后退键也会打开左侧抽屉而非离开（与滑动语义一致，离开请用房间菜单）。

## 附加：添加到主屏幕
index.html 增加 mobile-web-app-capable / apple-mobile-web-app-capable 元标签。
从主屏幕以独立模式打开时没有 Safari 边缘手势，滑动完全由页面接管，体验最完整。

## 部署
覆盖 web/drag-touch.js、web/index.html（累积包含此前全部优化与修复）。玩家刷新生效；
已添加到主屏幕的需重新添加一次以获得独立模式。

## 修正（perf7）：守卫未布防
初版只在 hashchange 和页面加载时布防，但应用内导航用 pushState/replaceState，
不会触发 hashchange——从大厅进房间时守卫根本没布上，所以边缘滑动仍退出。
修正：包装 history.pushState/replaceState，导航后自动布防；另加 1 秒轮询兜底检查
（已布防或不在房间时为空操作）。drag-touch 版本号 bump 到 v5。

## 再修正（perf8）：popstate 兜底陷阱 + 诊断
perf7 后仍退出，说明守卫条目在该环境仍未生效（原因待实测确认）。
增加第二道防线：监听 popstate，若从房间路由后退到非房间路由（只可能是浏览器后退/
边缘滑动，主动离开走 replaceState 不触发 popstate），立即 history.forward() 回到房间，
重新布防并打开左侧抽屉。可能有极短暂的好友桌闪现。
另加可选诊断浮层：控制台执行 localStorage.riverDebug='1' 后刷新，左下角显示
route/guard/armed/history 长度与最近事件日志，截图即可定位。drag-touch v6。
