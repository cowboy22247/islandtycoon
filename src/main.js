// 操作介面：3D 棋盤（view3d.js）＋下方的玩家、按鈕、格子說明。同機輪流＋電腦對手。
import { cleanName, QUESTS, QUIZ, BOARD, CARDS, CONFIG, GROUPS, CHARACTERS, ITEMS, GODS, NEWS, STOCKS, POOR, MINIS, RING, FORK, DICE_SKINS, SPOT_FACTS, STATION_FACTS, sparkOf, pickChars, seatSwap, seatDedupe, pathFrom } from './data.js?v=428';
import { createGame, legalActions, applyAction, netWorth, unmortgageCost, ownsGroup, sameAction, buyoutCost, buyPrice, buildCost, rentOf, rentFor, salaryOf, awards, AWARDS, questProgress, teamWorth, wonGame, jackpotOf, shopPrice, goalDist, wantedLead, headlineOf, diceLuck, bigSwing } from './engine.js?v=428';
import { chooseAction } from './bot.js?v=428';
import { createView } from './view3d.js?v=428';
import { playMini, showMiniResult } from './minigames.js?v=428';
import { helpHTML } from './help.js?v=428';
import { sfx, isMuted, setMuted, isMusicOn, setMusic, musicResume } from './sfx.js?v=428';
import { charPreview } from './preview.js?v=428';
import { careerRecord, careerClear, careerHTML, careerLoad, miniStars, starText, quizLearn, quizLoad, quizUnlocked, godsAdd, godsLoad, critterAdd, CRITTER_RANKS, lapsLoad, lapsRank, spotsAdd, spotsLoad, streakNext, dayBefore, dailyShareLine } from './career.js?v=428';
let critFor = null, critThisGame = 0; /* 第 267 輪：這一局點到草地石虎幾次（G 換了就重算），結算精彩時刻用 */
window.addEventListener('critterfound', (e) => { /* 點到草地上的石虎：生涯紀錄「發現石虎」+1；剛好升級就把恭喜字樣交回 view3d 冒在石虎頭上 */
  if (critFor !== G) { critFor = G; critThisGame = 0; } critThisGame++;
  const n = critterAdd(), up = CRITTER_RANKS.find(([k]) => k === n);
  if (up && e.detail) e.detail.up = `🎉 升級「${up[1]}」！（發現 ${n} 次）`;
});
import { createRoom } from './room.js?v=428';
import { openHost, openGuest, randomCode, cleanCode } from './net.js?v=428';
import { qrSvg } from './qr.js?v=428';

const $ = (id) => document.getElementById(id);
const XMAS = new Date().getMonth() === 11 || /[?&]season=xmas/.test(location.search); /* 12 月（或網址加 ?season=xmas）：聖誕樹、聖誕老公公新聞 */
const VER = new URL(import.meta.url).searchParams.get('v') || ''; /* 模組版本（網址上的 ?v=），連線時對版本用 */
const SAVE_KEY = 'islandtycoon.save.v6'; // 規則有改（加了股票），舊存檔不相容
const newsShort = (n) => `${NEWS[n.id].icon} ${NEWS[n.id].name}${n.id === 'fest' && GROUPS[n.group] ? `・${GROUPS[n.group].name}` : ''}`; /* 第 292 輪：新聞列平常只寫名稱，點一下看全文 */
let newsFull = false;
const newsText = (n) => `${NEWS[n.id].icon} ${NEWS[n.id].name}：${n.id === 'fest' ? `「${GROUPS[n.group].name}」區過路費加倍` : NEWS[n.id].desc}`;
const N = BOARD.length;
const BOT_DELAY = 350;

let G = null;       // 遊戲狀態
let log = [];       // 文字紀錄（新的在前）
let selected = null; // 目前點選的格子
let botTimer = null;
let view = null;     // 3D 畫面
let busy = false;    // 動畫播放中，先不收操作
let speed = 1;
let autoDebt = false; // 「幫我自動籌錢」進行中
let stockOpen = false; // 股市面板開著
let cardSel = null;   // 正在看的道具卡（要選對象時會停在這裡）
// 復原上一步：同機模式下，真人剛做的是蓋房／賣房／抵押／贖回／買賣股票（按錯常見、又不靠運氣），可以退回去一次。
// 存的是動作前整份狀態（連亂數種子一起），退回去再做一次結果一樣，沒辦法拿來重抽運氣。after／ver 確認還是同一局、中間沒有別的動作
const UNDOABLE = new Set(['build', 'sell', 'mortgage', 'unmortgage', 'stockBuy', 'stockSell']);
let undoSnap = null;
// 回合間小遊戲
const MINI_LIMIT = 60000; // 連線時最多等這麼久，超過就照電腦水準幫沒交的人給分
let miniUI = null;    // 開著的小遊戲 { n, p, cancel }
let miniReady = null; // 玩完還沒交出去的分數 { n, p, score }
let miniTimer = null, miniForce = false;

// 連線狀態
let mode = 'local';   // local 同機｜host 房主｜guest 客人
let room = null, net = null, roomCode = '', myPi = -1;
let lobby = null;     // 客人看到的大廳 { seats, you }
let waiting = false;  // 客人：動作已送出，等房主回覆
let waitTimer = null, netNote = '', retries = 0, link = null;
let queue = [], pumping = false, pendingGuests = [];
const clientId = (() => { // 每個分頁一個身分，重新整理後還認得，用來重連回原座位
  const make = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
  try {
    let id = sessionStorage.getItem('islandtycoon.client');
    if (!id) { id = make(); sessionStorage.setItem('islandtycoon.client', id); }
    return id;
  } catch { return make(); }
})();
const isMine = (pi) => (mode === 'local' ? !G.players[pi].bot : pi === myPi);
const botControlled = (pi) => mode !== 'guest' && (G.players[pi].bot || (mode === 'host' && room.isOffline(pi)));
const viewer = () => (mode === 'local' ? G.cur : myPi >= 0 ? myPi : G.cur); // 畫面上的金額是算給誰看的：同機＝現在輪到的人，連線＝自己
const snapshot = () => JSON.parse(JSON.stringify(G));

const charOf = (p) => CHARACTERS.find((c) => c.id === p.char) || CHARACTERS[0]; /* 新舊版本混著連線時，舊版不認得的角色先用西瓜君顯示 */
// 房主傳來的東西一律不信任：名字重新過濾、文字要先跳脫才放進網頁
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// scrub：把房主傳來的資料裡每一個字串的網頁符號拿掉（代號、名字、卡片文字都用不到這些符號），數字欄位被塞字串也就無害了
const scrub = (v, depth = 0) => {
  if (typeof v === 'string') return v.replace(/[<>&"'`]/g, '');
  if (v && typeof v === 'object' && depth < 12) for (const k of Object.keys(v)) v[k] = scrub(v[k], depth + 1);
  return v;
};
const safeState = (st) => { scrub(st); if (st && Array.isArray(st.players)) st.players.forEach((p) => { p.name = cleanName(p.name) || '玩家'; }); return st; };
const plain = (i) => `${charOf(G.players[i]).icon}${G.players[i].name}`; // 純文字用（複製成績）
const TEAMS = ['🔴 紅隊', '🔵 藍隊'];
const pname = (i) => `${charOf(G.players[i]).icon}${G.players[i].name}`;

// ───────── 主選單 ─────────
const SEATS_KEY = 'islandtycoon.seats';
function buildSetup() {
  const defaults = ['human', 'bot', 'bot', 'off'];
  $('slots').innerHTML = defaults.map((d, i) => `
    <div class="slot">
      <input class="no nameinput" id="name${i}" placeholder="玩家 ${i + 1}" maxlength="8" autocomplete="off" aria-label="玩家 ${i + 1} 的名字">
      <select id="kind${i}">
        <option value="human"${d === 'human' ? ' selected' : ''}>真人</option>
        <option value="bot"${d === 'bot' ? ' selected' : ''}>電腦</option>
        <option value="easy">電腦（簡單）</option>
        ${i >= 2 ? `<option value="off"${d === 'off' ? ' selected' : ''}>不加入</option>` : ''}
      </select>
      <select id="char${i}">
        ${CHARACTERS.map((c, ci) => `<option value="${c.id}"${ci === i ? ' selected' : ''}>${c.icon} ${c.name}</option>`).join('')}
      </select>
    </div>`).join('');
  let saved = null;
  try { saved = localStorage.getItem(SAVE_KEY); } catch {}
  $('resume').classList.toggle('hidden', !saved);
  hostBackShow(); /* 12/22：房主上一局連線還沒打完，最上面給「回到房間」 */
  // 上次開局的座位設定（真人／電腦、角色、名字）：記在這台裝置，下次打開直接帶回來
  let seatsSaved = null;
  try { seatsSaved = JSON.parse(localStorage.getItem(SEATS_KEY)); } catch {}
  if (Array.isArray(seatsSaved)) seatsSaved.slice(0, 4).forEach((x, i) => {
    if (!x || typeof x !== 'object') return;
    const k = $(`kind${i}`), c = $(`char${i}`);
    if ([...k.options].some((o) => o.value === x.kind)) k.value = x.kind;
    if ([...c.options].some((o) => o.value === x.char)) c.value = x.char;
    $(`name${i}`).value = cleanName(x.name);
  });
  // 電腦和空位不用取名字：把名字欄鎖起來
  for (let i = 0; i < 4; i++) {
    const lock = () => { $(`name${i}`).disabled = $(`kind${i}`).value !== 'human'; };
    $(`kind${i}`).onchange = lock;
    lock();
  }
  lenRestore();
  optsBuild('opts');
  dailyLabel();
  // 角色展示：一開始秀玩家 1 的角色，換角色或點到哪一個座位的角色選單就秀那一個
  preview ||= charPreview($('charcv'), $('charinfo'));
  const seatRead = () => [0, 1, 2, 3].map((i) => $(`char${i}`).value);
  seatDedupe(seatRead()).forEach((id, i) => { $(`char${i}`).value = id; }); /* 第 305 輪：舊設定裡兩個座位同一隻的，後面那個先換開 */
  let seatNow = seatRead();
  for (let i = 0; i < 4; i++) {
    const c = $(`char${i}`);
    c.onfocus = () => preview.show(c.value);
    c.onchange = () => { /* 第 305 輪：選到別的座位已經有的角色就跟他交換（原本開局時會被偷偷換成別隻） */
      const out = seatSwap(seatRead(), i, seatNow[i]), j = out.findIndex((id, k) => k !== i && id !== seatNow[k]);
      out.forEach((id, k) => { $(`char${k}`).value = id; });
      seatNow = out;
      preview.show(c.value);
      if (j >= 0) $('charinfo').insertAdjacentHTML('afterbegin', `<b>🔁 跟玩家 ${j + 1} 交換了角色</b><br>`);
    };
  }
  preview.show($('char0').value);
  $('randchar').onclick = () => { /* 第 294 輪：選不出角色就交給骰子，四個座位都換、不重複 */
    pickChars(4).forEach((id, i) => { $(`char${i}`).value = id; });
    seatNow = seatRead();
    preview.show($('char0').value);
    $('charinfo').insertAdjacentHTML('afterbegin', '<b>🎲 骰子幫你選好了！</b><br>');
  };
}
let preview = null;

// 局長選單：讀選到的值，順便記住下次預設（記不住也沒關係）
const LEN_KEY = 'islandtycoon.len';
/* 12/22：連線房間的長度另外記，第一次開房預設短局（跟朋友用手機玩，24 回合太長，容易玩到一半有人要走） */
const LOBBY_LEN_KEY = 'islandtycoon.lobbylen';
function lenPick(id) {
  const v = $(id).value;
  try { localStorage.setItem(id === 'lobbylen' ? LOBBY_LEN_KEY : LEN_KEY, v); } catch {}
  return v === 'short';
}
function lenRestore() {
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  $('len').value = get(LEN_KEY, 'full') === 'short' ? 'short' : 'full';
  $('lobbylen').value = get(LOBBY_LEN_KEY, 'short') === 'short' ? 'short' : 'full';
}
// 玩法開關：開局前可以把幾種玩法關掉（勾選＝要玩）。選擇記在這台裝置上
// 每項：[createGame 的參數名, 顯示文字, 預設有沒有勾]。預設勾的是「可以關掉的玩法」，預設沒勾的是「可以加開的規則」
const OPTS = [['minis', '🎮 回合間小遊戲', true], ['goal', '🎯 目的地與貧窮神', true], ['stocks', '📈 股票', true], ['gods', '🙏 神明附身', true], ['news', '📰 新聞事件', true],
  ['skills', '🦸 角色特長（每個角色一個小優勢）', true],
  ['quests', '📜 個人任務（開局每人抽一個，達成領獎金）', true],
  ['easySet', '🧩 簡單集滿（3 塊一組的只要拿到 2 塊就算集滿、過路費加倍；短局比較容易湊）', false],
  ['slowBuild', '🐢 慢慢蓋（每塊地一回合只能升一級，對新手比較溫和）', false],
  ['shuffle', '🎲 開局隨機決定誰先走（同機模式；再來一局也會重抽）', false],
  ['turnTimer', '⏱️ 回合倒數（同機模式：真人 30 秒沒動作，就照電腦的打法幫他走一步）', false],
  ['teams', '👥 2 對 2 組隊（只有 4 人局有效：座位 1＋4 紅隊、2＋3 藍隊，隊友互不收過路費、比兩人總資產加總）', false],
  ['rich', '💰 富翁開局（每人多帶 $1000 起家，一開始就能買地蓋房，節奏比較快）', false]]; /* 第 311 輪 */
const OPT_KEY = 'islandtycoon.opts';
function optsRead(id) {
  const o = {};
  $(id).querySelectorAll('[data-opt]').forEach((c) => { o[c.dataset.opt] = c.checked; });
  return o;
}
// 和預設不一樣的設定，寫成給人看的短句（「不玩股票」「加開慢慢蓋」），房間裡的客人看得到
const optName = (t) => t.slice(t.indexOf(' ') + 1).replace(/（.*$/, '');
const optsOff = (o) => OPTS.filter(([k, , def]) => !!o[k] !== def).map(([, t, def]) => { const n = optName(t); return (def ? '不玩' : '加開') + (/^[0-9A-Za-z]/.test(n) ? ' ' : '') + n; }); /* 第 294 輪：「加開 2 對 2 組隊」數字前空一格 */
/* 第 289 輪：練習清單裡取消勾選「正式局會出現」的小遊戲，玩法設定摘要也寫出來（原本照樣寫「照預設」，看不出為什麼每場都是同一款） */
const optSums = {};
/* 12/22 新手局：第一次玩的人一次遇到太多規則會看不懂 → 一鍵關掉目的地與貧窮神、股票、神明、新聞、任務，改 10 回合短局。
   留小遊戲和角色特長（特長是自動生效的，不用學）。再按一次改回按之前的設定 */
const NEWBIE_OFF = ['goal', 'stocks', 'gods', 'news', 'quests'];
const NEWBIE_PREV = 'islandtycoon.optsprev';
const newbieOpts = () => Object.fromEntries(OPTS.map(([k, , def]) => [k, def && !NEWBIE_OFF.includes(k)]));
const isNewbie = (o) => { const n = newbieOpts(); return OPTS.every(([k]) => !!o[k] === n[k]); };
const optsTag = (o) => (isNewbie(o) ? ['🌱 新手局（規則比較少）'] : optsOff(o));
function newbieToggle(id) {
  /* 玩法設定是開局畫面和連線房間共用的，長度卻分開記 → 兩個一起改，不然在房間開了新手局，回開局畫面會變成 24 回合 */
  const cur = optsRead(id);
  let next = newbieOpts(), lens = { len: 'short', lobbylen: 'short' };
  if (isNewbie(cur)) {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(NEWBIE_PREV)); } catch {}
    const o = p && p.o && !isNewbie(p.o) ? p.o : {};
    next = Object.fromEntries(OPTS.map(([k, , def]) => [k, typeof o[k] === 'boolean' ? o[k] : def]));
    lens = (p && p.lens) || { len: 'full', lobbylen: 'short' };
  } else try { localStorage.setItem(NEWBIE_PREV, JSON.stringify({ o: cur, lens: { len: $('len').value, lobbylen: $('lobbylen').value } })); } catch {}
  $(id).querySelectorAll('[data-opt]').forEach((c) => { c.checked = !!next[c.dataset.opt]; });
  for (const k of ['len', 'lobbylen']) { $(k).value = lens[k] === 'short' ? 'short' : 'full'; lenPick(k); }
  if (id === 'lobbyopts' && room && mode === 'host') room.setShort($('lobbylen').value === 'short');
  $(id).onchange(); /* 存起來、更新摘要、告訴房間裡的朋友 */
}
function miniOffNote(o) { const n = miniOffRead().length; return o.minis && n ? `小遊戲只開 ${Object.keys(MINIS).length - n} 款` : ''; }
function optsBuild(id) {
  let o = {};
  try { o = JSON.parse(localStorage.getItem(OPT_KEY)) || {}; } catch {}
  const el = $(id);
  const sum = () => { const o = optsRead(id), off = optsTag(o), mo = miniOffNote(o); if (mo) off.push(mo); el.querySelector('.optsum').textContent = off.length ? off.join('、') : '照預設';
    const on = isNewbie(o), nb = $(id === 'lobbyopts' ? 'lobbynewbie' : 'newbiebtn');
    nb.textContent = on ? '✅ 新手局已開（再按改回原本玩法）' : '🌱 第一次玩？開新手局';
    nb.setAttribute('aria-pressed', String(on)); };
  optSums[id] = sum;
  el.innerHTML = `<summary>⚙️ 玩法設定｜<span class="optsum"></span></summary>${OPTS.map(([k, t, def]) =>
    `<label><input type="checkbox" data-opt="${k}"${(typeof o[k] === 'boolean' ? o[k] : def) ? ' checked' : ''}> ${t}</label>`).join('')}
    <div class="optnote">角色特長：${CHARACTERS.map((c) => `${c.icon}${c.skill}＝${c.skillDesc}`).join('；')}</div>
    <div class="optnote">關掉的玩法這一局不會出現；後手補償是照全部開啟調的</div>`;
  el.onchange = () => {
    const cur = optsRead(id);
    try { localStorage.setItem(OPT_KEY, JSON.stringify(cur)); } catch {}
    sum();
    if (id === 'lobbyopts' && room && mode === 'host') room.setOff(optsTag(cur));
  };
  sum();
}

const newbieGame = () => !G.goalOn && !G.stocksOn && !G.godsOn && !G.newsOn && !G.questsOn;
const startLine = () => `遊戲開始！${newbieGame() ? '🌱 新手局，' : ''}${G.maxRounds < CONFIG.maxRounds ? `短局 ${G.maxRounds} 回合，` : ''}${G.slowBuild ? '慢慢蓋規則（每塊地一回合升一級），' : ''}${G.rich ? `富翁開局（每人多帶 $${CONFIG.richCash}），` : ''}${lastSetup && lastSetup.shuffle && mode === 'local' && !G.teams ? `🎲 抽籤決定順序：${G.players.map((_, i) => pname(i)).join(' → ')}，` : ''}${pname(0)} 先走`;

let lastSetup = null; // 上一局的設定（玩家、長度、玩法開關），給「再來一局」用；連線時只有房主有
// 開局隨機順序：只在同機模式（連線時座位和玩家編號綁在一起，不能洗）；後手補償照洗完的新順序給
function ordered(setup) {
  if (!setup.shuffle || mode !== 'local' || setup.teams) return setup; // 組隊時不洗：隊伍是照座位 1＋4／2＋3 分的
  const players = setup.players.slice();
  for (let i = players.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [players[i], players[j]] = [players[j], players[i]]; }
  return { ...setup, players };
}
function rematch() {
  if (!lastSetup || mode === 'guest' || (mode === 'host' && !room)) return;
  clearTimeout(botTimer); miniReset();
  godNew = []; G = createGame({ ...ordered(lastSetup), xmas: XMAS });
  if (dailyOn) dailyStamp = Date.now();
  log = [dailyOn ? dailyLine(dailyOn) : startLine()]; /* 第 298 輪：每日挑戰再來一局，開頭照樣寫每日挑戰 */
  selected = null;
  if (mode === 'host') { // 連線：同一批人直接開下一局，客人收到 start 就會換成新的一局
    queue = []; pendingGuests = [];
    room.announceStart(snapshot());
    hostSave();
  }
  showGame();
}

// ───────── 每日挑戰 ─────────
// 每天固定同一個亂數種子的短局（你＋2 台電腦，全部玩法照預設）：骰運、抽卡、新聞都一樣，可以一直重來刷最高總資產。
// 紀錄只存在這台裝置：{ date, best, tries, last }
const DAILY_KEY = 'islandtycoon.daily';
let dailyOn = ''; // 正在玩的是哪一天的挑戰（空字串＝不是每日挑戰）
let dailyStamp = 0; /* 第 298 輪：每一局每日挑戰自己的編號（開局時間）；同樣打法打出一模一樣的結果也算新的一次 */
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function dailyLoad(day = todayStr()) {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DAILY_KEY)); } catch {}
  const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return d && d.date === day ? { date: d.date, best: num(d.best), tries: num(d.tries), last: String(d.last || '').slice(0, 200) } : { date: day, best: 0, tries: 0, last: '' };
}
// 一局結束記一次（key 用來認同一局，重畫不會重複記）。回傳 { best, tries, isBest }
function dailyRecord(worth, key, day) {
  const d = dailyLoad(day); // 記在開局那一天：玩到一半過了午夜也算數
  if (d.last !== key) {
    d.last = String(key).slice(0, 200); d.tries++;
    d.newBest = worth > d.best;
    d.best = Math.max(d.best, Math.floor(worth) || 0);
    try { localStorage.setItem(DAILY_KEY, JSON.stringify({ date: d.date, best: d.best, tries: d.tries, last: d.last, newBest: d.newBest })); } catch {}
  } else { try { d.newBest = !!JSON.parse(localStorage.getItem(DAILY_KEY)).newBest; } catch { d.newBest = false; } }
  return d;
}
function dailyLabel() {
  const d = dailyLoad();
  const sn = streakAlive();
  $('dailybtn').textContent = (d.tries ? `🗓️ 每日挑戰｜今日最佳 $${d.best}` : '🗓️ 每日挑戰') + (sn >= 2 ? `｜🔥${sn} 天` : '');
}
function dailyLine(day) { return `🗓️ 每日挑戰 ${day}：短局 ${G.maxRounds} 回合，每次重來骰運都一樣，看你能拿到多少總資產`; }
/* 第 298 輪：每日挑戰連續天數（每天至少打完一次就算） */
const STREAK_KEY = 'islandtycoon.dailystreak';
function streakLoad() { try { return JSON.parse(localStorage.getItem(STREAK_KEY)); } catch { return null; } }
function streakAlive() { const p = streakLoad(), t = todayStr(); return p && (p.last === t || p.last === dayBefore(t)) && Number.isFinite(p.n) ? Math.floor(p.n) : 0; }
function startDaily() {
  const day = todayStr();
  let seed = 7;
  for (const ch of day) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
  const mine = CHARACTERS.find((c) => c.id === $('char0').value) || CHARACTERS[0];
  const others = CHARACTERS.filter((c) => c.id !== mine.id).slice(0, 2);
  const players = [{ name: cleanName($('name0').value) || mine.name, char: mine.id, bot: false }, ...others.map((c) => ({ name: c.name, char: c.id, bot: true }))];
  leaveNet(); mode = 'local';
  lastSetup = { players, seed, short: true, minis: true, goal: true, stocks: true, gods: true, news: true, skills: true, quests: true };
  godNew = []; G = createGame({ ...lastSetup, xmas: XMAS });
  dailyOn = day; dailyStamp = Date.now();
  log = [dailyLine(day)];
  selected = null;
  showGame();
}

// 快速開始：你（座位 1 的角色和名字）＋2 台電腦的短局，玩法照「玩法設定」目前勾的
function startQuick() {
  dailyOn = '';
  const mine = CHARACTERS.find((c) => c.id === $('char0').value) || CHARACTERS[0];
  const others = CHARACTERS.filter((c) => c.id !== mine.id).slice(0, 2);
  const players = [{ name: cleanName($('name0').value) || mine.name, char: mine.id, bot: false }, ...others.map((c) => ({ name: c.name, char: c.id, bot: true }))];
  leaveNet(); mode = 'local';
  lastSetup = { players, short: true, ...optsRead('opts'), miniOff: miniOffRead() };
  godNew = []; G = createGame({ ...ordered(lastSetup), xmas: XMAS });
  log = [startLine()];
  selected = null;
  showGame();
}

function startGame() {
  dailyOn = '';
  const players = [];
  const used = new Set();
  for (let i = 0; i < 4; i++) {
    const kind = $(`kind${i}`).value;
    if (kind === 'off') continue;
    let char = $(`char${i}`).value;
    if (used.has(char)) char = CHARACTERS.find((c) => !used.has(c.id)).id; // 角色不重複
    used.add(char);
    const c = CHARACTERS.find((x) => x.id === char);
    players.push({ name: (kind === 'human' && cleanName($(`name${i}`).value)) || c.name, char, bot: kind === 'bot' || kind === 'easy', easy: kind === 'easy' });
  }
  leaveNet(); mode = 'local';
  try { localStorage.setItem(SEATS_KEY, JSON.stringify([0, 1, 2, 3].map((i) => ({ kind: $(`kind${i}`).value, char: $(`char${i}`).value, name: cleanName($(`name${i}`).value) })))); } catch {}
  lastSetup = { players, short: lenPick('len'), ...optsRead('opts'), miniOff: miniOffRead() };
  godNew = []; G = createGame({ ...ordered(lastSetup), xmas: XMAS });
  log = [startLine()];
  selected = null;
  showGame();
}

function showGame() {
  $('setup').classList.add('hidden');
  $('lobby').classList.add('hidden');
  $('game').classList.remove('hidden');
  keepAwake();
  $('roomtag').textContent = mode === 'local' ? '' : `房號 ${roomCode}`;
  $('emotes').classList.toggle('hidden', mode === 'local');
  autoDebt = false;
  cardSel = null; stockOpen = false;
  miniReset();
  if (!view) view = createView($('stage'), { canPoke: () => !(cardSel && G && legalActions(G).some((x) => x.type === 'card' && x.card === cardSel && x.sq != null)), onPick: (sq) => {
    // 正在用要選格子的卡：點棋盤就是選目標
    if (cardSel && !busy && !waiting && isMine(G.cur)) { // 一定要輪到自己：legalActions 回的是「現在這位玩家」的動作，房主不檢查會替別人出卡
      const a = legalActions(G).find((x) => x.type === 'card' && x.card === cardSel && x.sq === sq);
      if (a) { doAction(a); return; }
    }
    cardSel = null; stockOpen = false;
    selected = selected === sq ? null : sq; render();
    if (selected != null) $('detail').scrollIntoView({ block: 'nearest' }); // 手機上說明在畫面下方，自動捲過去
  } });
  view.setDice(diceSkin());
  view.setSpeed(speed);
  view.reset(G);
  busy = false;
  render();
}

function quit() {
  clearTimeout(botTimer);
  clearTimeout(turnTimer); clearInterval(turnTick); turnKey = ''; timerBar(''); /* 第 290 輪：回合倒數一起收掉，不然馬上再開一局會沿用舊的剩餘秒數 */
  miniReset();
  leaveNet(); mode = 'local'; keepAwake();
  dailyOn = ''; dailyLabel();
  series = { wins: {}, games: 0, last: '' };
  G = null; busy = false;
  $('lobby').classList.add('hidden');
  $('game').classList.add('hidden');
  $('over').classList.add('hidden');
  $('setup').classList.remove('hidden');
  buildSetup();
}

// ───────── 事件 → 文字 ─────────
function describe(ev) {
  const out = [];
  for (const e of ev) {
    switch (e.t) {
      case 'dice': out.push(`${pname(e.p)} 擲出 ${e.d1}＋${e.d2}${e.game ? `＝${e.d1 + e.d2} 點` : e.d1 === e.d2 ? '（同點，再擲一次）' : ''}`); break;
      case 'move': out.push(`${pname(e.p)} 走到「${BOARD[e.to].name}」`); break;
      case 'money': out.push(`${pname(e.p)} ＋$${e.amt}（${e.why}）`); break;
      case 'exchange': out.push(`🎀 ${pname(e.p)} 和 ${pname(e.target)} 交換禮物：${pname(e.p)} 拿到 ${e.got} 張、${pname(e.target)} 拿到 ${e.gave} 張`); break; /* 第 284 輪 */
      case 'raffle': out.push(`🎊 尾牙抽獎：${e.rolls.map((r) => `${pname(r.p)} 擲 ${r.d}${r.p === e.p ? '（主辦人 +1）' : ''}`).join('、')} → ${e.win.map((w) => pname(w)).join('、')} ${e.win.length > 1 ? `同分，各領 $${e.each}` : `抽中 $${e.each}`}`); break; /* 第 372 輪 */
      case 'duel': out.push(`⚔️ ${pname(e.p)} 找 ${pname(e.target)} 骰子對決：${e.d1} 對 ${e.d2}，${e.win < 0 ? '平手，不算' : `${pname(e.win)} 贏`}`); break;
      case 'pay': { const v = e.paid != null ? e.paid : e.amt; /* 第 337 輪：現金不夠時照真的付出去的寫，不然之後「還清」那行看起來像付了兩次 */
        const to = e.to != null ? ` 給 ${pname(e.to)}` : '';
        if (e.amt > 0) out.push(v >= e.amt ? `${pname(e.p)} 付 $${e.amt}${to}（${e.why}）` : v > 0 ? `${pname(e.p)} 付 $${v}${to}（${e.why}），現金不夠，還欠 $${e.amt - v}` : `${pname(e.p)} 現金不夠付 $${e.amt}${to}（${e.why}），先欠著`);
        break; }
      case 'card': out.push(`抽到${e.deck === 'fortune' ? '籤詩' : '紅包'}：${e.text}`); break;
      case 'buy': out.push(`${pname(e.p)} 買下「${BOARD[e.sq].name}」${G.players[e.p] && !G.players[e.p].bot && SPOT_FACTS[BOARD[e.sq].name] ? `　📍 ${SPOT_FACTS[BOARD[e.sq].name]}` : ''}`); break;
      case 'build': out.push(`「${BOARD[e.sq].name}」升級成${CONFIG.levelNames[e.level]}${e.level >= 3 ? '，開幕放鞭炮 🧨' : ''}`); break;
      case 'sell': out.push(`「${BOARD[e.sq].name}」降為${CONFIG.levelNames[e.level]}`); break;
      case 'mortgage': out.push(`${pname(e.p)} 抵押「${BOARD[e.sq].name}」`); break;
      case 'unmortgage': out.push(`${pname(e.p)} 贖回「${BOARD[e.sq].name}」`); break;
      case 'jail': out.push(`${pname(e.p)} 放颱風假，停在原地一回合`); break;
      case 'free': out.push(`${pname(e.p)} ${{ charm: '用掉平安符', pay: '付錢', wait: '休息一回合' }[e.how]}，颱風假結束`); break;
      case 'bankrupt': out.push(`💥 ${pname(e.p)} 破產了${e.to != null ? `，地產歸 ${pname(e.to)}` : ''}`); break;
      case 'use': {
        const it = ITEMS[e.card];
        const on = e.target != null ? `，對象 ${pname(e.target)}` : e.sq != null ? `，目標「${BOARD[e.sq].name}」` : e.n != null ? `，走 ${e.n} 步` : '';
        out.push(`🃏 ${pname(e.p)} 使用 ${it.icon}${it.name}${on}`); break;
      }
      case 'gain': out.push(`${pname(e.p)} ${{ start: '繞完一圈，抽到', shop: '在便利商店買了', news: '集點換到', cheer: '收下加油包：', bag: '從福袋拿到', card: '抽卡拿到', santa: '收到聖誕老公公的禮物：', budai: '收到布袋和尚從布袋掏出來的', steal: `從 ${e.from != null ? pname(e.from) : ''} 手上拿走`, gift: `收到 ${e.from != null ? pname(e.from) : ''} 送的` }[e.how] || '得到'} ${ITEMS[e.card].icon}${ITEMS[e.card].name}`); break;
      case 'jump': out.push(`${pname(e.p)} 移動到「${BOARD[e.to].name}」`); break;
      case 'block': out.push(e.on ? `🚧「${BOARD[e.sq].name}」放了路障` : `🚧 ${pname(e.p)} 被路障攔在「${BOARD[e.sq].name}」`); break;
      case 'status': out.push(`${pname(e.p)} ${{
        slow: '中了烏龜卡，接下來 2 次只能走 1 步', stay: '中了停留卡，下次擲骰留在原地', free: '下一次過路費免付',
        boost: '收的過路費加倍，到下次回合開始', shield: '有護身符保護', slowHit: '被烏龜卡拖住，只走 1 步', jamHit: `遇到連假大塞車，只走 ${e.n} 步`, runHit: `跟著路跑人潮衝，多走 2 步（共 ${e.n} 步）`, bikeHit: `騎 YouBike 多騎 2 步（共 ${e.n} 步）`, wheelHit: `電音三太子踩風火輪，多走 2 步（共 ${e.n} 步）`,
        stayHit: '被停留卡留在原地', freeHit: '用免費通行，這次不用付過路費', dodge: `躲貓貓溜走了（石虎特長），這次 $${e.amt} 過路費不用付`,
        godFree: '有財神爺在，這次不用付過路費', mazuSave: '有媽祖保佑，不用放颱風假', again: '好運連連，等一下再擲一次',
        saoLose: `被掃把星掃走一張 ${ITEMS[e.card] ? `${ITEMS[e.card].icon}${ITEMS[e.card].name}` : '道具卡'}`,
        mosinBack: `被魔神仔帶去鬼打牆，往回走 ${e.n} 步`, /* 第 285 輪 */
        reverseBack: `用倒車卡，往回走 ${e.n} 步`, /* 第 299 輪 */
      }[e.kind]}`); break;
      case 'blocked': out.push(`${pname(e.p)} ${e.god ? '有媽祖保佑，' : `用${e.charm ? '平安符' : '護身符'}`}擋下了 ${ITEMS[e.card].name}`); break;
      case 'godSpawn': out.push(`${GODS[e.id].icon} ${GODS[e.id].name}出現在「${BOARD[e.sq].name}」`); break;
      case 'god': out.push(`${GODS[e.id].icon} ${GODS[e.id].name}${e.from != null ? `被 ${pname(e.from)} 送到` : '附身'} ${pname(e.p)}：${GODS[e.id].desc}（${GODS[e.id].turns} 回合）`); break;
      case 'godLeave': out.push(`${GODS[e.id].icon} ${GODS[e.id].name}離開了 ${pname(e.p)}`); break;
      case 'news': out.push(`📰 新聞｜${newsText(e)}${NEWS[e.id].rounds ? `（${NEWS[e.id].rounds} 輪）` : ''}`); break;
      case 'newsEnd': out.push(`📰「${NEWS[e.id].name}」結束了`); break;
      case 'wanted': out.push(`🚨 ${pname(e.p)} 追上第一名 ${pname(e.lead)}，領懸賞${e.amt > 0 ? ` $${e.amt}` : '（可惜他身上沒現金）'}`); break; /* 第 282 輪 */
      case 'shop': out.push(`${pname(e.p)} 走進便利商店`); break;
      case 'forkPick': out.push(`${pname(e.p)} 在岔路口選了${e.n ? '⛰️ 山路' : '🌊 海線'}`); break;
      case 'setNear': out.push(`👀 ${pname(e.p)} 差一塊就集滿「${GROUPS[e.group] ? GROUPS[e.group].name : ''}」，就差「${BOARD[e.sq] ? BOARD[e.sq].name : ''}」！`); break;
      case 'setDone': out.push(`🎉 ${pname(e.p)} 集滿「${GROUPS[e.group] ? GROUPS[e.group].name : ''}」整組，過路費 ×${CONFIG.setMult}！`); break;
      case 'quest': out.push(`📜 ${pname(e.p)} 完成任務「${QUESTS[e.id] ? QUESTS[e.id].name : ''}」！`); break;
      case 'cheer': out.push(`📣 ${pname(e.p)} 目前最後一名，大家送上加油包`); break;
      case 'questNew': out.push(`📜 ${pname(e.p)} 接到新任務「${QUESTS[e.id] ? QUESTS[e.id].name : ''}」`); break;
      case 'revive': out.push(`🔥 幽靈 ${pname(e.p)} 小遊戲拿第一，浴火重生回到起點！`); break;
      case 'haunt': out.push(`👻 幽靈 ${pname(e.p)} 小遊戲拿第一，跑去對 ${pname(e.to)} 作祟！`); break;
      case 'charm': out.push(`🧧 ${pname(e.p)} 求到一張平安符`); break;
      case 'stop': out.push(`${pname(e.p)} ${{ lotto: '走進彩券行', game: '來到遊戲攤', temple: '進廟拜拜' }[e.kind]}${e.kind === 'temple' && e.tries ? (e.tries > 1 ? `，擲了 ${e.tries} 次才聖筊` : '，一擲就聖筊') : ''}`); break;
      case 'lotto': out.push(e.jackpot ? `🎰 ${pname(e.p)} 中了彩券頭獎 $${e.win}！！` : e.win ? `🎟️ ${pname(e.p)} 中獎 $${e.win}！` : `🎟️ ${pname(e.p)} 沒中獎`); break;
      case 'quizAsk': out.push(`🧠 ${pname(e.p)} 被考台灣冷知識：${QUIZ[e.q].q}`); break;
      case 'quiz': out.push(e.ok ? `✅ ${pname(e.p)} 答「${QUIZ[e.q].a[e.pick]}」，答對了！` : `❌ ${pname(e.p)} 答「${QUIZ[e.q].a[e.pick]}」，答錯了（答案是「${QUIZ[e.q].a[0]}」）`); break;
      case 'game': out.push(e.twin ? `🎪 ${pname(e.p)} 猜同點，${e.win ? '中了大獎！' : '沒中'}` : `🎪 ${pname(e.p)} 猜${e.hi ? '大' : '小'}，${e.win ? '猜對了！' : e.sum === 7 ? '剛好 7 點，莊家贏' : '猜錯了'}`); break;
      case 'peek': out.push(`📰 內線消息：下一張籤詩「${esc(e.fortune || '')}」、下一張紅包「${esc(e.gift || '')}」`); break;
      case 'round':
        if (G && e.n > 1) {
          out.push(`📊 第 ${e.n | 0} 輪開始｜目前領先：${pname(e.lead)}（總資產 $${e.worth | 0}）`);
          if (Number.isInteger(e.prevLead) && e.prevLead !== e.lead) out.push(`👑 超車！${pname(e.lead)} 搶下第一名`); /* 跟上一輪報的領先者比 */
        }
        break;
      case 'stock': out.push(`📈 股市開盤：${STOCKS.map((x, i) => `${x.icon}${e.to[i]}${arrow(e.to[i], e.from[i])}`).join(' ')}${Number.isInteger(e.pundit) && STOCKS[e.pundit] ? `｜🎙️ 名嘴喊的${STOCKS[e.pundit].icon}${STOCKS[e.pundit].name}多漲了` : ''}`); break;
      case 'pundit': out.push(`🎙️ ${pname(e.p)} 上財經節目喊盤：「${STOCKS[e.stock].icon}${STOCKS[e.stock].name}下一輪會大漲！」（下一輪開盤多漲 ${CONFIG.punditPump}%）`); break;
      case 'goal': out.push(`🎯 新目的地：「${BOARD[e.sq].name}」，搶先到的人領 $${CONFIG.goalPrize}`); break;
      case 'arrive': out.push(`🎯 ${pname(e.p)} 搶先抵達「${BOARD[e.sq].name}」！`); break;
      case 'poorLeave': out.push(`${POOR.icon} ${POOR.name}被遶境隊伍請走了，不再跟著 ${pname(e.p)}`); break; /* 第 375 輪 */
      case 'poor': out.push(e.mini ? `${POOR.icon} 小遊戲墊底，${POOR.name}找上 ${pname(e.p)}` : e.pass ? `${POOR.icon} ${pname(e.from)} 擦身而過，把${POOR.name}甩給 ${pname(e.p)}` : `${POOR.icon} ${POOR.name}找上離目的地最遠的 ${pname(e.p)}`); break;
      case 'poorAct': out.push(`${POOR.icon} ${POOR.name}${{
        blocked: `想搗蛋，被媽祖擋下來了`, nap: '睡過頭，今天沒搗蛋',
        card: `把 ${pname(e.p)} 的 ${e.card ? ITEMS[e.card].icon + ITEMS[e.card].name : ''} 弄丟了`,
        sell: `把 ${pname(e.p)} 在「${e.sq != null ? BOARD[e.sq].name : ''}」的建築賤賣掉一級`,
        eat: `拿 ${pname(e.p)} 的錢去亂花`,
      }[e.kind]}`); break;
      case 'mini': out.push(`${e.big ? '🌟 大獎場！' : '🎮 小遊戲時間：'}${MINIS[e.game].icon}${MINIS[e.game].name}！第一名領 $${e.prize || CONFIG.miniPrize}${G.goalOn ? `，墊底的被${POOR.name}纏上` : ''}`); break;
      case 'miniScore': out.push(`🎮 ${pname(e.p)} 玩完了：${e.score} ${MINIS[e.game].unit}`); break;
      case 'miniEnd': out.push(`🏆 ${MINIS[e.game].name}結果：${e.rank.map((r, i) => `${i + 1}. ${pname(r.p)} ${r.score}`).join('、')}`); break;
      case 'turn': out.push(`── 輪到 ${pname(e.p)} ──`); break;
      case 'over': out.push('🏁 遊戲結束'); break;
    }
  }
  return out;
}

// 播事件動畫；遇到小遊戲結算就先跳出結果榜
// 角色台詞：電腦角色遇到大事會冒一句話（頭上飄字＋紀錄多一行）。純趣味，不影響規則；一個動作最多講一句，而且只有六成機率開口，免得太吵
// 結算台詞：第一名講 win、其他人講 lose、破產的人講 bust（LINES 裡已有）
const END_LINES = {
  xigua: { win: ['西瓜君環島成功，請大家吃西瓜！', '今天的西瓜特別甜！', '環島一圈，口袋滿滿'], lose: ['下次換我請客…不對，換我贏！', '西瓜還沒熟，下次再來', '我只是去夜市逛太久了'] },
  guabao: { win: ['本喵就是環島之王，罐罐拿來', '喵哈哈，你們都是本喵的僕人', '贏了，可以睡午覺了喵'], lose: ['喵…本喵只是在熱身', '一定是骰子被貓抓過', '本喵不想贏，懂嗎'] },
  roubao: { win: ['肉包包租公，收工！', '整條街都收租，好爽', '今晚吃大餐，肉包請客'], lose: ['肉包還會再蒸回來的', '肉包被冷掉了…', '下一局肉包要加料'] },
  bobo: { win: ['BOBO 第一名！要摸摸頭', 'BOBO 最厲害！要零食', 'BOBO 贏了，開心轉圈圈'], lose: ['BOBO 不玩了…再一局就好', 'BOBO 要抱抱才會好', 'BOBO 只是在讓你們'] },
  bear: { win: ['阿熊環島一圈，第一名！', '黑熊也會理財喔', '贏了！去山上採蜂蜜'], lose: ['阿熊迷路了…', '下次換條路線走', '熊熊輸掉了'] },
  magpie: { win: ['藍鵲第一名！全島都聽到了', '嘎嘎！今天最熱鬧的就是我', '贏了！叫一群朋友來慶祝'], lose: ['藍鵲飛累了…', '下次飛高一點', '嘎…輸了啦'] },
  shihu: { win: ['石虎環島成功，誰都抓不到我！', '躲著躲著就第一名了', '贏了！回淺山睡覺'], lose: ['石虎躲太久，忘記要贏了', '下次換條小路溜', '被看到了啦…'] },
  monkey: { win: ['獼猴環島成功，翻三圈慶祝！', '吱吱！香蕉吃到飽', '贏了！回山上找朋友炫耀'], lose: ['獼猴翻太多圈，頭暈了…', '下次少偷吃一點', '吱…被看穿了'] },
  deer: { win: ['梅花鹿環島成功，福祿雙全！', '呦呦～鹿鹿最旺', '贏了！回社頂草原吃草'], lose: ['梅花鹿迷路了…', '下次鹿角要再長一點', '呦…今天不是鹿的日子'] },
  turtle: { win: ['綠蠵龜環島成功，慢慢來比較快！', '龜兔賽跑，又是龜贏了', '贏了！回望安沙灘曬太陽'], lose: ['海龜游太慢了…', '下次龜殼要再硬一點', '沒關係，龜很長壽，再來'] }, /* 第 321 輪 */
  buffalo: { win: ['水牛環島成功，一步一腳印！', '吃苦耐勞，終於贏了', '贏了！回田裡泡泥巴'], lose: ['水牛走累了…', '下次早一點去犁田', '哞…先去泡個泥巴'] }, /* 第 385 輪 */
  capy: { win: ['慢慢來，比較快', '不知不覺就贏了', '贏了也是泡湯，輸了也是泡湯'], lose: ['輸贏都很好，泡湯去', '水豚不在意，水豚去曬太陽', '下次也慢慢來'] },
};
const LINES = {
  xigua: { pay: '我的西瓜田要賣掉了啦！', duel: '西瓜大，骰子也大！', twins: '骰子節快樂，同點領錢！', rent: '收租收到手軟～', jail: '颱風天在家吃西瓜', mini: '西瓜君出手，必屬第一！', quest: '任務完成，切西瓜慶祝！', set: '整排都是我的西瓜田！', attack: '西瓜子噴你！', lead: '西瓜君衝到第一啦！', jackpot: '頭獎！今年西瓜吃到飽！', bust: '西瓜…全沒了…', block: '西瓜皮很厚，打不穿啦！' },
  guabao: { pay: '喵嗚…罐罐錢飛了', duel: '喵～點數也是本喵大', twins: '喵～成雙成對，罐罐錢入袋', rent: '喵哈哈，繳錢繳錢', jail: '放假就是睡覺喵', mini: '本喵手速天下第一', quest: '喵～小事一樁', set: '這一區都是本喵的地盤', attack: '本喵出爪了喵', lead: '第一名的位置，本喵坐了', jackpot: '頭獎是本喵的，全部買罐罐', bust: '本喵要回家睡了…', block: '喵～本喵有九條命' },
  roubao: { pay: '嗚，肉包被咬了一大口', duel: '肉包今天手氣熱騰騰！', twins: '一對肉包，熱騰騰的獎金！', rent: '包租公收租囉', jail: '在家蒸包子', mini: '肉包也是有實力的', quest: '任務達成，今晚加菜！', set: '整條街都開肉包店！', attack: '吃我一記肉包拳', lead: '肉包領先，熱騰騰！', jackpot: '中頭獎！肉包要開連鎖店了', bust: '肉包被吃光了…', block: '肉包皮厚，不怕！' },
  bobo: { pay: 'BOBO 不開心', duel: 'BOBO 贏了！給我零食！', twins: 'BOBO 擲出一對！零食錢！', rent: 'BOBO 最喜歡收錢', jail: 'BOBO 要抱抱', mini: 'BOBO 贏了！摸摸頭', quest: 'BOBO 好棒', set: 'BOBO 全部都要！', attack: 'BOBO 要搗蛋了', lead: 'BOBO 第一！快誇我', jackpot: 'BOBO 中大獎！汪汪汪！', bust: 'BOBO 累了…', block: 'BOBO 不怕不怕，打不到' },
  bear: { pay: '熊掌好痛…', duel: '熊掌一擲，誰與爭鋒！', twins: '兩顆一樣大，熊熊發財！', rent: '熊熊收租', jail: '冬眠一下', mini: '黑熊出擊！', quest: '任務完成，吃蜂蜜！', set: '整片山都是阿熊的', attack: '熊掌拍下去！', lead: '阿熊爬上山頂了！', jackpot: '頭獎！蜂蜜吃不完！', bust: '阿熊回山上了…', block: '熊皮很厚，沒感覺' },
  magpie: { pay: '羽毛掉了好幾根…', duel: '嘎嘎！比大小我最會！', twins: '嘎！一對一對，好兆頭！', rent: '嘎嘎，收租', jail: '在樹上躲雨', mini: '比賽我最愛！', quest: '任務完成，嘎嘎！', set: '這片山頭是藍鵲的地盤', attack: '俯衝！', lead: '藍鵲飛到最前面了！', jackpot: '頭獎！叫全家來吃！', bust: '藍鵲飛走了…', block: '嘎！飛高高，打不到' },
  shihu: { pay: '躲不掉…只好付了', duel: '石虎眼睛最利，看我的！', twins: '一對！石虎好運到', rent: '石虎收過路費，噓～', jail: '躲在草叢等颱風過', mini: '石虎身手最靈活', quest: '任務完成，偷偷溜走', set: '這片淺山都是石虎的', attack: '石虎撲過去！', lead: '石虎悄悄溜到第一', jackpot: '頭獎！石虎要買一座山', bust: '石虎回山裡了…', block: '石虎早就躲好了' },
  monkey: { pay: '吱…香蕉錢沒了', duel: '獼猴手最快，看我的！', twins: '一對！看我翻一圈～', rent: '吱吱，收過路費', jail: '躲在樹上等颱風過', mini: '獼猴身手最靈活', quest: '任務完成，賞我香蕉', set: '這座山頭都是獼猴的', attack: '獼猴搶過來！', lead: '獼猴盪到第一名了', jackpot: '頭獎！買一整車香蕉', bust: '獼猴回山上了…', block: '吱吱，盪走囉，打不到' },
  deer: { pay: '呦…鹿角都要賣掉了', duel: '梅花鹿跳最遠，看我的！', twins: '一對！鹿鹿好運', rent: '呦呦，收過路費', jail: '躲在樹林等颱風過', mini: '梅花鹿腳最快', quest: '任務完成，福祿到！', set: '這片草原都是鹿的', attack: '梅花鹿頂過來！', lead: '梅花鹿跳到第一名了', jackpot: '頭獎！福祿雙全', bust: '梅花鹿回草原了…', block: '呦～鹿鹿跳開了' },
  turtle: { pay: '龜殼都要拿去當了…', duel: '別看我慢，看我的！', twins: '一對！海龜好運', rent: '慢慢來，過路費照收', jail: '颱風天？正好去衝浪', mini: '海龜游最快', quest: '任務完成，慢慢來比較快', set: '這片海灘都是龜的', attack: '海龜撞過來！', lead: '海龜游到第一名了', jackpot: '頭獎！龜龜發大財', bust: '海龜游回大海了…', block: '縮進龜殼，沒事～' }, /* 第 321 輪 */
  buffalo: { pay: '牛車都要賣掉了…', duel: '哞！牛脾氣上來了', twins: '一對！水牛好運', rent: '哞～過路費照收', jail: '颱風天，在牛棚休息', mini: '水牛力氣最大', quest: '任務完成，加一把青草', set: '這片田都是水牛犁的', attack: '水牛衝過去！', lead: '水牛走到第一名了', jackpot: '頭獎！牛車載不完', bust: '水牛回牛棚了…', block: '牛皮很厚，沒事～' }, /* 第 385 輪 */
  capy: { pay: '沒關係，泡個湯就好', duel: '咦，隨便擲就贏了', twins: '咦，隨便擲就同點了', rent: '慢慢收，不急', jail: '剛好去泡湯', mini: '佛系也能贏', quest: '任務？順便啦', set: '不知不覺就集滿了', attack: '不好意思，順手而已', lead: '咦，怎麼跑到第一了', jackpot: '咦？隨便買就中了', bust: '破產也很平靜…', block: '嗯？剛剛有發生什麼事嗎' },
};
const DODGE_LINES = ['抓不到我～', '石虎溜走囉！', '噓，我沒來過', '過路費？什麼過路費？', '草叢裡躲一下就好']; /* 只有石虎會溜走，台詞單獨放 */
function chatter(ev) {
  if (!G || !view) return;
  meetGods(ev); /* 第 371 輪：動畫播完才收進神明圖鑑 */
  for (const e of ev) if (e.t === 'quest' && G.players[e.p]) view.say(e.p, '📜 任務完成！'); // 不管真人電腦，完成任務都在頭上飄一下
  let who = -1, kind = '';
  const bot = (i) => Number.isInteger(i) && G.players[i] && G.players[i].bot;
  for (const e of ev) {
    if (e.t === 'bankrupt' && bot(e.p)) { who = e.p; kind = 'bust'; break; }
    if (e.t === 'quest' && bot(e.p)) { who = e.p; kind = 'quest'; }
    else if (e.t === 'setDone' && bot(e.p) && kind !== 'quest') { who = e.p; kind = 'set'; }
    else if (e.t === 'lotto' && e.jackpot && bot(e.p)) { who = e.p; kind = 'jackpot'; }
    else if (e.t === 'blocked' && bot(e.p)) { who = e.p; kind = 'block'; } /* 第 368 輪：電腦擋下整人卡（護身符／媽祖／平安符），得意一句；蓋過出卡那邊的嗆聲 */
    else if (e.t === 'duel' && e.win >= 0 && bot(e.win)) { who = e.win; kind = 'duel'; } /* 電腦骰子對決贏了：一定嗆一句（蓋過出卡時的嗆聲） */
    else if (e.t === 'money' && bot(e.p) && !kind && e.why === '獼猴特長：翻跟斗') { who = e.p; kind = 'twins'; } /* 第 281 輪：電腦獼猴擲出同點翻跟斗 */
    else if (e.t === 'money' && bot(e.p) && !kind && typeof e.why === 'string' && e.why.startsWith('骰子節')) { who = e.p; kind = 'twins'; } /* 電腦骰子節擲出同點領錢：開心講一句 */
    else if (e.t === 'wanted' && bot(e.p) && !kind) { who = e.p; kind = 'attack'; } /* 第 282 輪：電腦追上第一名領懸賞，嗆一句 */
    else if (e.t === 'round' && bot(e.lead) && !kind && Number.isInteger(e.prevLead) && e.prevLead !== e.lead) { who = e.lead; kind = 'lead'; } /* 電腦超車成為第一名 */
    else if (e.t === 'use' && bot(e.p) && !kind && ITEMS[e.card] && ITEMS[e.card].hostile && Number.isInteger(e.target) && G.players[e.target] && !G.players[e.target].bot && !ev.some((x) => x.t === 'blocked')) { who = e.p; kind = 'attack'; } // 電腦對真人出壞卡：嗆一句
    else if (e.t === 'miniEnd' && e.rank && !kind) { const w = e.rank.find((r) => !r.ghost); if (w && bot(w.p)) { who = w.p; kind = 'mini'; } } // 幽靈拿第一不講得獎台詞
    else if (e.t === 'jail' && bot(e.p) && !kind) { who = e.p; kind = 'jail'; }
    else if (e.t === 'status' && e.kind === 'dodge' && bot(e.p) && !kind) { who = e.p; kind = 'dodge'; } /* 電腦石虎溜走：一定得意一句 */
    else if (e.t === 'pay' && e.to != null && e.amt >= 200 && !kind) {
      if (bot(e.p)) { who = e.p; kind = 'pay'; } else if (bot(e.to)) { who = e.to; kind = 'rent'; }
    }
  }
  if (who < 0 || (kind !== 'bust' && kind !== 'set' && kind !== 'jackpot' && kind !== 'duel' && kind !== 'dodge' && kind !== 'block' && Math.random() > 0.6)) return; // 破產、集滿整組、中頭獎、對決贏了、石虎溜走一定講
  const line = kind === 'dodge' ? DODGE_LINES[Math.floor(Math.random() * DODGE_LINES.length)] : (LINES[G.players[who].char] || {})[kind];
  if (!line) return;
  view.say(who, `💬 ${line}`);
  log.unshift(`💬 ${pname(who)}：「${line}」`);
  log.length = Math.min(log.length, 60);
  renderLog();
}

// 語音播報：用瀏覽器內建的中文語音唸大事（輪到誰、搶到目的地、小遊戲、破產、獲勝）。預設關，開關記在這台裝置
const VOICE_KEY = 'islandtycoon.voice';
let voiceOn = false;
try { voiceOn = localStorage.getItem(VOICE_KEY) === '1'; } catch {}
function say(text) {
  if (!voiceOn || !window.speechSynthesis || !text) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-TW'; u.rate = 1.1;
    window.speechSynthesis.speak(u);
  } catch { /* 有些瀏覽器沒有語音，就安靜 */ }
}
let quizSaidAt = 0; /* 剛唸冷知識題目／答案的時間：4 秒內別的播報排在後面，不打斷 */
function speakEvents(ev) {
  if (!voiceOn || !G) return;
  const nm = (i) => (G.players[i] ? G.players[i].name : '');
  const lines = [];
  let quiz = false;
  for (const e of ev) {
    if (e.t === 'arrive') lines.push(`${nm(e.p)}搶到目的地`);
    else if (e.t === 'mini') lines.push(e.big ? '大獎場小遊戲' : '小遊戲時間');
    else if (e.t === 'bankrupt') lines.push(`${nm(e.p)}破產了`);
    else if (e.t === 'lotto' && e.jackpot) lines.push(`${nm(e.p)}中了彩券頭獎${e.win}元`);
    else if (e.t === 'setNear') lines.unshift( /* 次要的放前面：只唸最後兩句時先被省略 */`${nm(e.p)}差一塊就集滿${GROUPS[e.group] ? GROUPS[e.group].name : ''}`);
    else if (e.t === 'setDone') lines.unshift(`${nm(e.p)}集滿${GROUPS[e.group] ? GROUPS[e.group].name : ''}整組`);
    else if (e.t === 'over' && e.winner != null) lines.push(`遊戲結束，${nm(e.winner)}獲勝`);
    else if (e.t === 'round' && e.n > 1) lines.unshift(`第${e.n}輪，目前領先：${nm(e.lead)}`); /* 放前面：同時有別的大事時先省略這句 */
    else if (e.t === 'turn') lines.push(`輪到${nm(e.p)}`);
    else if (e.t === 'quizAsk' && QUIZ[e.q]) { lines.push(`${nm(e.p)}被考冷知識：${QUIZ[e.q].q}`); quiz = true; }
    else if (e.t === 'quiz' && QUIZ[e.q]) { lines.push(e.ok ? `${nm(e.p)}答對了，${QUIZ[e.q].a[0]}` : `${nm(e.p)}答錯了，答案是${QUIZ[e.q].a[0]}`); quiz = true; }
  }
  if (!lines.length) return;
  if (!quiz && Date.now() - quizSaidAt > 4000) { try { window.speechSynthesis.cancel(); } catch {} } /* 題目、答案要讓人聽完 */
  if (quiz) quizSaidAt = Date.now();
  say(lines.slice(-2).join('，')); // 一次最多唸兩句，免得排隊越積越多
}

/* 真人答對的冷知識收進這台的圖鑑（連線時只收自己那位）；新學會的頭上冒一下 */
function learnQuiz(ev) {
  for (const e of ev) if (e.t === 'quiz' && e.ok && G && G.players[e.p] && !G.players[e.p].bot && (mode === 'local' || e.p === myPi)) {
    const add = quizLearn([e.q]), up = quizUnlocked(DICE_SKINS, add); /* 圖鑑剛好學滿門檻：順便恭喜解鎖學霸骰 */
    if (add && view) view.say(e.p, up.length ? `📖 圖鑑 +1　🎉 解鎖 ${up.map((d) => d.icon + d.name).join('、')}！` : '📖 冷知識圖鑑 +1');
  }
}

/* 第 371 輪：真人被神明附身，收進這台的神明圖鑑（連線時只收自己那位；好神壞神、被送神符送來的都算）；第一次遇到的頭上冒一下 */
let godNew = []; /* 第 375 輪：這一局新收進神明圖鑑的（結算畫面用；開新局才清掉） */
function meetGods(ev) {
  for (const e of ev) if (e.t === 'god' && GODS[e.id] && G && G.players[e.p] && !G.players[e.p].bot && (mode === 'local' || e.p === myPi)) {
    if (godsAdd([e.id]).length) { godNew.push(e.id); if (view) view.say(e.p, `🙏 神明圖鑑 +1　${GODS[e.id].icon}${GODS[e.id].name}`); }
  }
}

async function playAll(ev) {
  speakEvents(ev);
  learnQuiz(ev);
  const k = ev.findIndex((e) => e.t === 'miniEnd');
  if (k < 0) { await view.play(ev); chatter(ev); return; }
  await view.play(ev.slice(0, k));
  await showMiniResult($('miniresult'), ev[k], { names: pname, prize: ev[k].prize || CONFIG.miniPrize, poor: G.goalOn, ms: Math.max(1500, 5000 / speed) });
  await view.play(ev.slice(k + 1));
  chatter(ev);
}

function miniReset() {
  if (miniUI) miniUI.cancel();
  clearTimeout(miniTimer);
  miniUI = null; miniReady = null; miniTimer = null; miniForce = false;
  $('miniresult').classList.add('hidden');
}
// 小遊戲階段要做的事。回傳 true＝這個階段由這裡處理，render 不用再往下做
let miniSent = { n: -1, at: 0 }, miniRetry = null;
function miniStep() {
  const on = G.phase === 'mini';
  const pend = on ? legalActions(G).map((a) => a.p) : [];
  if (miniUI && (!on || miniUI.n !== G.mini.n || !pend.includes(miniUI.p))) { miniUI.cancel(); miniUI = null; } // 已經被結算或代交了
  if (!on) { clearTimeout(miniTimer); miniTimer = null; miniForce = false; miniReady = null; return false; }
  if (mode === 'host') { // 斷線的人直接代交；等太久就全部代交
    const off = miniForce ? pend[0] : pend.find((p) => room.isOffline(p));
    if (off != null) { doAction({ type: 'mini', p: off, auto: true }); return true; }
    if (!miniTimer) miniTimer = setTimeout(() => { miniTimer = null; if (G && G.phase === 'mini') { miniForce = true; render(); } }, MINI_LIMIT);
  }
  if (miniReady && miniReady.n === G.mini.n && pend.includes(miniReady.p)) {
    const r = miniReady;
    if (mode === 'guest') { // 送出後 3 秒內不重送：房主可能還在播動畫、分數排在佇列裡，一直重送只會被退回來空轉
      const left = 3000 - (Date.now() - (miniSent.n === r.n ? miniSent.at : 0));
      if (left > 0) { clearTimeout(miniRetry); miniRetry = setTimeout(() => { if (G) render(); }, left + 30); return true; }
      miniSent = { n: r.n, at: Date.now() };
    }
    if (mode !== 'guest') miniReady = null; // 客人留著：送出後沒回音的話，下一次 render 再送
    doAction({ type: 'mini', p: r.p, score: r.score });
    return true;
  }
  // 同機模式：真人全都破產了（只剩電腦在打），幽靈的小遊戲直接照電腦水準代交，不然沒人按就會一直停著
  if (mode === 'local' && G.players.every((q) => q.bot || q.bankrupt)) {
    const ghost = pend.find((p) => !G.players[p].bot);
    if (ghost != null) { doAction({ type: 'mini', p: ghost, auto: true }); return true; }
  }
  const me = mode === 'local' ? pend.find((p) => !G.players[p].bot) : pend.includes(myPi) ? myPi : undefined;
  if (me == null || miniUI) return true;
  const n = G.mini.n;
  const ui = playMini($('mini'), G.mini.game, G.mini.seed, `輪到 ${pname(me)}`);
  miniUI = { n, p: me, cancel: ui.cancel };
  ui.done.then((score) => {
    if (miniUI && miniUI.n === n && miniUI.p === me) miniUI = null;
    if (score == null || !G || G.phase !== 'mini' || G.mini.n !== n) return;
    const prev = miniBest()[G.mini.game];
    bestSave(G.mini.game, score); // 正式局裡玩出來的分數也算個人最佳
    if (Number.isFinite(prev) && score > prev) { // 打破這台裝置上的個人紀錄：紀錄列報一下（玩過才有紀錄，第一次玩不算）
      const m = MINIS[G.mini.game];
      log.unshift(`🏅 ${pname(me)} 打破「${m.name}」個人紀錄：${prev} → ${score} ${m.unit}`);
      log.length = Math.min(log.length, 60);
      renderLog(); sfx('good');
    }
    miniReady = { n, p: me, score };
    render();
  });
  return true;
}

async function doAction(a, auto = false) { /* auto＝回合倒數到了幫真人走的那一步：不能復原 */
  if (busy || waiting) return;
  if (G && isMine(G.cur)) tipDone(tipKey()); // 做了動作就算看過這一則新手提示（客人也算）
  if (mode === 'guest') { // 客人不自己算，送給房主，等房主把結果廣播回來
    waiting = true; cardSel = null;
    net.send({ t: 'act', action: a });
    clearTimeout(waitTimer);
    waitTimer = setTimeout(() => { if (waiting) { waiting = false; if (G) render(); } }, 6000);
    renderActions(); renderDetail();
    return;
  }
  busy = true; cardSel = null;
  const game = G;
  const snap = mode === 'local' && UNDOABLE.has(a.type) && !G.players[G.cur].bot && !autoDebt && !auto ? { G: JSON.parse(JSON.stringify(G)), log: log.slice() } : null;
  let ev;
  try { ev = applyAction(G, a); } catch (err) {
    // 只接「不合法的動作」（畫面還沒更新就連點、舊按鈕）：引擎在改狀態之前就擋下，解除忙碌、重畫就好。
    // 其他錯是引擎 bug、狀態可能改到一半：照樣丟出去，不要假裝沒事（也免得自動籌錢一直重試）
    if (!/^不合法的動作/.test(String(err && err.message))) throw err;
    console.warn(err); busy = false; render(); return;
  }
  actCount++;
  undoSnap = snap && G.phase !== 'over' && G.rng === snap.G.rng ? { ...snap, after: G, ver: actCount } : null; /* 動到亂數（例如蓋房完成任務抽新任務）就不給復原，免得拿來換任務、偷看下一顆骰子 */ /* 任何別的動作（電腦、擲骰…）都會把復原清掉 */
  if (mode === 'host') room.broadcast({ t: 'ev', events: ev, state: snapshot() });
  log.unshift(...describe(ev).reverse());
  log.length = Math.min(log.length, 60);
  if (mode === 'local') {
    try {
      if (G.phase === 'over') localStorage.removeItem(SAVE_KEY);
      else localStorage.setItem(SAVE_KEY, JSON.stringify({ G, log, setup: lastSetup })); // 開局設定一起存：讀檔後回合倒數、再來一局都能沿用
    } catch {}
  }
  if (mode === 'host') hostSave(); /* 12/22：房主每一步也存，重新整理後接得回來 */
  renderActions(); renderLog();
  try { await playAll(ev); } catch (err) { console.error(err); } /* 第 344 輪：動畫中途出錯不要讓整局卡在忙碌（引擎狀態已經算好，下面照樣對齊棋子、解除忙碌） */
  if (G !== game) { if (G && !busy) { view.sync(G); render(); } return; } // 動畫播到一半回主選單或開新局：把棋子對齊新的一局
  view.sync(G);
  busy = false;
  render();
}

// ───────── 畫面 ─────────
function renderHud() {
  const p = G.players[G.cur];
  $('turn').textContent = G.phase === 'over' ? '遊戲結束' : G.phase === 'mini' ? `🎮 小遊戲：${MINIS[G.mini.game].name}` : `輪到 ${pname(G.cur)}${mode !== 'local' && G.cur === myPi ? '（你）' : p.bot ? (p.easy ? '（簡單電腦）' : '（電腦）') : ''}`;
  $('round').textContent = `${G.phase !== 'over' && p.turns + 1 >= G.maxRounds ? '🔥 最後衝刺！過路費 1.5 倍｜' : ''}第 ${Math.min(p.turns + 1, G.maxRounds)}／${G.maxRounds} 回合${G.goalOn && G.phase !== 'over' ? `｜🎯 ${BOARD[G.goal].name}` : ''}${G.phase !== 'over' && jackpotOf(G) >= 900 ? `｜🎰 頭獎 $${jackpotOf(G)}` : ''}${miniCountdown()}`;
  const nb = $('newsbar');
  nb.classList.toggle('hidden', !G.news || G.phase === 'over');
  if (G.news) { nb.textContent = `${newsFull ? newsText(G.news) : newsShort(G.news)}（剩 ${G.news.left} 輪）${newsFull ? '' : ' ⓘ'}`; nb.title = newsText(G.news); }
}
const arrow = (now, before) => (now > before ? '▲' : now < before ? '▼' : '');
const trend = (now, before) => (now > before ? 'up' : now < before ? 'down' : ''); // 台股習慣：紅漲綠跌
// 這一輪的新聞對某支股票是看漲還是看跌（下一輪開盤才反映）
const stockTip = (i) => STOCKS[i].news[G.news ? G.news.id : G.stockNews] || 0;
function renderTicker() {
  const el = $('ticker');
  el.classList.toggle('hidden', !G.stocksOn || G.phase === 'over');
  el.classList.toggle('open', stockOpen);
  if (!G.stocksOn) return;
  el.innerHTML = '<span>📈 股市</span>' + G.stocks.map((x, i) =>
    `<span class="${trend(x.price, x.prev)}">${G.pundit === i ? '🎙️' : ''}${STOCKS[i].icon}${x.price}${arrow(x.price, x.prev)}</span>`).join(''); /* 第 383 輪：被名嘴喊的那檔前面放麥克風 */
}
function renderStockPanel(el) {
  const pi = handOwner(), me = pi >= 0 ? G.players[pi] : null;
  const acts = !busy && !waiting && pi === G.cur && isMine(G.cur) ? legalActions(G) : [];
  const can = (type, n) => acts.some((a) => a.type === type && a.n === n);
  const rows = G.stocks.map((x, i) => {
    const d = x.price - x.prev, tip = stockTip(i);
    return `<tr><td><b>${STOCKS[i].icon} ${STOCKS[i].name}</b>${tip ? `<br><small class="${tip > 0 ? 'up' : 'down'}">📰 新聞${tip > 0 ? '看漲' : '看跌'}</small>` : ''}${G.pundit === i ? `<br><small class="up">🎙️ 名嘴喊漲（下一輪開盤多漲 ${CONFIG.punditPump}%）</small>` : ''}</td>
      <td><b>$${x.price}</b> <small class="${trend(x.price, x.prev)}">${d ? `${arrow(x.price, x.prev)}${Math.abs(d)}` : '持平'}</small>${(() => { const sp = sparkOf(x.hist); return sp ? `<br><small class="spark ${trend(x.price, x.hist[0])}" title="最近 ${x.hist.length} 次開盤價">${sp}</small>` : ''; })()}</td>
      <td>${me ? `${me.shares[i]} 張` : ''}</td>
      <td><button class="small" ${can('stockBuy', i) ? '' : 'disabled'} data-act='${JSON.stringify({ type: 'stockBuy', n: i })}'>買</button>
      <button class="small" ${can('stockSell', i) ? '' : 'disabled'} data-act='${JSON.stringify({ type: 'stockSell', n: i })}'>賣</button></td></tr>`;
  }).join('');
  const left = CONFIG.stockTrades - G.trades;
  const note = !me ? '' : pi !== G.cur ? '輪到你的時候才能買賣' : G.phase === 'debt' ? '欠債中：只能賣' : G.phase !== 'roll' && G.phase !== 'manage' ? '這一步做完才能買賣'
    : left > 0 ? `這回合還能買賣 ${left} 次` : '這回合的買賣次數用完了';
  el.innerHTML = `<h3>📈 股市</h3><table class="stk">${rows}</table>
    <div style="color:var(--soft)">每一輪開盤漲跌一次；一次買賣 1 張，每家最多 ${CONFIG.stockHold} 張。股票算進總資產。${note ? `<br><b>${note}</b>` : ''}</div>
    <div class="row"><button class="small" data-stockclose="1">關閉</button></div>`;
}
function renderLog() {
  $('log').innerHTML = log.map((l) => `<div>${esc(l)}</div>`).join(''); // 紀錄可能是房主傳來的，一律當純文字
  $('log').scrollTop = 0;
}

// 玩家卡上的任務進度：「📜 買到 6 塊地 2／6」，完成後變「✅」
function questLine(i) {
  if (!G.questsOn) return '';
  const q = questProgress(G, i);
  if (!q) return '';
  const d = QUESTS[q.id];
  // 已經完成過一個、正在做第二個：前面多一個 ✅
  return `<span class="quest${q.done ? ' done' : ''}" title="第一個任務領 ${CONFIG.questPrize} 元，第二個領 ${CONFIG.questPrize2} 元">${!q.done && q.count ? '✅ ' : ''}${q.done ? (q.count >= 2 ? '✅✅' : '✅') : '📜'} ${d.text(q.need)}${q.done ? '' : ` ${q.have}／${q.need}`}</span><br>`;
}

function renderPlayers() {
  const worth = G.players.map((p, i) => (p.bankrupt ? -1 : netWorth(G, i)));
  const medal = (i) => (worth[i] < 0 || G.round <= 1 ? '' : ['🥇', '🥈', '🥉', ''][worth.filter((w) => w > worth[i]).length] || ''); /* 目前名次（第 1 輪大家一樣先不顯示） */
  $('players').innerHTML = G.players.map((p, i) => {
    const n = G.owner.filter((o) => o === i).length;
    return `<div class="pl ${i === G.cur && G.phase !== 'over' ? 'cur' : ''} ${p.bankrupt ? 'out' : ''}"
      style="border-left:8px solid ${charOf(p).color}">
      <b>${medal(i)}${G.teams ? (G.teams[i] ? '🔵' : '🔴') : ''}${pname(i)}</b>${mode !== 'local' && i === myPi ? '（你）' : ''}${p.bot ? ' 🤖' : ''}${mode === 'host' && room.isOffline(i) ? ' 📴' : ''}${mode === 'host' && room.isWaiting(i) ? ' ⏳' : ''}${p.jail ? ' 🌀' : ''}${p.charms ? ` 🧿×${p.charms}` : ''}${p.slow ? ' 🐢' : ''}${p.stay ? ' ⏸️' : ''}${p.shield ? ' 🛡️' : ''}${p.freeRent ? ' 🎫' : ''}${p.boost ? ' ✨' : ''}${p.pine ? ' 🍍' : ''}${p.lucky ? ' 🍀' : ''}${p.reverse ? ' 🔙' : ''}${p.bike ? ' 🚲' : ''}<br>
      ${p.god ? `<span title="${GODS[p.god.id].desc}" style="color:${GODS[p.god.id].good ? '#2e9d4c' : '#e0412b'};font-weight:700">${GODS[p.god.id].icon}${GODS[p.god.id].name} 剩 ${p.god.left} 回合</span><br>` : ''}
      ${G.poor === i ? `<span title="每回合搗蛋一次；從別人身邊走過可以甩掉" style="color:#7a4ab0;font-weight:700">${POOR.icon}${POOR.name}跟著</span><br>` : ''}
      ${questLine(i)}${G.goalOn && G.phase !== 'over' && !p.bankrupt && G.goal != null ? `<span class="gdist">🎯 ${goalDist(p.pos, G.goal)} 格</span>` : ''}<span class="cash">${p.bankrupt ? '破產' : `$${p.cash}`}</span><br>
      地 ${n} 塊｜🃏 ${p.hand.length}${G.stocksOn && !p.bankrupt && p.shares.some((n) => n) ? `｜📈 ${p.shares.reduce((a, b) => a + b, 0)}` : ''}｜總資產 ${p.bankrupt ? 0 : netWorth(G, i)}</div>`;
  }).join('');
}

function btn(label, action, cls = '') {
  return `<button class="${cls}" data-act='${JSON.stringify(action)}'>${label}</button>`;
}

// 新手提示：每種情況一句話，看過就記在這台裝置（玩法說明裡可以重看）
const TIPS_KEY = 'islandtycoon.tips';
export const TIPS = {
  roll: '按「擲骰子」前進；電腦上也可以按空白鍵。擲出同點可以再擲一次。',
  buy: '沒人的地可以買。別人踩到要付你過路費；同一區全買下（集滿整組）過路費加倍。',
  manage: '這時可以蓋房子、抵押、買賣股票、用道具卡，做完按「結束回合」。',
  shop: '便利商店：三張道具卡挑一張用現金買，其中一張是今日特價半價。',
  lotto: '彩券行：一張 $50，有機會中累積的頭獎。',
  game: '遊戲攤：免費猜大小，猜對有獎金；也可以賭兩顆同點拿大獎。',
  fork: '岔路口：選山路或海線，按鈕上有寫會停在哪一格。',
  debt: '錢不夠付了：先賣房子、抵押地或賣股票湊錢；真的湊不出來才會破產。',
  jail: '放颱風假中：可以付錢馬上出發，或休息一回合；手上有平安符也能直接用。',
  quiz: '台灣冷知識：三個答案選一個，答對領獎金、答錯不扣錢；答對的題目會收進生涯紀錄的冷知識圖鑑。', /* 第 370 輪：抽到籤詩冷知識那一步原本沒有新手提示 */
};
const tipKey = () => (G.phase === 'roll' && G.players[G.cur] && G.players[G.cur].jail ? 'jail' : G.phase); // 放颱風假也是 roll 階段，要分開說
let tipsSeen = null;
function tipFor(phase) {
  if (!TIPS[phase]) return '';
  if (!tipsSeen) { try { tipsSeen = JSON.parse(localStorage.getItem(TIPS_KEY)) || {}; } catch { tipsSeen = {}; } }
  if (tipsSeen[phase]) return '';
  return TIPS[phase];
}
function tipDone(phase) { // 做了動作就算看過這一則
  if (!TIPS[phase] || !tipsSeen || tipsSeen[phase]) return;
  tipsSeen[phase] = 1;
  try { localStorage.setItem(TIPS_KEY, JSON.stringify(tipsSeen)); } catch {}
}
function renderActions() {
  const p = G.players[G.cur];
  const acts = legalActions(G);
  const has = (t) => acts.some((a) => a.type === t);
  let html = '', hint = '';
  if (G.phase === 'over') { /* 結算畫面另外顯示 */ }
  else if (G.phase === 'mini') hint = `🎮 小遊戲進行中，還有 ${acts.length} 個人沒玩完…`;
  else if (busy) hint = isMine(G.cur) ? '' : `${pname(G.cur)} 行動中…`;
  else if (waiting) hint = '傳送中…';
  else if (!isMine(G.cur)) hint = botControlled(G.cur) || p.bot ? `${pname(G.cur)} 思考中…` : `等 ${pname(G.cur)} 行動…`;
  else if (G.phase === 'buy') {
    const s = BOARD[p.pos];
    const price = buyPrice(G, G.cur, p.pos);
    hint = `「${s.name}」還沒有人買，定價 $${s.price}${price < s.price ? (price === s.price / 2 ? `，土地公幫你打對折 $${price}` : `，殺價高手九折 $${price}`) : ''}`;
    html = (has('buy') ? btn(`買下（$${price}）`, { type: 'buy' }, 'primary') : '') + btn('不買', { type: 'pass' });
    if (!has('buy')) hint += '，現金不夠';
  } else if (G.phase === 'shop') {
    hint = p.hand.length >= CONFIG.handMax ? '便利商店：手上的卡已經滿了' : '便利商店：可以買一張道具卡';
    html = G.shop.map((id) => {
      const ok = acts.some((a) => a.type === 'shopBuy' && a.card === id);
      return `<button ${ok ? '' : 'disabled'} title="${ITEMS[id].desc}" data-act='${JSON.stringify({ type: 'shopBuy', card: id })}'>${ITEMS[id].icon} ${ITEMS[id].name}<br><small>${shopPrice(G, id) !== ITEMS[id].price ? `<s>$${ITEMS[id].price}</s> 🏷️特價 $${shopPrice(G, id)}` : `$${ITEMS[id].price}`}</small></button>`;
    }).join('') + btn('不買', { type: 'pass' });
  } else if (G.phase === 'fork') {
    const n = G.walk.left, end = (side) => BOARD[pathFrom(p.pos, n, side)[n - 1]].name;
    hint = `岔路口！還要走 ${n} 步，選一條路`;
    html = btn(`⛰️ 走山路<br><small>到「${end(1)}」</small>`, { type: 'fork', n: 1 }, 'primary')
      + btn(`🌊 沿海線<br><small>到「${end(0)}」</small>`, { type: 'fork', n: 0 }, 'primary');
  } else if (G.phase === 'lotto') {
    hint = `彩券行：一張 $${CONFIG.lottoPrice}，頭獎累積到 $${jackpotOf(G)} 了！`;
    html = (has('lotto') ? btn(`🎟️ 買一張（$${CONFIG.lottoPrice}）`, { type: 'lotto' }, 'primary') : '') + btn('不買', { type: 'pass' });
  } else if (G.phase === 'game') {
    hint = `遊戲攤：擲兩顆骰子猜大小，猜對領 $${CONFIG.gamePrize}（免費，7 點算莊家贏）；或賭兩顆同點，中了領 $${CONFIG.gameTwinPrize}`;
    html = btn('猜大（8～12）', { type: 'guess', n: 1 }, 'primary') + btn('猜小（2～6）', { type: 'guess', n: 0 }, 'primary') + btn(`🎯 猜同點（中了 ${CONFIG.gameTwinPrize} 元）`, { type: 'guess', n: 2 }) + btn('不玩', { type: 'pass' });
  } else if (G.phase === 'quiz') {
    const z = QUIZ[G.quiz.q];
    hint = `🧠 台灣冷知識（答對領 $${CONFIG.quizPrize}）：${z.q}`;
    html = G.quiz.order.map((k, i) => btn(z.a[k], { type: 'answer', n: i }, 'primary')).join('');
  } else if (G.phase === 'debt') {
    hint = `還欠 $${G.debt.owed}！點自己的地來抵押或拆除${G.stocksOn ? '，或點股市賣股票' : ''}，湊到錢會自動還清`;
    html = btn('幫我自動籌錢', { type: '_auto' }, 'primary') + btn('宣告破產', { type: 'bankrupt' });
  } else if (G.phase === 'roll') {
    if (p.jail) {
      hint = '你在放颱風假';
      html = (has('useCharm') ? btn('用平安符', { type: 'useCharm' }, 'primary') : '')
        + (has('payJail') ? btn(`付 $${CONFIG.jailFee} 馬上出發`, { type: 'payJail' }) : '')
        + btn('休息一回合', { type: 'wait' });
    } else {
      hint = '點自己的地可以蓋房或抵押';
      html = btn('🎲 擲骰子', { type: 'roll' }, 'primary');
    }
  } else if (G.phase === 'manage') {
    hint = '點自己的地可以蓋房或抵押';
    html = btn('結束回合', { type: 'endTurn' }, 'primary');
  }
  $('hint').textContent = (netNote ? `⚠️ ${netNote}　` : '') + hint;
  // 新手提示：這台裝置第一次遇到這種情況才說一次（輪到自己、沒在播動畫時）
  const tip = !busy && !waiting && isMine(G.cur) && G.phase !== 'over' && G.phase !== 'mini' ? tipFor(tipKey()) : '';
  $('tip').textContent = tip ? `💡 ${tip}` : '';
  $('tip').classList.toggle('hidden', !tip);
  if (canUndo()) html += btn('↩️ 復原上一步', { type: '_undo' });
  $('actions').innerHTML = html;
}
function canUndo() {
  return !!undoSnap && mode === 'local' && !busy && !waiting && undoSnap.after === G && undoSnap.ver === actCount
    && G.phase !== 'over' && G.phase !== 'mini' && isMine(G.cur) && undoSnap.G.cur === G.cur;
}
function undoLast() {
  if (!canUndo()) return;
  G = undoSnap.G; log = undoSnap.log; undoSnap = null; selected = null; cardSel = null; autoDebt = false;
  turnKey = ''; /* 回合倒數重新計時：復原的人時間不會變少 */
  log.unshift('↩️ 復原了上一步');
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ G, log, setup: lastSetup })); } catch {}
  view.sync(G); render();
}

// 手牌：同機模式顯示「現在輪到的真人」的牌，連線模式顯示自己的牌
function handOwner() {
  if (!G || G.phase === 'over') return -1;
  if (mode === 'local') return isMine(G.cur) ? G.cur : -1;
  return myPi;
}
function renderHand() {
  const el = $('hand'), pi = handOwner();
  if (pi < 0 || !G.players[pi].hand.length) { el.innerHTML = ''; return; }
  const acts = !busy && !waiting && pi === G.cur ? legalActions(G) : [];
  el.innerHTML = G.players[pi].hand.map((id) => {
    const ok = acts.some((a) => a.type === 'card' && a.card === id);
    return `<button class="cardbtn${ok ? '' : ' off'}${cardSel === id ? ' sel' : ''}" data-card="${id}"><span>${ITEMS[id].icon}</span>${ITEMS[id].name}</button>`;
  }).join('');
}
function renderCardPanel(el) {
  const it = ITEMS[cardSel], pi = handOwner();
  const acts = !busy && !waiting && pi === G.cur ? legalActions(G).filter((a) => a.type === 'card' && a.card === cardSel) : [];
  const me = G.players[G.cur];
  let row = '';
  if (!acts.length) {
    row = `<div style="color:var(--soft)">${pi !== G.cur ? '輪到你的時候才能用' : G.cardUsed ? '這回合已經用過一張卡了' : '現在沒有可以用的對象或時機'}</div>`;
  } else if (acts[0].n != null) {
    row = acts.map((a) => { // 會經過岔路口的話，落點要等選了方向才知道
      const path = pathFrom(me.pos, a.n);
      const forked = me.pos === FORK.at || path.slice(0, -1).includes(FORK.at);
      return btn(`${a.n} 步・${forked ? '過岔路再選' : BOARD[path[a.n - 1]].name}`, a, 'small');
    }).join('');
  } else if (acts[0].target != null) {
    /* 第 284 輪：交換禮物、順手牽羊的對象按鈕標對方手上幾張卡 */
    const cnt = (t) => (cardSel === 'exchange' || cardSel === 'steal' ? `（🃏${G.players[t].hand.length}）` : '');
    row = acts.map((a) => btn(a.target === G.cur ? '自己' : pname(a.target) + cnt(a.target), a, 'small')).join('');
  } else if (acts[0].stock != null) { /* 第 383 輪：財經名嘴選股票（標現價和你手上幾張） */
    row = acts.map((a) => btn(`${STOCKS[a.stock].icon}${STOCKS[a.stock].name} $${G.stocks[a.stock].price}${me.shares[a.stock] ? `（你有 ${me.shares[a.stock]} 張）` : ''}`, a, 'small')).join('');
  } else if (acts[0].sq != null) {
    row = acts.length <= 12 ? acts.map((a) => btn(BOARD[a.sq].name, a, 'small')).join('') : '<div><b>👉 點棋盤上的格子來放</b></div>';
  } else {
    row = btn(cardSel === 'buyout' ? `使用（付 $${buyoutCost(me.pos)}）` : '使用', acts[0], 'primary small');
  }
  el.innerHTML = `<h3>${it.icon} ${it.name}</h3><div>${it.desc}</div><div class="row">${row}<button class="small" data-cardcancel="1">取消</button></div>`;
}

function renderDetail() {
  const el = $('detail');
  if (cardSel && handOwner() >= 0 && G.players[handOwner()].hand.includes(cardSel)) { el.classList.remove('hidden'); renderCardPanel(el); return; }
  cardSel = null;
  if (stockOpen && G.stocksOn && G.phase !== 'over') { el.classList.remove('hidden'); renderStockPanel(el); return; }
  if (G.phase === 'shop' && isMine(G.cur) && !busy) {
    el.classList.remove('hidden');
    el.innerHTML = `<h3>🏪 便利商店</h3>${G.shop.map((id) => `<div><b>${ITEMS[id].icon} ${ITEMS[id].name}</b>（$${ITEMS[id].price}）：${ITEMS[id].desc}</div>`).join('')}`;
    return;
  }
  if (selected == null) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const s = BOARD[selected];
  const o = G.owner[selected];
  let body = '';
  if (s.type === 'prop') {
    const set = o >= 0 && ownsGroup(G, o, s.group);
    body = `<div>${GROUPS[s.group].name}區｜定價 $${s.price}｜每升一級 $${s.cost}</div>
      <table><tr>${CONFIG.levelNames.map((n) => `<td>${n}</td>`).join('')}</tr>
      <tr>${[1, ...CONFIG.levelMult].map((m) => `<td>$${s.rent * m}</td>`).join('')}</tr></table>
      <div>集滿「${GROUPS[s.group].name}」整組過路費 ×${CONFIG.setMult}${set ? '（已達成）' : ''}</div>`;
    if (SPOT_FACTS[s.name]) body += `<div style="color:#7a6248">📍 ${SPOT_FACTS[s.name]}</div>`; /* 第 292 輪：景點小檔案 */
  } else if (s.type === 'station') {
    body = `<div>定價 $${s.price}｜持有 1／2／3／4 座車站，過路費 $${CONFIG.stationRent.join('／$')}</div>`;
    if (STATION_FACTS[s.name]) body += `<div style="color:#7a6248">🚉 ${STATION_FACTS[s.name]}</div>`; /* 第 341 輪：車站小檔案（放在車站那一段，第一次放錯在景點段裡看不到） */
  } else {
    body = `<div>${{
      start: `每次經過或停在這裡，領 $${salaryOf(G, viewer())}`,
      jail: `放颱風假的人停在這裡一回合；也可以付 $${CONFIG.jailFee} 或用平安符提早出發。只是路過不受影響`,
      shop: '停在這裡可以買一張道具卡（三張裡面挑一張）',
      gotojail: '踩到就直接去放颱風假',
      bank: `停在這裡領利息：手上現金的一成，最多 $${CONFIG.bankMax}`,
      lotto: `停在這裡可以花 $${CONFIG.lottoPrice} 買一張彩券，當場開獎`,
      game: `停在這裡免費玩一次猜大小，猜對領 $${CONFIG.gamePrize}`,
      temple: G.godsOn ? '停在這裡拜拜：身上有壞神就送走，不然請一位好神附身' : '停在這裡拜拜：求到一張平安符（可以提早結束颱風假，或抵銷一次颱風卡）',
      card: s.deck ? `抽一張${s.name}（共 ${(G.decks && G.decks[s.deck] ? G.decks[s.deck] : CARDS[s.deck] || []).length} 種）` : '', /* 第 344 輪：這個物件每種格子的說明都會先算，不是抽卡格（沒有 deck）時原本讀 undefined.length 壞掉 */ /* 第 288 輪：沒開神明時請神明的卡不在牌堆裡 */
    }[s.type]}</div>`;
  }
  if (selected === FORK.at) body += `<div><b>⛰️ 岔路口</b>：從這裡出發可以改走山路，5 格後接到「${BOARD[FORK.join].name}」，比沿海線少走 ${FORK.join - FORK.at - (FORK.last - FORK.first + 2)} 格</div>`;
  if (selected >= RING) body += `<div>⛰️ 山路：要從「${BOARD[FORK.at].name}」岔進來</div>`;
  if (G.goalOn && selected === G.goal) body += `<div style="color:#c0392b"><b>🎯 目的地</b>：第一個走過或停在這裡的人領 $${CONFIG.goalPrize}；這時離這裡最遠的人會被${POOR.icon}${POOR.name}纏上（每回合搗蛋，從別人身邊走過可以甩掉）</div>`;
  const here = G.gods.find((x) => x.sq === selected);
  if (here) body += `<div style="color:${GODS[here.id].good ? '#2e9d4c' : '#e0412b'}"><b>${GODS[here.id].icon} ${GODS[here.id].name}在這裡</b>：走過或停下就會附身 ${GODS[here.id].turns} 回合，${GODS[here.id].desc}</div>`;
  { const got = s.price && G.high && G.high.spot ? Number(G.high.spot[s.name]) || 0 : 0; /* 第 276 輪：這塊地這局收了多少過路費 */
    if (got > 0) body += `<div>💰 這局已經收了 $${got | 0} 過路費</div>`; }
  const owner = s.price ? `<div>地主：${o >= 0 ? pname(o) : '無'}${G.mort[selected] ? '（抵押中，不收過路費）' : o >= 0 ? `｜現在過路費 $${o === viewer() ? rentOf(G, selected) : rentFor(G, selected, viewer())}` : ''}</div>` : '';
  let row = '';
  if (!busy && !waiting && G.phase !== 'over' && isMine(G.cur)) {
    const mine = legalActions(G).filter((a) => a.sq === selected);
    const label = {
      build: `升級（$${s.cost ? buildCost(G, G.cur, selected) : 0}）`, sell: `拆一級（拿回 $${s.cost / 2}）`,
      mortgage: `抵押（拿 $${s.price / 2}）`, unmortgage: `贖回（$${s.price ? unmortgageCost(selected) : 0}）`,
    };
    row = mine.map((a) => btn(a.type === 'card' ? `${ITEMS[a.card].icon} 用「${ITEMS[a.card].name}」卡` : label[a.type] || a.type, a, 'small')).join(''); /* 第 343 輪：能對這格用的道具卡（例如升級卡）原本沒有字，按鈕寫 undefined */
  }
  el.innerHTML = `<h3>${s.name}</h3>${body}${owner}${row ? `<div class="row">${row}</div>` : ''}`;
}

// 資產走勢圖：每一輪每個人的總資產連成線（資料在 G.hist，引擎每輪記一筆）
function renderChart() {
  const h = G.hist;
  if (!h || h.length < 3) return '';
  const W = 300, H = 110, pad = 6;
  const max = Math.max(1, ...h.flat()), min = Math.min(...h.flat()), n = h.length - 1; // 縱軸從最低畫到最高，線才分得開
  const x = (k) => pad + (k / n) * (W - pad * 2), y = (v) => H - pad - ((v - min) / (max - min || 1)) * (H - pad * 2);
  const lines = G.players.map((p, i) => `<polyline fill="none" stroke="${charOf(p).color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"
    points="${h.map((row, k) => `${x(k).toFixed(1)},${y(row[i]).toFixed(1)}`).join(' ')}"/>`).join('');
  const legend = G.players.map((p) => `<span><i style="background:${charOf(p).color}"></i>${charOf(p).icon}</span>`).join('');
  return `<div class="chart"><b>📊 總資產走勢</b>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每一輪的總資產走勢"><line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="currentColor" opacity=".25"/>${lines}</svg>
    <div class="legend">${legend}<em>$${min}～$${max}</em></div></div>`;
}

// 下一場小遊戲還有幾輪：引擎在「第 1＋k×每幾輪」的那一輪開始時開小遊戲
function miniCountdown() {
  if (!G.minisOn || G.phase === 'over' || G.phase === 'mini') return '';
  const every = G.miniEvery || CONFIG.miniEvery;
  let next = G.round + 1;
  while ((next - 1) % every) next++;
  if (next > G.maxRounds) return '';
  const left = next - G.round;
  return left === 1 ? '｜🎮 這一輪結束就比小遊戲' : `｜🎮 小遊戲還有 ${left} 輪`;
}

// 精彩時刻：最貴的一筆過路費、第一個破產的人、最後的逆轉（資料在 G.high 和 G.hist）
const HD_DUP = { rent: '💥', spot: '🐔', jackpot: '🎰', bust: '💀', comeback: '🔄', chase: '🔄' }; /* 環島日報頭條講過的事，精彩時刻那行的開頭 emoji（第 291 輪：畫面、複製成績共用） */
function renderHighlights() {
  const out = [], h = G.high, valid = (i) => Number.isInteger(i) && G.players[i];
  if (h && h.rent && valid(h.rent.p) && valid(h.rent.to)) out.push(`💥 最痛的一筆：第 ${h.rent.round | 0} 輪 ${pname(h.rent.p)} 在「${esc(h.rent.where)}」付給 ${pname(h.rent.to)} $${h.rent.amt | 0}`);
  { /* 第 276 輪：金雞母＝整局收最多過路費的那塊地（$300 以上才講） */
    const top = h && h.spot && typeof h.spot === 'object' ? Object.entries(h.spot).map(([k, v]) => [k, Number(v) || 0]).sort((a, b) => b[1] - a[1])[0] : null;
    if (top && top[1] >= 300) {
      const sq = BOARD.findIndex((s) => s.name === top[0] && s.price), o = sq >= 0 ? G.owner[sq] : -1;
      out.push(`🐔 本局金雞母：「${esc(top[0])}」整局收了 $${top[1] | 0} 過路費${valid(o) ? `（地主 ${pname(o)}）` : ''}`);
    }
  }
  if (h && h.set && valid(h.set.p) && GROUPS[h.set.group]) out.push(`🎉 第一個集滿整組：${pname(h.set.p)}（第 ${h.set.round | 0} 輪，${GROUPS[h.set.group].name}）`);
  if (h && h.block && valid(h.block.p)) out.push(`🛡️ 神救援：第 ${h.block.round | 0} 輪 ${pname(h.block.p)} ${{ god: '有媽祖保佑', charm: '用平安符', shield: '用護身符' }[h.block.how] || '用護身符'}，擋下${valid(h.block.by) ? ` ${pname(h.block.by)} 的` : '了'} ${ITEMS[h.block.card] ? `${ITEMS[h.block.card].icon}${ITEMS[h.block.card].name}` : '整人卡'}${(h.blocks | 0) > 1 ? `（整局一共擋下 ${h.blocks | 0} 張）` : ''}`); /* 第 367 輪 */
  if (h && h.jackpot && valid(h.jackpot.p)) out.push(`🎰 彩券頭獎：${pname(h.jackpot.p)} 第 ${h.jackpot.round | 0} 輪抱走 $${h.jackpot.amt | 0}`);
  if (h && h.bust && valid(h.bust.p)) out.push(`💀 第一個破產：${pname(h.bust.p)}（第 ${h.bust.round | 0} 輪）`);
  const hist = G.hist;
  if (hist && hist.length >= 4 && valid(G.winner)) { // 贏家在中途排第幾：落後過才算逆轉
    const mid = hist[Math.floor(hist.length / 2)];
    const place = mid.filter((v) => v > mid[G.winner]).length + 1;
    if (place >= 2) out.push(`🔄 逆轉勝：${pname(G.winner)} 打到一半時還排第 ${place} 名`);
  }
  { const bs = bigSwing(G); if (bs && valid(bs.p)) out.push(`🎢 雲霄飛車：${pname(bs.p)} 第 ${bs.round} 輪總資產一口氣少了 $${bs.amt}`); } /* 第 345 輪 */
  { const dl = diceLuck(G); if (dl) out.push(`🎲 骰運報告：最旺 ${pname(dl.best.p)}（平均 ${dl.best.avg} 點）、最背 ${pname(dl.worst.p)}（平均 ${dl.worst.avg} 點）`); } /* 第 309 輪 */
  G.players.forEach((p, i) => { /* 宿敵：真人整局付最多過路費給誰（$200 以上才算），下一局找他報仇 */
    const m = !p.bot && G.stats && G.stats[i] && G.stats[i].rentTo;
    if (!m || typeof m !== 'object') return;
    const [q, amt] = Object.entries(m).map(([k, v]) => [Number(k), Number(v) || 0]).filter(([k]) => k !== i && valid(k)).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] || [];
    if (amt >= 200) out.push(`😤 ${pname(i)} 的宿敵：${pname(q)}（整局收了你 $${amt | 0} 過路費，下一局討回來！）`);
  });
  G.players.forEach((p, i) => { /* 石虎躲貓貓：溜走幾次、省下多少過路費 */
    const s = G.stats && G.stats[i], n = s ? Number(s.dodge) || 0 : 0;
    if (n > 0) out.push(`🌿 躲貓貓：${pname(i)} 溜走 ${n | 0} 次，省下 $${Number(s.dodgeAmt) | 0} 過路費`);
  });
  if (critFor === G && critThisGame > 0) out.push(`🔭 這局你在草地上發現石虎 ${critThisGame} 次`);
  if (G.questsOn) { // 誰完成了個人任務
    const done = G.players.map((_, i) => ({ i, q: questProgress(G, i) })).filter((x) => x.q && (x.q.done || x.q.count > 0));
    out.push(done.length ? `📜 完成任務：${done.map((x) => `${pname(x.i)}（${Math.max(1, x.q.count)} 個）`).join('、')}` : '📜 這局沒有人完成個人任務');
  }
  { /* 第 291 輪：頭條已經講過的那一行不再重複 */
    const hd = headlineOf(G, pname), dup = hd ? HD_DUP[hd.kind] : '';
    if (dup) for (let k = out.length - 1; k >= 0; k--) if (out[k].startsWith(dup)) out.splice(k, 1);
  }
  return out.length ? `<div class="awards"><b>✨ 精彩時刻</b>${out.map((t) => `<div class="hl">${t}</div>`).join('')}</div>` : '';
}

// 每日挑戰的結算列：這次多少、今日最佳、第幾次
function renderDaily() {
  if (!dailyOn || mode !== 'local') return '';
  const worth = G.players[0].bankrupt ? 0 : netWorth(G, 0);
  const d = dailyRecord(worth, `${dailyStamp}:${G.rng}:${G.round}:${worth}`, dailyOn);
  const sk = streakNext(streakLoad(), dailyOn);
  try { localStorage.setItem(STREAK_KEY, JSON.stringify(sk)); } catch {}
  const skLine = sk.n >= 2 ? `🔥 連續挑戰 ${sk.n} 天` : '🔥 連續挑戰 1 天｜明天再來就是 2 天';
  return `<div class="awards"><b>🗓️ 每日挑戰 ${esc(dailyOn)}</b>
    <div class="hl">${skLine}</div>
    <div class="hl">這次總資產 $${worth}${d.newBest && d.best === worth ? '　🎉 今日新高！' : ''}</div>
    <div class="hl">今日最佳 $${d.best}｜已挑戰 ${d.tries} 次｜按「再來一局」骰運一樣，換個打法試試</div></div>`;
}

// 連續對戰：用「再來一局」連著玩時，累計每個人贏了幾局（回主選單就歸零）。第二局起才顯示
let series = { wins: {}, games: 0, last: '' };
function renderSeries() {
  const key = `${G.rng}:${G.round}`;
  if (series.last !== key && Number.isInteger(G.winner) && G.players[G.winner]) { // 同一局重畫不會重複算
    series.last = key; series.games++;
    const n = G.players[G.winner].name;
    series.wins[n] = (series.wins[n] || 0) + 1;
  }
  if (series.games < 2) return '';
  return `<div class="awards"><b>🏆 連續對戰（第 ${series.games} 局）</b><div class="hl">${G.players.map((p, i) => `${pname(i)} ${series.wins[p.name] || 0} 勝`).join('、')}</div></div>`;
}

// 終局稱號（純趣味，不影響名次）
function renderAwards() {
  const list = awards(G);
  if (!list.length) return '';
  return `<div class="awards"><b>🎖️ 本局稱號</b>${list.map((w) => {
    const a = AWARDS.find((x) => x.id === w.id);
    return `<div class="award"><span>${a.icon} ${a.name}</span><span>${pname(w.p)}<small>${a.text(w.n)}</small></span></div>`;
  }).join('')}</div>`;
}

let lastFresh = [], lastStreak = 0, lastDiceNew = [], lastSpotNew = [], lastLapUp = '', lastLapSkins = []; /* lastLapUp：第 335 輪，這局剛好升級的環島等級 */ /* lastDiceNew：這局剛好贏滿門檻解鎖的骰子（冠軍骰） */
let overShown = null; /* 頒獎動畫只在每局第一次出結算時播 */
function renderOver() {
  const el = $('over');
  if (G.phase !== 'over' || busy) { el.classList.add('hidden'); return; } // 最後一段動畫播完才出結算（不然動畫中按再來一局會留下殘影）
  const rank = G.players.map((p, i) => ({ i, w: p.bankrupt ? -1 : netWorth(G, i) })).sort((a, b) => b.w - a.w);
  // 生涯紀錄：這台裝置上的真人（連線時就是自己）有參加才記；同一局只記一次
  const mine = mode === 'local' ? G.players.map((_, i) => i).filter((i) => !G.players[i].bot) : myPi >= 0 ? [myPi] : [];
  let fresh = [], diceNew = [], spotNew = [], lapUp = '', lapSkins = []; // spotNew：這局新收進景點圖鑑的；這一局第一次拿到的稱號（生涯收集解鎖）；剛解鎖的骰子
  if (mine.length) {
    const before = careerLoad().awards, winsBefore = careerLoad().wins || 0, charsBefore = { ...(careerLoad().chars || {}) }, lapsBefore = lapsLoad();
    const got = awards(G).filter((w) => mine.includes(w.p)).map((w) => w.id);
    const saved = careerRecord({
      key: `${G.rng}:${G.round}:${G.players.map((p) => p.name).join(',')}`,
      won: G.teams && G.winTeam != null ? mine.some((i) => G.teams[i] === G.winTeam) : mine.includes(G.winner), // 組隊：自己的隊贏就算贏
      worth: Math.max(...mine.map((i) => (G.players[i].bankrupt ? 0 : netWorth(G, i)))),
      awards: got,
      chars: (G.teams && G.winTeam != null ? mine.filter((i) => G.teams[i] === G.winTeam) : mine.filter((i) => i === G.winner)).map((i) => G.players[i].char), /* 角色勝場圖鑑 */
      icon: charOf(G.players[mine[0]]).icon, day: todayStr(), /* 第 308 輪：生涯紀錄「最近 5 局」 */
      laps: Math.max(0, ...mine.map((i) => ((G.stats || [])[i] || {}).laps || 0)), /* 第 318 輪：累計環島圈數（同一台多個真人取跑最多圈的那位） */
    });
    const cl = careerLoad(); // 記過了（同一局重畫、重新整理、重連）：這一局就是最後記的那局，連勝數照紀錄
    if (saved || cl.last === String(`${G.rng}:${G.round}:${G.players.map((p) => p.name).join(',')}`).slice(0, 200)) lastStreak = cl.streak;
    if (saved) fresh = [...new Set(got)].filter((id) => !before[id]);
    else fresh = lastFresh; // 同一局重畫：沿用上次算出來的
    lastFresh = fresh;
    diceNew = saved ? DICE_SKINS.filter((d) => (d.wins && winsBefore < d.wins && (cl.wins || 0) >= d.wins) || (d.char && !(charsBefore[d.char] > 0) && ((cl.chars || {})[d.char] || 0) > 0)) : lastDiceNew; /* 冠軍骰看勝場、石虎骰看第一次用石虎贏 */
    lastDiceNew = diceNew;
    spotNew = saved ? spotsAdd(mine.flatMap((i) => ((G.stats && G.stats[i] && G.stats[i].seen) || []).map((sq) => BOARD[sq] && BOARD[sq].name)).filter((n) => SPOT_FACTS[n])) : lastSpotNew; /* 第 293 輪：景點圖鑑 */
    lastSpotNew = spotNew;
    lapUp = saved ? (lapsRank(lapsLoad()) !== lapsRank(lapsBefore) ? lapsRank(lapsLoad()) : '') : lastLapUp; /* 第 335 輪：環島等級升級 */
    lastLapUp = lapUp;
    lapSkins = saved ? DICE_SKINS.filter((d) => d.laps && lapsBefore < d.laps && lapsLoad() >= d.laps) : lastLapSkins; /* 第 366 輪：環島骰看累計圈數，輸的那局也可能解鎖，所以不跟「生涯第 N 勝」那行放一起 */
    lastLapSkins = lapSkins;
  }
  const teamLine = G.teams && G.winTeam != null ? `<h2>${TEAMS[G.winTeam]}獲勝！</h2><p style="text-align:center">🔴 紅隊 $${teamWorth(G, 0)}　vs　🔵 藍隊 $${teamWorth(G, 1)}</p>` : '';
  el.querySelector('.box').innerHTML = `${teamLine}<h2>🏆 ${pname(G.winner)} ${G.teams ? '是隊上 MVP' : '獲勝！'}</h2>
    ${(() => { const hd = headlineOf(G, pname); return hd ? `<div class="paper"><div class="pphead">📰 環島日報｜終場號外</div><div class="pptitle">${hd.title}</div><div class="ppsub">${hd.sub}</div></div>` : ''; })()}
    <ol>${rank.map((r) => `<li${wonGame(G, r.i) ? ' class="overwin"' : ''}>${G.teams ? (G.teams[r.i] ? '🔵' : '🔴') : ''}${pname(r.i)}：${r.w < 0 ? '破產' : `總資產 $${r.w}`}</li>`).join('')}</ol>
    ${renderChart()}
    ${mine.length && lastStreak >= 2 ? `<div class="awards"><b>🔥 連勝 ${lastStreak} 局！</b></div>` : ''}
    ${diceNew.length ? `<div class="awards"><b>🎉 生涯第 ${careerLoad().wins} 勝！解鎖 ${diceNew.map((d) => `${d.icon} ${d.name}`).join('、')}</b><div class="hl">到「🎮 練習小遊戲」最上面換上</div></div>` : ''}
    ${fresh.length ? `<div class="awards"><b>🆕 第一次拿到</b><div class="hl">${fresh.map((id) => { const a = AWARDS.find((x) => x.id === id); return a ? `${a.icon} ${a.name}` : ''; }).join('、')}　（生涯紀錄收集 +${fresh.length}）</div></div>` : ''}
    ${lapUp ? `<div class="awards"><b>🏁 環島升級：${lapUp}</b><div class="hl">生涯累計環島 ${lapsLoad()} 圈</div></div>` : ''}
    ${lapSkins.length ? `<div class="awards"><b>🎉 環島滿 ${lapSkins[0].laps} 圈！解鎖 ${lapSkins.map((d) => `${d.icon} ${d.name}`).join('、')}</b><div class="hl">到「🎮 練習小遊戲」最上面換上</div></div>` : ''}
    ${spotNew.length ? `<div class="awards"><b>📍 景點圖鑑 +${spotNew.length}（${spotsLoad().filter((s) => SPOT_FACTS[s]).length}／${Object.keys(SPOT_FACTS).length}）</b><div class="hl">${spotNew.slice(0, 6).join('、')}${spotNew.length > 6 ? ` 等 ${spotNew.length} 個` : ''}　到「🏅 生涯紀錄」看小檔案</div></div>` : ''}
    ${godNew.length ? `<div class="awards"><b>🙏 神明圖鑑 +${godNew.length}（${godsLoad().filter((id) => GODS[id]).length}／${Object.keys(GODS).length}）</b><div class="hl">${godNew.filter((id) => GODS[id]).map((id) => `${GODS[id].icon}${GODS[id].name}`).join('、')}　到「🏅 生涯紀錄」看介紹</div></div>` : ''}
    <div class="awards"><b>💬 大家的感想</b>${rank.map((r, k) => { const c = G.players[r.i].char; const pool = (END_LINES[c] || {})[wonGame(G, r.i) ? 'win' : 'lose'] || []; /* 第 278 輪：組隊看隊伍輸贏 */ const t = r.w < 0 ? (LINES[c] || {}).bust : pool[Math.abs((G.rng | 0) + r.i * 7) % (pool.length || 1)]; /* 每局換一句（同一局重畫不會變） */ return t ? `<div class="hl">${pname(r.i)}：「${t}」</div>` : ''; }).join('')}</div>
    ${renderSeries()}
    ${renderDaily()}
    ${renderHighlights()}
    ${renderAwards()}
    ${mode === 'guest' ? '<div class="sub">等房主按「再來一局」就會直接開始</div>' : ''}
    ${mode !== 'guest' && lastSetup ? '<button class="primary" id="rematch">再來一局</button> ' : ''}<button${mode !== 'guest' && lastSetup ? '' : ' class="primary"'} id="again">回主選單</button> <button id="sharebtn">📋 複製成績</button> <button id="picbtn">📸 存成圖片</button>`;
  el.classList.remove('hidden');
  const overKey = `${G.rng}:${G.round}:${G.winner}:${G.players.length}`; /* 用這一局的固定值判斷：客人重連拿到新的狀態物件也不會重播 */
  if (overShown !== overKey) { /* 頒獎典禮：這一局第一次出結算時，名次從最後一名往第一名一個一個跳出來，再來是精彩時刻、稱號；同一局重畫就直接顯示 */
    overShown = overKey;
    const lis = [...el.querySelectorAll('.box > ol li')].reverse();
    const rest = [...el.querySelectorAll('.box .awards .hl, .box .awards > b')];
    const all = [...lis, ...rest];
    const delay = (k) => 0.2 + (k < lis.length ? k * 0.45 : lis.length * 0.45 + (k - lis.length) * 0.08);
    all.forEach((x, k) => { x.style.animation = `overpop .4s ${delay(k).toFixed(2)}s both`; });
    /* 保險：時間到就拿掉動畫直接顯示（分頁在背景、畫面沒在更新時動畫可能卡在透明） */
    setTimeout(() => all.forEach((x) => { x.style.animation = 'none'; }), (delay(all.length) + 0.6) * 1000);
  }
  $('again').onclick = quit;
  $('picbtn').onclick = () => { // 把結算畫成一張 1080×1350 的圖，存到裝置（可以直接傳 LINE）
    const W = 1080, rows = rank.length, aw = awards(G);
    const c = document.createElement('canvas'); c.width = W; c.height = 2000; // 先畫在夠高的畫布上，最後再依內容裁切
    const x = c.getContext('2d');
    const bg = x.createLinearGradient(0, 0, 0, 1350); bg.addColorStop(0, '#fff3d6'); bg.addColorStop(1, '#ffd9a8');
    x.fillStyle = bg; x.fillRect(0, 0, W, c.height); /* 第 271 輪：原本只塗到 1350，4 人＋稱號多時圖的底部會透明一條 */
    x.textAlign = 'center'; x.fillStyle = '#3b2a1a';
    x.font = 'bold 64px sans-serif'; x.fillText('🍉 西瓜君環島大亨', W / 2, 120);
    x.font = 'bold 56px sans-serif'; x.fillText(G.teams && G.winTeam != null ? `🏆 ${TEAMS[G.winTeam]}獲勝！` : `🏆 ${plain(G.winner)} 獲勝！`, W / 2, 230);
    x.textAlign = 'left'; x.font = '44px sans-serif';
    rank.forEach((r, k) => {
      const y = 340 + k * 80;
      x.fillStyle = k === 0 ? '#c0392b' : '#3b2a1a';
      x.fillText(`${['🥇', '🥈', '🥉', '4️⃣'][k] || ''} ${plain(r.i)}`, 120, y);
      x.textAlign = 'right'; x.fillText(r.w < 0 ? '破產' : `$${r.w}`, W - 120, y); x.textAlign = 'left';
    });
    let y = 360 + rows * 80;
    x.fillStyle = '#7a5a3a'; x.font = 'bold 40px sans-serif'; x.fillText('🎖️ 本局稱號', 120, y);
    x.font = '36px sans-serif'; x.fillStyle = '#3b2a1a';
    { /* 第 271 輪：稱號多了（一局平均 11 個），原本只畫前 9 個；超過 9 個改兩欄，全部畫出來 */
      const list = aw.map((w) => { const a = AWARDS.find((z) => z.id === w.id); return a ? `${a.icon} ${a.name}　${G.players[w.p].name}` : ''; }).filter(Boolean);
      const two = list.length > 9, per = two ? Math.ceil(list.length / 2) : list.length;
      list.forEach((t, k) => { const col = two && k >= per ? 1 : 0, row = col ? k - per : k; x.fillText(t, col ? 570 : 140, y + 62 * (row + 1), two ? 400 : 820); });
      y += 62 * per;
    }
    // 依內容裁掉下面的空白：圖的高度＝內容＋頁尾，最少 720
    const H = Math.max(720, y + 150);
    x.textAlign = 'center'; x.fillStyle = '#9a7a5a'; x.font = '30px sans-serif';
    x.fillText(`${new Date().toLocaleDateString('zh-TW')}｜${G.maxRounds} 回合`, W / 2, H - 50);
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    out.getContext('2d').drawImage(c, 0, 0);
    const link = document.createElement('a');
    link.download = `環島大亨_${Date.now()}.png`;
    link.href = out.toDataURL('image/png');
    document.body.appendChild(link); link.click(); link.remove();
    if ($('picbtn')) $('picbtn').textContent = '✔ 已存圖';
  };
  $('sharebtn').onclick = async () => { // 把成績整理成一段純文字放進剪貼簿，方便貼給朋友
    const lines = [G.teams && G.winTeam != null ? `🍉 西瓜君環島大亨｜${TEAMS[G.winTeam]}獲勝！（紅隊 ${teamWorth(G, 0)} 元 vs 藍隊 ${teamWorth(G, 1)} 元）` : `🍉 西瓜君環島大亨｜${plain(G.winner)} 獲勝！`, ...rank.map((r, k) => `${k + 1}. ${plain(r.i)}：${r.w < 0 ? '破產' : `總資產 ${r.w} 元`}`)];
    const hd = headlineOf(G, plain); if (hd) lines.splice(1, 0, `📰 ${hd.title}`); /* 第 289 輪：環島日報頭條放在第二行 */
    if (dailyOn && mode === 'local') lines.splice(1, 0, dailyShareLine(dailyOn, G.players[0].bankrupt ? 0 : netWorth(G, 0), streakLoad())); /* 第 307 輪：每日挑戰寫日期和我的成績，朋友才能比 */
    const dup = hd ? HD_DUP[hd.kind] : ''; /* 精彩時刻跟頭條講同一件事的那行就不重複貼 */
    const aw = awards(G).map((w) => { const a = AWARDS.find((x) => x.id === w.id); return a ? `${a.icon}${a.name} ${G.players[w.p].name}` : ''; }).filter(Boolean);
    if (aw.length) lines.push(`稱號：${aw.join('、')}`);
    { /* 第 273 輪：順便帶上精彩時刻的前兩行（最貴過路費、逆轉之類），貼給朋友比較有話題 */
      const box = document.createElement('div'); box.innerHTML = renderHighlights();
      [...box.querySelectorAll('.hl')].map((x) => x.textContent.trim()).filter((t) => t && !/沒有人/.test(t) && !(dup && t.startsWith(dup))).slice(0, 2).forEach((t) => lines.push(`✨ ${t}`));
    }
    const text = lines.join('\n');
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { // 有些瀏覽器不給用剪貼簿：退回舊方法
      const t = document.createElement('textarea');
      t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      t.remove();
    }
    if ($('sharebtn')) $('sharebtn').textContent = ok ? '✔ 已複製' : '複製失敗';
  };
  if ($('rematch')) $('rematch').onclick = rematch;
}

// 連線時有人掛機：輪到某位客人超過 AFK_MS 都沒動作，房主畫面會多一顆「幫他走這一步」（照電腦的打法走一步）
const AFK_MS = 40000;
let idleKey = '', idleSince = 0, idleTimer = null, actCount = 0;
function renderNudge() {
  const el = $('nudge');
  clearTimeout(idleTimer); idleTimer = null;
  const stuck = mode === 'host' && G && G.phase !== 'over' && G.phase !== 'mini' && !busy && G.cur !== myPi && !botControlled(G.cur);
  if (!stuck) { el.classList.add('hidden'); idleKey = ''; return; }
  const key = `${G.cur}:${actCount}`; // 那位玩家每做一個動作 actCount 就會變，重新計時
  if (key !== idleKey) { idleKey = key; idleSince = Date.now(); }
  const left = AFK_MS - (Date.now() - idleSince);
  if (left > 0) { el.classList.add('hidden'); idleTimer = setTimeout(() => { if (G) render(); }, left + 50); return; }
  el.textContent = `⏰ ${pname(G.cur)} 好像不在，幫他走這一步`;
  el.classList.remove('hidden');
}

/* 第 287 輪：回合倒數也掛在黏在畫面底部的按鈕列上方（375×667 小手機原本的倒數排在畫面外，看不到就被電腦代打）；按鈕列重畫只換裡面的按鈕，這兩個屬性會留著 */
function timerBar(txt, hurry) {
  const a = $('actions');
  if (!a) return;
  if (txt) { a.dataset.timer = txt; if (hurry) a.dataset.hurry = '1'; else delete a.dataset.hurry; } else { delete a.dataset.timer; delete a.dataset.hurry; }
}
// 回合倒數：只在同機模式、有勾「回合倒數」時；真人輪到、沒在播動畫時開始數，任何動作都會重新數
const TURN_MS = 30000;
let turnTimer = null, turnTick = null, turnKey = '', turnEnd = 0;
function renderTurnTimer() {
  const on = mode === 'local' && lastSetup && lastSetup.turnTimer && G && G.phase !== 'over' && G.phase !== 'mini'
    && !busy && G.players[G.cur] && !G.players[G.cur].bot && !G.players[G.cur].bankrupt
    && $('help').classList.contains('hidden'); /* 第 288 輪：看說明時不數，關掉說明重新數 30 秒（原本看規則看到一半就被電腦代打） */
  const key = on ? `${G.cur}:${actCount}:${G.phase}` : '';
  if (key === turnKey) return;
  turnKey = key; clearTimeout(turnTimer); clearInterval(turnTick); $('turntimer').classList.add('hidden'); timerBar('');
  if (!on) return;
  turnEnd = Date.now() + TURN_MS;
  const show = () => { const s = Math.max(0, Math.ceil((turnEnd - Date.now()) / 1000)); $('turntimer').textContent = `⏱️ ${s} 秒`; $('turntimer').classList.toggle('hurry', s <= 10); timerBar(`⏱️ ${s} 秒`, s <= 10); };
  show(); $('turntimer').classList.remove('hidden');
  turnTick = setInterval(show, 500);
  turnTimer = setTimeout(() => {
    clearInterval(turnTick); $('turntimer').classList.add('hidden'); timerBar('');
    if (G && !busy && mode === 'local' && G.phase !== 'over' && G.phase !== 'mini') { sfx('tap'); doAction(chooseAction(G), true); }
  }, TURN_MS);
}

function render() {
  renderHud(); renderTicker(); renderLog(); renderPlayers(); renderActions(); renderHand(); renderDetail(); renderOver(); renderNudge(); renderTurnTimer();
  if (view && view.crown) { /* 3D：第一名頭上戴皇冠（第 1 輪大家一樣先不戴；結束後交給贏家動畫） */
    const w = G.players.map((p, i) => (p.bankrupt ? -1 : netWorth(G, i))), top = Math.max(...w);
    view.crown(G.round > 1 && G.phase !== 'over' && w.filter((x) => x === top).length === 1 ? w.indexOf(top) : -1);
  }
  if (view && view.wanted) view.wanted(G.phase !== 'over' && G.news && G.news.id === 'wanted' ? wantedLead(G) : -1); /* 第 282 輪：懸賞第一名期間，第一名頭上掛懸賞單 */
  view.select(selected);
  clearTimeout(botTimer);
  if (busy || waiting || G.phase === 'over') return;
  while (pendingGuests.length) { // 房主動畫播完才處理客人剛送來的動作
    const a = pendingGuests.shift();
    if (a.type === 'mini' ? G.phase === 'mini' && G.mini.scores[a.p] == null : legalActions(G).some((x) => sameAction(x, a))) { doAction(a); return; }
  }
  if (miniStep()) return;
  if (autoDebt) {
    if (G.phase === 'debt' && isMine(G.cur)) { doAction(chooseAction(G)); return; }
    autoDebt = false;
  }
  if (botControlled(G.cur)) {
    botTimer = setTimeout(() => { if (G && !busy && botControlled(G.cur)) doAction(chooseAction(G)); }, BOT_DELAY / speed);
  }
}

// ───────── 連線：大廳 ─────────
const netErr = (type) => ({
  'peer-unavailable': '找不到這個房間（房號打錯，或房主已離開）',
  'no-lib': '連線元件沒載入，請檢查網路後重新整理',
  timeout: '連線逾時',
  network: '和配對伺服器的連線中斷',
  'unavailable-id': '房號被佔用',
}[type] || `連線發生問題（${type}）`);

/* 12/22：連線時手機螢幕保持亮著：等別人走的時候手機自動鎖螢幕，連線就會斷。瀏覽器不支援（或不給）就算了 */
let wake = null, waking = false;
async function keepAwake() {
  const want = mode !== 'local' && document.visibilityState === 'visible';
  if (want && !wake && !waking && navigator.wakeLock) {
    waking = true;
    try {
      const w = await navigator.wakeLock.request('screen');
      if (mode === 'local') await w.release(); /* 拿到的時候已經離開房間了 */
      else { wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); }
    } catch {}
    waking = false;
  } else if (!want && wake) {
    const w = wake; wake = null;
    try { await w.release(); } catch {}
  }
}
document.addEventListener('visibilitychange', keepAwake); /* 切出去再回來，瀏覽器會自己放掉，要重拿 */

/* 12/22：房主重新整理、手機把瀏覽器關掉，或不小心按了回主選單，原本整個房間就沒了。
   現在連線局每一步都存在房主這台裝置；回到開局畫面會出現「回到房間」，用同一個房號接回去，朋友那邊會自動重新連上 */
const HOST_KEY = 'islandtycoon.host';
const HOST_TTL = 30 * 60000; /* 超過 30 分鐘沒動就不給接了 */
const HOST_GRACE = 60000; /* 房主接回來後等朋友重新連上的時間，過了還沒回來才由電腦代打 */
function hostSave() {
  if (mode !== 'host' || !room || !room.started || !G) return;
  try {
    if (G.phase === 'over') localStorage.removeItem(HOST_KEY);
    else localStorage.setItem(HOST_KEY, JSON.stringify({ code: roomCode, ver: VER, at: Date.now(), G, log, setup: lastSetup, room: room.dump() }));
  } catch {}
}
function hostLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(HOST_KEY));
    if (s && s.ver === VER && Date.now() - s.at < HOST_TTL && s.G && Array.isArray(s.G.players) && s.G.phase !== 'over' && cleanCode(s.code).length === 4 && s.room) return s;
  } catch {}
  return null;
}
function hostDrop() { try { localStorage.removeItem(HOST_KEY); } catch {} }
function hostBackShow() {
  const s = hostLoad();
  $('hostback').classList.toggle('hidden', !s);
  if (!s) return;
  $('hostbackcode').textContent = cleanCode(s.code);
  $('hostbackinfo').textContent = `${s.G.players.map((p) => cleanName(p.name) || '玩家').join('、')}｜朋友那邊會自動重新連上`;
}
const waitingBack = () => mode === 'host' && !!room && !!G && G.players.some((_, i) => room.isWaiting(i));

/* 12/22：記住在哪個房間用哪個身分。朋友從 LINE 再點一次連結會開新分頁（身分不一樣），帶著舊身分去問，房主才認得是同一個人 */
const JOIN_KEY = 'islandtycoon.joined';
function joinMark() { try { localStorage.setItem(JOIN_KEY, JSON.stringify({ code: roomCode, id: clientId })); } catch {} }
function joinClaim() {
  try { const c = JSON.parse(localStorage.getItem(JOIN_KEY)); return c && c.code === roomCode && c.id !== clientId ? String(c.id).slice(0, 64) : ''; } catch { return ''; }
}

function leaveNet() {
  if (net) net.close();
  clearTimeout(waitTimer);
  net = null; room = null; lobby = null; link = null;
  queue = []; pendingGuests = []; waiting = false; netNote = ''; myPi = -1;
}

function showLobby(note) {
  netNote = note || '';
  $('setup').classList.add('hidden');
  $('game').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  renderLobby();
  keepAwake();
}

function renderLobby() {
  if (mode === 'local' || G) return;
  const seats = mode === 'host' ? room.view() : lobby ? lobby.seats : null;
  const me = mode === 'host' ? 0 : lobby ? lobby.you : -1;
  $('roomcode').textContent = roomCode;
  $('lobbynote').textContent = netNote || (mode === 'host' ? '把房號或邀請連結傳給朋友，人到齊就開始' : seats ? `等房主開始遊戲｜${lobby.short ? `短局 ${CONFIG.short.rounds} 回合` : `標準局 ${CONFIG.maxRounds} 回合`}${lobby.off && lobby.off.length ? `｜房主設定：${lobby.off.join('、')}` : ''}` : '');
  $('seats').innerHTML = !seats ? '' : seats.map((s, i) => {
    const c = CHARACTERS.find((x) => x.id === s.char);
    const label = { host: '房主', guest: '玩家', bot: '電腦', open: '等待加入…', closed: '關閉' }[s.kind] + (s.name && s.kind !== 'bot' ? `｜${cleanName(s.name)}` : '');
    const others = new Set(seats.filter((x, j) => j !== i && x.char).map((x) => x.char));
    let right = c ? `<span>${c.icon} ${c.name}</span>` : '';
    if (i === me) {
      right = `<select id="mychar">${CHARACTERS.filter((x) => !others.has(x.id))
        .map((x) => `<option value="${x.id}"${x.id === s.char ? ' selected' : ''}>${x.icon} ${x.name}</option>`).join('')}</select>`;
    }
    const toggle = mode === 'host' && ['open', 'bot', 'closed'].includes(s.kind) ? `<button class="small" data-seat="${i}">切換</button>` : '';
    return `<div class="slot"><span class="no">座位 ${i + 1}</span><span style="flex:1">${label}${i === me ? '（你）' : ''}</span>${right}${toggle}</div>`;
  }).join('');
  $('lobbystart').classList.toggle('hidden', mode !== 'host');
  $('copylink').classList.toggle('hidden', mode !== 'host');
  qrShow();
  $('lobbylenrow').classList.toggle('hidden', mode !== 'host');
  $('lobbyopts').classList.toggle('hidden', mode !== 'host');
  $('lobbynewbierow').classList.toggle('hidden', mode !== 'host');
  $('lobbybotrow').classList.toggle('hidden', mode !== 'host' || !seats || !seats.some((x) => x.kind === 'bot'));
  $('lobbystart').disabled = !(mode === 'host' && room.canStart());
}

// ───────── 連線：房主 ─────────
function makeRoom() {
  return createRoom({ ver: VER,
    send: (conn, msg) => net && net.send(conn, msg),
    onChange: () => {
      if (netNote.startsWith('等朋友') && !waitingBack()) netNote = ''; /* 接回房間後大家都回來了 */
      hostSave(); /* 座位有變（朋友重連、開新分頁接手座位）也要存，不然房主這時重新整理，存檔裡還是舊身分 */
      if (G) render(); else renderLobby();
    },
    getSync: () => ({ state: snapshot(), log }),
    onEmote: (pi, i) => { // 客人送表情：每人每秒最多一個，房主顯示後轉給所有人
      const now = Date.now();
      if (!G || !EMOTES[i] || now - (emoteSeen[pi] || 0) < 1000) return;
      emoteSeen[pi] = now;
      showEmote(pi, i);
      room.broadcast({ t: 'emote', p: pi, i });
    },
    onGuestAction: (pi, a) => {
      if (!G || G.phase === 'over' || !a) return false;
      if (a.type === 'mini') { // 小遊戲大家同時交分數：只能交自己的、不能叫房主代打
        if (G.phase !== 'mini' || G.mini.scores[pi] != null || pendingGuests.some((x) => x.p === pi)) return false;
        a = { type: 'mini', p: pi, score: Number(a.score) };
      } else if (G.cur !== pi || pendingGuests.length || !legalActions(G).some((x) => sameAction(x, a))) return false;
      if (busy) pendingGuests.push(a); else doAction(a);
      return true;
    },
  });
}

function hostRoom(tries = 0) {
  leaveNet(); dailyOn = ''; hostDrop(); /* 開新房間：舊的那局不接了 */
  mode = 'host'; roomCode = randomCode(); G = null;
  room = makeRoom();
  optsBuild('lobbyopts');
  room.setHostName(myName());
  room.setShort($('lobbylen').value === 'short');
  room.setOff(optsTag(optsRead('lobbyopts')));
  showLobby('開房間中…');
  hostNet(false, tries);
}

function hostNet(resume, tries) {
  const me = {}; link = me; /* 舊連線晚到的事件一律不理 */
  net = openHost(roomCode, {
    onOpen: () => { if (link !== me) return; netNote = resume && waitingBack() ? '等朋友重新連上…（1 分鐘內沒回來，先由電腦代打）' : ''; if (G) render(); else renderLobby(); },
    onData: (conn, msg) => { if (link === me && room) room.handle(conn, msg); },
    onClose: (conn) => { if (link === me && room) room.connClosed(conn); },
    onError: (type) => {
      if (link !== me) return;
      if (type === 'unavailable-id' && resume && tries < 30) { /* 舊連線還沒被配對伺服器放掉（手機直接被關掉時要等一陣子）：同一個房號過 3 秒再試 */
        link = null; net.close(); net = null;
        netNote = `等房號 ${roomCode} 空出來…（第 ${tries + 1} 次）`;
        if (G) render();
        setTimeout(() => { if (mode === 'host' && room && !link) hostNet(true, tries + 1); }, 3000);
        return;
      }
      if (type === 'unavailable-id' && !resume && tries < 3 && !room.started) return hostRoom(tries + 1); /* 房號剛好撞到別人，換一個 */
      netNote = netErr(type);
      if (G) render(); else renderLobby();
    },
  });
}

/* 12/22：接回原本那局：同一個房號、同一份狀態；朋友用原本的身分重連就回到原座位 */
let graceTimer = null;
function resumeHost() {
  const s = hostLoad();
  if (!s) { hostBackShow(); return; }
  leaveNet(); dailyOn = '';
  mode = 'host'; roomCode = cleanCode(s.code);
  room = makeRoom();
  if (!room.restore(s.room, HOST_GRACE)) { room = null; mode = 'local'; hostDrop(); hostBackShow(); return; }
  G = s.G; log = Array.isArray(s.log) ? s.log.map(String).slice(0, 60) : []; selected = null; godNew = [];
  lastSetup = s.setup && Array.isArray(s.setup.players) ? s.setup : null;
  myPi = room.hostPi();
  log.unshift('🔌 房主回來了，朋友會自動重新連上');
  netNote = '開房間中…';
  showGame();
  clearTimeout(graceTimer);
  graceTimer = setTimeout(() => { if (mode === 'host' && G) { if (netNote.startsWith('等朋友')) netNote = ''; render(); } }, HOST_GRACE + 300);
  hostNet(true, 0);
}

function startOnline() {
  const players = room.start();
  if (!players) return;
  if ($('lobbybot').value === 'easy') players.forEach((p) => { p.easy = p.bot; }); // 房間裡的電腦一起調難度
  lastSetup = { players, short: lenPick('lobbylen'), ...optsRead('lobbyopts'), miniOff: miniOffRead() };
  godNew = []; G = createGame({ ...lastSetup, xmas: XMAS });
  myPi = room.hostPi();
  log = [startLine()];
  selected = null;
  room.announceStart(snapshot());
  hostSave();
  showGame();
}

// ───────── 連線：客人 ─────────
function joinRoom(code) {
  leaveNet();
  mode = 'guest'; roomCode = code; retries = 0; G = null;
  showLobby('連線中…');
  connectGuest();
}

function connectGuest() {
  const me = {}; link = me; // 舊連線晚到的事件一律不理
  net = openGuest(roomCode, {
    onOpen: () => { if (link !== me) return; retries = 0; netNote = ''; net.send({ t: 'hello', clientId, ver: VER, prev: joinClaim() }); if (myName()) net.send({ t: 'name', name: myName() }); if (G) render(); else renderLobby(); },
    onData: (m) => { if (link === me) onHostMsg(m); },
    onClose: () => { if (link === me) guestLost('和房主的連線中斷', false); },
    onError: (type) => { if (link === me) guestLost(G && type === 'peer-unavailable' ? '房主暫時離線' : netErr(type), type === 'no-lib' || (type === 'peer-unavailable' && !G && !lobby)); },
  });
}

function guestLost(why, fatal) {
  link = null;
  if (net) net.close();
  const max = G ? 48 : 8; /* 12/22：遊戲中多等一會兒（約 2 分半）：房主重新整理、手機被關掉再回到房間要一點時間 */
  if (fatal || retries >= max) netNote = `${why}${fatal ? '' : '，重連失敗'}，${G && !fatal ? '等房主回到房間後，重新整理這個網頁就能接回去' : '請回主選單'}`;
  else {
    retries++;
    netNote = `${why}，重新連線中（第 ${retries} 次）…`;
    setTimeout(() => { if (mode === 'guest' && !link) connectGuest(); }, 2500);
  }
  if (G) render(); else renderLobby();
}

function onHostMsg(m) {
  if (!m || mode !== 'guest') return;
  if ((m.t === 'lobby' || m.t === 'sync') && m.ver !== VER) { quit(); alert('房主的遊戲版本和你的不一樣：請兩邊都重新整理網頁（按 F5 或下拉重新載入）再加入'); return; } /* 舊版房主不會送版本號，一樣擋 */
  if (m.t === 'lobby' || m.t === 'start' || m.t === 'sync') joinMark();
  if (m.t === 'lobby') { lobby = m; renderLobby(); }
  else if (m.t === 'start' || m.t === 'sync') {
    if (m.t === 'start') godNew = [];
    G = safeState(m.state); myPi = m.you; queue = []; waiting = false;
    log = m.t === 'sync' ? (Array.isArray(m.log) ? m.log.map(String).slice(0, 60) : []) : [startLine()];
    selected = null;
    showGame();
  } else if (m.t === 'ev' && G && Array.isArray(m.events)) { scrub(m.events); queue.push(m); pump(); }
  else if (m.t === 'emote') showEmote(m.p | 0, m.i | 0);
  else if (m.t === 'reject') { waiting = false; if (G) render(); }
  else if (m.t === 'full') { const why = m.reason; quit(); alert(why); }
}

// 客人照順序播放房主送來的事件，播完換成房主的狀態
async function pump() {
  if (pumping) return;
  pumping = true;
  while (queue.length && mode === 'guest' && G) {
    const m = queue.shift();
    const game = G;
    busy = true;
    log.unshift(...describe(m.events).reverse());
    log.length = Math.min(log.length, 60);
    renderActions(); renderLog();
    if (queue.length < 3) await playAll(m.events); // 落後太多就不播動畫，直接跟上
    if (G !== game) { // 動畫播到一半被重新同步、房主開了新的一局或離開：舊的結果丟掉，畫面對齊新狀態，佇列裡新局的事件繼續處理
      if (G) { view.sync(G); busy = false; waiting = false; render(); }
      continue;
    }
    G = safeState(m.state);
    view.sync(G);
    busy = false; waiting = false;
    render();
  }
  pumping = false;
}

// ───────── 操作 ─────────
document.addEventListener('click', async (e) => {
  const seat = e.target.closest('[data-seat]');
  if (seat && room && mode === 'host') { room.cycleSeat(Number(seat.dataset.seat)); return; }
  const cb = e.target.closest('[data-card]');
  if (cb && G) { cardSel = cardSel === cb.dataset.card ? null : cb.dataset.card; selected = null; stockOpen = false; render(); if (cardSel) $('detail').scrollIntoView({ block: 'nearest' }); return; }
  if (e.target.closest('#ticker') && G) { stockOpen = !stockOpen; cardSel = null; selected = null; render();
    if (stockOpen) $('detail').scrollIntoView({ block: 'nearest' }); // 手機上面板在畫面下方，自動捲過去
    return;
  }
  if (e.target.closest('[data-cardcancel]') && G) { cardSel = null; render(); return; }
  if (e.target.closest('[data-stockclose]') && G) { stockOpen = false; render(); return; }
  const b = e.target.closest('[data-act]');
  if (!b || !G || busy || waiting) return;
  const a = JSON.parse(b.dataset.act);
  if (a.type === '_undo') { undoLast(); return; }
  if (a.type === '_auto') {
    // 欠債時用電腦的籌錢順序，一路做到還清或破產（render 會接著做下一步）
    autoDebt = true;
    doAction(chooseAction(G));
  } else if (a.type === 'bankrupt') {
    if (confirm('確定要宣告破產嗎？')) doAction(a);
  } else doAction(a);
});
$('speed').onclick = () => {
  speed = speed === 1 ? 2 : speed === 2 ? 4 : speed === 4 ? 8 : 1; // 8 倍速給「全是電腦、只想看結果」的時候用
  $('speed').textContent = `${speed}×`;
  if (view) view.setSpeed(speed);
};
// 鍵盤：空白鍵或 Enter＝擲骰子／結束回合。有視窗蓋著或正在打字時不作用
document.addEventListener('keydown', (e) => {
  if ((e.key !== ' ' && e.key !== 'Enter') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!G || $('game').classList.contains('hidden')) return;
  if (['mini', 'miniresult', 'help', 'over'].some((id) => !$(id).classList.contains('hidden'))) return;
  if (/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test((e.target && e.target.tagName) || '')) return;
  // 只管「擲骰子」和「結束回合」：買地、彩券、選路這些要花錢或做選擇的不給快速鍵，免得連按誤觸
  const b = [...document.querySelectorAll('#actions button[data-act]:not([disabled])')].find((x) => /"type":"(roll|endTurn)"/.test(x.dataset.act));
  if (!b) return;
  e.preventDefault();
  b.click();
});

/* 第 296 輪：桌機快速鍵：S 切速度、M 開關音效、H 或 ? 看說明。打字、小遊戲、說明、結算開著時不理（小遊戲自己會用鍵盤） */
const HOTKEYS = { s: 'speed', m: 'mute', h: 'helpbtn2', '?': 'helpbtn2' };
document.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!G || $('game').classList.contains('hidden')) return;
  if (['mini', 'miniresult', 'help', 'over'].some((id) => !$(id).classList.contains('hidden'))) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
  const id = HOTKEYS[String(e.key || '').toLowerCase()];
  if (!id || !$(id) || !$(id).offsetParent) return;
  e.preventDefault(); $(id).click();
});

function muteLabel() { $('mute').textContent = isMuted() ? '🔇' : '🔊'; $('mute').title = isMuted() ? '音效：關' : '音效：開'; }
$('mute').onclick = () => { setMuted(!isMuted()); muteLabel(); sfx('tap'); };
function musicLabel() { $('music').textContent = isMusicOn() ? '🎵' : '🎵'; $('music').title = isMusicOn() ? '背景音樂：開' : '背景音樂：關'; $('music').classList.toggle('off', !isMusicOn()); }
$('music').onclick = () => { setMusic(!isMusicOn()); musicLabel(); };
function voiceLabel() { $('voice').classList.toggle('off', !voiceOn); $('voice').title = voiceOn ? '語音播報：開' : '語音播報：關'; }
$('voice').onclick = () => { voiceOn = !voiceOn; try { localStorage.setItem(VOICE_KEY, voiceOn ? '1' : '0'); } catch {} voiceLabel(); if (voiceOn) say('語音播報開啟'); else try { window.speechSynthesis.cancel(); } catch {} };
voiceLabel();
musicLabel();
document.addEventListener('pointerdown', musicResume, { once: true });
muteLabel();
window.addEventListener('pagehide', () => { if (net) net.close(); }); // 關分頁時主動講一聲，對面馬上知道
window.addEventListener('pageshow', (e) => { if (e.persisted && mode !== 'local') location.reload(); }); // 按上一頁回來時連線已經關了，重新載入
$('start').onclick = startGame;
$('quit').onclick = quit;
function showHelp() {
  const el = $('help');
  el.querySelector('.box').innerHTML = helpHTML(G ? { gods: !G.godsOn, goal: !G.goalOn, minis: !G.minisOn, news: !G.newsOn, stocks: !G.stocksOn, slowBuild: !G.slowBuild, skills: !G.skillsOn, quests: !G.questsOn, rich: !G.rich } : {}); /* 第 312 輪：rich */
  el.classList.remove('hidden'); renderTurnTimer();
  const close = () => { el.classList.add('hidden'); renderTurnTimer(); };
  $('helpclose').onclick = close;
  if ($('tipsreset')) $('tipsreset').onclick = () => { tipsSeen = {}; try { localStorage.removeItem(TIPS_KEY); } catch {} $('tipsreset').textContent = '✅ 下次遇到會再提示'; $('tipsreset').disabled = true; if (G) renderActions(); };
  el.onclick = (e) => { if (e.target === el) close(); };
}
function showCareer() {
  const el = $('help');
  const draw = () => {
    el.querySelector('.box').innerHTML = careerHTML(AWARDS, CHARACTERS, QUIZ, SPOT_FACTS, GODS);
    // 各款小遊戲的個人最佳（練習、派對、正式局玩出來的都算）
    const best = miniBest();
    const rows = Object.entries(MINIS).filter(([id]) => Number.isFinite(best[id])).map(([id, m]) => `<div class="hrow"><b>${m.icon} ${m.name}</b><span>${Math.floor(best[id])} ${m.unit}　${starText(miniStars(m.bot, best[id]))}${best[id] > m.bot[1] ? '　贏過所有電腦 🎉' : ''}</span></div>`);
    const stars = Object.entries(MINIS).reduce((n, [id, m]) => n + miniStars(m.bot, best[id]), 0);
    const notYet = Object.entries(MINIS).filter(([id]) => !Number.isFinite(best[id])).map(([, m]) => `${m.icon}${m.name}`); // 還沒玩過的也列出來，鼓勵去練習
    el.querySelector('.box').lastElementChild.insertAdjacentHTML('beforebegin', `<div class="hsec"><b>🎮 小遊戲個人最佳（${rows.length}／${Object.keys(MINIS).length} 款玩過｜⭐ ${stars}／${Object.keys(MINIS).length * 3}）</b>${rows.join('')}${notYet.length ? `<p class="sub">還沒玩過：${notYet.join('、')}（可以從「🎮 練習小遊戲」玩）</p>` : '<p class="sub">全部都玩過了 🎉</p>'}</div>`);
    $('helpclose').onclick = () => el.classList.add('hidden');
    $('careerclear').onclick = () => { if (confirm('確定要清除這台裝置上的生涯紀錄嗎？清掉就回不來了。')) { careerClear(); draw(); } };
  };
  draw();
  el.classList.remove('hidden');
  el.onclick = (e) => { if (e.target === el) el.classList.add('hidden'); };
}
// 小遊戲練習：從主選單挑一款自己玩，看分數和電腦的水準比起來如何；個人最佳記在這台裝置
const BEST_KEY = 'islandtycoon.minibest';
function miniBest() { let b = {}; try { b = JSON.parse(localStorage.getItem(BEST_KEY)) || {}; } catch {} return b && typeof b === 'object' ? b : {}; }
function bestSave(id, score) {
  if (!MINIS[id] || !Number.isFinite(score)) return;
  const all = miniBest();
  if (!(all[id] >= score)) { all[id] = score; try { localStorage.setItem(BEST_KEY, JSON.stringify(all)); } catch {} }
  practiceLabel();
}
function practiceLabel() { /* 主選單的練習按鈕直接寫目前收集到幾顆星 */
  const best = miniBest(), stars = Object.entries(MINIS).reduce((n, [id, m]) => n + miniStars(m.bot, best[id]), 0);
  const next = DICE_SKINS.find((d) => !d.wins && d.stars > stars); /* 下一顆還沒解鎖的骰子：寫還差幾顆星，給人去練的理由 */
  $('practicebtn').textContent = `🎮 練習小遊戲${stars ? ` ⭐${stars}／${Object.keys(MINIS).length * 3}` : ''}${next ? `（${next.icon}骰差${next.stars - stars}⭐）` : ''}`; /* 手機寬度要一行放得下 */
}
/* 骰子造型：練習星星夠了就能換（記在這台裝置）；星星不夠（例如清了紀錄）就用回經典骰 */
const DICE_KEY = 'islandtycoon.dice';
function starsNow() { const best = miniBest(); return Object.entries(MINIS).reduce((n, [id, m]) => n + miniStars(m.bot, best[id]), 0); }
const skinOpen = (d, stars, wins) => stars >= d.stars && (!d.wins || wins >= d.wins) && (!d.quiz || quizLoad().length >= d.quiz) && (!d.laps || lapsLoad() >= d.laps) && (!d.char || ((careerLoad().chars || {})[d.char] || 0) >= 1) && (!d.mini || miniStars((MINIS[d.mini] || {}).bot, miniBest()[d.mini]) >= 3); /* 第 312 輪：環保骰看垃圾分類有沒有 3 星 */ /* 冠軍骰看生涯勝場、學霸骰看冷知識圖鑑，其他看星星 */
function diceSkin() {
  let id = 'classic'; try { id = localStorage.getItem(DICE_KEY) || 'classic'; } catch {}
  const d = DICE_SKINS.find((x) => x.id === id);
  return d && skinOpen(d, starsNow(), careerLoad().wins || 0) ? id : 'classic';
}
// 正式局要出現哪些小遊戲：在練習清單裡勾，記在這台裝置（至少留一款）
const MINI_OFF_KEY = 'islandtycoon.miniOff';
function miniOffRead() { let o = []; try { o = JSON.parse(localStorage.getItem(MINI_OFF_KEY)) || []; } catch {} return Array.isArray(o) ? o.filter((id) => MINIS[id]) : []; }
function showPractice(lastId, lastScore, before) { /* before＝這次玩之前的星星數：剛好跨過門檻就恭喜解鎖新骰子 */
  const el = $('help'), best = miniBest();
  const verdict = (m, s) => (s > m.bot[1] ? '贏過所有電腦 🎉' : s >= (m.bot[0] + m.bot[1]) / 2 ? '比一半的電腦強' : s >= m.bot[0] ? '比一半的電腦弱' : '輸給所有電腦');
  const stars = Object.entries(MINIS).reduce((n, [id, m]) => n + miniStars(m.bot, best[id]), 0); /* 星星收集：每款照個人最佳最多 3 顆 */
  const skin = diceSkin(), wins = careerLoad().wins || 0, newSkins = before == null ? [] : DICE_SKINS.filter((d) => (!d.wins && d.stars > 0 && before < d.stars && stars >= d.stars) || (d.mini && d.mini === lastId && stars > before && miniStars(MINIS[d.mini].bot, best[d.mini]) >= 3)); /* 第 312 輪：這次剛好把那款練到 3 星 */
  el.querySelector('.box').innerHTML = `<h2>🎮 練習小遊戲</h2>
    <p class="sub" style="text-align:center">不影響任何一局。玩完會告訴你和電腦比起來如何</p>
    <p style="text-align:center"><b>⭐ 星星 ${stars}／${Object.keys(MINIS).length * 3}</b><br><span class="sub">每款照你的最佳分數拿星星：贏過最弱的電腦 1 顆、比一半的電腦強 2 顆、贏過所有電腦 3 顆</span></p>
    ${newSkins.length ? `<p class="dunlock">🎉 解鎖新骰子造型：${newSkins.map((d) => `${d.icon}${d.name}`).join('、')}！在下面點一下就換上</p>` : ''}
    <div class="dskins"><b>🎲 骰子造型</b>　<span class="sub">星星越多解鎖越多，只換這台裝置看到的骰子</span><div>${DICE_SKINS.map((d) => skinOpen(d, stars, wins)
      ? `<button class="small${skin === d.id ? ' on' : ''}" data-dice="${d.id}">${d.icon} ${d.name}</button>`
      : `<button class="small" disabled>🔒 ${d.icon} ${d.name}｜${d.wins ? `生涯贏 ${d.wins} 場（現在 ${wins}）` : d.laps ? `生涯累計環島 ${d.laps} 圈（現在 ${lapsLoad()}）` : d.char ? `用${(CHARACTERS.find((c) => c.id === d.char) || { name: d.char }).name}贏 1 場` : d.mini ? `${(MINIS[d.mini] || { name: d.mini }).name}練到 3 星` : d.quiz ? `冷知識圖鑑 ${d.quiz} 題（現在 ${quizLoad().length}）` : `${d.stars}⭐`}</button>`).join('')}</div></div>
    ${lastId ? `<p style="text-align:center"><b>${MINIS[lastId].icon} ${MINIS[lastId].name}：${lastScore} ${MINIS[lastId].unit}</b>｜${verdict(MINIS[lastId], lastScore)}　${starText(miniStars(MINIS[lastId].bot, lastScore))}</p>` : ''}
    <p style="text-align:center"><button class="primary" data-mini="random">🎲 隨便來一款</button>${stars < Object.keys(MINIS).length * 3 ? ` <button class="primary" data-mini="nostar">⭐ 挑一款還沒 3 星的</button>` : ''}</p>
    ${Object.entries(MINIS).map(([id, m]) => `<div class="hrow prow"><b>${m.icon} ${m.name}</b><span>${m.desc}${m.keys ? `<br>⌨️ 電腦鍵盤：${m.keys}` : ''}<br>電腦 ${m.bot[0]}～${m.bot[1]} ${m.unit}（簡單電腦 ${Math.round(m.bot[0] * 0.6)}～${Math.round(m.bot[1] * 0.8)}）${
    Number.isFinite(best[id]) ? `｜你的最佳 ${Math.floor(best[id])}　${starText(miniStars(m.bot, best[id]))}` : ''}<br><label class="minion"><input type="checkbox" data-minion="${id}"${miniOffRead().includes(id) ? '' : ' checked'}> 正式局會出現</label></span><button class="small" data-mini="${id}">玩</button></div>`).join('')}
    <button class="primary" id="helpclose">關閉</button>`;
  el.classList.remove('hidden');
  $('helpclose').onclick = () => el.classList.add('hidden');
  el.onclick = (e) => { if (e.target === el) el.classList.add('hidden'); };
  el.querySelectorAll('[data-dice]').forEach((b) => { b.onclick = () => { try { localStorage.setItem(DICE_KEY, b.dataset.dice); } catch {} if (view) view.setDice(diceSkin()); showPractice(lastId, lastScore); }; });
  el.querySelectorAll('[data-minion]').forEach((c) => {
    c.onchange = () => {
      const off = [...el.querySelectorAll('[data-minion]')].filter((x) => !x.checked).map((x) => x.dataset.minion);
      if (off.length >= Object.keys(MINIS).length) { c.checked = true; return; } // 至少留一款
      try { localStorage.setItem(MINI_OFF_KEY, JSON.stringify(off)); } catch {}
      Object.values(optSums).forEach((f) => f()); /* 第 289 輪：開局畫面的玩法設定摘要跟著改 */
    };
  });
  el.querySelectorAll('[data-mini]').forEach((b) => {
    b.onclick = async () => {
      const all = Object.keys(MINIS), b0 = miniBest();
      const ids = b.dataset.mini === 'nostar' ? all.filter((k) => miniStars(MINIS[k].bot, b0[k]) < 3) : all; /* 第 268 輪：只從還沒拿滿 3 星的裡面抽 */
      const id = b.dataset.mini === 'random' || b.dataset.mini === 'nostar' ? ids[Math.floor(Math.random() * ids.length)] : b.dataset.mini; /* 隨機：從全部（或還沒滿星的）小遊戲裡抽一款 */
      if (!MINIS[id]) return;
      el.classList.add('hidden');
      const score = await playMini($('mini'), id, (Math.random() * 2 ** 31) | 0, '練習模式', { back: true }).done;
      if (score == null) { showPractice(); return; } /* 第 313 輪：按「換一款」就回清單 */
      const before = starsNow();
      bestSave(id, score);
      showPractice(id, score, before);
    };
  });
}
// 連線時的表情：點一下，大家都會看到它從你的角色頭上飄起來
const EMOTES = ['👍', '😂', '😭', '😡', '🙏', '🎉', '🍉', '😱', '🤑', '💤']; // 只能往後加：連線是傳編號，改順序會讓新舊版本對不上
const emoteSeen = {};
let emoteAt = 0;
function showEmote(p, i) {
  if (!G || !view || !EMOTES[i] || !G.players[p]) return;
  view.say(p, EMOTES[i]);
  sfx('tap');
}
function sendEmote(i) {
  const now = Date.now();
  if (mode === 'local' || !G || now - emoteAt < 1200) return;
  emoteAt = now;
  if (mode === 'host') { showEmote(myPi, i); room.broadcast({ t: 'emote', p: myPi, i }); }
  else if (net) net.send({ t: 'emote', i });
}
$('emotes').innerHTML = EMOTES.map((e, i) => `<button class="small" data-emote="${i}" aria-label="表情 ${e}">${e}</button>`).join('');
$('emotes').onclick = (ev) => { const b = ev.target.closest('[data-emote]'); if (b) sendEmote(Number(b.dataset.emote)); };
$('nudge').onclick = () => { if (mode === 'host' && G && !busy && G.cur !== myPi && G.phase !== 'mini' && G.phase !== 'over') doAction(chooseAction(G)); };
$('dailybtn').onclick = startDaily;
$('quickbtn').onclick = startQuick;
// ───────── 小遊戲派對 ─────────
// 不走棋盤，同一台裝置 2～4 人輪流把小遊戲玩一輪：每款依名次給 3／2／1／0 分（同分同名次），最後看總分。
// 玩家＝開局畫面上設成「真人」的座位（名字、角色照那邊的），不到 2 人就自動補到 2 人。
const PARTY_GAMES = 5; // 一次派對玩幾款（從全部小遊戲裡抽）
let party = null; // { players:[{name,icon,total}], games:[id], k, scores:[] }
function partyPlayers() {
  const out = [], used = new Set();
  for (let i = 0; i < 4; i++) {
    const kind = $(`kind${i}`).value;
    if (kind === 'off') continue;
    let c = CHARACTERS.find((x) => x.id === $(`char${i}`).value) || CHARACTERS[0];
    if (used.has(c.id)) c = CHARACTERS.find((x) => !used.has(x.id));
    used.add(c.id);
    // 座位設成電腦的也一起參加（電腦照電腦的分數範圍給分），一個人也能開派對
    out.push({ name: (kind === 'human' && cleanName($(`name${i}`).value)) || c.name, icon: c.icon, total: 0, bot: kind !== 'human', easy: kind === 'easy' });
  }
  while (out.length < 2) { const c = CHARACTERS.find((x) => !used.has(x.id)); used.add(c.id); out.push({ name: c.name, icon: c.icon, total: 0, bot: true }); }
  if (out.every((p) => p.bot)) { out[0].bot = false; out[0].easy = false; } // 至少要有一個真人
  return out;
}
function partyBoard(html, btnText, onNext) {
  const el = $('help');
  el.querySelector('.box').innerHTML = `${html}<div style="text-align:center;margin-top:12px"><button class="primary" id="partynext">${btnText}</button> <button id="helpclose">結束派對</button></div>`;
  el.classList.remove('hidden');
  el.onclick = null; // 派對中點旁邊不關，免得誤觸
  $('helpclose').onclick = () => { party = null; el.classList.add('hidden'); };
  $('partynext').onclick = onNext;
}
// val＝拿來比名次的數字：同分的人拿同一面獎牌
/* 第 284 輪：派對結果表改成 3～4 欄自動寬（原本第 4 欄空著固定 86px，360 寬手機名字被擠成一字一行）；得分放 em 欄；同分並列第一的每一列都亮 */
const partyRows = (list, fmt, val, pts = () => '') => `<ol class="mrank party">${list.map((x) => { const r = list.filter((y) => val(y) > val(x)).length; return `<li${r === 0 ? ' class="top"' : ''}><span>${['🥇', '🥈', '🥉', '4️⃣'][r]}</span><b>${x.icon}${esc(x.name)}</b><span>${fmt(x)}</span><em>${pts(x)}</em></li>`; }).join('')}</ol>`;
const PARTY_LENS = [3, 5, 8]; /* 第 302 輪：派對可以選玩幾款（快速 3 款／標準 5 款／馬拉松 8 款），再來一輪照上次選的 */
let partyLen = PARTY_GAMES;
function startParty(n) {
  if (PARTY_LENS.includes(n)) partyLen = n;
  const on = Object.keys(MINIS).filter((id) => !miniOffRead().includes(id)); // 照「正式局會出現」的勾選；勾的太少就從全部補
  const ids = (on.length >= partyLen ? on : Object.keys(MINIS)).sort(() => Math.random() - 0.5).slice(0, partyLen);
  party = { players: partyPlayers(), games: ids, k: 0, scores: [] };
  partyBoard(`<h2>🎉 小遊戲派對</h2><p style="text-align:center">${party.players.map((p) => `${p.icon}${esc(p.name)}${p.bot ? '（電腦）' : ''}`).join('、')}<br>輪流玩 ${ids.length} 款小遊戲，每款第一名 3 分、第二名 2 分、第三名 1 分<br><b>這次要玩：</b>${ids.map((id) => `${MINIS[id].icon}${MINIS[id].name}`).join('、')}</p>
    <p style="text-align:center">玩幾款：${PARTY_LENS.map((k) => `<button class="small${k === partyLen ? ' primary' : ''}" data-plen="${k}">${k === 3 ? '⚡ 快速 ' : k === 8 ? '🏃 馬拉松 ' : ''}${k} 款</button>`).join(' ')}</p>
    <p class="sub" style="text-align:center">想換人數或名字：回開局畫面改座位（真人輪流玩，電腦自動給分）</p>`, '開始！', partyTurn);
  $('help').querySelectorAll('[data-plen]').forEach((b) => { b.onclick = () => startParty(+b.dataset.plen); });
}
async function partyTurn() {
  const P = party; if (!P) return;
  const id = P.games[P.k], who = P.scores.length, pl = P.players[who];
  $('help').classList.add('hidden');
  if (pl.bot) { // 電腦：照電腦的分數範圍抽一個（簡單電腦比較低），不用玩
    let [lo, hi] = MINIS[id].bot;
    if (pl.easy) { lo *= 0.6; hi *= 0.8; }
    P.scores.push(Math.round(lo + Math.random() * (hi - lo)));
    if (P.scores.length < P.players.length) return partyTurn();
    return partyRound(id);
  }
  const score = await playMini($('mini'), id, (Math.random() * 2 ** 31) | 0, `第 ${P.k + 1}／${P.games.length} 款｜輪到 ${pl.icon}${pl.name}`).done;
  if (party !== P) return; // 中途結束了
  P.scores.push(score == null ? 0 : score);
  if (score != null) bestSave(id, score);
  if (P.scores.length < P.players.length) return partyTurn();
  partyRound(id);
}
function partyRound(id) {
  const P = party; if (!P) return;
  // 這一款大家都玩完：照分數給名次分（同分同名次）
  const m = MINIS[id];
  const round = P.players.map((p, i) => ({ ...p, i, s: P.scores[i] })).sort((a, b) => b.s - a.s);
  round.forEach((x) => { x.pts = Math.max(0, 3 - round.filter((y) => y.s > x.s).length); P.players[x.i].total += x.pts; });
  P.k++; P.scores = [];
  const last = P.k >= P.games.length;
  const totals = P.players.slice().sort((a, b) => b.total - a.total);
  sfx(last ? 'win' : 'good');
  partyBoard(`<h2>${m.icon} ${m.name}｜結果</h2>${partyRows(round, (x) => `${x.s} ${m.unit}`, (x) => x.s, (x) => `＋${x.pts} 分`)}
    <h2 style="margin-top:14px">${last ? '🏆 最終排名' : '目前總分'}</h2>${partyRows(totals, (x) => `${x.total} 分`, (x) => x.total)}`,
  last ? '再來一輪' : `下一款：${MINIS[P.games[P.k]].icon} ${MINIS[P.games[P.k]].name}`, last ? startParty : partyTurn);
}
$('partybtn').onclick = startParty;
$('practicebtn').onclick = () => showPractice();
practiceLabel();
$('careerbtn').onclick = showCareer;
/* 第 379 輪：說明、生涯紀錄、派對這類視窗（#help）開著時，後面開局畫面的按鈕不能被按到。滑鼠本來就被視窗擋住，但鍵盤 Tab＋Enter 按得到，會在視窗後面開一局 */
/* 第 383 輪：遊戲進行中按「📖 說明」也一樣：Tab 到後面的「擲骰子」按 Enter 會在說明後面擲骰（買地、結束回合也按得到），所以遊戲畫面也擋 */
/* 第 384 輪：小遊戲（練習、派對、局中）、小遊戲結果、結算視窗也是蓋在上面的：練習小遊戲時 Shift+Tab 退到後面的「開始遊戲」按 Enter，會在小遊戲後面開一局。所以只要有任何一個蓋板開著就擋 */
/* 第 385 輪：只擋點擊不夠：說明開著時 Shift+Tab 退到後面的「局長」選單，按方向鍵就把標準局改成短局（名字欄也打得進字），畫面上完全看不到。
   所以蓋板開著時，開局畫面、連線大廳、遊戲畫面整塊設 inert（滑鼠按不到、Tab 也停不進去，原本停在後面的焦點會被放掉），蓋板全關才拿掉。點擊擋板留著當後備，大廳也加進去 */
const OVERLAYS = ['mini', 'miniresult', 'help', 'over'];
const BEHIND = ['setup', 'lobby', 'game'];
const overlayOpen = () => OVERLAYS.some((id) => !$(id).classList.contains('hidden'));
const blockBehindHelp = (e) => { if (overlayOpen()) { e.stopPropagation(); e.preventDefault(); } };
BEHIND.forEach((id) => $(id).addEventListener('click', blockBehindHelp, true));
/* 第 386 輪：蓋板打開時，焦點如果是用鍵盤（:focus-visible）停在後面的按鈕上，就記下來，全部關掉後放回去（原本關掉後焦點掉到最上面，鍵盤玩家要從頭 Tab）。
   滑鼠點開的不放回去：不然關掉說明再按空白鍵，會變成又打開說明，不是擲骰子。那顆按鈕已經看不到（回主選單、重畫掉了）也不放 */
let inertOn = false, backTo = null;
const syncInert = () => {
  const on = overlayOpen();
  if (on && !inertOn) { const a = document.activeElement; backTo = a && a.matches && a.matches(':focus-visible') && BEHIND.some((id) => $(id).contains(a)) ? a : null; }
  BEHIND.forEach((id) => { if ($(id).inert !== on) $(id).inert = on; }); /* 結算等畫面每次重畫都會 classList.add('hidden')，觀察器會一直被叫；值一樣就不重設，免得整塊畫面一直重算樣式 */
  if (!on && inertOn && backTo) { if (backTo.isConnected && backTo.offsetParent && !backTo.disabled) backTo.focus({ preventScroll: true }); backTo = null; }
  inertOn = on;
};
const inertWatch = new MutationObserver(syncInert);
OVERLAYS.forEach((id) => inertWatch.observe($(id), { attributes: true, attributeFilter: ['class'] }));
syncInert();
/* 第 386 輪：Esc 關說明、練習清單、生涯紀錄、每日冷知識這類視窗（等於按「關閉」；原本按 Esc 完全沒反應，鍵盤要一直 Tab 找關閉鈕）。
   派對進行中不理（那顆是「結束派對」，按錯整場就沒了）；小遊戲開著也不理，結算、小遊戲結果有自己的按鈕 */
function escClose(e) {
  if (e.key !== 'Escape' || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  if ($('help').classList.contains('hidden') || !$('mini').classList.contains('hidden') || party) return;
  const b = $('help').querySelector('#helpclose');
  if (!b || b.disabled) return;
  e.preventDefault(); b.click();
}
document.addEventListener('keydown', escClose);

/* 🧠 每日一題：照日期從冷知識題庫出一題（同一天大家同一題、選項順序也一樣），一天只能答一次；答對收進冷知識圖鑑。
   答過了記在這台裝置（只記日期和選哪個），按鈕上打勾 */
const QDAY_KEY = 'islandtycoon.quizday';
/* 出題：題庫用固定種子洗成一個順序，第 N 天出第 N % 題數 題 → 每輪題數那麼多天內不會重複 */
const lcg = (h) => (Math.imul(h, 1103515245) + 12345) >>> 0;
function dailyPick(day) {
  const [y, m, d] = day.split('-').map(Number), n = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const perm = QUIZ.map((_, i) => i), order = [0, 1, 2];
  let h = 20261203;
  for (let i = perm.length - 1; i > 0; i--) { h = lcg(h); const j = (h >>> 8) % (i + 1); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  h = n >>> 0;
  for (let i = 2; i > 0; i--) { h = lcg(h); const j = (h >>> 8) % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  return { qi: perm[((n % perm.length) + perm.length) % perm.length], order };
}
function quizRec() { /* 最後一次答的紀錄（哪天、選哪個、連續答對幾天）；壞掉就當沒有 */
  try { const v = JSON.parse(localStorage.getItem(QDAY_KEY) || 'null'); if (v && typeof v.day === 'string' && [0, 1, 2].includes(v.pick)) return { day: v.day, pick: v.pick, streak: Number.isInteger(v.streak) && v.streak > 0 ? Math.min(v.streak, 9999) : 0, q: Number.isInteger(v.q) && QUIZ[v.q] ? v.q : null }; } catch { /* 沒有或壞掉 */ }
  return null;
}
function quizDone(day) { const v = quizRec(); return v && v.day === day ? v : null; }
const yesterdayStr = (day) => { const [y, m, d] = day.split('-').map(Number), t = new Date(y, m - 1, d - 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
function quizBtnLabel() { $('quizbtn').textContent = quizDone(todayStr()) ? '🧠 每日一題 ✓' : '🧠 每日一題'; }
function showDailyQuiz() {
  const el = $('help'), day = todayStr(), pk = dailyPick(day), order = pk.order;
  let done = quizDone(day), fresh = false, up = [];
  const qi = done && done.q != null ? done.q : pk.qi, z = QUIZ[qi]; /* 今天答過就顯示答的那題：題庫變多時每天抽到的題目會換 */
  const draw = () => {
    const opts = order.map((k) => (done
      ? `<div class="dq${k === 0 ? ' ok' : k === done.pick ? ' no' : ''}">${z.a[k]}${k === done.pick ? (k === 0 ? ' ✅' : ' ❌') : ''}</div>`
      : `<button class="dqb" data-k="${k}">${z.a[k]}</button>`)).join('');
    const fire = done && done.pick === 0 && done.streak >= 2 ? `<br>🔥 連續答對 ${done.streak} 天！` : '';
    const res = done ? `<p style="text-align:center">${done.pick === 0 ? `🎉 答對了！${fresh ? '📖 收進冷知識圖鑑' : ''}` : `答案是「${z.a[0]}」`}　明天再來一題 👋${fire}${up.length ? `<br><b>🎉 冷知識圖鑑學滿 ${up[0].quiz} 題，解鎖 ${up.map((d) => d.icon + d.name).join('、')}！</b>到「🎮 練習小遊戲」最上面換上` : ''}</p>` : '';
    el.querySelector('.box').innerHTML = `<h2>🧠 每日一題</h2><p class="sub" style="text-align:center">${day}｜每天一題台灣冷知識，答對收進生涯紀錄的冷知識圖鑑</p>
      <div class="dqq">${z.q}</div><div class="dqo">${opts}</div>${res}
      <div style="text-align:center;margin-top:12px"><button class="primary" id="helpclose">關閉</button></div>`;
    el.querySelectorAll('.dqb').forEach((b) => {
      b.onclick = () => {
        const k = +b.dataset.k, prev = quizRec();
        const streak = k !== 0 ? 0 : prev && prev.day === yesterdayStr(day) && prev.pick === 0 ? prev.streak + 1 : 1; /* 昨天也答對就接下去，答錯歸零 */
        done = { day, pick: k, streak, q: qi };
        try { localStorage.setItem(QDAY_KEY, JSON.stringify(done)); } catch { /* 存不了就只是明天前還能再答 */ }
        if (k === 0) { const add = quizLearn([qi]); fresh = add > 0; up = quizUnlocked(DICE_SKINS, add); sfx('good'); } else sfx('bad');
        quizBtnLabel(); draw();
      };
    });
    $('helpclose').onclick = () => el.classList.add('hidden');
  };
  draw();
  el.classList.remove('hidden');
}
$('quizbtn').onclick = showDailyQuiz;
quizBtnLabel();
$('helpbtn').onclick = showHelp;
$('newsbar').onclick = () => { newsFull = !newsFull; if (G) renderHud(); }; /* 第 292 輪：點新聞列切換名稱／全文 */
$('helpbtn2').onclick = showHelp;
$('resume').onclick = () => {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    leaveNet(); mode = 'local';
    G = s.G; log = s.log; selected = null;
    dailyOn = '';
    // 存檔裡有當初的開局設定就沿用（再來一局、回合倒數）；舊存檔沒有就不提供再來一局
    lastSetup = s.setup && Array.isArray(s.setup.players) ? s.setup : null;
    showGame();
  } catch { $('resume').classList.add('hidden'); }
};
$('newbiebtn').onclick = () => newbieToggle('opts');
$('lobbynewbie').onclick = () => newbieToggle('lobbyopts');
$('hostbtn').onclick = () => hostRoom();
$('hostbackbtn').onclick = resumeHost;
$('hostbackdrop').onclick = () => { if (confirm('確定不接回這局了嗎？')) { hostDrop(); hostBackShow(); } };
$('joinbtn').onclick = () => {
  const code = cleanCode($('joincode').value);
  if (code.length === 4) joinRoom(code);
  else $('joincode').focus();
};
$('lobbystart').onclick = startOnline;
// 連線時自己的名字：記在這台裝置，改了就告訴房主（房主自己就直接改座位）
const NAME_KEY = 'islandtycoon.name';
function myName() { let v = ''; try { v = localStorage.getItem(NAME_KEY) || ''; } catch {} return cleanName(v); }
$('myname').value = myName();
$('myname').onchange = () => {
  const v = cleanName($('myname').value);
  $('myname').value = v;
  try { localStorage.setItem(NAME_KEY, v); } catch {}
  if (mode === 'host' && room) room.setHostName(v);
  else if (mode === 'guest' && net) net.send({ t: 'name', name: v });
};
$('lobbylen').onchange = () => { if (room && mode === 'host') room.setShort(lenPick('lobbylen')); };
$('lobbyleave').onclick = quit;
/* 12/20 上線：邀請連結多帶 openExternalBrowser=1：LINE 看到會改用手機的 Chrome／Safari 開，不然在 LINE 內建瀏覽器裡玩，切回聊天室就可能斷線（別的 App 不認得這個參數，沒影響） */
const inviteUrl = (code) => `${location.origin}${location.pathname}?room=${code}&openExternalBrowser=1`;
/* 12/22 房間 QR code：朋友就在旁邊時，用手機相機掃一下就進房間，不用傳連結。內容跟「複製邀請連結」一樣，在自己的裝置上畫（src/qr.js） */
let qrOpen = false, qrFor = '';
function qrShow() {
  const host = mode === 'host', open = host && qrOpen;
  $('qrbtn').classList.toggle('hidden', !host);
  $('qrbtn').textContent = open ? '收起 QR code' : '📱 朋友在旁邊？掃 QR code 加入';
  $('qrbtn').setAttribute('aria-expanded', String(open));
  $('qrbox').classList.toggle('hidden', !open);
  if (!open) return;
  const url = inviteUrl(roomCode);
  if (qrFor !== url) { $('qrimg').innerHTML = qrSvg(url); qrFor = url; }
  $('qrnote').textContent = ['localhost', '127.0.0.1'].includes(location.hostname) ? '⚠️ 這是本機試玩的網址，別人的手機開不了；要跟朋友玩請用線上版開房間' : `用手機相機掃，就會進到房間 ${roomCode}`;
}
$('qrbtn').onclick = () => { qrOpen = !qrOpen; qrShow(); if (qrOpen) $('qrbox').scrollIntoView({ block: 'nearest' }); };
$('copylink').onclick = async () => {
  const url = inviteUrl(roomCode);
  try { await navigator.clipboard.writeText(url); $('copylink').textContent = '已複製 ✓'; }
  catch { prompt('複製這個連結傳給朋友', url); }
  setTimeout(() => { $('copylink').textContent = '複製邀請連結'; }, 1500);
};
document.addEventListener('change', (e) => {
  if (e.target.id !== 'mychar') return;
  if (mode === 'host') room.setHostChar(e.target.value);
  else if (mode === 'guest') net.send({ t: 'char', char: e.target.value });
});
buildSetup();
{ // 從邀請連結進來：先把房號填好
  const q = cleanCode(new URLSearchParams(location.search).get('room'));
  if (q.length === 4) {
    $('joincode').value = q;
    /* 12/20：手機上原本的「加入房間」在畫面外，朋友點開連結只看得到「開始遊戲」，會變成自己玩 → 最上面放一個大按鈕直接加入 */
    $('invitecode').textContent = q; $('invitejoin').onclick = () => joinRoom(q); $('invite').classList.remove('hidden');
  }
}

// 給自動測試與除錯用
window.__game = { get state() { return G; }, get busy() { return busy; }, get mode() { return mode; }, get room() { return roomCode; }, get myPi() { return myPi; }, get waiting() { return waiting; }, get note() { return netNote; }, get view() { return view; }, legalActions: () => legalActions(G), doAction };
