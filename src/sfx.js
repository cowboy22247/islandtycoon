// 音效：全部用瀏覽器內建的 Web Audio 現場合成，沒有任何音檔。
// 用法：sfxEvent(e) 丟引擎事件進來就會挑對應的聲音；sfx('win') 直接放；setMuted(true) 靜音（會記在這台裝置）。
// 瀏覽器規定要使用者先點過畫面才能出聲，所以第一次出聲前都是安靜的，不會報錯。
import { GODS } from './data.js?v=422';

const KEY = 'islandtycoon.mute';
let ctx = null, muted = false, last = {};
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

export const isMuted = () => muted;
export function setMuted(v) {
  muted = !!v;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch {}
}

function audio() {
  if (muted) return null;
  try {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx.state === 'running' ? ctx : null;
  } catch { return null; }
}

// 一個音：頻率（可滑到 to）、長度、波形、音量、延後幾秒開始
function tone(c, f, dur, { type = 'sine', vol = 0.12, at = 0, to = null } = {}) {
  const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
// 一小段雜訊（骰子、拆房子）
function noise(c, dur, { vol = 0.1, at = 0, freq = 1800 } = {}) {
  const t = c.currentTime + at, n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
}
const seq = (c, notes, step, opt = {}) => notes.forEach((f, i) => tone(c, f, step * 1.6, { ...opt, at: i * step }));

const SOUNDS = {
  dice: (c) => { for (let i = 0; i < 4; i++) noise(c, 0.05, { at: i * 0.07, freq: 2200 + i * 300 }); },
  step: (c) => tone(c, 520, 0.06, { type: 'triangle', vol: 0.05 }),
  siren: (c) => { for (let i = 0; i < 2; i++) { tone(c, 660, 0.17, { type: 'sawtooth', vol: 0.04, to: 1180, at: i * 0.34 }); tone(c, 1180, 0.17, { type: 'sawtooth', vol: 0.04, to: 660, at: i * 0.34 + 0.17 }); } }, /* 第 282 輪：懸賞第一名，警笛嗚伊嗚伊 */
  shutter: (c) => { noise(c, 0.03, { freq: 3200, vol: 0.14 }); noise(c, 0.05, { at: 0.08, freq: 1900, vol: 0.11 }); }, /* 第 280 輪：相機快門喀嚓 */
  coin: (c) => { tone(c, 988, 0.08, { type: 'square', vol: 0.06 }); tone(c, 1319, 0.22, { type: 'square', vol: 0.06, at: 0.07 }); },
  pay: (c) => tone(c, 330, 0.18, { type: 'triangle', to: 196 }),
  buy: (c) => seq(c, [523, 659, 784], 0.07, { type: 'triangle' }),
  build: (c) => { noise(c, 0.08, { freq: 900 }); tone(c, 392, 0.1, { type: 'square', vol: 0.05, at: 0.08 }); tone(c, 587, 0.16, { type: 'square', vol: 0.05, at: 0.16 }); },
  sell: (c) => { noise(c, 0.18, { freq: 500, vol: 0.14 }); tone(c, 220, 0.2, { to: 110, type: 'sawtooth', vol: 0.05 }); },
  card: (c) => tone(c, 700, 0.12, { to: 1400, type: 'triangle', vol: 0.08 }),
  bad: (c) => seq(c, [392, 311, 233], 0.11, { type: 'sawtooth', vol: 0.05 }),
  good: (c) => seq(c, [523, 659, 784, 1047], 0.08, { type: 'triangle', vol: 0.09 }),
  news: (c) => seq(c, [880, 880, 1175], 0.09, { type: 'square', vol: 0.04 }),
  mini: (c) => seq(c, [659, 784, 659, 784, 1047], 0.09, { type: 'square', vol: 0.05 }),
  win: (c) => seq(c, [523, 659, 784, 1047, 784, 1047, 1319], 0.12, { type: 'triangle', vol: 0.11 }),
  tap: (c) => tone(c, 880, 0.04, { type: 'square', vol: 0.03 }),
  pin: (c) => tone(c, 1900 + Math.random() * 900, 0.035, { type: 'triangle', vol: 0.035 }), /* 第 277 輪：彈珠撞釘子 */
  jiao: (c) => { /* 第 275 輪：筊杯落地，木頭喀喀兩聲 */
    noise(c, 0.035, { freq: 1500, vol: 0.16 }); tone(c, 300, 0.06, { type: 'triangle', vol: 0.06 });
    noise(c, 0.03, { at: 0.07, freq: 1150, vol: 0.12 }); tone(c, 240, 0.05, { type: 'triangle', vol: 0.05, at: 0.07 });
  },
  pao: (c) => { /* 第 274 輪：大樓開幕放鞭炮，一串劈哩啪啦（約 0.9 秒） */
    SOUNDS.build(c);
    let at = 0.18;
    for (let i = 0; i < 18; i++) {
      noise(c, 0.03, { at, freq: 2200 + Math.random() * 2600, vol: 0.12 + Math.random() * 0.08 });
      if (i % 5 === 4) tone(c, 140, 0.05, { type: 'square', vol: 0.05, at });
      at += 0.03 + Math.random() * 0.035;
    }
  },
};

// 同一種聲音 60 毫秒內不重複放（一次發很多錢時才不會疊成噪音）
export function sfx(name) {
  const c = audio();
  if (!c || !SOUNDS[name]) return;
  const now = performance.now();
  if (now - (last[name] || 0) < 60) return;
  last[name] = now;
  try { SOUNDS[name](c); } catch { /* 出不了聲就算了，不能影響遊戲 */ }
}

// 引擎事件 → 聲音
const MAP = {
  dice: 'dice', money: 'coin', pay: 'pay', buy: 'buy', build: 'build', sell: 'sell', use: 'card', gain: 'card',
  jail: 'bad', bankrupt: 'bad', poor: 'bad', poorAct: 'bad', blocked: 'tap', news: 'news', arrive: 'good',
  mini: 'mini', miniEnd: 'good', quest: 'win', setDone: 'good', over: 'win', lotto: null, game: null, god: null, free: 'good', charm: 'good',
};
export function sfxEvent(e) {
  let name = MAP[e.t];
  if (e.t === 'lotto' || e.t === 'game') name = e.win ? 'good' : 'bad';
  else if (e.t === 'quiz') name = e.ok ? 'good' : 'bad';
  else if (e.t === 'build' && e.level >= 3) name = 'pao'; /* 蓋到大樓：放鞭炮 */
  else if (e.t === 'god') name = GODS[e.id] && !GODS[e.id].good ? 'bad' : 'good';
  if (name) sfx(name);
}

// ───────── 背景音樂 ─────────
// 現場合成的輕快小曲（五聲音階，聽起來有點夜市廟會的味道），一小節一小節排程播放。預設關，開關記在這台裝置。
// 音效靜音時音樂也不會響；分頁被蓋住時瀏覽器會自己暫停計時，不會累積一堆音。
const MUSIC_KEY = 'islandtycoon.music';
let musicOn = false, musicTimer = 0, bar = 0;
try { musicOn = localStorage.getItem(MUSIC_KEY) === '1'; } catch {}
export const isMusicOn = () => musicOn;
// 每小節 8 拍：旋律（0＝休息）和低音。C 大調五聲音階：C D E G A
const N = { C4: 262, D4: 294, E4: 330, G4: 392, A4: 440, C5: 523, D5: 587, E5: 659, G3: 196, A3: 220, C3: 131, F3: 175 };
const SONG = [
  { mel: ['E5', 'D5', 'C5', 'D5', 'E5', 0, 'E5', 0], bass: ['C3', 'G3'] },
  { mel: ['D5', 'C5', 'A4', 'C5', 'D5', 0, 'D5', 0], bass: ['A3', 'E4'] },
  { mel: ['C5', 'A4', 'G4', 'A4', 'C5', 'D5', 'E5', 0], bass: ['F3', 'C4'] },
  { mel: ['D5', 0, 'C5', 'A4', 'G4', 0, 0, 0], bass: ['G3', 'D4'] },
];
const BEAT = 0.24; // 一拍幾秒
function playBar() {
  const c = audio();
  if (!c || !musicOn) return;
  const b = SONG[bar % SONG.length];
  bar++;
  b.mel.forEach((n, i) => { if (n) tone(c, N[n], BEAT * 0.9, { type: 'triangle', vol: 0.035, at: i * BEAT }); });
  b.bass.forEach((n, i) => tone(c, N[n], BEAT * 3.6, { type: 'sine', vol: 0.045, at: i * BEAT * 4 }));
  if (bar % 2 === 0) for (let i = 0; i < 8; i += 2) tone(c, 1800, 0.03, { type: 'square', vol: 0.008, at: i * BEAT + BEAT }); // 輕輕的拍子
}
function loop() {
  clearTimeout(musicTimer);
  if (!musicOn) return;
  playBar();
  musicTimer = setTimeout(loop, BEAT * 8 * 1000);
}
export function setMusic(v) {
  musicOn = !!v;
  try { localStorage.setItem(MUSIC_KEY, musicOn ? '1' : '0'); } catch {}
  if (musicOn) loop(); else clearTimeout(musicTimer);
}
// 頁面一開就想接著放（上次開著的話），但瀏覽器要等使用者點過畫面才會出聲：第一次點擊時再開始
export function musicResume() { if (musicOn && !musicTimer) loop(); }
// 切到別的分頁就停，切回來再接著放（瀏覽器只會放慢背景分頁的計時，不會幫我們停）
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(musicTimer); musicTimer = 0; } else if (musicOn) loop();
  });
}
