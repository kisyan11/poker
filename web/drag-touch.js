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
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.isPrimary === false) return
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
    if (active.mode !== 'drawer') return

    const dx = event.clientX - active.x
    const dy = event.clientY - active.y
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
