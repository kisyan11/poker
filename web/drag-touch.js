(() => {
  const threshold = 48
  let gesture = null
  let suppressClickUntil = 0

  document.addEventListener('click', event => {
    if (!event.isTrusted || performance.now() >= suppressClickUntil) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)

  function scrollTarget(target, frame) {
    for (let node = target; node && node !== frame; node = node.parentElement) {
      const style = getComputedStyle(node)
      const vertical = /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2
      const horizontal = /auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 2
      if (vertical || horizontal) return {node, vertical, horizontal}
    }
    return null
  }

  document.addEventListener('pointerdown', event => {
    if (event.isPrimary === false) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.pointerType !== 'mouse' && event.pointerType !== 'touch') return
    const target = event.target instanceof Element ? event.target : event.target.parentElement
    const frame = target?.closest('.frame')
    if (!frame || target.closest('input,textarea,select,[contenteditable="true"],[role="slider"]')) return

    const overlay = target.closest('.table-overlay')
    const drawer = target.closest('.table-drawer')
    const bounds = frame.getBoundingClientRect()
    const inRoom = !!frame.querySelector('.page-room')
    const edgeRange = bounds.width * 2 / 5
    const edge = !overlay && inRoom
      ? event.clientX <= bounds.left + edgeRange ? 'left'
        : event.clientX >= bounds.right - edgeRange ? 'right' : ''
      : ''

    gesture = {
      touch: event.pointerType === 'touch',
      x: event.clientX,
      y: event.clientY,
      mode: '',
      edge,
      side: overlay && drawer ? overlay.classList.contains('from-left') ? 'left' : 'right' : '',
      scroll: scrollTarget(target, frame),
      scrollLeft: 0,
      scrollTop: 0,
      frame
    }
    if (gesture.scroll) {
      gesture.scrollLeft = gesture.scroll.node.scrollLeft
      gesture.scrollTop = gesture.scroll.node.scrollTop
    }
  }, true)

  document.addEventListener('pointermove', event => {
    if (!gesture) return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (gesture.touch) {
      // In-room horizontal swipe from either side opens that side's drawer
      // (handled on pointerup); claim the gesture so the browser does not
      // treat a left-edge swipe as history-back navigation.
      if (gesture.edge && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) event.preventDefault()
      return
    }
    if (!gesture.mode) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return
      document.body.classList.add('drag-touch-active')
      if (Math.abs(dx) > Math.abs(dy) * 1.2 && (gesture.edge || gesture.side)) {
        gesture.mode = 'drawer'
      } else if (gesture.scroll && (Math.abs(dy) > Math.abs(dx) ? gesture.scroll.vertical : gesture.scroll.horizontal)) {
        gesture.mode = 'scroll'
        gesture.axis = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal'
      } else {
        gesture.mode = 'ignore'
      }
    }
    if (gesture.mode === 'scroll') {
      if (gesture.axis === 'vertical') gesture.scroll.node.scrollTop = gesture.scrollTop - dy
      else gesture.scroll.node.scrollLeft = gesture.scrollLeft - dx
      event.preventDefault()
    } else if (gesture.mode === 'drawer') {
      event.preventDefault()
    }
  }, {capture: true, passive: false})

  document.addEventListener('pointerup', event => {
    if (!gesture) return
    const active = gesture
    gesture = null
    document.body.classList.remove('drag-touch-active')
    if (active.mode === 'scroll' || active.mode === 'drawer') {
      suppressClickUntil = performance.now() + 350
    }
    if (!active.touch && active.mode !== 'drawer') return

    const dx = event.clientX - active.x
    const dy = event.clientY - active.y
    if (active.touch) {
      // Drawer close on touch is handled by the drawer's own touch handler;
      // here a swipe from either side of the room opens that side's drawer.
      if (active.edge && Math.abs(dx) >= threshold && Math.abs(dx) >= Math.abs(dy) * 1.35) {
        suppressClickUntil = performance.now() + 350
        if (active.edge === 'left' && dx > 0) active.frame.querySelector('.rf-rank')?.click()
        if (active.edge === 'right' && dx < 0) active.frame.querySelector('.rf-history')?.click()
      }
      return
    }
    if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.35) return
    if (active.side) {
      const closing = active.side === 'left' ? dx < 0 : dx > 0
      if (closing) active.frame.querySelector('.table-overlay .drawer-x')?.click()
      return
    }
    if (active.edge === 'left' && dx > 0) active.frame.querySelector('.rf-rank')?.click()
    if (active.edge === 'right' && dx < 0) active.frame.querySelector('.rf-history')?.click()
  }, true)

  const reset = () => {
    gesture = null
    document.body.classList.remove('drag-touch-active')
  }
  document.addEventListener('pointercancel', reset, true)
  window.addEventListener('blur', reset)
})()

/*
 * iOS Safari edge-swipe guard.
 * The system back gesture cannot be preventDefault-ed from web content, so
 * while in a room we keep one extra history entry with the same hash. An
 * edge swipe (or browser Back) pops that guard entry instead of leaving the
 * room; we then re-arm the guard and open the left drawer, matching the
 * in-page swipe behaviour. Leaving via the room menu still works because it
 * replaceState()s to home. Outside rooms the guard is inert.
 */
;(() => {
  const route = () => {
    try { return decodeURIComponent(location.hash.slice(1)) || 'home' } catch { return 'home' }
  }
  const inRoom = () => route().startsWith('room/')
  let armedFor = ''
  let lastRoute = route()
  const log = []
  window.__riverGuardLog = log
  const note = msg => { log.push(new Date().toISOString().slice(11, 19) + ' ' + msg); if (log.length > 30) log.shift() }
  const rawPush = history.pushState.bind(history)
  const rawReplace = history.replaceState.bind(history)

  function arm() {
    if (!inRoom()) { armedFor = ''; return }
    const current = route()
    if (history.state?.riverGuard === current) { armedFor = current; return }
    rawPush(
      { depth: (history.state?.depth || 0) + 1, riverGuard: current },
      '',
      '#' + current
    )
    armedFor = current
    note('armed ' + current)
  }

  // The app navigates with pushState/replaceState, which do NOT fire
  // hashchange, so arming on hashchange alone misses entering a room from
  // the lobby. Wrap both history methods and also poll as a belt-and-braces
  // check (arm() is a no-op when already armed or outside a room).
  history.pushState = (...args) => { rawPush(...args); setTimeout(arm, 0) }
  history.replaceState = (...args) => { rawReplace(...args); setTimeout(arm, 0) }
  setInterval(() => { arm(); lastRoute = route() }, 250)
  window.addEventListener('hashchange', () => setTimeout(arm, 0))
  window.addEventListener('popstate', () => {
    const now = route()
    note('popstate ' + lastRoute + ' -> ' + now + ' guard=' + (history.state?.riverGuard || '-'))
    // Fallback trap: a Back navigation out of a room (edge swipe when the
    // guard entry was missing for any reason) goes forward again and opens
    // the drawer. Intentional leaving uses replaceState, which never fires
    // popstate, so this only catches browser Back / edge swipe.
    if (lastRoute.startsWith('room/') && !now.startsWith('room/')) {
      note('trap: forward back into ' + lastRoute)
      history.forward()
      setTimeout(() => {
        arm()
        document.querySelector('.frame .rf-rank')?.click()
      }, 120)
      return
    }
    lastRoute = now
    if (!inRoom()) { armedFor = ''; return }
    if (history.state?.riverGuard === route()) { armedFor = route(); return }
    // Guard entry was popped by edge swipe / browser Back while staying in
    // the same room: stay, re-arm, and open the left drawer instead.
    const wasArmed = armedFor === route()
    arm()
    if (wasArmed) {
      setTimeout(() => document.querySelector('.frame .rf-rank')?.click(), 60)
    }
  })
  // Opt-in on-screen diagnostics: localStorage.riverDebug = '1', then reload.
  if (localStorage.getItem('riverDebug') === '1') {
    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99999;background:#000c;color:#7f7;' +
      'font:10px monospace;padding:4px 6px;border-radius:4px;pointer-events:none;white-space:pre-wrap;max-width:70vw'
    document.body.appendChild(box)
    setInterval(() => {
      box.textContent = 'route=' + route() + ' guard=' + (history.state?.riverGuard || '-') +
        ' armed=' + (armedFor || '-') + ' len=' + history.length + '\n' + log.slice(-4).join('\n')
    }, 500)
  }
  setTimeout(arm, 0)
})()
