const files = {
  'deal-card': 'deal-card.mp3',
  'board-card': 'board-card.mp3',
  'flop-card': 'flop-card.mp3',
  'street-card': 'street-card.mp3',
  'player-turn': 'player-turn.mp3',
  'chips-to-pot': 'chips-to-pot.mp3',
  'chips-to-table': 'chips-to-table.mp3',
  check: 'check.mp3',
  fold: 'fold.mp3',
  'time-warning': 'time-warning.mp3',
  'time-over': 'voice_timeOver.mp3',
  'voice-ruzuo': 'voice_ruzuo.mp3',
  'voice-lizuo': 'voice_lizuo.mp3',
//  win: 'win.mp3',
//  loss: 'loss.mp3',
  'voice-allin-boy': './cn/allin_boy.mp3',
  'voice-allin-girl': './cn/allin_girl.mp3',
  'voice-bet-boy': './cn/bet_boy.mp3',
  'voice-bet-girl': './cn/bet_girl.mp3',
  'voice-call-boy': './cn/call_boy.mp3',
  'voice-call-girl': './cn/call_girl.mp3',
  'voice-check-boy': 'voice-check-boy.mp3',
  'voice-check-girl': 'voice-check-girl.mp3',
  'voice-fold-boy': './cn/fold_boy.mp3',
  'voice-fold-girl': './cn/fold_girl.mp3',
  'voice-raise-boy': './cn/raise_boy.mp3',
  'voice-raise-girl': './cn/raise_girl.mp3',
}

// 手机浏览器对 <audio> 的启动延迟明显。这里优先用 Web Audio 提前解码成
// AudioBuffer，播放时只创建 BufferSourceNode（延迟很低，可同时叠放多个音效）；
// 不支持/解码失败时再退回原来的 <audio> 方式。
const buffers = new Map()
const loading = new Set()
const failed = new Set()
const media = new Map()
let context = null
let contextFailed = false
let unlockBound = false
let lastResume = 0
let userActivated = typeof navigator !== 'undefined' && !!navigator.userActivation?.hasBeenActive

const volumeOf = (name) => name.startsWith('voice-') ? 0.68 : 0.58
const urlFor = (file) => new URL(`./assets/sounds/${file}`, import.meta.url).href

function bindUnlock() {
  if (unlockBound || typeof window === 'undefined') return
  unlockBound = true
  const unlock = () => {
    userActivated = true
    if (context && context.state !== 'running') context.resume().catch(() => {})
  }
  for (const type of ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'keydown']) {
    window.addEventListener(type, unlock, { capture: true, passive: true })
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock() }, { passive: true })
}

function makeContext() {
  if (context || contextFailed) return context
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) { contextFailed = true; return null }
  try { context = new Ctor({ latencyHint: 'interactive' }) }
  catch { try { context = new Ctor() } catch { contextFailed = true; context = null } }
  if (context) bindUnlock()
  return context
}

function decode(ctx, data) {
  return new Promise((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(data, resolve, reject)
      if (p && p.then) p.then(resolve, reject)
    } catch (error) { reject(error) }
  })
}

function load(name) {
  const file = files[name]
  if (!file || buffers.has(name) || loading.has(name) || failed.has(name)) return
  const ctx = makeContext()
  if (!ctx) return
  loading.add(name)
  fetch(urlFor(file))
    .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.arrayBuffer() })
    .then((data) => decode(ctx, data))
    .then((buffer) => { if (buffer) buffers.set(name, buffer) })
    .catch(() => failed.add(name))
    .finally(() => loading.delete(name))
}

// 只预加载高频核心音效；语音类（voice-*）首次播放时由 playGameSound 按需加载。
// preloaded 保证整个会话只预加载一次（音效关闭时调用不置位，开启后仍可预加载）。
let preloaded = false
const coreSounds = ['deal-card','board-card','flop-card','street-card','player-turn',
  'chips-to-pot','chips-to-table','check','fold','time-warning','time-over']
export function preloadGameSounds(enabled = true) {
  if (!enabled || preloaded || typeof Audio === 'undefined') return
  preloaded = true
  const ctx = makeContext()
  if (ctx) {
    for (const name of coreSounds) load(name)
    return
  }
  for (const name of coreSounds) {
    if (media.has(name)) continue
    const audio = new Audio(urlFor(files[name]))
    audio.preload = 'auto'
    audio.volume = volumeOf(name)
    audio.load()
    media.set(name, audio)
  }
}

function playWithElement(name) {
  const file = files[name]
  let el = media.get(name)
  if (!el) {
    el = new Audio(urlFor(file))
    el.preload = 'auto'
    el.volume = volumeOf(name)
    el.load()
    media.set(name, el)
  }
  if (el.paused || el.ended) {
    try { el.currentTime = 0 } catch {}
    el.play().catch(() => {})
  } else {
    const copy = el.cloneNode()
    copy.volume = el.volume
    copy.play().catch(() => {})
  }
}

function playBuffer(ctx, buffer, name) {
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const gain = ctx.createGain()
  gain.gain.value = volumeOf(name)
  source.connect(gain)
  gain.connect(ctx.destination)
  source.start(0)
}

export function playGameSound(name, enabled = true) {
  const file = files[name]
  if (!enabled || !file || typeof Audio === 'undefined') return
  const ctx = makeContext()
  const buffer = buffers.get(name)
  if (ctx && buffer) {
    try {
      if (ctx.state === 'running') { playBuffer(ctx, buffer, name); return }
      if (userActivated) {
        // 未解锁时不要把声音排入 suspended 的 AudioContext（恢复后会延迟一起爆响）。
        if (Date.now() - lastResume > 800) {
          lastResume = Date.now()
          ctx.resume().then(() => { if (ctx.state === 'running') playBuffer(ctx, buffer, name) }).catch(() => {})
        }
        return
      }
    } catch {}
  }
  if (ctx && !buffers.has(name) && !failed.has(name)) load(name)
  playWithElement(name)
}

export function playActionVoice(action, seat, enabled = true) {
  const voice = Number(seat) % 2 === 0 ? 'boy' : 'girl'
  playGameSound(`voice-${action}-${voice}`, enabled)
}
