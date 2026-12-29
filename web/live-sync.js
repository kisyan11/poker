// live-sync.js — SSE 推送客户端（第三批性能优化）
//
// 协议（与服务端约定）：GET /events?view=<6 位房间 id 或空>&tab=<tab id>，
// cookie 鉴权；事件 `event: sync`，data 为 {"revision":N}；20 秒心跳注释。
// 本模块只负责 EventSource 生命周期与信号合并，不拉快照：收到信号后调用
// bundle 钩子传入的 onSignal 回调，由 bundle 复用原有 ne("sync") 拉取。
//
// 降级原则：任何情况下（无 EventSource / kill switch / 连接失败 / 页面隐藏）
// isConnected() 返回 false，bundle 的 delay() 钩子随即恢复原轮询间隔，
// 行为与没有本模块时一致。纯轮询永远是兜底，本模块不接管数据通路。
//
// kill switch：localStorage.setItem('riverSse','off') 后完全禁用（下一次
// tick/delay 检查时生效，≤ 一个轮询间隔）；删除该键或设为其他值恢复。
(function () {
  'use strict';
  if (window.RiverSync) return;

  // ---- 可调参数 ----
  var FALLBACK_DELAY = 10000; // SSE 已连接时轮询拉长到的兜底间隔（在线心跳+对账）
  var DEBOUNCE_MS = 30;       // 信号合并窗口：窗口内多次信号只触发一次 sync
  var BACKOFF_MIN = 1000;     // 重连退避起点，逐次翻倍
  var BACKOFF_MAX = 30000;    // 退避上限
  var FAIL_LIMIT = 6;         // 连续失败（从未 open 成功）达到此次数后暂停重连
  var FAIL_PAUSE = 180000;    // 暂停时长 3 分钟（旧服务端无 /events 时防空转）
  var BUSY_RETRY_MS = 250;    // onSignal 返回 false（sync 进行中/未 boot）时的重试间隔
  var BUSY_RETRY_MAX = 40;    // 最多重试约 10 秒后放弃，靠兜底轮询补齐

  // ---- 状态 ----
  var es = null;              // 当前 EventSource
  var generation = 0;         // 连接代次，忽略已关闭连接的迟到事件
  var wantConnected = false;  // bundle 已 tick/connect 且未 disconnect
  var connected = false;      // 已 open 且未 error/close
  var view = '';
  var tab = '';
  var onSignal = null;
  var failures = 0;           // 连续未 open 成功的失败次数
  var suspendedUntil = 0;     // FAIL_PAUSE 截止时间戳
  var reconnectTimer = 0;
  var debounceTimer = 0;
  var syncInFlight = false;   // onSignal 返回的 Promise 未 settle
  var pendingSignal = false;  // sync 进行中又收到信号，结束后补一次
  var busyRetries = 0;
  var lastRevision = null;    // 仅供 status() 排查，不参与去重判定
  var openedAt = 0;           // 本次连接 open 时刻，识别「连上即断」循环

  function killSwitched() {
    try { return localStorage.getItem('riverSse') === 'off'; } catch (e) { return false; }
  }
  function supported() {
    return typeof window.EventSource === 'function';
  }

  // ---- 信号合并与分发 ----
  function signal(reason) {
    if (!onSignal) return;
    if (debounceTimer) return; // 窗口内已有待发信号，合并掉本次
    debounceTimer = window.setTimeout(function () {
      debounceTimer = 0;
      flush(reason);
    }, DEBOUNCE_MS);
  }

  function flush(reason) {
    if (!onSignal) return;
    if (syncInFlight) { pendingSignal = true; return; }
    var result;
    try { result = onSignal(reason); } catch (e) { return; }
    if (result === false) {
      // bundle 侧 sync 进行中或尚未 boot：稍后重试，不丢信号（有上限）。
      if (busyRetries < BUSY_RETRY_MAX) {
        busyRetries++;
        debounceTimer = window.setTimeout(function () {
          debounceTimer = 0;
          flush(reason);
        }, BUSY_RETRY_MS);
      } else {
        busyRetries = 0; // 放弃本次，兜底轮询会补齐
      }
      return;
    }
    busyRetries = 0;
    if (result && typeof result.then === 'function') {
      syncInFlight = true;
      var done = function () {
        syncInFlight = false;
        if (pendingSignal) { pendingSignal = false; signal('pending'); }
      };
      result.then(done, done);
    }
  }

  // ---- 连接管理 ----
  function closeEs() {
    generation++;
    connected = false;
    if (es) {
      try { es.close(); } catch (e) { /* ignore */ }
      es = null;
    }
  }

  function clearReconnect() {
    if (reconnectTimer) { window.clearTimeout(reconnectTimer); reconnectTimer = 0; }
  }

  function open() {
    if (!wantConnected || es || document.hidden) return;
    if (!supported() || killSwitched()) return;
    if (Date.now() < suspendedUntil) { scheduleReconnect(suspendedUntil - Date.now()); return; }
    var gen = ++generation;
    var url = '/events?view=' + encodeURIComponent(view) + '&tab=' + encodeURIComponent(tab);
    var source;
    try { source = new window.EventSource(url); } catch (e) { onFailure(false); return; }
    es = source;

    source.onopen = function () {
      if (gen !== generation) return;
      connected = true;
      openedAt = Date.now();
      // 注意：failures 不在此清零，连上即断（存活 <5 秒）仍计入失败退避，
      // 防止服务端接受连接后立即关闭时以 1 秒节奏空转。存活够久后由
      // onFailure 的 wasConnected 分支清零。
      suspendedUntil = 0;
      // 连接（重）建立后补一次 sync：覆盖断线/隐藏/view 切换期间错过的变化。
      signal('open');
    };
    source.addEventListener('sync', function (event) {
      if (gen !== generation) return;
      try {
        var data = JSON.parse(event.data);
        if (data && typeof data.revision === 'number') lastRevision = data.revision;
      } catch (e) { /* data 形状异常也照样触发 sync，以服务端快照为准 */ }
      signal('sync');
    });
    source.onerror = function () {
      if (gen !== generation) return;
      var wasConnected = connected;
      // 主动 close，阻止浏览器原生自动重连（其节奏不受退避/暂停策略控制，
      // 旧服务端 404 时会按浏览器默认间隔反复请求）。
      closeEs();
      onFailure(wasConnected);
    };
  }

  // 调用前已校验连接代次（onerror 先 closeEs 会递增代次，故此处不再校验）。
  function onFailure(wasConnected) {
    if (wasConnected && Date.now() - openedAt >= 5000) {
      // 已建立且存活够久的连接断开：立即 sync 一次确认最新状态；此后到
      // 下一次兜底轮询触发前（≤ FALLBACK_DELAY）若再有变化，最迟由那次
      // 轮询补齐，之后 delay() 恢复原快速轮询间隔。
      failures = 0;
      signal('disconnect');
      scheduleReconnect(BACKOFF_MIN);
      return;
    }
    if (wasConnected) signal('disconnect'); // 连上即断：补 sync 后走失败退避
    failures++;
    if (failures >= FAIL_LIMIT) {
      // 连续多次连 open 都没成功：大概率服务端尚无 /events（404/未部署）。
      // 暂停重连一段时间，期间纯轮询；暂停结束后自动再试。
      failures = 0;
      suspendedUntil = Date.now() + FAIL_PAUSE;
      scheduleReconnect(FAIL_PAUSE);
      return;
    }
    var base = Math.min(BACKOFF_MAX, BACKOFF_MIN * Math.pow(2, failures - 1));
    scheduleReconnect(base);
  }

  function scheduleReconnect(base) {
    clearReconnect();
    if (!wantConnected || document.hidden) return;
    // ±25% 随机抖动，避免多标签页/多玩家同刻重连。
    var wait = Math.round(base * (0.75 + Math.random() * 0.5));
    reconnectTimer = window.setTimeout(function () {
      reconnectTimer = 0;
      open();
    }, wait);
  }

  // 确保连接与 (view, tab, onSignal) 一致。bundle 每次轮询都会 tick，
  // 因此这里必须廉价且幂等：连接正常或退避等待中时不做任何事。
  function ensure(nextView, nextTab, nextOnSignal) {
    var viewChanged = nextView !== view || nextTab !== tab;
    view = nextView || '';
    tab = nextTab || '';
    if (nextOnSignal) onSignal = nextOnSignal;
    wantConnected = true;
    if (!supported() || killSwitched()) { clearReconnect(); closeEs(); return; }
    if (document.hidden) return; // visible 时由 visibilitychange 恢复
    if (viewChanged) {
      // view 变化：旧订阅作废，立即按新 view 重建（不等退避/暂停）。
      clearReconnect();
      closeEs();
      failures = 0;
      suspendedUntil = 0;
    }
    if (!es && !reconnectTimer) open();
  }

  function disconnect() {
    wantConnected = false;
    clearReconnect();
    closeEs();
    if (debounceTimer) { window.clearTimeout(debounceTimer); debounceTimer = 0; }
    pendingSignal = false;
    busyRetries = 0;
  }

  // ---- 环境事件（模块自理，不需 bundle 钩子） ----
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      // 后台断开：省电、释放服务端连接；轮询侧 hidden 间隔 3800ms 不变。
      clearReconnect();
      closeEs();
    } else if (wantConnected) {
      failures = 0;
      suspendedUntil = 0;
      open(); // open 成功后 signal('open') 补 sync
    }
  });

  window.addEventListener('hashchange', function () {
    // 路由变化时不等下一次轮询 tick（SSE 正常时最长 10 秒）就重建订阅。
    // 解析口径与 bundle ka() 一致：#room/<id> → view=id，其余 → ""。
    if (!wantConnected) return;
    var hash;
    try { hash = decodeURIComponent(location.hash.slice(1)) || 'home'; }
    catch (e) { hash = 'home'; }
    var parts = hash.split('/');
    var nextView = parts[0] === 'room' ? (parts[1] || '') : '';
    if (nextView !== view) ensure(nextView, tab, onSignal);
  });

  window.addEventListener('online', function () {
    if (!wantConnected || document.hidden) return;
    failures = 0;
    suspendedUntil = 0;
    clearReconnect();
    open();
  });

  window.addEventListener('pagehide', function () {
    // 释放服务端连接；bfcache 恢复时 pageshow 重连（wantConnected 保留）。
    clearReconnect();
    closeEs();
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted && wantConnected && !document.hidden) open();
  });

  // ---- 对外接口 ----
  window.RiverSync = {
    // bundle 轮询入口调用：上报当前 view/tab 与信号回调，幂等。
    tick: ensure,
    // 与 tick 相同语义的显式连接入口（供将来源码集成/调试使用）。
    connect: ensure,
    disconnect: disconnect,
    isConnected: function () {
      return connected && !!es && es.readyState === 1;
    },
    // bundle 调度钩子：SSE 正常时把轮询间隔拉长到兜底值，否则原样返回。
    delay: function (original) {
      if (connected && !document.hidden && !killSwitched()) {
        return Math.max(original, FALLBACK_DELAY);
      }
      return original;
    },
    // 调试用状态快照（控制台 RiverSync.status()）。
    status: function () {
      return {
        supported: supported(),
        killSwitched: killSwitched(),
        connected: this.isConnected(),
        view: view,
        failures: failures,
        suspended: Date.now() < suspendedUntil,
        lastRevision: lastRevision
      };
    }
  };
})();
