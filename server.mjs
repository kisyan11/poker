// server/index.ts
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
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
    const pending = alive.filter((p) => p.stack === 0 && !p.bot).map((p) => p.id);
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
function offerInsurance(h, at) {
  const board = h.boards[0];
  if (board.length !== 4 || !h.rules.insurance || h.insuredAsked || h.rules.twice) return false;
  const alive = h.players.filter((p) => !p.folded);
  const v = variant(h.rules);
  if (alive.length === 2) {
    h.insuredAsked = true;
    const sorted = alive.slice().sort((a2, b2) => best(b2.hole, board, v).value - best(a2.hole, board, v).value);
    const [a, b] = sorted;
    if (best(a.hole, board, v).value > best(b.hole, board, v).value) {
      const seen = [...a.hole, ...b.hole, ...board];
      const unseen = deck(v).filter((c) => !seen.includes(c));
      const outs = unseen.filter(
        (c) => best(a.hole, [...board, c], v).value < best(b.hole, [...board, c], v).value
      ).length;
      const cover = Math.min(a.spent, b.spent);
      const premium = Math.ceil(cover * outs / unseen.length * 1.03);
      if (outs && cover > premium) {
        h.insuranceOffer = { id: a.id, premium, cover, outs, unknown: unseen.length };
        h.deadline = at + 15e3;
        h.turn = a.id;
        return true;
      }
    }
  }
  return false;
}
function insure(h, id, buy, at = Date.now()) {
  const o = h.insuranceOffer;
  requireThat(o && o.id === id, "\u672A\u53D1\u8D77\u4FDD\u9669\u9009\u62E9");
  if (buy) h.insured = { id, cover: o.cover, premium: o.premium };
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
  requireThat(total(h.players.map((p) => p.start)) === total(h.players.map((p) => p.stack)), "\u5206\u6C60\u4E0D\u5E73\u8861");
  if (h.insured) {
    const { id, cover, premium } = h.insured;
    const p = h.players.find((p2) => p2.id === id);
    const delta = (p.won ? 0 : cover) - premium;
    p.stack += delta;
    p.bonus += delta;
    record(h, p, "insurance", delta, at);
  }
}
function autoMove(h, at = Date.now()) {
  if (h.insuranceOffer) {
    insure(h, h.turn, false, at);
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
        if (key === "back" || key === "felt") int(b[key], 0, 3);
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
    chat: chat.filter((m) => !s2.users[id].blocks.includes(m.from.id)),
    next,
    deadline,
    stop,
    pool,
    note,
    level,
    admin,
    opened: !!hand && !hand.end,
    insurance: hand?.insuranceOffer,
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
  p.stack += amount;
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
    handPlayer.stack += amount;
    handPlayer.start += amount;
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
    if (p) score.returned = (score.returned || 0) + p.stack + score.reserve;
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
    if (h.insuranceOffer.id === p.id) insure(h, p.id, false, now);
    else {
      delete h.insuranceOffer;
      h.turn = "";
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
    if (!h.runout.pending.length) startRunout(h, true, now);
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
const DEAL_DELAY_MS = 3000;
function revealUntil(h) {
  return h.end ? h.end + DEAL_DELAY_MS + (h.revealPause || 0) : 0;
}
function schedule(r, at = Date.now()) {
  if (!r.closed && !r.stop && !r.paused && (!r.hand || r.hand.end) && !r.next && (r.started || r.rules.autoStart) && ready(r))
    r.next = at + (r.started ? DEAL_DELAY_MS : FIRST_DEAL_MS);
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
      if (seat) seat.stack += amt;
    }
    r.note = "\u672A\u6536\u53D6\u7684\u8611\u83C7\u6C60\u5DF2\u9000\u56DE";
    r.pool = 0;
    r.poolFrom = {};
  }
  for (const score of Object.values(r.scores)) {
    const p = seatOf(r, score.id);
    if (p) p.stack += score.reserve;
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
    if (seat) seat.stack = p.stack;
    score.hands++;
    score.lastHand = h.id;
    const deposit = h.paid?.[p.id] || 0;
    p.start += deposit;
    p.bonus -= deposit;
    score.net += p.stack - p.start;
    if (p.won) score.won++;
    if (h.moves.some(
      (m) => m.id === p.id && m.street === 0 && ["bet", "call", "raise", "allin"].includes(m.kind)
    ))
      score.vpip++;
    if (!p.bot && s2.users[p.id] && r.rules.activity) {
      score.active++;
      entry(s2.users[p.id], "points", 1, "\u6D3B\u8DC3\u5EA6 \xB7 " + r.id);
    }
    if (!seat) {
      // 本手进行中站起：结算后的剩余筹码（含未跟注退款）退回。
      score.returned = (score.returned || 0) + p.stack + score.reserve;
      score.reserve = 0;
      score.fish = 0;
      continue;
    }
    if (seat.leaving) { detach(r, p.id); continue; }
    // 本手进行中登记的补码，本手结束后入账，下一手生效。
    if (seat.pendingBuy) {
      seat.stack += seat.pendingBuy;
      score.buy += seat.pendingBuy;
      seat.topUpSeq = (seat.topUpSeq || 0) + 1;
      seat.topUpAmount = seat.pendingBuy;
      seat.pendingBuy = 0;
    }
    if (r.rules.mode === "sng" && p.stack <= 0) {
      score.rank = h.players.length - bust.indexOf(p);
      seat.out = true;
    } else if ((seat.bot || r.rules.autoTop) && seat.stack < r.rules.minBuy && r.rules.mode !== "sng") {
      const n = Math.min(r.rules.minBuy - seat.stack, r.rules.cap ? r.rules.cap - score.buy : Infinity);
      if (n > 0) {
        seat.stack += n;
        score.buy += n;
      }
    } else if (r.rules.autoTop && r.rules.mode !== "sng" && seat.stack > r.rules.minBuy * 2) {
      score.returned = (score.returned || 0) + seat.stack - r.rules.minBuy * 2;
      seat.stack = r.rules.minBuy * 2;
    }
  }
  for (const seat of r.seats) if (seat.pendingBuy) {
    const score = r.scores[seat.id];
    seat.stack += seat.pendingBuy;
    score.buy += seat.pendingBuy;
    seat.topUpSeq = (seat.topUpSeq || 0) + 1;
    seat.topUpAmount = seat.pendingBuy;
    seat.pendingBuy = 0;
  }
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
  else r.next = ready(r) ? now + DEAL_DELAY_MS : 0;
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
      if (!accepted)
        notify(s2.users[r.owner], "\u724C\u5C40", "\u5E26\u5165\u7533\u8BF7", u.name + " \u7533\u8BF7\u5E26\u5165 " + b.amount, "room/" + r.id);
      schedule(r, now);
      return accepted;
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
      else if (cmd === "insure") insure(h, id, !!b.buy, now);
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
  "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS app (id INTEGER PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS hands (id TEXT PRIMARY KEY, room TEXT NOT NULL, at INTEGER, value TEXT NOT NULL); CREATE INDEX IF NOT EXISTS h_at ON hands(at); CREATE INDEX IF NOT EXISTS h_room ON hands(room)"
);
var insert = db.prepare("INSERT OR REPLACE INTO app (id,value) VALUES (1,?)");
var handPut = db.prepare("INSERT OR REPLACE INTO hands (id,room,at,value) VALUES(?,?,?,?)");
var handGet = db.prepare("SELECT value FROM hands WHERE id=?");
// Keep unsupported rooms on disk, outside live play, listings and seat checks.
let inactiveRooms = {};
function load() {
  const state = JSON.parse(db.prepare("SELECT value FROM app WHERE id=1").get()?.value || "null") || fresh();
  inactiveRooms = {};
  for (const [id, room] of Object.entries(state.rooms)) {
    if (!modes.includes(room.rules.mode)) {
      inactiveRooms[id] = room;
      delete state.rooms[id];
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
function save() {
  s.revision++;
  insert.run(JSON.stringify({ ...s, rooms: { ...inactiveRooms, ...s.rooms } }));
}
function commit(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    save();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    s = load();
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
      });
    } catch (e) {
      console.error(e);
    }
  }
}, 50);
beat.unref();
function snapshot(u, client) {
  const id = u.id;
  const home = Object.values(s.rooms).filter((r2) => listed(s, r2, id) || r2.scores[id]).sort((a, b) => b.created - a.created);
  const rooms = home.map((r2) => infoRoom(s, r2, id, crowd));
  const clubs = Object.values(s.clubs).filter((c) => c.members.includes(id)).map((c) => {
    const admin = c.owner === id || c.admins.includes(id);
    return {
      ...c,
      requests: admin ? c.requests : [],
      blocked: admin ? c.blocked : [],
      email: admin ? c.email : "",
      messages: c.messages.filter((m) => !u.blocks.includes(m.from.id))
    };
  });
  const visible2 = /* @__PURE__ */ new Set([
    ...u.friends,
    ...u.requests,
    ...u.blocks,
    ...Object.keys(u.notes),
    ...clubs.flatMap((c) => [...c.members, ...c.requests, ...c.blocked]),
    ...rooms.map((r2) => r2.owner)
  ]);
  const r = s.rooms[client.room];
  if (r && listed(s, r, id)) for (const p of r.seats) visible2.add(p.id);
  const people = [...visible2].filter((p) => p !== id && Object.hasOwn(s.users, p)).map((p) => profile(s.users[p]));
  return {
    me: publicMe(u),
    inviteOrigin,
    revision: s.revision,
    rooms,
    clubs,
    people,
    table: r && listed(s, r, id) ? table(s, r, id, crowd) : void 0,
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
  const data = JSON.stringify(obj);
  res.statusCode = code2;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (data.length > 8e3 && String(res.req.headers["accept-encoding"]).includes("gzip")) {
    res.setHeader("Content-Encoding", "gzip");
    res.end(gzipSync(data, { level: 2 }));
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
    if (token)
      commit(() => {
        delete s.sessions[token];
        for (const k of crowd.keys()) if (k.startsWith(token + ".")) crowd.delete(k);
      });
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
    });
    created = true;
    sess = s.sessions[token];
    cookie(res, token);
  }
  if (!sess) {
    send(res, { error: "\u8BF7\u91CD\u65B0\u767B\u5F55", auth: true }, 401);
    return;
  }
  const user = get(s.users, sess.user);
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
  if (cmd === "sync" && b.revision === s.revision && !b.full) {
    send(res, { ok: true, time: now });
    return;
  }
  let result;
  if (!created && !["boot", "sync"].includes(cmd)) {
    const direct = ["messages", "devices", "findUser", "clubFind"].includes(cmd);
    if (direct) result = command(user, token, client, cmd, b);
    else {
      const nonce = text(b.nonce, 80, false);
      if (!s.recent[user.id]?.includes(nonce))
        result = commit(() => {
          const answer = command(user, token, client, cmd, b);
          const recent = s.recent[user.id] ??= [];
          recent.push(nonce);
          if (recent.length > 120) recent.shift();
          return answer;
        });
    }
  }
  send(res, { ok: true, state: snapshot(user, client), result, recovery });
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
async function serve(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
  );
  try {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/api") {
      await api(req, res);
      return;
    }
    if (url.pathname === "/health") {
      send(res, { ok: true, app: "river-friends", version: "1.1.0", lan: !!lan });
      return;
    }
    const path = resolve(web, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!path.startsWith(web + sep) || !existsSync(path) || !statSync(path).isFile() || !mime[extname(path)]) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Type", mime[extname(path)]);
    res.setHeader(
      "Cache-Control",
      path.includes(sep + "assets" + sep) ? "public, max-age=31536000, immutable" : "no-cache"
    );
    res.end(readFileSync(path));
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
  server.close();
  onLan?.close();
  clearInterval(beat);
  db.close();
  process.exit(process.exitCode || 0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
