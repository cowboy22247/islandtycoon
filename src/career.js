// 生涯紀錄：這台裝置上玩過幾局、贏幾局、最高總資產、收集過哪些稱號。只存在瀏覽器裡，不會傳出去。
// 存不了（無痕視窗之類）就當作沒有紀錄，不影響遊戲。
const KEY = 'islandtycoon.career';
const blank = () => ({ games: 0, wins: 0, best: 0, streak: 0, bestStreak: 0, awards: {}, chars: {}, last: '' }); // streak＝現在連勝幾局；chars＝用哪個角色贏過幾次

export function careerLoad() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(KEY)); } catch { /* 沒有或壞掉就重來 */ }
  if (!c || typeof c !== 'object') return blank();
  const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const out = { games: num(c.games), wins: num(c.wins), best: num(c.best), streak: num(c.streak), bestStreak: num(c.bestStreak), awards: {}, chars: {}, last: String(c.last || '').slice(0, 200) };
  for (const f of ['awards', 'chars']) if (c[f] && typeof c[f] === 'object') for (const [k, v] of Object.entries(c[f])) if (/^[a-z]{1,12}$/.test(k) && num(v) > 0) out[f][k] = num(v);
  return out;
}

// 一局結束記一次。key 用來認「是不是同一局」，重新整理或重連不會重複記。回傳有沒有記進去。
export function careerRecord({ key, won, worth, awards, chars, icon, day, laps }) {
  const c = careerLoad();
  if (!key) return false;
  const k = String(key).slice(0, 200); // 比對和存檔用同一個樣子，數字或太長的 key 才不會每次都被當成新的一局
  if (c.last === k) return false;
  c.last = k;
  c.games++;
  if (won) c.wins++;
  c.streak = won ? c.streak + 1 : 0;
  c.bestStreak = Math.max(c.bestStreak, c.streak);
  c.best = Math.max(c.best, Math.floor(worth) || 0);
  for (const id of awards || []) c.awards[id] = (c.awards[id] || 0) + 1;
  if (won) for (const id of new Set(chars || [])) if (/^[a-z]{1,12}$/.test(id)) c.chars[id] = (c.chars[id] || 0) + 1; // 這局贏的人用的角色
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { return false; }
  recentAdd({ won, worth, icon, day }); /* 第 308 輪：最近 5 局 */
  lapsAdd(laps); /* 第 318 輪：累計環島圈數 */
  return true;
}

/* 第 308 輪：最近 5 局（生涯紀錄頁「📅 最近 5 局」）：贏了沒、總資產、日期、自己用的角色圖示；記在這台裝置 */
const RKEY = 'islandtycoon.recent';
const recentClean = (x) => ({ won: !!x.won, worth: Number.isFinite(x.worth) && x.worth > 0 ? Math.floor(x.worth) : 0,
  day: /^\d{4}-\d{2}-\d{2}$/.test(x.day) ? x.day : '', icon: Array.from(typeof x.icon === 'string' ? x.icon.replace(/[<>&"'`\\]/g, '') : '').slice(0, 4).join('') });
export function recentLoad() {
  let a = null;
  try { a = JSON.parse(localStorage.getItem(RKEY)); } catch { /* 壞掉就當沒有 */ }
  return Array.isArray(a) ? a.filter((x) => x && typeof x === 'object').slice(-5).map(recentClean) : [];
}
/* 第 318 輪：生涯累計環島圈數（這台裝置的真人每局經過起點幾次加起來）；一局最多算 99 圈，壞資料當 0 */
const LKEY = 'islandtycoon.laps';
export function lapsLoad() {
  let v = 0;
  try { v = JSON.parse(localStorage.getItem(LKEY)); } catch { /* 壞掉就當 0 */ }
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}
function lapsAdd(n) { const k = Number.isFinite(n) && n > 0 ? Math.min(99, Math.floor(n)) : 0; if (!k) return; try { localStorage.setItem(LKEY, JSON.stringify(lapsLoad() + k)); } catch { /* 存不了就算了 */ } }
export const LAP_RANKS = [[5, '🚲 單車環島客'], [20, '🚆 鐵道環島通'], [50, '🛵 環島達人'], [100, '👑 環島傳說']]; /* 第 335 輪：累計環島圈數到了升一級 */
export function lapsRank(n) { let r = ''; for (const [k, name] of LAP_RANKS) if (n >= k) r = name; return r; }
export function lapsNext(n) { const x = LAP_RANKS.find(([k]) => n < k); return x ? { left: x[0] - n, name: x[1] } : null; }
function recentAdd(r) { const a = [...recentLoad(), recentClean(r || {})].slice(-5); try { localStorage.setItem(RKEY, JSON.stringify(a)); } catch { /* 存不了就算了 */ } }
export function careerClear() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(QKEY); localStorage.removeItem(CKEY); localStorage.removeItem(SKEY); localStorage.removeItem(RKEY); localStorage.removeItem(LKEY); localStorage.removeItem(GKEY); } catch { /* 沒差 */ }
}

/* 第 293 輪：景點圖鑑：這台裝置的真人停下來過哪些景點（存名字，棋盤順序改了也不會亂）。跟生涯紀錄分開存、一起清 */
const SKEY = 'islandtycoon.spots';
const sok = (s) => typeof s === 'string' && s.length > 0 && s.length <= 12 && !/[<>&"]/.test(s);
export function spotsLoad() {
  let a = null;
  try { a = JSON.parse(localStorage.getItem(SKEY)); } catch { /* 沒有或壞掉就當沒去過 */ }
  return Array.isArray(a) ? [...new Set(a.filter(sok))] : [];
}
/* 第 298 輪：每日挑戰連續天數。day 是 YYYY-MM-DD（本機日期） */
export function dayBefore(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  const t = new Date(y, m - 1, d - 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
/* 第 307 輪：每日挑戰按「📋 複製成績」時放在第二行：日期、我的總資產、連續天數（紀錄是今天的、2 天以上才寫） */
export function dailyShareLine(day, worth, streak) {
  if (!day) return '';
  const w = Number.isFinite(worth) && worth > 0 ? Math.round(worth) : 0;
  const n = streak && streak.last === day && Number.isFinite(streak.n) ? Math.floor(streak.n) : 0;
  return `🗓️ 每日挑戰 ${day}｜我拿到 $${w}${n >= 2 ? `｜🔥 連續 ${n} 天` : ''}（同一天大家骰運一樣，來比比看）`;
}
export function streakNext(prev, day) {
  const last = prev && typeof prev.last === 'string' ? prev.last : '';
  const n = prev && Number.isFinite(prev.n) && prev.n > 0 ? Math.floor(prev.n) : 0;
  if (last === day && n) return { last: day, n };
  return { last: day, n: last === dayBefore(day) && n ? n + 1 : 1 };
}

export function spotsAdd(names) { /* 回傳這次新收進來的景點；去過的、壞資料不算 */
  const have = spotsLoad(), add = [...new Set((names || []).filter((s) => sok(s) && !have.includes(s)))];
  if (!add.length) return [];
  try { localStorage.setItem(SKEY, JSON.stringify([...have, ...add])); } catch { return []; }
  return add;
}

/* 第 371 輪：神明圖鑑：這台裝置的真人被哪些神明附身過（存 data.js GODS 的 id；好神壞神、被送神符送來的都算）。跟生涯紀錄分開存、一起清 */
const GKEY = 'islandtycoon.gods';
const gok = (s) => typeof s === 'string' && /^[a-z]{1,16}$/.test(s);
export function godsLoad() {
  let a = null;
  try { a = JSON.parse(localStorage.getItem(GKEY)); } catch { /* 沒有或壞掉就當沒遇過 */ }
  return Array.isArray(a) ? [...new Set(a.filter(gok))] : [];
}
export function godsAdd(ids) { /* 回傳這次新遇到的神明；遇過的、壞資料不算 */
  const have = godsLoad(), add = [...new Set((ids || []).filter((s) => gok(s) && !have.includes(s)))];
  if (!add.length) return [];
  try { localStorage.setItem(GKEY, JSON.stringify([...have, ...add])); } catch { return []; }
  return add;
}

/* 冷知識圖鑑：這台裝置的真人答對過哪幾題（題號＝data.js QUIZ 的順序，所以題庫只往後加、不插中間）。跟生涯紀錄分開存、一起清 */
const QKEY = 'islandtycoon.quiz';
const qok = (n) => Number.isInteger(n) && n >= 0 && n < 1000;
export function quizLoad() {
  let a = null;
  try { a = JSON.parse(localStorage.getItem(QKEY)); } catch { /* 沒有或壞掉就當沒學過 */ }
  return Array.isArray(a) ? [...new Set(a.filter(qok))].sort((x, y) => x - y) : [];
}
export function quizLearn(ids) { /* 回傳這次新學會幾題；學過的、壞資料不算 */
  const have = quizLoad(), add = [...new Set((ids || []).filter((n) => qok(n) && !have.includes(n)))];
  if (!add.length) return 0;
  try { localStorage.setItem(QKEY, JSON.stringify([...have, ...add])); } catch { return 0; }
  return add.length;
}
export function quizUnlocked(skins, add) { /* 這次新學會 add 題、剛好跨過圖鑑門檻的骰子（學霸骰）；沒有就空陣列 */
  const n = quizLoad().length;
  return add > 0 ? (skins || []).filter((d) => d.quiz && n - add < d.quiz && n >= d.quiz) : [];
}

// AWARDS 從 engine 傳進來、CHARACTERS 從 data 傳進來（這個檔不想依賴其他檔）
/* 草地上發現石虎（點到跑過去的那隻）幾次：純收集，記在這台裝置 */
const CKEY = 'islandtycoon.critter';
export function critterLoad() { let n = 0; try { n = Number(localStorage.getItem(CKEY)); } catch { /* 沒有就是 0 */ } return Number.isInteger(n) && n > 0 ? Math.min(n, 99999) : 0; }
export const CRITTER_RANKS = [[3, '🔭 石虎觀察員'], [10, '🌿 石虎守護者'], [30, '🏅 石虎大使']]; /* 第 266 輪：發現次數到了升一級 */
export function critterRank(n) { let r = ''; for (const [k, name] of CRITTER_RANKS) if (n >= k) r = name; return r; }
export function critterAdd() { const n = critterLoad() + 1; try { localStorage.setItem(CKEY, String(n)); } catch { /* 存不了就算了 */ } return n; }
export function careerHTML(AWARDS, CHARACTERS = [], QUIZ = [], SPOTS = {}, GODS = {}) {
  const c = careerLoad(), learned = quizLoad().filter((n) => n < QUIZ.length);
  const got = AWARDS.filter((a) => c.awards[a.id]).length;
  const rate = c.games ? Math.round((100 * c.wins) / c.games) : 0;
  const stat = (label, value) => `<div class="cstat"><b>${value}</b><span>${label}</span></div>`;
  const cn = critterLoad(), cr = critterRank(cn), cnext = CRITTER_RANKS.find(([k]) => k > cn);
  const ctip = !cn ? '棋盤中間的草地偶爾有石虎跑過，點牠一下' : `石虎是保育類，看到要慢慢開喔${cnext ? `。再發現 ${cnext[0] - cn} 次升「${cnext[1]}」` : ''}`;
  return `<h2>🏅 生涯紀錄</h2>
    <p class="sub" style="text-align:center">只記這台裝置上真人玩完的局</p>
    <div class="cstats">${stat('玩過', `${c.games} 局`)}${stat('獲勝', `${c.wins} 局`)}${stat('勝率', `${rate}%`)}${stat('最高總資產', `$${c.best}`)}${stat('目前連勝', `${c.streak} 局`)}${stat('最長連勝', `${c.bestStreak} 局`)}</div>
    ${(() => { const n = lapsLoad(); return n ? `<div class="hsec"><b>🏁 累計環島 ${n} 圈${lapsRank(n) ? `｜${lapsRank(n)}` : ''}</b>（經過起點一次算一圈；自行車環島一圈大約 970 公里，等於騎了 ${(n * 970).toLocaleString()} 公里）${(() => { const x = lapsNext(n); return x ? `<br>🎯 再 ${x.left} 圈升「${x.name}」` : '<br>👑 已經是最高等級'; })()}</div>` : ''; })()} <!-- 第 318 輪 -->
    ${(() => { const r = recentLoad(); return r.length ? `<div class="hsec"><b>📅 最近 ${r.length} 局</b><br>${r.slice().reverse().map((x) => `${x.won ? '🏆' : '▫️'}${x.icon} $${x.worth}${x.day ? `（${x.day.slice(5).replace('-', '/')}）` : ''}`).join('　')}</div>` : ''; })()} <!-- 第 308 輪：最近 5 局，新的在前面 -->
    ${CHARACTERS.length ? `<div class="hsec"><b>🦸 角色勝場 ${CHARACTERS.filter((x) => c.chars[x.id]).length}／${CHARACTERS.length}（每個角色都贏一次看看！）</b>
      <div class="cbadges">${CHARACTERS.map((x) => `<div class="cbadge${c.chars[x.id] ? '' : ' none'}"><i>${x.icon}</i><span>${x.name}</span><em>${c.chars[x.id] ? `贏 ×${c.chars[x.id]}` : '還沒贏過'}</em></div>`).join('')}</div></div>` : ''}
    <div class="hsec"><b>🎖️ 稱號收集 ${got}／${AWARDS.length}</b>
      <div class="cbadges">${AWARDS.map((a) => `<div class="cbadge${c.awards[a.id] ? '' : ' none'}"><i>${a.icon}</i><span>${a.name}</span><em>${c.awards[a.id] ? `×${c.awards[a.id]}` : '還沒拿過'}</em></div>`).join('')}</div>
    </div>
    ${QUIZ.length ? `<div class="hsec"><b>🧠 冷知識圖鑑 ${learned.length}／${QUIZ.length}（籤詩冷知識或小遊戲「快問快答」答對就收進來）</b>
      ${learned.length ? `<details class="cquiz"><summary>看學會的 ${learned.length} 題</summary><ul>${learned.map((n) => `<li>${QUIZ[n].q}<b>${QUIZ[n].a[0]}</b></li>`).join('')}</ul></details>` : '<p class="sub">還沒答對過，抽到籤詩冷知識或玩「快問快答」試試看</p>'}</div>` : ''}
    ${(() => { const all = Object.keys(SPOTS), got = spotsLoad().filter((s) => SPOTS[s]); /* 第 293 輪：景點圖鑑 */
      return all.length ? `<div class="hsec"><b>📍 景點圖鑑 ${got.length}／${all.length}（停下來過的景點就收進來）</b>
      ${got.length ? `<details class="cquiz"><summary>看去過的 ${got.length} 個</summary><ul>${all.filter((s) => got.includes(s)).map((s) => `<li>${s}<b>${SPOTS[s]}</b></li>`).join('')}</ul></details>` : '<p class="sub">還沒去過，開一局停在景點上就會收進來</p>'}</div>` : ''; })()}
    ${(() => { const all = Object.keys(GODS), met = godsLoad().filter((id) => GODS[id]); /* 第 371 輪：神明圖鑑（沒遇過的先不講是誰） */
      return all.length ? `<div class="hsec"><b>🙏 神明圖鑑 ${met.length}／${all.length}（被附身過的神明就收進來，好神壞神都算）</b>
      <div class="cbadges">${all.map((id) => (met.includes(id) ? `<div class="cbadge"><i>${GODS[id].icon}</i><span>${GODS[id].name}</span><em>${GODS[id].good ? '好神' : '壞神'}</em></div>` : '<div class="cbadge none"><i>❓</i><span>？？？</span><em>還沒遇過</em></div>')).join('')}</div>
      ${met.length ? `<details class="cquiz"><summary>看遇過的 ${met.length} 位</summary><ul>${all.filter((id) => met.includes(id)).map((id) => `<li>${GODS[id].icon} ${GODS[id].name}<b>${GODS[id].desc}</b></li>`).join('')}</ul></details>` : '<p class="sub">還沒遇過，開一局走路經過棋盤上的神明就會收進來</p>'}</div>` : ''; })()}
    <div class="hsec"><b>🐆 草地上發現石虎 ${cn} 次${cr ? `　${cr}` : ''}</b>　<span class="sub">${ctip}</span></div>
    <div style="text-align:center;margin-top:12px"><button class="primary" id="helpclose">關閉</button> <button id="careerclear">清除紀錄</button></div>`;
}
// 小遊戲星星：個人最佳跟電腦比（和練習完的評語同一套門檻）：贏過最弱的電腦 1 顆、比一半的電腦強 2 顆、贏過所有電腦 3 顆
export function miniStars(bot, s) {
  if (!Array.isArray(bot) || !Number.isFinite(s)) return 0;
  return s > bot[1] ? 3 : s >= (bot[0] + bot[1]) / 2 ? 2 : s >= bot[0] ? 1 : 0;
}
export const starText = (n) => '⭐'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
