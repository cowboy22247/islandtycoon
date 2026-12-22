// 回合間小遊戲的畫面：每個人在自己的裝置上玩一場，玩完把分數交回去（規則和結算在 engine.js）。
// 用法：const ui = playMini(root, 'shake', seed, '輪到 西瓜君'); const score = await ui.done;  // 被 cancel() 的話是 null
import { MINIS, QUIZ, DICE_SKINS, TRASH, TRASH_BINS, BEACH, PARCEL, PARCEL_ZONES } from './data.js?v=426';
import { sfx } from './sfx.js?v=426';
import { quizLearn, quizUnlocked } from './career.js?v=426';

// 同一個種子每個人拿到同一串亂數，氣球位置、掉下來的東西才會一樣
function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const now = () => performance.now();

/* 第 277 輪：古早彈珠台的物理（畫面和測試共用）。座標：寬 100、高 130，y 往下；釘子 4 排交錯，底下 7 個洞。
   釘子太密、太彈的話珠子落點跟力道無關（變成純抽獎），所以只放 4 排、撞到只彈三成、橫向有阻力 */
export const PB = { W: 100, H: 130, R: 2.6, PR: 1.3, G: 170, E: 0.3, J: 2, VX: 0, D: 5, TOP: 9, CAP: 104, FLOOR: 121, STEP: 1 / 240, SLOTS: [10, 50, 20, 100, 20, 50, 10] };
export const PB_PINS = (() => {
  const a = [];
  for (let r = 0; r < 4; r++) { const odd = r % 2; for (let k = 0; k < (odd ? 6 : 7); k++) a.push([odd ? 17.5 + k * 13 : 11 + k * 13, 34 + r * 16]); }
  return a;
})();
export const pbEntry = (power) => 92 - Math.max(0, Math.min(1, power)) * 84; /* 彈簧拉越滿，珠子繞上去越往左邊掉 */
export function pbBall(power, rand) { return { x: pbEntry(power), y: PB.TOP, vx: PB.VX + (rand() - 0.5) * 8, vy: 0, t: 0, slot: -1, hits: 0 }; }
function pbHit(b, px, py, pr, rand) {
  const dx = b.x - px, dy = b.y - py, m = PB.R + pr, d2 = dx * dx + dy * dy;
  if (d2 >= m * m) return;
  const d = Math.sqrt(d2), nx = d > 1e-6 ? dx / d : rand() < 0.5 ? -1 : 1, ny = d > 1e-6 ? dy / d : 0;
  b.x = px + nx * m; b.y = py + ny * m;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) { b.vx -= (1 + PB.E) * vn * nx; b.vy -= (1 + PB.E) * vn * ny; b.vx += (rand() - 0.5) * PB.J; b.hits++; } /* 加一點點亂數：不會停在釘子頂上 */
}
export function pbStep(b, rand) { /* 走一小步（PB.STEP 秒，最快一步不到 1 格，穿不過釘子）；掉到洞底就填 b.slot */
  const h = PB.STEP, w = PB.W / PB.SLOTS.length;
  b.vy += PB.G * h; b.vx *= 1 - PB.D * h; b.x += b.vx * h; b.y += b.vy * h; b.t += h;
  if (b.x < PB.R) { b.x = PB.R; b.vx = Math.abs(b.vx) * PB.E; }
  if (b.x > PB.W - PB.R) { b.x = PB.W - PB.R; b.vx = -Math.abs(b.vx) * PB.E; }
  for (const [px, py] of PB_PINS) pbHit(b, px, py, PB.PR, rand);
  for (let k = 1; k < PB.SLOTS.length; k++) { /* 洞和洞中間的隔板：頂端是圓頭，下面是直的 */
    const x = k * w;
    pbHit(b, x, PB.CAP, 0.8, rand);
    if (b.y > PB.CAP && Math.abs(b.x - x) < PB.R + 0.5) { const s = b.x < x ? -1 : 1; b.x = x + s * (PB.R + 0.5); b.vx = s * Math.abs(b.vx) * PB.E; }
  }
  if (b.y >= PB.FLOOR - PB.R) b.slot = Math.max(0, Math.min(PB.SLOTS.length - 1, Math.floor(b.x / w)));
  return b.slot;
}

/* 第 283 輪：夜市投籃機的判分。dx＝球到籃框那一刻，籃框中心離球多遠（籃框區寬度的比例） */
export const HOOP = { BALLS: 10, FLY: 520, T: 30000, SWISH: 0.03, IN: 0.075, RIM: 0.11, AMP: 0.33 }; /* AMP 0.33：籃框寬 30%，跑到最邊邊也不會被切掉 */
export function hoopScore(dx) { dx = Math.abs(dx); return dx < HOOP.SWISH ? 3 : dx < HOOP.IN ? 2 : 0; }
export const hoopSpeed = (shot) => 1.7 + shot * 0.16; /* 籃框擺動的角速度（每秒幾弧度），每投一顆就快一點 */

/* 第 288 輪：釣蝦場的規則（畫面和測試共用）。掛好餌要等 0.9～2.7 秒蝦子才咬；一半多的機率中間會先輕輕啄一下（試探，
   浮標只抖一下），這時候拉算太早：蝦子嚇跑、1.3 秒後才重新掛餌。咬了（浮標整個沉下去）0.35 秒內拉到 +2（大隻的）、
   窗口內 +1；窗口從 0.8 秒開始、每釣到一隻少 0.04 秒、最短 0.45 秒，太慢餌被偷吃 */
export const SHRIMP = { T: 20000, WAIT: [900, 2700], NIB: 0.55, QUICK: 350, WIN0: 800, WIN_MIN: 450, STEP: 40, PAUSE: 1300, AFTER: 650, MISS: 900 };
export const shrimpWin = (caught) => Math.max(SHRIMP.WIN_MIN, SHRIMP.WIN0 - caught * SHRIMP.STEP);
/* 第 384 輪：冬至湯圓店。KINDS：[名字, 樣式]；前 EASY 碗每種最多 2 顆，第 SESAME+1 碗起有芝麻湯圓（每碗至少 1 顆）。大家同一個種子，拿到同一串客人 */
export const TY = { T: 20000, EASY: 3, SESAME: 6, KINDS: [['紅湯圓', 'mtyred'], ['白湯圓', 'mtywhite'], ['芝麻湯圓', 'mtysesame']] };
export function tyOrder(rand, k) {
  const kinds = k >= TY.SESAME ? 3 : 2, hi = k < TY.EASY ? 2 : 3, o = [0, 0, 0];
  for (let i = 0; i < kinds; i++) o[i] = Math.floor(rand() * (hi + 1));
  if (kinds === 3 && !o[2]) o[2] = 1;
  while (o[0] + o[1] + o[2] < 2) o[Math.floor(rand() * 2)]++; /* 一碗至少 2 顆（加的時候兩種都還不到 hi，不會超過） */
  return o;
}
/* 舀一顆進碗（會改 bowl）：比點的多就灑了 'spill'，每種都剛好 'done'，不然 'more' */
export function tyScoop(order, bowl, kind) {
  bowl[kind]++;
  if (bowl[kind] > order[kind]) return 'spill';
  return bowl.every((x, i) => x === order[i]) ? 'done' : 'more';
}
function shrimpBait(st, t, rand) {
  const w = SHRIMP.WAIT[0] + rand() * (SHRIMP.WAIT[1] - SHRIMP.WAIT[0]);
  st.mode = 'wait'; st.biteAt = t + w;
  st.nibAt = rand() < SHRIMP.NIB ? t + w * (0.3 + rand() * 0.4) : 0;
}
export function shrimpNew(t, rand) {
  const st = { mode: 'wait', score: 0, caught: 0, big: 0, early: 0, at: 0, biteAt: 0, nibAt: 0 };
  shrimpBait(st, t, rand);
  return st;
}
/* 每一格呼叫：回傳這一格發生的事（nibble 啄一下／bite 咬了／miss 餌被偷吃／bait 重新掛好餌），沒事回傳 '' */
export function shrimpTick(st, t, rand) {
  if (st.mode === 'wait' && st.nibAt && t >= st.nibAt) { st.nibAt = 0; return 'nibble'; }
  if (st.mode === 'wait' && t >= st.biteAt) { st.mode = 'bite'; return 'bite'; }
  if (st.mode === 'bite' && t - st.biteAt > shrimpWin(st.caught)) { st.mode = 'rest'; st.at = t + SHRIMP.MISS; return 'miss'; }
  if (st.mode === 'rest' && t >= st.at) { shrimpBait(st, t, rand); return 'bait'; }
  return '';
}
/* 按「拉！」：回傳 2／1（拿幾分）、'early'（太早）、''（重新掛餌中，沒反應） */
export function shrimpPull(st, t) {
  if (st.mode === 'wait') { st.early++; st.mode = 'rest'; st.at = t + SHRIMP.PAUSE; return 'early'; }
  if (st.mode !== 'bite') return '';
  const pts = t - st.biteAt <= SHRIMP.QUICK ? 2 : 1;
  st.score += pts; st.caught++; if (pts === 2) st.big++;
  st.mode = 'rest'; st.at = t + SHRIMP.AFTER;
  return pts;
}

const GAMES = {
  // 搖珍奶：8 秒內點越多下越好
  shake({ area, hud, tick, end }) {
    const T = 8000, t0 = now();
    let n = 0;
    area.innerHTML = '<button class="mcup">🧋</button><div class="mtip">狂點珍奶杯！</div>';
    const cup = area.querySelector('.mcup');
    cup.onpointerdown = (e) => {
      e.preventDefault();
      n++;
      cup.style.transform = `rotate(${n % 2 ? 16 : -16}deg) scale(1.1)`;
      hud(null, n);
    };
    tick(() => {
      const left = T - (now() - t0);
      hud(left);
      if (left <= 0) end(n, '時間到！');
    });
  },

  // 夜市射氣球：場上三顆，點破就換位置，太久沒點也會換
  balloon({ area, hud, tick, end, rand }) {
    const T = 10000, LIFE = 1300, t0 = now();
    const COLORS = ['#e8553d', '#f2a33a', '#3aa76d', '#3f8fd6', '#b266d9'];
    let n = 0;
    const place = (b) => {
      b.el.style.left = `${4 + rand() * 78}%`;
      b.el.style.top = `${4 + rand() * 72}%`;
      b.el.style.background = COLORS[Math.floor(rand() * COLORS.length)];
      b.born = now();
    };
    const list = [0, 1, 2].map(() => {
      const b = { el: document.createElement('button'), born: 0 };
      b.el.className = 'mballoon';
      b.el.onpointerdown = (e) => { e.preventDefault(); n++; hud(null, n); place(b); };
      area.appendChild(b.el);
      place(b);
      return b;
    });
    tick(() => {
      const t = now();
      for (const b of list) if (t - b.born > LIFE) place(b);
      hud(T - (t - t0));
      if (t - t0 >= T) end(n, '時間到！');
    });
  },

  // 憑感覺碼表：數字 2 秒後藏起來，在 5.00 秒按停
  stop({ area, tick, end }) {
    const GOAL = 5000, t0 = now();
    let stopped = false;
    area.innerHTML = '<div class="mclock">0.00</div><button class="primary mbig">停！</button><div class="mtip">目標 5.00 秒</div>';
    const clock = area.querySelector('.mclock');
    const stopAt = (t) => {
      if (stopped) return;
      stopped = true;
      const diff = Math.abs(t - GOAL);
      end(1000 - diff, `停在 ${(t / 1000).toFixed(2)} 秒，差 ${(diff / 1000).toFixed(2)} 秒`);
    };
    area.querySelector('.mbig').onpointerdown = (e) => { e.preventDefault(); stopAt(now() - t0); };
    tick(() => {
      const t = now() - t0;
      clock.textContent = t < 2000 ? (t / 1000).toFixed(2) : '?.??';
      if (t > 9000) stopAt(t); // 一直不按就算到這裡
    });
  },

  // 接西瓜：籃子跟著手指或滑鼠左右移動，方向鍵也可以
  catch({ area, hud, tick, end, rand, cleanup }) {
    const T = 12000, t0 = now();
    let n = 0, x = 0.5, last = t0, nextDrop = 300, dir = 0;
    const items = [];
    area.innerHTML = '<div class="mbasket">🧺</div>';
    const basket = area.querySelector('.mbasket');
    // 手機上籃子寬度約佔 0.23，夾在 0.12～0.88 才不會有一半跑到框外
    const setX = (v) => { x = Math.max(0.12, Math.min(0.88, v)); basket.style.left = `${x * 100}%`; };
    const point = (e) => { const r = area.getBoundingClientRect(); setX((e.clientX - r.left) / r.width); };
    area.onpointermove = point;
    area.onpointerdown = point;
    const key = (e) => {
      const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      dir = e.type === 'keydown' ? d : dir === d ? 0 : dir;
    };
    document.addEventListener('keydown', key);
    document.addEventListener('keyup', key);
    cleanup(() => { document.removeEventListener('keydown', key); document.removeEventListener('keyup', key); });
    tick(() => {
      const t = now(), el = t - t0, dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      if (dir) setX(x + dir * dt * 1.1);
      if (el >= nextDrop && el < T - 1000) { // 越後面掉得越密、越快
        nextDrop += 430 - Math.min(180, el / 55);
        const bad = rand() < 0.22;
        const it = { el: document.createElement('div'), x: 0.08 + rand() * 0.84, y: -0.1, v: 0.55 + el / 22000 + rand() * 0.2, bad };
        it.el.className = 'mdrop';
        it.el.textContent = bad ? '💣' : '🍉';
        area.appendChild(it.el);
        items.push(it);
      }
      for (const it of items) {
        if (it.gone) continue;
        it.y += it.v * dt;
        if (it.y >= 0.8 && it.y <= 0.95 && Math.abs(it.x - x) < 0.12) {
          it.gone = true; it.el.remove();
          n = Math.max(0, n + (it.bad ? -2 : 1));
          hud(null, n);
          basket.classList.toggle('hit', it.bad);
        } else if (it.y > 1.05) { it.gone = true; it.el.remove(); }
        else { it.el.style.left = `${it.x * 100}%`; it.el.style.top = `${it.y * 100}%`; }
      }
      hud(T - el);
      if (el >= T) end(n, '時間到！');
    });
  },

  // 快手點餐：九宮格的號碼牌照順序點，點完一輪換下一輪；點錯扣 1 分
  order({ area, hud, tick, end, rand }) {
    const T = 12000, t0 = now();
    const FOODS = ['🍜', '🍢', '🥟', '🍡', '🍗', '🍧', '🥭', '🍠', '🧋'];
    let n = 0, next = 1;
    area.innerHTML = '<div class="morder"><div class="mgrid"></div><div class="mtip">照號碼從小到大點！</div></div>';
    const grid = area.querySelector('.mgrid');
    const deal = () => {
      const nums = Array.from({ length: 9 }, (_, i) => next + i);
      for (let i = 8; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [nums[i], nums[j]] = [nums[j], nums[i]]; }
      grid.innerHTML = '';
      for (const v of nums) {
        const b = document.createElement('button');
        b.className = 'mtile';
        b.dataset.n = v;
        b.innerHTML = `<small>${FOODS[(v - 1) % 9]}</small>${v}`;
        b.onpointerdown = (e) => {
          e.preventDefault();
          if (v === next) {
            n++; next++; b.classList.add('done'); b.disabled = true;
            if ((next - 1) % 9 === 0) deal();
          } else {
            n = Math.max(0, n - 1);
            b.classList.add('bad');
            setTimeout(() => b.classList.remove('bad'), 250);
          }
          hud(null, n);
        };
        grid.appendChild(b);
      }
    };
    deal();
    tick(() => {
      const left = T - (now() - t0);
      hud(left);
      if (left <= 0) end(n, '時間到！');
    });
  },

  // 找西瓜：一堆哈密瓜裡藏一顆西瓜，找到就換下一盤，格子越來越多；點錯扣 1 分
  find({ area, hud, tick, end, rand }) {
    const T = 12000, t0 = now();
    let n = 0;
    area.innerHTML = '<div class="morder"><div class="mfind"></div><div class="mtip">找出 🍉 點下去！</div></div>';
    const grid = area.querySelector('.mfind');
    const deal = () => {
      const side = n < 2 ? 3 : n < 6 ? 4 : 5; // 3×3 → 4×4 → 5×5
      const hit = Math.floor(rand() * side * side);
      grid.style.gridTemplateColumns = `repeat(${side}, 1fr)`;
      grid.style.fontSize = `${side === 3 ? 40 : side === 4 ? 32 : 25}px`;
      grid.innerHTML = '';
      for (let i = 0; i < side * side; i++) {
        const b = document.createElement('button');
        b.className = 'mcell';
        b.textContent = i === hit ? '🍉' : '🍈';
        if (i === hit) b.dataset.hit = '1';
        b.onpointerdown = (e) => {
          e.preventDefault();
          if (i === hit) { n++; deal(); }
          else { n = Math.max(0, n - 1); b.classList.add('bad'); setTimeout(() => b.classList.remove('bad'), 250); }
          hud(null, n);
        };
        grid.appendChild(b);
      }
    };
    deal();
    tick(() => {
      const left = T - (now() - t0);
      hud(left);
      if (left <= 0) end(n, '時間到！');
    });
  },

  // 搶拍西瓜君：比反應。西瓜君探頭才能按，三次加總；太早按那一次 0 分
  // 等多久用 Math.random：同一台裝置輪流玩時，後面的人才不能背前一個人的時間點
  snap({ area, hud, tick, end }) {
    const TRIES = 3, BEST = 500; // 每次最多 500 分，慢 1 毫秒少 1 分
    let n = 0, k = 0, state = 'wait', at = now() + 1200 + Math.random() * 2200, shown = 0;
    area.innerHTML = '<button class="msnap">🙈</button><div class="mtip"></div>';
    const btn = area.querySelector('.msnap'), tip = area.querySelector('.mtip');
    const say = (t) => { tip.textContent = t; };
    const next = (msg) => {
      k++;
      btn.classList.remove('go');
      hud(null, n);
      if (k >= TRIES) { state = 'done'; end(n, msg); return; }
      state = 'rest'; say(`${msg}　再來第 ${k + 1} 次…`);
      at = now() + 900;
    };
    say(`第 1 次：西瓜君探頭再按（共 ${TRIES} 次）`);
    btn.onpointerdown = (e) => {
      e.preventDefault();
      if (state === 'wait') { btn.textContent = '❌'; next('太早了，這次 0 分'); }
      else if (state === 'go') {
        const ms = Math.round(now() - shown), got = Math.max(0, BEST - ms);
        n += got; btn.textContent = '📸'; next(`${ms} 毫秒，＋${got}`);
      }
    };
    tick(() => {
      const t = now();
      if (state === 'rest' && t >= at) { state = 'wait'; btn.textContent = '🙈'; btn.classList.remove('go'); at = t + 1000 + Math.random() * 2400; }
      else if (state === 'wait' && t >= at) { state = 'go'; shown = t; btn.textContent = '🍉'; btn.classList.add('go'); }
      else if (state === 'go' && t - shown > 1500) { btn.textContent = '💤'; btn.classList.remove('go'); next('太慢了，這次 0 分'); }
    });
  },

  // 倒珍奶：按住就一直倒，放開就停。倒到虛線最高分，滿出來那杯 0 分；三杯加總，越後面倒得越快
  pour({ area, hud, tick, end }) {
    const CUPS = 3, LINE = 0.8; // 虛線在八分滿
    const LIMIT = 25000, start = now(); // 三杯總共最多 25 秒
    let n = 0, k = 0, level = 0, holding = false, last = now(), rest = 0, done = false;
    area.innerHTML = '<div class="mpour"><div class="mglass"><div class="mfill"></div><div class="mline"></div></div><button class="primary mbig mhold">按住倒</button><div class="mtip"></div></div>';
    const fill = area.querySelector('.mfill'), btn = area.querySelector('.mhold'), tip = area.querySelector('.mtip');
    const say = (t) => { tip.textContent = t; };
    const speed = () => 0.42 + k * 0.2; // 每秒倒多少（整杯＝1）
    const score = () => { // 放開時算分：離虛線越近越高，最多 100
      const got = level > 1 ? 0 : Math.max(0, Math.round(100 - Math.abs(level - LINE) * 400));
      n += got; hud(null, n);
      k++;
      if (k >= CUPS) { done = true; end(n, level > 1 ? '滿出來了！' : `這杯 ${got} 分`); return; }
      say(`${level > 1 ? '滿出來了，0 分' : `這杯 ${got} 分`}　下一杯倒得更快…`);
      rest = now() + 900;
    };
    say(`倒到虛線放開（共 ${CUPS} 杯）`);
    btn.onpointerdown = (e) => { e.preventDefault(); if (!done && !rest && !holding) { holding = true; last = now(); } };
    const up = () => { if (holding) { holding = false; score(); } };
    btn.onpointerup = up; btn.onpointerleave = up; btn.onpointercancel = up;
    tick(() => {
      const t = now();
      hud(LIMIT - (t - start));
      if (!done && t - start >= LIMIT) { done = true; holding = false; end(n, '時間到！'); return; } // 放著不玩也會結束，不會卡住別人
      if (rest && t >= rest) { rest = 0; level = 0; fill.style.height = '0%'; say(`第 ${k + 1} 杯`); }
      if (holding) {
        level += speed() * Math.min(0.1, (t - last) / 1000);
        last = t;
        fill.style.height = `${Math.min(100, level * 100)}%`;
        if (level > 1.02) { holding = false; score(); } // 滿出來自動停
      }
    });
  },

  // 夜市找錢：客人付一張鈔票，三個答案裡選對該找多少；答對 +1、答錯 −1，比 15 秒內的分數
  // 題目用 Math.random：同一台裝置輪流玩時，後面的人不能背前一個人的答案
  change({ area, hud, tick, end }) {
    const T = 15000, t0 = now();
    const FOODS = ['🍢 關東煮', '🧋 珍奶', '🍗 雞排', '🍡 糖葫蘆', '🥟 煎餃', '🍧 剉冰', '🍜 麵線', '🍠 地瓜球'];
    let n = 0, lock = 0;
    area.innerHTML = '<div class="morder"><div class="mq"></div><div class="mopts"></div><div class="mtip">選對該找多少錢！</div></div>';
    const qEl = area.querySelector('.mq'), box = area.querySelector('.mopts');
    const ask = () => {
      const paid = n >= 3 && Math.random() < 0.3 ? 500 : 100; // 前三題只出 100 元的，答對三題後才會混進 500 元的難題
      const price = paid === 100 ? 5 * (2 + Math.floor(Math.random() * 17)) : 10 * (6 + Math.floor(Math.random() * 40)); // 100 元：10～90；500 元：60～450
      const right = paid - price;
      const wrong = new Set();
      while (wrong.size < 2) { // 錯的答案放在附近，才不會一眼就看出來
        const d = (1 + Math.floor(Math.random() * 3)) * (paid === 100 ? 5 : 10) * (Math.random() < 0.5 ? -1 : 1);
        if (right + d > 0 && right + d < paid) wrong.add(right + d);
      }
      const opts = [right, ...wrong].sort(() => Math.random() - 0.5);
      qEl.innerHTML = `<b>${FOODS[Math.floor(Math.random() * FOODS.length)]} ${price} 元</b><br>客人付 ${paid} 元，找多少？`;
      box.innerHTML = '';
      for (const v of opts) {
        const b = document.createElement('button');
        b.className = 'mopt';
        b.textContent = `${v} 元`;
        if (v === right) b.dataset.ok = '1';
        b.onpointerdown = (e) => {
          e.preventDefault();
          if (now() < lock) return;
          if (v === right) { n++; ask(); }
          else { n = Math.max(0, n - 1); b.classList.add('bad'); lock = now() + 400; } // 答錯停 0.4 秒，不能亂猜
          hud(null, n);
        };
        box.appendChild(b);
      }
    };
    ask();
    tick(() => {
      const left = T - (now() - t0);
      hud(left);
      if (left <= 0) end(n, '時間到！');
    });
  },

  // 射飛鏢：準星左右來回跑，按下去就射；離靶心越近分數越高（正中 50 分），共 5 鏢，越後面跑越快；20 秒沒射完就結束
  dart({ area, hud, tick, end }) {
    const DARTS = 5, LIMIT = 20000, t0 = now();
    let n = 0, k = 0, done = false, phase = Math.random() * 6; // 起始位置每個人不同
    area.innerHTML = '<div class="mdart"><div class="mboard"><div class="mbull"></div><div class="maim"></div></div><button class="primary mbig mthrow">射！</button><div class="mtip"></div></div>';
    const aim = area.querySelector('.maim'), board = area.querySelector('.mboard'), tip = area.querySelector('.mtip');
    const pos = () => 0.5 + 0.48 * Math.sin(phase); // 0.02～0.98
    tip.textContent = `瞄準中間的紅心（共 ${DARTS} 鏢）`;
    area.querySelector('.mthrow').onpointerdown = (e) => {
      e.preventDefault();
      if (done) return;
      const x = pos(), got = Math.max(0, Math.round(50 - Math.abs(x - 0.5) * 200));
      const hole = document.createElement('div');
      hole.className = 'mhole'; hole.style.left = `${x * 100}%`;
      board.appendChild(hole);
      n += got; k++; hud(null, n);
      tip.textContent = `這一鏢 ${got} 分${k < DARTS ? `，還有 ${DARTS - k} 鏢` : ''}`;
      if (k >= DARTS) { done = true; end(n, '射完了！'); }
    };
    let last = now();
    tick(() => {
      const t = now(), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      phase += dt * (2.2 + k * 0.7); // 每射一鏢就更快
      aim.style.left = `${pos() * 100}%`;
      hud(LIMIT - (t - t0));
      if (!done && t - t0 >= LIMIT) { done = true; end(n, '時間到！'); }
    });
  },

  // 打瓜蟲：九個洞，瓜蟲冒出來就打（+1），冒出小貓不能打（−2）；15 秒，越後面冒得越快、留得越短
  // 冒出來的位置用 Math.random：同一台裝置輪流玩時背不了
  count({ area, hud, tick, end, cleanup }) {
    const Q = 8, LIMIT = 40000, SHOW = 1500, t0 = now(), OTHER = ['🥭', '🍍', '🍊', '🍈', '🍌'];
    let n = 0, k = 0, done = false, ans = 0, hideAt = 0, answering = false, wait = 0;
    area.innerHTML = '<div class="mdart"><div class="mfruit"></div><div class="mtip mres">記住有幾顆 🍉</div><div class="mrpsb mcnt"></div></div>';
    const box = area.querySelector('.mfruit'), res = area.querySelector('.mres'), bar = area.querySelector('.mcnt');
    const ask = () => {
      const total = 8 + k * 2; ans = 2 + Math.floor(Math.random() * (3 + k)); // 題目越來越多
      const items = Array.from({ length: total }, (_, i) => (i < ans ? '🍉' : OTHER[Math.floor(Math.random() * OTHER.length)]));
      for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
      box.innerHTML = items.map((x) => `<i>${x}</i>`).join(''); box.classList.remove('covered');
      bar.innerHTML = ''; answering = false; hideAt = now() + SHOW;
      res.textContent = `第 ${k + 1}／${Q} 題：記住有幾顆 🍉`;
    };
    const choose = (v) => {
      if (!answering || done || now() < wait) return;
      answering = false; k++;
      const ok = v === ans; if (ok) { n++; hud(null, n); }
      box.classList.remove('covered');
      res.textContent = ok ? `答對！就是 ${ans} 顆` : `答錯，是 ${ans} 顆`;
      wait = now() + 900;
      if (k >= Q) { done = true; setTimeout(() => end(n, '數完了！'), 900); return; }
      setTimeout(ask, 900);
    };
    const key = (e) => { const i = '1234'.indexOf(e.key); if (i >= 0 && !e.repeat && answering) { e.preventDefault(); const b = bar.children[i]; if (b) b.onpointerdown(e); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    ask();
    tick(() => {
      const t = now(), el = t - t0;
      if (!answering && !done && hideAt && t >= hideAt && !bar.children.length) { // 蓋起來，出四個選項
        hideAt = 0; box.classList.add('covered'); answering = true;
        const opts = new Set([ans]);
        while (opts.size < 4) opts.add(Math.max(1, ans + Math.floor(Math.random() * 7) - 3));
        [...opts].sort((a, b) => a - b).forEach((v) => { const b = document.createElement('button'); b.className = 'primary mbig'; b.textContent = v; b.onpointerdown = (e) => { e.preventDefault(); choose(v); }; bar.appendChild(b); });
        res.textContent = `第 ${k + 1}／${Q} 題：剛剛有幾顆 🍉？（電腦可按 1～4）`;
      }
      hud(LIMIT - el);
      if (!done && el >= LIMIT) { done = true; end(n, '時間到！'); }
    });
  },
  rps({ area, hud, tick, end, cleanup }) {
    const ROUNDS = 10, LIMIT = 25000, t0 = now(), ICON = ['✊', '✌️', '✋']; // 0 石頭 1 剪刀 2 布：a 贏 b ⇔ (b - a + 3) % 3 === 1
    const habit = Math.floor(Math.random() * 3); // 這局阿伯的習慣：0 愛出同一拳、1 愛出剋你上一把的、2 照順序換
    let n = 0, k = 0, done = false, lastMe = -1, lastHim = Math.floor(Math.random() * 3), wait = 0;
    area.innerHTML = '<div class="mdart"><div class="mrps"><div><b>阿伯</b><i class="mhim">❔</i></div><div><b>你</b><i class="mme">❔</i></div></div><div class="mtip mres">出拳！（電腦可按 1 2 3）</div><div class="mrpsb"></div></div>';
    const him = area.querySelector('.mhim'), me = area.querySelector('.mme'), res = area.querySelector('.mres'), bar = area.querySelector('.mrpsb');
    const pickHim = () => {
      if (Math.random() < 0.35 || lastMe < 0) return Math.floor(Math.random() * 3);
      if (habit === 0) return lastHim;
      if (habit === 1) return (lastMe + 2) % 3; // 出剋你上一把的那一拳
      return (lastHim + 1) % 3;
    };
    const play = (mine) => {
      if (done || now() < wait) return;
      const h = pickHim();
      him.textContent = ICON[h]; me.textContent = ICON[mine];
      const win = (h - mine + 3) % 3 === 1, tie = h === mine;
      n += win ? 2 : tie ? 1 : 0; hud(null, n); k++;
      res.textContent = `${win ? '贏了 +2' : tie ? '平手 +1' : '輸了'}　第 ${k}／${ROUNDS} 把`;
      lastMe = mine; lastHim = h; wait = now() + 350;
      if (k >= ROUNDS) { done = true; setTimeout(() => end(n, '猜完了！'), 400); }
    };
    ICON.forEach((ic, i) => { const b = document.createElement('button'); b.className = 'primary mbig'; b.textContent = ic; b.onpointerdown = (e) => { e.preventDefault(); play(i); }; bar.appendChild(b); });
    const key = (e) => { const i = '123'.indexOf(e.key); if (i >= 0 && !e.repeat) { e.preventDefault(); play(i); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => { const el = now() - t0; hud(LIMIT - el); if (!done && el >= LIMIT) { done = true; end(n, '時間到！'); } });
  },
  drum({ area, hud, tick, end, cleanup }) {
    const T = 15000, TRAVEL = 1600, t0 = now(); // 鼓點從右邊滑到打擊線要 1.6 秒
    let n = 0, nextAt = t0 + 700, done = false;
    const notes = []; // { hit: 到線的時間, el, done }
    area.innerHTML = '<div class="mdart"><div class="mlane"><i class="mhit"></i></div><div class="mtip mres">鼓點碰到線就按！</div><button class="primary mbig mthrow">咚！</button></div>';
    const lane = area.querySelector('.mlane'), res = area.querySelector('.mres');
    const show = (txt, cls) => { res.textContent = txt; res.className = `mtip mres ${cls || ''}`; };
    const hitIt = () => {
      if (done) return;
      const t = now();
      const cand = notes.filter((x) => !x.done).sort((a, b) => Math.abs(a.hit - t) - Math.abs(b.hit - t))[0];
      const d = cand ? Math.abs(cand.hit - t) : Infinity;
      if (d <= 180) {
        const got = d <= 60 ? 3 : d <= 120 ? 2 : 1;
        cand.done = true; cand.el.classList.add('ok'); n += got; hud(null, n);
        show(got === 3 ? '很準！+3' : got === 2 ? '還行 +2' : '差一點 +1', 'good');
      } else { n = Math.max(0, n - 1); hud(null, n); show('亂按 −1', 'bad'); }
    };
    area.querySelector('.mthrow').onpointerdown = (e) => { e.preventDefault(); hitIt(); };
    const key = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); hitIt(); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => {
      const t = now(), el = t - t0;
      if (t >= nextAt && el < T - TRAVEL) { // 間隔 0.45～0.95 秒，偶爾連打
        const x = { hit: t + TRAVEL, el: document.createElement('i'), done: false };
        x.el.className = 'mnote'; x.el.textContent = '🥁'; lane.appendChild(x.el); notes.push(x);
        nextAt = t + (Math.random() < 0.2 ? 300 : 450 + Math.random() * 500);
      }
      for (const x of notes) {
        const left = 12 + ((x.hit - t) / TRAVEL) * 84; // 打擊線在 12%
        x.el.style.left = `${left}%`;
        if (!x.done && t - x.hit > 180) { x.done = true; x.el.classList.add('miss'); }
        if (left < -8 && x.el.parentNode) x.el.remove();
      }
      hud(T - el);
      if (!done && el >= T) { done = true; end(n, '散場！'); }
    });
  },
  ring({ area, hud, tick, end, cleanup }) {
    const RINGS = 8, LIMIT = 25000, COLS = 4, ROWS = 3, t0 = now();
    const PRIZE = ['🧸', '🎁', '🍾', '🪀', '🎀', '🧃', '🪁', '🎮', '🍭', '🧧', '🎈', '🪅'];
    let n = 0, k = 0, done = false, a = Math.random() * 6, b = Math.random() * 6, last = now();
    area.innerHTML = '<div class="mdart"><div class="mshelf"></div><button class="primary mbig mthrow">丟！</button><div class="mtip"></div></div>';
    const shelf = area.querySelector('.mshelf'), tip = area.querySelector('.mtip');
    const cells = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { // r＝0 是後排（最遠、3 分）
      const el = document.createElement('div');
      el.className = 'mprize'; el.textContent = PRIZE[(r * COLS + c + Math.floor(Math.random() * 12)) % PRIZE.length];
      el.style.left = `${((c + 0.5) / COLS) * 100}%`; el.style.top = `${((r + 0.5) / ROWS) * 100}%`;
      el.dataset.pts = String(3 - r);
      shelf.appendChild(el);
      cells.push({ el, x: (c + 0.5) / COLS, y: (r + 0.5) / ROWS, pts: 3 - r, taken: false });
    }
    const hoop = document.createElement('div'); hoop.className = 'mhoop'; shelf.appendChild(hoop);
    const pos = () => ({ x: 0.5 + 0.46 * Math.sin(a), y: 0.5 + 0.42 * Math.sin(b) });
    tip.textContent = `圈圈對準獎品就丟（共 ${RINGS} 個圈）`;
    const toss = () => {
      if (done) return;
      const p = pos();
      const hit = cells.find((c) => !c.taken && Math.abs(c.x - p.x) < 0.09 && Math.abs(c.y - p.y) < 0.12);
      k++;
      if (hit) { hit.taken = true; hit.el.classList.add('got'); n += hit.pts; hud(null, n); }
      tip.textContent = `${hit ? `套中！+${hit.pts}` : '沒套中…'}${k < RINGS ? `，還有 ${RINGS - k} 個圈` : ''}`;
      if (k >= RINGS) { done = true; end(n, '圈圈丟完了！'); }
    };
    area.querySelector('.mthrow').onpointerdown = (e) => { e.preventDefault(); toss(); };
    const key = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); toss(); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => {
      const t = now(), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const sp = 1 + k * 0.18; // 每丟一個圈就快一點
      a += dt * 1.9 * sp; b += dt * 2.6 * sp;
      const p = pos();
      hoop.style.left = `${p.x * 100}%`; hoop.style.top = `${p.y * 100}%`;
      hud(LIMIT - (t - t0));
      if (!done && t - t0 >= LIMIT) { done = true; end(n, '時間到！'); }
    });
  },
  omelet({ area, hud, tick, end, cleanup }) {
    const N = 5;
    let k = 0, n = 0, val = 0, t0 = now(), zone = 0, done = false, wait = 0;
    area.innerHTML = '<div class="morder"><div class="mpan">🍳</div><div class="mheat"><i class="mzone"></i><i class="mline"></i></div><div class="mtip mres">火候到金黃區就翻！</div><button class="primary mgo">翻面！</button></div>';
    const zoneEl = area.querySelector('.mzone'), line = area.querySelector('.mline'), res = area.querySelector('.mres'), pan = area.querySelector('.mpan'), go = area.querySelector('.mgo');
    const next = () => { // 金黃區寬 16%，位置在 55%～80% 之間隨機；每份越煎越快
      zone = 55 + Math.random() * 25; zoneEl.style.left = `${zone - 8}%`; val = 0; t0 = now(); pan.textContent = '🍳'; line.style.left = '0%'; res.textContent = `第 ${k + 1}／${N} 份：到金黃區就翻！`;
    };
    const speed = () => 0.045 + k * 0.012; // 每毫秒漲幾 %
    const flip = (burnt) => {
      if (done || now() < wait) return;
      const got = burnt ? 0 : Math.max(0, Math.round(50 - Math.abs(val - zone) * 6));
      n += got; hud(null, n);
      res.textContent = burnt ? '燒焦了！0 分' : got >= 45 ? `完美！+${got}` : got > 0 ? `+${got}` : '還沒熟…0 分';
      pan.textContent = burnt ? '🔥' : got >= 45 ? '🤩' : '🥞';
      k++;
      if (k >= N) { done = true; setTimeout(() => end(n, '收攤！'), 500); return; }
      wait = now() + 600; setTimeout(next, 600);
    };
    go.onpointerdown = (e) => { e.preventDefault(); flip(false); };
    const key = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); flip(false); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    next();
    tick(() => {
      if (done || now() < wait) return;
      val = (now() - t0) * speed();
      line.style.left = `${Math.min(100, val)}%`;
      if (val >= 100) flip(true);
      hud(null, n);
    });
  },
  fish({ area, hud, tick, end }) {
    const T = 20000, t0 = now();
    const KINDS = [ // 分數、紙網耗損、大小、速度
      { icon: '🐟', pts: 1, wear: 1, size: 34, speed: 0.06, w: 6 },
      { icon: '🐠', pts: 3, wear: 1, size: 30, speed: 0.11, w: 2 },
      { icon: '🐡', pts: 2, wear: 3, size: 46, speed: 0.04, w: 2 },
    ];
    let n = 0, net = 10, done = false, last = t0;
    area.innerHTML = '<div class="mpond"></div><div class="mnet">紙網 <b></b></div>';
    const pond = area.querySelector('.mpond'), bar = area.querySelector('.mnet b');
    const showNet = () => { bar.textContent = '▮'.repeat(Math.max(0, net)) + '▯'.repeat(Math.max(0, 10 - net)); bar.className = net <= 3 ? 'low' : ''; };
    const pick = () => { let r = Math.random() * 10; for (const k of KINDS) { r -= k.w; if (r < 0) return k; } return KINDS[0]; };
    const spawn = (f) => {
      f.k = pick(); f.x = Math.random() * 80 + 5; f.y = Math.random() * 70 + 8;
      const a = Math.random() * Math.PI * 2; f.vx = Math.cos(a) * f.k.speed; f.vy = Math.sin(a) * f.k.speed * 0.6;
      f.el.className = `mfish${f.k.pts === 3 ? ' gold' : ''}`; // 金魚加金光，跟小魚分得出來
      f.el.textContent = f.k.icon; f.el.style.fontSize = `${f.k.size}px`; f.el.style.opacity = '1';
    };
    const fishes = Array.from({ length: 6 }, () => {
      const f = { el: document.createElement('button') };
      f.el.className = 'mfish';
      f.el.onpointerdown = (e) => {
        e.preventDefault();
        if (done) return;
        n += f.k.pts; net -= f.k.wear; hud(null, n); showNet();
        if (net <= 0) { done = true; end(n, '紙網破了！'); return; }
        spawn(f);
      };
      pond.appendChild(f.el);
      spawn(f);
      return f;
    });
    showNet();
    tick(() => {
      const t = now(), dt = Math.min(50, t - last); last = t;
      for (const f of fishes) {
        f.x += f.vx * dt / 16 * 1.6; f.y += f.vy * dt / 16 * 1.6;
        if (f.x < 2 || f.x > 88) f.vx = -f.vx;
        if (f.y < 4 || f.y > 82) f.vy = -f.vy;
        if (Math.random() < 0.01) { f.vx += (Math.random() - 0.5) * 0.04; f.vy += (Math.random() - 0.5) * 0.03; }
        f.el.style.left = `${f.x}%`; f.el.style.top = `${f.y}%`;
        f.el.style.transform = f.vx < 0 ? 'scaleX(1)' : 'scaleX(-1)';
      }
      hud(T - (t - t0));
      if (!done && t - t0 >= T) { done = true; end(n, '時間到！'); }
    });
  },
  /* 閃機車：三線道，機車從上面衝下來，左右換車道閃開、撿紅包。每一排至少留一條空車道；同一個種子大家拿到同一串機車 */
  moto({ area, hud, tick, end, rand, cleanup }) {
    const T = 15000, t0 = now(), ME = 0.84;
    let n = 0, lane = 1, nextWave = 500, hurt = 0;
    const items = [];
    area.innerHTML = '<div class="mmotow"><div class="mmoto"><i class="mmlane" style="left:33.3%"></i><i class="mmlane" style="left:66.6%"></i><span class="mmotome">🍉</span></div><div class="mmotob"><button class="primary">◀</button><button class="primary">▶</button></div><div class="mtip">閃機車、撿 🧧（電腦可按 ← →）</div></div>';
    const road = area.querySelector('.mmoto'), me = area.querySelector('.mmotome'), [bl, br] = area.querySelectorAll('.mmotob button');
    const lx = (k) => `${k * 33.33 + 16.67}%`;
    const move = (d) => { lane = Math.max(0, Math.min(2, lane + d)); me.style.left = lx(lane); };
    bl.onpointerdown = (e) => { e.preventDefault(); move(-1); };
    br.onpointerdown = (e) => { e.preventDefault(); move(1); };
    road.onpointerdown = (e) => { e.preventDefault(); const r = road.getBoundingClientRect(); move(e.clientX - r.left < r.width / 2 ? -1 : 1); };
    const key = (e) => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d && !e.repeat) { e.preventDefault(); move(d); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    move(0);
    const add = (k, bad, v, born) => {
      const it = { el: document.createElement('span'), k, y: -0.12, v, bad, born };
      it.el.className = bad ? 'mcar' : 'mcar red';
      it.el.textContent = bad ? '🛵' : '🧧';
      it.el.style.left = lx(k);
      road.appendChild(it.el);
      items.push(it);
    };
    tick(() => {
      const t = now(), el = t - t0;
      /* 一排：1～2 台機車（越後面 2 台的機會越大），留一條空的，空車道常常有紅包。
         速度、幾台、間隔都用這一排「排定的時間」w 算，每排固定抽 4 次亂數：每台裝置畫面快慢不同，機車還是一模一樣；
         卡頓回來時欠的幾排用 while 補，位置照出生時間算，不會擠成一團 */
      while (nextWave < T - 900 && el >= nextWave) {
        const w = nextWave, r1 = rand(), r2 = rand(), r3 = rand(), r4 = rand();
        nextWave += 720 - Math.min(280, w / 40);
        const v = 0.7 + w / 18000;
        const free = Math.floor(r1 * 3);
        const lanes = [0, 1, 2].filter((k) => k !== free);
        if (r2 < 0.3 + w / 30000) lanes.forEach((k) => add(k, true, v, w));
        else add(lanes[Math.floor(r3 * 2)], true, v, w);
        if (r4 < 0.75) add(free, false, v, w);
      }
      for (const it of items) {
        if (it.gone) continue;
        const y0 = it.y;
        it.y = -0.12 + (it.v * (el - it.born)) / 1000;
        if (it.k === lane && y0 < ME + 0.06 && it.y > ME - 0.08) {
          if (!it.bad) { it.gone = true; it.el.remove(); n++; hud(null, n); continue; }
          if (t >= hurt) { /* 撞到：扣 3 分、閃一下，0.7 秒內不會再被撞 */
            it.gone = true; it.el.remove(); hurt = t + 700;
            if (!n) sfx('pay'); /* 0 分被撞也要有聲音 */
            n = Math.max(0, n - 3); hud(null, n);
            me.classList.remove('hit'); void me.offsetWidth; me.classList.add('hit');
            continue;
          }
        }
        if (it.y > 1.1) { it.gone = true; it.el.remove(); }
        else it.el.style.top = `${it.y * 100}%`;
      }
      hud(T - el);
      if (el >= T) end(n, '時間到！');
    });
  },
  grill({ area, hud, tick, end, rand, cleanup }) {
    /* 烤香腸：三個烤架各烤一根，顏色從粉紅→金黃→焦黑。金黃時夾起來 +1、正中間最香 +2；還是生的就夾扣 1；
       冒煙（有點焦）時夾 0 分但不扣；放到焦掉扣 1。每個烤架的熟成時間開局就用亂數排好（每架 30 根），
       跟畫面快慢、手速無關，同一個種子每個人拿到的香腸一樣 */
    const T = 15000, t0 = now(), READY = 0.6, BEST = [0.7, 0.8], DONE = 0.9, BURN = 1.15;
    const plan = [0, 1, 2].map(() => Array.from({ length: 30 }, () => rand()));
    let n = 0;
    area.innerHTML = '<div class="mgrillw"><div class="mgrill">' + [0, 1, 2].map(() => '<div class="mgslot"><i class="msaus msoff"></i><b></b></div>').join('') +
      '</div><div class="mtip">金黃發亮時點一下夾起來（電腦可按 1 2 3），正中間最香 +2；生的就夾、烤焦都扣 1</div></div>';
    const slots = [...area.querySelectorAll('.mgslot')].map((el, g) => ({ el, s: el.querySelector('.msaus'), tag: el.querySelector('b'), g, j: 0, on: false, next: g * 450, born: 0, cook: 1, tagUntil: 0 }));
    const say = (sl, text, el) => { sl.tag.textContent = text; sl.tagUntil = el + 650; };
    const mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * Math.max(0, Math.min(1, k))));
    const PINK = [244, 160, 168], TAN = [226, 150, 108], GOLD = [222, 136, 40], BROWN = [150, 80, 30], BLACK = [55, 32, 22];
    const pick = (g) => {
      const t = now(), el = t - t0, sl = slots[g];
      if (!sl.on || el >= T) return;
      const p = (el - sl.born) / sl.cook;
      if (p < READY) { /* 還是生的：扣 1，香腸留在架上 */
        n = Math.max(0, n - 1); hud(null, n); say(sl, '生的！−1', el);
        sl.s.classList.remove('msbad'); void sl.s.offsetWidth; sl.s.classList.add('msbad');
        return;
      }
      const pts = p >= DONE ? 0 : p >= BEST[0] && p < BEST[1] ? 2 : 1;
      n += pts; hud(null, n); if (pts === 2) sfx('good');
      say(sl, pts === 2 ? '最香！+2' : pts ? '+1' : '有點焦 +0', el);
      sl.on = false; sl.next = el + 350; sl.s.classList.add('msoff');
    };
    slots.forEach((sl) => { sl.el.onpointerdown = (e) => { e.preventDefault(); pick(sl.g); }; });
    const KEYS = { 1: 0, 2: 1, 3: 2, ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2 };
    const key = (e) => { const g = KEYS[e.key]; if (g !== undefined && !e.repeat) { e.preventDefault(); pick(g); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => {
      const t = now(), el = t - t0;
      for (const sl of slots) {
        if (!sl.on && el >= sl.next && el < T) { /* 上新的一根：出生時間用排定的時間，熟成時間照這架第幾根查表，越後面烤越快 */
          const cook = 2300 + plan[sl.g][sl.j % 30] * 1000 - Math.min(900, sl.j * 120);
          if (sl.next + cook * READY + 250 < T) { /* 時間到之前烤不熟的就不上架（不然只能等著被扣分） */
            sl.on = true; sl.born = sl.next; sl.cook = cook; sl.j++;
            sl.s.classList.remove('msoff', 'msok', 'msbest');
          }
        }
        if (sl.on) {
          const p = (Math.min(el, T) - sl.born) / sl.cook; /* 分頁在背景、計時器被放慢：最後一格不會一口氣全部烤焦 */
          if (p >= BURN) { /* 烤焦了：扣 1，清掉換下一根 */
            n = Math.max(0, n - 1); hud(null, n); say(sl, '🔥 焦了 −1', el);
            sl.on = false; sl.next = sl.born + sl.cook * BURN + 600; sl.s.classList.add('msoff');
          } else {
            const c = p < READY ? mix(PINK, TAN, p / READY) : p < DONE ? mix(GOLD, BROWN, (p - READY) / (DONE - READY) * 0.35) : mix(BROWN, BLACK, (p - DONE) / (BURN - DONE));
            sl.s.style.backgroundColor = `rgb(${c.join(',')})`;
            sl.s.classList.toggle('msok', p >= READY && p < DONE);
            sl.s.classList.toggle('msbest', p >= BEST[0] && p < BEST[1]);
            if (el >= sl.tagUntil) sl.tag.textContent = p >= DONE ? '💨' : '';
          }
        } else if (el >= sl.tagUntil) sl.tag.textContent = '';
      }
      hud(T - el);
      if (el >= T) end(n, '時間到！');
    });
  },
  statue({ area, hud, tick, end, cleanup }) {
    const T = 12000, t0 = now();
    let n = 0, light = 'green', until = t0 + 1200 + Math.random() * 1200, frozen = 0;
    area.innerHTML = '<div class="morder"><div class="mlight"><i></i><i></i><i></i></div><div class="mroad"><span class="mrunner">🍉</span></div><button class="primary mgo">走！</button><div class="mtip">綠燈狂點（電腦可按空白鍵），紅燈別動！</div></div>';
    const lamps = area.querySelectorAll('.mlight i'), runner = area.querySelector('.mrunner'), go = area.querySelector('.mgo');
    const show = () => {
      lamps[0].className = light === 'red' ? 'on r' : ''; lamps[1].className = light === 'yellow' ? 'on y' : ''; lamps[2].className = light === 'green' ? 'on g' : '';
      runner.style.left = `${Math.min(92, (n / 60) * 92)}%`;
    };
    const key = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); go.onpointerdown(e); } }; // 電腦上可以按空白鍵（按住不算，要一下一下按）
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    go.onpointerdown = (e) => {
      e.preventDefault();
      const t = now();
      if (t < frozen) return;
      if (light === 'red') { n = Math.max(0, n - 3); frozen = t + 600; runner.textContent = '😵'; setTimeout(() => { runner.textContent = '🍉'; }, 600); }
      else n++; // 黃燈還可以走，但下一刻就紅了
      hud(null, n); show();
    };
    show();
    tick(() => {
      const t = now(), el = t - t0;
      if (t >= until) { // 綠 → 黃（0.45 秒）→ 紅（0.8～1.6 秒）→ 綠（0.9～2.2 秒），越後面綠燈越短
        if (light === 'green') { light = 'yellow'; until = t + 450; }
        else if (light === 'yellow') { light = 'red'; until = t + 800 + Math.random() * 800; }
        else { light = 'green'; until = t + Math.max(700, 900 + Math.random() * 1300 - el / 20); }
        show();
      }
      hud(T - el);
      if (el >= T) end(n, '時間到！');
    });
  },
  neon({ area, hud, tick, end, cleanup }) {
    const T = 15000, t0 = now();
    const C = [['紅', '#e74c3c'], ['藍', '#2e86de'], ['綠', '#27ae60'], ['黃', '#e1b000']];
    let n = 0, ink = 0, lock = 0;
    area.innerHTML = '<div class="morder"><div class="mneon"></div><div class="mneonbtns"></div><div class="mtip">按「字的顏色」，不是字本身！（電腦可按 1～4）</div></div>';
    const sign = area.querySelector('.mneon'), btns = area.querySelector('.mneonbtns');
    const next = () => { // 大部分題目字和顏色不同（真的會混淆），偶爾一樣
      ink = Math.floor(Math.random() * 4);
      let w = Math.floor(Math.random() * 4);
      if (w === ink && Math.random() < 0.75) w = (w + 1 + Math.floor(Math.random() * 3)) % 4;
      sign.textContent = C[w][0]; sign.style.color = C[ink][1];
    };
    C.forEach(([name, col], i) => {
      const b = document.createElement('button');
      b.className = 'mneonb'; b.style.background = col; b.textContent = name;
      b.onpointerdown = (e) => {
        e.preventDefault();
        if (now() < lock) return;
        if (i === ink) n++; /* 答對的聲音由 hud 播（分數變多就響） */ else { n = Math.max(0, n - 1); lock = now() + 300; sign.classList.add('bad'); setTimeout(() => sign.classList.remove('bad'), 300); }
        hud(null, n); next();
      };
      btns.appendChild(b);
    });
    const keys = [...btns.children];
    const key = (e) => { const k = '1234'.indexOf(e.key); if (k >= 0 && !e.repeat) { e.preventDefault(); keys[k].onpointerdown(e); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    next();
    tick(() => { const el = now() - t0; hud(T - el); if (el >= T) end(n, '時間到！'); });
  },
  mole({ area, hud, tick, end }) {
    const T = 15000, t0 = now();
    let n = 0, nextPop = 400;
    area.innerHTML = '<div class="morder"><div class="mholes"></div><div class="mtip">打 🐛，別打 🐱！</div></div>';
    const grid = area.querySelector('.mholes');
    const holes = Array.from({ length: 9 }, () => {
      const b = document.createElement('button');
      b.className = 'mmole';
      b.textContent = '🕳️';
      const h = { b, what: '', until: 0 };
      b.onpointerdown = (e) => {
        e.preventDefault();
        if (!h.what) return;
        if (h.what === 'bug') { n++; b.textContent = '💥'; } else { n = Math.max(0, n - 2); b.textContent = '😾'; b.classList.add('bad'); }
        h.what = ''; h.until = now() + 220; // 被打到的洞停一下才回到空洞
        hud(null, n);
      };
      grid.appendChild(b);
      return h;
    });
    tick(() => {
      const t = now(), el = t - t0;
      for (const h of holes) if (t >= h.until && h.until) { h.until = 0; h.what = ''; h.b.textContent = '🕳️'; h.b.classList.remove('bad'); }
      if (el >= nextPop && el < T - 400) {
        nextPop = el + Math.max(260, 700 - el / 30);
        const free = holes.filter((h) => !h.what && !h.until);
        if (free.length) {
          const h = free[Math.floor(Math.random() * free.length)];
          h.what = Math.random() < 0.2 ? 'cat' : 'bug';
          h.b.textContent = h.what === 'bug' ? '🐛' : '🐱';
          h.until = t + Math.max(550, 1100 - el / 25);
        }
      }
      hud(T - el);
      if (el >= T) end(n, '時間到！');
    });
  },

  // 疊雞蛋糕：上面一塊左右來回滑，按下去就放；沒疊到的部分會切掉，越疊越窄、越來越快；疊歪掉（完全沒對到）或 20 秒到就結束，分數＝疊了幾層
  stack({ area, hud, tick, end }) {
    const LIMIT = 20000, t0 = now();
    let n = 0, done = false, width = 0.5, base = 0.25, x = 0, dir = 1, phase = Math.random() * 3;
    area.innerHTML = '<div class="mstack"><div class="mtrack"><div class="mslider"></div><div class="mtower"></div></div><button class="primary mbig mdrop2">放！</button></div>';
    const tower = area.querySelector('.mtower'), slider = area.querySelector('.mslider');
    const block = (l, w) => { const d = document.createElement('div'); d.className = 'mcake'; d.style.left = `${l * 100}%`; d.style.width = `${w * 100}%`; return d; };
    tower.appendChild(block(base, width));
    area.querySelector('.mdrop2').onpointerdown = (e) => {
      e.preventDefault();
      if (done) return;
      const l = Math.max(x, base), r = Math.min(x + width, base + width);
      if (r <= l) { done = true; end(n, '歪掉了！'); return; }
      width = r - l; base = l; n++; hud(null, n);
      tower.appendChild(block(base, width));
      while (tower.children.length > 8) tower.removeChild(tower.firstChild); // 只留最上面幾層
      if (width < 0.02) { done = true; end(n, '太窄了，疊不上去！'); }
    };
    let last = now();
    tick(() => {
      const t = now(), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      phase += dt * (1.6 + n * 0.18);
      x = (1 - width) * (0.5 + 0.5 * Math.sin(phase)); // 在可以放的範圍內來回
      slider.style.left = `${x * 100}%`; slider.style.width = `${width * 100}%`;
      hud(LIMIT - (t - t0));
      if (!done && t - t0 >= LIMIT) { done = true; end(n, '時間到！'); }
    });
  },

  // 燈籠記憶：四盞燈籠依序亮，照順序點回來；對了就多一盞再來，錯一次或 30 秒到就結束。分數＝記對的最長長度
  // 順序用 Math.random：同一台裝置輪流玩時背不了
  maze({ area, hud, tick, end, rand, cleanup }) {
    /* 夜市迷宮：從左上走到右下的 🏁 +2，死巷裡的 🧧 撿到 +1；走出去換一個更大的（4×4 → 7×7）。
       迷宮用種子一層一層產生（深度優先挖路），每個人拿到的迷宮一樣，跟手速無關 */
    const T = 20000, t0 = now(), STEP = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] }, BACK = { U: 'D', D: 'U', L: 'R', R: 'L' };
    let n = 0, lvl = 0, W = 4, open = [], me = 0, goal = 0, bag = -1, over = false;
    area.innerHTML = '<div class="mmzw"><div class="mmz"></div><div class="mmzpad"><button data-d="L">⬅️</button><button data-d="U">⬆️</button><button data-d="D">⬇️</button><button data-d="R">➡️</button></div>' +
      '<div class="mtip">走到 🏁 +2、撿 🧧 +1；電腦可按方向鍵，也可以點西瓜君旁邊的格子</div></div>';
    const box = area.querySelector('.mmz');
    function build() {
      W = Math.min(4 + lvl, 7);
      open = Array.from({ length: W * W }, () => new Set());
      const seen = new Array(W * W).fill(false), st = [0];
      seen[0] = true;
      while (st.length) {
        const c = st[st.length - 1], x = c % W, y = (c / W) | 0;
        const nb = Object.entries(STEP).map(([d, [dx, dy]]) => [d, x + dx, y + dy]).filter(([, a, b]) => a >= 0 && b >= 0 && a < W && b < W && !seen[b * W + a]);
        if (!nb.length) { st.pop(); continue; }
        const [d, a, b] = nb[Math.floor(rand() * nb.length)], k = b * W + a;
        open[c].add(d); open[k].add(BACK[d]); seen[k] = true; st.push(k);
      }
      me = 0; goal = W * W - 1;
      const ends = open.map((s, i) => (s.size === 1 && i !== 0 && i !== goal ? i : -1)).filter((i) => i >= 0);
      bag = ends.length ? ends[Math.floor(rand() * ends.length)] : -1;
      box.style.gridTemplateColumns = `repeat(${W}, 1fr)`;
      draw();
    }
    function draw() {
      const b = (s, d) => (s.has(d) ? '1px dashed #fff3' : '4px solid #ffd166');
      box.innerHTML = open.map((s, i) => `<i data-i="${i}" style="border-top:${b(s, 'U')};border-bottom:${b(s, 'D')};border-left:${b(s, 'L')};border-right:${b(s, 'R')};font-size:${Math.round(150 / W)}px">${
        i === me ? '🍉' : i === goal ? '🏁' : i === bag ? '🧧' : ''}</i>`).join('');
    }
    function move(d) {
      if (over || now() - t0 >= T) return;
      if (!open[me].has(d)) { box.classList.remove('mmzbump'); void box.offsetWidth; box.classList.add('mmzbump'); return; } /* 撞牆：抖一下 */
      me += STEP[d][0] + STEP[d][1] * W;
      if (me === bag) { bag = -1; n += 1; hud(null, n); sfx('coin'); }
      if (me === goal) { n += 2; hud(null, n); sfx('good'); lvl++; build(); return; }
      draw();
    }
    area.querySelectorAll('.mmzpad button').forEach((bt) => { bt.onpointerdown = (e) => { e.preventDefault(); move(bt.dataset.d); }; });
    box.onpointerdown = (e) => { /* 點西瓜君旁邊的格子：往那邊走一步 */
      const c = e.target.closest('[data-i]'); if (!c) return;
      e.preventDefault();
      const i = +c.dataset.i, dx = (i % W) - (me % W), dy = ((i / W) | 0) - ((me / W) | 0);
      if (Math.abs(dx) + Math.abs(dy) === 1) move(dx ? (dx > 0 ? 'R' : 'L') : dy > 0 ? 'D' : 'U');
    };
    const KEYS = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R', w: 'U', s: 'D', a: 'L', d: 'R', W: 'U', S: 'D', A: 'L', D: 'R' };
    const key = (e) => { const d = KEYS[e.key]; if (d && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); move(d); } }; /* 按住方向鍵可以一路走；Ctrl+S 之類的組合鍵不攔 */
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    build();
    tick(() => {
      const el = now() - t0;
      hud(T - el);
      if (el >= T && !over) { over = true; end(n, '時間到！'); }
    });
  },
  /* 第 277 輪：第 30 款「古早彈珠台」。按住拉彈簧（力道條一直來回跑）、放開發射；珠子繞到上面、從紅箭頭那裡掉下來，
     穿過釘子掉進洞裡拿分。5 顆加總。太久不拉會自動發射，整場最多 40 秒，不會卡住別人 */
  pinball({ area, hud, tick, end, rand, cleanup }) {
    const T = 40000, t0 = now(), BALLS = 5, IDLE = 4000, HOLD = 2400, CAP = 8, REST = 92; /* 完全不動：5 顆各等 4 秒自動發射，約 35 秒打完 */
    const ys = (y) => `${((y / PB.H) * 100).toFixed(2)}%`, w = 100 / PB.SLOTS.length;
    area.innerHTML = `<div class="mpbw"><div class="mpbrow"><div class="mpbbox">${PB_PINS.map(([x, y]) => `<i class="mpbpin" style="left:${x}%;top:${ys(y)}"></i>`).join('')}` +
      `${PB.SLOTS.map((v, k) => `<span class="mpbslot${v >= 100 ? ' mpbjp' : ''}" style="left:${k * w}%;width:${w}%;top:${ys(PB.CAP)}">${v}</span>`).join('')}` +
      `<b class="mpbaim">▼</b><i class="mpbball"></i></div><span class="mpbpow"><span class="mpbfill"></span></span></div>` +
      `<div class="mtip">按住拉彈簧、放開發射：紅箭頭是珠子掉下來的地方（共 ${BALLS} 顆）</div><button class="primary mpbgo">🎱 按住拉彈簧</button></div>`;
    const ball = area.querySelector('.mpbball'), aim = area.querySelector('.mpbaim'), fill = area.querySelector('.mpbfill'), tip = area.querySelector('.mtip'), btn = area.querySelector('.mpbgo');
    const slots = [...area.querySelectorAll('.mpbslot')];
    let n = 0, shot = 0, jp = 0, mode = 'ready', since = t0, holdAt = 0, power = 0, flyAt = 0, b = null, last = t0, acc = 0, doneAt = 0, pinAt = 0, hits = 0;
    const put = (x, y) => { ball.style.left = `${x}%`; ball.style.top = ys(y); };
    const powerAt = (t) => { const k = ((t - holdAt) % HOLD) / HOLD; return k < 0.5 ? k * 2 : 2 - k * 2; }; /* 拉滿又會鬆回去：按著不放就一直來回 */
    const launch = (p) => { btn.classList.remove('on'); power = p; mode = 'fly'; flyAt = now(); fill.style.height = '0%'; aim.style.left = `${pbEntry(p)}%`; aim.style.opacity = '1'; sfx('step'); };
    const press = () => { if (mode === 'ready') { mode = 'hold'; holdAt = now(); btn.classList.add('on'); } };
    const release = () => { if (mode === 'hold') launch(powerAt(now())); };
    btn.onpointerdown = (e) => { e.preventDefault(); press(); };
    btn.onpointerup = btn.onpointerleave = btn.onpointercancel = release;
    const key = (e) => {
      if (e.key !== ' ' && e.code !== 'Space') return;
      e.preventDefault();
      if (e.type === 'keyup') release(); else if (!e.repeat) press();
    };
    document.addEventListener('keydown', key);
    document.addEventListener('keyup', key);
    cleanup(() => { document.removeEventListener('keydown', key); document.removeEventListener('keyup', key); });
    put(REST, PB.TOP);
    tick(() => {
      const t = now();
      hud(T - (t - t0), n);
      if (doneAt) { if (t >= doneAt) end(n, jp ? `🎯 中了 ${jp} 次 100 分洞！` : '五顆都打完了！'); return; }
      if (t - t0 >= T) { end(n, '時間到！'); return; }
      if (mode === 'ready' && t - since > IDLE) { tip.textContent = '太久沒拉，自動發射！'; launch(0.15 + rand() * 0.7); }
      if (mode === 'hold') {
        const p = powerAt(t);
        fill.style.height = `${(p * 100).toFixed(1)}%`; aim.style.left = `${pbEntry(p).toFixed(1)}%`; aim.style.opacity = '1';
        if (t - holdAt > 6000) launch(p); /* 按著不放太久也發射 */
      } else if (mode === 'fly') { /* 彈出去：沿著上緣滑到箭頭那裡 */
        const k = Math.min(1, (t - flyAt) / 300);
        put(REST + (pbEntry(power) - REST) * k, PB.TOP);
        if (k >= 1) { b = pbBall(power, rand); mode = 'fall'; last = t; acc = 0; hits = 0; }
      } else if (mode === 'fall') {
        acc += Math.min(0.1, (t - last) / 1000); last = t;
        while (acc >= PB.STEP && b.slot < 0 && b.t <= CAP) { pbStep(b, rand); acc -= PB.STEP; }
        put(b.x, Math.min(b.y, PB.FLOOR));
        if (b.hits > hits) { hits = b.hits; if (t - pinAt > 70) { pinAt = t; sfx('pin'); } }
        if (b.slot >= 0 || b.t > CAP) { /* 掉進洞（或卡太久算 0 分） */
          const v = b.slot >= 0 ? PB.SLOTS[b.slot] : 0;
          n += v; shot++;
          if (v >= 100) { jp++; sfx('coin'); }
          if (b.slot >= 0) { const s = slots[b.slot]; s.classList.add('hit'); setTimeout(() => s.classList.remove('hit'), 450); }
          aim.style.opacity = '0';
          tip.textContent = b.slot >= 0 ? `第 ${shot} 顆：${v >= 100 ? '🎯 正中 ' : ''}${v} 分${shot < BALLS ? `｜還有 ${BALLS - shot} 顆` : ''}` : `第 ${shot} 顆卡住了，0 分`;
          if (shot >= BALLS) { mode = 'done'; doneAt = t + 700; } else { mode = 'ready'; since = t; put(REST, PB.TOP); }
        }
      }
    });
  },
  /* 第 283 輪：第 31 款「夜市投籃機」。籃框左右跑（越投越快），球從正中間投出、飛 0.52 秒才到框，
     要提早投（抓提前量）。空心 3 分、進框 2 分、打框彈出 0 分；10 顆或 30 秒結束。一次只能飛一顆球 */
  hoop({ area, hud, tick, end, rand, cleanup }) {
    const t0 = now(), RIM_Y = 70; /* 球飛到籃框時的高度（離底部 %） */
    area.innerHTML = '<div class="mbkw"><div class="mbkcourt"><i class="mbklight"></i><div class="mbkhoop"><i class="mbkboard"></i><i class="mbknet"></i><i class="mbkrim"></i></div><i class="mbkball">🏀</i><b class="mbkpop"></b></div>' +
      `<div class="mtip">球要飛半秒才到，趁籃框還沒跑到中間就先投（共 ${HOOP.BALLS} 顆）</div><button class="primary mbig mbkgo">🏀 投！</button></div>`;
    const hoopEl = area.querySelector('.mbkhoop'), ball = area.querySelector('.mbkball'), net = area.querySelector('.mbknet'), pop = area.querySelector('.mbkpop'), tip = area.querySelector('.mtip'), btn = area.querySelector('.mbkgo');
    let n = 0, shot = 0, swish = 0, phase = Math.random() * 6, last = t0, /* 起點用 Math.random：正式局大家同一個種子，同機輪流玩時不能先看別人背時機 */ mode = 'ready', flyAt = 0, hx = 0.5, res = 0, sx = 0, doneAt = 0;
    const put = (x, b, s) => { ball.style.left = `${(x * 100).toFixed(2)}%`; ball.style.bottom = `${b.toFixed(2)}%`; ball.style.transform = `translate(-50%,0) scale(${s.toFixed(3)})`; };
    const say = (text, good) => { pop.textContent = text; pop.className = `mbkpop mbkon${good ? ' mbkgood' : ''}`; setTimeout(() => { pop.className = 'mbkpop'; }, 650); };
    const shoot = () => { if (mode !== 'ready' || doneAt) return; mode = 'fly'; flyAt = now(); btn.disabled = true; sfx('step'); };
    btn.onpointerdown = (e) => { e.preventDefault(); shoot(); };
    const key = (e) => { if (e.key !== ' ' && e.code !== 'Space') return; e.preventDefault(); if (!e.repeat) shoot(); };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    put(0.5, 4, 1);
    hoopEl.style.left = `${((0.5 + HOOP.AMP * Math.sin(phase)) * 100).toFixed(2)}%`; /* 第一格就擺好，不然會先在左邊邊閃一下 */
    tick(() => {
      const t = now(), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      phase += dt * hoopSpeed(shot);
      hx = 0.5 + HOOP.AMP * Math.sin(phase);
      hoopEl.style.left = `${(hx * 100).toFixed(2)}%`;
      hud(HOOP.T - (t - t0), n);
      if (doneAt) { if (t >= doneAt) end(n, swish ? `🏀 空心 ${swish} 球！` : '十顆投完了！'); return; }
      if (t - t0 >= HOOP.T && mode !== 'fly' && mode !== 'after') { end(n, '時間到！'); return; }
      if (mode === 'fly') { /* 往上飛的弧線，越遠越小 */
        const k = Math.min(1, (t - flyAt) / HOOP.FLY);
        put(0.5, 4 + (RIM_Y - 4) * (1 - (1 - k) * (1 - k)) + Math.sin(k * Math.PI) * 10, 1 - 0.4 * k);
        if (k >= 1) {
          const dx = hx - 0.5; res = hoopScore(dx); sx = dx > 0 ? -1 : 1;
          n += res; shot++; mode = 'after'; flyAt = t;
          if (res === 3) { swish++; sfx('coin'); say('空心！+3', true); net.classList.add('mbksw'); setTimeout(() => net.classList.remove('mbksw'), 400); }
          else if (res === 2) say('進了！+2', true);
          else if (Math.abs(dx) < HOOP.RIM) { sfx('pin'); say('打框彈出…'); }
          else say('沒進…');
          tip.textContent = `第 ${shot} 顆：${res ? `+${res}` : '0 分'}${shot < HOOP.BALLS ? `｜還有 ${HOOP.BALLS - shot} 顆` : ''}`;
        }
      } else if (mode === 'after') { /* 進了就從網子掉下去；沒進就往旁邊彈開 */
        const k = Math.min(1, (t - flyAt) / 300);
        if (res) put(hx, RIM_Y - 14 * k, 0.6);
        else put(0.5 + sx * 0.18 * k, RIM_Y + 6 * Math.sin(k * Math.PI) - 20 * k * k, 0.6);
        if (k >= 1) {
          if (shot >= HOOP.BALLS) { mode = 'done'; doneAt = t + 600; ball.style.opacity = '0'; return; }
          mode = 'ready'; btn.disabled = false; put(0.5, 4, 1);
          if (t - t0 >= HOOP.T) end(n, '時間到！');
        }
      }
    });
  },
  /* 第 288 輪：第 32 款「釣蝦場」。盯著浮標，整個沉下去才拉；只抖一下是試探（拉了就太早）。規則在上面的 shrimpTick／shrimpPull */
  shrimp({ area, hud, tick, end, cleanup }) {
    const t0 = now(), TIP = '浮標「整個沉下去」才拉！只抖一下是蝦子在試探';
    area.innerHTML = '<div class="mxiaw"><div class="mxiapond"><b class="mxiasign">🦐 釣蝦場</b><i class="mxialine"></i><i class="mxiaring"></i><i class="mxiafloat"></i><i class="mxiashrimp">🦐</i><b class="mxiapop"></b></div>' +
      `<div class="mtip">${TIP}</div><button class="primary mbig mxiago">🎣 拉！</button></div>`;
    const q = (c) => area.querySelector(c), flo = q('.mxiafloat'), line = q('.mxialine'), ring = q('.mxiaring'), shr = q('.mxiashrimp'), pop = q('.mxiapop'), tip = q('.mtip'), btn = q('.mxiago');
    const st = shrimpNew(t0, Math.random); /* 用 Math.random：正式局大家同一個種子，同機輪流玩時不能背時機 */
    let over = false;
    const say = (text, good) => { pop.textContent = text; pop.className = `mxiapop mxiaon${good ? ' mxiagood' : ''}`; setTimeout(() => { pop.className = 'mxiapop'; }, 700); };
    const flash = (el, c, ms) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); setTimeout(() => el.classList.remove(c), ms); };
    const count = () => `釣到 ${st.caught} 隻${st.big ? `（大隻的 ${st.big} 隻）` : ''}`;
    const show = () => { const down = st.mode === 'bite'; flo.classList.toggle('mxiadown', down); line.classList.toggle('mxiadown', down); flo.classList.toggle('mxiaoff', st.mode === 'rest'); };
    const pull = () => {
      if (over) return;
      const r = shrimpPull(st, now());
      if (!r) return;
      if (r === 'early') { sfx('pay'); say('太早拉，蝦子嚇跑了…'); tip.textContent = '重新掛餌中…'; }
      else { if (r === 2) sfx('coin'); say(r === 2 ? '大隻的！+2' : '釣到了 +1', true); flash(shr, 'mxiaup', 650); tip.textContent = count(); hud(null, st.score); }
      show();
    };
    btn.onpointerdown = (e) => { e.preventDefault(); pull(); };
    const key = (e) => { if (e.key !== ' ' && e.code !== 'Space') return; e.preventDefault(); if (!e.repeat) pull(); };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => {
      const t = now();
      hud(SHRIMP.T - (t - t0), st.score);
      if (over) return;
      if (t - t0 >= SHRIMP.T && st.mode !== 'bite') { over = true; btn.disabled = true; end(st.score, st.caught ? `🦐 ${count()}！` : '時間到！'); return; }
      const e = shrimpTick(st, t, Math.random);
      if (e === 'nibble') flash(flo, 'mxianib', 420);
      else if (e === 'bite') { flash(ring, 'mxiaon', 650); sfx('step'); }
      else if (e === 'miss') { say('餌被偷吃了…'); tip.textContent = '太慢了，重新掛餌'; }
      else if (e === 'bait') tip.textContent = st.caught ? count() : TIP;
      if (e) show();
    });
  },
  lantern({ area, hud, tick, end }) {
    const LIMIT = 30000, t0 = now(), COLORS = ['#e8553d', '#f2a33a', '#3aa76d', '#3f8fd6'];
    let seq = [], k = 0, n = 0, showing = true, showAt = now() + 700, showI = 0, done = false;
    area.innerHTML = '<div class="morder"><div class="mlamps"></div><div class="mtip">看清楚燈籠亮的順序</div></div>';
    const tip = area.querySelector('.mtip');
    const lamps = COLORS.map((c, i) => {
      const b = document.createElement('button');
      b.className = 'mlamp'; b.textContent = '🏮'; b.style.background = c;
      b.onpointerdown = (e) => {
        e.preventDefault();
        if (done || showing) return;
        flash(i, 180);
        if (i !== seq[k]) { done = true; end(n, `記到 ${n} 個`); return; }
        k++;
        if (k === seq.length) { n = seq.length; hud(null, n); next(); }
      };
      area.querySelector('.mlamps').appendChild(b);
      return b;
    });
    const flash = (i, ms) => { lamps[i].classList.add('on'); setTimeout(() => lamps[i].classList.remove('on'), ms); };
    const next = () => { seq.push(Math.floor(Math.random() * 4)); k = 0; showing = true; showI = 0; showAt = now() + 600; tip.textContent = `看清楚（${seq.length} 個）`; };
    next();
    tick(() => {
      const t = now();
      if (showing && t >= showAt) {
        if (showI < seq.length) { flash(seq[showI], 380); showI++; showAt = t + Math.max(300, 520 - seq.length * 15); }
        else { showing = false; tip.textContent = '換你！照順序點'; }
      }
      hud(LIMIT - (t - t0));
      if (!done && t - t0 >= LIMIT) { done = true; end(n, '時間到！'); }
    });
  },

  // 夜市翻牌：12 張牌 6 對，翻兩張一樣的就收走；全收完再發一盤。比 25 秒內配成幾對
  // 牌的位置用 Math.random：同一台裝置輪流玩時，後面的人不能背前一個人的牌
  pairs({ area, hud, tick, end }) {
    const T = 25000, t0 = now();
    const FOODS = ['🍉', '🧋', '🍢', '🥟', '🍡', '🍗', '🍧', '🥭', '🍠', '🍜'];
    let n = 0, open = [], lock = false, left = 0, hideTimer = 0;
    area.innerHTML = '<div class="morder"><div class="mpairs"></div><div class="mtip">翻兩張一樣的！</div></div>';
    const grid = area.querySelector('.mpairs');
    const deal = () => {
      const pick = FOODS.slice().sort(() => Math.random() - 0.5).slice(0, 6);
      const cards = [...pick, ...pick].sort(() => Math.random() - 0.5);
      grid.innerHTML = '';
      open = []; lock = false; left = 6;
      cards.forEach((face) => {
        const b = document.createElement('button');
        b.className = 'mcard';
        b.textContent = '❔';
        b.onpointerdown = (e) => {
          e.preventDefault();
          if (lock || b.classList.contains('up')) return;
          b.classList.add('up'); b.textContent = face;
          open.push({ b, face });
          if (open.length < 2) return;
          const [x, y] = open;
          open = [];
          if (x.face === y.face) {
            x.b.classList.add('gone'); y.b.classList.add('gone');
            n++; left--; hud(null, n);
            if (!left) { lock = true; hideTimer = setTimeout(deal, 350); }
          } else { // 沒對到：給人看半秒再蓋回去，這段時間不能翻別張
            lock = true;
            hideTimer = setTimeout(() => {
              for (const c of [x, y]) { c.b.classList.remove('up'); c.b.textContent = '❔'; }
              lock = false;
            }, 550);
          }
        };
        grid.appendChild(b);
      });
    };
    deal();
    tick(() => {
      const remain = T - (now() - t0);
      hud(remain);
      if (remain <= 0) { clearTimeout(hideTimer); end(n, '時間到！'); }
    });
  },
  /* 划龍舟：左右輪流划槳，每划一下船加速、不划就慢慢停（指數衰減）；同一邊連划兩下船打轉、速度剩四成、0.3 秒划不動。
     兩邊同時按（70 毫秒內）只算一下，不能兩手一起狂按。10 秒，划越遠越高分；上面阿伯的船一秒穩穩划 5.5 下，給你當配速 */
  dragon({ area, hud, tick, end, cleanup }) {
    const T = 10000, t0 = now(), PX = 10, TAU = 0.9, GAP = 70;
    let dist = 0, v = 0, side = '', lastHit = 0, spinUntil = 0, tilt = 1, last = t0;
    const ghostAt = (s) => 5.5 * (s - TAU * (1 - Math.exp(-s / TAU)));
    const MARKS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150];
    area.innerHTML = `<div class="mdbw"><div class="mdbriver">${MARKS.map((m) => `<i class="mdbmark" data-m="${m}"><b>${m}m</b></i>`).join('')}<span class="mdbboat mdbghost"><small>阿伯</small><span class="mdbcrew"><i>🚣</i></span><span class="mdbhull"></span><b class="mdbhead">🐲</b></span><span class="mdbboat mdbme"><span class="mdbcrew"><i>🚣</i><i>🚣</i></span><span class="mdbhull"></span><b class="mdbhead">🐲</b></span></div><div class="mtip">左、右輪流划！（電腦可按 ← → 或 A D）</div><div class="mdbb"><button class="primary">⬅️ 左槳</button><button class="primary">右槳 ➡️</button></div></div>`;
    const river = area.querySelector('.mdbriver'), me = area.querySelector('.mdbme'), ghost = area.querySelector('.mdbghost'), tip = area.querySelector('.mtip');
    const marks = [...area.querySelectorAll('.mdbmark')], [bl, br] = area.querySelectorAll('.mdbb button');
    const pos = (m) => `calc(32% + ${((m - dist) * PX).toFixed(1)}px)`;
    const stroke = (s) => {
      const t = now();
      if (t < spinUntil) return; /* 打轉中划不動 */
      if (t - lastHit < GAP) { side = s; return; } /* 兩邊幾乎同時按只算一下，但記住最後是哪邊：兩手交替時偶爾太近，下一下才不會被當成同一邊打轉 */
      lastHit = t;
      if (s === side) {
        v *= 0.4; side = ''; spinUntil = t + 300; sfx('pay');
        tip.textContent = '🌀 同一邊連划兩下，船打轉了！';
        me.classList.remove('spin'); void me.offsetWidth; me.classList.add('spin');
        return;
      }
      side = s; v = Math.min(15, v + 1.1); tilt = -tilt;
      me.style.rotate = `${tilt * 4}deg`;
      tip.textContent = `⚡ ${v.toFixed(1)} 公尺／秒`;
    };
    bl.onpointerdown = (e) => { e.preventDefault(); stroke('L'); };
    br.onpointerdown = (e) => { e.preventDefault(); stroke('R'); };
    const key = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const s = k === 'arrowleft' || k === 'a' ? 'L' : k === 'arrowright' || k === 'd' ? 'R' : '';
      if (s) { e.preventDefault(); stroke(s); }
    };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => {
      const t = now(), el = Math.min(T, t - t0), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      dist += v * TAU * (1 - Math.exp(-dt / TAU)); v *= Math.exp(-dt / TAU); /* 照衰減積分：畫面快慢不同，划一樣的下數距離一樣 */
      const gd = ghostAt(el / 1000);
      river.style.backgroundPosition = `${(-dist * PX).toFixed(1)}px 0`;
      ghost.style.left = pos(gd);
      for (const mk of marks) mk.style.left = pos(+mk.dataset.m);
      hud(T - el, Math.floor(dist));
      if (t - t0 >= T) end(dist, dist > gd ? '🏁 贏過阿伯了！' : '時間到！');
    });
  },
  /* 冷知識快問快答：籤詩那個題庫洗牌出題，三選一；答對 +1、答錯 −1（最少 0）並把正確答案標出來看 0.9 秒。20 秒。
     題目順序用 Math.random 不用共用種子：同一台輪流玩時，後面的人才不會看前面的人答過同一題 */
  quick({ area, hud, tick, end, cleanup }) {
    const T = 20000, t0 = now(), qs = QUIZ.map((_, i) => i);
    for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [qs[i], qs[j]] = [qs[j], qs[i]]; }
    let n = 0, at = 0, lock = false, over = false, order = [0, 1, 2];
    area.innerHTML = `<div class="mqzw"><div class="mqzq"></div><div class="mqzb"><button></button><button></button><button></button></div><div class="mtip">點答案（電腦可按 1 2 3）</div></div>`;
    const qEl = area.querySelector('.mqzq'), bs = [...area.querySelectorAll('.mqzb button')], tip = area.querySelector('.mtip');
    const show = () => {
      if (over) return;
      if (at >= qs.length) { over = true; end(n, '🎉 題目全部答完了！'); return; }
      const z = QUIZ[qs[at]];
      order = [0, 1, 2];
      for (let i = 2; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      qEl.textContent = z.q;
      bs.forEach((b, i) => { b.textContent = `${i + 1}. ${z.a[order[i]]}`; b.className = ''; });
    };
    const pick = (i) => {
      if (lock || over || !bs[i]) return;
      const z = QUIZ[qs[at]], ok = order[i] === 0;
      n = Math.max(0, n + (ok ? 1 : -1));
      bs[i].className = ok ? 'hit' : 'bad';
      if (!ok) bs[order.indexOf(0)].className = 'hit';
      const add = ok ? quizLearn([qs[at]]) : 0, up = quizUnlocked(DICE_SKINS, add); /* 答對的題目收進生涯紀錄的冷知識圖鑑；剛好學滿門檻就恭喜解鎖骰子 */
      tip.textContent = ok ? (up.length ? `✅ 答對了！🎉 解鎖 ${up.map((d) => d.icon + d.name).join('、')}！` : add ? '✅ 答對了！📖 冷知識圖鑑 +1' : '✅ 答對了！') : `❌ 答案是「${z.a[0]}」`;
      lock = true; at++;
      setTimeout(() => { lock = false; show(); }, ok ? 350 : 900);
    };
    bs.forEach((b, i) => { b.onpointerdown = (e) => { e.preventDefault(); pick(i); }; });
    const key = (e) => { if (!e.repeat && /^[123]$/.test(e.key)) { e.preventDefault(); pick(+e.key - 1); } };
    document.addEventListener('keydown', key);
    cleanup(() => { over = true; document.removeEventListener('keydown', key); });
    show();
    tick(() => {
      const el = now() - t0;
      hud(T - el, n);
      if (el >= T && !over) { over = true; end(n, '時間到！'); }
    });
  },
  /* 打陀螺：陀螺一直轉、越轉越慢（轉越快掉越快，照指數衰減積分）；下面指針左右掃，掃到綠色按「抽！」補一鞭：
     正中間 +3、綠色 +2、黃色 +0.5、紅色 −1.5 還會晃一下；兩鞭至少隔 0.2 秒，亂按期望值是負的。
     每秒不到 0.6 圈陀螺就倒了、提早結束。12 秒，分數＝總共轉幾圈；指針越後面掃越快（一趟 1.5 秒 → 0.9 秒） */
  top({ area, hud, tick, end, cleanup }) {
    const T = 12000, t0 = now(), MAX = 12, K = 0.25, CD = 200;
    let s = 6, rot = 0, ang = 0, ph = 0, last = t0, lastHit = 0, shake = 0;
    area.innerHTML = `<div class="mtpw"><div class="mtpstage"><span class="mtpshadow"></span><span class="mtptoy"><span class="mtpknob"></span><span class="mtpcap"></span><span class="mtpbody"></span><span class="mtppeg"></span></span><b class="mtpfx"></b></div><div class="mtpspeed"><i></i></div><div class="mtpbar"><span class="mtpy"></span><span class="mtpg"></span><span class="mtpp"></span><b class="mtpm"></b></div><div class="mtip">指針走到綠色時按「抽！」（電腦可按空白鍵）</div><div class="mtpb"><button class="primary">🪢 抽！</button></div></div>`;
    const toy = area.querySelector('.mtptoy'), body = area.querySelector('.mtpbody'), fx = area.querySelector('.mtpfx'), gauge = area.querySelector('.mtpspeed i');
    const mark = area.querySelector('.mtpm'), tip = area.querySelector('.mtip'), btn = area.querySelector('.mtpb button');
    const pos = () => { const q = ph % 2; return q < 1 ? q : 2 - q; }; /* 0→1→0 來回掃 */
    const whip = () => {
      const t = now();
      if (t - lastHit < CD || s <= 0) return;
      lastHit = t;
      const d = Math.abs(pos() - 0.5);
      const [add, msg, good] = d < 0.04 ? [3, '💥 正中！轉超快', true] : d < 0.12 ? [2, '👍 好鞭！', true] : d < 0.25 ? [0.5, '還可以，再準一點', true] : [-1.5, '😵 抽歪了，陀螺晃了一下', false];
      s = Math.max(0, Math.min(MAX, s + add));
      if (!good) shake = 1;
      sfx(good ? 'tap' : 'pay');
      tip.textContent = msg;
      fx.textContent = good ? '💨' : '💫';
      fx.classList.remove('on'); void fx.offsetWidth; fx.classList.add('on');
    };
    btn.onpointerdown = (e) => { e.preventDefault(); whip(); };
    const key = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); whip(); } };
    document.addEventListener('keydown', key);
    cleanup(() => document.removeEventListener('keydown', key));
    tick(() => {
      const t = now(), el = Math.min(T, t - t0), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const s0 = s;
      s *= Math.exp(-K * dt); rot += (s0 - s) / K; /* 照衰減積分：畫面快慢不同，轉的圈數一樣 */
      ang = (ang + s * 45 * dt) % 45; /* 身上的條紋一圈 45px，看起來在轉 */
      ph += (dt * 2) / (1.5 - (0.6 * el) / T);
      shake = Math.max(0, shake - dt * 2.5);
      const wob = Math.max(0, 3 - s) * 6 + shake * 12; /* 慢下來就開始晃，抽歪也晃一下 */
      toy.style.rotate = `${(Math.sin(t / 90) * wob).toFixed(1)}deg`;
      body.style.backgroundPosition = `${(-ang).toFixed(1)}px 0`;
      gauge.style.width = `${((s / MAX) * 100).toFixed(1)}%`;
      mark.style.left = `${(pos() * 100).toFixed(1)}%`;
      hud(T - el, Math.floor(rot), true);
      if (s < 0.6) { toy.style.rotate = '75deg'; end(rot, '😵 陀螺倒了！'); return; }
      if (t - t0 >= T) end(rot, s >= 8 ? '🌪️ 轉得超穩！' : '時間到！');
    });
  },
  /* 扛神轎：神轎一直想往一邊倒（越歪倒越快、越後面越難扛），按住另一邊把它推回來；轎子越正走越快，歪超過 40 度就翻了。
     15 秒，算走了幾公尺。側風用共用種子，同一場大家遇到的風一樣。數值照模擬調過：反應 0.25 秒約 79 公尺、0.5 秒常翻 */
  sedan({ area, hud, tick, end, rand, cleanup }) {
    const T = 15000, t0 = now(), FALL = 40, OK = 20, P = 60, C = 1.5, V = 6, PX = 40;
    const wp = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
    let th = (rand() < 0.5 ? -1 : 1) * 3, om = 0, dist = 0, last = t0, keyDir = 0, padDir = 0, warned = false;
    area.innerHTML = `<div class="msdw"><div class="msdstage"><span class="msdroad"></span><span class="msdcar"><span class="msdroof"></span><span class="msdbox">🙏</span><span class="msdpole"></span></span><span class="msdppl">🧍🧍🧍</span></div><div class="msdbar"><span class="msdok"></span><b class="msdm"></b></div><div class="mtip">往右歪就按住「推左」、往左歪就按住「推右」（電腦按住 ← →）</div><div class="msdb"><button class="primary" data-d="-1">⬅️ 推左</button><button class="primary" data-d="1">推右 ➡️</button></div></div>`;
    const car = area.querySelector('.msdcar'), road = area.querySelector('.msdroad'), mark = area.querySelector('.msdm'), tip = area.querySelector('.mtip');
    area.querySelectorAll('.msdb button').forEach((b) => {
      const d = +b.dataset.d;
      b.onpointerdown = (e) => { e.preventDefault(); padDir = d; b.classList.add('on'); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = () => { if (padDir === d) padDir = 0; b.classList.remove('on'); };
    });
    const key = (e) => {
      const d = /^(ArrowLeft|a|A)$/.test(e.key) ? -1 : /^(ArrowRight|d|D)$/.test(e.key) ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      keyDir = e.type === 'keydown' ? d : keyDir === d ? 0 : keyDir;
    };
    document.addEventListener('keydown', key);
    document.addEventListener('keyup', key);
    cleanup(() => { document.removeEventListener('keydown', key); document.removeEventListener('keyup', key); });
    tick(() => {
      const t = now(), el = Math.min(T, t - t0), f = el / T, dt = Math.min(0.1, (t - last) / 1000), s = el / 1000;
      last = t;
      const push = keyDir || padDir, k = 1.2 + 1.8 * f;
      const wind = (6 + 14 * f) * (Math.sin(0.9 * s + wp[0]) + 0.6 * Math.sin(2.1 * s + wp[1]) + 0.3 * Math.sin(3.7 * s + wp[2]));
      for (let left = dt; left > 1e-6; left -= 0.02) { /* 分小步算：畫面卡一下也不會一次歪太多 */
        const h = Math.min(left, 0.02);
        om += (k * th + wind + push * P - C * om) * h; th += om * h;
        dist += V * Math.max(0, 1 - Math.abs(th) / OK) * h;
      }
      car.style.rotate = `${th.toFixed(1)}deg`;
      road.style.backgroundPosition = `${(-dist * PX).toFixed(1)}px 0`;
      mark.style.left = `${(50 + (Math.max(-FALL, Math.min(FALL, th)) / FALL) * 50).toFixed(1)}%`;
      const bad = Math.abs(th) > OK;
      if (bad !== warned) { warned = bad; tip.textContent = bad ? (th > 0 ? '⚠️ 往右歪了！按住「推左」' : '⚠️ 往左歪了！按住「推右」') : '👍 很穩，繼續走'; }
      hud(T - el, Math.floor(dist), true);
      if (Math.abs(th) > FALL) { car.style.rotate = `${th > 0 ? 75 : -75}deg`; sfx('pay'); end(Math.floor(dist), '😵 神轎歪倒了！'); return; }
      if (t - t0 >= T) end(Math.floor(dist), Math.abs(th) < 8 ? '🙏 扛得四平八穩！' : '時間到！');
    });
  },
  /* 第 310 輪：第 33 款「垃圾分類」：垃圾車來了！中間出現一樣垃圾，點對的桶子（1 一般垃圾、2 資源回收、3 廚餘）。
     對 +1、錯 −1（最低 0）還會說該丟哪；15 秒。垃圾順序用共用種子，同一場大家遇到的一樣；一輪丟完才重洗，不會連續出同一樣 */
  trash({ area, hud, tick, end, rand, cleanup }) {
    const T = 15000, t0 = now();
    let n = 0, deck = [], cur = null, lock = false, over = false;
    area.innerHTML = `<div class="mgbw"><div class="mgbitem"><span class="mgbicon"></span><b class="mgbname"></b></div><div class="mgbb">${TRASH_BINS.map((b, i) => `<button><span class="mgbbin">${b.split(' ')[0]}</span>${i + 1} ${b.split(' ')[1]}</button>`).join('')}</div><div class="mtip">點對的桶子（電腦可按 1 2 3）</div></div>`;
    const icon = area.querySelector('.mgbicon'), name = area.querySelector('.mgbname'), bs = [...area.querySelectorAll('.mgbb button')], tip = area.querySelector('.mtip');
    const next = () => {
      if (over) return;
      if (!deck.length) {
        deck = TRASH.map((_, i) => i);
        for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        if (cur != null && deck[deck.length - 1] === cur) deck.unshift(deck.pop());
      }
      cur = deck.pop();
      icon.textContent = TRASH[cur][0];
      name.textContent = TRASH[cur][1];
      bs.forEach((b) => { b.className = ''; });
    };
    const pick = (i) => {
      if (lock || over || cur == null || !bs[i]) return;
      const [, nm, bin, note] = TRASH[cur], ok = i === bin;
      n = Math.max(0, n + (ok ? 1 : -1));
      bs[i].className = ok ? 'hit' : 'bad';
      if (!ok) bs[bin].className = 'hit';
      sfx(ok ? 'tap' : 'pay');
      tip.textContent = ok ? (note ? `✅ 對！${note}` : '✅ 丟對了！') : `❌ ${nm}要丟「${TRASH_BINS[bin]}」${note ? `：${note}` : ''}`;
      lock = true;
      setTimeout(() => { lock = false; next(); }, ok ? 150 : 700);
    };
    bs.forEach((b, i) => { b.onpointerdown = (e) => { e.preventDefault(); pick(i); }; });
    const key = (e) => { if (!e.repeat && /^[123]$/.test(e.key)) { e.preventDefault(); pick(+e.key - 1); } };
    document.addEventListener('keydown', key);
    cleanup(() => { over = true; document.removeEventListener('keydown', key); });
    next();
    tick(() => {
      const el = now() - t0;
      hud(T - el, n);
      if (el >= T && !over) { over = true; end(n, n >= 16 ? '🚛 垃圾車都追不上你！' : '時間到！'); }
    });
  },

  // 第 325 輪：淨灘大作戰：沙灘上四個位置一直冒東西，點垃圾 +1、點到小動物 −1；放太久（1.6 秒）會被浪捲走換一樣
  beach({ area, hud, tick, end, rand, cleanup }) {
    const T = 15000, LIFE = 1600, t0 = now();
    let n = 0, over = false;
    area.innerHTML = '<div class="mbew"><div class="mbetip">點垃圾撿起來，別抓沙灘上的小動物！</div></div>';
    const wrap = area.querySelector('.mbew'), tip = area.querySelector('.mbetip');
    const junk = BEACH.filter((x) => !x[2]), life = BEACH.filter((x) => x[2]);
    const place = (s) => { /* 四個位置各佔沙灘的一格（2×2），在自己那格裡隨機，不會疊在一起 */
      s.it = rand() < 0.3 ? life[Math.floor(rand() * life.length)] : junk[Math.floor(rand() * junk.length)];
      s.born = now(); s.el.className = 'mbeit';
      s.el.innerHTML = `${s.it[0]}<small>${s.it[1]}</small>`;
      s.el.style.left = `${4 + (s.k % 2) * 48 + rand() * 30}%`; s.el.style.top = `${16 + Math.floor(s.k / 2) * 42 + rand() * 16}%`;
    };
    const slots = [0, 1, 2, 3].map((k) => {
      const s = { k, el: document.createElement('button'), born: 0, it: null, lock: false };
      s.el.onpointerdown = (e) => {
        e.preventDefault();
        if (over || s.lock || !s.it) return;
        const bad = s.it[2] === 1;
        n = Math.max(0, n + (bad ? -1 : 1)); hud(null, n); sfx(bad ? 'pay' : 'tap');
        tip.textContent = bad ? `❌ 那是${s.it[1]}，${s.it[3]}！` : `✅ 撿起${s.it[1]}`;
        s.el.className = `mbeit ${bad ? 'bad' : 'hit'}`; s.lock = true;
        setTimeout(() => { s.lock = false; if (!over) place(s); }, bad ? 450 : 120);
      };
      wrap.appendChild(s.el); place(s);
      return s;
    });
    cleanup(() => { over = true; });
    tick(() => {
      const t = now();
      for (const s of slots) if (!s.lock && t - s.born > LIFE) place(s);
      hud(T - (t - t0), n);
      if (t - t0 >= T && !over) { over = true; end(n, n >= 25 ? '🏖️ 沙灘亮晶晶，海龜可以安心上岸了！' : '時間到！'); }
    });
  },

  /* 第 358 輪：宅配分區：包裹上寫台灣的縣市或景點，點它屬於北部、中部、南部、東部（跟垃圾分類同一種玩法，換成認識台灣地理） */
  parcel({ area, hud, tick, end, rand, cleanup }) {
    const T = 15000, t0 = now();
    let n = 0, deck = [], cur = null, lock = false, over = false;
    area.innerHTML = `<div class="mpkw"><div class="mpkitem"><span class="mpkicon">📦</span><b class="mpkname"></b></div><div class="mpkb">${PARCEL_ZONES.map((z, i) => `<button><span class="mpkzone">${z.split(' ')[0]}</span>${z.split(' ')[1]}<small> ${i + 1}</small></button>`).join('')}</div><div class="mtip">包裹要送去哪一區？</div></div>`;
    const name = area.querySelector('.mpkname'), bs = [...area.querySelectorAll('.mpkb button')], tip = area.querySelector('.mtip');
    const next = () => {
      if (over) return;
      if (!deck.length) {
        deck = PARCEL.map((_, i) => i);
        for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        if (cur != null && deck[deck.length - 1] === cur) deck.unshift(deck.pop());
      }
      cur = deck.pop();
      name.textContent = PARCEL[cur][0];
      bs.forEach((b) => { b.className = ''; });
    };
    const pick = (i) => {
      if (lock || over || cur == null || !bs[i]) return;
      const [nm, z, note] = PARCEL[cur], ok = i === z;
      n = Math.max(0, n + (ok ? 1 : -1));
      bs[i].className = ok ? 'hit' : 'bad';
      if (!ok) bs[z].className = 'hit';
      sfx(ok ? 'tap' : 'pay');
      tip.textContent = ok ? `✅ 送到${PARCEL_ZONES[z].split(' ')[1]}！${note}` : `❌ ${nm}在${PARCEL_ZONES[z].split(' ')[1]}：${note}`;
      lock = true;
      setTimeout(() => { lock = false; next(); }, ok ? 150 : 800);
    };
    bs.forEach((b, i) => { b.onpointerdown = (e) => { e.preventDefault(); pick(i); }; });
    const key = (e) => { if (!e.repeat && /^[1-4]$/.test(e.key)) { e.preventDefault(); pick(+e.key - 1); } };
    document.addEventListener('keydown', key);
    cleanup(() => { over = true; document.removeEventListener('keydown', key); });
    next();
    tick(() => {
      const el = now() - t0;
      hud(T - el, n);
      if (el >= T && !over) { over = true; end(n, n >= 15 ? '🚚 全台灣的包裹都準時送到！' : '時間到！'); }
    });
  },

  /* 第 384 輪：冬至湯圓店：客人點幾顆紅、白（後面還有芝麻）湯圓，按按鈕舀進碗裡；剛好就出餐 +1，多舀一顆湯就灑了 −1、這碗重舀（亂按拿不到分） */
  tangyuan({ area, hud, tick, end, rand, cleanup }) {
    const T = TY.T, t0 = now(), CUS = ['👵', '👴', '👧', '🧑', '👩', '🧒'], TIPS = ['冬至吃湯圓，又長一歲', '紅白小湯圓叫「圓仔」', '湯圓浮起來就熟了', '冬至是白天最短的一天'];
    let n = 0, k = 0, order = null, bowl = [0, 0, 0], lock = false, over = false;
    const ball = (i) => `<i class="mtyb ${TY.KINDS[i][1]}"></i>`;
    area.innerHTML = `<div class="mtyarea"><div class="mtycus"></div><div class="mtyorder"></div><div class="mtybowl"></div><div class="mtybtns">${TY.KINDS.map((x, i) => `<button>${ball(i)}${x[0]}<small> ${i + 1}</small></button>`).join('')}</div><div class="mtip">照客人點的舀，多一顆湯就灑了！</div></div>`;
    const cus = area.querySelector('.mtycus'), ord = area.querySelector('.mtyorder'), bw = area.querySelector('.mtybowl'), bs = [...area.querySelectorAll('.mtybtns button')], tip = area.querySelector('.mtip');
    const draw = () => { bw.innerHTML = `🥣${bowl.map((c, i) => ball(i).repeat(c)).join('')}`; };
    const next = () => {
      order = tyOrder(rand, k); bowl = [0, 0, 0];
      cus.textContent = `${CUS[k % CUS.length]} 第 ${k + 1} 位客人要：`;
      ord.innerHTML = order.map((c, i) => (c ? `<span>${ball(i)}×${c}</span>` : '')).join('');
      draw();
    };
    const scoop = (i) => {
      if (lock || over || !order || !bs[i]) return;
      const r = tyScoop(order, bowl, i);
      draw();
      if (r === 'more') { sfx('step'); return; }
      lock = true;
      if (r === 'done') {
        n++; hud(null, n); tip.textContent = `✅ 出餐！${TIPS[k % TIPS.length]}`; k++;
        setTimeout(() => { lock = false; if (!over) next(); }, 250);
      } else {
        n = Math.max(0, n - 1); hud(null, n); tip.textContent = `❌ ${TY.KINDS[i][0]}多舀了一顆，湯灑了！這碗重舀`; bw.className = 'mtybowl bad';
        setTimeout(() => { lock = false; bw.className = 'mtybowl'; if (!over) { bowl = [0, 0, 0]; draw(); } }, 600);
      }
    };
    bs.forEach((b, i) => { b.onpointerdown = (e) => { e.preventDefault(); scoop(i); }; });
    const key = (e) => { if (!e.repeat && /^[1-3]$/.test(e.key)) { e.preventDefault(); scoop(+e.key - 1); } };
    document.addEventListener('keydown', key);
    cleanup(() => { over = true; document.removeEventListener('keydown', key); });
    next();
    tick(() => {
      const el = now() - t0;
      hud(T - el, n);
      if (el >= T && !over) { over = true; end(n, n >= 12 ? '🥣 湯圓店大排長龍，冬至生意做翻了！' : '時間到！'); }
    });
  },
};

export function playMini(root, id, seed, who, opts = {}) { /* opts.back：練習模式開始前多一顆「↩️ 換一款」（第 313 輪） */
  const m = MINIS[id];
  let alive = true, loop = 0, finish;
  const timers = [], cleanups = [];
  const done = new Promise((r) => { finish = r; });
  const later = (fn, ms) => timers.push(setTimeout(() => { if (alive) fn(); }, ms));
  const stopLoop = () => { clearInterval(loop); loop = 0; cleanups.splice(0).forEach((fn) => fn()); };
  const close = (score) => {
    if (!alive) return;
    alive = false;
    stopLoop();
    timers.forEach(clearTimeout);
    root.classList.add('hidden');
    root.innerHTML = '';
    finish(score);
  };

  root.innerHTML = `<div class="mbox">
    <h2>${m.icon} 小遊戲：${m.name}</h2>
    <div class="mwho">${who}</div>
    <div class="mdesc">${m.desc}</div>
    <div class="mbar"><span class="mtime"></span><span class="mscore"></span></div>
    <div class="marea"><button class="primary mgo">開始！</button>${opts.back ? '<button class="mback" style="margin-left:8px">↩️ 換一款</button>' : ''}</div>
  </div>`;
  root.classList.remove('hidden');
  const area = root.querySelector('.marea'), timeEl = root.querySelector('.mtime'), scoreEl = root.querySelector('.mscore');
  let shownScore = 0;
  const hud = (left, score, quiet) => { /* quiet：分數一直跳的遊戲（打陀螺的圈數）不要每跳一次就嗶 */
    if (left != null) timeEl.textContent = `⏳ ${Math.max(0, left / 1000).toFixed(1)} 秒`;
    if (score != null) {
      if (score !== shownScore && !quiet) sfx(score > shownScore ? 'tap' : 'pay'); // 得分「嗶」、被扣分「咚」
      shownScore = score;
      scoreEl.textContent = `${score} ${m.unit}`;
    }
  };
  const end = (score, note) => { // 玩完：秀一下分數再交出去
    if (!loop) return;
    stopLoop();
    score = Math.max(0, Math.min(m.max, Math.round(score)));
    sfx('good');
    area.innerHTML = `<div class="mend"><div>${note}</div><b>${score}</b><small>${m.unit}</small></div>`;
    later(() => close(score), 1500);
  };
  const start = () => {
    area.innerHTML = '';
    hud(null, id === 'stop' ? null : 0);
    // 用 setInterval 不用 requestAnimationFrame：分頁被蓋住時 rAF 會停，遊戲就卡住交不出分數
    const tick = (fn) => { loop = setInterval(() => { if (alive && loop) fn(); }, 16); };
    GAMES[id]({ area, hud, tick, end, rand: rng(seed), cleanup: (fn) => cleanups.push(fn) });
  };
  const count = (k) => {
    if (!k) return start();
    area.innerHTML = `<div class="mcount">${k}</div>`;
    sfx('step');
    later(() => count(k - 1), 600);
  };
  root.querySelector('.mgo').onclick = () => count(3);
  { const bk = root.querySelector('.mback'); if (bk) bk.onclick = () => close(null); } /* 點錯了：不玩，回練習清單 */
  return { done, cancel: () => close(null) };
}

// 結果榜：顯示 ms 毫秒，點一下可以提早關掉
export function showMiniResult(root, e, { names, prize, poor, ms }) {
  const medal = ['🥇', '🥈', '🥉', '4️⃣'], m = MINIS[e.game];
  // 破產幽靈拿不到獎金、也不會被貧窮神纏
  const alive = e.rank.filter((r) => !r.ghost), win = alive.length ? alive[0].p : -1, lastP = alive.length ? alive[alive.length - 1].p : -1;
  return new Promise((resolve) => {
    let closed = false;
    const close = () => { if (closed) return; closed = true; clearTimeout(timer); root.classList.add('hidden'); root.innerHTML = ''; resolve(); };
    const timer = setTimeout(close, ms);
    root.innerHTML = `<div class="mbox"><h2>${m.icon} ${m.name}｜結果</h2>
      <ol class="mrank">${e.rank.map((r, i) => `<li><span>${medal[i]}</span><b>${r.ghost ? '👻' : ''}${names(r.p)}</b><span>${Number(r.score) || 0} ${m.unit}</span>
        <em>${r.ghost ? (i === 0 ? '復活或作祟！' : '幽靈') : r.p === win ? `＋$${prize}` : poor && r.p === lastP ? '👻 貧窮神' : ''}</em></li>`).join('')}</ol>
      <div class="mtip">點一下繼續</div></div>`;
    root.classList.remove('hidden');
    root.onclick = close;
  });
}
