// perf20 牌桌设置（本机偏好）：记分牌单位 / 快捷加注 / 预留开关。
// 桌面颜色、牌背、牌面、音效、人声走服务端 prefs（跨设备），不在这里。
// 本模块只存 localStorage，旧服务端/新前端混搭也能用；模块缺失时
// live-table 的 import 会失败——故 table-ui 以动态兜底方式引用（见 table-ui）。
const KEY = 'riverTableSettings'
export const QUICK_DEFAULTS = {
  3: [50, 75, 100],
  4: [33, 50, 67, 100],
  5: [25, 33, 50, 67, 100]
}
export const BB_PRESETS = [2.5, 3, 3.5, 4, 5]
const DEFAULTS = {
  unit: 0,            // 0 常规数字 / 1 单位"万" / 2 大盲 BB
  quickCount: 4,
  quickRatios: { 3: [...QUICK_DEFAULTS[3]], 4: [...QUICK_DEFAULTS[4]], 5: [...QUICK_DEFAULTS[5]] },
  quickXbb: false,    // 翻前首次加注使用 XBB
  quickPotCall: true, // 底池计算包括跟注
  looseRaise: false,  // 松手加注（预留）
  luckDraw: false,    // 抽好运（预留）
  guessHand: false    // 猜手牌（预留）
}
function sanitize(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) }
  s.unit = [0, 1, 2].includes(s.unit) ? s.unit : 0
  s.quickCount = [3, 4, 5].includes(s.quickCount) ? s.quickCount : 4
  const ratios = {}
  for (const n of [3, 4, 5]) {
    const list = Array.isArray(s.quickRatios?.[n]) ? s.quickRatios[n] : QUICK_DEFAULTS[n]
    ratios[n] = Array.from({ length: n }, (_, i) => {
      const v = Number(list[i])
      return Number.isFinite(v) ? Math.min(300, Math.max(5, Math.round(v))) : QUICK_DEFAULTS[n][i]
    })
  }
  s.quickRatios = ratios
  for (const k of ['quickXbb', 'quickPotCall', 'looseRaise', 'luckDraw', 'guessHand'])
    s[k] = !!s[k]
  return s
}
let cache = null
const listeners = new Set()
export function tableSettings() {
  if (cache) return cache
  try { cache = sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')) }
  catch { cache = sanitize(null) }
  return cache
}
export function saveTableSettings(patch) {
  cache = sanitize({ ...tableSettings(), ...patch })
  try { localStorage.setItem(KEY, JSON.stringify(cache)) } catch {}
  for (const fn of [...listeners]) fn(cache)
  return cache
}
export function subscribeTableSettings(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
// 记分牌数字格式：format 为 bundle 的千分位格式化函数。
export function formatUnit(n, unit, bb, format) {
  if (!Number.isFinite(n)) return format(n)
  if (unit === 2 && bb > 0) return format(n / bb) + ' BB'
  if (unit === 1 && Math.abs(n) >= 10000) {
    const wan = n / 10000
    return (Math.round(wan * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '万'
  }
  return format(n)
}
// 快捷加注金额。ratio 为百分比（33 = 底池 33%）。
// potCall=true 时底池含跟注额（与 perf19 及以前行为一致），false 只按当前底池。
export function quickAmount(hand, choices, ratio, potCall = true) {
  const pot = hand.pot + (potCall ? choices.call : 0)
  const increment = Math.floor(pot * ratio / 100)
  return Math.max(choices.min, Math.min(choices.max, choices.target + increment))
}
export function ratioLabel(ratio) {
  const known = { 25: '1/4', 33: '1/3', 50: '1/2', 67: '2/3', 75: '3/4', 100: '1', 150: '1.5', 200: '2' }
  return known[ratio] || ratio + '%'
}
