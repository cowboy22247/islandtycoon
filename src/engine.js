// 規則引擎：純狀態機。state 可直接 JSON 序列化（之後連線同步用）。
// 用法：createGame() → legalActions(state) → applyAction(state, action) 回傳事件陣列（給動畫用）。
import { cleanName, QUESTS, QUIZ, BOARD, CARDS, CONFIG, GROUP_SQUARES, STATIONS, ITEMS, ITEM_IDS, GODS, GOD_IDS, NEWS, NEWS_IDS, FORK, STOCKS, RING, MINIS, nextSq, prevSq } from './data.js?v=427';

const N = BOARD.length;

function rand(state) {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shuffled(state, n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand(state) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────── 道具卡 ─────────
const ITEM_TOTAL = ITEM_IDS.reduce((a, id) => a + ITEMS[id].weight, 0);
/* 玩法關掉就用不出去的卡不發：沒神明→送神符、沒股票→財經名嘴（第 383 輪）、沒目的地→導航卡（12/22 做新手局時發現） */
const deadItem = (state, id) => (id === 'sendgod' && !state.godsOn) || (id === 'pundit' && !state.stocksOn) || (id === 'gps' && !state.goalOn);
function drawItem(state) {
  // 不發的卡，總比重也要扣掉，不然多出來的機率會全部落到第一張卡上
  let r = rand(state) * (ITEM_TOTAL - ['sendgod', 'pundit', 'gps'].reduce((a, id) => a + (deadItem(state, id) ? ITEMS[id].weight : 0), 0));
  for (const id of ITEM_IDS) {
    if (deadItem(state, id)) continue;
    r -= ITEMS[id].weight;
    if (r < 0) return id;
  }
  return ITEM_IDS[0];
}
function giveItem(state, pi, ev, how, fixed = null) { /* fixed：第 320 輪籤詩指定送哪張卡 */
  const p = state.players[pi];
  if (p.bankrupt || p.hand.length >= CONFIG.handMax) return;
  const id = fixed && ITEMS[fixed] ? fixed : drawItem(state);
  p.hand.push(id);
  ev.push({ t: 'gain', p: pi, card: id, how });
}
export const buyoutCost = (sq) => Math.round((BOARD[sq].price * CONFIG.buyoutMult) / 10) * 10;
// 兩個動作是不是同一個（連線時用來驗證客人送來的動作）
export const sameAction = (x, a) => !!a && x.type === a.type && x.sq === a.sq && x.card === a.card && x.target === a.target && x.n === a.n && x.stock === a.stock; /* 第 383 輪：財經名嘴的 stock 也要比對（不然亂填的股票編號會被當成合法） */

// ───────── 神明與新聞 ─────────
const GOD_TOTAL = GOD_IDS.reduce((a, id) => a + GODS[id].weight, 0);
const godOf = (state, pi) => (state.players[pi].god ? state.players[pi].god.id : null);
function possess(state, pi, id, ev, extra = {}) {
  state.players[pi].god = { id, left: GODS[id].turns };
  ev.push({ t: 'god', p: pi, id, ...extra });
}
// 棋盤上冒出一位新神明（不會出現在有人站的格子、起點）
function spawnGod(state, ev) {
  if (!state.godsOn || state.gods.length >= CONFIG.godMax || rand(state) >= CONFIG.godSpawn) return;
  const free = [];
  for (let sq = 1; sq < N; sq++) {
    if (state.gods.some((g) => g.sq === sq) || state.players.some((p) => !p.bankrupt && p.pos === sq)) continue;
    free.push(sq);
  }
  if (!free.length) return;
  const sq = free[Math.floor(rand(state) * free.length)];
  let r = rand(state) * GOD_TOTAL, id = GOD_IDS[0];
  for (const g of GOD_IDS) { r -= GODS[g].weight; if (r < 0) { id = g; break; } }
  state.gods.push({ sq, id });
  ev.push({ t: 'godSpawn', sq, id });
}
// 直接扣錢給銀行：有多少扣多少，不會因此破產
function drain(state, pi, amt, ev, why) {
  const p = state.players[pi];
  amt = Math.min(p.cash, amt);
  if (amt <= 0) return;
  p.cash -= amt; state.ledger -= amt;
  ev.push({ t: 'pay', p: pi, to: null, amt, why });
}
// ───────── 目的地與貧窮神 ─────────
// 沿著環島路線（不走山路）往前走到目的地要幾步
export function goalDist(from, goal) {
  let sq = from, n = 0;
  while (sq !== goal && n < N * 2) { sq = nextSq(sq); n++; }
  return n;
}
function pickGoal(state, ev, from) {
  const pool = [];
  for (let sq = 1; sq < RING; sq++) {
    if (BOARD[sq].type === 'prop' && sq !== state.goal && goalDist(from, sq) >= CONFIG.goalMinDist) pool.push(sq);
  }
  state.goal = pool[Math.floor(rand(state) * pool.length)];
  ev.push({ t: 'goal', sq: state.goal });
}
// 走過的格子裡有目的地：領獎金，貧窮神找上離目的地最遠的人，再換下一個目的地
function checkGoal(state, pi, path, ev) {
  if (!state.goalOn || !path.includes(state.goal) || state.players[pi].bankrupt) return;
  const sq = state.goal;
  ev.push({ t: 'arrive', p: pi, sq });
  fromBank(state, pi, CONFIG.goalPrize + (skillOf(state, pi) === 'bear' ? CONFIG.skill.goal : 0), ev, `搶先抵達「${BOARD[sq].name}」`); // 阿熊（旅行熊）多領
  let far = -1, best = -1;
  state.players.forEach((q, i) => {
    if (i === pi || q.bankrupt) return;
    const d = goalDist(q.pos, sq);
    if (d > best) { best = d; far = i; }
  });
  if (far >= 0) { const from = state.poor; state.poor = far; ev.push({ t: 'poor', p: far, from: from >= 0 && from !== far ? from : null }); }
  pickGoal(state, ev, state.players[pi].pos);
}
// 貧窮神跟著的人從別人身邊走過：甩給路上遇到的第一個人
function passPoor(state, pi, path, ev) {
  if (state.poor !== pi) return;
  for (const sq of path) {
    const to = state.players.findIndex((q, i) => i !== pi && !q.bankrupt && q.pos === sq);
    if (to >= 0) { state.poor = to; ev.push({ t: 'poor', p: to, from: pi, pass: true }); return; }
  }
}
/* 第 282 輪：新聞「懸賞第一名」——目前總資產最多的人（同樣多看座位順序；沒人就 -1） */
export function wantedLead(state) {
  let lead = -1, best = -Infinity;
  state.players.forEach((q, i) => { if (q.bankrupt) return; const w = netWorth(state, i); if (w > best) { best = w; lead = i; } });
  return lead;
}
/* 走路經過或停在第一名那格：第一名付懸賞（有多少付多少，不會欠債），每人每則新聞限領一次，隊友不算 */
function bounty(state, pi, path, ev) {
  const n = state.news;
  if (!n || n.id !== 'wanted' || (n.got || []).includes(pi)) return;
  const lead = wantedLead(state);
  if (lead < 0 || lead === pi || sameTeam(state, pi, lead) || !path.includes(state.players[lead].pos)) return;
  const L = state.players[lead], amt = Math.max(0, Math.min(L.cash, CONFIG.wanted));
  (n.got || (n.got = [])).push(pi);
  ev.push({ t: 'wanted', p: pi, lead, amt });
  if (amt > 0) { L.cash -= amt; state.players[pi].cash += amt; ev.push({ t: 'pay', p: lead, to: pi, amt, why: '懸賞第一名' }); }
}
// 貧窮神每回合搗蛋一次
function poorAct(state, pi, ev) {
  const p = state.players[pi];
  if (godOf(state, pi) === 'mazu') { ev.push({ t: 'poorAct', p: pi, kind: 'blocked' }); return; }
  const r = rand(state);
  const built = [];
  for (let sq = 0; sq < N; sq++) if (state.owner[sq] === pi && state.level[sq] > 0) built.push(sq);
  if (r < 0.15) ev.push({ t: 'poorAct', p: pi, kind: 'nap' }); // 睡過頭，今天沒事
  else if (r < 0.4 && p.hand.length) { // 弄丟一張道具卡
    const card = p.hand.splice(Math.floor(rand(state) * p.hand.length), 1)[0];
    ev.push({ t: 'poorAct', p: pi, kind: 'card', card });
  } else if (r < 0.6 && built.length) { // 把一棟建築賤賣掉（只拿回四分之一）
    const sq = built[Math.floor(rand(state) * built.length)];
    state.level[sq]--;
    ev.push({ t: 'poorAct', p: pi, kind: 'sell', sq });
    ev.push({ t: 'sell', p: pi, sq, level: state.level[sq] });
    fromBank(state, pi, Math.round(BOARD[sq].cost / 40) * 10, ev, `貧窮神賤賣 ${BOARD[sq].name}`);
  } else { // 亂花你的錢：現金的一成，最少 50、最多 200
    const amt = Math.max(50, Math.min(200, Math.floor(p.cash / 100) * 10));
    ev.push({ t: 'poorAct', p: pi, kind: 'eat' });
    drain(state, pi, amt, ev, '貧窮神亂花錢');
  }
}

// ───────── 回合間小遊戲 ─────────
const MINI_IDS = Object.keys(MINIS);
const miniPending = (state) => (state.mini ? state.mini.scores.map((x, i) => (x == null ? i : -1)).filter((i) => i >= 0) : []);
// easy＝簡單電腦：分數範圍壓低，真人比較贏得了
const botScore = (state, game, easy) => {
  let [lo, hi] = MINIS[game].bot;
  if (easy) { lo *= 0.6; hi *= 0.8; }
  return Math.round(lo + rand(state) * (hi - lo));
};
// 每跑完 miniEvery 輪開一場。電腦的分數當場決定；有真人就停在 mini 階段等他們交分數（回傳 true）
function startMini(state, ev) {
  if (!state.minisOn || (state.round - 1) % (state.miniEvery || CONFIG.miniEvery)) return false;
  // 加油包：小遊戲開始前，總資產最後一名（至少兩個人還活著、不是並列、而且低於平均的 CONFIG.cheerBelow 倍）拿一張道具卡
  const alive = state.players.map((_, i) => i).filter((i) => !state.players[i].bankrupt);
  if (alive.length >= 2) {
    const w = alive.map((i) => netWorth(state, i)), low = Math.min(...w);
    const avg = w.reduce((x, y) => x + y, 0) / w.length;
    if (w.filter((x) => x === low).length === 1 && low < avg * CONFIG.cheerBelow) { // 落後平均夠多才發，不然每場都發會讓大家都不容易破產
      const pi = alive[w.indexOf(low)];
      ev.push({ t: 'cheer', p: pi });
      giveItem(state, pi, ev, 'cheer');
    }
  }
  if (!state.miniBag.length) { // 只從沒被關掉的小遊戲裡洗（舊存檔沒有 miniOff 就是全部）
    const off = Array.isArray(state.miniOff) ? state.miniOff : [];
    let pool = MINI_IDS.map((_, i) => i).filter((i) => !off.includes(MINI_IDS[i]));
    if (!pool.length) pool = MINI_IDS.map((_, i) => i);
    state.miniBag = shuffled(state, pool.length).map((k) => pool[k]);
  }
  const game = MINI_IDS[state.miniBag.pop()];
  state.mini = {
    game, seed: Math.floor(rand(state) * 1e9), n: ++state.miniCount,
    // 破產的人變幽靈，照樣參加（拿不到獎金，但幽靈拿第一會對領先者作祟）
    scores: state.players.map((p) => (p.bot ? botScore(state, game, p.easy) : null)),
  };
  state.mini.big = state.mini.n % CONFIG.miniBigEvery === 0; // 大獎場：每第幾場獎金加倍
  ev.push({ t: 'mini', game, n: state.mini.n, big: state.mini.big, prize: miniPrizeOf(state) });
  if (miniPending(state).length) { state.phase = 'mini'; return true; }
  endMini(state, ev);
  return false;
}
// 結算：第一名領獎金，墊底的被貧窮神纏上；同分用亂數排
// 這一場小遊戲的獎金（大獎場加倍）
const miniPrizeOf = (state) => (state.mini && state.mini.big ? CONFIG.miniPrize * 2 : CONFIG.miniPrize);
function endMini(state, ev) {
  const { game, scores } = state.mini;
  const prize = miniPrizeOf(state);
  // 同分：真人排在電腦前面（不然真人會覺得被電腦陰了），再同分才用抽的
  const rank = scores.map((score, p) => ({ p, score, bot: state.players[p].bot ? 1 : 0, tie: rand(state) })).filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.bot - b.bot || a.tie - b.tie)
    .map(({ p, score }) => (state.players[p].bankrupt ? { p, score, ghost: true } : { p, score }));
  state.mini = null;
  const alive = rank.filter((r) => !r.ghost);
  ev.push({ t: 'miniEnd', game, rank, prize });
  if (!alive.length) return;
  const last = alive[alive.length - 1].p;
  fromBank(state, alive[0].p, prize, ev, prize > CONFIG.miniPrize ? '大獎場第一名' : '小遊戲第一名'); // 獎金給活著的人裡的第一名
  if (skillOf(state, alive[0].p) === 'magpie') fromBank(state, alive[0].p, CONFIG.skill.mini, ev, '藍鵲特長：小遊戲第一名'); /* 藍鵲愛熱鬧：小遊戲拿第一多領 */
  if (rank[0].ghost) {
    const g = state.players[rank[0].p];
    if (!g.revived) { // 第一次：浴火重生，帶一筆錢回到起點重新出發（每人一局限一次）
      g.revived = true; g.bankrupt = false; g.pos = 0; g.jail = 0; g.god = null; g.slow = 0; g.stay = 0; g.pine = false; g.bike = false;
      g.turns = Math.max(g.turns, ...alive.map((r) => state.players[r.p].turns)); // 回合數對齊其他人：破產那段沒算回合，不對齊的話遊戲會等他追上、別人被迫多打
      ev.push({ t: 'revive', p: rank[0].p });
      fromBank(state, rank[0].p, CONFIG.reviveCash, ev, '浴火重生');
    } else { // 已經復活過：總資產最高的人被作祟，繳錢給銀行
      const leader = alive.map((r) => r.p).sort((a, b) => netWorth(state, b) - netWorth(state, a))[0];
      ev.push({ t: 'haunt', p: rank[0].p, to: leader });
      drain(state, leader, CONFIG.ghostHaunt, ev, '幽靈作祟');
    }
  }
  if (state.goalOn && state.poor !== last) {
    const from = state.poor;
    state.poor = last;
    ev.push({ t: 'poor', p: last, from: from >= 0 ? from : null, mini: true });
  }
}
// 交分數。auto＝斷線或逾時，照電腦的水準給分
function applyMini(state, a) {
  if (state.phase !== 'mini' || !miniPending(state).includes(a.p)) throw new Error(`不合法的動作：${JSON.stringify(a)}（階段 ${state.phase}）`);
  const game = state.mini.game, ev = [];
  const score = a.auto || !Number.isFinite(a.score) ? botScore(state, game) : Math.max(0, Math.min(MINIS[game].max, Math.round(a.score)));
  state.mini.scores[a.p] = score;
  ev.push({ t: 'miniScore', p: a.p, score, game });
  if (!miniPending(state).length) { endMini(state, ev); beginTurn(state, ev); }
  return ev;
}

// 大風吹（新聞、道具卡共用）：放颱風假以外的人一起搬到「下一位」的位置，像換位卡一樣不結算格子
export function windMovers(state) { return state.players.map((_, i) => i).filter((i) => !state.players[i].bankrupt && !state.players[i].jail); }
function windRotate(state, ev) {
  const mv = windMovers(state);
  const old = mv.map((i) => state.players[i].pos);
  mv.forEach((i, k) => { const to = old[(k + 1) % mv.length]; if (to !== old[k]) ev.push({ t: 'jump', p: i, from: old[k], to }); state.players[i].pos = to; });
}
/* 骰子對決（道具卡、籤詩「狹路相逢」共用）：兩人各擲一顆，大的向小的拿錢（有多少給多少，不會因此破產）；平手不算 */
function duelRoll(state, pi, target, ev) {
  const d1 = 1 + Math.floor(rand(state) * 6), d2 = 1 + Math.floor(rand(state) * 6);
  const win = d1 > d2 ? pi : d2 > d1 ? target : -1, lose = win === pi ? target : pi;
  const amt = win < 0 ? 0 : Math.max(0, Math.min(state.players[lose].cash, CONFIG.duelAmount));
  ev.push({ t: 'duel', p: pi, target, d1, d2, win, amt });
  if (amt > 0) { state.players[lose].cash -= amt; state.players[win].cash += amt; ev.push({ t: 'pay', p: lose, to: win, amt, why: '骰子對決' }); }
}
function startNews(state, ev) {
  const pool = NEWS_IDS.filter((id) => id !== state.lastNews && (id !== 'parade' || state.godsOn) && (!NEWS[id].season || (NEWS[id].season === 'xmas' && state.xmas))); /* 季節新聞（聖誕老公公、跨年煙火）只有開局時是 12 月才會抽到 */
  let id = pool[Math.floor(rand(state) * pool.length)];
  if (state.testNews) { id = state.testNews; state.testNews = null; } // 測試用：指定下一則新聞
  const alive = state.players.map((_, i) => i).filter((i) => !state.players[i].bankrupt);
  const e = { t: 'news', id };
  state.lastNews = id;
  if (NEWS[id].rounds) {
    state.news = { id, left: NEWS[id].rounds };
    if (id === 'fest') { const gs = Object.keys(GROUP_SQUARES); e.group = state.news.group = gs[Math.floor(rand(state) * gs.length)]; }
  }
  if (!NEWS[id].rounds) state.stockNews = id; // 當場生效的新聞，下一輪開盤才反映在股價上
  ev.push(e);
  const why = `新聞：${NEWS[id].name}`;
  if (id === 'cash') alive.forEach((i) => fromBank(state, i, 150, ev, why));
  else if (id === 'tax') {
    const rich = alive.slice().sort((a, b) => state.players[b].cash - state.players[a].cash)[0];
    drain(state, rich, Math.floor(state.players[rich].cash / 100) * 10, ev, why);
  } else if (id === 'storm') {
    for (const i of alive) {
      let lv = 0;
      for (let sq = 0; sq < N; sq++) if (state.owner[sq] === i) lv += state.level[sq];
      drain(state, i, lv * 30, ev, why);
    }
  } else if (id === 'bonus') {
    for (const i of alive) {
      const n = state.owner.filter((o) => o === i).length;
      if (n) fromBank(state, i, n * CONFIG.newsBonus, ev, why);
    }
  } else if (id === 'landtax') {
    for (const i of alive) drain(state, i, state.owner.filter((o) => o === i).length * CONFIG.newsLandTax, ev, why);
  } else if (id === 'points') alive.forEach((i) => giveItem(state, i, ev, 'news'));
  else if (id === 'lucky') fromBank(state, alive[Math.floor(rand(state) * alive.length)], 300, ev, why);
  else if (id === 'rain') alive.forEach((i) => fromBank(state, i, 30 * (1 + Math.floor(rand(state) * 6)), ev, why));
  else if (id === 'power') {
    for (const i of alive) {
      let lv = 0;
      for (let sq = 0; sq < N; sq++) if (state.owner[sq] === i) lv += state.level[sq];
      drain(state, i, lv * 25, ev, why);
    }
  }
  else if (id === 'fireworks') alive.forEach((i) => fromBank(state, i, 101, ev, why)); /* 第 278 輪：跨年煙火，每人 $101 */
  else if (id === 'santa') alive.forEach((i) => { if (state.players[i].hand.length < CONFIG.handMax) giveItem(state, i, ev, 'santa'); else fromBank(state, i, 50, ev, why); });
  else if (id === 'gift' && alive.length > 1) { // 先每人抽好要送的卡，再一起傳給下一位（手上沒卡的人只收不送）
    const out = alive.map((i) => { const h = state.players[i].hand; return h.length ? h.splice(Math.floor(rand(state) * h.length), 1)[0] : null; });
    alive.forEach((i, k) => {
      const card = out[k]; if (!card) return;
      const to = alive[(k + 1) % alive.length];
      state.players[to].hand.push(card);
      ev.push({ t: 'gain', p: to, card, how: 'gift', from: i });
    });
  }
  else if (id === 'jackup') state.jackpot = Math.min(CONFIG.jackpotMax, jackpotOf(state) + 500); // 頭獎是銀行出的錢，現在只是把數字調高，不動任何人的現金
  else if (id === 'vote') { // 地最多的人（同樣多就看座位順序）請客；沒人有地就沒事
    const lands = (i) => state.owner.filter((o) => o === i).length;
    const host = alive.slice().sort((a, b) => lands(b) - lands(a))[0];
    if (host != null && lands(host) > 0) {
      const h = state.players[host];
      for (const i of alive) {
        if (i === host) continue;
        const amt = Math.min(h.cash, 50);
        if (amt <= 0) break;
        h.cash -= amt; state.players[i].cash += amt;
        ev.push({ t: 'pay', p: host, to: i, amt, why });
      }
    }
  }
  else if (id === 'wind') windRotate(state, ev);
  else if (id === 'parade') { /* 第 374 輪：媽祖遶境：身上是壞神的通通請走（好神留著），每人領平安紅包 */
    alive.forEach((i) => { const q = state.players[i]; if (q.god && !GODS[q.god.id].good) { ev.push({ t: 'godLeave', p: i, id: q.god.id, parade: true }); q.god = null; } });
    if (state.poor >= 0) { ev.push({ t: 'poorLeave', p: state.poor }); state.poor = -1; } /* 第 375 輪：連貧窮神也請走，等下一次有人到目的地（或小遊戲墊底）再出現 */
    alive.forEach((i) => fromBank(state, i, CONFIG.paradeGift, ev, why));
  }
  else if (id === 'champs') { /* 第 291 輪：中華隊奪冠，全台歡慶 */
    alive.forEach((i) => fromBank(state, i, 100, ev, why));
    const low = alive.slice().sort((a, b) => netWorth(state, a) - netWorth(state, b))[0];
    if (low !== undefined) fromBank(state, low, 100, ev, `${why}，看得最激動`);
  }
  else if (id === 'help') {
    const poorest = alive.slice().sort((a, b) => netWorth(state, a) - netWorth(state, b))[0];
    fromBank(state, poorest, CONFIG.newsHelp, ev, why);
  }
  else if (id === 'recycle') { /* 第 314 輪：資源回收日，每人 $50，蓋最多層樓的人（只有一個）再 $50 */
    alive.forEach((i) => fromBank(state, i, 50, ev, why));
    const lv = alive.map((i) => { let n = 0; for (let sq = 0; sq < N; sq++) if (state.owner[sq] === i) n += state.level[sq]; return n; });
    const top = Math.max(0, ...lv);
    if (top > 0 && lv.filter((x) => x === top).length === 1) fromBank(state, alive[lv.indexOf(top)], 50, ev, `${why}，工地回收最多`);
  }
  else if (id === 'bbq') { /* 第 327 輪：巷口烤肉，地最多的人（只有一個）當主人，其他人付 $30，不夠就給身上全部（不會欠錢） */
    const lands = alive.map((i) => state.owner.filter((o) => o === i).length);
    const top = Math.max(0, ...lands);
    if (top > 0 && lands.filter((x) => x === top).length === 1) {
      const host = alive[lands.indexOf(top)];
      for (const i of alive) {
        if (i === host || sameTeam(state, i, host)) continue;
        const amt = Math.min(state.players[i].cash, 30);
        if (amt > 0) pay(state, i, host, amt, ev, `${why}，給主人肉錢`);
      }
    }
  }
}
// 股市：每一輪開始漲跌一次。隨機漲跌＋離 100 太遠會被拉回來＋這一輪的新聞影響
function stockTick(state, ev) {
  if (!state.stocksOn) return;
  const nw = state.news ? state.news.id : state.stockNews;
  const from = state.stocks.map((x) => x.price);
  state.stocks.forEach((x, i) => {
    const pct = (rand(state) * 2 - 1) * CONFIG.stockSwing + (CONFIG.stockBase - x.price) * 0.1 + (STOCKS[i].news[nw] || 0) + (state.pundit === i ? CONFIG.punditPump : 0); /* 第 383 輪：財經名嘴喊的那檔多漲 */
    x.prev = x.price;
    x.price = Math.max(CONFIG.stockMin, Math.min(CONFIG.stockMax, Math.round((x.price * (1 + pct / 100)) / 5) * 5));
    x.hist = [...(Array.isArray(x.hist) ? x.hist : [x.prev]), x.price].slice(-8); /* 第 336 輪：最近 8 次開盤價（給股市走勢小圖）；舊存檔沒有就從上一次價錢開始記 */
  });
  state.stockNews = null;
  const pundit = Number.isInteger(state.pundit) ? state.pundit : null;
  state.pundit = null;
  ev.push({ t: 'stock', from, to: state.stocks.map((x) => x.price), pundit });
}
const stockValue = (state, pi) => (state.stocksOn ? state.players[pi].shares.reduce((a, n, i) => a + n * state.stocks[i].price, 0) : 0);
function newRound(state, ev) {
  state.round++;
  { // 每輪開始報一下目前誰領先（給紀錄列看排名變化）
    const alive = state.players.map((_, i) => i).filter((i) => !state.players[i].bankrupt);
    if (alive.length) {
      const lead = alive.reduce((a, b) => (netWorth(state, b) > netWorth(state, a) ? b : a));
      ev.push({ t: 'round', n: state.round, lead, worth: netWorth(state, lead), prevLead: Number.isInteger(state.lastLead) ? state.lastLead : null }); /* prevLead＝上一輪報的領先者（超車公告用；舊存檔沒有就是 null） */
      state.lastLead = lead;
    }
  }
  stockTick(state, ev);
  if (!state.newsOn) return;
  if (state.news && --state.news.left <= 0) { ev.push({ t: 'newsEnd', id: state.news.id }); state.news = null; }
  if (--state.newsIn <= 0) {
    state.newsIn = CONFIG.newsEvery;
    if (state.news) { ev.push({ t: 'newsEnd', id: state.news.id }); state.news = null; }
    startNews(state, ev);
  }
}
// 角色特長：state.skillsOn 開著時，回傳這位玩家的角色代號（西瓜君薪水多、割包買地便宜、肉包收租多、BOBO 付租少、水豚蓋房便宜）
const skillOf = (state, pi) => (state.skillsOn && pi != null && state.players[pi] ? state.players[pi].char : null);
export const salaryOf = (state, pi) => CONFIG.salary + (state.news && state.news.id === 'raise' ? CONFIG.raiseBonus : 0) + (skillOf(state, pi) === 'xigua' ? CONFIG.skill.salary : 0);
// 買地、升級實際要付多少（土地公半價、建材降價七折；兩個不疊加，免得蓋了再拆能賺錢）
// 折扣都不疊加（土地公半價再打折的話，買了抵押、蓋了再拆會倒賺）
export const buyPrice = (state, pi, sq) => {
  const b = godOf(state, pi) === 'tudigong' ? BOARD[sq].price / 2 : skillOf(state, pi) === 'guabao' ? Math.round(BOARD[sq].price * CONFIG.skill.buy) : BOARD[sq].price;
  return state.news && state.news.id === 'cool' ? Math.round(b * 0.8) : b; /* 第 363 輪：新聞「房市降溫」買地打八折 */
};
export const buildCost = (state, pi, sq) => Math.round(BOARD[sq].cost * (godOf(state, pi) === 'tudigong' ? 0.5 : state.news && state.news.id === 'build' ? 0.7 : skillOf(state, pi) === 'capy' ? CONFIG.skill.build : 1));

export function createGame({ players, seed = Date.now() | 0, short = false, maxRounds = short ? CONFIG.short.rounds : CONFIG.maxRounds, seatBonus = (short ? CONFIG.short.seatBonus : CONFIG.seatBonus)[players.length] || 0, startCards = CONFIG.startCards, gods = true, news = true, fork = true, stocks = true, goal = true, minis = true, slowBuild = false, skills = false, quests = false, teams = false, miniOff = [], easySet = false, xmas = false, rich = false }) {
  if (players.length < 2 || players.length > 4) throw new Error('玩家要 2–4 人');
  /* 組隊（座位 1＋4 對 2＋3）時，各座位補償不一樣會讓兩隊加起來不相等：改回每晚一位加一樣多，兩隊合計才相同 */
  if (teams && players.length === 4 && Array.isArray(seatBonus)) seatBonus = CONFIG.teamSeatBonus;
  const state = {
    rng: seed | 0,
    xmas: !!xmas, /* 12 月開的局：新聞多一則聖誕老公公 */
    maxRounds,
    players: players.map((p, i) => ({
      name: cleanName(p.name) || '玩家', char: p.char, bot: !!p.bot, easy: !!(p.bot && p.easy), // easy＝簡單電腦（見 bot.js）
      cash: CONFIG.startCash + (rich ? CONFIG.richCash : 0) + (Array.isArray(seatBonus) ? Math.max(0, Number(seatBonus[i]) || 0) : i * seatBonus), pos: 0, jail: 0, charms: 0, bankrupt: false, turns: 0, /* 補償可以是「每晚一位加多少」或每個座位各自的數字 */
      hand: [], slow: 0, stay: 0, freeRent: false, boost: false, shield: false, reverse: false,
      god: null, // 附身的神明 { id, left }
      shares: STOCKS.map(() => 0), // 每家公司持有幾張股票
    })),
    stocksOn: stocks,
    stocks: [],      // 每家公司的股價 { price, prev }
    stockNews: null, // 剛發生、還沒反映在股價上的即時新聞
    pundit: null,    /* 第 383 輪：財經名嘴喊了哪一檔（下一輪開盤多漲，開完清掉） */
    trades: 0,       // 這回合買賣過幾次股票
    godsOn: gods, newsOn: news, forkOn: fork,
    skillsOn: !!skills, // 角色特長（見 skillOf）
    teams: teams && players.length === 4 ? [0, 1, 1, 0] : null, // 組隊模式：0＝紅隊、1＝藍隊
    setsSeen: [], nearSeen: [], // 誰集滿過哪一組、誰被提醒過「差一塊」（見 checkSets）
    questsOn: !!quests, quests: players.map(() => null), // 個人任務 { id, done }（見 checkQuests）
    slowBuild: !!slowBuild, builtNow: [], // 慢慢蓋：每塊地一回合只能升一級；builtNow＝這回合已經升過的地
    goalOn: goal,
    goal: null,      // 現在的目的地（格子編號）
    poor: -1,        // 貧窮神跟著哪位玩家，-1＝還沒出現
    stats: players.map(() => newStat()), // 頒獎用的統計，見 tally()
    minisOn: minis,
    miniEvery: short ? CONFIG.short.miniEvery : CONFIG.miniEvery, // 每跑完幾輪一場小遊戲
    mini: null,      // 進行中的小遊戲 { game, seed, n, scores }；scores：null＝還沒交、-1＝破產不參加
    miniOff: Array.isArray(miniOff) ? miniOff.filter((id) => MINI_IDS.includes(id)).slice(0, MINI_IDS.length - 1) : [], // 玩家關掉的小遊戲（至少留一款）
    easySet: !!easySet, // 玩法設定「簡單集滿」
    rich: !!rich, /* 第 311 輪：玩法設定「富翁開局」 */
    miniBag: [], miniCount: 0, // 還沒輪到的小遊戲（四款輪完再洗一次）、已經玩過幾場
    walk: null,     // 走到岔路口停下來等選方向時，還剩幾步 { left }
    gods: [],        // 棋盤上等人的神明 { sq, id }
    news: null,      // 進行中的新聞 { id, left, group? }
    newsIn: CONFIG.newsFirst - 1, lastNews: null,
    round: 1,
    blocks: [],      // 放了路障的格子
    cardUsed: false, // 這回合用過道具卡了（一回合一張）
    shop: null,      // 便利商店這次賣的三張卡
    owner: Array(N).fill(-1),
    level: Array(N).fill(0),
    mort: Array(N).fill(false),
    decks: {},
    cur: 0,
    phase: 'roll', // roll | buy | debt | manage | mini | over
    doubles: 0,
    rollAgain: false,
    debt: null, // { owed, to }  to = 債主玩家編號，null = 銀行
    lastDice: null,
    winner: null,
    ledger: 0, // 銀行淨發出的錢，用來驗證金流守恆
    testDice: null,
  };
  state.ledger = state.players.reduce((a, p) => a + p.cash, 0);
  state.decks.fortune = shuffled(state, CARDS.fortune.length);
  state.decks.gift = shuffled(state, CARDS.gift.length);
  if (!gods) for (const k of ['fortune', 'gift']) state.decks[k] = state.decks[k].filter((i) => !CARDS[k][i].god); /* 第 287 輪：請神明的籤詩／紅包，沒開神明就拿掉（洗完才拿，亂數順序不變） */
  if (stocks) state.stocks = STOCKS.map(() => { const price = 80 + Math.floor(rand(state) * 9) * 5; return { price, prev: price }; });
  for (let k = 0; k < startCards; k++) state.players.forEach((_, i) => giveItem(state, i, [], 'deal'));
  if (goal) pickGoal(state, [], 0);
  if (quests) { // 每人抽一個不重複的任務；關掉目的地或小遊戲時，相關的任務不會出現
    const pool = Object.keys(QUESTS).filter((id) => (id !== 'goals' || goal) && (id !== 'minis' || minis) && (id !== 'blessed' || gods) && (id !== 'trades' || stocks)); /* 第 319 輪：關掉神明不抽拜拜達人；第 349 輪：沒開股票不抽小股東 */
    const order = shuffled(state, pool.length);
    state.players.forEach((_, i) => { state.quests[i] = { id: pool[order[i % pool.length]], done: false }; });
  }
  return state;
}

// ───────── 查詢 ─────────
export const isOwnable = (sq) => BOARD[sq].type === 'prop' || BOARD[sq].type === 'station';

export function ownsGroup(state, pi, group) {
  const sqs = GROUP_SQUARES[group];
  if (state.easySet && sqs.length >= 3) return sqs.filter((s) => state.owner[s] === pi).length >= sqs.length - 1; // 簡單集滿：3 塊的組拿 2 塊就算
  return sqs.every((s) => state.owner[s] === pi);
}

// 最後一輪了嗎（state.round 從 1 開始數；短局、標準局都適用）
export const isFinalRound = (state) => state.phase !== 'over' && state.round >= state.maxRounds && CONFIG.finalMult > 1;
export function rentOf(state, sq) {
  const s = BOARD[sq];
  const o = state.owner[sq];
  if (o < 0 || state.mort[sq]) return 0;
  const nw = state.news ? state.news.id : null;
  if (nw === 'dark') return 0;
  let m = state.players[o].boost ? 2 : 1;
  if (skillOf(state, o) === 'roubao') m *= CONFIG.skill.rentGet;
  if (isFinalRound(state)) m *= CONFIG.finalMult; // 最後衝刺：最後一輪過路費加成
  if (godOf(state, o) === 'huye') m *= 1.5;
  if (nw === 'tour') m *= 1.5;
  if (nw === 'qixi') m *= 0.8; /* 第 347 輪：七夕情人節，過路費打八折 */
  if (s.type === 'station') {
    const n = STATIONS.filter((x) => state.owner[x] === o).length;
    return Math.round(CONFIG.stationRent[n - 1] * m * (nw === 'oil' ? 2 : 1));
  }
  const lv = state.level[sq];
  const base = lv > 0 ? s.rent * CONFIG.levelMult[lv - 1] : s.rent;
  if (nw === 'fest' && state.news.group === s.group) m *= 2;
  return Math.round((ownsGroup(state, o, s.group) ? base * CONFIG.setMult : base) * m);
}

// 某位玩家停在這格「實際要付」的過路費：rentOf 是牌價，這裡再算上付錢的人身上的窮神（多五成）和 BOBO 的特長（少一成）。
// 落地扣款、電腦估價、畫面顯示都用這個，三邊才會一致
// 組隊模式（4 人局）：座位 1、4 一隊（紅），座位 2、3 一隊（藍）——後手補償加起來兩隊一樣多
export const teamOf = (state, i) => (state.teams ? state.teams[i] : null);
export const sameTeam = (state, a, b) => a !== b && state.teams != null && state.teams[a] === state.teams[b];
// 隊伍總資產（破產的人算 0）
/* 第 278 輪：誰算贏了這局。組隊時贏的那一隊兩個人都算（結算畫面的感想、名次表要用；之前只看個人第一名，贏隊的隊友會講輸家台詞） */
export const wonGame = (state, i) => (state.teams && state.winTeam != null ? state.teams[i] === state.winTeam : i === state.winner);
export const teamWorth = (state, t) => state.players.reduce((s, p, i) => s + (state.teams[i] === t && !p.bankrupt ? netWorth(state, i) : 0), 0);
export function rentFor(state, sq, pi) {
  if (sameTeam(state, state.owner[sq], pi)) return 0; // 隊友的地不用付過路費
  let r = rentOf(state, sq);
  if (r > 0 && godOf(state, pi) === 'qiong') r = Math.round(r * 1.5);
  if (r > 0 && godOf(state, pi) === 'guan') r = Math.round(r * 0.5); /* 第 300 輪：關聖帝君附身，付的過路費打五折 */
  if (r > 0 && skillOf(state, pi) === 'bobo') r = Math.round(r * CONFIG.skill.rentPay);
  return r;
}

/* 第 289 輪：結算畫面的「📰 環島日報」頭條。從這一局最有戲的一件事寫一句大標＋一句副標；nm(i) 把玩家編號換成名字（畫面用 pname、複製成績用純文字）。
   沒結束回傳 null。kind：comeback 大逆轉／chase 後來居上／close 險勝／jackpot 頭獎／bust 提早破產／rent 最痛過路費／spot 金雞母／crush 輾壓／win 一般 */
export function headlineOf(state, nm) {
  if (!state || state.phase !== 'over' || !Number.isInteger(state.winner) || !state.players[state.winner]) return null;
  const w = state.winner, h = state.high || {}, ok = (i) => Number.isInteger(i) && !!state.players[i], $n = (v) => `$${Math.round(Number(v) || 0)}`;
  const team = !!state.teams && state.winTeam != null, tname = (t) => (t ? '藍隊' : '紅隊');
  const worth = state.players.map((p, i) => (p.bankrupt ? -1 : netWorth(state, i)));
  const rivals = state.players.map((_, i) => i).filter((i) => i !== w && worth[i] >= 0 && (!team || state.teams[i] !== state.winTeam)).sort((a, b) => worth[b] - worth[a]);
  const two = rivals[0], R = state.maxRounds || CONFIG.maxRounds;
  const won = team ? `${tname(state.winTeam)}拿下環島大亨（MVP ${nm(w)}）` : `${nm(w)} 以總資產 ${$n(worth[w])} 拿下環島大亨`;
  const final = ok(two) ? `終場 ${nm(w)} ${$n(worth[w])}、第二 ${nm(two)} ${$n(worth[two])}` : `${nm(w)} 終場總資產 ${$n(worth[w])}`;
  const c = [{ kind: 'win', score: 0, title: team ? `${tname(state.winTeam)}贏了！` : `${nm(w)} 成為環島大亨`, sub: team ? won : final }];
  const hist = state.hist;
  if (!team && Array.isArray(hist) && hist.length >= 4 && Array.isArray(hist[Math.floor(hist.length / 2)])) { /* 跟精彩時刻同一套算法：打到一半時排第幾 */
    const mid = hist[Math.floor(hist.length / 2)], place = mid.filter((v) => v > mid[w]).length + 1;
    if (place >= 3) c.push({ kind: 'comeback', score: 70 + place * 8, title: `大逆轉！${nm(w)} 半場還排第 ${place}，終場封王`, sub: final });
    else if (place === 2) c.push({ kind: 'chase', score: 35, title: `後來居上！${nm(w)} 下半場超車奪冠`, sub: final }); /* 半場第 2 很常見，排在最痛過路費、金雞母後面 */
  }
  if (!team && ok(two) && worth[w] > 0) {
    const gap = worth[w] - worth[two];
    if (gap <= worth[w] * 0.05) c.push({ kind: 'close', score: 85, title: `只差 ${$n(gap)}！${nm(w)} 險勝 ${nm(two)}`, sub: final });
    else if (worth[two] > 0 && worth[w] >= worth[two] * 2) c.push({ kind: 'crush', score: 40, title: `一路輾壓！${nm(w)} 總資產是第二名的 ${(worth[w] / worth[two]).toFixed(1)} 倍`, sub: final });
  }
  if (h.jackpot && ok(h.jackpot.p) && h.jackpot.amt >= 1000) c.push({ kind: 'jackpot', score: 75 + Math.min(20, h.jackpot.amt / 200), title: `頭獎開出來了！${nm(h.jackpot.p)} 第 ${h.jackpot.round | 0} 輪彩券抱走 ${$n(h.jackpot.amt)}`, sub: won });
  if (h.bust && ok(h.bust.p) && h.bust.round <= R / 2) c.push({ kind: 'bust', score: 72, title: `${nm(h.bust.p)} 第 ${h.bust.round | 0} 輪就破產，環島之旅提早下車`, sub: won });
  if (h.rent && ok(h.rent.p) && ok(h.rent.to) && h.rent.amt >= 600) c.push({ kind: 'rent', score: 55 + Math.min(25, h.rent.amt / 80), title: `一次付掉 ${$n(h.rent.amt)}！${nm(h.rent.p)} 在「${h.rent.where}」付給 ${nm(h.rent.to)} 最痛過路費`, sub: won });
  if (h.spot && typeof h.spot === 'object') {
    const top = Object.entries(h.spot).map(([k, v]) => [k, Number(v) || 0]).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 1200) { const sq = BOARD.findIndex((s) => s.name === top[0] && s.price), o = sq >= 0 ? state.owner[sq] : -1; c.push({ kind: 'spot', score: 50, title: `「${top[0]}」變金雞母，整局收了 ${$n(top[1])} 過路費${ok(o) ? `（地主 ${nm(o)}）` : ''}`, sub: won }); }
  }
  const pick = c.sort((a, b) => b.score - a.score)[0];
  return { kind: pick.kind, title: pick.title, sub: pick.sub };
}

export function netWorth(state, pi) {
  let v = state.players[pi].cash + stockValue(state, pi);
  for (let sq = 0; sq < N; sq++) {
    if (state.owner[sq] !== pi) continue;
    const s = BOARD[sq];
    v += state.mort[sq] ? s.price / 2 : s.price;
    if (s.type === 'prop') v += state.level[sq] * s.cost;
  }
  return v;
}

function liquidation(state, pi) {
  let v = state.players[pi].cash + stockValue(state, pi);
  for (let sq = 0; sq < N; sq++) {
    if (state.owner[sq] !== pi) continue;
    const s = BOARD[sq];
    if (s.type === 'prop') v += (state.level[sq] * s.cost) / 2;
    if (!state.mort[sq]) v += s.price / 2;
  }
  return v;
}

// 自己的地就能蓋（不用集滿）；集滿同色的好處是整組過路費加倍
function canBuild(state, pi, sq) {
  const s = BOARD[sq];
  if (s.type !== 'prop' || state.owner[sq] !== pi || state.mort[sq]) return false;
  if (godOf(state, pi) === 'lan') return false; // 懶惰鬼附身：不能蓋房子
  if (state.slowBuild && state.builtNow && state.builtNow.includes(sq)) return false; // 「慢慢蓋」：這塊地這回合已經升過一級
  return state.level[sq] < 3 && state.players[pi].cash >= buildCost(state, pi, sq);
}
function canSell(state, pi, sq) {
  return BOARD[sq].type === 'prop' && state.owner[sq] === pi && state.level[sq] > 0;
}
function canMortgage(state, pi, sq) {
  return isOwnable(sq) && state.owner[sq] === pi && !state.mort[sq] && state.level[sq] === 0;
}
export const unmortgageCost = (sq) => Math.round(BOARD[sq].price * 0.55);
function canUnmortgage(state, pi, sq) {
  return isOwnable(sq) && state.owner[sq] === pi && state.mort[sq] &&
    state.players[pi].cash >= unmortgageCost(sq);
}

// 現在能用哪些道具卡、對誰用
function cardActions(state, pi) {
  const out = [];
  if (state.cardUsed || (state.phase !== 'roll' && state.phase !== 'manage')) return out;
  const p = state.players[pi], P = state.players;
  const others = P.map((_, i) => i).filter((i) => i !== pi && !P[i].bankrupt);
  const canMove = state.phase === 'roll' && !p.jail;
  for (const id of new Set(p.hand)) {
    const add = (extra = {}) => out.push({ type: 'card', card: id, ...extra });
    switch (id) {
      case 'dice': if (canMove && !p.stay && !p.slow) for (let n = 3; n <= 11; n++) add({ n }); break;
      case 'fly': if (canMove) for (const sq of STATIONS) if (sq !== p.pos) add({ sq }); break;
      case 'gps': if (canMove && state.goalOn && state.goal != null && state.goal !== p.pos) add(); break; // 導航卡：直接到目的地
      case 'agent': if (canMove && BOARD.some((s, sq) => s.type === 'prop' && state.owner[sq] < 0 && sq !== p.pos)) add(); break; /* 第 361 輪：房仲帶看卡，要有沒人買的地 */
      case 'turtle': for (const t of others) if (!P[t].slow) add({ target: t }); break;
      case 'stay': for (const t of [pi, ...others]) if (!P[t].stay && !P[t].jail) add({ target: t }); break;
      case 'block': for (let sq = 0; sq < N; sq++) if (sq !== p.pos && !state.blocks.includes(sq)) add({ sq }); break;
      case 'demolish': for (let sq = 0; sq < N; sq++) if (state.owner[sq] >= 0 && state.owner[sq] !== pi && state.level[sq] > 0) add({ sq }); break;
      case 'upgrade': for (let sq = 0; sq < N; sq++) if (BOARD[sq].type === 'prop' && state.owner[sq] === pi && !state.mort[sq] && state.level[sq] < 3 && !(state.slowBuild && state.builtNow && state.builtNow.includes(sq))) add({ sq }); break; // 慢慢蓋：升級卡也算這回合升過一級
      case 'swap': if (!p.jail) for (const t of others) if (!P[t].jail && P[t].pos !== p.pos) add({ target: t }); break;
      case 'wind': if (canMove && windMovers(state).some((i) => P[i].pos !== p.pos)) add(); break; /* 至少有一個能動的人站在別格才有意義 */
      case 'free': if (!p.freeRent) add(); break;
      case 'double': if (!p.boost) add(); break;
      case 'shield': if (!p.shield) add(); break;
      case 'steal': for (const t of others) if (P[t].hand.length) add({ target: t }); break;
      case 'rob': for (const t of others) if (P[t].cash > 0) add({ target: t }); break;
      case 'duel': for (const t of others) add({ target: t }); break;
      case 'exchange': for (const t of others) if (P[t].hand.length + p.hand.length - 1 > 0) add({ target: t }); break; /* 第 284 輪：交換禮物：兩邊（扣掉這張）都沒卡就是空卡 */
      case 'typhoon': for (const t of others) if (!P[t].jail) add({ target: t }); break;
      case 'buyout': {
        const sq = p.pos, o = state.owner[sq];
        if (isOwnable(sq) && o >= 0 && o !== pi && !state.level[sq] && !state.mort[sq] && p.cash >= buyoutCost(sq)) add();
        break;
      }
      case 'subsidy': add(); break;
      case 'skylamp': add(); break; /* 第 331 輪：天燈卡 */
      case 'raffle': add(); break; /* 第 372 輪：尾牙抽獎 */
      case 'pundit': if (state.stocksOn && !Number.isInteger(state.pundit)) state.stocks.forEach((_, k) => add({ stock: k })); break; /* 第 383 輪：財經名嘴，一輪只能一個人喊 */
      case 'pine': if (!p.pine) add(); break;
      case 'lucky': if (!p.lucky) add(); break;
      case 'bike': if (!p.bike) add(); break; /* 第 317 輪：YouBike 卡 */
      case 'reverse': if (canMove && !p.reverse && godOf(state, pi) !== 'mosin') add(); break; /* 第 299 輪：倒車卡；魔神仔附身本來就往回走 */
      case 'peek': add(); break;
      case 'scratch': add(); break;
      case 'sendgod': if (p.god) for (const t of others) add({ target: t }); break;
      case 'aa': for (const t of others) if (P[t].cash - p.cash >= 2) add({ target: t }); break; // 至少差 $2 才分得出錢，不然是空卡 // 對方現金比你多才有意義
      case 'audit': for (const t of others) if (P[t].cash >= 100) add({ target: t }); break;
      case 'pull': if (!p.jail) for (const t of others) if (!P[t].jail && P[t].pos !== p.pos) add({ target: t }); break;
      case 'bag': if (p.hand.length - 1 < CONFIG.handMax) add(); break; // 用掉福袋後至少要有一格空位
    }
  }
  return out;
}

export function legalActions(state) {
  if (state.phase === 'over') return [];
  if (state.phase === 'mini') return miniPending(state).map((p) => ({ type: 'mini', p })); // 還沒交分數的人各一個（分數另外帶）
  const pi = state.cur;
  const p = state.players[pi];
  const acts = [];
  const manage = (raiseOnly) => {
    for (let sq = 0; sq < N; sq++) {
      if (state.owner[sq] !== pi) continue;
      if (!raiseOnly && canBuild(state, pi, sq)) acts.push({ type: 'build', sq });
      if (canSell(state, pi, sq)) acts.push({ type: 'sell', sq });
      if (canMortgage(state, pi, sq)) acts.push({ type: 'mortgage', sq });
      if (!raiseOnly && canUnmortgage(state, pi, sq)) acts.push({ type: 'unmortgage', sq });
    }
  };
  // 股票：自己回合裡可以買賣（每回合有次數上限）；欠債時只能賣，不算次數
  const trade = (sellOnly) => {
    if (!state.stocksOn || (!sellOnly && state.trades >= CONFIG.stockTrades)) return;
    state.stocks.forEach((x, i) => {
      if (!sellOnly && p.cash >= x.price && p.shares[i] < CONFIG.stockHold) acts.push({ type: 'stockBuy', n: i });
      if (p.shares[i] > 0) acts.push({ type: 'stockSell', n: i });
    });
  };
  if (state.phase === 'buy') {
    if (p.cash >= buyPrice(state, pi, p.pos)) acts.push({ type: 'buy' });
    acts.push({ type: 'pass' });
  } else if (state.phase === 'shop') {
    if (p.hand.length < CONFIG.handMax) for (const id of state.shop) if (p.cash >= shopPrice(state, id)) acts.push({ type: 'shopBuy', card: id });
    acts.push({ type: 'pass' });
  } else if (state.phase === 'fork') {
    acts.push({ type: 'fork', n: 1 }, { type: 'fork', n: 0 });
  } else if (state.phase === 'lotto') {
    if (p.cash >= CONFIG.lottoPrice) acts.push({ type: 'lotto' });
    acts.push({ type: 'pass' });
  } else if (state.phase === 'quiz') {
    acts.push({ type: 'answer', n: 0 }, { type: 'answer', n: 1 }, { type: 'answer', n: 2 }); /* n：畫面上第幾個選項 */
  } else if (state.phase === 'game') {
    acts.push({ type: 'guess', n: 1 }, { type: 'guess', n: 0 }, { type: 'guess', n: 2 }, { type: 'pass' }); // n：1 猜大、0 猜小、2 猜同點
  } else if (state.phase === 'debt') {
    manage(true);
    trade(true);
    acts.push({ type: 'bankrupt' });
  } else if (state.phase === 'roll') {
    if (p.jail) {
      if (p.charms > 0) acts.push({ type: 'useCharm' });
      if (p.cash >= CONFIG.jailFee) acts.push({ type: 'payJail' });
      acts.push({ type: 'wait' });
    } else acts.push({ type: 'roll' });
    manage(false);
    trade(false);
    acts.push(...cardActions(state, pi));
  } else if (state.phase === 'manage') {
    acts.push({ type: 'endTurn' });
    manage(false);
    trade(false);
    acts.push(...cardActions(state, pi));
  }
  return acts;
}

// ───────── 金流（全部經過這三個函式，ledger 才守恆）─────────
function fromBank(state, pi, amt, ev, why) {
  state.players[pi].cash += amt;
  state.ledger += amt;
  ev.push({ t: 'money', p: pi, amt, why });
}
// 付錢給銀行或玩家；錢不夠就進入欠債階段。回傳 true 表示付清。
function pay(state, pi, to, amt, ev, why) {
  const p = state.players[pi];
  const paid = Math.min(p.cash, amt);
  p.cash -= paid;
  if (to == null) state.ledger -= paid;
  else state.players[to].cash += paid;
  ev.push({ t: 'pay', p: pi, to, amt, paid, why }); // amt＝應付、paid＝當下真的付出去的
  if (paid === amt) return true;
  state.debt = { owed: amt - paid, to, why }; // why 留著：之後還清時，統計才知道這筆是過路費
  state.phase = 'debt';
  if (liquidation(state, pi) < state.debt.owed) goBankrupt(state, pi, ev);
  return false;
}

function goBankrupt(state, pi, ev) {
  const p = state.players[pi];
  const to = state.debt ? state.debt.to : null;
  const sv = stockValue(state, pi); // 股票照市價賣掉
  if (sv > 0) { p.cash += sv; state.ledger += sv; }
  if (state.stocksOn) p.shares = p.shares.map(() => 0);
  for (let sq = 0; sq < N; sq++) {
    if (state.owner[sq] !== pi) continue;
    const s = BOARD[sq];
    if (s.type === 'prop' && state.level[sq] > 0) {
      const v = (state.level[sq] * s.cost) / 2;
      p.cash += v; state.ledger += v; state.level[sq] = 0;
    }
    if (to == null) { state.owner[sq] = -1; state.mort[sq] = false; }
    else state.owner[sq] = to;
  }
  if (to == null) state.ledger -= p.cash;
  else state.players[to].cash += p.cash;
  p.cash = 0; p.charms = 0; p.bankrupt = true; p.jail = 0;
  p.hand = []; p.slow = 0; p.stay = 0; p.freeRent = false; p.boost = false; p.shield = false; p.pine = false; p.lucky = false; p.reverse = false; p.bike = false; p.god = null;
  state.debt = null;
  if (state.poor === pi) state.poor = -1; // 貧窮神跟著走了，等下一次有人到目的地再出現
  ev.push({ t: 'bankrupt', p: pi, to });
}

// ───────── 移動與落點 ─────────
function sendToJail(state, pi, ev) {
  const p = state.players[pi];
  if (pi === state.cur) { state.rollAgain = false; state.doubles = 0; } // 被別人的颱風卡吹走時，不影響正在走的人
  if (godOf(state, pi) === 'mazu') { ev.push({ t: 'status', p: pi, kind: 'mazuSave' }); return; } // 媽祖保佑：不用放颱風假
  ev.push({ t: 'jail', p: pi, from: p.pos });
  p.pos = CONFIG.jailSquare; p.jail = 1;
  if (skillOf(state, pi) === 'turtle') fromBank(state, pi, CONFIG.skill.surf, ev, '綠蠵龜特長：颱風天去衝浪'); /* 第 321 輪 */
}

// 照步數往前走；途中有路障就被攔下來停在那格
// 要從岔路口出發、還沒選方向時會停下來（階段 fork），等玩家選了再接著走。回傳 true＝走完了，可以結算落點
function walk(state, pi, steps, ev, side) {
  const p = state.players[pi], from = p.pos;
  const path = [], met = []; // 走過的格子、路上遇到的神明
  let sq = from, hit = null;
  while (steps > 0) {
    if (sq === FORK.at && state.forkOn && side == null) break;
    sq = nextSq(sq, sq === FORK.at && state.forkOn ? side : 0);
    steps--; path.push(sq);
    const gi = state.gods.findIndex((g) => g.sq === sq), bi = state.blocks.indexOf(sq);
    if (gi >= 0) met.push(state.gods.splice(gi, 1)[0]);
    if (bi >= 0) { hit = sq; state.blocks.splice(bi, 1); steps = 0; }
  }
  if (path.length) {
    p.pos = sq;
    ev.push({ t: 'move', p: pi, from, to: sq, path });
    if (path.includes(0)) passStart(state, pi, ev);
    if (hit != null) ev.push({ t: 'block', sq: hit, on: false, p: pi });
    passPoor(state, pi, path, ev);
    bounty(state, pi, path, ev); /* 第 282 輪 */
    checkGoal(state, pi, path, ev);
    for (const g of met) possess(state, pi, g.id, ev, { sq: g.sq }); // 遇到兩位的話，後面那位留下
  }
  if (steps > 0) { state.walk = { left: steps }; state.phase = 'fork'; ev.push({ t: 'fork', p: pi, left: steps }); return false; }
  state.walk = null;
  return true;
}
function passStart(state, pi, ev) {
  fromBank(state, pi, salaryOf(state, pi), ev, '經過起點領薪水');
  if (state.players[pi].pine) { state.players[pi].pine = false; fromBank(state, pi, salaryOf(state, pi), ev, '🍍 旺來卡：薪水加倍'); }
  giveItem(state, pi, ev, 'start'); // 每繞一圈抽一張道具卡
}

// 卡片叫你移動：往前走到 to（不走山路），或後退 back 格
function moveTo(state, pi, to, ev, { back = 0 } = {}) {
  const p = state.players[pi];
  const from = p.pos, path = [];
  let sq = from;
  if (back) for (let k = 0; k < back; k++) { sq = prevSq(sq); path.push(sq); }
  else while (sq !== to && path.length < N) { sq = nextSq(sq); path.push(sq); }
  p.pos = sq;
  ev.push({ t: 'move', p: pi, from, to: sq, back: !!back, path });
  if (!back && path.includes(0)) passStart(state, pi, ev);
  if (!back) bounty(state, pi, path, ev); /* 第 282 輪：卡片叫你往前走也算走路經過 */
  if (!back) checkGoal(state, pi, path, ev);
}

function land(state, pi, ev, depth = 0) {
  const p = state.players[pi];
  const sq = p.pos;
  const s = BOARD[sq];
  if (isOwnable(sq)) {
    const o = state.owner[sq];
    if (o < 0) { if (state.news && state.news.id === 'ig' && s.type === 'prop') fromBank(state, pi, CONFIG.igPay, ev, '📸 網美打卡潮：拍照打卡'); /* 第 338 輪 */ state.phase = 'buy'; return; }
    if (o !== pi) {
      const r = rentFor(state, sq, pi); // 含窮神多付五成、BOBO 少付一成
      if (r > 0 && godOf(state, pi) === 'caishen') ev.push({ t: 'status', p: pi, kind: 'godFree', sq });
      else if (r > 0 && p.freeRent) { p.freeRent = false; ev.push({ t: 'status', p: pi, kind: 'freeHit', sq }); }
      else if (r > 0 && skillOf(state, pi) === 'shihu' && rand(state) < CONFIG.skill.dodge) ev.push({ t: 'status', p: pi, kind: 'dodge', sq, amt: r }); /* 石虎特長：溜走不付 */
      else if (r > 0 && !pay(state, pi, o, r, ev, `${s.name} 過路費`)) return;
    } else if (skillOf(state, pi) === 'buffalo' && !state.mort[sq]) fromBank(state, pi, CONFIG.skill.farm, ev, `水牛特長：回「${s.name}」巡田水`); /* 第 385 輪：水牛停在自己的地上（抵押的不算）領巡田水錢；不用亂數 */
  } else if (s.type === 'shop') {
    const offer = [];
    while (offer.length < 3) { const id = drawItem(state); if (!offer.includes(id)) offer.push(id); }
    state.shop = offer; state.shopSale = offer[Math.floor(rand(state) * offer.length)]; state.phase = 'shop'; // 每次進店有一張今日特價（半價）
    ev.push({ t: 'shop', p: pi });
    return;
  } else if (s.type === 'bank') { // 銀行：領現金一成的利息
    const amt = Math.min(CONFIG.bankMax, Math.floor((p.cash * CONFIG.bankRate) / 10) * 10);
    if (amt > 0) fromBank(state, pi, amt, ev, '銀行利息');
  } else if (s.type === 'lotto' || s.type === 'game') { // 彩券行、遊戲攤：等玩家決定
    state.phase = s.type;
    ev.push({ t: 'stop', p: pi, kind: s.type });
    return;
  } else if (s.type === 'temple') { // 廟：壞神送走；不然請一位好神
    const jh = Math.abs((state.round | 0) * 31 + pi * 17 + (p.cash | 0)) % 8; /* 第 275 輪：擲筊擲幾次才聖筊，只給畫面和紀錄用；不抽亂數，免得改到整局的亂數順序 */
    ev.push({ t: 'stop', p: pi, kind: 'temple', tries: jh < 4 ? 1 : jh < 6 ? 2 : 3 });
    if (!state.godsOn) { p.charms++; ev.push({ t: 'charm', p: pi }); } // 關掉神明的局：改成求到一張護身符
    else if (p.god && !GODS[p.god.id].good) { ev.push({ t: 'godLeave', p: pi, id: p.god.id, temple: true }); p.god = null; }
    else {
      const good = GOD_IDS.filter((id) => GODS[id].good);
      possess(state, pi, good[Math.floor(rand(state) * good.length)], ev, { temple: true });
    }
  } else if (s.type === 'start') { // 剛好停在起點：再加碼（經過起點的薪水另外照領）
    fromBank(state, pi, CONFIG.startLandBonus, ev, '剛好停在起點加碼');
  } else if (s.type === 'gotojail') {
    sendToJail(state, pi, ev);
  } else if (s.type === 'card') {
    const deck = state.decks[s.deck];
    const id = deck.shift(); deck.push(id);
    const c = CARDS[s.deck][id];
    ev.push({ t: 'card', p: pi, deck: s.deck, text: c.text });
    if (skillOf(state, pi) === 'deer') fromBank(state, pi, CONFIG.skill.cardBonus, ev, '梅花鹿特長：福祿'); /* 第 304 輪：梅花鹿停在籤詩／紅包格多領 */
    if (c.money > 0) fromBank(state, pi, c.money, ev, c.text);
    else if (c.money < 0) { const half = skillOf(state, pi) === 'deer'; if (!pay(state, pi, null, half ? Math.round(-c.money * CONFIG.skill.cardHalf) : -c.money, ev, half ? `${c.text}・梅花鹿只付一半` : c.text)) return; } /* 第 304 輪：梅花鹿「福祿」 */
    else if (c.charm) p.charms++;
    else if (c.item) { // 抽到「送你一張道具卡」；手牌滿了就折現，不會什麼都沒拿到
      if (p.hand.length >= CONFIG.handMax) fromBank(state, pi, CONFIG.cardCashOut, ev, '手牌滿了，道具卡折現');
      else giveItem(state, pi, ev, 'card', typeof c.item === 'string' ? c.item : null);
    }
    else if (c.jail) sendToJail(state, pi, ev);
    else if (c.collectEach) {
      state.players.forEach((q, qi) => {
        if (qi === pi || q.bankrupt) return;
        const amt = Math.min(q.cash, c.collectEach); // 有多少給多少，不會因此破產
        q.cash -= amt; p.cash += amt;
        ev.push({ t: 'pay', p: qi, to: pi, amt, why: c.text });
      });
    } else if (c.payEach) { // 請客卡：給每位還在場上的玩家錢；有多少給多少，不會因此破產
      state.players.forEach((q, qi) => {
        if (qi === pi || q.bankrupt) return;
        const half = skillOf(state, pi) === 'deer'; /* 第 304 輪：梅花鹿請客也只付一半 */
        const amt = Math.min(p.cash, half ? Math.round(c.payEach * CONFIG.skill.cardHalf) : c.payEach);
        if (amt <= 0) return;
        p.cash -= amt; q.cash += amt;
        ev.push({ t: 'pay', p: pi, to: qi, amt, why: half ? `${c.text}・梅花鹿只付一半` : c.text });
      });
    } else if (c.repair) {
      let lv = 0;
      for (let x = 0; x < N; x++) if (state.owner[x] === pi) lv += state.level[x];
      if (lv > 0 && !pay(state, pi, null, lv * c.repair, ev, c.text)) return;
    } else if (c.again) { /* 好運連連：這一步走完再擲一次（本來就擲到同點的話一樣只多擲一次；連三次同點照樣放颱風假） */
      state.rollAgain = true;
      ev.push({ t: 'status', p: pi, kind: 'again' });
    } else if (c.duelTop) { /* 狹路相逢：找總資產最高的對手（並列取前面的座位）對決 */
      const rivals = state.players.map((_, i) => i).filter((i) => i !== pi && !state.players[i].bankrupt);
      const t = rivals.sort((x, y) => netWorth(state, y) - netWorth(state, x) || x - y)[0];
      if (t != null) duelRoll(state, pi, t, ev);
    } else if (c.quiz) { /* 台灣冷知識：抽一題（不跟上一題一樣），三個選項洗牌，停下來等這位玩家回答 */
      let q = Math.floor(rand(state) * QUIZ.length);
      if (q === state.lastQuiz) q = (q + 1) % QUIZ.length;
      const order = [0, 1, 2];
      for (let i = 2; i > 0; i--) { const j = Math.floor(rand(state) * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      state.lastQuiz = q; state.quiz = { q, order }; state.phase = 'quiz';
      ev.push({ t: 'quizAsk', p: pi, q, order });
      return;
    } else if (c.lottoFree) { // 夢到明牌：免費開一張彩券（跟彩券行共用頭獎）
      drawLotto(state, pi, ev, '夢到明牌中獎');
    } else if (c.toGoal) { // 直接飛到目的地（跟導航卡一樣領搶先獎金）；沒開目的地玩法、或本來就站在目的地，就改領 100
      if (state.goalOn && state.goal != null && state.goal !== p.pos) {
        const to = state.goal;
        ev.push({ t: 'jump', p: pi, from: p.pos, to });
        p.pos = to;
        checkGoal(state, pi, [to], ev);
        if (depth < 3) { land(state, pi, ev, depth + 1); return; }
      } else fromBank(state, pi, 100, ev, c.text);
    } else if (c.god) { /* 第 287 輪：籤詩／紅包請神明附身（換掉身上原本那位）；沒開神明的局牌堆裡沒有這種卡，保險起見也不做事 */
      if (state.godsOn && GODS[c.god]) possess(state, pi, c.god, ev, { card: true });
    } else if (c.moveTo != null || c.nextStation || c.nextType || c.back) {
      if (c.back) moveTo(state, pi, null, ev, { back: c.back });
      else if (c.nextStation || c.nextType) { // 往前走到下一個某種格子（車站、遊戲攤、廟…）
        const want = c.nextType || 'station';
        let to = nextSq(sq);
        while (BOARD[to].type !== want) to = nextSq(to);
        moveTo(state, pi, to, ev);
      } else moveTo(state, pi, c.moveTo, ev);
      if (depth < 3) { land(state, pi, ev, depth + 1); return; }
    }
  }
  finishLanding(state, ev);
}

function finishLanding(state, ev) {
  const p = state.players[state.cur];
  if (p.bankrupt) return nextPlayer(state, ev);
  if (state.rollAgain && !p.jail) { state.rollAgain = false; state.phase = 'roll'; }
  else { state.rollAgain = false; state.phase = 'manage'; }
}

function nextPlayer(state, ev) {
  state.doubles = 0; state.rollAgain = false; state.cardUsed = false; state.shop = null; state.shopSale = null; state.walk = null; state.trades = 0;
  if (state.slowBuild) state.builtNow = [];
  const alive = state.players.map((p, i) => i).filter((i) => !state.players[i].bankrupt);
  const byWorth = () => alive.slice().sort((a, b) => netWorth(state, b) - netWorth(state, a))[0];
  const oneTeamLeft = state.teams && alive.every((i) => state.teams[i] === state.teams[alive[0]]);
  if (alive.length <= 1 || oneTeamLeft || alive.every((i) => state.players[i].turns >= state.maxRounds)) {
    state.phase = 'over';
    if (state.teams && alive.length) { // 組隊：總資產加起來比較多的隊贏；winner 記那一隊裡資產最多的人
      const t = teamWorth(state, 0) >= teamWorth(state, 1) ? 0 : 1;
      state.winTeam = t;
      state.winner = alive.filter((i) => state.teams[i] === t).sort((a, b) => netWorth(state, b) - netWorth(state, a))[0];
      if (state.winner == null) state.winner = byWorth();
    } else state.winner = alive.length ? byWorth() : null;
    ev.push({ t: 'over', winner: state.winner, reason: alive.length <= 1 ? 'bankrupt' : 'rounds' });
    return;
  }
  let i = state.cur, wrapped = false;
  do { i = (i + 1) % state.players.length; if (i === 0) wrapped = true; } while (state.players[i].bankrupt);
  if (wrapped) newRound(state, ev); // 繞回第一位＝新的一輪，新聞在這時候換
  state.cur = i;
  if (wrapped && startMini(state, ev)) return; // 有真人要玩小遊戲：等大家交完分數再開始這一回合
  beginTurn(state, ev);
}
function beginTurn(state, ev) {
  const i = state.cur;
  state.players[i].boost = false; // 加倍卡撐到自己下次回合開始
  state.phase = 'roll';
  ev.push({ t: 'turn', p: i });
  if (godOf(state, i) === 'shuai') drain(state, i, CONFIG.shuaiLoss, ev, '衰神附身');
  if (godOf(state, i) === 'zao') fromBank(state, i, CONFIG.zaoGain, ev, '灶神請吃辦桌');
  if (godOf(state, i) === 'budai') { /* 第 373 輪：布袋和尚，回合開始送一張道具卡；手牌滿了改拿錢（跟籤詩送卡折現同一個金額） */
    if (state.players[i].hand.length < CONFIG.handMax) giveItem(state, i, ev, 'budai');
    else fromBank(state, i, CONFIG.cardCashOut, ev, '布袋和尚：手牌滿了，改送紅包');
  }
  if (godOf(state, i) === 'zhai') { /* 第 330 輪：討債鬼，付給總資產最少的對手（隊友、破產的不算；一樣少取座位前面的），金額先取 min(現金, 50)，不會進欠債 */
    const opp = state.players.map((_, k) => k).filter((k) => k !== i && !state.players[k].bankrupt && !sameTeam(state, i, k));
    const to = opp.sort((a, b) => netWorth(state, a) - netWorth(state, b) || a - b)[0];
    const amt = Math.min(state.players[i].cash, CONFIG.zhaiPay);
    if (to !== undefined && amt > 0) pay(state, i, to, amt, ev, '討債鬼附身：替你還債');
  }
  if (godOf(state, i) === 'yuelao') { /* 第 342 輪：月老，總資產最多的對手包喜糖（隊友、破產的不算；一樣多取座位前面的），金額取 min(對方現金, 40)，不會讓對方欠錢 */
    const opp = state.players.map((_, k) => k).filter((k) => k !== i && !state.players[k].bankrupt && !sameTeam(state, i, k));
    const from = opp.sort((a, b) => netWorth(state, b) - netWorth(state, a) || a - b)[0];
    const amt = from === undefined ? 0 : Math.min(state.players[from].cash, CONFIG.yuelaoGet);
    if (amt > 0) pay(state, from, i, amt, ev, '月老牽紅線：包喜糖');
  }
  if (godOf(state, i) === 'shennong') fromBank(state, i, Math.max(CONFIG.shennongMin, state.owner.filter((o) => o === i).length * CONFIG.shennongPer), ev, '神農大帝：五穀豐收'); /* 第 315 輪 */
  if (godOf(state, i) === 'sao' && state.players[i].hand.length) { // 掃把星：隨機掉一張卡
    const h = state.players[i].hand, k = Math.floor(rand(state) * h.length);
    const card = h.splice(k, 1)[0];
    ev.push({ t: 'status', p: i, kind: 'saoLose', card });
  }
  if (state.poor === i) poorAct(state, i, ev);
  spawnGod(state, ev);
}

function rollDice(state) {
  if (state.testDice && state.testDice.length) return state.testDice.shift();
  return [1 + Math.floor(rand(state) * 6), 1 + Math.floor(rand(state) * 6)];
}

// ───────── 使用道具卡 ─────────
function useCard(state, pi, a, ev) {
  const p = state.players[pi], id = a.card;
  p.hand.splice(p.hand.indexOf(id), 1);
  state.cardUsed = true;
  ev.push({ t: 'use', p: pi, card: id, target: a.target, sq: a.sq, n: a.n });
  // 對別人不利的卡：對方有護身符就被擋下
  const victim = a.target != null && a.target !== pi ? a.target
    : id === 'demolish' ? state.owner[a.sq] : id === 'buyout' ? state.owner[p.pos] : null;
  if (ITEMS[id].hostile && victim != null && godOf(state, victim) === 'mazu') {
    ev.push({ t: 'blocked', p: victim, card: id, god: true });
    return;
  }
  if (ITEMS[id].hostile && victim != null && state.players[victim].shield) {
    state.players[victim].shield = false;
    ev.push({ t: 'blocked', p: victim, card: id });
    return;
  }
  const t = a.target != null ? state.players[a.target] : null;
  const status = (who, kind) => ev.push({ t: 'status', p: who, kind });
  switch (id) {
    case 'dice': {
      const d1 = a.n % 2 ? (a.n + 1) / 2 : a.n / 2 + 1, d2 = a.n - d1; // 拆成兩顆不同點數，不算同點
      state.lastDice = [d1, d2]; state.rollAgain = false;
      ev.push({ t: 'dice', p: pi, d1, d2, remote: true }); /* 第 315 輪：標 remote，骰運報告不算 */
      if (walk(state, pi, a.n, ev)) land(state, pi, ev);
      break;
    }
    case 'gps': { // 導航卡：直接到目的地（會領搶先獎金），落地照一般規則
      const to = state.goal;
      ev.push({ t: 'jump', p: pi, from: p.pos, to });
      p.pos = to; state.rollAgain = false;
      checkGoal(state, pi, [to], ev);
      land(state, pi, ev);
      break;
    }
    case 'agent': { /* 第 361 輪：房仲帶看卡：不擲骰，隨機開到一塊沒人買的地（不經過起點、不領薪水），落地照一般規則（可以買） */
      const pool = [];
      for (let sq = 0; sq < N; sq++) if (BOARD[sq].type === 'prop' && state.owner[sq] < 0 && sq !== p.pos) pool.push(sq);
      const to = pool[Math.floor(rand(state) * pool.length)];
      ev.push({ t: 'jump', p: pi, from: p.pos, to });
      p.pos = to; state.rollAgain = false;
      checkGoal(state, pi, [to], ev);
      land(state, pi, ev);
      break;
    }
    case 'fly':
      ev.push({ t: 'jump', p: pi, from: p.pos, to: a.sq });
      p.pos = a.sq; state.rollAgain = false;
      checkGoal(state, pi, [a.sq], ev);
      land(state, pi, ev);
      break;
    case 'turtle': t.slow = 2; status(a.target, 'slow'); break;
    case 'stay': t.stay = 1; status(a.target, 'stay'); break;
    case 'block': state.blocks.push(a.sq); ev.push({ t: 'block', sq: a.sq, on: true }); break;
    case 'demolish':
      state.level[a.sq]--;
      ev.push({ t: 'sell', p: state.owner[a.sq], sq: a.sq, level: state.level[a.sq] }); break;
    case 'upgrade':
      if (state.slowBuild) (state.builtNow = state.builtNow || []).push(a.sq);
      state.level[a.sq]++;
      ev.push({ t: 'build', p: pi, sq: a.sq, level: state.level[a.sq] }); break;
    case 'wind': windRotate(state, ev); break;
    case 'swap': {
      const mine = p.pos;
      ev.push({ t: 'jump', p: pi, from: mine, to: t.pos }, { t: 'jump', p: a.target, from: t.pos, to: mine });
      p.pos = t.pos; t.pos = mine;
      break;
    }
    case 'free': p.freeRent = true; status(pi, 'free'); break;
    case 'double': p.boost = true; status(pi, 'boost'); break;
    case 'shield': p.shield = true; status(pi, 'shield'); break;
    case 'steal': {
      const c = t.hand.splice(Math.floor(rand(state) * t.hand.length), 1)[0];
      p.hand.push(c);
      ev.push({ t: 'gain', p: pi, card: c, how: 'steal', from: a.target });
      break;
    }
    case 'rob': {
      const amt = Math.min(t.cash, CONFIG.robAmount); // 有多少給多少，不會因此破產
      t.cash -= amt; p.cash += amt;
      ev.push({ t: 'pay', p: a.target, to: pi, amt, why: '討紅包' });
      break;
    }
    case 'duel': duelRoll(state, pi, a.target, ev); break;
    case 'exchange': { /* 第 284 輪：交換禮物：整副手牌互換（出的這張已經先拿掉）；紀錄只寫張數 */
      const mine = p.hand.splice(0), theirs = t.hand.splice(0);
      p.hand.push(...theirs); t.hand.push(...mine);
      ev.push({ t: 'exchange', p: pi, target: a.target, got: theirs.length, gave: mine.length });
      break;
    }
    case 'typhoon':
      if (t.charms > 0) { t.charms--; ev.push({ t: 'blocked', p: a.target, card: id, charm: true }); }
      else sendToJail(state, a.target, ev);
      break;
    case 'buyout': {
      const sq = p.pos, o = state.owner[sq];
      pay(state, pi, o, buyoutCost(sq), ev, `強制買下 ${BOARD[sq].name}`);
      state.owner[sq] = pi;
      ev.push({ t: 'buy', p: pi, sq });
      break;
    }
    case 'pine': p.pine = true; break;
    case 'lucky': p.lucky = true; break;
    case 'reverse': p.reverse = true; break;
    case 'bike': p.bike = true; break;
    case 'peek': ev.push({ t: 'peek', p: pi, fortune: CARDS.fortune[state.decks.fortune[0]] ? CARDS.fortune[state.decks.fortune[0]].text : '', gift: CARDS.gift[state.decks.gift[0]] ? CARDS.gift[state.decks.gift[0]].text : '' }); break;
    case 'scratch': drawLotto(state, pi, ev, '刮刮樂中獎'); break;
    case 'raffle': { /* 第 372 輪：尾牙抽獎：還在場上的人各擲一顆骰子，最大的領獎（銀行出）；主辦人（出卡的人）點數 +1；同分平分、去尾到 10 元 */
      const rolls = [];
      state.players.forEach((q, i) => { if (!q.bankrupt) rolls.push({ p: i, d: 1 + Math.floor(rand(state) * 6) }); });
      const sc = (r) => r.d + (r.p === pi ? 1 : 0), top = Math.max(...rolls.map(sc));
      const win = rolls.filter((r) => sc(r) === top).map((r) => r.p);
      const each = Math.floor(CONFIG.rafflePrize / win.length / 10) * 10;
      ev.push({ t: 'raffle', p: pi, rolls, win, each });
      for (const w of win) fromBank(state, w, each, ev, '🎊 尾牙抽獎中獎');
      break;
    }
    case 'pundit': { /* 第 383 輪：財經名嘴：記下喊哪一檔，下一輪開盤（stockTick）多漲 */
      state.pundit = a.stock;
      ev.push({ t: 'pundit', p: pi, stock: a.stock });
      break;
    }
    case 'skylamp': { /* 第 331 輪：天燈卡，擲一顆骰子 × $30 */
      const d = 1 + Math.floor(rand(state) * 6);
      fromBank(state, pi, d * 30, ev, `🏮 天燈卡：擲出 ${d} 點，願望成真`);
      break;
    }
    case 'subsidy': {
      const n = state.owner.filter((o) => o === pi).length;
      fromBank(state, pi, Math.max(60, n * 30), ev, '補助金');
      break;
    }
    case 'sendgod': {
      const g = p.god.id;
      p.god = null;
      possess(state, a.target, g, ev, { from: pi });
      break;
    }
    case 'aa': { // 兩人現金加起來平分：多的人把差額的一半給少的人
      const amt = Math.floor((t.cash - p.cash) / 2);
      if (amt > 0) { t.cash -= amt; p.cash += amt; ev.push({ t: 'pay', p: a.target, to: pi, amt, why: 'AA 制平分現金' }); }
      break;
    }
    case 'pull': { // 把對手拉到我站的格子：不觸發格子效果，但那格是我的地就照付過路費（有多少給多少，不會因此破產）
      ev.push({ t: 'jump', p: a.target, from: t.pos, to: p.pos });
      t.pos = p.pos;
      if (state.owner[p.pos] === pi && !t.freeRent && godOf(state, a.target) !== 'caishen') {
        const amt = Math.min(t.cash, rentFor(state, p.pos, a.target));
        if (amt > 0) { t.cash -= amt; p.cash += amt; ev.push({ t: 'pay', p: a.target, to: pi, amt, paid: amt, why: `${BOARD[p.pos].name} 過路費` }); }
      }
      break;
    }
    case 'bag': giveItem(state, pi, ev, 'bag'); giveItem(state, pi, ev, 'bag'); break;
    case 'audit': // 對方現金的一成繳給銀行，最多 CONFIG.auditMax
      drain(state, a.target, Math.min(CONFIG.auditMax, Math.floor(t.cash / 100) * 10), ev, '被查稅');
      break;
  }
}

// ───────── 執行動作 ─────────
export function applyAction(state, a) {
  if (!Array.isArray(state.setsSeen)) state.setsSeen = setsNow(state); // 舊存檔：動作之前先記現況，這一步湊齊的整組才報得出來
  if (!Array.isArray(state.nearSeen)) state.nearSeen = nearNow(state).map((k) => k.split(':').slice(0, 2).join(':'));
  const ev = a && a.type === 'mini' ? applyMini(state, a) : applyMain(state, a);
  tally(state, ev);
  checkQuests(state, ev);
  checkSets(state, ev);
  return ev;
}

// ───────── 個人任務 ─────────
// 目前進度：{ id, have, need, done }；沒有任務回傳 null
// 彩券頭獎：從最高那一級獎金起跳，舊存檔沒有這欄就當起跳值
const jackpotBase = () => Math.max(...CONFIG.lottoPrizes.map((x) => x[1]));
export const jackpotOf = (state) => (Number.isFinite(state.jackpot) && state.jackpot >= jackpotBase() ? Math.min(CONFIG.jackpotMax, state.jackpot) : jackpotBase());
// 開一張彩券（彩券行買的、刮刮樂都走這裡）：照機率開獎，頭獎領累積金額
function drawLotto(state, pi, ev, why = '彩券中獎') {
  let r = rand(state), win = 0;
  for (const [chance, prize] of CONFIG.lottoPrizes) { r -= chance; if (r < 0) { win = prize; break; } }
  const base = jackpotBase(), pot = jackpotOf(state);
  const jackpot = win === base;
  if (jackpot) { win = pot; state.jackpot = base; } else state.jackpot = Math.min(CONFIG.jackpotMax, pot + CONFIG.jackpotAdd);
  ev.push({ t: 'lotto', p: pi, win, jackpot });
  if (win) fromBank(state, pi, win, ev, why);
}
// 便利商店的價錢：今日特價那張半價（舊存檔沒有特價欄位就是原價）
export const shopPrice = (state, id) => (state.shopSale === id || (state.news && state.news.id === 'mart') ? Math.round(ITEMS[id].price / 2) : ITEMS[id].price); // 新聞「超商週年慶」期間全部半價（不再疊特價）
export function questProgress(state, pi) {
  const q = state.quests && state.quests[pi];
  if (!q || typeof q.id !== 'string' || !Object.prototype.hasOwnProperty.call(QUESTS, q.id)) return null; // 存檔或房主傳來的怪 id 一律當成沒有任務
  const st = (state.stats && state.stats[pi]) || {};
  const short = state.maxRounds < CONFIG.maxRounds;
  const need = short ? Math.ceil(QUESTS[q.id].need / 2) : QUESTS[q.id].need;
  let have = 0;
  if (q.id === 'lands') have = state.owner.filter((o, sq) => o === pi && BOARD[sq].type === 'prop').length;
  else if (q.id === 'stations') have = STATIONS.filter((sq) => state.owner[sq] === pi).length;
  else if (q.id === 'tower') have = state.level.filter((lv, sq) => lv >= 3 && state.owner[sq] === pi).length;
  else if (q.id === 'cards') have = st.used || 0;
  else if (q.id === 'spots') have = Array.isArray(st.seen) ? st.seen.length : 0; /* 第 286 輪：任務「打卡達人」看停過幾個不同景點 */
  else have = st[q.id] || 0;
  return { id: q.id, have: Math.min(have, need), need, done: !!q.done, count: Number.isInteger(q.count) && q.count > 0 ? q.count : 0 }; // count＝已經完成過幾個任務
}
// 每個動作之後檢查一次：第一次達成就發獎金（遊戲結束後不再發，免得改到名次）
// 集滿整組：某人第一次湊齊一個顏色就發 setDone 事件（同一人同一組只報一次；被拆掉再湊回來不再報）。
// 舊存檔沒有這欄：先把現況記下來、不補報
function setsNow(state) {
  const now = [];
  for (const g of Object.keys(GROUP_SQUARES)) for (const o of new Set(GROUP_SQUARES[g].map((s) => state.owner[s]))) if (o >= 0 && ownsGroup(state, o, g)) now.push(`${o}:${g}`);
  return now;
}
// 差一塊就集滿（3 塊以上的組、最後一塊還沒人買）：每人每組只提醒一次，給大家一點緊張感
function nearNow(state) {
  const out = [];
  if (state.easySet) return out; // 簡單集滿時「差一塊」就已經算集滿了，不另外提醒
  for (const [g, sqs] of Object.entries(GROUP_SQUARES)) {
    if (sqs.length < 3) continue;
    const free = sqs.filter((x) => state.owner[x] < 0);
    if (free.length !== 1) continue;
    const owners = new Set(sqs.filter((x) => state.owner[x] >= 0).map((x) => state.owner[x]));
    if (owners.size === 1) out.push(`${[...owners][0]}:${g}:${free[0]}`);
  }
  return out;
}
function checkSets(state, ev) {
  if (state.phase === 'over') return; // 遊戲已經結束（例如最後一個破產把地轉給債主）就不再報，免得排在獲勝動畫後面
  if (!Array.isArray(state.nearSeen)) state.nearSeen = [];
  for (const k of nearNow(state)) {
    const [p, group, sq] = k.split(':');
    if (state.nearSeen.includes(`${p}:${group}`)) continue;
    state.nearSeen.push(`${p}:${group}`);
    ev.push({ t: 'setNear', p: Number(p), group, sq: Number(sq) });
  }
  const now = setsNow(state);
  if (!Array.isArray(state.setsSeen)) { state.setsSeen = now; return; }
  for (const k of now) {
    if (state.setsSeen.includes(k)) continue;
    state.setsSeen.push(k);
    const [p, group] = k.split(':');
    ev.push({ t: 'setDone', p: Number(p), group });
    if (state.high && !state.high.set) state.high.set = { p: Number(p), group, round: state.round }; // 結算「精彩時刻」用
  }
}
function checkQuests(state, ev) {
  if (!state.questsOn || !state.quests || state.phase === 'over') return;
  state.players.forEach((p, pi) => {
    const q = questProgress(state, pi);
    if (!q || q.done || p.bankrupt || q.have < q.need) return;
    if (state.phase === 'debt' && pi === state.cur) return; // 正在欠債的人先不發：等他處理完債務，下一個動作再發（不然錢進來了債卻不會自動還）
    const old = state.quests[pi];
    const count = (old.count || 0) + 1, had = [...(Array.isArray(old.had) ? old.had : []), q.id];
    state.quests[pi] = { id: q.id, done: true, count, had };
    ev.push({ t: 'quest', p: pi, id: q.id });
    fromBank(state, pi, count === 1 ? CONFIG.questPrize : CONFIG.questPrize2, ev, `完成任務「${QUESTS[q.id].name}」`);
    // 還沒到上限就再接一個：從沒做過、而且現在還沒達標的任務裡抽（免得一接到就完成）
    if (count < CONFIG.questMax) {
      const open = Object.keys(QUESTS).filter((id) => {
        if (had.includes(id) || (id === 'goals' && !state.goalOn) || (id === 'minis' && !state.minisOn) || (id === 'blessed' && !state.godsOn) || (id === 'trades' && !state.stocksOn)) return false; /* 第 349 輪：沒開股票不接小股東 */
        state.quests[pi] = { id, done: false };
        const t = questProgress(state, pi);
        return t && t.have < t.need;
      });
      if (open.length) {
        const id = open[Math.floor(rand(state) * open.length)];
        state.quests[pi] = { id, done: false, count, had };
        ev.push({ t: 'questNew', p: pi, id });
      } else state.quests[pi] = { id: q.id, done: true, count, had };
    }
  });
}

// ───────── 頒獎用的統計（只記數字，不影響任何規則和金流）─────────
const newStat = () => ({ rent: 0, paid: 0, goals: 0, minis: 0, jail: 0, poor: 0, dbl: 0, luck: 0, used: 0, laps: 0 });
// 「請客」的金流：請客卡和「候選人掃街」新聞（稱號「大方王」用）
const TREAT_WHY = new Set([...Object.values(CARDS).flat().filter((c) => c.payEach).map((c) => c.text), `新聞：${NEWS.vote.name}`]);
function tally(state, ev) {
  if (!state.stats) state.stats = state.players.map(newStat); // 舊存檔沒有這欄，從現在開始記
  const st = state.stats;
  // 每一輪記一次各人的總資產，結算畫面畫走勢圖用；結束時補上最後一筆（舊存檔缺的前幾輪用現在的數字補平）
  if (!state.hist) state.hist = [];
  const worth = () => state.players.map((p, i) => (p.bankrupt ? 0 : netWorth(state, i)));
  while (state.hist.length < state.round) state.hist.push(worth());
  if (state.phase === 'over') state.hist[state.round] = worth();
  // 精彩時刻：最貴的一筆過路費、第一個破產的人（結算畫面講故事用）
  if (!state.high) state.high = { rent: null, bust: null };
  for (const e of ev) {
    if (e.t === 'god' && st[e.p] && GODS[e.id] && GODS[e.id].good) st[e.p].blessed = (st[e.p].blessed || 0) + 1; /* 第 316 輪：被好神附身幾次（稱號「神明保佑」） */
    if (e.t === 'move' && st[e.p] && Array.isArray(e.path)) st[e.p].steps = (st[e.p].steps || 0) + e.path.length; /* 第 328 輪：一路走了幾格（稱號「鐵腿」） */
    if (e.t === 'trade' && st[e.p]) st[e.p].trades = (st[e.p].trades || 0) + 1; /* 第 348 輪：買賣股票幾次（稱號「操盤手」） */
    if (e.t === 'lotto') st[e.p].lottos = (st[e.p].lottos || 0) + 1; /* 開過幾張彩券（彩券行、刮刮樂、夢到明牌都算；任務「樂透迷」用） */
    if ((e.t === 'move' || e.t === 'jump') && st[e.p] && BOARD[e.to] && BOARD[e.to].type === 'prop' && !ev.some((f) => f.t === 'fork' && f.p === e.p)) { /* 第 280 輪：到過哪些景點（停下來的地才算，岔路口停一下不算；稱號「打卡王」）。每滿 5 個在事件上標 snap，畫面喀嚓一下 */
      const seen = st[e.p].seen || (st[e.p].seen = []);
      if (!seen.includes(e.to)) { seen.push(e.to); if (seen.length % 5 === 0) e.snap = seen.length; }
    }
    const got = e.t === 'pay' ? (e.paid != null ? e.paid : e.amt) : 0; // 記真的付出去的錢；付不出來直接破產的不能照應付金額記
    if (e.t === 'pay' && e.to != null && /過路費$/.test(e.why || '') && got > 0 && (!state.high.rent || got > state.high.rent.amt)) {
      state.high.rent = { amt: got, p: e.p, to: e.to, where: String(e.why).replace(/^還清 /, '').replace(/ 過路費$/, ''), round: state.round };
    }
    if (e.t === 'pay' && e.to != null && /過路費$/.test(e.why || '') && got > 0) { const m = st[e.p].rentTo || (st[e.p].rentTo = {}); m[e.to] = (m[e.to] || 0) + got; } /* 付給誰多少過路費（結算畫面「宿敵」） */
    if (e.t === 'pay' && e.to != null && /過路費$/.test(e.why || '') && got > 0) { /* 第 276 輪：每塊地整局收了多少過路費（點地看得到、結算「金雞母」） */
      const nm = String(e.why).replace(/^還清 /, '').replace(/ 過路費$/, ''), sp = state.high.spot || (state.high.spot = {});
      sp[nm] = (sp[nm] || 0) + got;
    }
    if (e.t === 'bankrupt' && !state.high.bust) state.high.bust = { p: e.p, round: state.round };
    if (e.t === 'status' && e.kind === 'dodge' && st[e.p]) { st[e.p].dodge = (st[e.p].dodge || 0) + 1; st[e.p].dodgeAmt = (st[e.p].dodgeAmt || 0) + (e.amt | 0); } /* 石虎溜走幾次、省多少（精彩時刻） */
    if (e.t === 'blocked' && Number.isInteger(e.p)) { state.high.blocks = (state.high.blocks || 0) + 1; if (!state.high.block) { const u = ev.find((f) => f.t === 'use'); state.high.block = { p: e.p, by: u ? u.p : null, card: e.card, how: e.god ? 'god' : e.charm ? 'charm' : 'shield', round: state.round }; } } /* 第 367 輪：精彩時刻「神救援」＝整局第一次擋下整人卡，blocks 是一共擋了幾張 */
    if (e.t === 'lotto' && e.jackpot && (!state.high.jackpot || e.win > state.high.jackpot.amt)) state.high.jackpot = { p: e.p, amt: e.win, round: state.round }; // 最大的一次彩券頭獎
    if (e.t === 'pay' && e.to != null && /過路費$/.test(e.why || '')) { st[e.to].rent += got; st[e.p].paid += got; }
    else if (e.t === 'arrive') st[e.p].goals++;
    else if (e.t === 'revive') st[e.p].revive = (st[e.p].revive || 0) + 1;
    else if (e.t === 'use') { st[e.p].used = (st[e.p].used || 0) + 1; if (ITEMS[e.card] && ITEMS[e.card].hostile && (e.target == null || e.target !== e.p)) st[e.p].pranks = (st[e.p].pranks || 0) + 1; } /* 第 365 輪：pranks＝對對手出的整人卡（任務「搗蛋鬼」） */
    else if (e.t === 'money' && e.why === '經過起點領薪水') st[e.p].laps = (st[e.p].laps || 0) + 1;
    else if (e.t === 'miniEnd') { const w = e.rank.find((r) => !r.ghost); if (w) st[w.p].minis++; }
    else if (e.t === 'card' && e.deck) st[e.p].draws = (st[e.p].draws || 0) + 1;
    else if (e.t === 'gain' && e.how === 'shop') st[e.p].shop = (st[e.p].shop || 0) + 1;
    else if (e.t === 'quiz' && e.ok) st[e.p].quiz = (st[e.p].quiz || 0) + 1; /* 籤詩冷知識答對幾題（稱號「冷知識王」） */
    else if (e.t === 'duel' && e.win >= 0) st[e.win].duel = (st[e.win].duel || 0) + 1; /* 骰子對決贏的次數（稱號「決鬥王」） */
    else if (e.t === 'pay' && e.to != null && TREAT_WHY.has(e.why)) st[e.p].treat = (st[e.p].treat || 0) + (e.paid != null ? e.paid : e.amt);
    else if (e.t === 'jail') st[e.p].jail++;
    else if (e.t === 'poorAct' && e.kind !== 'blocked') st[e.p].poor++;
    else if (e.t === 'dice' && !e.game && !e.remote) { if (e.d1 === e.d2) st[e.p].dbl++; st[e.p].rolls = (st[e.p].rolls || 0) + 1; st[e.p].pips = (st[e.p].pips || 0) + (Number(e.d1) || 0) + (Number(e.d2) || 0); } /* 第 309 輪：骰運報告 */
    else if (e.t === 'lotto' && e.win > 0) st[e.p].luck += e.win;
    else if (e.t === 'game') { if (e.win) st[e.p].luck += e.twin ? CONFIG.gameTwinPrize : CONFIG.gamePrize; st[e.p].stall = (st[e.p].stall || 0) + 1; } /* 任務「夜市高手」：在遊戲攤玩過幾次（猜錯也算） */
  }
}

/* 第 309 輪：骰運報告（結算「精彩時刻」）：每人擲骰平均點數，擲 5 次以上才算；最旺和最背差 1 點以上才講。回傳 { best, worst } 或 null */
/* 第 345 輪：結算「精彩時刻」雲霄飛車：整局哪一輪誰的總資產一口氣掉最多（$400 以上才算；掉到 0＝破產另外講，不算）；
   hist[r] 是第 r 輪打完時各人的總資產，回傳 { p, round, amt } 或 null。一樣多取前面的輪、座位前面的人 */
export function bigSwing(state) {
  const h = Array.isArray(state && state.hist) ? state.hist : [];
  let best = null;
  for (let r = 1; r < h.length; r++) {
    const a = h[r - 1], b = h[r];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    for (let p = 0; p < Math.min(a.length, b.length); p++) {
      const x = Number(a[p]), y = Number(b[p]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || y <= 0) continue;
      const amt = Math.round(x - y);
      if (amt >= 400 && (!best || amt > best.amt)) best = { p, round: r, amt };
    }
  }
  return best;
}
export function diceLuck(state) {
  const st = Array.isArray(state.stats) ? state.stats : [];
  const rows = state.players.map((_, i) => { const s = st[i] || {}, n = Number(s.rolls) || 0; return { p: i, n, avg: n ? (Number(s.pips) || 0) / n : 0 }; }).filter((r) => r.n >= 5);
  if (rows.length < 2) return null;
  rows.sort((a, b) => b.avg - a.avg || a.p - b.p);
  const best = rows[0], worst = rows[rows.length - 1], r1 = (x) => Math.round(x * 10) / 10;
  return best.avg - worst.avg >= 1 ? { best: { p: best.p, avg: r1(best.avg) }, worst: { p: worst.p, avg: r1(worst.avg) } } : null;
}

// 終局稱號：每個獎給「唯一的第一名」而且要過門檻，平手或沒人達標就從缺。回傳 [{ id, p, n }]
export const AWARDS = [
  { id: 'rent', icon: '🏠', name: '收租王', min: 300, text: (n) => `收了 $${n} 過路費` },
  { id: 'paid', icon: '💸', name: '散財童子', min: 300, text: (n) => `付了 $${n} 過路費` },
  { id: 'built', icon: '🏗️', name: '建設大亨', min: 4, text: (n) => `蓋了 ${n} 層樓` },
  { id: 'stock', icon: '📈', name: '股神', min: 300, text: (n) => `手上股票值 $${n}` },
  { id: 'goals', icon: '🎯', name: '環島達人', min: 2, text: (n) => `搶到 ${n} 次目的地` },
  { id: 'minis', icon: '🎮', name: '小遊戲王', min: 2, text: (n) => `小遊戲拿了 ${n} 次第一` },
  { id: 'luck', icon: '🍀', name: '偏財運', min: 200, text: (n) => `彩券和遊戲攤贏了 $${n}` },
  { id: 'used', icon: '🃏', name: '出牌王', min: 5, text: (n) => `用了 ${n} 張道具卡` },
  { id: 'laps', icon: '🏁', name: '環島飛人', min: 5, shortMin: 2, text: (n) => `繞了 ${n} 圈` }, /* shortMin：短局只有 10 回合，門檻放低（像短局任務減半） */
  { id: 'revive', rule: '破產後在小遊戲拿第一復活', icon: '🔥', name: '不死鳥', min: 1, text: (n) => (n > 1 ? `浴火重生 ${n} 次` : '破產後浴火重生') },
  { id: 'dbl', icon: '🎲', name: '骰運亨通', min: 3, text: (n) => `擲出 ${n} 次同點` },
  { id: 'draws', icon: '🧧', name: '籤筒常客', min: 6, shortMin: 3, text: (n) => `抽了 ${n} 張籤詩或紅包` },
  { id: 'shop', icon: '🛒', name: '購物狂', min: 1, text: (n) => `在便利商店買了 ${n} 張道具卡` },
  { id: 'treat', icon: '🍱', name: '大方王', min: 80, text: (n) => `請客請了 $${n}` },
  { id: 'jail', icon: '🌀', name: '颱風假常客', min: 2, text: (n) => `放了 ${n} 次颱風假` },
  { id: 'poor', icon: '👻', name: '貧窮神之友', min: 3, text: (n) => `被貧窮神搗蛋 ${n} 次` },
  { id: 'quiz', icon: '🧠', name: '冷知識王', min: 1, text: (n) => (n > 1 ? `台灣冷知識答對 ${n} 題` : '台灣冷知識答對一題') },
  { id: 'duel', icon: '⚔️', name: '決鬥王', min: 1, text: (n) => (n > 1 ? `骰子對決贏了 ${n} 次` : '骰子對決贏了一次') },
  { id: 'dodge', icon: '🐆', name: '躲貓貓大師', min: 1, text: (n) => (n > 1 ? `躲貓貓溜走 ${n} 次，過路費都沒付` : '躲貓貓溜走一次，過路費沒付') }, /* 第 265 輪：石虎專屬（要開角色特長）；門檻 2 次時一局只有 6% 頒得出去，改 1 次 */
  { id: 'lottos', icon: '🎟️', name: '明牌達人', min: 3, shortMin: 2, text: (n) => `開了 ${n} 張彩券` }, /* 第 295 輪：彩券行、刮刮樂、夢到明牌都算（stats.lottos） */
  { id: 'spots', icon: '📷', name: '打卡王', min: 15, shortMin: 8, text: (n) => `去過 ${n} 個景點打卡` }, /* 第 280 輪：停下來過最多個不同的地（全台 31 個景點） */
  { id: 'blessed', icon: '😇', name: '神明保佑', min: 4, shortMin: 2, text: (n) => `被好神附身 ${n} 次` }, /* 第 316 輪：stats.blessed；模擬標準局 ≥4 次且只有一人最多約 69%、短局 ≥2 次約 57% */
  { id: 'steps', icon: '🦵', name: '鐵腿', min: 215, shortMin: 95, text: (n) => `一路走了 ${n} 格` }, /* 第 328 輪：stats.steps（擲骰走、卡片叫你走、後退都算，瞬間移動不算）；門檻看模擬：4 人標準局約 66%、短局約 69% 頒得出來；加在最後 */
  { id: 'trades', icon: '💹', name: '操盤手', min: 15, shortMin: 8, text: (n) => `買賣股票 ${n} 次` }, /* 第 348 輪：加在最後；stats.trades（買一張、賣一張各算一次；電腦標準局中位數約 22、短局 11） */
  { id: 'estate', icon: '🏡', name: '地產王', min: 12, shortMin: 6, text: (n) => `手上有 ${n} 塊地` }, /* 第 362 輪：加在最後（任務已經有「大地主」lands，稱號另取名）；結束時手上幾塊地（含車站、抵押中的也算；電腦 4 人標準局第一名中位數 12、短局 6） */
];
export function awards(state) {
  const st = state.stats || state.players.map(newStat);
  const val = (id, i) => {
    if (id === 'estate') return state.owner.filter((o) => o === i).length; /* 第 362 輪：地產王 */
    if (id === 'built') { let n = 0; for (let sq = 0; sq < N; sq++) if (state.owner[sq] === i) n += state.level[sq] || 0; return n; }
    if (id === 'stock') return stockValue(state, i);
    if (id === 'spots') return (st[i].seen || []).length;
    return st[i][id] || 0;
  };
  const out = [], short = state.maxRounds < CONFIG.maxRounds;
  for (const a of AWARDS) {
    const v = state.players.map((_, i) => val(a.id, i));
    const top = Math.max(...v);
    if (top >= (short && a.shortMin ? a.shortMin : a.min) && v.filter((x) => x === top).length === 1) out.push({ id: a.id, p: v.indexOf(top), n: top });
  }
  return out;
}

function applyMain(state, a) {
  const legal = legalActions(state);
  if (!legal.some((x) => sameAction(x, a))) {
    throw new Error(`不合法的動作：${JSON.stringify(a)}（階段 ${state.phase}）`);
  }
  const ev = [];
  const pi = state.cur;
  const p = state.players[pi];
  const s = a.sq != null ? BOARD[a.sq] : null;
  switch (a.type) {
    case 'roll': {
      let [d1, d2] = rollDice(state);
      if (p.lucky && !p.stay && !p.slow) { p.lucky = false; d2 = d1; } // 幸運骰：第二顆跟第一顆一樣；被停留卡／烏龜卡卡住的這一擲不算，留到下次
      state.lastDice = [d1, d2];
      ev.push({ t: 'dice', p: pi, d1, d2 });
      if (d1 === d2 && skillOf(state, pi) === 'monkey') fromBank(state, pi, CONFIG.skill.flip, ev, '獼猴特長：翻跟斗'); /* 第 281 輪：獼猴特長，三連同點進颱風假那一擲也照領 */
      if (d1 === d2 && state.news && state.news.id === 'twins') fromBank(state, pi, CONFIG.twinsBonus, ev, '骰子節：擲出同點'); /* 新聞「骰子節」：同點就領，三連同點進監獄也照領 */
      let steps = d1 + d2;
      if (p.stay) { // 停留卡：留在原地，再結算一次這一格
        p.stay--; steps = 0; state.rollAgain = false; state.doubles = 0;
        ev.push({ t: 'status', p: pi, kind: 'stayHit' });
      } else if (p.slow) { // 烏龜卡：只走 1 步
        p.slow--; steps = 1; state.rollAgain = false; state.doubles = 0;
        ev.push({ t: 'status', p: pi, kind: 'slowHit' });
      } else if (d1 === d2) {
        state.doubles++;
        if (state.doubles >= 3) {
          sendToJail(state, pi, ev);
          finishLanding(state, ev);
          break;
        }
        state.rollAgain = true;
      } else { state.rollAgain = false; state.doubles = 0; } /* 沒同點就重算：好運連連讓同一個人再擲時，中間斷過的同點不能接著算三連 */
      if (steps > 1 && state.news && state.news.id === 'jam') { /* 新聞「連假大塞車」：少走 2 步，最少走 1 步（擲到對子一樣可以再擲） */
        steps = Math.max(1, steps - 2);
        ev.push({ t: 'status', p: pi, kind: 'jamHit', n: steps });
      }
      if (steps > 1 && state.news && state.news.id === 'run') { /* 第 301 輪：新聞「全民路跑」：多走 2 步（停留卡、烏龜卡那一擲不算） */
        steps += 2;
        ev.push({ t: 'status', p: pi, kind: 'runHit', n: steps });
      }
      if (steps > 1 && godOf(state, pi) === 'santaizi') { /* 第 359 輪：電音三太子附身：踩風火輪多走 2 步（停留卡、烏龜卡那一擲不算） */
        steps += 2;
        ev.push({ t: 'status', p: pi, kind: 'wheelHit', n: steps });
      }
      if (steps > 1 && p.bike) { /* 第 317 輪：YouBike 卡：多騎 2 步（停留卡、烏龜卡那一擲不算，留到下次） */
        p.bike = false; steps += 2;
        ev.push({ t: 'status', p: pi, kind: 'bikeHit', n: steps });
      }
      if (steps > 0 && (godOf(state, pi) === 'mosin' || p.reverse)) { /* 第 299 輪：倒車卡也走這條（用一次就沒了） */
        const rev = godOf(state, pi) !== 'mosin'; if (rev) p.reverse = false; /* 第 285 輪：魔神仔附身，擲骰子往回走（只改走的方向，點數、同點再擲都照舊；不碰路障和神明，經過起點不領薪水） */
        ev.push({ t: 'status', p: pi, kind: rev ? 'reverseBack' : 'mosinBack', n: steps });
        moveTo(state, pi, null, ev, { back: steps });
        land(state, pi, ev);
        break;
      }
      if (walk(state, pi, steps, ev)) land(state, pi, ev);
      break;
    }
    case 'card': useCard(state, pi, a, ev); break;
    case 'shopBuy':
      pay(state, pi, null, shopPrice(state, a.card), ev, `買 ${ITEMS[a.card].name}${shopPrice(state, a.card) !== ITEMS[a.card].price ? '・特價' : ''}`);
      p.hand.push(a.card); ev.push({ t: 'gain', p: pi, card: a.card, how: 'shop' });
      state.shop = null; state.shopSale = null; finishLanding(state, ev); break;
    case 'useCharm': p.charms--; p.jail = 0; ev.push({ t: 'free', p: pi, how: 'charm' }); break;
    case 'payJail':
      pay(state, pi, null, CONFIG.jailFee, ev, '付錢提早結束颱風假');
      p.jail = 0; ev.push({ t: 'free', p: pi, how: 'pay' }); break;
    case 'wait': p.jail = 0; state.phase = 'manage'; ev.push({ t: 'free', p: pi, how: 'wait' }); break;
    case 'buy': {
      const sq = p.pos;
      pay(state, pi, null, buyPrice(state, pi, sq), ev, `買下 ${BOARD[sq].name}`);
      state.owner[sq] = pi;
      ev.push({ t: 'buy', p: pi, sq });
      finishLanding(state, ev);
      break;
    }
    case 'fork': { // 岔路口選方向（n：1 山路、0 沿海），接著把剩下的步數走完
      ev.push({ t: 'forkPick', p: pi, n: a.n });
      if (walk(state, pi, state.walk.left, ev, a.n)) land(state, pi, ev);
      break;
    }
    case 'lotto': { // 買一張彩券，當場開獎
      pay(state, pi, null, CONFIG.lottoPrice, ev, '買彩券');
      drawLotto(state, pi, ev);
      finishLanding(state, ev);
      break;
    }
    case 'answer': { /* 台灣冷知識：選了畫面上第 n 個選項；order[n] 是 0 就是正確答案 */
      const qz = state.quiz, pick = qz.order[a.n], ok = pick === 0;
      ev.push({ t: 'quiz', p: pi, q: qz.q, pick, ok, order: qz.order }); /* order：題目卡照同樣順序再秀一次、標出選了哪個 */
      if (ok) fromBank(state, pi, CONFIG.quizPrize, ev, '台灣冷知識答對了');
      state.quiz = null;
      finishLanding(state, ev);
      break;
    }
    case 'guess': { // 遊戲攤：擲兩顆骰子猜大小，8 以上算大、6 以下算小，7 算莊家贏
      const [d1, d2] = rollDice(state), sum = d1 + d2;
      const twin = a.n === 2; // n＝2：猜兩顆一樣（機率 1/6，獎金比較大）
      const win = twin ? d1 === d2 : a.n ? sum >= 8 : sum <= 6;
      state.lastDice = [d1, d2];
      ev.push({ t: 'dice', p: pi, d1, d2, game: true }, { t: 'game', p: pi, hi: a.n === 1, twin, sum, win });
      if (win) fromBank(state, pi, twin ? CONFIG.gameTwinPrize : CONFIG.gamePrize, ev, twin ? '遊戲攤猜中同點' : '遊戲攤猜對了');
      finishLanding(state, ev);
      break;
    }
    case 'pass': state.shop = null; state.shopSale = null; finishLanding(state, ev); break;
    case 'build':
      pay(state, pi, null, buildCost(state, pi, a.sq), ev, `${s.name} 升級`);
      state.level[a.sq]++; ev.push({ t: 'build', p: pi, sq: a.sq, level: state.level[a.sq] });
      if (state.slowBuild) (state.builtNow = state.builtNow || []).push(a.sq);
      break;
    case 'sell':
      state.level[a.sq]--; fromBank(state, pi, s.cost / 2, ev, `${s.name} 拆除`);
      ev.push({ t: 'sell', p: pi, sq: a.sq, level: state.level[a.sq] }); break;
    case 'mortgage':
      state.mort[a.sq] = true; fromBank(state, pi, s.price / 2, ev, `${s.name} 抵押`);
      ev.push({ t: 'mortgage', p: pi, sq: a.sq }); break;
    case 'unmortgage':
      pay(state, pi, null, unmortgageCost(a.sq), ev, `${s.name} 贖回`);
      state.mort[a.sq] = false; ev.push({ t: 'unmortgage', p: pi, sq: a.sq }); break;
    case 'stockBuy': {
      const price = state.stocks[a.n].price;
      pay(state, pi, null, price, ev, `買 ${STOCKS[a.n].name} 股票`);
      p.shares[a.n]++; state.trades++;
      ev.push({ t: 'trade', p: pi, n: a.n, buy: true, price });
      break;
    }
    case 'stockSell': {
      const price = state.stocks[a.n].price;
      p.shares[a.n]--;
      if (state.phase !== 'debt') state.trades++;
      fromBank(state, pi, price, ev, `賣 ${STOCKS[a.n].name} 股票`);
      ev.push({ t: 'trade', p: pi, n: a.n, buy: false, price });
      break;
    }
    case 'bankrupt': goBankrupt(state, pi, ev); nextPlayer(state, ev); break;
    case 'endTurn':
      p.turns++;
      if (p.god && --p.god.left <= 0) { ev.push({ t: 'godLeave', p: pi, id: p.god.id }); p.god = null; }
      nextPlayer(state, ev); break;
  }
  // 欠債階段：籌到錢就自動還清
  if (state.phase === 'debt' && state.debt && !p.bankrupt && p.cash >= state.debt.owed) {
    const { owed, to, why } = state.debt;
    state.debt = null;
    pay(state, pi, to, owed, ev, why && /過路費$/.test(why) ? `還清 ${why}` : '還清欠款');
    finishLanding(state, ev);
  } else if (state.phase === 'debt' && p.bankrupt) {
    nextPlayer(state, ev); // 付不出來、直接破產
  }
  return ev;
}
