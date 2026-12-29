// 陪练（房间内的 bot）：命名、加入参数和行动策略。
// 只通过 decideBotAction() 与主服务交互，调整陪练强弱时改这个文件即可。
// 接口与服务端一致：botPlayer / preflopStrength / decideBotAction(h, p, opt, rankHand)，
// 服务端以 ./bot.mjs 导入本文件。已按服务端实现核对：opt.target 为当前下注额
// (h.price)，raise 的 amount 为加注到的总额，h.pot 含本轮下注，p.stack 为身后
// 筹码，p.bet 为本轮已下注，h.bb 为计价单位（短牌时为 ante），h.moves 为本手
// 公开动作历史，rankHand 返回 {value, kind, name, cards}（kind 9 为皇家同花顺）。
//
// 策略简述（只用公开信息：自己的手牌、公共牌、底池、下注额、对手人数和位置）：
//   翻前：近似单挑胜率的起手牌评分 + 位置/人数/性格调整，
//         按底池赔率跟注，强牌 3bet，偶尔用带阻断牌的同花 A 诈唬 3bet。
//   翻后：蒙特卡洛模拟补全公共牌和对手底牌，估算真实胜率（考虑踢脚、
//         公共牌面、多人底池、听牌、阻断牌）；对手范围按其成牌、听牌、
//         翻前强度和下注尺寸加权（下注越大，范围越强）。同时估算对手
//         弃牌率，用 EV 比较过牌/跟注/不同尺寸的下注加注，再结合位置、
//         牌面干湿、胜率实现率（隐含赔率）决策；尺寸带随机化。
//   性格：每个名字一套参数（松紧、侵略性、诈唬频率、跟注倾向），
//         由 p.name 推导，主服务无需改动。
//   对手学习：跨手牌记忆每个对手的倾向（入池率、加注率、面对下注弃牌率、
//         侵略性、摊牌诈唬率），样本越多调整越强（带先验收缩，小样本几乎
//         不调整）。自动从连续两次决策之间的牌局变化推断对手动作，
//         主服务无需改动；若服务端能提供历史，也可调用 observeAction /
//         observeShowdown 精确喂入。记忆默认持久化到同目录 bot-memory.json
//         （启动加载、节流写入、30 天半衰期衰减）；环境变量 BOT_MEMORY_FILE
//         可改路径，设为 off 关闭。export/importOpponentMemory 仍可供服务端接管。

export const BOT_NAMES = ["松果", "阿七", "汽水", "小柚", "飞鱼", "大河", "米粒", "蓝鸥", "栗子"];

// loose: 开池/跟注门槛的下调量；aggression: 下注尺寸与加注倾向倍率；
// bluff: 诈唬频率倍率；call: 跟注门槛的额外下调量；trap: 强牌慢打概率。
export const BOT_PROFILES = {
  "松果": { loose: 0.00, aggression: 1.00, bluff: 1.00, call: 0.00, trap: 0.15 }, // 均衡
  "阿七": { loose: 0.03, aggression: 1.20, bluff: 1.50, call: 0.01, trap: 0.08 }, // 松凶
  "汽水": { loose: 0.04, aggression: 0.80, bluff: 0.50, call: 0.04, trap: 0.20 }, // 跟注站
  "小柚": { loose: -0.02, aggression: 0.95, bluff: 0.60, call: -0.02, trap: 0.12 }, // 紧
  "飞鱼": { loose: 0.02, aggression: 1.15, bluff: 1.80, call: 0.00, trap: 0.10 }, // 爱诈唬
  "大河": { loose: 0.01, aggression: 1.05, bluff: 0.90, call: 0.01, trap: 0.18 }, // 稳健
  "米粒": { loose: -0.01, aggression: 0.85, bluff: 0.40, call: 0.02, trap: 0.22 }, // 紧弱
  "蓝鸥": { loose: 0.01, aggression: 1.25, bluff: 1.20, call: -0.01, trap: 0.06 }, // 凶
  "栗子": { loose: -0.01, aggression: 1.00, bluff: 0.80, call: 0.00, trap: 0.15 }  // 紧均衡
};
const DEFAULT_PROFILE = BOT_PROFILES["松果"];

// 全局调参（模拟测试调出来的默认值）。createBot(overrides) 可生成参数变体，
// 供模拟对照；正式对局用 decideBotAction 即默认参数。
export const TUNING = {
  openOffset: -0.02,    // 翻前开池门槛偏移（负=更松）
  preflopCallMargin: 0.14, // 面对翻前加注的跟注折扣
  threeBetOffset: 0,    // 翻前再加注门槛偏移
  valueOffset: 0,       // 翻后价值下注门槛偏移
  raiseOffset: 0,       // 翻后价值加注门槛偏移
  bluffScale: 0.6,      // 诈唬频率倍率
  callMarginOffset: 0.03, // 翻后跟注门槛偏移（负=跟更多）
  sizeScale: 0.8,       // 下注尺寸倍率
  learning: 1           // 对手倾向学习强度（0=关闭）
};
let activeTuning = TUNING;
const T = () => activeTuning;

function profileFor(p) {
  const base = String(p?.name || "").replace(/\d+$/, "");
  return BOT_PROFILES[base] || DEFAULT_PROFILE;
}

// ---------- 对手倾向学习 ----------
const opponentMemory = new Map(); // id -> stats
// 快照与待推断的最终弃牌都按 bot 自己的 id 分开存:同一进程里多个 bot、
// 多个房间交错行动时,不能拿别的 bot/房间的决策来推断本桌对手的动作。
const lastSnapshots = new Map(); // heroId -> snapshot(无 h.moves 时的兜底)
let activeAdjustment = null;

function blankStats() {
  return {
    hands: 0, vpip: 0, pfr: 0,
    facedBet: 0, foldToBet: 0,
    raises: 0, calls: 0, checks: 0, folds: 0,
    postflopBets: 0, postflopCalls: 0,
    showdowns: 0, showdownBluffs: 0, showdownStrong: 0,
    lastSeen: 0
  };
}
function statsFor(id) {
  if (!opponentMemory.has(id)) opponentMemory.set(id, blankStats());
  return opponentMemory.get(id);
}
const playerKey = (q) => q?.id ?? q?.name ?? null;
// 按 bot id 存的临时状态设上限,房间开得再多也不会无限膨胀(删最旧的)。
function setBounded(map, key, value, cap = 500) {
  map.delete(key);
  map.set(key, value);
  while (map.size > cap) map.delete(map.keys().next().value);
}

// ---------- 记忆持久化（文件）----------
// 默认写到 bot.mjs 同目录 bot-memory.json。BOT_MEMORY_FILE 可改路径，off 关闭。
// 统计量按 30 天半衰期衰减：玩家打法变了，旧数据权重自动降低。
const MEMORY_HALF_LIFE_MS = 30 * 24 * 3600 * 1000;
const MEMORY_MAX_PLAYERS = 5000;
let memoryFs = null, memoryFile = null, memoryDirty = 0, memoryLastSave = 0, memoryWarned = false;

function decayStats(st, now) {
  if (!st.lastSeen || now <= st.lastSeen) return;
  const factor = Math.pow(0.5, (now - st.lastSeen) / MEMORY_HALF_LIFE_MS);
  if (factor < 0.999) {
    for (const key of Object.keys(st)) {
      if (key !== "lastSeen" && typeof st[key] === "number") st[key] *= factor;
    }
  }
  st.lastSeen = now;
}
function touchStats(st) {
  const now = Date.now();
  decayStats(st, now);
  st.lastSeen = now;
  memoryDirty++;
}
function memoryWarn(err) {
  if (!memoryWarned) {
    memoryWarned = true;
    console.warn("[bot] 对手记忆持久化不可用，退回进程内记忆:", err?.message || err);
  }
}
async function initMemoryPersistence() {
  try {
    const envPath = globalThis.process?.env?.BOT_MEMORY_FILE;
    if (envPath === "off") return;
    const fs = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    memoryFs = fs;
    memoryFile = envPath || fileURLToPath(new URL("./bot-memory.json", import.meta.url));
    try {
      const data = JSON.parse(fs.readFileSync(memoryFile, "utf8"));
      const now = Date.now();
      for (const [id, raw] of Object.entries(data?.players || {})) {
        const st = { ...blankStats(), ...raw };
        decayStats(st, now);
        if ((st.hands + st.facedBet + st.raises + st.calls + st.folds) >= 1 && !opponentMemory.has(id)) opponentMemory.set(id, st);
      }
    } catch (err) {
      if (err?.code !== "ENOENT") memoryWarn(err);
    }
    memoryLastSave = Date.now();
    globalThis.process?.once?.("beforeExit", () => flushOpponentMemory());
  } catch (err) {
    memoryFs = null; memoryFile = null;
    memoryWarn(err);
  }
}
const memoryReady = initMemoryPersistence();

export function flushOpponentMemory() {
  if (!memoryFs || !memoryFile || !memoryDirty) return false;
  try {
    const now = Date.now();
    let entries = [...opponentMemory.entries()]
      .filter(([, st]) => st.hands + st.facedBet + st.raises + st.calls + st.folds >= 1 && now - st.lastSeen < 180 * 24 * 3600 * 1000)
      .sort((a, b) => b[1].lastSeen - a[1].lastSeen)
      .slice(0, MEMORY_MAX_PLAYERS);
    const payload = JSON.stringify({
      version: 1, savedAt: now, players: Object.fromEntries(entries)
    });
    const tmp = `${memoryFile}.tmp`;
    memoryFs.writeFileSync(tmp, payload);
    memoryFs.renameSync(tmp, memoryFile);
    memoryDirty = 0;
    memoryLastSave = now;
    return true;
  } catch (err) {
    memoryWarn(err);
    return false;
  }
}
function maybeSaveMemory() {
  if (!memoryDirty) return;
  if (memoryDirty >= 200 || Date.now() - memoryLastSave >= 30000) {
    flushOpponentMemory();
  }
}


// 服务端可精确喂入对手动作：{playerId, name, street, action, position}
// action: "fold" | "check" | "call" | "raise"（bet 也按 raise 计）
export function observeAction(event) {
  const id = event?.playerId ?? event?.name;
  if (id == null || !event.action) return;
  const st = statsFor(id);
  touchStats(st);
  const action = event.action === "bet" ? "raise" : event.action;
  if (event.street === 0) {
    if (action === "call" || action === "raise") {
      if (!event._vpipCounted) st.vpip++;
      if (action === "raise") st.pfr++;
    }
  } else {
    if (action === "raise") st.postflopBets++;
    if (action === "call") st.postflopCalls++;
  }
  if (action === "raise") st.raises++;
  else if (action === "call") st.calls++;
  else if (action === "check") st.checks++;
  else if (action === "fold") {
    st.folds++;
    if (event.facingBet) { st.facedBet++; st.foldToBet++; }
  }
  if (event.facingBet && action !== "fold") st.facedBet++;
}

// 服务端可喂入摊牌信息：{playerId, name, hole, board, wasAggressor}
export function observeShowdown(event, rankHand) {
  const id = event?.playerId ?? event?.name;
  if (id == null || !event.hole || !event.board || !rankHand) return;
  let rank;
  try { rank = rankHand(event.hole, event.board); } catch { return; }
  const st = statsFor(id);
  touchStats(st);
  st.showdowns++;
  if (rank.kind >= 2) st.showdownStrong++;
  else if (event.wasAggressor) st.showdownBluffs++;
}

export function resetOpponentMemory() {
  opponentMemory.clear();
  lastSnapshots.clear();
  pendingFinalFolds.clear();
  handLearnState.clear();
}
export function exportOpponentMemory() {
  return Object.fromEntries(opponentMemory);
}
export function importOpponentMemory(data) {
  opponentMemory.clear();
  for (const [id, st] of Object.entries(data || {})) {
    opponentMemory.set(id, { ...blankStats(), ...st });
  }
  memoryDirty++;
}

// 由统计推导倾向率（带先验收缩：样本少时贴近人群平均，不乱调整）。
function tendencyRates(st) {
  const shrink = (num, den, prior, weight) => (num + prior * weight) / (den + weight);
  return {
    vpip: shrink(st.vpip, st.hands, 0.32, 30),
    pfr: shrink(st.pfr, st.hands, 0.18, 30),
    foldToBet: shrink(st.foldToBet, st.facedBet, 0.45, 25),
    aggression: shrink(st.raises, st.raises + st.calls, 0.45, 25),
    bluffShowdown: shrink(st.showdownBluffs, st.showdowns, 0.18, 12),
    sample: st.hands + st.facedBet
  };
}

export function opponentProfile(id) {
  const st = opponentMemory.get(id);
  if (!st) return null;
  return { stats: { ...st }, rates: tendencyRates(st) };
}

// 聚合当前未弃牌对手的倾向，生成本手调整量。confidence 随样本量增长。
function computeAdjustment(h, p) {
  const neutral = {
    bluffMul: 1, valueOffset: 0, callMarginOffset: 0,
    sizeMul: 1, preflopCallOffset: 0, trapMul: 1, confidence: 0
  };
  if (!T().learning) return neutral;
  const opps = (h.players || []).filter((q) => playerKey(q) !== playerKey(p) && !q.folded);
  let wSum = 0, agg = { vpip: 0, pfr: 0, foldToBet: 0, aggression: 0, bluffShowdown: 0 };
  for (const q of opps) {
    const st = opponentMemory.get(playerKey(q));
    if (!st) continue;
    const rates = tendencyRates(st);
    const w = Math.min(1, rates.sample / 120); // 约 60 手后接近全强度
    if (w <= 0.02) continue;
    wSum += w;
    for (const k of Object.keys(agg)) agg[k] += rates[k] * w;
  }
  if (wSum <= 0) return neutral;
  for (const k of Object.keys(agg)) agg[k] /= wSum;
  const conf = Math.min(1, wSum) * T().learning;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // 爱弃牌 -> 多诈唬、小尺寸；跟注站 -> 少诈唬、薄价值、大尺寸。
  // 凶/爱诈唬摊牌 -> 跟注放宽、多埋伏；紧 -> 尊重其加注、多偷池。
  const foldDev = agg.foldToBet - 0.45;      // + = 爱弃牌
  const looseDev = agg.vpip - 0.32;          // + = 松
  const aggDev = agg.aggression - 0.45;      // + = 凶
  const bluffDev = agg.bluffShowdown - 0.18; // + = 摊牌常是诈唬
  return {
    bluffMul: clamp(1 + conf * (foldDev * 2.2 - looseDev * 1.2), 0.35, 1.9),
    valueOffset: clamp(conf * (-looseDev * 0.10 - foldDev * 0.04), -0.04, 0.04),
    callMarginOffset: clamp(conf * (-aggDev * 0.10 - bluffDev * 0.12 + (agg.pfr < 0.12 ? 0.02 : 0)), -0.05, 0.05),
    sizeMul: clamp(1 + conf * (-foldDev * 0.7 + looseDev * 0.4), 0.7, 1.35),
    preflopCallOffset: clamp(conf * (-aggDev * 0.06 - looseDev * 0.05), -0.04, 0.04),
    trapMul: clamp(1 + conf * aggDev * 1.5, 0.6, 1.8),
    confidence: conf,
    rates: agg
  };
}
// 调试/服务端查看：当前局面下学习给出的调整量。
export function opponentAdjustment(h, p) {
  return computeAdjustment(h, p);
}
const ADJ = () => activeAdjustment || {
  bluffMul: 1, valueOffset: 0, callMarginOffset: 0,
  sizeMul: 1, preflopCallOffset: 0, trapMul: 1, confidence: 0
};


// 精确学习：服务端 h.moves 是本手公开动作历史，增量处理每个动作一次。
// 相比快照推断，这能看到 bot 行动前发生的弃牌/入池，倾向统计无选择偏差。
const handLearnState = new Map(); // handId -> {index, price, bets, vpip, pfr}
const pendingFinalFolds = new Map(); // heroId -> 我下注后牌局结束、对手动作不在 moves 里的情况
function learnFromMoves(h) {
  if (!T().learning || !Array.isArray(h.moves)) return false;
  const handKey = h.id ?? `${h.no}-${h.when}`;
  let state = handLearnState.get(handKey);
  if (!state) {
    state = { index: 0, price: 0, bets: new Map(), vpip: new Set(), pfr: new Set() };
    handLearnState.set(handKey, state);
    if (handLearnState.size > 200) {
      handLearnState.delete(handLearnState.keys().next().value);
    }
    for (const q of h.players || []) {
      const id = playerKey(q);
      if (id != null) { const st = statsFor(id); touchStats(st); st.hands++; }
    }
  }
  for (; state.index < h.moves.length; state.index++) {
    const move = h.moves[state.index];
    const id = move.id;
    if (move.kind === "deal") {
      state.price = 0;
      state.bets.clear();
      continue;
    }
    if (!id) continue;
    const st = statsFor(id);
    touchStats(st);
    const betBefore = state.bets.get(id) || 0;
    const roundBet = typeof move.roundBet === "number" ? move.roundBet : betBefore;
    if (["sb", "bb", "straddle", "dealer"].includes(move.kind)) {
      state.bets.set(id, roundBet);
      state.price = Math.max(state.price, roundBet);
    } else if (move.kind === "fold" || move.kind === "timeout") {
      st.folds++;
      if (state.price > betBefore) { st.facedBet++; st.foldToBet++; }
    } else if (move.kind === "check") {
      st.checks++;
    } else if (["call", "raise", "bet", "allin"].includes(move.kind)) {
      const faced = state.price > betBefore;
      const raised = roundBet > state.price;
      if (faced) st.facedBet++;
      if (move.street === 0) {
        if (!state.vpip.has(id)) { st.vpip++; state.vpip.add(id); }
        if (raised && !state.pfr.has(id)) { st.pfr++; state.pfr.add(id); }
      } else if (raised) st.postflopBets++;
      else st.postflopCalls++;
      if (raised) st.raises++; else st.calls++;
      state.bets.set(id, roundBet);
      state.price = Math.max(state.price, roundBet);
    }
    // ante/win/refund/special/insurance/show 不计入倾向
  }
  return true;
}

// 无 h.moves 时的兜底：从连续两次决策之间的牌局变化推断对手动作。
// 依赖 h.players 的 id/folded，以及（若有）bet/stack/position 公开信息；
// 没有 bet/stack 时只能学到弃牌与入池等粗粒度倾向。
function observeSnapshot(h, p, opt) {
  if (!T().learning) return;
  const heroId = playerKey(p);
  const prev = heroId != null ? lastSnapshots.get(heroId) : null;
  const board = h.boards?.[0] || [];
  const players = new Map();
  for (const q of h.players || []) {
    const id = playerKey(q);
    if (id == null) continue;
    players.set(id, {
      folded: !!q.folded,
      bet: typeof q.bet === "number" ? q.bet
        : typeof q.investedStreet === "number" ? q.investedStreet
        : typeof q.invested === "number" ? q.invested : null,
      stack: typeof q.stack === "number" ? q.stack : null,
      position: q.position || null
    });
  }
  const snap = {
    street: h.street, pot: h.pot || 0, boardLen: board.length,
    target: opt?.target ?? 0, players,
    handFlags: prev?.handFlags || new Map()
  };
  const bb = h.bb || 1;
  const foldedCount = [...players.values()].filter((q) => q.folded).length;
  const prevFolded = prev ? [...prev.players.values()].filter((q) => q.folded).length : 0;
  const newHand = !prev
    || h.street < prev.street
    || board.length < prev.boardLen
    || (h.street === 0 && (h.pot || 0) < prev.pot)
    || foldedCount < prevFolded;
  if (newHand) {
    // 上一手结束方式推断：我最后是下注/加注（且非 all-in），之后我没再行动
    // 就进入新一手，说明当时未弃牌的对手都弃牌了——这是单挑时观察
    // “面对下注弃牌”的主要途径（对手弃牌后牌局立即结束，我不会再被询问）。
    // 河牌下注被跟注摊牌与被弃牌无法区分，故河牌不做此推断。
    if (prev?.heroAction?.kind === "raise" && !prev.heroAllIn && prev.street < 3) {
      for (const [id, before] of prev.players) {
        if (id === prev.heroId || before.folded) continue;
        const st = statsFor(id);
        touchStats(st);
        st.folds++; st.facedBet++; st.foldToBet++;
      }
    }
    snap.handFlags = new Map();
    for (const [id, cur] of players) {
      const flags = { vpip: false, pfr: false };
      if (id !== playerKey(p)) {
        const st = statsFor(id);
        touchStats(st);
        st.hands++;
        // 本手我第一次被询问时，对手可能已经行动过（如下注开池），
        // 从其当前下注额补记入池/加注。
        if (h.street === 0 && cur.bet != null && !cur.folded) {
          if (cur.bet > bb) {
            st.vpip++; st.pfr++; st.raises++;
            flags.vpip = true; flags.pfr = true;
          } else if (cur.bet === bb && cur.position && cur.position !== "BB") {
            st.vpip++; st.calls++;
            flags.vpip = true;
          }
        }
      }
      snap.handFlags.set(id, flags);
    }
    if (heroId != null) setBounded(lastSnapshots, heroId, snap);
    return;
  }
  for (const [id, cur] of players) {
    if (id === playerKey(p)) continue;
    const before = prev.players.get(id);
    if (!before) continue;
    const st = statsFor(id);
    touchStats(st);
    const flags = snap.handFlags.get(id) || { vpip: false, pfr: false };
    snap.handFlags.set(id, flags);
    const investedDelta = (cur.bet != null && before.bet != null && h.street === prev.street)
      ? cur.bet - before.bet
      : (cur.stack != null && before.stack != null)
        ? before.stack - cur.stack
        : null;
    const streetAdvanced = h.street > prev.street;
    if (!before.folded && cur.folded) {
      st.folds++;
      // 弃牌时若桌面上有需要跟的下注，记为面对下注弃牌。
      const facing = (before.bet != null && prev.target > before.bet)
        || prev.target > bb || (h.pot || 0) > prev.pot;
      if (facing) { st.facedBet++; st.foldToBet++; }
      continue;
    }
    if (cur.folded) continue;
    if (investedDelta != null && investedDelta > 0) {
      const raised = cur.bet != null && cur.bet > prev.target && h.street === prev.street;
      if (prev.street === 0) {
        if (!flags.vpip) { st.vpip++; flags.vpip = true; }
        if (raised && !flags.pfr) { st.pfr++; flags.pfr = true; }
      } else if (raised) st.postflopBets++;
      else st.postflopCalls++;
      if (raised) st.raises++; else st.calls++;
      // 对手投入筹码回应我的下注/加注，或跟注桌面下注：记一次面对下注未弃牌。
      if (prev.heroAction?.kind === "raise" || prev.target > (before.bet ?? 0)) st.facedBet++;
    } else if (streetAdvanced && investedDelta === 0) {
      st.checks++;
    }
  }
  if (heroId != null) setBounded(lastSnapshots, heroId, snap);
}


// 生成加入牌桌的陪练玩家参数（交给服务端 buyIn 使用）。
export function botPlayer(roomId, seat, stack) {
  const name = BOT_NAMES[seat % BOT_NAMES.length];
  return {
    id: `bot-${roomId}-${seat}`,
    seat,
    name: seat >= BOT_NAMES.length ? `${name}${seat}` : name,
    avatar: (seat + 2) % 8,
    stack,
    bot: true
  };
}

const RANKS = "23456789TJQKA";
const SUITS = "shdc";
const RANK_VALUE = Object.fromEntries([...RANKS].map((r, i) => [r, i + 2]));
const LATE_POSITIONS = new Set(["LJ", "HJ", "CO", "BTN"]);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const rand = () => Math.random();
const chance = (prob) => rand() < prob;
// 给门槛加一点噪声，避免同一局面永远做同一个动作（混合策略）。
const jitter = (amount) => (rand() - 0.5) * 2 * amount;

// 两张牌的近似单挑胜率（对随机手牌）。AA≈0.84，AKs≈0.68，JTs≈0.60，72o≈0.37。
function comboStrength(a, b, short) {
  const hi = Math.max(a.rank, b.rank), lo = Math.min(a.rank, b.rank);
  const suited = a.suit === b.suit;
  if (hi === lo) {
    // 22≈0.50，每升一档约 +0.028，AA≈0.84；小对子之间也有区分。
    return clamp01(0.50 + (hi - 2) * 0.028 + (short ? 0.015 : 0));
  }
  let s = 0.30 + hi * 0.016 + lo * 0.007;
  if (hi === 14) s += 0.04;       // A 高本身对随机牌就有明显优势
  else if (hi === 13) s += 0.02;
  if (suited) s += short ? 0.035 : 0.025;
  const gap = hi - lo;
  if (gap === 1 && hi <= 11) s += short ? 0.035 : 0.025; // 中小连张的顺子潜力
  else if (gap === 2 && hi <= 11) s += 0.012;
  else if (gap === 3) s -= 0.012;
  else if (gap >= 4) s -= Math.min(0.07, (gap - 3) * 0.018);
  if (hi === 14 && lo === 5) s += 0.015; // 轮子潜力
  return clamp01(s);
}

// 翻前起手牌评分（近似对随机手牌的单挑胜率，0～1）。
// Omaha 多张底牌时组合最强的两组两张牌，并奖励双同花。
export function preflopStrength(hole, rules) {
  const short = rules?.mode === "short";
  const cards = (hole || [])
    .map((c) => ({ rank: RANK_VALUE[c[0]], suit: c[1] }))
    .filter((c) => c.rank);
  if (cards.length < 2) return 0;
  const scores = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      scores.push(comboStrength(cards[i], cards[j], short));
    }
  }
  scores.sort((x, y) => y - x);
  if (cards.length === 2) return scores[0];
  const suitCounts = new Map();
  for (const c of cards) suitCounts.set(c.suit, (suitCounts.get(c.suit) || 0) + 1);
  const suitedPairs = [...suitCounts.values()].filter((n) => n >= 2).length;
  return clamp01(scores[0] * 0.72 + (scores[1] || 0) * 0.28 + Math.max(0, suitedPairs - 1) * 0.02);
}

// 短牌里同花大于葫芦，这里把牌型大小映射为同一套排序。
function tierOf(kind, short) {
  if (!short) return kind;
  if (kind === 5) return 6;
  if (kind === 6) return 5;
  return kind;
}

// 把 best() 的结果变成可比较的分数：牌型档位 + 踢脚（按组大小、点数排序）。
// 这样顶对大踢脚 > 顶对小踢脚 > 底对，模拟时能正确判胜负/平分。
function handScore(rank, short) {
  if (!rank || typeof rank.kind !== "number") return -1;
  const cards = rank.cards || [];
  const ranks = cards.map((c) => RANK_VALUE[c[0]] || 0);
  let digits;
  if (rank.kind === 4 || rank.kind === 8) {
    const set = new Set(ranks);
    const wheel = short
      ? [14, 9, 8, 7, 6].every((r) => set.has(r))
      : [14, 5, 4, 3, 2].every((r) => set.has(r));
    digits = [wheel ? (short ? 9 : 5) : Math.max(...ranks, 0)];
  } else if (rank.kind === 0 || rank.kind === 5) {
    digits = [...ranks].sort((x, y) => y - x);
  } else {
    const counts = new Map();
    for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
    digits = [...counts.entries()]
      .sort((x, y) => y[1] - x[1] || y[0] - x[0])
      .map(([r]) => r);
  }
  let score = tierOf(rank.kind, short);
  for (let i = 0; i < 5; i++) score = score * 15 + (digits[i] || 0);
  return score;
}

// 成牌的大致强度（只用于给模拟中的对手范围加权，不再直接做决策）。
function madeStrength(rank, h) {
  const kind = Math.max(0, Math.min(9, rank?.kind ?? 0));
  const short = h.rules?.mode === "short";
  if (kind === 1) {
    const counts = new Map();
    for (const c of rank.cards || []) counts.set(c[0], (counts.get(c[0]) || 0) + 1);
    let pairRank = 0;
    for (const [r, n] of counts) if (n >= 2) pairRank = Math.max(pairRank, RANK_VALUE[r] || 0);
    return 0.34 + Math.min(1, Math.max(0, (pairRank - 2) / 12)) * 0.22;
  }
  if (kind === 0) {
    let hi = 0;
    for (const c of rank.cards || []) hi = Math.max(hi, RANK_VALUE[c[0]] || 0);
    return 0.10 + Math.min(1, hi / 14) * 0.08;
  }
  // 档位拉开：两对以上才算得上能为大注拿价值的牌，一对只是中等牌。
  const base = [0, 0, 0.78, 0.86, 0.92, 0.94, 0.97, 0.985, 0.995, 0.998];
  let score = base[kind];
  if (short && kind === 5) score = 0.97;
  else if (short && kind === 6) score = 0.94;
  return score;
}

// 对手手牌的“听牌分”：听花、听顺、高张。用于范围加权——
// 对手下注范围里不只有成牌，还有强听牌，只按成牌加权会高估自己胜率。
function drawScore(hole, board, short) {
  if (!board.length || board.length >= 5) return 0;
  let score = 0;
  const suitCounts = new Map();
  for (const c of [...hole, ...board]) suitCounts.set(c[1], (suitCounts.get(c[1]) || 0) + 1);
  for (const c of hole) {
    const n = suitCounts.get(c[1]) || 0;
    if (n === 4) score = Math.max(score, c[0] === "A" ? 0.70 : 0.62);
    else if (n === 3 && board.length === 3) score = Math.max(score, 0.35);
  }
  const ranks = new Set([...hole, ...board].map((c) => RANK_VALUE[c[0]]));
  if (ranks.has(14)) ranks.add(short ? 5 : 1); // A 可作低端
  const holeRanks = new Set(hole.map((c) => RANK_VALUE[c[0]]));
  for (let lo = short ? 5 : 1; lo <= 10; lo++) {
    let inWindow = 0, usesHole = false;
    for (let r = lo; r < lo + 5; r++) {
      if (ranks.has(r)) { inWindow++; if (holeRanks.has(r)) usesHole = true; }
    }
    if (usesHole && inWindow === 4) score = Math.max(score, 0.58);
    else if (usesHole && inWindow === 3 && board.length === 3) score = Math.max(score, 0.38);
  }
  const boardMax = Math.max(...board.map((c) => RANK_VALUE[c[0]] || 0));
  const overcards = hole.filter((c) => (RANK_VALUE[c[0]] || 0) > boardMax).length;
  if (overcards === 2) score = Math.max(score, 0.42);
  else if (overcards === 1) score = Math.max(score, 0.34);
  return score;
}

// 公共牌面干湿：同花面、连张面、成对面越湿，价值下注要越强、诈唬越难成功。
function boardTexture(board) {
  if (!board.length) return { wet: 0, paired: false, flushPossible: false };
  const suitCounts = new Map(), rankCounts = new Map();
  for (const c of board) {
    suitCounts.set(c[1], (suitCounts.get(c[1]) || 0) + 1);
    rankCounts.set(c[0], (rankCounts.get(c[0]) || 0) + 1);
  }
  const maxSuit = Math.max(...suitCounts.values());
  const paired = [...rankCounts.values()].some((n) => n >= 2);
  const ranks = [...new Set(board.map((c) => RANK_VALUE[c[0]]))].sort((a, b) => a - b);
  const connected = ranks.length >= 3 && ranks[ranks.length - 1] - ranks[0] <= 4;
  let wet = 0;
  if (maxSuit >= 3) wet += 0.35; else if (maxSuit === 2) wet += 0.18;
  if (connected) wet += 0.30;
  if (paired) wet += 0.15;
  return { wet: Math.min(1, wet), paired, flushPossible: maxSuit >= 3 };
}

// 翻牌/转牌时枚举下一张公共牌，估算“靠自己底牌”补强的概率。
// 公共牌自己成对带来的升级不算（对手同样受益）。
function drawPotential(h, p, rank, rankHand) {
  const board = h.boards?.[0] || [];
  if (!board.length || board.length >= 5 || !rank) return 0;
  const short = h.rules?.mode === "short";
  const current = tierOf(rank.kind, short);
  if (current >= 4) return 0;
  const ranks = short ? RANKS.slice(4) : RANKS;
  const known = new Set([...(p.hole || []), ...board]);
  const holeRanks = new Set((p.hole || []).map((c) => c[0]));
  const holeSet = new Set(p.hole || []);
  let outs = 0, total = 0;
  for (const r of ranks) {
    for (const s of SUITS) {
      const c = r + s;
      if (known.has(c)) continue;
      total++;
      let next;
      try { next = rankHand(p.hole, [...board, c]); } catch { continue; }
      if (!next || tierOf(next.kind, short) <= current) continue;
      const usesHole = (next.cards || []).some((card) => holeSet.has(card));
      const pairsHole = holeRanks.has(c[0]);
      // 顺子/同花类升级只要用到自己的底牌就算；成对类升级必须配上自己的点数。
      // 高牌时只把听顺/听花、或配成 A/K 对子算作有效听牌，
      // 免得随便一张高牌都因为“能配对”被当成听牌去半诈唬。
      if (next.kind === 4 || next.kind === 5 || next.kind === 8) {
        if (usesHole) outs++;
      } else if (current === 0) {
        if (pairsHole && (c[0] === "A" || c[0] === "K")) outs++;
      } else if (pairsHole) outs++;
    }
  }
  if (!total || !outs) return 0;
  return 1 - Math.pow(1 - outs / total, 5 - board.length);
}

function opponentCount(h, p) {
  let n = 0;
  for (const q of h.players || []) if (q.id !== p.id && !q.folded) n++;
  return n;
}

// 蒙特卡洛局面估算：随机发对手底牌并补全公共牌，比较最终牌力（含踢脚和平分）。
// 返回 { equity, foldProb }：equity 是对“加权后对手范围”的胜率；
// foldProb[t] 是所有对手的牌力分都低于 t 的概率（近似大尺寸加注的弃牌率）。
// 对手范围加权考虑成牌、听牌、翻前强度；下注越大，范围越偏强。
// 后位无人下注时按过牌范围估（偏弱）。迭代次数按对手数自适应。
export function estimateSpot(h, p, opt, rankHand, opp) {
  const board = h.boards?.[0] || [];
  const short = h.rules?.mode === "short";
  const holeCount = Math.max(2, (p.hole || []).length);
  const known = new Set([...(p.hole || []), ...board]);
  const deck = [];
  for (const r of (short ? RANKS.slice(4) : RANKS)) {
    for (const s of SUITS) if (!known.has(r + s)) deck.push(r + s);
  }
  const needBoard = Math.max(0, 5 - board.length);
  const need = opp * holeCount + needBoard;
  if (need > deck.length) return { equity: 0.5, foldProb: { 0.5: 0.3, 0.6: 0.45, 0.7: 0.6 } };

  const facingBet = (opt?.call || 0) > 0;
  const checkedTo = !facingBet && LATE_POSITIONS.has(p.position);
  // 下注占底池比例越大，对手范围越强（超池下注几乎只有强牌和强听牌）。
  const betRatio = facingBet ? Math.min(1.5, opt.call / Math.max(1, h.pot - opt.call)) : 0;
  // 价值下注门槛随尺寸上升：小注可以用中等牌拿价值，超池下注的价值范围
  // 只剩强牌（外加一部分诈唬），中等牌面对超池不能只看底池赔率。
  const valueThreshold = 0.42 + 0.18 * betRatio;
  const budget = holeCount > 2 ? 700 : 1500; // rankHand 调用次数预算
  const perIter = 1 + opp * (board.length >= 5 ? 1 : 2);
  const iterations = Math.max(70, Math.min(420, Math.floor(budget / perIter)));

  let weightedShare = 0, totalWeight = 0;
  const foldWeight = { 0.5: 0, 0.6: 0, 0.7: 0 };
  for (let it = 0; it < iterations; it++) {
    const pool = deck.slice();
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rand() * (pool.length - i));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const finalBoard = board.concat(pool.slice(opp * holeCount, need));
    let heroScore;
    try { heroScore = handScore(rankHand(p.hole, finalBoard), short); }
    catch { continue; }

    let weight = 1, ties = 0, beaten = false;
    const oppFoldScores = [];
    for (let o = 0; o < opp; o++) {
      const oppHole = pool.slice(o * holeCount, (o + 1) * holeCount);
      let oppRank, oppNow = null;
      try {
        oppRank = rankHand(oppHole, finalBoard);
        if (board.length >= 3 && board.length < 5) oppNow = rankHand(oppHole, board);
      } catch { continue; }
      const oppScore = handScore(oppRank, short);
      if (oppScore > heroScore) beaten = true;
      else if (oppScore === heroScore) ties++;

      const made = board.length >= 3
        ? madeStrength(oppNow || oppRank, h)
        : preflopStrength(oppHole, h.rules);
      const draw = drawScore(oppHole, board, short);
      const pre = preflopStrength(oppHole, h.rules);
      let rangeScore;
      if (facingBet) {
        rangeScore = 0.70 * made + 0.20 * Math.max(made, draw) + 0.10 * pre;
        // Sigmoid 加权：高于价值门槛的牌权重拉满，弱牌只保留诈唬份额。
        weight *= 0.08 + 1.4 / (1 + Math.exp(-9 * (rangeScore - valueThreshold)));
      } else if (checkedTo) {
        rangeScore = 0.7 * made + 0.3 * pre;
        weight *= Math.exp(-1.6 * (rangeScore - 0.5));
      } else {
        rangeScore = 0.65 * made + 0.35 * pre;
        weight *= Math.exp(0.9 * (rangeScore - 0.5));
      }
      oppFoldScores.push(Math.max(made, draw * 0.9, pre * 0.75));
    }
    const share = beaten ? 0 : 1 / (ties + 1);
    weightedShare += weight * share;
    totalWeight += weight;
    for (const t of [0.5, 0.6, 0.7]) {
      if (oppFoldScores.every((v) => v < t)) foldWeight[t] += weight;
    }
  }
  if (totalWeight <= 0) return { equity: 0.5, foldProb: { 0.5: 0.3, 0.6: 0.45, 0.7: 0.6 } };
  return {
    equity: clamp01(weightedShare / totalWeight),
    foldProb: {
      0.5: foldWeight[0.5] / totalWeight,
      0.6: foldWeight[0.6] / totalWeight,
      0.7: foldWeight[0.7] / totalWeight
    }
  };
}

export function estimateEquity(h, p, opt, rankHand, opp) {
  return estimateSpot(h, p, opt, rankHand, opp).equity;
}

// 按加注尺寸（占底池比例）取对应的对手弃牌率估计。
function foldProbAt(spot, fraction) {
  if (fraction <= 0.5) return spot.foldProb[0.5];
  if (fraction <= 0.8) return spot.foldProb[0.6];
  return spot.foldProb[0.7];
}

// 主动进攻（下注/加注）的近似 EV：对手弃牌赢下底池；被跟注时
// 胜率按“跟注范围更强”打折。call=0 时即为下注的 EV。
function aggressionEV(h, opt, fraction, equity, spot, calledFactor) {
  const extra = h.pot * fraction;
  const foldProb = foldProbAt(spot, fraction);
  const eqCalled = clamp01(equity * calledFactor);
  const evCalled = eqCalled * (h.pot + extra) - (1 - eqCalled) * ((opt.call || 0) + extra);
  return foldProb * h.pot + (1 - foldProb) * evCalled;
}

// 在候选尺寸里挑 EV 最高的（尺寸上限由牌力决定，避免中等牌超池乱打）。
function chooseFraction(h, opt, equity, spot, calledFactor, maxFraction) {
  let best = null;
  for (const fraction of [0.4, 0.55, 0.75, 1.0, 1.3]) {
    if (fraction > maxFraction) continue;
    const ev = aggressionEV(h, opt, fraction, equity, spot, calledFactor);
    if (!best || ev > best.ev) best = { fraction, ev };
  }
  return best || { fraction: 0.45, ev: -Infinity };
}

function raiseTo(h, opt, fraction, profile) {
  const sized = Math.round(h.pot * fraction * T().sizeScale * ADJ().sizeMul * profile.aggression * (0.85 + rand() * 0.3));
  const extra = Math.max(h.bb || 1, sized);
  return Math.max(opt.min, Math.min(opt.max, opt.target + extra));
}

// 各位置开池所需的起手牌强度（近似单挑胜率）。
const OPEN_NEED = {
  UTG: 0.60, "UTG+1": 0.59, UTG1: 0.59, MP: 0.57, LJ: 0.55,
  HJ: 0.54, CO: 0.52, BTN: 0.50, SB: 0.53, BB: 0.54
};
// 服务端位置命名在小桌时与常规不同：4 人桌的 CO 实际是首位行动，
// 5 人桌的 HJ 实际是 CO 位，6 人桌的 HJ 实际是 MP 位。按桌子人数校正。
function openNeedFor(h, p) {
  const n = (h.players || []).length;
  if (n <= 4 && p.position === "CO") return 0.57;
  if (n === 5 && p.position === "HJ") return 0.52;
  if (n === 5 && p.position === "UTG") return 0.57;
  if (n === 6 && p.position === "HJ") return 0.55;
  if (n === 6 && p.position === "UTG") return 0.58;
  return OPEN_NEED[p.position] ?? 0.56;
}

function decidePreflop(h, p, opt, opp, profile) {
  const s = preflopStrength(p.hole, h.rules) + jitter(0.012);
  const late = LATE_POSITIONS.has(p.position);
  const bb = h.bb || 1;

  if (opt.call === 0) {
    // 底池明显大于盲注说明有人跟注进来，可以用稍宽的范围隔离加注。
    const limped = h.pot > bb * 2.2;
    const need = openNeedFor(h, p) + T().openOffset
      + Math.min(0.03, Math.max(0, opp - 2) * 0.008)
      - (limped ? 0.02 : 0)
      - profile.loose;
    if (opt.canRaise && s >= need) {
      // 后位开池尺寸小一点（偷盲成本低），前位和隔离加注大一点。
      const fraction = limped ? 0.95 : late ? 0.55 : 0.8;
      return { kind: "raise", amount: raiseTo(h, opt, fraction, profile) };
    }
    return { kind: "check", amount: 0 };
  }

  // 未被加注的底池（当前下注额就是大盲）：这是开池机会，不是面对加注。
  // 按位置范围加注开池，中等牌在后位/小盲可以跟注看翻牌，其余弃牌。
  if (opt.target <= bb) {
    const limped = h.pot > bb * 2.2;
    const need = openNeedFor(h, p) + T().openOffset
      + Math.min(0.03, Math.max(0, opp - 2) * 0.008)
      - (limped ? 0.02 : 0)
      - profile.loose;
    if (opt.canRaise && s >= need) {
      const fraction = limped ? 0.95 : late ? 0.55 : 0.8;
      return { kind: "raise", amount: raiseTo(h, opt, fraction, profile) };
    }
    if ((late || p.position === "SB") && s >= need - 0.06) {
      return { kind: "call", amount: 0 };
    }
    if (opp >= 3 && s >= 0.55) return { kind: "call", amount: 0 }; // 多人底池的隐含赔率
    return { kind: "fold", amount: 0 };
  }

  const potOdds = opt.call / (h.pot + opt.call);
  const callBB = opt.call / bb;
  // 底池里死钱多（多人跟注）时价值加注可以稍宽；面对大额再加注（3bet/4bet）
  // 则只用真正的强牌反击。
  const deadMoney = h.pot / Math.max(1, opt.call) > 3;
  let raiseNeed = (late ? 0.66 : 0.70) + T().threeBetOffset - profile.loose * 0.5;
  if (deadMoney) raiseNeed -= Math.min(0.03, Math.max(0, opp - 2) * 0.01);
  if (callBB > 18) raiseNeed += 0.04;
  if (opt.canRaise && s >= raiseNeed) {
    const fraction = s >= 0.78 && callBB > 12 ? 1.4 : 0.85;
    return { kind: "raise", amount: raiseTo(h, opt, fraction, profile) };
  }
  // 诈唬 3bet / 挤压：后位、带 A 阻断牌的同花牌；死钱多时频率略高。
  const hole = p.hole || [];
  const suitedAce = hole.length === 2
    && hole[0][1] === hole[1][1]
    && (hole[0][0] === "A" || hole[1][0] === "A");
  const squeeze = deadMoney && opp >= 3 && callBB <= 4;
  if (opt.canRaise && late && suitedAce && s >= 0.54 && s < raiseNeed
      && (opp <= 2 || squeeze)
      && chance((squeeze ? 0.22 : 0.16) * profile.bluff * T().bluffScale * ADJ().bluffMul)) {
    return { kind: "raise", amount: raiseTo(h, opt, squeeze ? 1.0 : 0.85, profile) };
  }
  // s 是对随机牌的胜率，对加注范围要打折：下注越大、人数越多，折扣越大。
  // 大盲防守可以宽一点（已投入、赔率好），小盲跟注后没位置要紧一点。
  const margin = T().preflopCallMargin + ADJ().preflopCallOffset + Math.min(0.18, opt.call / (bb * 45))
    + Math.max(0, opp - 1) * 0.025
    + (callBB > 18 ? 0.04 : 0)
    - (late ? 0.02 : 0)
    - (p.position === "BB" ? 0.03 : 0)
    + (p.position === "SB" ? 0.02 : 0)
    - profile.call - profile.loose * 0.5;
  if (s >= potOdds + margin) return { kind: "call", amount: 0 };
  return { kind: "fold", amount: 0 };
}

function decidePostflop(h, p, opt, rankHand, opp, profile) {
  const board = h.boards?.[0] || [];
  const rank = rankHand(p.hole, board);
  const spot = estimateSpot(h, p, opt, rankHand, opp);
  const equity = clamp01(spot.equity + jitter(0.012));
  const draw = drawPotential(h, p, rank, rankHand);
  const late = LATE_POSITIONS.has(p.position);
  const river = board.length >= 5;
  const texture = boardTexture(board);
  // SPR 低时强牌更倾向于直接打光；p.stack 语义不确定时只作弱参考。
  const spr = typeof p.stack === "number" && h.pot > 0 ? p.stack / h.pot : Infinity;
  // 胜率实现率：没位置、多人底池时胜率打折；听牌且筹码深时有隐含赔率加成。
  let realization = river ? 1 : board.length === 4 ? 0.95 : 0.91;
  if (late) realization += 0.03;
  realization -= Math.max(0, opp - 1) * 0.03;
  if (!river && draw >= 0.2 && spr > 2) realization += 0.04;
  realization = Math.max(0.8, Math.min(1.02, realization));
  const effEquity = clamp01(equity * realization);

  if (opt.call === 0) {
    const evCheck = effEquity * h.pot;
    // 后位价值下注可以薄一点；多人、湿润牌面要求更强；没位置时更常过牌控池/埋伏。
    const valueNeed = 0.52 + T().valueOffset + ADJ().valueOffset + Math.max(0, opp - 1) * 0.02 + texture.wet * 0.015
      - (late ? 0.02 : 0) - (profile.aggression - 1) * 0.04;
    if (opt.canRaise && equity >= valueNeed) {
      if (equity >= 0.85 && chance(profile.trap * ADJ().trapMul * (opp === 1 ? 1.2 : 0.4) * (late ? 0.7 : 1.3))) {
        return { kind: "check", amount: 0 };
      }
      const maxFraction = equity >= 0.85 ? 1.3 : equity >= 0.7 ? 1.0 : 0.75;
      const choice = chooseFraction(h, opt, equity, spot, 0.92,
        spr < 1.5 ? Math.max(maxFraction, 1.3) : maxFraction);
      if (choice.ev >= evCheck - h.pot * 0.02 || equity >= 0.8) {
        return { kind: "raise", amount: raiseTo(h, opt, choice.fraction, profile) };
      }
      return { kind: "check", amount: 0 };
    }
    // 半诈唬/诈唬：听牌优先；干燥牌面、后位、单挑时成功率更高。
    // 频率由性格和估算弃牌率共同决定，且要求 EV 为正才出手。
    const foldProb = foldProbAt(spot, 0.55);
    let bluffProb = 0;
    if (draw >= 0.18) bluffProb = profile.bluff * T().bluffScale * ADJ().bluffMul * (0.15 + 0.4 * foldProb);
    else if (opp === 1 && late && equity < 0.38) {
      bluffProb = profile.bluff * T().bluffScale * ADJ().bluffMul * (texture.wet < 0.25 ? 0.14 : 0.07) * (0.5 + foldProb);
    }
    if (opt.canRaise && chance(Math.min(0.30, bluffProb))) {
      const choice = chooseFraction(h, opt, equity, spot, 0.8, 0.6);
      if (choice.ev > evCheck) {
        return { kind: "raise", amount: raiseTo(h, opt, choice.fraction, profile) };
      }
    }
    return { kind: "check", amount: 0 };
  }

  const potOdds = opt.call / (h.pot + opt.call);
  const evCall = effEquity * (h.pot + opt.call) - opt.call;
  // 价值加注：胜率够高且 EV 不输给跟注；超强牌无条件加注拿价值/保护。
  const raiseNeed = Math.max(0.65 + T().raiseOffset, potOdds + 0.22) - (profile.aggression - 1) * 0.03;
  if (opt.canRaise && equity >= raiseNeed) {
    const maxFraction = equity >= 0.85 ? 1.3 : equity >= 0.7 ? 1.0 : 0.75;
    const choice = chooseFraction(h, opt, equity, spot, 0.92,
      spr < 1.5 ? Math.max(maxFraction, 1.3) : maxFraction);
    if (choice.ev >= evCall - h.pot * 0.02 || equity >= 0.85) {
      return { kind: "raise", amount: raiseTo(h, opt, choice.fraction, profile) };
    }
    return { kind: "call", amount: 0 };
  }
  // 听牌半诈唬加注（含没位置时的过牌加注反击）：弃牌率越高越值得打。
  if (opt.canRaise && !river && draw >= 0.22 && opp <= 2
      && equity >= potOdds - 0.08) {
    const choice = chooseFraction(h, opt, equity, spot, 0.85, 0.75);
    const prob = Math.min(0.5, profile.bluff * T().bluffScale * ADJ().bluffMul * (0.10 + 0.4 * foldProbAt(spot, choice.fraction)));
    if (choice.ev > Math.max(evCall, 0) && chance(prob)) {
      return { kind: "raise", amount: raiseTo(h, opt, choice.fraction, profile) };
    }
  }
  // 跟注：有效胜率（已含实现率/隐含赔率）对底池赔率，河牌要求略高。
  // 大额/超池下注的范围远强于普通下注，赔率之外再加一层门槛，
  // 避免拿中等牌去抓超池下注。
  const betRatio = opt.call / Math.max(1, h.pot - opt.call);
  let margin = river ? 0.015 : board.length === 4 ? 0.01 : 0.0;
  margin += Math.min(river ? 0.09 : 0.05, Math.max(0, betRatio - 0.75) * 0.07);
  margin += T().callMarginOffset + ADJ().callMarginOffset - profile.call;
  if (effEquity >= potOdds + margin) return { kind: "call", amount: 0 };
  return { kind: "fold", amount: 0 };
}

// 计算陪练的行动。h=当前手牌，p=陪练的 hand player，opt=服务端 choices() 的结果。
// rankHand(hole, board) 由服务端注入，返回 best() 的牌型结果（含 kind/cards）。
function decideInternal(h, p, opt, rankHand) {
  if (!opt) return { kind: "check", amount: 0 };
  try {
    maybeSaveMemory();
    // 上一手我下注后没再被询问就进入新一手：当时未弃牌的对手弃牌了
    // （河牌被跟注摊牌无法区分，故河牌不推断；all-in 同理）。
    const heroId = playerKey(p);
    const pending = heroId != null ? pendingFinalFolds.get(heroId) : null;
    if (pending && h.id !== pending.handId) {
      if (pending.kind === "raise" && !pending.allIn && pending.street < 3) {
        for (const id of pending.oppIds) {
          const st = statsFor(id);
          touchStats(st);
          st.folds++; st.facedBet++; st.foldToBet++;
        }
      }
      pendingFinalFolds.delete(heroId);
    }
    if (!learnFromMoves(h)) observeSnapshot(h, p, opt);
  } catch { /* 学习失败不影响决策 */ }
  activeAdjustment = computeAdjustment(h, p);
  const profile = profileFor(p);
  const opp = Math.max(1, opponentCount(h, p));
  let action;
  try {
    action = h.street === 0
      ? decidePreflop(h, p, opt, opp, profile)
      : decidePostflop(h, p, opt, rankHand, opp, profile);
  } catch {
    // 任何异常都退回最保守的合法动作，不让陪练卡死牌局。
    action = opt.call > 0 ? { kind: "fold", amount: 0 } : { kind: "check", amount: 0 };
  }
  const snap = playerKey(p) != null ? lastSnapshots.get(playerKey(p)) : null;
  if (snap) {
    snap.heroId = playerKey(p);
    snap.heroAction = action;
    snap.heroAllIn = action.kind === "raise" && action.amount >= opt.max;
  }
  if (playerKey(p) != null) {
    setBounded(pendingFinalFolds, playerKey(p), {
      handId: h.id, kind: action.kind, street: h.street,
      allIn: action.kind === "raise" && action.amount >= opt.max,
      oppIds: (h.players || [])
        .filter((q) => playerKey(q) !== playerKey(p) && !q.folded)
        .map((q) => playerKey(q))
    });
  }
  return action;
}

export function decideBotAction(h, p, opt, rankHand) {
  activeTuning = TUNING;
  return decideInternal(h, p, opt, rankHand);
}

// 生成参数变体（模拟调参用）。JS 单线程同步执行，切换 activeTuning 安全。
export function createBot(overrides) {
  const tuning = { ...TUNING, ...overrides };
  return (h, p, opt, rankHand) => {
    activeTuning = tuning;
    try { return decideInternal(h, p, opt, rankHand); }
    finally { activeTuning = TUNING; }
  };
}
