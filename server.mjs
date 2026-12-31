// server/index.ts
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzip, gzipSync } from "node:zlib";
import { botPlayer, decideBotAction } from "./bot.mjs";

// server/common.ts
import { randomInt as randomInt2, randomUUID } from "node:crypto";

// shared/models.ts
var modes = ["holdem", "squid", "mushroom", "omaha", "short", "sng"];
var names = {
  holdem: "\u5FB7\u5DDE",
  squid: "\u9C7F\u9C7C\u6E38\u620F",
  mushroom: "\u8611\u83C7\u6E38\u620F",
  omaha: "\u5965\u9A6C\u54C8",
  short: "\u77ED\u724C",
  sng: "SNG"
};
var shortNames = { ...names, squid: "\u9C7F\u9C7C", mushroom: "\u8611\u83C7", omaha: "PLO" };
function limits(mode) {
  if (mode === "short" || mode === "omaha") return [2, 6];
  if (mode === "squid") return [4, 9];
  return [2, mode === "mushroom" ? 8 : 9];
}
function defaults(mode) {
  const buy = mode === "short" ? 50 : mode === "sng" ? 2e3 : 200;
  return {
    mode,
    name: "",
    club: "",
    seats: ["sng", "short", "omaha"].includes(mode) ? 6 : 8,
    sb: mode === "sng" ? 10 : 1,
    bb: mode === "sng" ? 20 : 2,
    ante: mode === "short" ? 1 : 0,
    straddle: false,
    minBuy: buy,
    maxBuy: mode === "sng" ? buy : buy * 4,
    cap: 0,
    minutes: 30,
    turnTime: 25,
    twice: false,
    potLimit: mode === "omaha",
    hole: mode === "omaha" ? 4 : 2,
    approval: false,
    randomSeat: false,
    muteWatch: false,
    muteAllIn: false,
    waitFull: mode === "sng",
    delayHole: false,
    allowWatch: true,
    autoStart: true,
    fishMode: "classic",
    fishValue: 1,
    fishCount: 5,
    fishPlayers: 4,
    firstDouble: false,
    lastDouble: false,
    firstShow: false,
    mushAll: true,
    mushDouble: false,
    mushValue: 0.5,
    mushShow: false,
    levelMinutes: 3,
    randomDealer: false,
    fishDeposit: false,
    insurance: false,
    gps: false,
    doubleAnte: false,
    activity: false,
    autoTop: false,
    sevenTwo: false,
    bomb: false
  };
}
function variant(r) {
  return r.mode === "short" ? "short" : r.mode === "omaha" ? r.hole === 5 ? "omaha5" : "omaha" : "holdem";
}
var unit = (r) => r.mode === "short" ? r.ante : r.bb;
var actions = {
  fold: "\u5F03\u724C",
  check: "\u8FC7\u724C",
  call: "\u8DDF\u6CE8",
  raise: "\u52A0\u6CE8",
  allin: "\u5168\u4E0B",
  bet: "\u4E0B\u6CE8",
  sb: "\u5C0F\u76F2",
  bb: "\u5927\u76F2",
  ante: "\u524D\u6CE8",
  straddle: "\u6293\u5934",
  dealer: "\u5E84\u5BB6\u6CE8",
  deal: "\u53D1\u724C",
  win: "\u6536\u6C60",
  time: "\u5EF6\u65F6",
  timeout: "\u8D85\u65F6\u5F03\u724C",
  show: "\u4EAE\u724C",
  special: "\u73A9\u6CD5\u5206",
  refund: "\u9000\u56DE",
  insurance: "\u4FDD\u9669"
};
var coins = {
  diamond: "\u94BB\u77F3",
  gold: "\u91D1\u5E01",
  usd: "\u7F8E\u5143($)",
  points: "\u79EF\u5206",
  trial: "\u4F53\u9A8C\u91D1",
  ticket: "\u95E8\u7968",
  time: "\u5EF6\u65F6\u5361",
  peek: "\u770B\u724C\u5361"
};
var initialPrefs = {
  sound: true,
  voice: true,
  vibration: false,
  four: false,
  back: 0,
  felt: 0,
  language: "\u7B80\u4F53\u4E2D\u6587",
  keep: true,
  hide: false,
  confirm: true,
  quiet: false,
  showBB: false,
  autoMuck: true,
  notifications: true
};
var initialWallet = () => ({
  diamond: 3,
  gold: 0,
  usd: 0,
  points: 0,
  trial: 0,
  ticket: 0,
  time: 0,
  peek: 0
});
var levels = [
  10,
  15,
  25,
  50,
  75,
  100,
  150,
  200,
  300,
  400,
  600,
  800,
  1e3,
  1500,
  2e3,
  3e3,
  4e3,
  6e3,
  8e3,
  12e3,
  16e3
];

// server/poker.ts
import { randomInt } from "node:crypto";

// shared/cards.ts
var RANKS = "23456789TJQKA";
var SUITS = "shdc";
function deck(variant2 = "holdem") {
  return [...variant2 === "short" ? RANKS.slice(4) : RANKS].flatMap((r) => [...SUITS].map((s2) => r + s2));
}
function shuffle(values, randomInt4) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = randomInt4(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}
var holeCount = (v) => v === "omaha" ? 4 : v === "omaha5" ? 5 : 2;
var isPlo = (v) => v === "omaha" || v === "omaha5";
function combos(arr, count) {
  if (count === 0) return [[]];
  if (arr.length < count || count < 0) return [];
  if (arr.length === count) return [arr.slice()];
  const result = [];
  function add(from, chosen) {
    if (chosen.length === count) {
      result.push(chosen.slice());
      return;
    }
    for (let i = from; i <= arr.length - count + chosen.length; i++) {
      chosen.push(arr[i]);
      add(i + 1, chosen);
      chosen.pop();
    }
  }
  add(0, []);
  return result;
}
var handNames = [
  "\u9AD8\u724C",
  "\u4E00\u5BF9",
  "\u4E24\u5BF9",
  "\u4E09\u6761",
  "\u987A\u5B50",
  "\u540C\u82B1",
  "\u846B\u82A6",
  "\u56DB\u6761",
  "\u540C\u82B1\u987A",
  "\u7687\u5BB6\u540C\u82B1\u987A"
];
var rankOf = Object.fromEntries([...RANKS].map((r, i) => [r, i + 2]));
function five(cards, short = false) {
  if (cards.length !== 5) throw Error("\u6BD4\u724C\u9700\u8981\u4E94\u5F20\u724C");
  const counts = /* @__PURE__ */ new Map();
  for (const c of cards) {
    const r = rankOf[c[0]];
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  const sorted = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || b - a);
  const [top, next] = sorted;
  const n = counts.get(top), m = counts.get(next);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const wheelHigh = short ? 9 : 5;
  const straight = sorted.length !== 5 ? 0 : top - sorted[4] === 4 ? top : top === 14 && next === wheelHigh && sorted[4] === wheelHigh - 3 ? wheelHigh : 0;
  const kind = straight && flush ? straight === 14 ? 9 : 8 : n === 4 ? 7 : n === 3 && m === 2 ? 6 : flush ? 5 : straight ? 4 : n === 3 ? 3 : n === 2 && m === 2 ? 2 : n === 2 ? 1 : 0;
  let value = short && [5, 6].includes(kind) ? 11 - kind : kind;
  const tie = straight ? [straight] : sorted;
  for (let i = 0; i < 5; i++) value = value * 15 + (tie[i] || 0);
  return { value, kind, name: handNames[kind], cards };
}
function best(hole, community, variant2 = "holdem") {
  let answer = { value: -1, kind: -1, name: "\u672A\u6210\u724C", cards: [] };
  function compare(cards) {
    const candidate = five(cards, variant2 === "short");
    if (candidate.value > answer.value) answer = candidate;
  }
  if (isPlo(variant2)) {
    const board = combos(community, 3);
    for (const pair of combos(hole, 2)) for (const three of board) compare([...pair, ...three]);
  } else for (const cards of combos([...hole, ...community], 5)) compare(cards);
  return answer;
}

// server/poker.ts
var total = (list) => list.reduce((a, b) => a + b, 0);
function requireThat(ok, message) {
  if (!ok) throw Error(message);
}
function record(h, p, kind, value = 0, at = Date.now(), extra = {}) {
  h.moves.push({
    id: p?.id || "",
    kind,
    value,
    at,
    pot: h.pot,
    street: h.street,
    stack: p?.stack || 0,
    roundBet: p?.bet || 0,
    ...extra
  });
  if (p) p.last = actions[kind] + (value ? " " + value : "");
}
function pay(h, p, n, kind, at, live = true) {
  const amount = Math.min(n, p.stack);
  p.stack -= amount;
  p.spent += amount;
  h.pot += amount;
  if (live) p.bet += amount;
  record(
    h,
    p,
    amount && p.stack === 0 && ["bet", "raise", "call"].includes(kind) ? "allin" : kind,
    amount,
    at
  );
}
var canPlay = (p) => !p.folded && p.stack > 0;
function around(list, after) {
  const start = list.findIndex((p) => p.seat > after);
  return start < 0 ? list.slice() : list.slice(start).concat(list.slice(0, start));
}
function dealNext(h, run, at) {
  const b = h.boards[run];
  h.shoe.pop();
  b.push(...h.shoe.splice(0, b.length ? 1 : 3));
  h.street = b.length - 2;
  record(h, void 0, "deal", 0, at, { board: b.slice(), run });
}
function startRound(rules, people, id, no, lastDealer, at = Date.now(), cards) {
  requireThat(people.length >= 2 && people.length <= rules.seats, "\u81F3\u5C11\u4E24\u4F4D\u73A9\u5BB6\u624D\u80FD\u5F00\u5C40");
  requireThat(
    people.every((p) => p.stack > 0 && Number.isSafeInteger(p.stack)),
    "\u5E26\u5165\u6570\u989D\u65E0\u6548"
  );
  const r = { ...rules }, v = variant(r);
  const shoe = cards ? cards.slice() : shuffle(deck(v), randomInt);
  const players = people.slice().sort((a, b) => a.seat - b.seat).map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    seat: p.seat,
    stack: p.stack,
    bot: p.bot,
    start: p.stack,
    hole: [],
    bet: 0,
    spent: 0,
    folded: false,
    won: 0,
    bonus: 0,
    position: "",
    show: false,
    nameOfHand: "",
    bestCards: [],
    last: ""
  }));
  const dealer = r.mode === "squid" && r.randomDealer ? players[randomInt(players.length)].seat : around(players, lastDealer)[0].seat;
  const order = around(players, dealer);
  const button = order.at(-1);
  const small = order.length === 2 ? button : order[0];
  const big = order.length === 2 ? order[0] : order[1];
  const bb = unit(r);
  const h = {
    rules: r,
    id,
    no,
    when: at,
    end: 0,
    street: 0,
    players,
    dealer,
    turn: "",
    deadline: 0,
    pot: 0,
    boards: [[]],
    moves: [],
    pots: [],
    bb,
    note: "",
    showdown: false,
    shoe,
    price: bb,
    increment: bb,
    acted: {},
    extended: [],
    peeked: []
  };
  const names2 = ["UTG", "UTG+1", "MP", "LJ", "HJ", "CO"];
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    p.position = p === button ? "BTN" : p === small ? "SB" : p === big ? "BB" : i === 2 && order.length > 4 ? "UTG" : names2[names2.length - (order.length - 1 - i)] || "MP";
  }
  for (let n = 0; n < holeCount(v); n++) for (const p of order) p.hole.push(shoe.shift());
  const bomb = r.bomb && no % 5 === 0;
  if (r.ante || bomb) for (const p of order) pay(h, p, r.ante + (bomb ? bb * 3 : 0), "ante", at, false);
  let after = big.seat;
  if (bomb) {
    h.note = "\u66B4\u51FB\u5E95\u6C60 \xB7 \u76F4\u63A5\u7FFB\u724C";
    h.price = 0;
    dealNext(h, 0, at);
    after = dealer;
  } else if (r.mode === "short") {
    if (r.doubleAnte) pay(h, button, r.ante, "dealer", at);
    else h.price = 0;
    after = dealer;
  } else {
    pay(h, small, r.sb, "sb", at);
    pay(h, big, bb, "bb", at);
    if (r.straddle && order.length >= 3) {
      pay(h, order[2], 2 * bb, "straddle", at);
      h.price = h.increment = 2 * bb;
      after = order[2].seat;
    }
  }
  advance(h, after, at);
  return h;
}
function choices(h, id) {
  const p = h.players.find((p2) => p2.id === id);
  requireThat(p && h.turn === id && !h.end && !h.insuranceOffer && canPlay(p), "\u8FD8\u6CA1\u6709\u8F6E\u5230\u4F60");
  const gap = Math.max(0, h.price - p.bet), call = Math.min(p.stack, gap), all = p.stack + p.bet;
  const max = h.rules.potLimit ? Math.min(all, h.price + h.pot + gap) : all;
  const min = Math.min(all, h.price ? h.price + h.increment : h.bb);
  const open = h.acted[id] === void 0 || h.price - h.acted[id] >= h.increment;
  const opponent = h.players.some((q) => q.id !== id && canPlay(q) && q.stack + q.bet > h.price);
  const canRaise = open && opponent && max > h.price && min <= max;
  return { target: h.price, call, min, max, canRaise, canAll: all <= h.price || canRaise && all === max };
}
function action(h, id, kind, n = 0, at = Date.now(), timeout = false) {
  const c = choices(h, id);
  const p = h.players.find((p2) => p2.id === id);
  if (kind === "fold") {
    p.folded = true;
    record(h, p, timeout ? "timeout" : "fold", 0, at);
  } else if (kind === "check") {
    requireThat(!c.call, "\u5F53\u524D\u9700\u8981\u8DDF\u6CE8");
    record(h, p, "check", 0, at);
  } else if (kind === "call" || kind === "allin" && c.call === p.stack) {
    requireThat(c.call > 0, "\u65E0\u9700\u8DDF\u6CE8\uFF0C\u8BF7\u8FC7\u724C");
    pay(h, p, c.call, "call", at);
  } else {
    requireThat(kind === "raise" || kind === "allin", "\u672A\u77E5\u52A8\u4F5C");
    if (kind === "allin") {
      requireThat(c.canAll, "\u8D85\u51FA\u5F53\u524D\u53EF\u52A0\u6CE8\u4E0A\u9650");
      n = p.stack + p.bet;
    }
    requireThat(c.canRaise && Number.isSafeInteger(n) && n >= c.min && n <= c.max, "\u52A0\u6CE8\u91D1\u989D\u4E0D\u5728\u53EF\u9009\u8303\u56F4\u5185");
    const delta = n - h.price;
    pay(h, p, n - p.bet, h.price ? "raise" : "bet", at);
    if (delta >= h.increment) h.increment = delta;
    h.price = n;
  }
  h.acted[id] = h.price;
  advance(h, p.seat, at);
}
const ROUND_END_MS = 500;
function advance(h, after, at, delayed = true) {
  const alive = h.players.filter((p) => !p.folded);
  h.turn = "";
  h.deadline = 0;
  delete h.roundEnd;
  if (alive.length === 1) {
    settle(h, at);
    return;
  }
  const active = alive.filter(canPlay);
  const next = around(active, after).find(
    (p) => p.bet < h.price || active.length > 1 && h.acted[p.id] === void 0
  );
  if (next) {
    h.turn = next.id;
    h.deadline = at + h.rules.turnTime * 1e3;
    return;
  }
  if (delayed) {
    // 一轮下注结束先停 500ms，让桌面上的音效/动作画面播完再发下一街或结算。
    h.roundEnd = true;
    h.deadline = at + ROUND_END_MS;
    return;
  }
  if (h.street === 3) {
    settle(h, at);
    return;
  }
  if (active.length < 2) {
    runout(h, at);
    return;
  }
  for (const p of h.players) {
    p.bet = 0;
    if (!p.folded && p.stack) p.last = "";
  }
  h.acted = {};
  h.price = 0;
  h.increment = h.bb;
  dealNext(h, 0, at);
  advance(h, h.dealer, at);
}
const RUNOUT_STEP_MS = 1000;
const RUNOUT_VOTE_MS = 10000;
function runout(h, at) {
  const alive = h.players.filter((p) => !p.folded);
  for (const p of alive) p.show = true;
  for (const p of h.players) p.bet = 0;
  const count = h.boards[0].length;
  // One burn per remaining street, plus the remaining community cards.
  const need = count === 0 ? 8 : count === 3 ? 4 : 2;
  const twice = h.rules.twice && h.shoe.length >= need * 2;
  if (twice) {
    const pending = alive.filter((p) => !p.bot).map((p) => p.id);
    if (pending.length) {
      h.runout = { pending };
      h.deadline = at + RUNOUT_VOTE_MS;
      return;
    }
  }
  startRunout(h, twice, at);
}
function voteRunout(h, id, twice, at) {
  const pending = h.runout?.pending;
  requireThat(pending?.includes(id) && typeof twice === "boolean", "当前无法选择发牌次数");
  if (twice && pending.length > 1) {
    pending.splice(pending.indexOf(id), 1);
    return;
  }
  startRunout(h, twice, at);
}
function startRunout(h, twice, at) {
  const board = h.boards[0];
  h.runout = {};
  if (twice) h.boards.push(board.slice());
  if (offerInsurance(h, at)) return;
  // Allow time for the chips to reach the pot before the flop.
  h.deadline = at + (board.length ? RUNOUT_STEP_MS : 600);
}
function stepRunout(h, at) {
  if (h.runout.pending) return startRunout(h, false, at);
  const run = h.boards.findIndex((board) => board.length < 5);
  dealNext(h, run, at);
  if (h.boards.every((board) => board.length === 5)) {
    delete h.runout;
    settle(h, at);
    return;
  }
  if (!offerInsurance(h, at)) h.deadline = at + RUNOUT_STEP_MS;
}
// Insurance odds table (outs -> odds), per the classic live-game schedule.
// Premium = ceil(cover / odds(selected outs)). More than 15 outs is capped.
// Defaults below; the admin insurance page (/insurance.html) can edit the
// table and the global on/off switch, persisted in s.insuranceConfig via
// commit(). Each offer snapshots the table in force at quote time and the
// purchase is priced from that snapshot (quote locking), so editing the
// table never reprices an offer already on screen.
const INSURANCE_ODDS_DEFAULT = [30, 16, 10, 8, 6, 5, 4, 3.5, 3, 2.5, 2.2, 2, 1.8, 1.6, 1.4];
const INSURANCE_ODDS_CAP_DEFAULT = 1.4;
function validOddsTable(odds, cap) {
  return Array.isArray(odds) && odds.length === 15 &&
    odds.every((x) => typeof x === "number" && Number.isFinite(x) && x > 0 && x <= 1000) &&
    odds.every((x, i) => i === 0 || x <= odds[i - 1]) &&
    typeof cap === "number" && Number.isFinite(cap) && cap > 0 && cap <= odds[14];
}
function insuranceConfig() {
  const c = typeof s !== "undefined" ? s?.insuranceConfig : null;
  const ok = c && validOddsTable(c.odds, c.cap);
  return {
    enabled: !c || c.enabled !== false,
    odds: ok ? c.odds.slice() : INSURANCE_ODDS_DEFAULT.slice(),
    cap: ok ? c.cap : INSURANCE_ODDS_CAP_DEFAULT,
    custom: !!ok
  };
}
// table is the 15-entry odds list (index 0 = 1 out); omit for current config.
function insuranceOdds(outs, table, cap) {
  const t = table || insuranceConfig().odds;
  const c = cap ?? insuranceConfig().cap;
  return outs > 15 ? c : t[outs - 1];
}
// Full insurance process log, archived with the hand (SQLite hands table,
// JSON value) for backend review: offer / buy / decline / cancel / settle /
// summary events. Outs are computed from shown cards only; folded hole
// cards are never recorded here.
function insuranceLog(h, event) {
  (h.insuranceLog ??= []).push(event);
}
function insuranceSummary(h) {
  const board = h.boards[0];
  const byPlayer = {};
  for (const bet of h.insuranceBets || []) {
    const dealt = board[bet.street] || null;
    const hit = !!dealt && bet.outs.includes(dealt);
    const payout = hit ? bet.cover : 0;
    const net = dealt ? payout - bet.premium : 0;
    const row = byPlayer[bet.id] ??= {
      id: bet.id,
      name: h.players.find((p) => p.id === bet.id)?.name || "",
      bets: [], premium: 0, payout: 0, net: 0, debtRemaining: 0
    };
    row.bets.push({
      street: bet.street, outCards: bet.outs.slice(), outs: bet.outs.length,
      cover: bet.cover, premium: bet.premium, dealtCard: dealt, hit,
      payout, net, void: !dealt,
      premiumPaidFrom: bet.premiumPaidFrom || "debt",
      premiumPaidStack: bet.premiumPaidStack || 0,
      premiumDebt: bet.premiumDebt ?? bet.premium,
      debtCollected: bet.debtCollected || 0,
      debtRemaining: bet.debtRemaining || 0
    });
    if (dealt) { row.premium += bet.premium; row.payout += payout; row.net += net; row.debtRemaining += bet.debtRemaining || 0; }
  }
  return Object.values(byPlayer);
}
// Collect remaining premium debt from a stack that grew after settle()
// (special-mode bonuses in complete()); reduces per-bet debtRemaining in
// order so insuranceSummary stays accurate. Returns amount collected.
function collectInsuranceDebt(h, id, available) {
  let left = Math.max(0, available);
  let collected = 0;
  for (const bet of h.insuranceBets || []) {
    if (!left) break;
    if (bet.id !== id || !bet.debtRemaining) continue;
    const take = Math.min(left, bet.debtRemaining);
    bet.debtRemaining -= take;
    bet.debtCollected = (bet.debtCollected || 0) + take;
    left -= take;
    collected += take;
  }
  return collected;
}
function offerInsurance(h, at) {
  const board = h.boards[0];
  // Offered during an all-in runout after the flop (before the turn) and
  // after the turn (before the river), judged fresh each street: buying on
  // the flop does not skip the turn. If the flop buyer still leads the
  // largest pot on the turn they may continue (outs recalculated, premium
  // repriced by the new outs count); if they were overtaken, the new leader
  // is offered river insurance instead. Insurance covers only the next
  // card dealt each street.
  if ((board.length !== 3 && board.length !== 4) || !h.rules.insurance || h.rules.twice) return false;
  if (!insuranceConfig().enabled) return false; // global admin switch
  if (h.rules.mode === "sng") return false;
  if (h.insuranceOffer || h.insuranceAskedFor === board.length) return false;
  const alive = h.players.filter((p) => !p.folded);
  if (alive.length < 2) return false;
  h.insuranceAskedFor = board.length;
  // Largest pot layer by spent tiers, mirroring settle(): refund layers
  // (single payer, or no live payer) are not pots. Ties go to the lower
  // layer (main pot first). Only players eligible for that layer can buy;
  // a short stack outside the largest pot has no purchase right.
  let previous = 0, largest = null;
  for (const layer of [...new Set(h.players.map((p) => p.spent))].filter(Boolean).sort((a, b) => a - b)) {
    const payers = h.players.filter((p) => p.spent >= layer);
    const amount = (layer - previous) * payers.length;
    previous = layer;
    const live = payers.filter((p) => !p.folded);
    if (payers.length === 1 || !live.length) continue;
    if (!largest || amount > largest.amount) largest = { amount, eligible: live };
  }
  if (!largest || largest.amount <= 0) return false;
  const v = variant(h.rules);
  const values = largest.eligible.map((p) => ({ p, value: best(p.hole, board, v).value }));
  const top = Math.max(...values.map((x) => x.value));
  const leaders = values.filter((x) => x.value === top);
  // Tied leaders (same hand strength) cannot buy, even with a redraw edge.
  if (leaders.length !== 1) return false;
  const a = leaders[0].p;
  if (a.bot) return false;
  // Unknown cards exclude the board and every live player's hole cards
  // (shown at runout); folded hole cards stay unknown so nothing leaks.
  const seen = [...board, ...alive.flatMap((p) => p.hole)];
  const unseen = deck(v).filter((c) => !seen.includes(c));
  const others = alive.filter((p) => p.id !== a.id);
  const outCards = unseen.filter((c) => {
    const mine = best(a.hole, [...board, c], v).value;
    return others.some((p) => best(p.hole, [...board, c], v).value > mine);
  });
  if (!outCards.length) return false;
  const maxCover = largest.amount;
  // Previous-street context for the panel: who was offered/bought last
  // street, how many outs there were, and whether bought outs hit.
  const prev = h.insuranceLastOffer || null;
  const prevBets = (h.insuranceBets || []).filter((b) => b.street === board.length - 1);
  const prevDealt = board[board.length - 1];
  const prevHit = prevBets.some((b) => b.outs.includes(prevDealt));
  const cfg = insuranceConfig();
  h.insuranceOffer = {
    id: a.id,
    // Legacy fields for older clients: full-pot cover, all outs.
    premium: Math.ceil(maxCover / insuranceOdds(outCards.length, cfg.odds, cfg.cap)),
    cover: maxCover,
    maxCover,
    outs: outCards.length,
    outCards,
    unknown: unseen.length,
    street: board.length,
    // Quote-locked odds snapshot ([0, ...table] for panel indexing);
    // insure() prices from this snapshot, not the live config.
    odds: [0, ...cfg.odds],
    oddsCap: cfg.cap,
    aliveCount: alive.length,
    buyerStack: a.stack,
    eligibleCount: largest.eligible.length,
    prevOuts: prev && prev.street === board.length - 1 ? prev.outs : null,
    prevBuyerId: prevBets[0]?.id || null,
    prevBought: prevBets.length > 0,
    prevHit,
    continuation: prevBets.length > 0 && prevBets[0].id === a.id,
    overtaken: prevBets.length > 0 && prevBets[0].id !== a.id
  };
  h.insuranceLastOffer = { id: a.id, street: board.length, outs: outCards.length };
  insuranceLog(h, {
    type: "offer", at, street: board.length, id: a.id, name: a.name,
    outCards: outCards.slice(), outs: outCards.length, unknown: unseen.length,
    maxCover, odds: insuranceOdds(outCards.length, cfg.odds, cfg.cap),
    fullPremium: h.insuranceOffer.premium,
    aliveCount: alive.length, eligibleCount: largest.eligible.length,
    prevOuts: h.insuranceOffer.prevOuts,
    continuation: h.insuranceOffer.continuation,
    overtaken: h.insuranceOffer.overtaken
  });
  h.deadline = at + 15e3;
  h.turn = a.id;
  return true;
}
function insure(h, id, buy, at = Date.now(), payload, reason = "manual") {
  const o = h.insuranceOffer;
  requireThat(o && o.id === id, "未发起保险选择");
  if (buy) {
    // purchases: [{outs, cover}] in 1-2 groups (split buying); legacy
    // clients send buy:true with optional outs/cover for a single group.
    const groups = Array.isArray(payload?.purchases) ? payload.purchases
      : [{ outs: payload?.outs ?? o.outCards.slice(), cover: payload?.cover ?? o.maxCover }];
    requireThat(groups.length >= 1 && groups.length <= 2, "保险购买组数无效");
    // Price from the quote-locked snapshot, not the live admin config.
    const lockedTable = Array.isArray(o.odds) && o.odds.length === 16 ? o.odds.slice(1) : null;
    const lockedCap = typeof o.oddsCap === "number" ? o.oddsCap : null;
    const used = new Set();
    const bets = groups.map((g) => {
      requireThat(
        g && Array.isArray(g.outs) && g.outs.length > 0 &&
        new Set(g.outs).size === g.outs.length &&
        g.outs.every((c) => o.outCards.includes(c) && !used.has(c)),
        "保险 outs 选择无效"
      );
      g.outs.forEach((c) => used.add(c));
      requireThat(
        Number.isSafeInteger(g.cover) && g.cover > 0 && g.cover <= o.maxCover,
        "保险保障额无效"
      );
      return {
        id,
        street: o.street,
        outs: g.outs.slice(),
        cover: g.cover,
        premium: Math.ceil(g.cover / insuranceOdds(g.outs.length, lockedTable, lockedCap))
      };
    });
    // Premium is prepaid, never post-charged into a negative stack: deduct
    // from chips behind first (covering player); any shortfall (typical
    // all-in leader with stack 0) is recorded as premium debt on the bet,
    // collected at settle from winnings/payout/refund, and any remainder
    // becomes score.insuranceDebt in complete() (repaid from later buy-ins).
    const buyer = h.players.find((p) => p.id === id);
    const stackBefore = buyer ? buyer.stack : 0;
    let stackLeft = stackBefore;
    for (const b of bets) {
      b.premiumPaidStack = Math.min(stackLeft, b.premium);
      b.premiumDebt = b.premium - b.premiumPaidStack;
      b.premiumPaidFrom = b.premiumDebt === 0 ? "stack" : b.premiumPaidStack === 0 ? "debt" : "mixed";
      stackLeft -= b.premiumPaidStack;
    }
    const paidStack = stackBefore - stackLeft;
    if (buyer && paidStack) { buyer.stack -= paidStack; buyer.bonus -= paidStack; }
    (h.insuranceBets ??= []).push(...bets);
    insuranceLog(h, {
      type: "buy", at, street: o.street, id,
      name: buyer?.name || "",
      groups: bets.map((b) => ({
        outCards: b.outs.slice(), outs: b.outs.length, cover: b.cover,
        odds: insuranceOdds(b.outs.length, lockedTable, lockedCap), premium: b.premium,
        premiumPaidFrom: b.premiumPaidFrom,
        premiumPaidStack: b.premiumPaidStack, premiumDebt: b.premiumDebt
      })),
      premium: bets.reduce((sum, b) => sum + b.premium, 0),
      premiumPaidStack: paidStack,
      premiumDebt: bets.reduce((sum, b) => sum + b.premiumDebt, 0),
      stackBefore, stackAfter: buyer ? buyer.stack : 0,
      cover: bets.reduce((sum, b) => sum + b.cover, 0)
    });
  } else {
    insuranceLog(h, {
      type: "decline", at, street: o.street, id, reason,
      name: h.players.find((p) => p.id === id)?.name || "",
      outs: o.outs, maxCover: o.maxCover, fullPremium: o.premium
    });
  }
  delete h.insuranceOffer;
  h.turn = "";
  if (!h.runout) return runout(h, at);
  h.deadline = at + RUNOUT_STEP_MS;
}
function settle(h, at) {
  h.street = 4;
  h.end = at;
  h.deadline = 0;
  h.turn = "";
  delete h.roundEnd;
  const alive = h.players.filter((p) => !p.folded);
  h.showdown = alive.length > 1;
  const ranks = h.boards.map(
    (b) => Object.fromEntries(alive.map((p) => [p.id, best(p.hole, b, variant(h.rules))]))
  );
  if (h.showdown)
    for (const p of alive) {
      p.show = true;
      p.nameOfHand = ranks.map((k) => k[p.id].name).join(" / ");
      p.bestCards = ranks[0][p.id].cards;
    }
  let previous = 0;
  for (const layer of [...new Set(h.players.map((p) => p.spent))].filter(Boolean).sort((a, b) => a - b)) {
    const payers = h.players.filter((p) => p.spent >= layer);
    const amount = (layer - previous) * payers.length;
    previous = layer;
    const live = payers.filter((p) => !p.folded);
    const refund = payers.length === 1 || !live.length;
    const eligible = refund ? payers : live;
    const runs = eligible.length > 1 && !refund ? h.boards.length : 1;
    for (let i = 0; i < runs; i++) {
      const part = Math.floor(amount / runs) + (i < amount % runs ? 1 : 0);
      if (!part) continue;
      const order = around(eligible, h.dealer);
      const hi = refund ? 0 : Math.max(...order.map((p) => ranks[i][p.id].value));
      const winners = order.filter((p) => refund || ranks[i][p.id].value === hi);
      const shares = {};
      winners.forEach((p, j) => {
        const split = Math.floor(part / winners.length) + (j < part % winners.length ? 1 : 0);
        p.stack += split;
        shares[p.id] = split;
        if (!refund) p.won += split;
        record(h, p, refund ? "refund" : "win", split, at, { run: i });
      });
      h.pots.push({
        amount: part,
        winners: winners.map((p) => p.id),
        shares,
        eligible: eligible.map((p) => p.id),
        run: i,
        refund
      });
    }
  }
  requireThat(total(h.players.map((p) => p.start)) === total(h.players.map((p) => p.stack)) + total((h.insuranceBets || []).map((b) => b.premiumPaidStack || 0)), "\u5206\u6C60\u4E0D\u5E73\u8861");
  // Insurance settles per street, independent of the final result: if the
  // card dealt on that street was one of the bought outs, cover is paid even
  // if the buyer later re-takes the lead. A bet whose street was never dealt
  // (hand ended early) is void and the premium is not charged.
  for (const bet of h.insuranceBets || []) {
    const p = h.players.find((p2) => p2.id === bet.id);
    if (!p) continue;
    const dealt = h.boards[0][bet.street];
    if (!dealt) {
      // Void bet: refund the prepaid stack portion, cancel the debt portion.
      const refund = bet.premiumPaidStack || 0;
      if (refund) { p.stack += refund; p.bonus += refund; }
      bet.debtCollected = 0;
      bet.debtRemaining = 0;
      insuranceLog(h, {
        type: "settle", at, street: bet.street, id: bet.id, name: p.name,
        outCards: bet.outs.slice(), outs: bet.outs.length, cover: bet.cover,
        premium: bet.premium, dealtCard: null, hit: false, payout: 0, net: 0, void: true,
        premiumPaidFrom: bet.premiumPaidFrom || "debt",
        premiumPaidStack: refund, premiumDebt: bet.premiumDebt ?? bet.premium,
        debtCollected: 0, debtRemaining: 0, refund
      });
      continue;
    }
    const hit = bet.outs.includes(dealt);
    const payout = hit ? bet.cover : 0;
    const delta = payout - bet.premium;
    // Payout lands first; the premium-debt portion is then collected from
    // whatever stack exists (winnings + payout + refund), clamped at zero.
    // Any remainder is carried as insurance debt (complete()), so the stack
    // can never go negative. Legacy bets without prepaid fields are treated
    // as fully debt-financed, which also clamps them safely.
    const premiumDebt = bet.premiumDebt ?? bet.premium;
    p.stack += payout;
    const collected = Math.min(p.stack, premiumDebt);
    p.stack -= collected;
    bet.debtCollected = collected;
    bet.debtRemaining = premiumDebt - collected;
    if (bet.debtRemaining) {
      const incurred = (h.insuranceDebtIncurred ??= {});
      incurred[bet.id] = (incurred[bet.id] || 0) + bet.debtRemaining;
    }
    p.bonus += payout - premiumDebt;
    record(h, p, "insurance", delta, at, {
      insStreet: bet.street, outs: bet.outs.length, outCards: bet.outs.slice(),
      cover: bet.cover, premium: bet.premium, dealtCard: dealt, hit,
      payout, net: delta,
      premiumPaidFrom: bet.premiumPaidFrom || "debt",
      premiumPaidStack: bet.premiumPaidStack || 0, premiumDebt,
      debtCollected: collected, debtRemaining: bet.debtRemaining
    });
    insuranceLog(h, {
      type: "settle", at, street: bet.street, id: bet.id, name: p.name,
      outCards: bet.outs.slice(), outs: bet.outs.length, cover: bet.cover,
      premium: bet.premium, dealtCard: dealt, hit, payout, net: delta, void: false,
      premiumPaidFrom: bet.premiumPaidFrom || "debt",
      premiumPaidStack: bet.premiumPaidStack || 0, premiumDebt,
      debtCollected: collected, debtRemaining: bet.debtRemaining,
      stackAfter: p.stack
    });
  }
  h.insuranceSummary = insuranceSummary(h);
  if (h.insuranceSummary.length)
    insuranceLog(h, { type: "summary", at, players: h.insuranceSummary });
}
function autoMove(h, at = Date.now()) {
  if (h.insuranceOffer) {
    insure(h, h.turn, false, at, null, "timeout");
    return;
  }
  if (h.runout) return stepRunout(h, at);
  if (h.roundEnd) return advance(h, h.dealer, at, false);
  const p = h.players.find((p2) => p2.id === h.turn);
  const opt = choices(h, p.id);
  if (!p.bot) {
    action(h, p.id, opt.call ? "fold" : "check", 0, at, true);
    return;
  }
  const move = decideBotAction(h, p, opt, (hole, board) => best(hole, board, variant(h.rules)));
  action(h, p.id, move.kind, move.amount, at);
}
function currentRank(h, player) {
  const board = h.boards[0];
  if (board.length >= 3) return best(player.hole, board, variant(h.rules)).name;
  const ranks = player.hole.map(card => card[0]);
  return new Set(ranks).size < ranks.length ? handNames[1] : handNames[0];
}
function visible(h, viewer, now = Date.now(), withRevealUntil = false) {
  const { id, no, when, end, street, dealer, turn, deadline, pot, boards, moves, pots, bb, note, showdown } = h;
  const players = h.players.map((p) => {
    const own = p.id === viewer;
    const allCards = own && (!h.rules.delayHole || h.street !== 0 || h.turn === viewer || h.acted[viewer] != null || !!h.end || now >= h.when + 4e3);
    const publicAll = p.show;
    const shown = p.revealedCards || [];
    return {
      ...p,
      // 3 秒只限制发起新的亮牌；已摊牌或已亮出的牌保留到下一手替换 r.hand。
      hole: allCards || publicAll ? p.hole : p.hole.map((code, index) => shown.includes(index) ? code : ""),
      bestCards: allCards || publicAll ? p.bestCards : [],
      currentRank: (allCards || publicAll) && own && !p.folded && !p.nameOfHand ? currentRank(h, p) : "",
      nameOfHand: allCards || publicAll ? p.nameOfHand : ""
    };
  });
  return {
    id,
    no,
    when,
    end,
    street,
    players,
    dealer,
    turn,
    deadline,
    pot,
    boards,
    moves,
    pots,
    bb,
    note,
    showdown,
    revealUntil: withRevealUntil && end ? revealUntil(h) : void 0,
    runout: h.runout ? {
      voting: !!h.runout.pending,
      canChoose: h.runout.pending?.includes(viewer) ?? false
    } : void 0,
    choices: turn && turn === viewer && !h.insuranceOffer ? choices(h, viewer) : void 0,
    insuranceSummary: end ? (h.insuranceSummary || insuranceSummary(h)) : void 0,
    insuranceLog: end ? (h.insuranceLog || []) : void 0,
    hiddenBoard: h.peeked.includes(viewer) && end ? h.hiddenBoard : void 0
  };
}

// server/common.ts
var fresh = () => ({
  users: {},
  sessions: {},
  clubs: {},
  rooms: {},
  messages: {},
  revision: 0,
  recent: {}
});
var dayKey = (now = Date.now()) => {
  const d = new Date(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
};
function uid() {
  return randomUUID();
}
function code(book, size = 7) {
  const low = 10 ** (size - 1);
  for (let i = 0; i < 100; i++) {
    const s2 = String(randomInt2(low, low * 10));
    if (!Object.hasOwn(book, s2)) return s2;
  }
  throw Error("\u8BF7\u7A0D\u540E\u91CD\u8BD5");
}
function text(input, len = 32, empty = true) {
  requireThat(typeof input === "string", "\u8BF7\u8F93\u5165\u6587\u5B57");
  const s2 = input.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim();
  requireThat([...s2].length <= len, "\u8BF7\u63A7\u5236\u5728 " + len + " \u5B57\u4EE5\u5185");
  requireThat(empty || !!s2, "\u8BF7\u586B\u5199\u5B8C\u6574");
  return s2;
}
function int(n, min = 0, max = 1e8) {
  requireThat(
    typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max,
    "\u6570\u503C\u5E94\u5728 " + min + " \u5230 " + max + " \u4E4B\u95F4"
  );
  return n;
}
function get(book, id, message = "\u672A\u627E\u5230\u8BB0\u5F55") {
  requireThat(typeof id === "string" && Object.hasOwn(book, id), message);
  return book[id];
}
var profile = (u) => ({ id: u.id, name: u.name, avatar: u.avatar });
function publicMe(u) {
  const { password, recovery, locked, failures: failures2, ...rest } = u;
  if (rest.defaultRoom && !modes.includes(rest.defaultRoom.mode)) delete rest.defaultRoom;
  if (Object.keys(inactiveRooms).length) {
    const visibleHand = (id) => !Object.hasOwn(inactiveRooms, id.split("-")[0]);
    rest.favorites = rest.favorites.filter(visibleHand);
    rest.handNotes = Object.fromEntries(Object.entries(rest.handNotes).filter(([id]) => visibleHand(id)));
    rest.notices = rest.notices.filter(({ link }) => !Object.hasOwn(inactiveRooms, link?.split("/")[1]?.split("-")[0]));
  }
  return { ...rest, hasPassword: !!password };
}
function newPlayer(s2, name) {
  const id = code(s2.users);
  const p = {
    id,
    name: name || "\u724C\u53CB" + id.slice(-4),
    avatar: randomInt2(8),
    since: Date.now(),
    gender: "\u4FDD\u5BC6",
    bio: "",
    wallet: initialWallet(),
    prefs: { ...initialPrefs },
    ledger: [],
    notices: [],
    favorites: [],
    handNotes: {},
    notes: {},
    friends: [],
    requests: [],
    blocks: [],
    claims: [],
    guard: false,
    hasPassword: false,
    phone: "",
    mail: "",
    gifted: []
  };
  s2.users[id] = p;
  return p;
}
function entry(p, coin, delta, note) {
  requireThat(Object.hasOwn(p.wallet, coin) && Number.isSafeInteger(delta) && delta !== 0, "\u65E0\u6548\u6570\u989D");
  requireThat(p.wallet[coin] + delta >= 0, "\u4F59\u989D\u4E0D\u8DB3");
  p.wallet[coin] += delta;
  p.ledger.unshift({ when: Date.now(), coin, amount: delta, note, balance: p.wallet[coin] });
}
function useItem(p, type, note) {
  entry(p, p.wallet[type] > 0 ? type : "diamond", -1, note);
}
function notify(user, group, title, body, link) {
  user.notices.unshift({ id: uid(), when: Date.now(), body, title, group, read: false, link });
  user.notices.length = Math.min(200, user.notices.length);
}
function addMessage(user, list, payload) {
  const kind = payload.kind === "voice" ? "voice" : payload.kind === "emoji" ? "emoji" : "text";
  if (kind === "voice")
    requireThat(
      typeof payload.audio === "string" && payload.audio.length <= 22e4 && /^data:audio\/(webm|ogg|mp4);base64,[A-Za-z0-9+/=]+$/.test(payload.audio),
      "\u8BED\u97F3\u683C\u5F0F\u65E0\u6548\u6216\u8FC7\u957F"
    );
  const msg = kind === "voice" ? "\u8BED\u97F3\u6D88\u606F" : text(payload.text, 200, false);
  list.push({
    id: uid(),
    at: Date.now(),
    from: profile(user),
    text: msg,
    kind,
    audio: kind === "voice" ? payload.audio : void 0
  });
  if (list.length > 100) list.shift();
}
function append(arr, v) {
  if (!arr.includes(v)) arr.push(v);
}
function drop(arr, v) {
  const i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1);
}
function validateRules(input) {
  requireThat(input && modes.includes(input.mode), "\u672A\u77E5\u7684\u724C\u5C40\u7C7B\u578B");
  const r = defaults(input.mode);
  for (const key of Object.keys(r)) {
    const v = input[key] ?? r[key];
    requireThat(typeof v === typeof r[key], "\u8BF7\u68C0\u67E5\u724C\u684C\u53C2\u6570");
    if (typeof v === "number" && key !== "mushValue" && key !== "fishValue") int(v);
    Object.assign(r, { [key]: v });
  }
  r.name = text(r.name, 24, false);
  r.club = text(r.club, 7);
  int(r.seats, ...limits(r.mode));
  int(r.sb, 1, 1e5);
  int(r.bb, r.sb, 2e5);
  int(r.ante, r.mode === "short" ? 1 : 0, 2e5);
  int(r.turnTime, 5, 120);
  int(r.minutes, 1, 720);
  int(r.minBuy, 1, 2e7);
  int(r.maxBuy, r.minBuy, 8e7);
  if (r.cap) int(r.cap, r.minBuy, 1e8);
  int(r.levelMinutes, 1, 20);
  int(r.fishPlayers, 4, 9);
  int(r.fishCount, 1, 99);
  requireThat(
    r.fishValue >= 0.5 && r.fishValue <= 100 && r.mushValue >= 0.5 && r.mushValue <= 100,
    "\u73A9\u6CD5\u5206\u503C\u65E0\u6548"
  );
  requireThat(r.mode !== "squid" || r.fishPlayers <= r.seats, "\u5F00\u542F\u9C7F\u9C7C\u4EBA\u6570\u4E0D\u80FD\u5927\u4E8E\u724C\u684C\u4EBA\u6570");
  requireThat(["classic", "blood", "multiple"].includes(r.fishMode), "\u672A\u77E5\u9C7F\u9C7C\u6A21\u5F0F");
  if (r.mode === "omaha") requireThat([4, 5].includes(r.hole), "\u5965\u9A6C\u54C8\u53EF\u53D1 4 \u6216 5 \u5F20\u5E95\u724C");
  if (r.mode === "sng")
    Object.assign(r, {
      club: "",
      minBuy: 2e3,
      maxBuy: 2e3,
      sb: 10,
      bb: 20,
      waitFull: true,
      autoTop: false,
      cap: 2e3,
      approval: false
    });
  requireThat(!(r.twice && r.insurance), "\u53D1\u4E24\u6B21\u548C\u4F4E\u6C34\u4FDD\u9669\u8BF7\u9009\u62E9\u4E00\u79CD");
  return r;
}

// server/community.ts
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
function hashPassword(pw) {
  requireThat(typeof pw === "string" && pw.length >= 8 && pw.length <= 100, "\u5BC6\u7801\u9700\u4E3A 8 \u81F3 100 \u4E2A\u5B57\u7B26");
  const salt = randomBytes(16).toString("hex");
  return salt + "." + scryptSync(pw, salt, 64).toString("hex");
}
function newRecovery(u) {
  const key = randomBytes(10).toString("hex");
  u.recovery = hashPassword(key);
  return key;
}
function matches(pw, hash) {
  if (!hash || typeof pw !== "string" || pw.length > 100) return false;
  const [salt, want] = hash.split(".");
  return timingSafeEqual(scryptSync(pw, salt, 64), Buffer.from(want, "hex"));
}
function session(s2, u, label) {
  const token = randomBytes(32).toString("hex");
  s2.sessions[token] = { user: u.id, when: Date.now(), seen: Date.now(), label, trusted: true };
  return token;
}
function clubAction(s2, u, cmd, b) {
  const id = u.id;
  if (cmd === "clubNew") {
    const club = {
      id: code(s2.clubs),
      owner: id,
      admins: [],
      name: text(b.name, 24, false),
      icon: int(b.icon, 0, 11),
      about: text(b.about || "", 200),
      notice: "",
      greeting: "",
      members: [id],
      requests: [],
      review: !!b.review,
      guard: true,
      email: "",
      time: "00:00",
      created: Date.now(),
      messages: [],
      mute: [],
      blocked: []
    };
    s2.clubs[club.id] = club;
    return club.id;
  }
  const c = get(s2.clubs, b.club, "\u672A\u627E\u5230\u8BE5\u4FF1\u4E50\u90E8");
  const owner = c.owner === id, admin = owner || c.admins.includes(id);
  const check = () => requireThat(admin, "\u4EC5\u7BA1\u7406\u5458\u53EF\u64CD\u4F5C");
  if (cmd === "clubFind") {
    requireThat(!c.blocked.includes(id), "\u6682\u65F6\u65E0\u6CD5\u52A0\u5165");
    return {
      id: c.id,
      name: c.name,
      about: c.about,
      icon: c.icon,
      count: c.members.length,
      review: c.review,
      joined: c.members.includes(id),
      pending: c.requests.includes(id)
    };
  }
  if (cmd === "clubJoin") {
    requireThat(!c.blocked.includes(id), "\u6682\u65F6\u65E0\u6CD5\u52A0\u5165");
    if (c.members.includes(id)) return true;
    if (c.review) {
      if (!c.requests.includes(id)) {
        c.requests.push(id);
        for (const x of [c.owner, ...c.admins])
          notify(s2.users[x], "\u4FF1\u4E50\u90E8", "\u5165\u4F1A\u7533\u8BF7", u.name + " \u5E0C\u671B\u52A0\u5165 " + c.name, "club/" + c.id);
      }
      return false;
    }
    drop(c.requests, id);
    append(c.members, id);
    if (c.guard)
      for (const who of [c.owner, ...c.admins])
        notify(s2.users[who], "\u4FF1\u4E50\u90E8", "\u65B0\u6210\u5458", u.name + " \u52A0\u5165\u4E86 " + c.name, "club/" + c.id);
    return true;
  }
  requireThat(c.members.includes(id), "\u4F60\u8FD8\u4E0D\u662F\u4FF1\u4E50\u90E8\u6210\u5458");
  switch (cmd) {
    case "clubEdit": {
      check();
      for (const key of ["name", "about", "notice", "greeting", "email", "time"])
        if (b[key] !== void 0) {
          const value = text(b[key], key === "name" ? 24 : 300, key !== "name");
          if (key === "time") requireThat(/^([01]\d|2[0-3]):[0-5]\d$/.test(value), "\u8BF7\u9009\u62E9\u65F6\u95F4");
          if (key === "email") requireThat(!value || /^\S+@\S+\.\S+$/.test(value), "\u90AE\u7BB1\u683C\u5F0F\u9519\u8BEF");
          if (key === "notice" && c.notice !== value) {
            for (const target of c.members)
              if (target !== id)
                notify(s2.users[target], "\u4FF1\u4E50\u90E8", c.name + " \xB7 \u516C\u544A", value || "\u5DF2\u6E05\u7A7A", "club/" + c.id);
          }
          c[key] = value;
        }
      if (typeof b.review === "boolean") c.review = b.review;
      if (typeof b.guard === "boolean") c.guard = b.guard;
      if (b.icon !== void 0) c.icon = int(b.icon, 0, 11);
      break;
    }
    case "clubTalk":
      requireThat(!c.mute.includes(id), "\u53D1\u8A00\u5DF2\u53D7\u9650");
      addMessage(u, c.messages, b);
      break;
    case "clubReview": {
      check();
      requireThat(c.requests.includes(b.id), "\u7533\u8BF7\u5DF2\u5904\u7406");
      drop(c.requests, b.id);
      if (b.approve) {
        append(c.members, b.id);
        if (c.guard) {
          for (const who of [c.owner, ...c.admins])
            if (who !== id)
              notify(
                s2.users[who],
                "\u4FF1\u4E50\u90E8",
                "\u65B0\u6210\u5458",
                s2.users[b.id].name + " \u901A\u8FC7\u5BA1\u6838\uFF0C\u52A0\u5165\u4E86 " + c.name,
                "club/" + c.id
              );
        }
      }
      notify(
        s2.users[b.id],
        "\u4FF1\u4E50\u90E8",
        "\u5165\u4F1A\u5BA1\u6838",
        c.name + (b.approve ? " \u5DF2\u540C\u610F\u4F60\u7684\u7533\u8BF7" : " \u672A\u901A\u8FC7\u7533\u8BF7"),
        b.approve ? "club/" + c.id : void 0
      );
      break;
    }
    case "clubRole": {
      requireThat(owner && c.members.includes(b.id) && b.id !== id, "\u4EC5\u521B\u5EFA\u8005\u53EF\u8BBE\u7F6E\u5176\u4ED6\u6210\u5458");
      if (b.role === "owner") {
        c.owner = b.id;
        drop(c.admins, b.id);
        drop(c.mute, b.id);
      } else if (b.role === "admin") append(c.admins, b.id);
      else drop(c.admins, b.id);
      notify(
        s2.users[b.id],
        "\u4FF1\u4E50\u90E8",
        c.name + " \xB7 \u8EAB\u4EFD\u53D8\u52A8",
        b.role === "owner" ? "\u4F60\u5DF2\u6210\u4E3A\u521B\u5EFA\u8005" : b.role === "admin" ? "\u4F60\u5DF2\u6210\u4E3A\u7BA1\u7406\u5458" : "\u4F60\u5DF2\u6210\u4E3A\u666E\u901A\u6210\u5458",
        "club/" + c.id
      );
      break;
    }
    case "clubMute":
      check();
      requireThat(c.members.includes(b.id) && b.id !== c.owner, "\u65E0\u6CD5\u64CD\u4F5C");
      (c.mute.includes(b.id) ? drop : append)(c.mute, b.id);
      break;
    case "clubLeave":
    case "clubRemove": {
      const who = cmd === "clubLeave" ? id : b.id;
      if (who !== id) check();
      requireThat(c.members.includes(who) && who !== c.owner, "\u521B\u5EFA\u8005\u8BF7\u5148\u8F6C\u8BA9\u6216\u89E3\u6563\u4FF1\u4E50\u90E8");
      requireThat(owner || who === id || !c.admins.includes(who), "\u65E0\u6CD5\u79FB\u9664\u7BA1\u7406\u5458");
      requireThat(
        !Object.values(s2.rooms).some(
          (r) => r.rules.club === c.id && !r.closed && (r.owner === who || r.seats.some((p) => p.id === who))
        ),
        "\u6210\u5458\u4ECD\u5728\u724C\u5C40\u4E2D"
      );
      drop(c.members, who);
      drop(c.admins, who);
      drop(c.mute, who);
      for (const r of Object.values(s2.rooms))
        if (!r.closed && r.rules.club === c.id) r.requests = r.requests.filter((q) => q.player.id !== who);
      if (who !== id) notify(s2.users[who], "\u4FF1\u4E50\u90E8", "\u6210\u5458\u53D8\u52A8", "\u4F60\u5DF2\u88AB\u79FB\u51FA " + c.name);
      if (c.guard) {
        for (const to of [c.owner, ...c.admins])
          if (to !== id)
            notify(s2.users[to], "\u4FF1\u4E50\u90E8", "\u6210\u5458\u53D8\u52A8", s2.users[who].name + " \u5DF2\u79BB\u5F00 " + c.name, "club/" + c.id);
      }
      if (b.block && who !== id) append(c.blocked, who);
      break;
    }
    case "clubUnblock":
      check();
      drop(c.blocked, b.id);
      break;
    case "clubDelete": {
      requireThat(owner && b.confirm === c.id, "\u4EC5\u521B\u5EFA\u8005\u53EF\u89E3\u6563\uFF0C\u8BF7\u8F93\u5165\u6B63\u786E\u7684\u4FF1\u4E50\u90E8 ID");
      requireThat(
        !Object.values(s2.rooms).some((r) => !r.closed && r.rules.club === c.id),
        "\u8BF7\u5148\u7ED3\u675F\u4FF1\u4E50\u90E8\u5185\u7684\u724C\u5C40"
      );
      for (const x of c.members) if (x !== id) notify(s2.users[x], "\u4FF1\u4E50\u90E8", "\u4FF1\u4E50\u90E8\u89E3\u6563", c.name + " \u5DF2\u89E3\u6563");
      delete s2.clubs[c.id];
      break;
    }
    default:
      throw Error("\u6CA1\u6709\u8FD9\u9879\u4FF1\u4E50\u90E8\u64CD\u4F5C");
  }
}
var chatKey = (a, b) => [a, b].sort().join("-");
function accountAction(s2, u, token, cmd, b) {
  const id = u.id;
  switch (cmd) {
    case "profile": {
      u.name = text(b.name, 16, false);
      u.avatar = int(b.avatar, 0, 11);
      u.gender = text(b.gender, 6);
      u.bio = text(b.bio, 100);
      for (const r of Object.values(s2.rooms))
        if (!r.closed) {
          const p = r.seats.find((p2) => p2.id === id);
          if (p) Object.assign(p, profile(u));
          if (r.scores[id]) Object.assign(r.scores[id], profile(u));
        }
      return;
    }
    case "prefs": {
      for (const key of Object.keys(initialPrefs)) {
        if (b[key] === void 0 || typeof b[key] !== typeof initialPrefs[key]) continue;
        if (key === "back") int(b[key], 0, 5);
        if (key === "felt") int(b[key], 0, 4);
        if (key === "language")
          requireThat(["\u7B80\u4F53\u4E2D\u6587", "\u7E41\u9AD4\u4E2D\u6587", "English"].includes(b[key]), "\u6682\u4E0D\u652F\u6301\u6B64\u8BED\u8A00");
        Object.assign(u.prefs, { [key]: b[key] });
      }
      return;
    }
    case "notice": {
      if (b.clear) u.notices = u.notices.filter((n) => b.id && n.id !== b.id);
      else for (const n of u.notices) if (!b.id || n.id === b.id) n.read = true;
      return;
    }
    case "password": {
      requireThat(!u.password || matches(b.old, u.password), "\u539F\u5BC6\u7801\u4E0D\u6B63\u786E");
      u.password = hashPassword(b.password);
      const key = newRecovery(u);
      u.hasPassword = true;
      for (const [k, v] of Object.entries(s2.sessions)) if (k !== token && v.user === id) delete s2.sessions[k];
      notify(u, "\u7CFB\u7EDF", "\u672C\u5730\u5BC6\u7801\u5DF2\u66F4\u65B0", "\u5176\u4ED6\u8BBE\u5907\u5DF2\u9000\u51FA\u767B\u5F55\u3002\u8BF7\u59A5\u5584\u4FDD\u7BA1\u65B0\u7684\u627E\u56DE\u7801\u3002");
      return key;
    }
    case "binding": {
      requireThat(matches(b.password, u.password), "\u8BF7\u5148\u8BBE\u7F6E\u5E76\u8F93\u5165\u6B63\u786E\u7684\u767B\u5F55\u5BC6\u7801");
      if (b.type === "phone") {
        requireThat(!b.value || /^\+?\d{6,16}$/.test(b.value), "\u8BF7\u8F93\u5165 6 \u5230 16 \u4F4D\u53F7\u7801");
        u.phone = text(b.value, 18);
      } else {
        requireThat(!b.value || /^\S+@\S+\.\S+$/.test(b.value), "\u90AE\u7BB1\u683C\u5F0F\u9519\u8BEF");
        u.mail = text(b.value, 100);
      }
      return;
    }
    case "devices":
      return Object.entries(s2.sessions).filter(([, v]) => v.user === id).map(([k, v]) => ({ when: v.when, label: v.label, seen: v.seen, current: k === token }));
    case "revoke": {
      for (const [key, v] of Object.entries(s2.sessions))
        if (v.user === id && key !== token && (!b.when || v.when === b.when)) delete s2.sessions[key];
      return;
    }
    case "guard": {
      requireThat(matches(b.password, u.password), "\u8BF7\u5148\u8BBE\u7F6E\u5E76\u8F93\u5165\u767B\u5F55\u5BC6\u7801");
      requireThat(!b.value || u.recovery, "\u8BF7\u5148\u66F4\u65B0\u5BC6\u7801\u4EE5\u751F\u6210\u627E\u56DE\u7801");
      u.guard = !!b.value;
      return;
    }
    case "claim": {
      const type = b.type;
      requireThat(["daily", "welcome", "played", "friendly"].includes(type), "\u6D3B\u52A8\u4E0D\u5B58\u5728");
      const key = type === "daily" ? dayKey() : type;
      requireThat(!u.claims.includes(key), "\u5DF2\u9886\u53D6");
      if (type === "played")
        requireThat(
          Object.values(s2.rooms).some((r) => r.scores[id]?.hands > 0),
          "\u8BF7\u5148\u5B8C\u6210\u4E00\u624B\u5BF9\u5C40"
        );
      if (type === "friendly") requireThat(u.friends.length > 0, "\u8BF7\u5148\u6DFB\u52A0\u4E00\u4F4D\u724C\u53CB");
      u.claims.push(key);
      if (type === "daily") {
        entry(u, "diamond", 3, "\u6BCF\u65E5\u7B7E\u5230");
        entry(u, "points", 20, "\u6BCF\u65E5\u7B7E\u5230");
      }
      if (type === "welcome") {
        entry(u, "trial", 100, "\u65B0\u4EBA\u793C");
        entry(u, "ticket", 1, "\u65B0\u4EBA\u793C");
        entry(u, "gold", 200, "\u65B0\u4EBA\u793C");
      }
      if (type === "played") {
        entry(u, "time", 2, "\u9996\u624B\u5956\u52B1");
        entry(u, "points", 50, "\u9996\u624B\u5956\u52B1");
      }
      if (type === "friendly") entry(u, "peek", 2, "\u597D\u53CB\u5956\u52B1");
      notify(u, "\u6D3B\u52A8", "\u798F\u5229\u5DF2\u5230\u8D26", "\u53EF\u5728\u94B1\u5305\u7BA1\u7406\u67E5\u770B\u53D8\u52A8\u8BB0\u5F55\u3002", "wallet");
      return;
    }
    case "exchange": {
      const offers = { diamond: 10, time: 5, peek: 5, ticket: 30, gold: 10 };
      const price = get(offers, b.coin, "\u8BE5\u9053\u5177\u65E0\u6CD5\u5151\u6362");
      const n = int(b.n, 1, 99);
      const coin = b.coin;
      entry(u, "points", -price * n, "\u5151\u6362" + coins[coin]);
      entry(u, coin, n * (coin === "gold" ? 100 : 1), "\u79EF\u5206\u5151\u6362");
      return;
    }
    case "convert": {
      const n = int(b.n, 1, 100);
      requireThat(["gold", "trial", "ticket"].includes(b.coin), "\u65E0\u6CD5\u5151\u6362");
      entry(u, b.coin, -n * (b.coin === "ticket" ? 1 : 100), "\u9053\u5177\u5151\u6362");
      entry(u, b.coin === "trial" ? "points" : "diamond", n * (b.coin === "gold" ? 1 : 10), "\u9053\u5177\u5151\u6362");
      return;
    }
    case "support": {
      const msg = text(b.text, 500, false);
      notify(u, "\u7CFB\u7EDF", "\u610F\u89C1\u5DF2\u4FDD\u5B58\u5728\u672C\u673A", msg);
      return;
    }
  }
  // perf29 玩家资料卡：性别/签名/钻石 + 生涯数据（聚合该玩家在全部房间
  // score 的 hands/won/vpip/sd/sdWon）。只读命令，不改状态；允许查自己。
  if (cmd === "playerCard") {
    const target = get(s2.users, b.id, "\u672A\u627E\u5230\u8BE5\u672C\u5730\u73A9\u5BB6");
    // perf30：生涯数据以 user.stats 为准；首次查询时从 hands 归档表回填
    // 全部历史手牌（房间 score 在房间关闭后不再可靠，且摊牌计数 perf29
    // 才有，归档手牌可重算）。回填后 complete() 增量维护并随 commit 落库
    // （scope 含 target 用户）。归档扫描用 LIKE 预筛玩家 ID 再逐手核对。
    if (!target.stats) {
      const st = { hands: 0, won: 0, vpip: 0, sd: 0, sdWon: 0 };
      try {
        const rows = db.prepare("SELECT value FROM hands WHERE value LIKE ?")
          .all('%"id":"' + target.id + '"%');
        for (const row of rows) {
          let h; try { h = JSON.parse(row.value); } catch { continue; }
          const p = h.players?.find((x) => x.id === target.id);
          if (!p || !h.end) continue;
          st.hands++;
          if (p.won) st.won++;
          if (h.moves?.some((m) => m.id === target.id && m.street === 0 &&
            ["bet", "call", "raise", "allin"].includes(m.kind))) st.vpip++;
          if (h.showdown && !p.folded) { st.sd++; if (p.won) st.sdWon++; }
        }
      } catch (e) { console.error("[playerCard] stats backfill failed", e); }
      target.stats = st;
    }
    // 与现存房间 score 聚合逐项取大，兜底归档缺失的极早期手牌。
    const stats = { ...target.stats };
    const roomAgg = { hands: 0, won: 0, vpip: 0, sd: 0, sdWon: 0 };
    for (const room of Object.values(s2.rooms)) {
      const sc = room.scores[target.id];
      if (!sc) continue;
      roomAgg.hands += sc.hands || 0; roomAgg.won += sc.won || 0;
      roomAgg.vpip += sc.vpip || 0; roomAgg.sd += sc.sd || 0; roomAgg.sdWon += sc.sdWon || 0;
    }
    for (const k of Object.keys(stats)) stats[k] = Math.max(stats[k] || 0, roomAgg[k]);
    return { ...profile(target), gender: target.gender || "", bio: target.bio || "",
      diamond: target.wallet?.diamond || 0, stats };
  }
  const other = get(s2.users, b.id, "\u672A\u627E\u5230\u8BE5\u672C\u5730\u73A9\u5BB6");
  requireThat(id !== other.id, "\u4E0D\u80FD\u9009\u62E9\u81EA\u5DF1");
  if (cmd === "findUser") return profile(other);
  if (cmd === "block") {
    const blocked = u.blocks.includes(other.id);
    if (blocked) drop(u.blocks, other.id);
    else {
      append(u.blocks, other.id);
      drop(u.friends, other.id);
      drop(other.friends, id);
      drop(u.requests, other.id);
      drop(other.requests, id);
    }
    return;
  }
  if (cmd === "note") {
    u.notes[other.id] = { tag: int(b.tag, 0, 6), memo: text(b.memo, 200), alias: text(b.alias || "", 20) };
    return;
  }
  requireThat(!other.blocks.includes(id) && !u.blocks.includes(other.id), "\u65E0\u6CD5\u4E0E\u6B64\u73A9\u5BB6\u4E92\u52A8");
  switch (cmd) {
    case "friend": {
      requireThat(!u.friends.includes(other.id), "\u5DF2\u7ECF\u662F\u597D\u53CB");
      if (!other.requests.includes(id)) {
        other.requests.push(id);
        notify(other, "\u597D\u53CB", "\u597D\u53CB\u7533\u8BF7", u.name + " \u5E0C\u671B\u6DFB\u52A0\u4F60\u4E3A\u597D\u53CB", "friends/requests");
      }
      return;
    }
    case "respond": {
      requireThat(u.requests.includes(other.id), "\u5DF2\u5904\u7406\u7533\u8BF7");
      drop(u.requests, other.id);
      drop(other.requests, id);
      if (b.approve) {
        append(u.friends, other.id);
        append(other.friends, id);
        notify(other, "\u597D\u53CB", "\u5DF2\u6210\u4E3A\u597D\u53CB", u.name + " \u901A\u8FC7\u4E86\u7533\u8BF7", "friends");
      }
      return;
    }
    case "unfriend":
      drop(u.friends, other.id);
      drop(other.friends, id);
      return;
  }
  requireThat(u.friends.includes(other.id), "\u8BF7\u5148\u6DFB\u52A0\u5BF9\u65B9\u4E3A\u597D\u53CB");
  if (cmd === "inviteFriend") {
    if (b.kind === "room") {
      const r = get(s2.rooms, b.target, "\u627E\u4E0D\u5230\u724C\u5C40");
      requireThat(!r.closed && !r.stop, "\u724C\u5C40\u5373\u5C06\u7ED3\u675F\u6216\u5DF2\u7ED3\u675F");
      requireThat(!r.kicked.includes(id) && !r.kicked.includes(other.id), "\u65E0\u6CD5\u9080\u8BF7\u5165\u684C");
      if (r.rules.club) {
        const club = get(s2.clubs, r.rules.club);
        requireThat(club.members.includes(id) && club.members.includes(other.id), "\u8BF7\u5148\u9080\u8BF7\u5BF9\u65B9\u52A0\u5165\u4FF1\u4E50\u90E8");
      } else requireThat(r.owner === id || r.access.includes(id), "\u8BF7\u5148\u8FDB\u5165\u724C\u5C40");
      notify(
        other,
        "\u724C\u5C40",
        "\u597D\u53CB\u9080\u4F60\u5165\u684C",
        u.name + " \u9080\u8BF7\u4F60\u52A0\u5165\u300C" + r.name + "\u300D \xB7 " + r.id,
        "invite/room/" + r.id
      );
    } else {
      const c = get(s2.clubs, b.target, "\u4FF1\u4E50\u90E8\u4E0D\u5B58\u5728");
      requireThat(
        b.kind === "club" && c.members.includes(id) && !c.blocked.includes(other.id),
        "\u6682\u65F6\u65E0\u6CD5\u9080\u8BF7\u5BF9\u65B9"
      );
      requireThat(!c.members.includes(other.id), "\u597D\u53CB\u5DF2\u5728\u4FF1\u4E50\u90E8");
      notify(
        other,
        "\u4FF1\u4E50\u90E8",
        "\u597D\u53CB\u9080\u4F60\u5165\u4F1A",
        u.name + " \u9080\u8BF7\u4F60\u52A0\u5165\u300C" + c.name + "\u300D \xB7 " + c.id,
        "invite/club/" + c.id
      );
    }
    return;
  }
  if (cmd === "transfer") {
    requireThat(["gold", "diamond", "ticket", "time", "peek"].includes(b.coin), "\u53EA\u53EF\u8D60\u9001\u6A21\u62DF\u91D1\u5E01\u6216\u9053\u5177");
    const n = int(b.n, 1, 1e6), coin = b.coin;
    if (u.password) requireThat(matches(b.password, u.password), "\u767B\u5F55\u5BC6\u7801\u9519\u8BEF");
    entry(u, coin, -n, "\u8D60\u7ED9 " + other.name);
    entry(other, coin, n, "\u6765\u81EA " + u.name);
    notify(other, "\u597D\u53CB", "\u6536\u5230\u8D60\u9001", u.name + " \u9001\u6765 " + n + " " + coins[coin], "wallet");
    append(u.gifted, other.id);
    return;
  }
  const list = s2.messages[chatKey(u.id, other.id)] ??= [];
  if (cmd === "dm") {
    addMessage(u, list, b);
    notify(other, "\u597D\u53CB", u.name, list.at(-1).text, "dm/" + id);
    return list;
  }
  if (cmd === "messages") return list;
  throw Error("\u672A\u77E5\u547D\u4EE4");
}

// server/tables.ts
import { randomInt as randomInt3 } from "node:crypto";
var peopleHere = (c, r) => [...c.values()].filter((p) => p.room === r.id && Date.now() - p.last < 3e4);
var seatOf = (r, id) => r.seats.find((p) => p.id === id);
var isClubAdmin = (s2, club, id) => !!club && (s2.clubs[club]?.owner === id || s2.clubs[club]?.admins.includes(id));
var isAdmin = (s2, r, id) => r.owner === id || r.hosts.includes(id) || isClubAdmin(s2, r.rules.club, id);
var canEnter = (s2, r, id) => !r.kicked.includes(id) && (!r.rules.club || s2.clubs[r.rules.club]?.members.includes(id) || r.owner === id || !!seatOf(r, id));
var listed = (s2, r, id) => canEnter(s2, r, id) && (r.access.includes(id) || !!r.rules.club || r.owner === id || !!r.scores[id]);
function createRoom(s2, u, input, now = Date.now()) {
  const rules = validateRules(input);
  if (rules.club) {
    const club2 = get(s2.clubs, rules.club, "\u4FF1\u4E50\u90E8\u4E0D\u5B58\u5728");
    requireThat(club2.members.includes(u.id), "\u8BF7\u5148\u52A0\u5165\u8BE5\u4FF1\u4E50\u90E8");
  }
  const id = code({ ...inactiveRooms, ...s2.rooms }, 6);
  const room = {
    id,
    name: rules.name,
    owner: u.id,
    rules,
    created: now,
    started: 0,
    closed: 0,
    paused: false,
    stop: false,
    next: 0,
    deadline: 0,
    no: 0,
    totalPot: 0,
    dealer: -1,
    level: 0,
    seats: [],
    scores: {},
    requests: [],
    chat: [],
    access: [u.id],
    kicked: [],
    hosts: [],
    pool: 0,
    poolFrom: {},
    note: "",
    fishIds: [],
    logs: [],
    pauseAt: 0,
    lastAuto: 0,
    muted: [],
    blocked: []
  };
  const club = s2.clubs[rules.club];
  if (club?.greeting)
    room.chat.push({
      id: uid(),
      at: now,
      from: { id: "club" + club.id, name: club.name, avatar: club.icon },
      kind: "notice",
      text: club.greeting
    });
  s2.rooms[id] = room;
  u.defaultRoom = rules;
  return room;
}
function spectators(s2, r, c) {
  const ids = new Set(peopleHere(c, r).map((p) => p.id));
  return [...ids].filter((id) => !seatOf(r, id) && s2.users[id]).map((id) => profile(s2.users[id]));
}
function infoRoom(s2, r, id, c) {
  const { name, owner, rules, created, started, closed, no, paused, totalPot } = r;
  return {
    name,
    owner,
    ownerName: s2.users[owner]?.name || "",
    rules,
    created,
    started,
    closed,
    no,
    paused,
    totalPot,
    id: r.id,
    count: r.seats.length,
    waiting: !started,
    joined: !!seatOf(r, id),
    net: r.scores[id]?.net || 0,
    hands: r.scores[id]?.hands || 0,
    watching: spectators(s2, r, c).length
  };
}
function table(s2, r, id, c) {
  const { seats, requests, chat, next, deadline, stop, pool, note, level, hand } = r;
  const admin = isAdmin(s2, r, id);
  const present = peopleHere(c, r);
  // 快照只带最近 30 条牌桌聊天（服务端仍保留 100 条）；俱乐部开场白 notice 在窗口外时保留，
  // 规则抽屉与进桌提示靠它。聊天抽屉因此只能回看最近 30 条。
  const chatList = chat.filter((m) => !s2.users[id].blocks.includes(m.from.id));
  const notice = chatList.find((m) => m.kind === "notice");
  const recentChat = chatList.length <= 30 ? chatList : chatList.slice(-30);
  const shownChat = notice && !recentChat.includes(notice) ? [notice, ...recentChat] : recentChat;
  return {
    ...infoRoom(s2, r, id, c),
    seats: seats.map((p) => ({ ...p, away: !p.bot && !present.some((x) => x.id === p.id) })),
    requests: requests.filter((q) => admin || q.player.id === id),
    watchers: spectators(s2, r, c),
    completed: r.logs.length,
    pauseAt: r.paused ? r.pauseAt : 0,
    pausedFor: r.pausedFor || 0,
    scores: Object.values(r.scores),
    hand: hand ? hand.end ? history(hand, r, id, true) : visible(hand, id) : void 0,
    chat: shownChat,
    next,
    deadline,
    stop,
    pool,
    note,
    level,
    admin,
    opened: !!hand && !hand.end,
    insurance: hand?.insuranceOffer,
    // Insurance protocol version: 2 = article logic (flop+turn offers,
    // outCards/street/maxCover). Absent on old servers; the panel uses the
    // offer shape itself to detect a legacy server and fall back.
    insuranceV: 2,
    peeked: !!hand?.peeked.includes(id)
  };
}
function history(h, r, id, withRevealUntil = false) {
  const view = visible(h, id, r.paused ? r.pauseAt : Date.now(), withRevealUntil);
  for (const p of view.players) {
    const score = r.scores[p.id];
    if (!score?.poolRefund || score.lastHand !== h.id) continue;
    p.stack += score.poolRefund;
    p.bonus += score.poolRefund;
    view.note = "\u6563\u684C\u9000\u8FD8\u672A\u5206\u914D\u7684\u8611\u83C7\u6C60";
    view.moves = [
      ...view.moves,
      {
        id: p.id,
        street: 4,
        kind: "special",
        value: score.poolRefund,
        pot: h.pot,
        stack: p.stack,
        roundBet: 0,
        at: r.closed,
        message: view.note
      }
    ];
  }
  const insSummary = view.insuranceSummary || [];
  if (insSummary.length) {
    const streetName = (n) => (n === 3 ? "翻牌圈" : "转牌圈");
    const lines = insSummary.map((row) =>
      "保险 " + row.name + "：" + row.bets.map((b) =>
        streetName(b.street) + " " + b.outs + "张outs 保障" + b.cover +
        " 保费" + b.premium + (b.void ? " 作废" : b.hit ? " 命中赔付" + b.payout : " 未命中") +
        " 净" + (b.net > 0 ? "+" : "") + b.net
      ).join("；") + "；保险合计 " + (row.net > 0 ? "+" : "") + row.net +
      (row.debtRemaining ? "；保险欠款 " + row.debtRemaining + "（下次带入抵扣）" : "")
    );
    view.note = [view.note, ...lines].filter(Boolean).join("\n");
  }
  return {
    ...view,
    room: r.id,
    title: r.name,
    club: r.rules.club,
    mode: r.rules.mode,
    sb: h.rules.sb,
    ante: h.rules.ante,
    seats: h.rules.seats,
    buy: r.scores[id]?.buy || 0
  };
}
function reviewPage(s2, viewer, view, requested, before, read) {
  const r = get(s2.rooms, view, "\u8BF7\u5148\u8FDB\u5165\u724C\u684C");
  requireThat(requested === view && listed(s2, r, viewer), "\u53EA\u80FD\u67E5\u770B\u5F53\u524D\u724C\u5C40");
  const end = before == null ? r.logs.length : int(before, 1, r.logs.length + 1) - 1;
  const start = Math.max(0, end - 16);
  const hands = [];
  for (let i = end - 1; i >= start; i--) {
    const id = r.logs[i];
    const hand = read(id);
    requireThat(
      hand?.end && hand.id === id && hand.no === i + 1 && id === r.id + "-" + hand.no,
      "\u672C\u5C40\u724C\u8C31\u6682\u4E0D\u53EF\u7528"
    );
    hands.push(history(hand, r, viewer));
  }
  return { room: r.id, hands, before: start > 0 ? start + 1 : null };
}
const TOP_UP_UNIT = 200;
function buyIn(r, player, approved = false, reserved = false) {
  const { id, stack: amount, bot } = player, rule = r.rules;
  requireThat(!r.closed && !r.stop, "\u724C\u5C40\u5DF2\u7ED3\u675F");
  requireThat(!r.kicked.includes(id), "\u65E0\u6CD5\u8FDB\u5165\u6B64\u684C");
  const existing = seatOf(r, id);
  // 已在座的玩家可以直接登记补码；本手进行中站起的玩家要等下一手才能重新入座。
  requireThat(
    existing || !r.hand || r.hand.end || !r.hand.players.some((p2) => p2.id === id),
    "本手结束后可以重新入座"
  );
  requireThat(rule.mode !== "sng" || !r.started, "\u6BD4\u8D5B\u5DF2\u5F00\u59CB");
  const available = Array.from({ length: rule.seats }, (_, i) => i).filter(
    (i) => !r.seats.some((p2) => p2.seat === i)
  );
  const requestedSeat = int(player.seat, 0, rule.seats - 1);
  const preferredSeat = rule.randomSeat && !reserved && !bot && available.length
    ? available[randomInt3(available.length)]
    : requestedSeat;
  const seat = existing?.seat ?? (reserved && available.length && !available.includes(preferredSeat)
    ? available[0]
    : preferredSeat);
  requireThat(existing || available.includes(seat), reserved ? "\u724C\u684C\u5DF2\u6EE1\uFF0C\u8BF7\u91CD\u65B0\u5165\u5EA7" : "\u8BE5\u4F4D\u7F6E\u5DF2\u88AB\u5360\u7528");
  int(amount, existing ? 1 : rule.minBuy, rule.maxBuy);
  requireThat(!existing || amount % TOP_UP_UNIT === 0, "补码金额必须是 200 的倍数");
  const handPlayer = existing && r.hand && !r.hand.end ? r.hand.players.find((p2) => p2.id === id) : void 0;
  const pendingTopUp = !!handPlayer && !handPlayer.folded;
  requireThat(
    !rule.cap || (r.scores[id]?.buy || 0) + (existing?.pendingBuy || 0) + amount <= rule.cap,
    "\u5DF2\u8FBE\u5230\u7D2F\u8BA1\u5E26\u5165\u4E0A\u9650"
  );
  if (rule.approval && !approved && !bot && r.owner !== id) {
    requireThat(!r.requests.some((q) => q.player.id === id), "\u5DF2\u6709\u7B49\u5F85\u5BA1\u6838\u7684\u7533\u8BF7");
    r.requests.push({ player: profile(player), seat, amount, at: Date.now() });
    return false;
  }
  const p = existing || {
    ...profile(player),
    seat,
    stack: 0,
    bot,
    out: false,
    leaving: false,
    autoOut: false,
    timeout: 0,
    pendingBuy: 0,
    topUpSeq: 0,
    topUpAmount: 0
  };
  const score = r.scores[id] ??= {
    ...profile(player),
    buy: 0,
    net: 0,
    hands: 0,
    won: 0,
    vpip: 0,
    sd: 0,
    sdWon: 0,
    fish: 0,
    active: 0,
    bot,
    reserve: 0
  };
  if (pendingTopUp) {
    // 本手进行中只登记补码；complete() 结算本手时再并入记分牌，下一手生效。
    p.pendingBuy = (p.pendingBuy || 0) + amount;
    p.out = false;
    p.autoOut = false;
    p.timeout = 0;
    return true;
  }
  if (!existing) r.seats.push(p);
  // Insurance debt is repaid from the buy-in first: the full amount counts
  // toward cumulative buy-in (cap), only the remainder reaches the stack.
  const debtRepay = Math.min(amount, score.insuranceDebt || 0);
  if (debtRepay) score.insuranceDebt -= debtRepay;
  p.stack += amount - debtRepay;
  p.out = false;
  p.autoOut = false;
  p.timeout = 0;
  score.buy += amount;
  if (existing) {
    p.topUpSeq = (p.topUpSeq || 0) + 1;
    p.topUpAmount = amount;
  }
  if (handPlayer) {
    // 已经弃牌的玩家直接补到当前手牌，并同步 start，避免补码被算进本手盈亏。
    handPlayer.stack += amount - debtRepay;
    handPlayer.start += amount - debtRepay;
    p.stack = handPlayer.stack;
  }
  if (rule.mode === "squid" && rule.fishDeposit && !score.reserve) {
    const reserve = Math.min(Math.floor(p.stack / 2), Math.ceil(rule.bb * rule.fishValue * (rule.seats - 1)));
    score.reserve = reserve;
    p.stack -= reserve;
  }
  return true;
}
function detach(r, id) {
  const p = seatOf(r, id);
  if (p) r.seats = r.seats.filter((row) => row.id !== id);
  const score = r.scores[id];
  if (score) {
    if (p) {
      const gross = p.stack + score.reserve;
      const repay = Math.min(gross, score.insuranceDebt || 0);
      if (repay) score.insuranceDebt -= repay;
      score.returned = (score.returned || 0) + gross - repay;
    }
    score.reserve = 0;
    score.fish = 0;
  }
  r.requests = r.requests.filter((q) => q.player.id !== id);
}
function unseat(r, id) {
  r.seats = r.seats.filter((row) => row.id !== id);
  r.requests = r.requests.filter((q) => q.player.id !== id);
}
// 本手进行中站起围观：自动弃掉本手牌，并按当前牌局状态继续推进（可能直接结算）。
function leaveHand(h, p, now) {
  if (!p || h.end || p.folded) return;
  if (h.turn === p.id && !h.insuranceOffer) {
    action(h, p.id, "fold", 0, now);
    return;
  }
  if (h.insuranceOffer) {
    if (h.insuranceOffer.id === p.id) insure(h, p.id, false, now, null, "leave");
    else {
      insuranceLog(h, {
        type: "cancel", at: now, street: h.insuranceOffer.street,
        id: h.insuranceOffer.id, reason: "opponent-leave", by: p.id
      });
      delete h.insuranceOffer;
      h.turn = "";
      if (h.runout) h.deadline = Math.min(h.deadline || now, now + RUNOUT_STEP_MS);
    }
  }
  p.folded = true;
  h.acted[p.id] = h.price;
  record(h, p, "fold", 0, now);
  const alive = h.players.filter((q) => !q.folded);
  if (alive.length <= 1) {
    delete h.insuranceOffer;
    delete h.runout;
    h.turn = "";
    settle(h, now);
    return;
  }
  if (h.runout?.pending) {
    h.runout.pending = h.runout.pending.filter((id) => id !== p.id);
    if (!h.runout.pending.length) startRunout(h, false, now);
  }
}
function playable(r) {
  // out 现在也用于“暂离”状态：手动暂离不弃牌、不跳手；连续超时自动暂离才会被跳过。
  return r.seats.filter((p) => p.stack > 0 && !(p.out && p.autoOut) && !p.leaving);
}
function ready(r) {
  const ready2 = playable(r), need = r.rules.mode === "squid" ? r.rules.fishPlayers : 2;
  return ready2.length >= need && (ready2.some((p) => !p.bot) || r.rules.mode === "sng" && !!r.started) && (r.started || !r.rules.waitFull || ready2.length === r.rules.seats);
}
const FIRST_DEAL_MS = 2000;
// perf19 结算展示：摊牌手停留 5.5s 看清牌型/胜负，非摊牌（弃牌收池）1.8s 即可；
// 展示期间入座玩家可点「下一手」跳过（skipReveal，最早 end+1.2s，保飞筹码动画），
// 补码成功也会把剩余等待压到最短（见 buy 命令），不再固定等满。
const SHOWDOWN_REVEAL_MS = 5500;
const FOLD_REVEAL_MS = 1800;
function dealDelay(h) {
  return h?.showdown ? SHOWDOWN_REVEAL_MS : FOLD_REVEAL_MS;
}
function revealUntil(h) {
  return h.end ? h.end + dealDelay(h) + (h.revealPause || 0) : 0;
}
function schedule(r, at = Date.now()) {
  if (!r.closed && !r.stop && !r.paused && (!r.hand || r.hand.end) && !r.next && (r.started || r.rules.autoStart) && ready(r))
    // 结算展示窗已过（如清零后隔了一会儿才补码）就别再等满一轮，0.4s 后发牌。
    r.next = !r.started ? at + FIRST_DEAL_MS
      : r.hand?.end ? Math.max(at + 400, revealUntil(r.hand))
      : at + FOLD_REVEAL_MS;
}
function special(r, h, now) {
  const rule = h.rules, bb = h.bb;
  const winners = h.players.filter((p) => p.won > 0).sort((a, b) => b.won - a.won);
  const winner = winners[0];
  if (!winner) return;
  function adjust(p, change) {
    p.stack += change;
    p.bonus += change;
    record(h, p, "special", change, now);
  }
  if (rule.sevenTwo && winners.length === 1 && winner.hole.map((c) => c[0]).sort().join("") === "27") {
    for (const p of h.players)
      if (p.id !== winner.id) {
        const amount = Math.min(bb, p.stack);
        adjust(p, -amount);
        adjust(winner, amount);
      }
    winner.show = true;
    h.note = "27 \u73A9\u6CD5 \xB7 " + winner.name + " \u83B7\u5F97\u5956\u52B1";
  }
  if (rule.mode === "mushroom" && r.pool) {
    const target = h.players.find((p) => p.position === "SB") || h.players.find((p) => p.seat === h.dealer);
    if (target.won) {
      adjust(target, r.pool);
      h.note = target.name + " \u6536\u53D6\u8611\u83C7\u6C60 " + r.pool;
      if (rule.mushShow) target.show = true;
      r.pool = 0;
      r.poolFrom = {};
    } else h.note = "\u8611\u83C7\u6C60\u7D2F\u8BA1 " + r.pool;
  }
  if (rule.mode === "squid" && h.players.length >= rule.fishPlayers) {
    const totals = () => h.players.reduce((n, p) => n + r.scores[p.id].fish, 0);
    const s2 = r.scores[winner.id];
    if (rule.firstShow && !s2.fish) winner.show = true;
    const max = rule.fishMode === "classic" ? h.players.length - 1 : rule.fishCount;
    if (rule.fishMode === "classic") s2.fish = 1;
    else
      s2.fish += Math.min(
        max - totals(),
        rule.firstDouble && !totals() || rule.lastDouble && totals() === max - 2 ? 2 : 1
      );
    const zero = h.players.filter((p) => !r.scores[p.id].fish);
    h.note = winner.name + " \xB7 \u9C7F\u9C7C " + s2.fish + " \u53EA";
    if (zero.length <= 1 || totals() >= max) {
      const recipients = h.players.filter((p) => r.scores[p.id].fish > 0);
      const amounts = recipients.map((p) => {
        const n = r.scores[p.id].fish;
        return Math.round(
          bb * rule.fishValue * n * (rule.fishMode === "multiple" ? n >= 7 ? 4 : n >= 5 ? 3 : n >= 3 ? 2 : 1 : 1)
        );
      });
      const cost = amounts.reduce((a, b) => a + b, 0);
      for (const p of zero) {
        const reserve = r.scores[p.id];
        const release = Math.min(cost, reserve.reserve);
        reserve.reserve -= release;
        p.stack += release;
        p.start += release;
        const pay2 = Math.min(cost, p.stack);
        adjust(p, -pay2);
        let left = pay2;
        recipients.forEach((q, i) => {
          const n = i === recipients.length - 1 ? left : Math.floor(pay2 * amounts[i] / cost);
          adjust(q, n);
          left -= n;
        });
      }
      h.note = "\u672C\u8F6E\u9C7F\u9C7C\u7ED3\u7B97 \xB7 " + zero.map((p) => p.name).join("\u3001") + " \u5404\u4ED8\u81F3\u591A " + cost;
      for (const score of Object.values(r.scores)) score.fish = 0;
    }
  }
}
function closeRoom(s2, r, at) {
  if (r.closed) return;
  if (r.hand && !r.hand.end) {
    r.stop = true;
    return;
  }
  r.closed = at;
  r.next = 0;
  r.paused = false;
  r.stop = false;
  if (r.pool) {
    for (const [id, amt] of Object.entries(r.poolFrom)) {
      if (r.scores[id]) {
        r.scores[id].net += amt;
        r.scores[id].poolRefund = amt;
      }
      const seat = seatOf(r, id);
      if (seat) {
        seat.stack += amt;
        const repay = Math.min(seat.stack, r.scores[id]?.insuranceDebt || 0);
        if (repay) { seat.stack -= repay; r.scores[id].insuranceDebt -= repay; }
      }
    }
    r.note = "\u672A\u6536\u53D6\u7684\u8611\u83C7\u6C60\u5DF2\u9000\u56DE";
    r.pool = 0;
    r.poolFrom = {};
  }
  for (const score of Object.values(r.scores)) {
    const p = seatOf(r, score.id);
    if (p) {
      p.stack += score.reserve;
      const repay = Math.min(p.stack, score.insuranceDebt || 0);
      if (repay) { p.stack -= repay; score.insuranceDebt -= repay; }
    }
    score.reserve = 0;
    if (score.bot || !s2.users[score.id]) continue;
    notify(
      s2.users[score.id],
      "\u724C\u5C40",
      "\u724C\u5C40\u5DF2\u7ED3\u7B97",
      r.name + " \xB7 " + score.hands + " \u624B\uFF0C\u51C0\u53D8\u5316 " + (score.net > 0 ? "+" : "") + score.net,
      "record/" + r.id
    );
  }
  r.requests = [];
}
function complete(s2, r, h, archive2, now) {
  if (!h.end || r.logs.at(-1) === h.id) return;
  special(r, h, now);
  r.totalPot += h.pot;
  r.logs.push(h.id);
  r.note = h.note;
  const bust = h.players.filter((p) => p.stack <= 0).sort((a, b) => a.start - b.start);
  for (const p of h.players) {
    const score = r.scores[p.id], seat = seatOf(r, p.id);
    // Insurance premium debt left after settle(): first collect from any
    // stack gained since (special-mode bonuses), then carry the remainder
    // as score.insuranceDebt. Net subtracts the carried remainder so the
    // hand P&L includes the full premium even though stack is clamped >= 0.
    let incurred = h.insuranceDebtIncurred?.[p.id] || 0;
    if (incurred && p.stack > 0) {
      const extra = collectInsuranceDebt(h, p.id, p.stack);
      if (extra) {
        p.stack -= extra;
        incurred -= extra;
        insuranceLog(h, {
          type: "debtCollect", at: now, id: p.id, name: p.name,
          amount: extra, source: "special", debtRemaining: incurred
        });
      }
    }
    const debtBefore = score.insuranceDebt || 0;
    if (incurred) {
      if (!debtBefore) score.insuranceDebtSince = now;
      score.insuranceDebt = debtBefore + incurred;
      insuranceLog(h, {
        type: "debtIncurred", at: now, id: p.id, name: p.name,
        amount: incurred, debtBefore, debtAfter: score.insuranceDebt
      });
    }
    if (seat) seat.stack = p.stack;
    score.hands++;
    score.lastHand = h.id;
    const deposit = h.paid?.[p.id] || 0;
    p.start += deposit;
    p.bonus -= deposit;
    score.net += p.stack - p.start - incurred;
    if (p.won) score.won++;
    // perf29 资料卡摊牌胜率：进入摊牌（未弃牌且摊牌结算）与摊牌赢池计数，
    // 历史手牌无此字段，从本版起累计（旧 score 用 ||0 兼容）。
    if (h.showdown && !p.folded) { score.sd = (score.sd || 0) + 1; if (p.won) score.sdWon = (score.sdWon || 0) + 1; }
    const vpipHand = h.moves.some(
      (m) => m.id === p.id && m.street === 0 && ["bet", "call", "raise", "allin"].includes(m.kind)
    );
    if (vpipHand) score.vpip++;
    // perf30 生涯统计：挂在 user.stats 上，房间关闭/删除也不丢。仅当已回填
    // （stats 存在）时增量；未回填的用户由 playerCard 从 hands 归档表一次性
    // 回填（本手已归档，会被扫到），避免增量与回填重复计数。
    const lifeUser = !p.bot && s2.users[p.id];
    if (lifeUser?.stats) {
      const ls = lifeUser.stats;
      ls.hands++; if (p.won) ls.won++; if (vpipHand) ls.vpip++;
      if (h.showdown && !p.folded) { ls.sd++; if (p.won) ls.sdWon++; }
    }
    if (!p.bot && s2.users[p.id] && r.rules.activity) {
      score.active++;
      entry(s2.users[p.id], "points", 1, "\u6D3B\u8DC3\u5EA6 \xB7 " + r.id);
    }
    if (!seat) {
      // 本手进行中站起：结算后的剩余筹码（含未跟注退款）退回，先抵保险欠款。
      const gross = p.stack + score.reserve;
      const repay = Math.min(gross, score.insuranceDebt || 0);
      if (repay) {
        score.insuranceDebt -= repay;
        insuranceLog(h, {
          type: "debtRepay", at: now, id: p.id, name: p.name,
          amount: repay, source: "returned", debtAfter: score.insuranceDebt
        });
      }
      score.returned = (score.returned || 0) + gross - repay;
      score.reserve = 0;
      score.fish = 0;
      continue;
    }
    if (seat.leaving) { detach(r, p.id); continue; }
    // 本手进行中登记的补码，本手结束后入账，下一手生效。
    if (seat.pendingBuy) {
      const repay = Math.min(seat.pendingBuy, score.insuranceDebt || 0);
      if (repay) {
        score.insuranceDebt -= repay;
        insuranceLog(h, {
          type: "debtRepay", at: now, id: p.id, name: p.name,
          amount: repay, source: "pendingBuy", debtAfter: score.insuranceDebt
        });
      }
      seat.stack += seat.pendingBuy - repay;
      score.buy += seat.pendingBuy;
      seat.topUpSeq = (seat.topUpSeq || 0) + 1;
      seat.topUpAmount = seat.pendingBuy;
      seat.pendingBuy = 0;
    }
    if (r.rules.mode === "sng" && p.stack <= 0) {
      score.rank = h.players.length - bust.indexOf(p);
      seat.out = true;
    } else if ((seat.bot || r.rules.autoTop) && seat.stack < r.rules.minBuy && r.rules.mode !== "sng") {
      // Top-up also covers insurance debt so the stack still reaches minBuy.
      const debt = score.insuranceDebt || 0;
      const n = Math.min(r.rules.minBuy - seat.stack + debt, r.rules.cap ? r.rules.cap - score.buy : Infinity);
      if (n > 0) {
        const repay = Math.min(n, debt);
        if (repay) score.insuranceDebt -= repay;
        seat.stack += n - repay;
        score.buy += n;
      }
    } else if (r.rules.autoTop && r.rules.mode !== "sng" && seat.stack > r.rules.minBuy * 2) {
      const excess = seat.stack - r.rules.minBuy * 2;
      const repay = Math.min(excess, score.insuranceDebt || 0);
      if (repay) score.insuranceDebt -= repay;
      score.returned = (score.returned || 0) + excess - repay;
      seat.stack = r.rules.minBuy * 2;
    }
  }
  for (const seat of r.seats) if (seat.pendingBuy) {
    const score = r.scores[seat.id];
    const repay = Math.min(seat.pendingBuy, score.insuranceDebt || 0);
    if (repay) score.insuranceDebt -= repay;
    seat.stack += seat.pendingBuy - repay;
    score.buy += seat.pendingBuy;
    seat.topUpSeq = (seat.topUpSeq || 0) + 1;
    seat.topUpAmount = seat.pendingBuy;
    seat.pendingBuy = 0;
  }
  if (h.insuranceBets?.length) h.insuranceSummary = insuranceSummary(h);
  archive2(r, h);
  const left = r.seats.filter((p) => p.stack > 0);
  if (r.rules.mode === "sng" && left.length <= 1) {
    if (left[0]) {
      r.scores[left[0].id].rank = 1;
      r.note = left[0].name + " \u83B7\u5F97\u51A0\u519B";
    }
    r.stop = true;
  }
  if (r.stop || r.deadline && r.deadline <= now)
    closeRoom(s2, r, now);
  else r.next = ready(r) ? now + dealDelay(h) : 0;
}
function begin(s2, r, archive2, now = Date.now()) {
  requireThat(!r.closed && !r.stop && !r.paused && (!r.hand || r.hand.end), "\u5F53\u524D\u65E0\u6CD5\u5F00\u5C40");
  requireThat(ready(r), "\u8BF7\u7B49\u5F85\u8DB3\u591F\u7684\u73A9\u5BB6\u5165\u5EA7\uFF0C\u53EF\u9080\u8BF7\u597D\u53CB\u6216\u6DFB\u52A0\u966A\u7EC3");
  const rule = { ...r.rules };
  if (!r.started) {
    r.started = now;
    r.deadline = rule.mode === "sng" ? 0 : now + rule.minutes * 6e4;
  }
  if (rule.mode === "sng") {
    r.level = Math.min(
      levels.length - 1,
      Math.floor((now - r.started - (r.pausedFor || 0)) / (rule.levelMinutes * 6e4))
    );
    rule.sb = levels[r.level];
    rule.bb = rule.sb * 2;
  }
  r.no++;
  r.next = 0;
  r.lastAuto = now;
  r.note = "";
  const list = playable(r);
  const paid = {};
  if (rule.mode === "mushroom") {
    const seats = list.map((p) => p.seat).sort((a, b) => a - b);
    const dealer = seats.find((i) => i > r.dealer) ?? seats[0];
    const small = seats.length === 2 ? dealer : seats.find((i) => i > dealer) ?? seats[0];
    for (const p of list)
      if (rule.mushAll || p.seat === dealer) {
        const n = Math.min(
          p.stack - 1,
          Math.round(rule.mushValue * rule.bb * (rule.mushDouble && p.seat === small ? 2 : 1))
        );
        p.stack -= n;
        r.pool += n;
        r.poolFrom[p.id] = (r.poolFrom[p.id] || 0) + n;
        paid[p.id] = n;
      }
  }
  const h = startRound(rule, list, r.id + "-" + r.no, r.no, r.dealer, now);
  Object.assign(h, { paid });
  r.dealer = h.dealer;
  r.hand = h;
  complete(s2, r, h, archive2, now);
}
function tick(s2, r, archive2, now) {
  if (r.closed || r.paused) return false;
  const h = r.hand;
  if (r.deadline && now >= r.deadline && !r.stop) {
    closeRoom(s2, r, now);
    return true;
  }
  if (!h || h.end) {
    if (!r.next || r.next > now) return false;
    if (ready(r)) begin(s2, r, archive2, now);
    else r.next = 0;
    return true;
  }
  const player = h.players.find((p) => p.id === h.turn);
  const botTurn = player?.bot && now - r.lastAuto >= 950;
  if (!botTurn && now < h.deadline) return false;
  if (player && !player.bot && !h.insuranceOffer) {
    const seat = seatOf(r, player.id);
    if (seat && ++seat.timeout >= 2 && r.rules.mode !== "sng") seat.out = seat.autoOut = true;
  }
  autoMove(h, now);
  r.lastAuto = now;
  complete(s2, r, h, archive2, now);
  return true;
}
function roomCommand(s2, r, u, cmd, b, crowd2, client, archive2, now = Date.now()) {
  const id = u.id, a = isAdmin(s2, r, id), own = seatOf(r, id), h = r.hand;
  const guard = () => requireThat(a, "\u4EC5\u9650\u623F\u4E3B\u548C\u7BA1\u7406\u5458");
  requireThat(canEnter(s2, r, id), "\u8BF7\u5148\u52A0\u5165\u8BE5\u4FF1\u4E50\u90E8\u6216\u8054\u7CFB\u623F\u4E3B");
  if (cmd === "enter") {
    requireThat(r.rules.allowWatch || own || a || r.seats.length < r.rules.seats, "\u672C\u684C\u6682\u4E0D\u5F00\u653E\u65C1\u89C2");
    append(r.access, id);
    client.room = r.id;
    return r.id;
  }
  requireThat(listed(s2, r, id), "\u8BF7\u5148\u8FDB\u5165\u724C\u5C40");
  if (cmd === "hide") {
    requireThat(!own || r.closed, "\u8BF7\u5148\u7AD9\u8D77");
    drop(r.access, id);
    return;
  }
  if (cmd === "exit") {
    client.room = "";
    return;
  }
  if (cmd === "peek") {
    requireThat(
      h?.end && h.id === b.hand && h.boards[0].length < 5 && h.players.some((p) => p.id === id),
      "\u6B64\u624B\u65E0\u6CD5\u67E5\u770B\u4F59\u724C"
    );
    if (!h.peeked.includes(id)) {
      useItem(u, "peek", "\u67E5\u770B\u4F59\u724C \xB7 " + h.id);
      h.hiddenBoard = [...h.boards[0], ...h.shoe.slice(0, 5 - h.boards[0].length)];
      h.peeked.push(id);
      archive2(r, h);
    }
    return h.hiddenBoard;
  }
  if (cmd === "showCard") {
    const p = h?.players.find((p2) => p2.id === id);
    requireThat(h?.end && p && h.id === b.hand, "请在本手结算后亮牌");
    requireThat(Number.isSafeInteger(b.index) && b.index >= 0 && b.index < p.hole.length, "手牌位置无效");
    requireThat(!r.paused && now < revealUntil(h), "本手亮牌时间已结束");
    if (p.show || p.revealedCards?.includes(b.index)) return;
    (p.revealedCards ||= []).push(b.index);
    archive2(r, h);
    return;
  }
  if (cmd === "show") {
    const p = h?.players.find((p2) => p2.id === id);
    requireThat(h?.end && p && h.id === b.hand, "\u8BF7\u5728\u672C\u624B\u7ED3\u7B97\u540E\u4EAE\u724C");
    if (p.show) return;
    requireThat(!r.paused && now < revealUntil(h), "本手亮牌时间已结束");
    p.show = true;
    archive2(r, h);
    return;
  }
  requireThat(!r.closed, "\u672C\u684C\u5DF2\u7ED3\u675F");
  switch (cmd) {
    case "buy": {
      // A second tap or an outdated observer view must never be treated as a top-up.
      if (b.seatOnly && own) return true;
      requireThat(
        !Object.values(s2.rooms).some((q) => q.id !== r.id && !q.closed && seatOf(q, id)),
        "\u4F60\u5DF2\u5728\u5176\u4ED6\u724C\u684C\u5165\u5EA7\uFF0C\u8BF7\u5148\u7AD9\u8D77"
      );
      if (r.rules.gps) {
        requireThat(
          Array.isArray(b.gps) && b.gps.length === 2 && b.gps.every(Number.isFinite) && Math.abs(b.gps[0]) <= 90 && Math.abs(b.gps[1]) <= 180,
          "\u8BF7\u5141\u8BB8\u5B9A\u4F4D\u540E\u518D\u5165\u5EA7"
        );
        for (const x of crowd2.values())
          if (seatOf(r, x.id) && x.id !== id) {
            requireThat(x.ip !== client.ip, "\u540C\u4E00\u7F51\u7EDC\u5730\u5740\u4E0D\u80FD\u91CD\u590D\u5165\u5EA7");
            if (x.gps)
              requireThat(
                Math.hypot(
                  (x.gps[0] - b.gps[0]) * 111e3,
                  (x.gps[1] - b.gps[1]) * 111e3 * Math.cos(b.gps[0] * Math.PI / 180)
                ) >= 100,
                "\u4E24\u540D\u73A9\u5BB6\u8DDD\u79BB\u8FC7\u8FD1"
              );
          }
        client.gps = b.gps;
      }
      const accepted = buyIn(r, { ...profile(u), seat: b.seat, stack: b.amount, bot: false }, a);
      // perf19：本手已结束时补码成功，不再等满结算展示——压到 0.6s 后发下一手，
      // 但摊牌手至少保留 end+2s 让其他人看清结算（想更快可点「下一手」）。
      if (accepted && r.hand?.end && r.next > now + 600 && ready(r))
        r.next = Math.max(now + 600, r.hand.end + (r.hand.showdown ? 2000 : 800));
      if (!accepted)
        notify(s2.users[r.owner], "\u724C\u5C40", "\u5E26\u5165\u7533\u8BF7", u.name + " \u7533\u8BF7\u5E26\u5165 " + b.amount, "room/" + r.id);
      schedule(r, now);
      return accepted;
    }
    case "skipReveal": {
      // perf19：结算展示期间入座玩家点「下一手」跳过剩余等待；
      // end+1.2s 前不受理，保证飞筹码/获奖动画播完。
      requireThat(own && h?.end && r.next > now, "当前不在结算展示中");
      requireThat(now >= h.end + 1200, "结算展示中，稍等一下");
      r.next = now;
      break;
    }
    case "cancelBuy":
      r.requests = r.requests.filter((q) => q.player.id !== id);
      break;
    case "decide": {
      guard();
      const req = r.requests.find((q) => q.player.id === b.id);
      requireThat(req, "\u6CA1\u6709\u8FD9\u6761\u7533\u8BF7");
      if (b.approve) {
        requireThat(canEnter(s2, r, req.player.id), "\u7533\u8BF7\u4EBA\u5DF2\u79BB\u5F00\u4FF1\u4E50\u90E8\u6216\u5DF2\u88AB\u79FB\u51FA");
        requireThat(
          !Object.values(s2.rooms).some((q) => q !== r && !q.closed && seatOf(q, b.id)),
          "\u7533\u8BF7\u4EBA\u5DF2\u5728\u5176\u4ED6\u684C\u5165\u5EA7"
        );
        if (r.rules.gps) {
          const applicant = peopleHere(crowd2, r).find((x) => x.id === req.player.id && x.gps);
          requireThat(applicant, "\u9700\u8981\u7533\u8BF7\u4EBA\u8FD4\u56DE\u724C\u684C\u5E76\u63D0\u4F9B\u4F4D\u7F6E\u4FE1\u606F");
          for (const x of crowd2.values())
            if (seatOf(r, x.id) && x.id !== req.player.id) {
              requireThat(x.ip !== applicant.ip, "\u540C\u4E00\u7F51\u7EDC\u5730\u5740\u4E0D\u80FD\u91CD\u590D\u5165\u5EA7");
              if (x.gps)
                requireThat(
                  Math.hypot(
                    (x.gps[0] - applicant.gps[0]) * 111e3,
                    (x.gps[1] - applicant.gps[1]) * 111e3 * Math.cos(applicant.gps[0] * Math.PI / 180)
                  ) >= 100,
                  "\u4E24\u540D\u73A9\u5BB6\u8DDD\u79BB\u8FC7\u8FD1"
                );
            }
        }
        buyIn(r, { ...req.player, seat: req.seat, stack: req.amount, bot: false }, true, true);
      }
      r.requests = r.requests.filter((q) => q !== req);
      notify(
        s2.users[req.player.id],
        "\u724C\u5C40",
        "\u5E26\u5165\u5BA1\u6838",
        r.name + (b.approve ? " \u5DF2\u901A\u8FC7" : " \u672A\u901A\u8FC7"),
        "room/" + r.id
      );
      break;
    }
    case "bots": {
      guard();
      const free = Array.from({ length: r.rules.seats }, (_, i) => i).filter(
        (i) => !r.seats.some((p) => p.seat === i)
      );
      requireThat(free.length, "\u5DF2\u6EE1\u684C");
      const n = int(b.count, 1, free.length);
      for (let i = 0; i < n; i++) {
        const seat = free[i];
        buyIn(r, botPlayer(r.id, seat, r.rules.minBuy), true);
      }
      break;
    }
    case "away": {
      requireThat(own && r.rules.mode !== "sng", "\u5F53\u524D\u4E0D\u53EF\u6682\u79BB");
      own.out = !own.out;
      own.autoOut = false;
      own.timeout = 0;
      break;
    }
    case "leave":
    case "kick": {
      const target = cmd === "leave" ? id : b.id;
      if (cmd === "kick") {
        guard();
        requireThat(target !== r.owner, "\u623F\u4E3B\u65E0\u6CD5\u88AB\u79FB\u51FA");
      }
      const p = seatOf(r, target);
      requireThat(p, "\u73A9\u5BB6\u4E0D\u5728\u5EA7");
      requireThat(
        r.rules.mode !== "sng" || !r.started || !p.stack,
        "\u6BD4\u8D5B\u8FDB\u884C\u4E2D\uFF0C\u53EF\u8FD4\u56DE\u597D\u53CB\u684C\uFF0C\u7CFB\u7EDF\u5C06\u81EA\u52A8\u6258\u7BA1"
      );
      const playing = h && !h.end ? h.players.find((z) => z.id === target) : void 0;
      if (playing) {
        leaveHand(h, playing, now);
        unseat(r, target);
        complete(s2, r, h, archive2, now);
      } else detach(r, target);
      if (cmd === "kick" && !p.bot) append(r.kicked, target);
      break;
    }
    case "chat": {
      requireThat(!r.muted.includes(id), "\u5DF2\u88AB\u7981\u8A00");
      requireThat(own || a || !r.rules.muteWatch, "\u65C1\u89C2\u8005\u7981\u8A00\u4E2D");
      requireThat(
        !r.rules.muteAllIn || !h || !!h.end || !h.players.some((p) => p.id === id && !p.stack),
        "\u5168\u4E0B\u540E\u7981\u8A00\u4E2D"
      );
      addMessage(u, r.chat, b);
      break;
    }
    case "mute":
      guard();
      requireThat(b.id !== r.owner && s2.users[b.id], "\u65E0\u6548\u6210\u5458");
      (r.muted.includes(b.id) ? drop : append)(r.muted, b.id);
      break;
    case "start":
      guard();
      requireThat(!r.started || !r.next || now >= r.next, "请等待下一手发牌");
      begin(s2, r, archive2, now);
      return;
    case "pause": {
      guard();
      if (!r.paused) {
        r.pauseAt = now;
        r.paused = true;
      } else {
        const diff = now - r.pauseAt;
        if (h?.deadline) h.deadline += diff;
        if (r.deadline) r.deadline += diff;
        if (r.next) r.next += diff;
        if (h?.end && r.pauseAt < revealUntil(h)) h.revealPause = (h.revealPause || 0) + diff;
        if (r.started) r.pausedFor = (r.pausedFor || 0) + diff;
        r.paused = false;
        r.lastAuto = now;
      }
      break;
    }
    case "close":
      guard();
      if (r.paused) {
        const diff = now - r.pauseAt;
        r.paused = false;
        if (h?.deadline) h.deadline += diff;
        if (r.deadline) r.deadline += diff;
        if (r.started) r.pausedFor = (r.pausedFor || 0) + diff;
      }
      closeRoom(s2, r, now);
      return;
    case "extend":
      guard();
      requireThat(r.deadline > 0 && !r.stop, "\u724C\u5C40\u5C1A\u672A\u8BA1\u65F6");
      r.deadline += 18e5;
      break;
    case "act":
    case "runVote":
    case "insure":
    case "time": {
      requireThat(h && h.id === b.hand && !h.end && !r.paused && h.deadline > now, "\u724C\u5C40\u72B6\u6001\u5DF2\u7ECF\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0");
      requireThat(own && h.players.some((p) => p.id === id), "\u89C2\u6218\u4E2D\u65E0\u6CD5\u64CD\u4F5C");
      if (cmd === "time") {
        requireThat(h.turn === id && !h.extended.includes(id) && !h.insuranceOffer, "\u672C\u624B\u6682\u65F6\u65E0\u6CD5\u5EF6\u65F6");
        useItem(u, "time", "\u5EF6\u65F6 15 \u79D2 \xB7 " + h.id);
        h.extended.push(id);
        h.deadline += 15e3;
        record(
          h,
          h.players.find((p) => p.id === id),
          "time",
          15,
          now
        );
      } else if (cmd === "runVote") voteRunout(h, id, b.twice, now);
      else if (cmd === "insure") insure(h, id, !!b.buy, now, b);
      else {
        requireThat(b.index === h.moves.length, "\u724C\u5C40\u72B6\u6001\u5DF2\u7ECF\u53D8\u5316");
        action(h, id, b.kind, b.amount, now);
      }
      own.timeout = 0;
      r.lastAuto = now;
      complete(s2, r, h, archive2, now);
      return;
    }
    default:
      throw Error("\u4E0D\u652F\u6301\u6B64\u64CD\u4F5C");
  }
  schedule(r, now);
}

// server/index.ts
var root = dirname(fileURLToPath(import.meta.url));
var web = resolve(root, existsSync(join(root, "web")) ? "web" : "../release/web");
var store = process.env.RIVER_DATA || join(root, "data");
mkdirSync(store, { recursive: true });
var db = new DatabaseSync(join(store, "game.sqlite"));
db.exec(
  "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS app (id INTEGER PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS hands (id TEXT PRIMARY KEY, room TEXT NOT NULL, at INTEGER, value TEXT NOT NULL); CREATE INDEX IF NOT EXISTS h_at ON hands(at); CREATE INDEX IF NOT EXISTS h_room ON hands(room); CREATE TABLE IF NOT EXISTS entities (kind TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', value TEXT NOT NULL, PRIMARY KEY(kind,id)); CREATE INDEX IF NOT EXISTS e_owner ON entities(kind,owner); CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
);
var insert = db.prepare("INSERT OR REPLACE INTO app (id,value) VALUES (1,?)");
var handPut = db.prepare("INSERT OR REPLACE INTO hands (id,room,at,value) VALUES(?,?,?,?)");
var handGet = db.prepare("SELECT value FROM hands WHERE id=?");
// SCALE1 落库增量：状态拆行存 entities(kind,id,owner,value) + meta(key,value)，
// 每次 commit 只写域标签圈定的脏实体超集（房间+相关用户等），不再全量序列化整个状态。
// 人类/后台 commit 仍同步落盘（资金事件不进合并窗口）；beat 自动动作沿用 200ms 合并。
// 分片 checkpoint 每 2 秒轮写 400 个实体兜底：即使某个 scope 漏圈实体，也会在一个
// checkpoint 周期内补写（2000 用户+250 房间约 12 秒一轮）；正常关机全量写一遍。
// 旧格式（app 单行）启动时自动迁移拆分，app 行保留为迁移时点快照（不再更新）；
// 迁移失败回退旧全量写路径（legacyMode），不丢数据。回滚旧版前跑 export-legacy.mjs
// 把 entities 导回 app 行。RIVER_PERSIST_LOG=1 可打印每次落库实体数/字节/耗时。
let inactiveRooms = {};
var legacyMode = false;
var COLLECTIONS = { user: "users", room: "rooms", club: "clubs", message: "messages", session: "sessions", recent: "recent" };
var dirty = null;
function emptyDirty() { return { user: new Set(), room: new Set(), club: new Set(), message: new Set(), session: new Set(), recent: new Set(), meta: new Set(), sessionsUser: new Map(), full: false }; }
dirty = emptyDirty();
var entPut = db.prepare("INSERT OR REPLACE INTO entities (kind,id,owner,value) VALUES (?,?,?,?)");
var entDel = db.prepare("DELETE FROM entities WHERE kind=? AND id=?");
var metaPut = db.prepare("INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)");
var persistLog = process.env.RIVER_PERSIST_LOG === "1";
function entityOf(kind, id) {
  if (kind === "room") return s.rooms[id] || inactiveRooms[id];
  return s[COLLECTIONS[kind]]?.[id];
}
function writeEntity(kind, id, stats) {
  const v = entityOf(kind, id);
  if (v === void 0) { entDel.run(kind, id); return; }
  const text2 = JSON.stringify(v);
  entPut.run(kind, id, kind === "session" ? (v.user || "") : "", text2);
  if (stats) { stats.n++; stats.bytes += text2.length; }
}
function writeMeta(key, stats) {
  if (s[key] === void 0) { db.prepare("DELETE FROM meta WHERE key=?").run(key); return; }
  const text2 = JSON.stringify(s[key]);
  metaPut.run(key, text2);
  if (stats) { stats.n++; stats.bytes += text2.length; }
}
function metaKeys() {
  return Object.keys(s).filter((k) => !["users", "rooms", "clubs", "messages", "sessions", "recent"].includes(k));
}
function writeAllEntities(stats) {
  db.exec("DELETE FROM entities; DELETE FROM meta;");
  for (const [kind, coll] of Object.entries(COLLECTIONS))
    for (const id of Object.keys(s[coll] || {})) writeEntity(kind, id, stats);
  for (const id of Object.keys(inactiveRooms)) writeEntity("room", id, stats);
  for (const k of metaKeys()) writeMeta(k, stats);
  metaPut.run("__schema", "2");
}
function flushDirty() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const t0 = persistLog ? performance.now() : 0;
  const stats = { n: 0, bytes: 0 };
  if (legacyMode) {
    const text2 = JSON.stringify({ ...s, rooms: { ...inactiveRooms, ...s.rooms } });
    insert.run(text2);
    stats.n = 1; stats.bytes = text2.length;
  } else if (dirty.full) {
    writeAllEntities(stats);
  } else {
    for (const kind of Object.keys(COLLECTIONS))
      for (const id of dirty[kind]) writeEntity(kind, id, stats);
    for (const [uid, keep] of dirty.sessionsUser) {
      if (keep) db.prepare("DELETE FROM entities WHERE kind='session' AND owner=? AND id<>?").run(uid, keep);
      else db.prepare("DELETE FROM entities WHERE kind='session' AND owner=?").run(uid);
      // 保留的会话行本身也要写（可能是新建的）
      if (keep) writeEntity("session", keep, stats);
    }
    for (const k of dirty.meta) writeMeta(k, stats);
    writeMeta("revision", stats);
  }
  dirty = emptyDirty();
  savePending = false;
  if (persistLog) console.log("[persist] entities=" + stats.n + " bytes=" + stats.bytes + " ms=" + (performance.now() - t0).toFixed(1));
}
function markDirty(scope) {
  if (!scope) { dirty.full = true; return; }
  for (const kind of Object.keys(COLLECTIONS))
    for (const id of scope[kind + "s"] || []) if (id) dirty[kind].add(String(id));
  for (const k of scope.meta || []) dirty.meta.add(k);
  if (scope.sessionsUser) dirty.sessionsUser.set(scope.sessionsUser, scope.keepSession || "");
  if (scope.full) dirty.full = true;
}
function splitInactive(state) {
  inactiveRooms = {};
  for (const [id, room] of Object.entries(state.rooms || {})) {
    if (!modes.includes(room.rules.mode)) {
      inactiveRooms[id] = room;
      delete state.rooms[id];
    }
  }
  return state;
}
function load() {
  if (!legacyMode) {
    const metaRows = db.prepare("SELECT key,value FROM meta").all();
    const hasSchema = metaRows.some((r) => r.key === "__schema");
    if (hasSchema) {
      const state = fresh();
      for (const r of metaRows) if (r.key !== "__schema") state[r.key] = JSON.parse(r.value);
      for (const coll of Object.values(COLLECTIONS)) state[coll] = {};
      for (const r of db.prepare("SELECT kind,id,value FROM entities").all()) {
        const coll = COLLECTIONS[r.kind];
        if (coll) state[coll][r.id] = JSON.parse(r.value);
      }
      return splitInactive(state);
    }
  }
  const state = JSON.parse(db.prepare("SELECT value FROM app WHERE id=1").get()?.value || "null") || fresh();
  splitInactive(state);
  if (!legacyMode) {
    // 首次启动（旧库或新库）：迁移拆分。失败则回退旧全量写路径，app 行仍是权威数据。
    try {
      const keepS = typeof s !== "undefined" ? s : null;
      s = state;
      db.exec("BEGIN IMMEDIATE");
      try { writeAllEntities(null); db.exec("COMMIT"); }
      catch (e) { db.exec("ROLLBACK"); throw e; }
      if (keepS) s = keepS;
      console.log("[persist] 已迁移到增量落库（entities/meta），app 行保留为迁移时点快照");
    } catch (e) {
      legacyMode = true;
      console.error("[persist] 迁移失败，回退旧全量落库：", e);
    }
  }
  return state;
}
var s = load();
var crowd = /* @__PURE__ */ new Map();
var archive = (r, h) => {
  handPut.run(h.id, r.id, h.when, JSON.stringify(h));
};
var host = process.env.RIVER_HOST || "127.0.0.1";
var port = Number(process.env.PORT || 3481);
var lan = process.env.RIVER_LAN || "";
var inviteOrigin = lan ? "http://" + lan + ":" + port : void 0;
var failures = /* @__PURE__ */ new Map();
var sessionsAge = 30 * 864e5;
// 落库节流（仅 beat 自动动作）：beat 的 commit 只递增 revision 并预约 200ms 内合并写盘，
// 人类命令/登录/登出的 commit 仍同步写盘，且会顺带刷掉待写的 beat 状态。
// 崩溃/断电时最多丢失最近 200ms 的 beat 动作（发牌/bot 动作/超时/结算），重启后 tick 会按
// 旧状态重演：超时弃牌结果不变，但新发的牌与 bot 选择可能与崩溃前已看到的不同；
// 结算的活跃度积分/通知因状态一并回滚只会重演一次，不会重复入账。
// 正常关机（SIGTERM/SIGINT）走 shutdown() 全量写，不丢。
var saveTimer = null;
var savePending = false;
function flushSave() { flushDirty(); }
function save(defer = false, scope = null) {
  s.revision++;
  markDirty(scope);
  if (!defer) {
    flushDirty();
    return;
  }
  savePending = true;
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        db.exec("BEGIN IMMEDIATE");
        try { flushDirty(); db.exec("COMMIT"); }
        catch (e) { db.exec("ROLLBACK"); throw e; }
      } catch (e) {
        console.error(e);
        savePending = true;
        saveTimer = setTimeout(() => {
          saveTimer = null;
          try {
            db.exec("BEGIN IMMEDIATE");
            try { flushDirty(); db.exec("COMMIT"); }
            catch (e2) { db.exec("ROLLBACK"); throw e2; }
          } catch (e2) {
            console.error(e2);
          }
        }, 5e3);
        saveTimer.unref();
      }
    }, 200);
    saveTimer.unref();
  }
}
// 分片 checkpoint：轮写全部实体，兜底 scope 漏圈与 commit 外的惰性变更（如 sess.seen）。
var checkpointQueue = [];
var checkpointTimer = setInterval(() => {
  if (legacyMode) return;
  try {
    if (!checkpointQueue.length) {
      for (const [kind, coll] of Object.entries(COLLECTIONS))
        for (const id of Object.keys(s[coll] || {})) checkpointQueue.push([kind, id]);
      for (const id of Object.keys(inactiveRooms)) checkpointQueue.push(["room", id]);
      for (const k of metaKeys()) checkpointQueue.push(["meta", k]);
    }
    const slice = checkpointQueue.splice(0, 400);
    if (!slice.length) return;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const [kind, id] of slice) kind === "meta" ? writeMeta(id, null) : writeEntity(kind, id, null);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
  } catch (e) { console.error("[persist] checkpoint", e); }
}, 2e3);
checkpointTimer.unref();
// 脏实体超集辅助：房间相关用户 = 战绩+座位+房主（结算/通知/退款只触及这些人）。
function roomUserIds(r) {
  if (!r) return [];
  const ids = new Set([r.owner, ...Object.keys(r.scores || {}), ...(r.seats || []).map((p) => p.id)]);
  return [...ids];
}
// SCALE2 快照缓存：同桌玩家快照的公共部分按房间版本缓存为 JSON 片段，
// 私有部分（自己底牌/choices/保险报价归属/me/peeked/admin）逐人拼装，绝不进共享缓存。
// 失效靠 recordTag 的域标签驱动版本计数器（room/club/user/social/lobby/people）；
// 判定不了的标签全清。RIVER_SNAP_CACHE=0 关闭（回退 perf17 逐人构建），
// RIVER_SNAP_LOG=1 每 10 秒打印命中率。快照字段与 perf17 逐字段一致。
var snapCacheOn = process.env.RIVER_SNAP_CACHE !== "0";
var snapRoomVer = new Map(), snapClubVer = new Map(), snapUserVer = new Map(), snapSocialVer = new Map();
var snapLobbyVer = 0, snapClubGen = 0, snapPeopleGen = 0, snapGen = 0;
var snapFrag = new Map(), snapFragBytes = 0;
var snapHandCache = new Map();
var snapPresence = new Map(); // roomId -> { at, ids:Set, list:[client] }，500ms TTL
var snapOnlineCache = { at: 0, ids: [] };
var snapStats = { snapshots: 0, hits: 0, misses: 0, fallbacks: 0 };
const SNAP_FRAG_MAX = 6000, SNAP_FRAG_BYTES_MAX = 48 * 1024 * 1024, SNAP_HAND_MAX = 1024;
function snapClearAll() {
  snapGen++;
  snapFrag.clear(); snapFragBytes = 0; snapHandCache.clear(); snapPresence.clear();
  snapOnlineCache = { at: 0, ids: [] };
}
function snapFragGet(key, build) {
  const hit = snapFrag.get(key);
  if (hit !== undefined) {
    snapStats.hits++;
    snapFrag.delete(key); snapFrag.set(key, hit); // LRU 刷新
    return hit;
  }
  snapStats.misses++;
  const value = build();
  snapFrag.set(key, value);
  snapFragBytes += value.length;
  while (snapFrag.size > SNAP_FRAG_MAX || snapFragBytes > SNAP_FRAG_BYTES_MAX) {
    const oldest = snapFrag.keys().next().value;
    if (oldest === undefined) break;
    snapFragBytes -= snapFrag.get(oldest).length;
    snapFrag.delete(oldest);
  }
  return value;
}
var snapVerOf = (map, id) => map.get(id) || 0;
function snapBump(tag) {
  if (!snapCacheOn) return;
  const bump = (map, id) => { if (id) map.set(id, (map.get(id) || 0) + 1); };
  const bumpRoomUsers = (roomId) => {
    const r = s.rooms[roomId];
    if (r) for (const uid of roomUserIds(r)) bump(snapUserVer, uid);
  };
  switch (tag.kind) {
    case "room": {
      bump(snapRoomVer, tag.room);
      // chat/show 类只改本桌公共状态，不动其他人的 me；peek 扣操作者道具、exit 改座位/战绩。
      if (!["chat", "show", "showCard"].includes(tag.cmd)) bumpRoomUsers(tag.room);
      bump(snapUserVer, tag.actor); bump(snapUserVer, tag.target);
      if (!["chat", "peek", "show", "showCard", "exit", "hide"].includes(tag.cmd)) snapLobbyVer++;
      break;
    }
    case "beat":
      for (const roomId of tag.rooms || []) { bump(snapRoomVer, roomId); bumpRoomUsers(roomId); }
      snapLobbyVer++;
      break;
    case "club": {
      bump(snapClubVer, tag.club);
      bump(snapUserVer, tag.actor); bump(snapUserVer, tag.target);
      bump(snapSocialVer, tag.actor); bump(snapSocialVer, tag.target);
      for (const uid of tag.users || []) { bump(snapUserVer, uid); bump(snapSocialVer, uid); }
      if (tag.cmd !== "clubTalk") {
        snapClubGen++;
        const c = s.clubs[tag.club];
        if (c) for (const uid of c.members) { bump(snapUserVer, uid); bump(snapSocialVer, uid); }
        // 俱乐部管理员/成员变化影响该会各桌的 admin/requests/listed。
        for (const r of Object.values(s.rooms)) if (r.rules.club === tag.club) bump(snapRoomVer, r.id);
        snapLobbyVer++;
      }
      break;
    }
    case "create": {
      snapLobbyVer++;
      bump(snapUserVer, tag.actor); bump(snapSocialVer, tag.actor);
      if (tag.club) {
        bump(snapClubVer, tag.club);
        const c = s.clubs[tag.club];
        if (c) for (const uid of c.members) bump(snapUserVer, uid);
      }
      break;
    }
    case "account":
      bump(snapUserVer, tag.actor); bump(snapUserVer, tag.target);
      bump(snapSocialVer, tag.actor); bump(snapSocialVer, tag.target);
      if (tag.cmd === "profile") {
        // 昵称/头像嵌在俱乐部消息、牌桌聊天、申请列表等历史片段里，逐处失效易漏；
        // 改资料是低频操作，直接全清片段缓存（版本计数保留）。
        snapPeopleGen++; snapLobbyVer++;
        snapClearAll();
      }
      break;
    case "auth":
    case "self":
      bump(snapUserVer, tag.actor); bump(snapSocialVer, tag.actor);
      break;
    default:
      snapClearAll();
  }
}
if (process.env.RIVER_SNAP_LOG === "1") {
  const snapLogTimer = setInterval(() => {
    const total = snapStats.hits + snapStats.misses;
    console.log("[snap-cache] snapshots=" + snapStats.snapshots +
      " fragHits=" + snapStats.hits + " fragMisses=" + snapStats.misses +
      " hitRate=" + (total ? (100 * snapStats.hits / total).toFixed(1) + "%" : "-") +
      " frags=" + snapFrag.size + " fragMB=" + (snapFragBytes / 1048576).toFixed(1) +
      " hands=" + snapHandCache.size + " fallbacks=" + snapStats.fallbacks);
  }, 1e4);
  snapLogTimer.unref();
}
// revision 相关性：每次成功 commit 记录一条域标签（room/club/account/beat/auth/self/create），
// sync 时若自客户端 revision 以来没有任何与该用户/当前 view 相关的标签，且距上次全量
// 快照不足 4 秒、view 未切换，则回 { ok, time } 不下发全量。协议不变，客户端继续上报旧
// revision。误判最坏只造成约 4 秒 + 一次轮询间隔的陈旧（强制全量兜底），不会永久 stale；
// 本桌动作/chat、与我有关的通知/钱包/好友/俱乐部变化始终立即下发。
var commitTags = [];
var commitGen = 0;
function recordTag(tag) {
  tag.rev = s.revision;
  snapBump(tag); // SCALE2 快照缓存失效
  commitTags.push(tag);
  if (commitTags.length > 512) commitTags.splice(0, commitTags.length - 512);
  sseNotify(tag); // PERF3：commit 成功后的统一推送钩子（beat/人类命令/登录/登出都经此）
}
function tagRelevant(tag, u, viewRoom) {
  const id = u.id;
  if (tag.actor === id || tag.target === id || tag.users?.includes(id)) return true;
  switch (tag.kind) {
    case "room": {
      if (tag.room === viewRoom) return true;
      // chat/peek/show/showCard 只改该桌的 chat/hand（peek 另扣操作者道具，actor 已判），
      // exit/hide 只改操作者自己的 view/access；不在该桌时快照其余字段不受影响。
      if (["chat", "peek", "show", "showCard", "exit", "hide"].includes(tag.cmd)) return false;
      const r = s.rooms[tag.room];
      if (!r) return true;
      // buy 通知房主、结算/活跃度涉及 scores 内所有人（含不在桌时）。
      if (r.owner === id || r.scores[id]) return true;
      return !viewRoom && listed(s, r, id);
    }
    case "beat":
      return tag.rooms.some((roomId) => {
        if (roomId === viewRoom) return true;
        const r = s.rooms[roomId];
        return !r || r.owner === id || !!r.scores[id] || (!viewRoom && listed(s, r, id));
      });
    case "club":
      // 牌桌 view 不渲染俱乐部聊天且快照里已截断，clubTalk 不产生通知；
      // 离桌时 view 切换会强制全量刷新，不会看到空聊天。
      if (viewRoom && tag.cmd === "clubTalk") return false;
      // 本桌所属俱乐部的变化会影响 table.admin/requests（哪怕观战者不是俱乐部成员）。
      if (viewRoom && s.rooms[viewRoom]?.rules.club === tag.club) return true;
      return !!s.clubs[tag.club]?.members.includes(id);
    case "create":
      return !!tag.club && !!s.clubs[tag.club]?.members.includes(id);
    case "account":
      // actor/target 已判；profile 还改 people 与各桌 seats/scores 里的名字，保守全量。
      return tag.cmd === "profile";
    case "auth":
    case "self":
      return false;
    default:
      return true;
  }
}
// PERF3 SSE 信号推送（GET /events）：只推 event: sync + { revision } 信号，不推快照本身。
// 客户端收到信号后走现有 sync 拉快照，复用快照瘦身/revision 相关性/gzip，信号里不含任何
// 私密信息；代价是多一次往返。触发点统一挂在 recordTag（4 处 commit 成功后都调用它），
// 相关性直接复用第二批 tagRelevant 域标签判定，宁可多发不可漏发；客户端保留低频 sync
// 兜底，漏发最坏延迟到兜底轮询。RIVER_SSE=0 可整体停用端点（客户端回退轮询）。
var sseEnabled = process.env.RIVER_SSE !== "0";
var sseConns = new Map(); // key = token + "." + tab，与 crowd 同键
var sseFlushTimer = null;
var sseTickTimer = null;
var SSE_DEBOUNCE_MS = 40; // 防抖合并窗口：窗口内多次相关变化只推一次
var SSE_PING_MS = 2e4; // 心跳注释行间隔，防代理/移动网络掐空闲连接
var SSE_MAX_CONNS = 2000; // 全局连接上限，超限新连接 503（已有连接与 /api 不受影响）
var SSE_MAX_PER_USER = 8; // 单用户连接上限（多标签页/多设备），超限新连接 429
var SSE_MAX_AGE_MS = 30 * 6e4; // 单连接最长寿命，到期关闭让客户端重连重验 view/session
function sseClose(conn) {
  if (conn.closed) return;
  conn.closed = true;
  conn.dirty = false;
  conn.pending = false;
  if (sseConns.get(conn.key) === conn) sseConns.delete(conn.key);
  try {
    conn.res.end();
  } catch {}
  if (!sseConns.size && sseTickTimer) {
    clearInterval(sseTickTimer);
    sseTickTimer = null;
  }
}
function sseWrite(conn, text) {
  if (conn.closed || conn.res.writableEnded || conn.res.destroyed) return false;
  try {
    const ok = conn.res.write(text);
    if (!ok) conn.blocked = true; // 背压：等 drain，期间信号只保留最新一条待发标记
    return ok;
  } catch {
    sseClose(conn);
    return false;
  }
}
function sseSendSignal(conn) {
  if (conn.closed) return;
  if (conn.blocked) {
    conn.pending = true;
    return;
  }
  sseWrite(conn, "event: sync\ndata: " + JSON.stringify({ revision: s.revision }) + "\n\n");
  // session 已失效（登出/找回/撤销设备/切换账号）：信号已发出，随即关连接，
  // 客户端 sync 会拿到 401 回登录页，不必等心跳周期才发现。
  if (!s.sessions[conn.token]) sseClose(conn);
}
function sseMarkDirty(conn) {
  conn.dirty = true;
  if (!sseFlushTimer) {
    sseFlushTimer = setTimeout(() => {
      sseFlushTimer = null;
      for (const c of [...sseConns.values()]) {
        if (!c.dirty) continue;
        c.dirty = false;
        try {
          sseSendSignal(c);
        } catch {
          sseClose(c);
        }
      }
    }, SSE_DEBOUNCE_MS);
    sseFlushTimer.unref();
  }
}
function sseRelevant(conn, tag) {
  try {
    const user = s.users[conn.userId];
    if (!user) return true;
    // view 以 crowd 条目为准（每次 api 请求都会按当前页面刷新），连接建立时的
    // view 只作 crowd 条目缺失时的兜底；这样切页后即使未重连 SSE 也不漏判。
    // 俱乐部成员关系由 tagRelevant 读当前状态判定，另有 actor/target/users 覆盖
    // 被移除/被批准/解散等成员关系刚变化的情形（见说明审计表）。
    const entry = crowd.get(conn.key);
    const view = entry && entry.id === conn.userId ? entry.room : conn.view;
    return tagRelevant(tag, user, view);
  } catch {
    return true; // 判定异常宁可多发
  }
}
function sseNotify(tag) {
  try {
    if (!sseConns.size) return;
    for (const conn of sseConns.values())
      if (!s.sessions[conn.token] || sseRelevant(conn, tag)) sseMarkDirty(conn);
  } catch {
    sseNotifyAll(); // 通知逻辑异常绝不能影响 commit 本身，退化为全员推送
  }
}
function sseNotifyAll() {
  try {
    for (const conn of sseConns.values()) sseMarkDirty(conn);
  } catch {}
}
function sseTick() {
  const now = Date.now();
  for (const conn of [...sseConns.values()]) {
    try {
      const sess = s.sessions[conn.token];
      if (!sess || sess.user !== conn.userId) {
        if (conn.dirty) {
          conn.dirty = false;
          sseSendSignal(conn);
        }
        sseClose(conn);
        continue;
      }
      // 与现有 sync 对齐：SSE 连接存活即刷新 session seen 与 crowd 在线状态，
      // 否则只靠 SSE 的玩家会在 24 秒（online）/30 秒（座位 away）后被判离线。
      // 只刷新 last，不覆盖 crowd.room（页面切换以 api 请求上报的 view 为准）；
      // 断开时不删 crowd 条目，保留现有超时判定。
      sess.seen = now;
      const entry = crowd.get(conn.key);
      if (entry && entry.id === conn.userId) entry.last = now;
      else if (!entry) crowd.set(conn.key, { id: conn.userId, room: conn.view, ip: conn.ip, last: now });
      if (now - conn.connectedAt > SSE_MAX_AGE_MS) {
        sseClose(conn);
        continue;
      }
      // delayHole 时间驱动变化无 commit：发牌 4 秒后底牌才下发，到点补一发信号，
      // 否则只靠兜底轮询会延迟看牌。每手只补一次。
      const view = entry && entry.id === conn.userId ? entry.room : conn.view;
      const hand = view ? s.rooms[view]?.hand : void 0;
      if (
        hand && !hand.end && hand.rules?.delayHole && hand.street === 0 &&
        now >= hand.when + 4e3 && hand.turn !== conn.userId &&
        hand.acted?.[conn.userId] == null && conn.delayHoleHand !== hand.id &&
        hand.players?.some((p) => p.id === conn.userId)
      ) {
        conn.delayHoleHand = hand.id;
        sseMarkDirty(conn);
      }
      if (!conn.blocked && now - conn.lastPing >= SSE_PING_MS) {
        conn.lastPing = now;
        sseWrite(conn, ":ping\n\n");
      }
    } catch {
      sseClose(conn);
    }
  }
}
function sseEvents(req, res, url) {
  try {
    if (!sseEnabled) {
      send(res, { error: "推送未启用" }, 503);
      return;
    }
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      send(res, { error: "不支持的请求" }, 405);
      return;
    }
    // 与 api() 一致的同源校验；端点只读，不接受任何命令。
    if (req.headers.origin) {
      let same = false;
      try {
        same = new URL(req.headers.origin).host === req.headers.host;
      } catch {}
      if (!same) {
        send(res, { error: "请在本网站内操作" }, 403);
        return;
      }
    }
    const views = url.searchParams.getAll("view");
    const tabs = url.searchParams.getAll("tab");
    const viewParam = views[0] ?? "";
    const tab = tabs[0] ?? "app";
    // tab 与现有客户端格式一致（crypto.randomUUID 或 base36 兜底串，服务端上限 60 字）；
    // view 为空（大厅）或 6 位房间 id。格式非法直接 400。
    if (views.length > 1 || tabs.length > 1 || !/^[A-Za-z0-9-]{1,60}$/.test(tab) || (viewParam !== "" && !/^\d{6}$/.test(viewParam))) {
      send(res, { error: "请求格式有误" }, 400);
      return;
    }
    const now = Date.now();
    const token = tokenOf(req);
    let sess = s.sessions[token];
    if (sess && now - sess.seen > sessionsAge) {
      delete s.sessions[token]; // 与 api() 一致的过期处理
      sess = void 0;
    }
    const user = sess ? s.users[sess.user] : void 0;
    if (!sess || !user) {
      send(res, { error: "请重新登录", auth: true }, 401);
      return;
    }
    const key = token + "." + tab;
    if (!sseConns.has(key)) {
      // 同 session+tab 重连走替换（见下），不占新名额；其余情况受上限约束。
      let mine = 0;
      for (const c of sseConns.values()) if (c.userId === user.id) mine++;
      if (sseConns.size >= SSE_MAX_CONNS) {
        send(res, { error: "推送连接已满" }, 503);
        return;
      }
      if (mine >= SSE_MAX_PER_USER) {
        send(res, { error: "推送连接过多" }, 429);
        return;
      }
    }
    // 无权或不存在的房间一律按大厅 view 处理：不泄露房间是否存在，
    // 账号/俱乐部相关信号照常推送，进桌后 crowd.room 会接管相关性判定。
    const room = viewParam ? s.rooms[viewParam] : void 0;
    const view = room && listed(s, room, user.id) ? room.id : "";
    sess.seen = now;
    const ip = req.socket.remoteAddress || "";
    const entry = crowd.get(key);
    if (entry && entry.id === user.id) entry.last = now;
    else if (!entry) crowd.set(key, { id: user.id, room: view, ip, last: now });
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.flushHeaders();
    try {
      req.socket.setNoDelay(true);
      req.socket.setTimeout(0); // 长连接不吃 socket 空闲超时，心跳负责保活与探活
    } catch {}
    const conn = {
      key,
      token,
      tab,
      userId: user.id,
      view,
      ip,
      res,
      connectedAt: now,
      lastPing: now,
      dirty: false,
      pending: false,
      blocked: false,
      closed: false,
      delayHoleHand: ""
    };
    const old = sseConns.get(key);
    sseConns.set(key, conn);
    if (old) sseClose(old); // 同 session+tab 只保留最新一条
    res.on("close", () => sseClose(conn));
    res.on("error", () => sseClose(conn));
    res.on("drain", () => {
      conn.blocked = false;
      if (conn.pending && !conn.closed) {
        conn.pending = false;
        sseSendSignal(conn); // 背压期间只保留最新信号，drain 后补发一条
      }
    });
    if (!sseTickTimer) {
      sseTickTimer = setInterval(sseTick, 1e3);
      sseTickTimer.unref();
    }
    // 立即给重连退避提示与一条 sync 信号，补上断线期间错过的变化。
    sseWrite(conn, "retry: 3000\n: connected\n\n");
    sseSendSignal(conn);
  } catch (e) {
    // SSE 端点异常不能影响 /api 与静态服务。
    try {
      if (!res.headersSent) send(res, { error: "请求格式有误" }, 400);
      else res.end();
    } catch {}
  }
}
function sseShutdown() {
  if (sseFlushTimer) clearTimeout(sseFlushTimer);
  sseFlushTimer = null;
  if (sseTickTimer) clearInterval(sseTickTimer);
  sseTickTimer = null;
  for (const conn of [...sseConns.values()]) sseClose(conn);
}
function commit(fn, opts = false) {
  const deferSave = opts === true || !!opts?.defer;
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    save(deferSave, typeof opts?.scope === "function" ? opts.scope(result) : opts?.scope);
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    s = load();
    // 回滚后 revision 可能倒退、标签失效：清标签并换代，逼所有客户端下次 sync 全量。
    // 待写的 beat 状态已随回滚丢弃，tick 会按回滚后的状态重演。
    commitTags = [];
    commitGen++;
    snapClearAll(); // SCALE2 回滚后状态重载，快照缓存全清
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    savePending = false;
    dirty = emptyDirty();
    checkpointQueue = [];
    sseNotifyAll(); // PERF3：回滚后 revision 可能倒退，推全员 sync 强制全量校准
    throw e;
  }
}
var beat = setInterval(() => {
  const now = Date.now();
  for (const [key, p] of crowd) if (now - p.last > 45e3 || !s.sessions[key.split(".")[0]]) crowd.delete(key);
  const due = Object.values(s.rooms).filter(
    (r) => !r.closed && !r.paused && (r.next && r.next <= now || !r.stop && r.deadline && r.deadline <= now || r.hand && !r.hand.end && (r.hand.deadline <= now || now - r.lastAuto >= 950 && r.hand.players.some(
      (p) => p.bot && p.id === r.hand.turn
    )))
  );
  if (due.length) {
    try {
      commit(() => {
        for (const r of due) tick(s, r, archive, now);
      }, { defer: true, scope: () => ({ rooms: due.map((r) => r.id), users: due.flatMap((r) => roomUserIds(r)) }) });
      recordTag({ kind: "beat", rooms: due.map((r) => r.id) });
    } catch (e) {
      console.error(e);
    }
  }
}, 50);
beat.unref();
function snapshot(u, client) {
  const id = u.id;
  const home = Object.values(s.rooms).filter((r2) => listed(s, r2, id) || r2.scores[id]).sort((a, b) => b.created - a.created);
  const current = s.rooms[client.room];
  const atTable = !!(current && listed(s, current, id));
  // 牌桌 view 瘦身：只截断长度/范围，不删字段。牌桌页不渲染房间列表、俱乐部聊天、
  // 钱包账单与通知列表（通知 toast 只用最新一条，仍保留最近 30 条）；
  // 离桌后 view 切换会强制全量刷新（见 api 的 sync 判断），大厅不会停留在瘦身数据上。
  const rooms = (atTable ? home.filter((r2) => r2.id === current.id) : home).map((r2) => infoRoom(s, r2, id, crowd));
  const clubs = Object.values(s.clubs).filter((c) => c.members.includes(id)).map((c) => {
    const admin = c.owner === id || c.admins.includes(id);
    const messages = c.messages.filter((m) => !u.blocks.includes(m.from.id));
    return {
      ...c,
      requests: admin ? c.requests : [],
      blocked: admin ? c.blocked : [],
      email: admin ? c.email : "",
      messages: atTable ? messages.slice(-20) : messages
    };
  });
  const visible2 = /* @__PURE__ */ new Set([
    ...u.friends,
    ...u.requests,
    ...u.blocks,
    ...Object.keys(u.notes),
    ...clubs.flatMap((c) => [...c.members, ...c.requests, ...c.blocked]),
    ...home.map((r2) => r2.owner)
  ]);
  const r = current;
  if (atTable) for (const p of r.seats) visible2.add(p.id);
  const people = [...visible2].filter((p) => p !== id && Object.hasOwn(s.users, p)).map((p) => profile(s.users[p]));
  const me = publicMe(u);
  if (atTable) {
    me.ledger = me.ledger.slice(0, 30);
    me.notices = me.notices.slice(0, 30);
  }
  return {
    me,
    inviteOrigin,
    revision: s.revision,
    rooms,
    clubs,
    people,
    table: atTable ? table(s, r, id, crowd) : void 0,
    time: Date.now(),
    day: dayKey(),
    online: [
      ...new Set(
        [...crowd.values()].filter((p) => visible2.has(p.id) && Date.now() - p.last < 24e3).map((p) => p.id)
      )
    ],
    snippets: []
  };
}
// SCALE2 快照 JSON 片段拼装：公共片段走 snapFragGet 缓存，私有部分逐人现算。
// 字段与 snapshot() 逐字段一致（顺序相同）；presence/online 有 500ms TTL 陈旧，
// 与既有 sync 短路 4 秒陈旧兜底同量级。底牌/choices/canChoose/hiddenBoard/peeked/
// admin/me 永远逐人计算，不进共享缓存。
var snapPresenceAll = { at: 0, byRoom: new Map(), onlineIds: [] };
function snapPresenceRefresh() {
  const now = Date.now();
  if (now - snapPresenceAll.at < 500) return snapPresenceAll;
  const byRoom = new Map(), onlineIds = [], onlineSeen = new Set();
  for (const p of crowd.values()) {
    if (now - p.last < 24e3 && !onlineSeen.has(p.id)) { onlineSeen.add(p.id); onlineIds.push(p.id); }
    if (p.room && now - p.last < 3e4) {
      let entry = byRoom.get(p.room);
      if (!entry) byRoom.set(p.room, entry = { ids: new Set(), list: [] });
      if (!entry.ids.has(p.id)) { entry.ids.add(p.id); entry.list.push(p); }
    }
  }
  snapPresenceAll = { at: now, byRoom, onlineIds };
  return snapPresenceAll;
}
var snapBlocksKey = (u) => {
  if (!u.blocks.length) return "0";
  let hash = 0;
  const joined = u.blocks.join(",");
  for (let i = 0; i < joined.length; i++) hash = (hash * 31 + joined.charCodeAt(i)) | 0;
  return "b" + hash + "_" + u.blocks.length;
};
function snapProfileJson(id) {
  return snapFragGet("p:" + snapGen + ":" + id + ":" + snapVerOf(snapUserVer, id),
    () => JSON.stringify(profile(s.users[id])));
}
function snapWatchingCount(r, pres) {
  let count = 0;
  for (const p of pres.list) if (!seatOf(r, p.id) && s.users[p.id]) count++;
  return count;
}
// infoRoom 的共享前缀（不含闭合括号）：joined/net/hands/watching 逐人追加。
function snapInfoPrefix(r, id, watching) {
  const base = snapFragGet(
    "ir:" + snapGen + ":" + r.id + ":" + snapVerOf(snapRoomVer, r.id) + ":" + snapVerOf(snapUserVer, r.owner),
    () => JSON.stringify({
      name: r.name, owner: r.owner, ownerName: s.users[r.owner]?.name || "",
      rules: r.rules, created: r.created, started: r.started, closed: r.closed,
      no: r.no, paused: r.paused, totalPot: r.totalPot, id: r.id,
      count: r.seats.length, waiting: !r.started
    }).slice(0, -1));
  return base + ',"joined":' + !!seatOf(r, id) +
    ',"net":' + (r.scores[id]?.net || 0) +
    ',"hands":' + (r.scores[id]?.hands || 0) +
    ',"watching":' + watching;
}
function snapVisiblePlayerJson(h, p, viewer, now) {
  const own = p.id === viewer;
  const allCards = own && (!h.rules.delayHole || h.street !== 0 || h.turn === viewer || h.acted[viewer] != null || !!h.end || now >= h.when + 4e3);
  const publicAll = p.show;
  const shown = p.revealedCards || [];
  return JSON.stringify({
    ...p,
    hole: allCards || publicAll ? p.hole : p.hole.map((code, index) => shown.includes(index) ? code : ""),
    bestCards: allCards || publicAll ? p.bestCards : [],
    currentRank: (allCards || publicAll) && own && !p.folded && !p.nameOfHand ? currentRank(h, p) : "",
    nameOfHand: allCards || publicAll ? p.nameOfHand : ""
  });
}
function snapHandJson(r, viewer) {
  const h = r.hand, roomVer = snapVerOf(snapRoomVer, r.id);
  const key = r.id + ":" + roomVer + ":" + snapGen;
  let sk = snapHandCache.get(key);
  if (sk) { snapStats.hits++; snapHandCache.delete(key); snapHandCache.set(key, sk); }
  else {
    snapStats.misses++;
    const ended = !!h.end;
    // 公共骨架以 viewer="" 构建：所有人底牌按公开规则（show/revealed）下发，
    // choices/canChoose/hiddenBoard 在骨架中为空，拼装时逐人现算。
    const view = ended ? history(h, r, "", true) : visible(h, "");
    const midObj = {
      dealer: view.dealer, turn: view.turn, deadline: view.deadline, pot: view.pot,
      boards: view.boards, moves: view.moves, pots: view.pots, bb: view.bb,
      note: view.note, showdown: view.showdown, revealUntil: view.revealUntil
    };
    sk = {
      ended,
      pre: JSON.stringify({ id: view.id, no: view.no, when: view.when, end: view.end, street: view.street }).slice(0, -1) + ',"players":[',
      frags: view.players.map((p) => JSON.stringify(p)),
      playerIds: view.players.map((p) => p.id),
      mid: "," + JSON.stringify(midObj).slice(1, -1),
      insSummary: view.insuranceSummary !== undefined ? JSON.stringify(view.insuranceSummary) : undefined,
      insLog: view.insuranceLog !== undefined ? JSON.stringify(view.insuranceLog) : undefined,
      extra: ended ? "," + JSON.stringify({
        room: view.room, title: view.title, club: view.club, mode: view.mode,
        sb: view.sb, ante: view.ante, seats: view.seats
      }).slice(1, -1) : ""
    };
    snapHandCache.set(key, sk);
    while (snapHandCache.size > SNAP_HAND_MAX) snapHandCache.delete(snapHandCache.keys().next().value);
  }
  const frags = sk.frags.slice();
  const ownIdx = sk.playerIds.indexOf(viewer);
  if (ownIdx >= 0)
    frags[ownIdx] = snapVisiblePlayerJson(h, h.players[ownIdx], viewer, r.paused ? r.pauseAt : Date.now());
  let out = sk.pre + frags.join(",") + "]" + sk.mid;
  if (h.runout) out += ',"runout":' + JSON.stringify({ voting: !!h.runout.pending, canChoose: h.runout.pending?.includes(viewer) ?? false });
  if (h.turn && h.turn === viewer && !h.insuranceOffer) out += ',"choices":' + JSON.stringify(choices(h, viewer));
  if (sk.insSummary !== undefined) out += ',"insuranceSummary":' + sk.insSummary;
  if (sk.insLog !== undefined) out += ',"insuranceLog":' + sk.insLog;
  if (h.peeked.includes(viewer) && h.end) out += ',"hiddenBoard":' + JSON.stringify(h.hiddenBoard);
  out += sk.extra;
  if (sk.ended) out += ',"buy":' + (r.scores[viewer]?.buy || 0);
  return out + "}";
}
function snapTableJson(r, u, presAll) {
  const id = u.id, roomVer = snapVerOf(snapRoomVer, r.id);
  const admin = isAdmin(s, r, id);
  const pres = presAll.byRoom.get(r.id) || { ids: new Set(), list: [] };
  const watching = snapWatchingCount(r, pres);
  const seats = r.seats.map((p, i) =>
    snapFragGet("seat:" + snapGen + ":" + r.id + ":" + roomVer + ":" + i, () => JSON.stringify(p)).slice(0, -1) +
    ',"away":' + (!p.bot && !pres.ids.has(p.id)) + "}").join(",");
  const requests = admin
    ? snapFragGet("req:" + snapGen + ":" + r.id + ":" + roomVer, () => JSON.stringify(r.requests))
    : JSON.stringify(r.requests.filter((q) => q.player.id === id));
  const watchers = pres.list.filter((p) => !seatOf(r, p.id) && s.users[p.id]).map((p) => snapProfileJson(p.id)).join(",");
  const scores = snapFragGet("scores:" + snapGen + ":" + r.id + ":" + roomVer,
    () => JSON.stringify(Object.values(r.scores)));
  const chat = snapFragGet("chat:" + snapGen + ":" + r.id + ":" + roomVer + ":" + snapBlocksKey(u), () => {
    const chatList = r.chat.filter((m) => !u.blocks.includes(m.from.id));
    const notice = chatList.find((m) => m.kind === "notice");
    const recentChat = chatList.length <= 30 ? chatList : chatList.slice(-30);
    return JSON.stringify(notice && !recentChat.includes(notice) ? [notice, ...recentChat] : recentChat);
  });
  let out = snapInfoPrefix(r, id, watching) +
    ',"seats":[' + seats + '],"requests":' + requests +
    ',"watchers":[' + watchers + '],"completed":' + r.logs.length +
    ',"pauseAt":' + (r.paused ? r.pauseAt : 0) +
    ',"pausedFor":' + (r.pausedFor || 0) +
    ',"scores":' + scores;
  if (r.hand) out += ',"hand":' + snapHandJson(r, id);
  out += ',"chat":' + chat +
    ',"next":' + JSON.stringify(r.next) +
    ',"deadline":' + JSON.stringify(r.deadline) +
    ',"stop":' + JSON.stringify(r.stop) +
    ',"pool":' + JSON.stringify(r.pool) +
    ',"note":' + JSON.stringify(r.note) +
    ',"level":' + JSON.stringify(r.level) +
    ',"admin":' + admin +
    ',"opened":' + (!!r.hand && !r.hand.end);
  if (r.hand?.insuranceOffer)
    out += ',"insurance":' + snapFragGet("ins:" + snapGen + ":" + r.id + ":" + roomVer,
      () => JSON.stringify(r.hand.insuranceOffer));
  out += ',"insuranceV":2,"peeked":' + !!r.hand?.peeked.includes(id) + "}";
  return out;
}
function snapshotJson(u, client) {
  snapStats.snapshots++;
  const id = u.id, presAll = snapPresenceRefresh();
  const home = Object.values(s.rooms).filter((r2) => listed(s, r2, id) || r2.scores[id]).sort((a, b) => b.created - a.created);
  const current = s.rooms[client.room];
  const atTable = !!(current && listed(s, current, id));
  const infoItem = (r) => snapInfoPrefix(r, id,
    snapWatchingCount(r, presAll.byRoom.get(r.id) || { ids: new Set(), list: [] })) + "}";
  const rooms = atTable ? "[" + infoItem(current) + "]" : "[" + home.map(infoItem).join(",") + "]";
  const myClubs = Object.values(s.clubs).filter((c) => c.members.includes(id));
  const clubs = "[" + myClubs.map((c) => {
    const admin = c.owner === id || c.admins.includes(id);
    return snapFragGet(
      "club:" + snapGen + ":" + c.id + ":" + snapVerOf(snapClubVer, c.id) + ":" + (admin ? 1 : 0) +
      ":" + (atTable ? 1 : 0) + ":" + snapBlocksKey(u),
      () => {
        const messages = c.messages.filter((m) => !u.blocks.includes(m.from.id));
        return JSON.stringify({
          ...c,
          requests: admin ? c.requests : [],
          blocked: admin ? c.blocked : [],
          email: admin ? c.email : "",
          messages: atTable ? messages.slice(-20) : messages
        });
      });
  }).join(",") + "]";
  const visible2 = new Set([
    ...u.friends, ...u.requests, ...u.blocks, ...Object.keys(u.notes),
    ...myClubs.flatMap((c) => [...c.members, ...c.requests, ...c.blocked]),
    ...home.map((r2) => r2.owner)
  ]);
  if (atTable) for (const p of current.seats) visible2.add(p.id);
  const people = "[" + [...visible2]
    .filter((p) => p !== id && Object.hasOwn(s.users, p))
    .map((p) => snapProfileJson(p)).join(",") + "]";
  const me = snapFragGet("me:" + snapGen + ":" + id + ":" + snapVerOf(snapUserVer, id) + ":" + (atTable ? 1 : 0), () => {
    const m = publicMe(u);
    if (atTable) { m.ledger = m.ledger.slice(0, 30); m.notices = m.notices.slice(0, 30); }
    return JSON.stringify(m);
  });
  const bucket = Math.floor(Date.now() / 500);
  const online = snapFragGet(
    "online:" + snapGen + ":" + id + ":" + snapVerOf(snapSocialVer, id) + ":" + snapClubGen +
    ":" + snapLobbyVer + ":" + (atTable ? snapVerOf(snapRoomVer, current.id) : 0) + ":" + bucket,
    () => JSON.stringify(presAll.onlineIds.filter((pid) => visible2.has(pid))));
  let out = '{"me":' + me;
  if (inviteOrigin !== undefined) out += ',"inviteOrigin":' + JSON.stringify(inviteOrigin);
  out += ',"revision":' + s.revision +
    ',"rooms":' + rooms + ',"clubs":' + clubs + ',"people":' + people;
  if (atTable) out += ',"table":' + snapTableJson(current, u, presAll);
  out += ',"time":' + Date.now() + ',"day":' + JSON.stringify(dayKey()) +
    ',"online":' + online + ',"snippets":[]}';
  return out;
}
function lookupHistory(u, query) {
  const id = u.id, list = [];
  const allowed = Object.values(s.rooms).filter(
    (r) => query.room ? r.id === query.room && (listed(s, r, id) || !!r.scores[id]) : query.club ? r.rules.club === query.club && s.clubs[query.club]?.members.includes(id) : r.scores[id]?.hands > 0
  );
  for (const r of allowed) {
    for (const handId of r.logs) {
      if (query.hand && query.hand !== handId) continue;
      const row = handGet.get(handId);
      if (!row) continue;
      const h = JSON.parse(row.value);
      if (!query.club && !query.room && !h.players.some((p) => p.id === id)) continue;
      list.push(history(h, r, id));
    }
  }
  return list.sort((a, b) => b.when - a.when);
}
function command(u, token, client, cmd, b) {
  if (cmd === "create") {
    const r = createRoom(s, u, b.rules);
    client.room = r.id;
    return r.id;
  }
  if (cmd === "favorite" || cmd === "handNote") {
    const ref = text(b.hand, 40, false);
    const row = handGet.get(ref);
    requireThat(row, "\u724C\u8C31\u4E0D\u5B58\u5728");
    const hand = JSON.parse(row.value);
    requireThat(modes.includes(hand.rules.mode), "牌谱不可用");
    requireThat(
      hand.players.some((p) => p.id === u.id),
      "\u4EC5\u652F\u6301\u81EA\u5DF1\u7684\u724C\u8C31"
    );
    if (cmd === "favorite") (u.favorites.includes(ref) ? drop : append)(u.favorites, ref);
    else u.handNotes[ref] = text(b.note, 300);
    return;
  }
  if (cmd.startsWith("club")) return clubAction(s, u, cmd, b);
  if (b.room) {
    const r = get(s.rooms, b.room, "\u67E5\u65E0\u623F\u95F4\uFF0C\u8BF7\u68C0\u67E5 6 \u4F4D\u623F\u95F4 ID");
    return roomCommand(s, r, u, cmd, b, crowd, client, archive);
  }
  return accountAction(s, u, token, cmd, b);
}
function tokenOf(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)river_sid=([a-f0-9]{64})(?:;|$)/)?.[1] || "";
}
function cookie(res, token) {
  res.setHeader(
    "Set-Cookie",
    "river_sid=" + token + "; HttpOnly; Path=/; SameSite=Lax; Max-Age=" + (token ? 2592e3 : 0) + (process.env.RIVER_SECURE === "1" ? "; Secure" : "")
  );
}
function send(res, obj, code2 = 200) {
  sendRaw(res, JSON.stringify(obj), code2);
}
function sendRaw(res, data, code2 = 200) {
  res.statusCode = code2;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (data.length > 8e3 && String(res.req.headers["accept-encoding"]).includes("gzip")) {
    // 异步压缩：大快照的 gzip 不再同步阻塞事件循环（bot 决策/其他请求不受拖累）。
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    gzip(data, { level: 2 }, (err, buf) => {
      if (res.writableEnded) return;
      if (err) {
        res.removeHeader("Content-Encoding");
        res.end(data);
      } else res.end(buf);
    });
  } else res.end(data);
}
async function api(req, res) {
  const now = Date.now(), ip = req.socket.remoteAddress || "";
  requireThat(
    req.method === "POST" && req.headers["content-type"]?.startsWith("application/json"),
    "\u4E0D\u652F\u6301\u7684\u8BF7\u6C42"
  );
  if (req.headers.origin) requireThat(new URL(req.headers.origin).host === req.headers.host, "\u8BF7\u5728\u672C\u7AD9\u5185\u64CD\u4F5C");
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    requireThat(length <= 3e5, "\u5185\u5BB9\u8FC7\u957F");
    chunks.push(chunk);
  }
  const b = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const cmd = text(b.cmd, 30, false);
  const tag = text(b.tab || "app", 60, false);
  const ua = req.headers["user-agent"] || "";
  const label = (/Edg\//.test(ua) ? "Edge" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "\u6D4F\u89C8\u5668") + " \xB7 " + (/Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Win/.test(ua) ? "Windows" : "\u5176\u4ED6");
  let token = tokenOf(req), sess = s.sessions[token], created = false, recovery;
  if (sess && now - sess.seen > sessionsAge) {
    delete s.sessions[token];
    token = "";
    sess = s.sessions[""];
  }
  if (cmd === "logout") {
    if (token) {
      const actor = sess?.user;
      commit(() => {
        delete s.sessions[token];
        for (const k of crowd.keys()) if (k.startsWith(token + ".")) crowd.delete(k);
      }, { scope: { sessions: [token] } });
      recordTag({ kind: "auth", actor });
    }
    cookie(res, "");
    send(res, { ok: true });
    return;
  }
  if (cmd === "login" || cmd === "restore" || cmd === "signup" || cmd === "switch" || cmd === "boot" && !sess && !b.known) {
    const previous = token;
    const login = cmd === "login" || cmd === "restore";
    const recent = (failures.get(ip) || []).filter((t) => now - t < 6e4);
    requireThat(recent.length < 12, "\u64CD\u4F5C\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
    if (login) {
      recent.push(now);
      failures.set(ip, recent);
    }
    token = commit(() => {
      let u;
      if (login) {
        u = get(s.users, b.id, "\u8D26\u53F7\u6216\u51ED\u636E\u4E0D\u6B63\u786E");
        if (cmd === "restore") {
          requireThat(matches(b.key, u.recovery), "\u8D26\u53F7\u6216\u627E\u56DE\u7801\u4E0D\u6B63\u786E");
          u.password = hashPassword(b.password);
          u.hasPassword = true;
          recovery = newRecovery(u);
          u.guard = false;
          for (const [k, v] of Object.entries(s.sessions)) if (v.user === u.id) delete s.sessions[k];
        } else {
          requireThat(matches(b.password, u.password), "\u8D26\u53F7\u6216\u5BC6\u7801\u4E0D\u6B63\u786E");
          if (u.guard) requireThat(matches(b.key, u.recovery), "\u8BBE\u5907\u9A8C\u8BC1\u9700\u8981\u627E\u56DE\u7801");
        }
        requireThat(!u.disabled, "\u8d26\u53f7\u5df2\u88ab\u7ba1\u7406\u5458\u7981\u7528");
        failures.delete(ip);
      } else {
        u = newPlayer(s, cmd === "signup" ? text(b.name, 16, false) : void 0);
        if (cmd === "signup") {
          u.password = hashPassword(b.password);
          u.hasPassword = true;
          recovery = newRecovery(u);
        }
      }
      if (previous) {
        delete s.sessions[previous];
        for (const k of crowd.keys()) if (k.startsWith(previous + ".")) crowd.delete(k);
      }
      return session(s, u, label);
    }, { scope: (newToken) => ({ users: [s.sessions[newToken]?.user], sessions: [newToken, previous], ...(cmd === "restore" ? { sessionsUser: s.sessions[newToken]?.user, keepSession: newToken } : {}) }) });
    created = true;
    sess = s.sessions[token];
    recordTag({ kind: "auth", actor: sess.user });
    cookie(res, token);
  }
  if (!sess) {
    send(res, { error: "\u8BF7\u91CD\u65B0\u767B\u5F55", auth: true }, 401);
    return;
  }
  const user = get(s.users, sess.user);
  if (user.disabled) {
    send(res, { error: "\u8d26\u53f7\u5df2\u88ab\u7ba1\u7406\u5458\u7981\u7528", auth: true }, 403);
    return;
  }
  sess.seen = now;
  const key = token + "." + tag;
  const client = crowd.get(key) || { id: user.id, room: "", ip, last: now };
  client.last = now;
  if (b.view !== void 0) {
    const view = typeof b.view === "string" && /^\d{6}$/.test(b.view) ? s.rooms[b.view] : void 0;
    client.room = view && listed(s, view, user.id) ? view.id : "";
  }
  crowd.set(key, client);
  if (cmd === "reviews") {
    const result2 = reviewPage(s, user.id, client.room, b.room, b.before, (id) => {
      const row = handGet.get(id);
      return row ? JSON.parse(row.value) : void 0;
    });
    send(res, { ok: true, result: result2 });
    return;
  }
  if (cmd === "history") {
    send(res, { ok: true, result: lookupHistory(user, b) });
    return;
  }
  if (cmd === "details") {
    const r = get(s.rooms, b.room, "\u672A\u627E\u5230\u623F\u95F4");
    requireThat(listed(s, r, user.id) || r.scores[user.id], "\u4F60\u4E0D\u5728\u6B64\u623F\u95F4");
    send(res, { ok: true, result: Object.values(r.scores) });
    return;
  }
  // sync 短路：revision 未变，或自客户端 revision 以来只有与我/当前 view 无关的 commit，
  // 且 view 未切换、距上次全量不足 4 秒（在线/离座/delayHole 看牌等时间驱动变化靠它兜底）。
  // view 切换必须全量：牌桌快照是瘦身版，离桌后不能让大厅停留在截断数据上。
  if (
    cmd === "sync" && !b.full && client.sentView === client.room && client.gen === commitGen &&
    now - (client.lastFull || 0) < 4e3 && typeof b.revision === "number" && b.revision <= s.revision &&
    (b.revision === s.revision ||
      (commitTags.length && b.revision >= commitTags[0].rev - 1 &&
        !commitTags.some((t) => t.rev > b.revision && tagRelevant(t, user, client.room))))
  ) {
    send(res, { ok: true, time: now });
    return;
  }
  let result;
  if (!created && !["boot", "sync"].includes(cmd)) {
    const direct = ["messages", "devices", "findUser", "clubFind"].includes(cmd);
    if (direct) result = command(user, token, client, cmd, b);
    else {
      const nonce = text(b.nonce, 80, false);
      if (!s.recent[user.id]?.includes(nonce)) {
        // 与 command() 的分发顺序一致地给这次 commit 打域标签。俱乐部解散后成员关系
        // 不复存在，预先记下成员名单；移除/退出靠 target/actor + 现存成员判断即可。
        const target = typeof b.id === "string" ? b.id : void 0;
        let domain;
        if (cmd === "create") domain = { kind: "create", actor: user.id, club: b.rules?.club };
        else if (cmd === "favorite" || cmd === "handNote") domain = { kind: "self", actor: user.id };
        else if (cmd.startsWith("club")) {
          const c = s.clubs[b.club];
          domain = {
            kind: "club",
            cmd,
            actor: user.id,
            target,
            club: b.club,
            users: cmd === "clubDelete" && c ? [...c.members] : []
          };
        } else if (b.room) domain = { kind: "room", cmd, actor: user.id, target, room: b.room };
        else domain = { kind: "account", cmd, actor: user.id, target };
        // SCALE1 脏实体超集（commit 后按现状态展开，另含操作前捕获的成员名单）：
        // 房间命令=该房+战绩/座位/房主/操作者/目标用户；俱乐部=该会+全体成员
        // （退出/移除另含俱乐部各房的申请列表）；账号=操作者+目标（profile 另含
        // 其座位/战绩所在各房，dm 另含私聊记录，改密/撤销另清其他会话）。
        const preClubMembers = cmd.startsWith("club") && s.clubs[b.club] ? [...s.clubs[b.club].members] : [];
        const preRoomUsers = b.room && s.rooms[b.room] ? roomUserIds(s.rooms[b.room]) : [];
        result = commit(() => {
          const answer = command(user, token, client, cmd, b);
          const recent = s.recent[user.id] ??= [];
          recent.push(nonce);
          if (recent.length > 120) recent.shift();
          return answer;
        }, { scope: (answer) => {
          const base = { users: [user.id, target], recents: [user.id] };
          if (cmd === "create") return { ...base, rooms: [answer] };
          if (cmd === "favorite" || cmd === "handNote") return base;
          if (cmd.startsWith("club")) {
            const clubId = cmd === "clubNew" ? answer : b.club;
            const members = s.clubs[clubId]?.members || [];
            return {
              ...base,
              clubs: [clubId],
              users: [...base.users, ...preClubMembers, ...members],
              rooms: ["clubLeave", "clubRemove"].includes(cmd)
                ? Object.values(s.rooms).filter((r) => r.rules.club === clubId).map((r) => r.id)
                : []
            };
          }
          if (b.room) return {
            ...base,
            rooms: [b.room],
            users: [...base.users, ...preRoomUsers, ...roomUserIds(s.rooms[b.room])]
          };
          if (cmd === "profile") return {
            ...base,
            rooms: Object.values(s.rooms)
              .filter((r) => !r.closed && (r.scores[user.id] || r.seats.some((x) => x.id === user.id)))
              .map((r) => r.id)
          };
          if (cmd === "dm") return { ...base, messages: [chatKey(user.id, target)] };
          if (cmd === "password" || cmd === "revoke")
            return { ...base, sessionsUser: user.id, keepSession: token };
          return base;
        } });
        recordTag(domain);
      }
    }
  }
  client.sentView = client.room;
  client.gen = commitGen;
  client.lastFull = now;
  if (snapCacheOn) {
    try {
      const stateJson = snapshotJson(user, client);
      let data = '{"ok":true,"state":' + stateJson;
      if (result !== undefined) data += ',"result":' + JSON.stringify(result);
      if (recovery !== undefined) data += ',"recovery":' + JSON.stringify(recovery);
      sendRaw(res, data + "}");
      return;
    } catch (e) {
      snapStats.fallbacks++;
      console.error("[snap-cache] fallback to uncached snapshot", e);
    }
  }
  send(res, { ok: true, state: snapshot(user, client), result, recovery });
}
// ---- Admin backend (/admin.html + POST /admin/api) ----
// Auth: RIVER_ADMIN_TOKEN env var, sent as x-admin-token header, compared in
// constant time. No token configured -> every admin API call is refused.
// Failed attempts are rate-limited per IP. Write actions are audit-logged
// into s.adminAudit (persisted with the app state) and go through commit().
var adminToken = process.env.RIVER_ADMIN_TOKEN || "";
var adminFails = new Map();
function adminAudit(action, target, params) {
  const log = (s.adminAudit ??= []);
  log.unshift({ when: Date.now(), action, target: String(target ?? ""), params: params ?? {} });
  if (log.length > 500) log.length = 500;
}
function adminUserView(u) {
  const online = [...crowd.values()].some((c) => c.id === u.id && Date.now() - c.last < 45e3);
  const debtRooms = Object.values(s.rooms)
    .filter((r) => (r.scores[u.id]?.insuranceDebt || 0) > 0)
    .map((r) => ({ room: r.id, name: r.name, debt: r.scores[u.id].insuranceDebt }));
  return {
    id: u.id, name: u.name, since: u.since, disabled: !!u.disabled,
    insuranceDebt: debtRooms.reduce((sum, x) => sum + x.debt, 0), debtRooms,
    wallet: u.wallet, friends: u.friends?.length || 0,
    phone: u.phone || "", mail: u.mail || "", hasPassword: !!u.password,
    online, ledger: (u.ledger || []).slice(0, 10)
  };
}
function adminRoomView(r) {
  return {
    id: r.id, name: r.name, owner: r.owner, ownerName: s.users[r.owner]?.name || "",
    mode: r.rules.mode, club: r.rules.club || "", seats: r.seats.length,
    started: r.started, closed: r.closed, paused: !!r.paused, stop: !!r.stop,
    no: r.no, totalPot: r.totalPot, created: r.created,
    handActive: !!(r.hand && !r.hand.end), pot: r.hand && !r.hand.end ? r.hand.pot : 0
  };
}
// Insurance admin scan: archived hands (hands.at = hand start time),
// most recent 2000 within the requested range. Flattened per-bet rows
// from insuranceSummary; void bets (street never dealt) are excluded
// from money stats and counted separately.
function insuranceScan(range) {
  const now = Date.now();
  let since = 0;
  if (range === "today") { const d = new Date(); d.setHours(0, 0, 0, 0); since = d.getTime(); }
  else if (range === "7d") since = now - 7 * 864e5;
  const rows = since
    ? db.prepare("SELECT id,room,at,value FROM hands WHERE at>=? ORDER BY at DESC LIMIT 2000").all(since)
    : db.prepare("SELECT id,room,at,value FROM hands ORDER BY at DESC LIMIT 2000").all();
  const bets = [];
  let insuredHands = 0, voidBets = 0;
  for (const row of rows) {
    let h;
    try { h = JSON.parse(row.value); } catch { continue; }
    const sum = h.insuranceSummary || [];
    if (sum.length) insuredHands++;
    const roomName = s.rooms[row.room]?.name || "";
    for (const p of sum) {
      for (const bet of p.bets || []) {
        if (bet.void) { voidBets++; continue; }
        bets.push({
          hand: row.id, room: row.room, roomName, at: row.at,
          id: p.id, name: p.name || s.users[p.id]?.name || "",
          street: bet.street, outs: bet.outs, outCards: bet.outCards || [],
          cover: bet.cover, premium: bet.premium, hit: !!bet.hit,
          dealtCard: bet.dealtCard || null, payout: bet.payout || 0,
          net: bet.net || 0, premiumPaidFrom: bet.premiumPaidFrom || "debt",
          premiumPaidStack: bet.premiumPaidStack || 0,
          premiumDebt: bet.premiumDebt || 0,
          debtRemaining: bet.debtRemaining || 0
        });
      }
    }
  }
  return { scanned: rows.length, insuredHands, voidBets, bets, since };
}
function insuranceDebtTotals() {
  const rooms = Object.values(s.rooms);
  return {
    debt: rooms.reduce((sum, r) => sum + Object.values(r.scores).reduce((n, x) => n + (x.insuranceDebt || 0), 0), 0),
    debtors: rooms.reduce((sum, r) => sum + Object.values(r.scores).filter((x) => (x.insuranceDebt || 0) > 0).length, 0),
    debtRepaid: s.insuranceDebtStats?.repaid || 0,
    debtWrittenOff: s.insuranceDebtStats?.writtenOff || 0
  };
}
function insuranceRoomStates() {
  return Object.values(s.rooms)
    .sort((a, b2) => b2.created - a.created)
    .slice(0, 200)
    .map((r) => ({
      id: r.id, name: r.name, mode: r.rules.mode,
      insurance: !!r.rules.insurance, twice: !!r.rules.twice,
      closed: !!r.closed, paused: !!r.paused,
      ownerName: s.users[r.owner]?.name || ""
    }));
}
async function adminApi(req, res) {
  const ip = req.socket.remoteAddress || "";
  if (!adminToken) {
    send(res, { error: "后台未启用：请在启动服务端前设置环境变量 RIVER_ADMIN_TOKEN 并重启", disabled: true }, 503);
    return;
  }
  const fail = adminFails.get(ip);
  if (fail && fail.until > Date.now()) {
    send(res, { error: "登录失败次数过多，请稍后再试" }, 429);
    return;
  }
  const given = String(req.headers["x-admin-token"] || "");
  const ok = given.length === adminToken.length &&
    timingSafeEqual(Buffer.from(given), Buffer.from(adminToken));
  if (!ok) {
    const rec = fail && Date.now() - fail.first < 6e5 ? fail : { count: 0, first: Date.now(), until: 0 };
    rec.count++;
    if (rec.count >= 5) { rec.until = Date.now() + 5 * 6e4; rec.count = 0; rec.first = Date.now(); }
    adminFails.set(ip, rec);
    send(res, { error: "管理员令牌不正确" }, 401);
    return;
  }
  adminFails.delete(ip);
  requireThat(req.method === "POST" && req.headers["content-type"]?.startsWith("application/json"), "不支持的请求");
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    requireThat(length <= 65536, "内容过长");
    chunks.push(chunk);
  }
  const b = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  const action = text(b.action, 30, false);
  const page = Math.max(0, Math.min(1000, Number.isSafeInteger(b.page) ? b.page : 0));
  const size = Math.max(1, Math.min(100, Number.isSafeInteger(b.size) ? b.size : 50));
  const q = typeof b.q === "string" ? b.q.trim().slice(0, 40) : "";
  let result;
  if (action === "overview") {
    const now = Date.now();
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const todayHands = db.prepare("SELECT COUNT(*) AS n FROM hands WHERE at>=?").get(midnight.getTime()).n;
    const totalHands = db.prepare("SELECT COUNT(*) AS n FROM hands").get().n;
    // Insurance totals scan the most recent 2000 archived hands only.
    const rows = db.prepare("SELECT value FROM hands ORDER BY at DESC LIMIT 2000").all();
    let premium = 0, payout = 0, insuredHands = 0;
    for (const row of rows) {
      try {
        const h = JSON.parse(row.value);
        const sum = h.insuranceSummary || [];
        if (sum.length) insuredHands++;
        for (const row2 of sum) { premium += row2.premium || 0; payout += row2.payout || 0; }
      } catch {}
    }
    const rooms = Object.values(s.rooms);
    result = {
      users: Object.keys(s.users).length,
      online: new Set([...crowd.values()].filter((c) => now - c.last < 45e3).map((c) => c.id)).size,
      clubs: Object.keys(s.clubs).length,
      rooms: rooms.length,
      roomsActive: rooms.filter((r) => !r.closed && r.hand && !r.hand.end).length,
      roomsWaiting: rooms.filter((r) => !r.closed && !r.started).length,
      todayHands, totalHands,
      insurance: {
        scanned: rows.length, insuredHands, premium, payout, systemNet: premium - payout,
        debt: rooms.reduce((sum, r) => sum + Object.values(r.scores).reduce((n, x) => n + (x.insuranceDebt || 0), 0), 0),
        debtors: rooms.reduce((sum, r) => sum + Object.values(r.scores).filter((x) => (x.insuranceDebt || 0) > 0).length, 0),
        debtRepaid: s.insuranceDebtStats?.repaid || 0,
        debtWrittenOff: s.insuranceDebtStats?.writtenOff || 0
      }
    };
  } else if (action === "users") {
    const all = Object.values(s.users)
      .filter((u) => !q || u.id.includes(q) || (u.name || "").includes(q))
      .sort((a, b2) => (b2.since || 0) - (a.since || 0));
    result = { total: all.length, page, size, users: all.slice(page * size, page * size + size).map(adminUserView) };
  } else if (action === "userDisable") {
    const u = get(s.users, b.id, "用户不存在");
    const disabled = !!b.disabled;
    commit(() => {
      u.disabled = disabled;
      if (disabled) for (const [k, v] of Object.entries(s.sessions)) if (v.user === u.id) delete s.sessions[k];
      adminAudit(disabled ? "userDisable" : "userEnable", u.id, { name: u.name });
    }, { scope: { users: [u.id], meta: ["adminAudit"], ...(disabled ? { sessionsUser: u.id } : {}) } });
    recordTag({ kind: "auth", actor: u.id });
    result = adminUserView(u);
  } else if (action === "userWallet") {
    const u = get(s.users, b.id, "用户不存在");
    const coin = text(b.coin, 20, false);
    requireThat(Object.hasOwn(u.wallet, coin), "币种不存在");
    requireThat(Number.isSafeInteger(b.delta) && b.delta !== 0 && Math.abs(b.delta) <= 1e9, "调整数量无效");
    const note = "后台调整" + (typeof b.note === "string" && b.note.trim() ? "：" + b.note.trim().slice(0, 60) : "");
    commit(() => {
      entry(u, coin, b.delta, note);
      adminAudit("userWallet", u.id, { name: u.name, coin, delta: b.delta, note });
    }, { scope: { users: [u.id], meta: ["adminAudit"] } });
    recordTag({ kind: "account", cmd: "profile", actor: u.id });
    result = adminUserView(u);
  } else if (action === "rooms") {
    const all = Object.values(s.rooms)
      .filter((r) => !q || r.id.includes(q) || (r.name || "").includes(q))
      .sort((a, b2) => b2.created - a.created);
    result = { total: all.length, rooms: all.slice(page * size, page * size + size).map(adminRoomView) };
  } else if (action === "roomPause") {
    const r = get(s.rooms, b.id, "房间不存在");
    requireThat(!r.closed, "房间已关闭");
    const now = Date.now();
    commit(() => {
      if (!r.paused) { r.pauseAt = now; r.paused = true; }
      else {
        const diff = now - r.pauseAt;
        if (r.hand?.deadline) r.hand.deadline += diff;
        if (r.deadline) r.deadline += diff;
        if (r.next) r.next += diff;
        if (r.started) r.pausedFor = (r.pausedFor || 0) + diff;
        r.paused = false;
        r.lastAuto = now;
      }
      adminAudit(r.paused ? "roomPause" : "roomResume", r.id, { name: r.name });
    }, { scope: { rooms: [r.id], meta: ["adminAudit"] } });
    recordTag({ kind: "room", cmd: "pause", room: r.id });
    result = adminRoomView(r);
  } else if (action === "roomClose") {
    const r = get(s.rooms, b.id, "房间不存在");
    const now = Date.now();
    commit(() => {
      if (r.paused) {
        const diff = now - r.pauseAt;
        r.paused = false;
        if (r.hand?.deadline) r.hand.deadline += diff;
        if (r.deadline) r.deadline += diff;
        if (r.started) r.pausedFor = (r.pausedFor || 0) + diff;
      }
      closeRoom(s, r, now);
      adminAudit("roomClose", r.id, { name: r.name, stopAfterHand: !!r.stop, closed: !!r.closed });
    }, { scope: () => ({ rooms: [r.id], users: roomUserIds(r), meta: ["adminAudit"] }) });
    recordTag({ kind: "room", cmd: "close", room: r.id });
    result = adminRoomView(r);
  } else if (action === "clubs") {
    const all = Object.values(s.clubs)
      .filter((c) => !q || c.id.includes(q) || (c.name || "").includes(q))
      .sort((a, b2) => (b2.created || 0) - (a.created || 0));
    result = {
      total: all.length,
      clubs: all.slice(page * size, page * size + size).map((c) => ({
        id: c.id, name: c.name, owner: c.owner, ownerName: s.users[c.owner]?.name || "",
        members: c.members.length, admins: c.admins.length, created: c.created,
        rooms: Object.values(s.rooms).filter((r) => r.rules.club === c.id && !r.closed).length
      }))
    };
  } else if (action === "clubMembers") {
    const c = get(s.clubs, b.id, "俱乐部不存在");
    result = {
      id: c.id, name: c.name,
      members: c.members.slice(0, 500).map((id) => ({
        id, name: s.users[id]?.name || "", role: id === c.owner ? "owner" : c.admins.includes(id) ? "admin" : "member",
        disabled: !!s.users[id]?.disabled
      }))
    };
  } else if (action === "hands") {
    const limit = Math.max(1, Math.min(100, Number.isSafeInteger(b.limit) ? b.limit : 50));
    const rows = b.room
      ? db.prepare("SELECT id,room,at,value FROM hands WHERE room=? ORDER BY at DESC LIMIT ?").all(String(b.room).slice(0, 20), limit * 4)
      : db.prepare("SELECT id,room,at,value FROM hands ORDER BY at DESC LIMIT ?").all(limit * 4);
    const list = [];
    for (const row of rows) {
      if (list.length >= limit) break;
      if (q && !row.id.includes(q)) continue;
      let h;
      try { h = JSON.parse(row.value); } catch { continue; }
      if (b.player && !h.players?.some((p) => p.id === b.player || (p.name || "").includes(String(b.player)))) continue;
      list.push({
        id: row.id, room: row.room, at: row.at, mode: h.rules?.mode, pot: h.pot,
        players: (h.players || []).map((p) => ({ id: p.id, name: p.name, bot: !!p.bot })),
        insurance: (h.insuranceSummary || []).map((x) => ({ id: x.id, name: x.name, premium: x.premium, payout: x.payout, net: x.net }))
      });
    }
    result = { hands: list };
  } else if (action === "hand") {
    const row = handGet.get(String(b.id || ""));
    requireThat(row, "手牌不存在");
    const h = JSON.parse(row.value);
    delete h.shoe;
    result = { hand: h };
  } else if (action === "debts") {
    // Insurance premium debts live per room score; list every debtor row,
    // optionally filtered by player id/name or room id/name.
    const rows = [];
    for (const r of Object.values(s.rooms)) {
      for (const [uid, score] of Object.entries(r.scores)) {
        const debt = score.insuranceDebt || 0;
        if (!(debt > 0)) continue;
        const u = s.users[uid];
        const name = u?.name || score.name || "";
        if (q && !uid.includes(q) && !name.includes(q) && !r.id.includes(q) && !(r.name || "").includes(q)) continue;
        rows.push({
          id: uid, name, room: r.id, roomName: r.name, debt,
          since: score.insuranceDebtSince || 0, lastHand: score.lastHand || "",
          net: score.net || 0, disabled: !!u?.disabled, roomClosed: !!r.closed
        });
      }
    }
    rows.sort((a, b2) => b2.debt - a.debt);
    const byPlayer = {};
    for (const row of rows) {
      const agg = byPlayer[row.id] ??= { id: row.id, name: row.name, total: 0, rooms: 0 };
      agg.total += row.debt; agg.rooms++;
    }
    result = {
      total: rows.reduce((sum, x) => sum + x.debt, 0), debtors: Object.keys(byPlayer).length,
      repaid: s.insuranceDebtStats?.repaid || 0,
      writtenOff: s.insuranceDebtStats?.writtenOff || 0,
      rows: rows.slice(0, 500),
      byPlayer: Object.values(byPlayer).sort((a, b2) => b2.total - a.total).slice(0, 500)
    };
  } else if (action === "debtSettle") {
    // Admin clears insurance premium debt for one player in one room.
    // kind=repay: player repaid offline, admin confirms receipt (cash
    // recovery). kind=writeoff: uncollectible, booked as bad debt.
    // Either way score.net is untouched: the premium already counted in
    // the player's net when the debt was incurred, so clearing the debt
    // must not count it again.
    const kind = b.kind === "writeoff" ? "writeoff" : b.kind === "repay" ? "repay" : "";
    requireThat(kind, "处理方式无效");
    const r = get(s.rooms, b.room, "房间不存在");
    const uid = text(b.id, 80, false);
    const score = r.scores[uid];
    requireThat(score, "该玩家在此房间无战绩记录");
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 120) : "";
    requireThat(kind !== "writeoff" || note, "核销必须填写备注（坏账原因）");
    const debtBefore = score.insuranceDebt || 0;
    requireThat(debtBefore > 0, "该玩家在此房间无保险欠款，当前欠款 0");
    requireThat(Number.isSafeInteger(b.amount) && b.amount > 0, "金额无效");
    requireThat(b.amount <= debtBefore, "金额超过当前欠款，当前欠款 " + debtBefore);
    const amount = b.amount;
    commit(() => {
      // Re-check inside commit against the live balance.
      const current = score.insuranceDebt || 0;
      requireThat(amount <= current, "金额超过当前欠款，当前欠款 " + current);
      score.insuranceDebt = current - amount;
      if (!score.insuranceDebt) delete score.insuranceDebtSince;
      const stats = s.insuranceDebtStats ??= { repaid: 0, writtenOff: 0 };
      if (kind === "repay") stats.repaid = (stats.repaid || 0) + amount;
      else stats.writtenOff = (stats.writtenOff || 0) + amount;
      adminAudit(kind === "repay" ? "debtRepay" : "debtWriteoff", uid, {
        name: s.users[uid]?.name || score.name || "", room: r.id, roomName: r.name,
        amount, debtBefore: current, debtAfter: score.insuranceDebt, note
      });
    }, { scope: { rooms: [r.id], meta: ["adminAudit", "insuranceDebtStats"] } });
    recordTag({ kind: "room", cmd: "debtSettle", room: r.id, actor: uid });
    result = {
      id: uid, room: r.id, kind, amount,
      debtBefore, debtAfter: score.insuranceDebt || 0,
      repaid: s.insuranceDebtStats?.repaid || 0,
      writtenOff: s.insuranceDebtStats?.writtenOff || 0
    };
  } else if (action === "insuranceOverview") {
    const range = ["today", "7d", "all"].includes(b.range) ? b.range : "all";
    const scan = insuranceScan(range);
    const premium = scan.bets.reduce((n, x) => n + x.premium, 0);
    const payout = scan.bets.reduce((n, x) => n + x.payout, 0);
    const hits = scan.bets.filter((x) => x.hit).length;
    result = {
      range, scanned: scan.scanned, insuredHands: scan.insuredHands,
      purchases: scan.bets.length, hits,
      hitRate: scan.bets.length ? Math.round(hits / scan.bets.length * 1000) / 10 : 0,
      premium, payout, systemNet: premium - payout, voidBets: scan.voidBets,
      ...insuranceDebtTotals(),
      config: insuranceConfig(),
      defaults: { odds: INSURANCE_ODDS_DEFAULT, cap: INSURANCE_ODDS_CAP_DEFAULT },
      rooms: insuranceRoomStates()
    };
  } else if (action === "insuranceList" || action === "insuranceExport") {
    const range = ["today", "7d", "all"].includes(b.range) ? b.range : "all";
    const scan = insuranceScan(range);
    const hitFilter = b.hit === "hit" ? true : b.hit === "miss" ? false : null;
    const all = scan.bets.filter((x) =>
      (hitFilter === null || x.hit === hitFilter) &&
      (!q || x.hand.includes(q) || x.room.includes(q) || x.roomName.includes(q) ||
        x.id.includes(q) || x.name.includes(q)));
    if (action === "insuranceExport") {
      result = { total: all.length, scanned: scan.scanned, rows: all.slice(0, 5000) };
    } else {
      result = {
        total: all.length, scanned: scan.scanned, page, size,
        rows: all.slice(page * size, page * size + size)
      };
    }
  } else if (action === "insurancePlayers") {
    const range = ["today", "7d", "all"].includes(b.range) ? b.range : "all";
    const scan = insuranceScan(range);
    const byPlayer = {};
    for (const x of scan.bets) {
      const agg = byPlayer[x.id] ??= {
        id: x.id, name: x.name, premium: 0, payout: 0, net: 0,
        purchases: 0, hits: 0, debt: 0
      };
      agg.premium += x.premium; agg.payout += x.payout; agg.net += x.net;
      agg.purchases++; if (x.hit) agg.hits++;
      if (!agg.name) agg.name = x.name;
    }
    // Current debt is live state, independent of the scan range.
    for (const r of Object.values(s.rooms)) {
      for (const [uid, score] of Object.entries(r.scores)) {
        if (!(score.insuranceDebt > 0)) continue;
        const agg = byPlayer[uid] ??= {
          id: uid, name: s.users[uid]?.name || score.name || "",
          premium: 0, payout: 0, net: 0, purchases: 0, hits: 0, debt: 0
        };
        agg.debt += score.insuranceDebt;
      }
    }
    const sortKey = ["premium", "payout", "net", "purchases", "debt"].includes(b.sort) ? b.sort : "premium";
    const all = Object.values(byPlayer)
      .filter((x) => !q || x.id.includes(q) || x.name.includes(q))
      .sort((a, b2) => b2[sortKey] - a[sortKey]);
    result = {
      scanned: scan.scanned, total: all.length, page, size,
      players: all.slice(page * size, page * size + size)
    };
  } else if (action === "insuranceOddsUpdate" || action === "insuranceOddsReset") {
    let odds, cap;
    if (action === "insuranceOddsReset") {
      odds = INSURANCE_ODDS_DEFAULT.slice();
      cap = INSURANCE_ODDS_CAP_DEFAULT;
    } else {
      requireThat(Array.isArray(b.odds) && b.odds.length === 15, "赔率表必须为 15 个数值（1-15 张 outs）");
      odds = b.odds.map((x) => Math.round(Number(x) * 10000) / 10000);
      cap = Math.round(Number(b.cap) * 10000) / 10000;
      requireThat(odds.every((x) => Number.isFinite(x) && x > 0 && x <= 1000), "赔率必须为 0-1000 的正数");
      requireThat(Number.isFinite(cap) && cap > 0 && cap <= 1000, "封顶赔率必须为 0-1000 的正数");
      requireThat(odds.every((x, i) => i === 0 || x <= odds[i - 1]),
        "赔率必须随 outs 张数递减（允许相等）");
      requireThat(cap <= odds[14], "封顶赔率不能高于 15 张 outs 的赔率");
    }
    const before = insuranceConfig();
    commit(() => {
      const cfg = s.insuranceConfig ??= { enabled: true };
      cfg.odds = odds; cfg.cap = cap;
      adminAudit(action, "insurance", {
        before: { odds: before.odds, cap: before.cap }, after: { odds, cap }
      });
    }, { scope: { meta: ["adminAudit", "insuranceConfig"] } });
    result = { config: insuranceConfig() };
  } else if (action === "insuranceToggle") {
    const enabled = !!b.enabled;
    commit(() => {
      const cfg = s.insuranceConfig ??= {};
      cfg.enabled = enabled;
      adminAudit(enabled ? "insuranceEnable" : "insuranceDisable", "insurance", { enabled });
    }, { scope: { meta: ["adminAudit", "insuranceConfig"] } });
    result = { config: insuranceConfig() };
  } else if (action === "audit") {
    result = { audit: (s.adminAudit || []).slice(0, 200) };
  } else {
    requireThat(false, "未知后台操作");
  }
  send(res, { ok: true, result });
}
var mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};
var staticCache = /* @__PURE__ */ new Map();
async function serve(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  const isAdminPage = ["/admin.html", "/insurance.html"].includes((req.url || "").split("?")[0]);
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline';" +
      (isAdminPage ? " script-src 'unsafe-inline';" : "") +
      " img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
  );
  try {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/events") {
      sseEvents(req, res, url); // PERF3：SSE 信号端点（只读，内部自带 try/catch 降级）
      return;
    }
    if (url.pathname === "/admin/api") {
      await adminApi(req, res);
      return;
    }
    if (url.pathname === "/api") {
      await api(req, res);
      return;
    }
    if (url.pathname === "/health") {
      send(res, { ok: true, app: "river-friends", version: "1.1.0", lan: !!lan });
      return;
    }
    const path = resolve(web, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    const stat = path.startsWith(web + sep) && existsSync(path) ? statSync(path) : null;
    if (!stat || !stat.isFile() || !mime[extname(path)]) {
      res.writeHead(404).end();
      return;
    }
    const ext = extname(path);
    res.setHeader("Content-Type", mime[ext]);
    // 带版本号 query（?v= / ?table=）或 assets/ 下的文件内容不变，给长缓存；
    // index.html 等无版本号文件保持 no-cache，保证发版后能拿到新入口。
    const versioned = url.searchParams.has("v") || url.searchParams.has("table");
    res.setHeader(
      "Cache-Control",
      versioned || path.includes(sep + "assets" + sep) ? "public, max-age=31536000, immutable" : "no-cache"
    );
    // 静态文件内存缓存（key 含 mtime+size，文件更新自动失效），文本类资源预压缩一次后复用。
    const key = path + "|" + stat.mtimeMs + "|" + stat.size;
    let entry = staticCache.get(key);
    if (!entry) {
      if (staticCache.size >= 64) staticCache.clear();
      entry = { raw: readFileSync(path), gz: null };
      staticCache.set(key, entry);
    }
    const compressible = [".js", ".css", ".html", ".svg"].includes(ext) && entry.raw.length > 1024;
    if (compressible && String(req.headers["accept-encoding"]).includes("gzip")) {
      if (!entry.gz) entry.gz = gzipSync(entry.raw, { level: 6 });
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Length", entry.gz.length);
      res.end(entry.gz);
    } else {
      res.setHeader("Content-Length", entry.raw.length);
      res.end(entry.raw);
    }
  } catch (e) {
    if (!res.headersSent)
      send(
        res,
        {
          error: e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError) && !e.message.includes("SQLITE") ? e.message : "\u8BF7\u6C42\u683C\u5F0F\u6709\u8BEF"
        },
        400
      );
  }
}
var server = createServer(serve);
var onLan = lan ? createServer(serve) : void 0;
function failed(error) {
  console.error(
    error.code === "EADDRINUSE" ? "\u7AEF\u53E3\u5DF2\u88AB\u5360\u7528\u3002\u8BF7\u5148\u5173\u95ED\u65E7\u7684\u6E38\u620F\u7A97\u53E3\uFF0C\u6216\u5728\u539F\u7A97\u53E3\u7EE7\u7EED\u4F7F\u7528\u3002" : "\u542F\u52A8\u5931\u8D25 \xB7 " + error.message
  );
  process.exitCode = 1;
  shutdown();
}
server.on("error", failed);
onLan?.on("error", failed);
server.listen(port, host, () => {
  console.log("\u6CB3\u7554\u724C\u53CB \xB7 http://" + host + ":" + port);
  if (onLan) onLan.listen(port, lan, () => console.log("\u540C\u4E00\u5C40\u57DF\u7F51\u7684\u724C\u53CB\u53EF\u6253\u5F00 " + inviteOrigin));
});
function shutdown() {
  try {
    sseShutdown(); // PERF3：关所有 SSE 连接与定时器
  } catch {}
  server.close();
  onLan?.close();
  clearInterval(beat);
  clearInterval(checkpointTimer);
  try {
    // 正常关机全量写一遍：兜底 scope 漏圈与 checkpoint 未轮到的实体。
    if (legacyMode) flushSave();
    else {
      db.exec("BEGIN IMMEDIATE");
      try { writeAllEntities(null); db.exec("COMMIT"); }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    }
  } catch (e) {
    console.error(e);
  }
  db.close();
  process.exit(process.exitCode || 0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
