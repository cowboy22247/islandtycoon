// 電腦對手：從 legalActions 裡挑一個動作。規則簡單，夠當陪玩。
import { BOARD, CONFIG, ITEMS, GODS, STOCKS, GROUP_SQUARES, pathFrom, prevSq } from './data.js?v=425';
import { legalActions, questProgress, sameTeam, unmortgageCost, rentOf, rentFor, netWorth, isOwnable, buyoutCost, buyPrice, buildCost, salaryOf, jackpotOf, shopPrice, windMovers } from './engine.js?v=425';

const N = BOARD.length;
const WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]; // 兩顆骰子擲出各點數的組合數

// 停在某一格對這位玩家有多好（正＝好，負＝要付錢）
function landScore(state, pi, sq) {
  const p = state.players[pi], s = BOARD[sq], o = state.owner[sq];
  const god = p.god ? p.god.id : null;
  if (isOwnable(sq)) {
    if (o < 0) return p.cash - buyPrice(state, pi, sq) >= 100 ? s.price * 0.35 : 0;
    if (o === pi) return 10;
    return p.freeRent || god === 'caishen' ? 0 : -rentFor(state, sq, pi);
  }
  if (s.type === 'gotojail') return god === 'mazu' ? 0 : -120;
  if (s.type === 'card' || s.type === 'shop') return 20;
  if (s.type === 'bank') return Math.min(CONFIG.bankMax, p.cash * CONFIG.bankRate);
  if (s.type === 'lotto') return 40;
  if (s.type === 'game') return 60;
  if (s.type === 'temple') return god && GODS[god].good ? 30 : 110;
  return 0;
}
// 往前走 n 步，路上會遇到的神明值多少（好神加分、壞神扣分）
function godPath(state, path) {
  let v = 0;
  for (const sq of path) {
    const g = state.gods.find((x) => x.sq === sq);
    if (g) v = GODS[g.id].good ? 130 : -130; // 遇到兩位時後面那位留下
  }
  return v;
}
// 走某條路 n 步值多少：落點好壞＋會不會過起點＋路上的神明
function pathScore(state, pi, from, n, side) {
  const path = pathFrom(from, n, side);
  return landScore(state, pi, path[n - 1]) + (path.includes(0) ? salaryOf(state, pi) : 0) + godPath(state, path) + goalPath(state, pi, path);
}
// 路上有目的地就加分；貧窮神在身上、路上有別人可以甩掉也加分
function goalPath(state, pi, path) {
  let v = state.goalOn && path.includes(state.goal) ? CONFIG.goalPrize : 0;
  if (state.poor === pi && path.some((sq) => state.players.some((q, i) => i !== pi && !q.bankrupt && q.pos === sq))) v += 120;
  return v;
}
// 會經過岔路口的話，兩條路挑比較好的那條
const stepScore = (state, pi, from, n) => Math.max(pathScore(state, pi, from, n, 0), state.forkOn ? pathScore(state, pi, from, n, 1) : -1e9);
// 從某一格往前擲一次骰子的期望值
function outlook(state, pi, from, extra = 0) { /* extra：第 317 輪 YouBike 卡多騎幾步 */
  let v = 0;
  const jam = state.news && state.news.id === 'jam'; /* 新聞「連假大塞車」：擲幾點少走 2 步（最少 1 步） */
  const mosin = state.players[pi].god && state.players[pi].god.id === 'mosin'; /* 第 286 輪：魔神仔附身時擲骰子往回走，期望值要照往回算（不然電腦不會拿遙控骰子脫身） */
  for (let n = 2; n <= 12; n++) { const k = extra + (jam ? Math.max(1, n - 2) : state.news && state.news.id === 'run' ? n + 2 : n); v += (WAYS[n] / 36) * (mosin ? backScore(state, pi, from, k) : stepScore(state, pi, from, k)); }
  return v;
}
/* 第 299 輪：往回擲一次骰子的期望值（倒車卡用） */
function backLook(state, pi, from) {
  let v = 0;
  const jam = state.news && state.news.id === 'jam';
  for (let n = 2; n <= 12; n++) { const k = jam ? Math.max(1, n - 2) : state.news && state.news.id === 'run' ? n + 2 : n; v += (WAYS[n] / 36) * backScore(state, pi, from, k); }
  return v;
}
/* 第 286 輪：往回走 n 格只看落點（跟引擎一樣：不領薪水、不碰神明和目的地） */
function backScore(state, pi, from, n) {
  let sq = from;
  for (let k = 0; k < n; k++) sq = prevSq(sq);
  return landScore(state, pi, sq);
}

function chooseCard(state, cards) {
  const pi = state.cur, P = state.players, p = P[pi];
  if (state.teams) cards = cards.filter((a) => !(ITEMS[a.card].hostile && a.target != null && sameTeam(state, pi, a.target))); // 不對隊友出壞卡
  const of = (id) => cards.filter((a) => a.card === id);
  const worth = (i) => netWorth(state, i);
  const leader = (list) => list.slice().sort((a, b) => worth(b.target) - worth(a.target))[0];
  const myBest = Math.max(0, ...state.owner.map((o, sq) => (o === pi ? rentOf(state, sq) : 0)));
  const theirBest = Math.max(0, ...state.owner.map((o, sq) => (o >= 0 && o !== pi ? rentOf(state, sq) : 0)));
  let a;

  if (p.god && !GODS[p.god.id].good && (a = leader(of('sendgod')))) return a; // 壞神送給最有錢的對手
  if (state.news && state.news.id === 'twins' && (a = of('lucky')[0]) && !p.jail && !p.stay && !p.slow && (state.doubles || 0) < 2) return a; /* 骰子節：幸運骰保證同點、能領獎金，排第一個用 */
  if ((a = of('shield')[0])) return a;
  if ((a = of('subsidy')[0]) && state.owner.filter((o) => o === pi).length >= 2) return a;
  if ((a = of('pine')[0])) return a;
  if ((a = of('scratch')[0])) return a;
  if ((a = of('skylamp')[0])) return a; /* 第 331 輪：天燈卡穩賺，拿到就放 */
  if ((a = of('raffle')[0])) return a; /* 第 372 輪：尾牙抽獎不花錢、主辦人點數 +1，拿到就辦 */
  { /* 第 383 輪：財經名嘴：喊自己手上最值錢的那檔；手上沒股票就先留著 */
    const tips = of('pundit').filter((x) => p.shares && p.shares[x.stock] > 0).sort((x, y) => p.shares[y.stock] * state.stocks[y.stock].price - p.shares[x.stock] * state.stocks[x.stock].price);
    if (tips.length) return tips[0];
  }
  if ((a = of('peek')[0]) && p.hand.length >= 3) return a; /* 內線消息：手牌快滿時用掉 */
  if ((a = of('reverse')[0]) && !p.stay && !p.slow && backLook(state, pi, p.pos) > outlook(state, pi, p.pos) + 80) return a; /* 第 299 輪：倒車卡：往回走明顯比較好（前面都是對手的貴地）才用 */
  if ((a = of('bike')[0]) && !p.jail && !p.stay && !p.slow && !p.reverse && outlook(state, pi, p.pos, 2) > outlook(state, pi, p.pos) + 30) return a; /* 第 317 輪：YouBike 卡：多騎 2 步明顯比較好才用 */
  if ((a = of('lucky')[0]) && !p.jail && !p.stay && !p.slow && (state.doubles || 0) < 2) return a; // 已經連兩次同點時不用（第三次同點會被送去放颱風假）
  if ((a = of('upgrade').sort((x, y) => BOARD[y.sq].price - BOARD[x.sq].price)[0])) return a;
  if ((a = of('demolish').sort((x, y) => rentOf(state, y.sq) - rentOf(state, x.sq))[0])) return a;
  if ((a = of('buyout')[0]) && p.cash - buyoutCost(p.pos) >= 250) return a;
  if ((a = of('free')[0]) && theirBest >= 120) return a;
  if ((a = of('double')[0]) && myBest >= 120) return a;

  // 對手正站在我的地上：讓他再付一次
  a = of('stay').filter((x) => x.target !== pi && state.owner[P[x.target].pos] === pi && rentOf(state, P[x.target].pos) >= 80)
    .sort((x, y) => rentOf(state, P[y.target].pos) - rentOf(state, P[x.target].pos))[0];
  if (a) return a;

  if ((a = of('bag')[0]) && p.hand.length <= CONFIG.handMax - 2) return a; // 福袋：有兩格空位才開
  // 拉客卡：我站在自己很貴的地上，把最有錢的對手拉過來
  if (state.owner[p.pos] === pi && rentOf(state, p.pos) >= 150 && (a = of('pull').sort((x, y) => P[y.target].cash - P[x.target].cash)[0])) return a;
  // AA 制：對方現金比我多很多才划算；查稅：找現金最多的
  if ((a = of('aa').sort((x, y) => P[y.target].cash - P[x.target].cash)[0]) && P[a.target].cash - p.cash >= 500) return a;
  if ((a = of('audit').sort((x, y) => P[y.target].cash - P[x.target].cash)[0]) && P[a.target].cash >= 1000) return a;

  // 這幾張拿來對付領先的人
  const ahead = (x) => worth(x.target) >= worth(pi) * 0.9;
  const giftJail = (x) => !!(state.questsOn && state.quests && state.quests[x.target] && state.quests[x.target].id === 'jail' && !state.quests[x.target].done); /* 第 378 輪：對方的任務是「賺到颱風假」而且還沒完成，就別用颱風卡送他去，不然等於送他任務獎金 */
  if ((a = leader(of('typhoon').filter(ahead).filter((x) => !giftJail(x))))) return a;
  if ((a = leader(of('rob').filter((x) => P[x.target].cash >= CONFIG.robAmount)))) return a;
  /* 骰子對決：輸贏一半一半，落後的時候才賭，找領先又有錢的人 */
  if (p.cash >= CONFIG.duelAmount && (a = leader(of('duel').filter((x) => ahead(x) && P[x.target].cash >= CONFIG.duelAmount)))) return a;
  if ((a = leader(of('turtle').filter(ahead)))) return a;
  if (p.hand.length <= CONFIG.handMax - 1 && (a = of('steal').sort((x, y) => P[y.target].hand.length - P[x.target].hand.length)[0])) return a;
  /* 第 284 輪：交換禮物：對手手上比我（扣掉這張）多 2 張以上才換，找卡最多的 */
  if ((a = of('exchange').sort((x, y) => P[y.target].hand.length - P[x.target].hand.length)[0]) && P[a.target].hand.length >= p.hand.length + 1) return a;

  // 路障放在自己最貴的地上
  a = of('block').filter((x) => state.owner[x.sq] === pi && rentOf(state, x.sq) >= 100)
    .sort((x, y) => rentOf(state, y.sq) - rentOf(state, x.sq))[0];
  if (a) return a;

  // 會移動的卡：比「照常擲骰」的期望值好很多才用
  const base = outlook(state, pi, p.pos);
  const moves = [
    ...of('dice').map((x) => ({ a: x, v: stepScore(state, pi, p.pos, x.n) })),
    ...of('fly').map((x) => ({ a: x, v: landScore(state, pi, x.sq) + goalPath(state, pi, [x.sq]) })),
    ...of('gps').map((x) => ({ a: x, v: landScore(state, pi, state.goal) + goalPath(state, pi, [state.goal]) })),
    ...of('agent').map((x) => { const pool = BOARD.map((_, sq) => sq).filter((sq) => BOARD[sq].type === 'prop' && state.owner[sq] < 0 && sq !== p.pos); return { a: x, v: pool.reduce((t, sq) => t + landScore(state, pi, sq), 0) / pool.length }; }), /* 第 361 輪：房仲帶看卡看空地的平均分 */
    ...of('swap').map((x) => ({ a: x, v: outlook(state, pi, P[x.target].pos) - 40 })),
    ...of('wind').map((x) => { const mv = windMovers(state), k = mv.indexOf(pi); return { a: x, v: outlook(state, pi, P[mv[(k + 1) % mv.length]].pos) - 30 }; }), /* 大風吹卡：自己會搬到下一位的位置 */
  ].sort((x, y) => y.v - x.v);
  if (moves.length && moves[0].v - base >= 90) return moves[0].a;
  return null;
}

// 電腦個性：同樣的打法，但每個角色願意留多少現金不一樣（buy＝買地後至少留多少、build＝蓋房後至少留多少、lotto＝買彩券的門檻）
export const PERSONA = {
  xigua: { name: '穩紮穩打', buy: 100, build: 250, lotto: 200 },
  guabao: { name: '愛衝愛買', buy: 30, build: 180, lotto: 120 },
  roubao: { name: '蓋房狂', buy: 120, build: 150, lotto: 300 },
  bobo: { name: '愛賭一把', buy: 100, build: 260, lotto: 60 },
  capy: { name: '佛系保守', buy: 120, build: 260, lotto: 300 },
  bear: { name: '愛到處跑', buy: 140, build: 280, lotto: 220 },
  magpie: { name: '愛湊熱鬧', buy: 90, build: 220, lotto: 160 },
  shihu: { name: '神出鬼沒', buy: 80, build: 230, lotto: 180 },
  monkey: { name: '調皮搗蛋', buy: 70, build: 210, lotto: 140 },
  deer: { name: '溫和穩重', buy: 110, build: 240, lotto: 200 }, /* 第 304 輪 */
  turtle: { name: '慢條斯理', buy: 100, build: 230, lotto: 180 }, /* 第 321 輪 */
  buffalo: { name: '勤勞踏實', buy: 90, build: 220, lotto: 240 }, /* 第 385 輪：買地留 90（比西瓜君積極一點，地越多越常回自己的地巡田水）；skill_stats 9000 局開特長 1.00、關特長 1.00 */
};
const personaOf = (p) => PERSONA[p.char] || PERSONA.xigua;

export function chooseAction(state) {
  const acts = legalActions(state);
  if (state.phase === 'mini') return { ...acts[0], auto: true }; // 小遊戲要真人自己玩；輪到電腦代打就照電腦水準給分
  const p = state.players[state.cur];
  const pick = (type) => acts.filter((a) => a.type === type);
  // 簡單電腦：大約四成的回合在發呆（不買地、不蓋房、不出卡），而且不逛商店、不玩股票、蓋房前留比較多現金。
  // 用回合數和位置算，不動到亂數種子，同一回合裡問幾次答案都一樣。
  const easy = !!p.easy;
  const qp = questProgress(state, state.cur);
  const quest = qp && !qp.done && !easy ? qp.id : null; // 還沒完成的個人任務（簡單電腦不管任務）
  const lazy = easy && ((Math.imul(p.turns + 3, 2654435761) ^ Math.imul(p.pos + 11, 40503)) >>> 0) % 100 < 40;

  if (state.phase === 'buy') {
    const price = buyPrice(state, state.cur, p.pos);
    // 任務是「大地主」或「鐵道迷」而且這格剛好算數：錢夠就買，不留預備金
    const want = (quest === 'lands' && BOARD[p.pos].type === 'prop') || (quest === 'stations' && BOARD[p.pos].type === 'station');
    // 這塊是某一組的最後一塊、其他幾塊都在同一個人手上：是自己的就湊齊，是對手的就擋下來（簡單電腦不會想這麼多）
    const grp = BOARD[p.pos].group && GROUP_SQUARES[BOARD[p.pos].group];
    const others = grp ? grp.filter((x) => x !== p.pos).map((x) => state.owner[x]) : [];
    let key = !easy && others.length >= 1 && others.every((o) => o >= 0 && o === others[0]) && (others[0] === state.cur || (grp.length >= 3 && !(state.teams && sameTeam(state, state.cur, others[0])))); // 組隊時不擋隊友
    if (!easy && state.easySet && grp && grp.length >= 3) { // 簡單集滿：拿到 n-1 塊就算集滿 → 「這塊一買自己就湊滿」或「對手再拿這塊就湊滿」才是關鍵
      const need = grp.length - 1, cnt = (o) => others.filter((x) => x === o).length;
      const mine = cnt(state.cur) + 1 >= need && cnt(state.cur) < need;
      const block = [...new Set(others.filter((o) => o >= 0 && o !== state.cur))].some((o) => cnt(o) < need && cnt(o) + 1 >= need && !(state.teams && sameTeam(state, state.cur, o)));
      key = mine || block;
    }
    return pick('buy').length && !lazy && p.cash - price >= (want || key ? 0 : personaOf(p).buy) ? { type: 'buy' } : { type: 'pass' };
  }

  if (state.phase === 'shop') {
    if (easy) return { type: 'pass' };
    const want = ['upgrade', 'demolish', 'dice', 'shield', 'free', 'double', 'typhoon', 'turtle', 'subsidy', 'rob'];
    const buy = pick('shopBuy').filter((a) => p.cash - shopPrice(state, a.card) >= 350 && (want.includes(a.card) || state.shopSale === a.card)) // 特價的那張不管是什麼都想買
      .sort((a, b) => want.indexOf(a.card) - want.indexOf(b.card))[0];
    return buy || { type: 'pass' };
  }

  if (state.phase === 'fork') { // 山路比較快繞回起點，落點沒有差太多就走山路
    const n = state.walk.left;
    return { type: 'fork', n: pathScore(state, state.cur, p.pos, n, 1) >= pathScore(state, state.cur, p.pos, n, 0) - 40 ? 1 : 0 };
  }
  if (state.phase === 'lotto') { // 頭獎累積到 900 以上，連保守的電腦也想買一張
    const need = jackpotOf(state) >= 900 || quest === 'lottos' ? Math.min(personaOf(p).lotto, 100) : personaOf(p).lotto; /* 有「樂透迷」任務也比較想買 */
    return pick('lotto').length && p.cash >= need ? { type: 'lotto' } : { type: 'pass' };
  }
  if (state.phase === 'game') return { type: 'guess', n: (state.rng >>> 3) & 1 }; // 大小機率一樣，隨便猜
  if (state.phase === 'quiz') { /* 台灣冷知識：電腦六成答對、簡單電腦四成（看亂數狀態決定，不動亂數） */
    const right = state.quiz.order.indexOf(0), r = (state.rng >>> 7) % 100;
    return { type: 'answer', n: r < (p.easy ? 40 : 60) ? right : (right + 1 + (r & 1)) % 3 };
  }

  if (state.phase === 'debt') {
    // 先抵押便宜的空地，沒空地才拆最便宜的房子
    const stocks = pick('stockSell').sort((a, b) => state.stocks[b.n].price - state.stocks[a.n].price); // 先賣股票，最貴的先賣
    if (stocks.length) return stocks[0];
    const morts = pick('mortgage').sort((a, b) => BOARD[a.sq].price - BOARD[b.sq].price);
    if (morts.length) return morts[0];
    const sells = pick('sell').sort((a, b) => BOARD[a.sq].cost - BOARD[b.sq].cost);
    if (sells.length) return sells[0];
    return { type: 'bankrupt' };
  }

  // roll / manage 階段：先處理颱風假
  if (state.phase === 'roll' && p.jail) {
    if (pick('useCharm').length) return { type: 'useCharm' };
    if (pick('payJail').length && p.cash > 300 && p.turns < state.maxRounds * 0.5) return { type: 'payJail' };
    return { type: 'wait' };
  }
  const cards = pick('card');
  if (cards.length && !lazy) { const c = chooseCard(state, cards); if (c) return c; }
  const reserve = easy ? 500 : quest === 'tower' ? 120 : personaOf(p).build; // 任務是「摩天樓」就比較敢蓋；平常看角色個性
  const builds = (lazy ? [] : pick('build'))
    .filter((a) => p.cash - buildCost(state, state.cur, a.sq) >= reserve)
    .sort((a, b) => BOARD[b.sq].price - BOARD[a.sq].price);
  if (builds.length) return builds[0];
  const unm = pick('unmortgage')
    .filter((a) => p.cash - unmortgageCost(a.sq) >= reserve + 200)
    .sort((a, b) => BOARD[b.sq].price - BOARD[a.sq].price);
  if (unm.length) return unm[0];
  // 股票：新聞看漲或跌到便宜就買，漲高了或新聞看跌就賣；走完再買，免得錢不夠付過路費
  if (state.stocksOn && !easy) {
    const nw = state.news ? state.news.id : state.stockNews;
    const tip = (i) => STOCKS[i].news[nw] || 0;
    const sell = pick('stockSell').filter((a) => tip(a.n) < 0 || (tip(a.n) === 0 && state.stocks[a.n].price >= 125))
      .sort((a, b) => state.stocks[b.n].price - state.stocks[a.n].price)[0];
    if (sell) return sell;
    if (state.phase === 'manage') {
      const buy = pick('stockBuy').filter((a) => p.cash - state.stocks[a.n].price >= 500 && tip(a.n) >= 0 && (tip(a.n) > 0 || state.stocks[a.n].price <= 85))
        .sort((a, b) => tip(b.n) - tip(a.n) || state.stocks[a.n].price - state.stocks[b.n].price)[0];
      if (buy) return buy;
    }
  }
  return state.phase === 'roll' ? { type: 'roll' } : { type: 'endTurn' };
}
