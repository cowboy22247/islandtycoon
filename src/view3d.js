// 3D 棋盤畫面：迷你模型風。只負責「畫」和「演」，規則全在 engine.js。
// createView(stage, { onPick }) → { reset(state), sync(state), play(events), select(sq), setSpeed(n) }
import { BOARD, GROUPS, CHARACTERS, CONFIG, ITEMS, GODS, NEWS, STOCKS, RING, FORK, QUIZ, MEET_LINES, MEET_TEAM, MEET_TEAMS, RENT_LINES, RENT_LINE_MIN, HOME_LINES } from './data.js?v=422';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeChar } from './chars.js?v=422';
import { addOutline, createParticles, createPost } from './fx.js?v=422';
import { sfxEvent, sfx } from './sfx.js?v=422';

const SIDE = RING / 4, S = SIDE + 1; // 每邊幾步、每邊幾格（含兩個角）
const L = 2.7 + (SIDE - 1), H = L / 2, PLOT = 0.9;
const K = L / 9.7; // 棋盤比最早的 32 格版大多少，裝飾和鏡頭跟著放大
const XMAS = typeof location !== 'undefined' && (new Date().getMonth() === 11 || /[?&]season=xmas/.test(location.search)); /* 12 月：聖誕樹、角色戴聖誕帽 */
function santaHat() { /* 紅色尖帽＋白毛邊＋白毛球，帽尖往旁邊歪 */
  const h = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.7 }), white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.135, 0.3, 18), red); cone.position.y = 0.15; cone.castShadow = true;
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.04, 8, 22), white); brim.rotation.x = Math.PI / 2;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), white); ball.position.y = 0.3;
  h.add(cone, brim, ball); h.rotation.z = -0.32; h.rotation.x = -0.12;
  return h;
}
const INK = 0x4a3b33;
// 新聞快報時從天上掉東西：紅包雨掉紅包、普發現金和年終獎金掉金幣
const NEWS_SKY = { twins: { kind: 'star', n: 28, size: 2.2, up: -1.2, sound: 'good' }, rain: { kind: 'bit', color: 0xe53935, n: 44, size: 3 }, santa: { kind: 'star', n: 40, size: 2.4, up: -1.2, sound: 'good' }, cash: { kind: 'coin', n: 34, size: 2.2 }, bonus: { kind: 'coin', n: 26, size: 2.2 },
  storm: { kind: 'bit', color: 0x2f6fd0, n: 90, size: 2.4, up: -5, gap: 0.016, sound: 'pay' } }; /* 颱風過境：藍色雨滴落得快又密（淺藍在草地上看不到） */

export function cellPos(i) {
  if (i <= SIDE) return [S, S - i];
  if (i <= SIDE * 2) return [S - (i - SIDE), 1];
  if (i <= SIDE * 3) return [1, 1 + (i - SIDE * 2)];
  return [1 + (i - SIDE * 3), S];
}
const lane = (k) => (k === 1 ? -H + 0.675 : k === S ? H - 0.675 : -H + 1.35 + (k - 2) + 0.5);
const ROAD_X = () => lane(cellPos(FORK.at)[1]); // 山路在哪一列
function tileInfo(i) {
  if (i >= RING) { // 山路：從岔路口那一列直直穿過島中央，建築放右邊
    const n = BOARD.length - RING;
    const t = { x: ROAD_X(), z: (H - 1.35) - (i - RING + 0.5) * ((L - 2.7) / n), w: 1, d: 1 };
    t.plot = [t.x + 0.5 + PLOT / 2, i === RING ? t.z - 0.75 : t.z]; // 第一格往上挪，不然會壓到下排格子的空地
    return t;
  }
  const [r, c] = cellPos(i);
  const t = { x: lane(c), z: lane(r), w: c === 1 || c === S ? 1.35 : 1, d: r === 1 || r === S ? 1.35 : 1 };
  // 建築放在不會擋到自己那格的一側：上下排往遠處放，左右排往外放
  if (c === 1) t.plot = [t.x - t.w / 2 - PLOT / 2, t.z];
  else if (c === S) t.plot = [t.x + t.w / 2 + PLOT / 2, t.z];
  else t.plot = [t.x, t.z - t.d / 2 - PLOT / 2];
  return t;
}
const TILES = BOARD.map((_, i) => tileInfo(i));
const TOKEN_SCALE = 1.45;
const DICE_X = 3; // 骰子放在山路右邊的草地上
const SLOT = [[-0.24, 0.22], [0.24, 0.22], [-0.24, -0.12], [0.24, -0.12]]; // 每位玩家在格子裡的固定站位

const easeOut = (t) => 1 - (1 - t) ** 3;
const easeBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const FONT = '"Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif';

function tileTexture(i) {
  const s = BOARD[i], t = TILES[i];
  return canvasTex(Math.round(t.w * 256), Math.round(t.d * 256), (x, w, h) => {
    const corner = i < RING && i % SIDE === 0;
    x.fillStyle = corner ? '#ffe2b0' : s.type === 'prop' ? '#fffaf0' : '#fff0c9';
    x.fillRect(0, 0, w, h);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#3b2f2a';
    const icon = { start: '🚩', jail: '🌀', shop: '🏪', gotojail: '⚠️', station: '🚉', bank: '🏦', lotto: '🎟️', game: '🎪', temple: '⛩️', card: s.deck === 'fortune' ? '🎋' : '🧧' }[s.type];
    // 字盡量大：先用上限字級，太寬才縮到剛好塞進格子
    const fit = (text, weight, maxPx, y) => {
      let px = Math.round(maxPx);
      x.font = `${weight} ${px}px ${FONT}`;
      const tw = x.measureText(text).width, room = w * 0.94;
      if (tw > room) { px = Math.floor(px * room / tw); x.font = `${weight} ${px}px ${FONT}`; }
      x.fillText(text, w / 2, y);
    };
    // 四個字以上的名字拆成兩行，每行才夠大
    const two = !corner && s.name.length >= 4;
    const cut = Math.ceil(s.name.length / 2);
    const name = (px, y, gap) => {
      if (!two) return fit(s.name, 900, px, y);
      fit(s.name.slice(0, cut), 900, px, y - gap / 2);
      fit(s.name.slice(cut), 900, px, y + gap / 2);
    };
    if (!corner && w > h * 1.15) { // 左右兩排的格子是橫的：名字排一行最大
      let top = 0;
      if (s.type === 'prop') { x.fillStyle = GROUPS[s.group].color; x.fillRect(0, 0, w, h * 0.14); top = h * 0.14; }
      const room = h - top, label = s.type === 'prop' || s.name.length >= 4 ? s.name : `${icon} ${s.name}`; // 名字長就不放圖示，把寬度留給字
      x.fillStyle = '#3b2f2a';
      if (s.price) {
        fit(label, 900, room * 0.46, top + room * 0.33);
        x.fillStyle = '#6b5a4a'; fit(`$${s.price}`, 800, room * 0.34, top + room * 0.78);
      } else fit(label, 900, room * 0.5, top + room * 0.52);
    } else if (s.type === 'prop') {
      x.fillStyle = GROUPS[s.group].color; x.fillRect(0, 0, w, h * 0.14);
      x.fillStyle = '#3b2f2a';
      if (two) name(h * 0.24, h * 0.44, h * 0.25); else name(h * 0.3, h * 0.43);
      x.fillStyle = '#6b5a4a'; fit(`$${s.price}`, 800, h * (two ? 0.18 : 0.22), h * (two ? 0.84 : 0.77));
    } else if (two) {
      x.font = `${Math.round(h * 0.18)}px ${FONT}`;
      x.fillText(icon, w / 2, h * 0.14);
      if (s.price) name(h * 0.22, h * 0.48, h * 0.23); else name(h * 0.26, h * 0.6, h * 0.28);
      if (s.price) { x.fillStyle = '#6b5a4a'; fit(`$${s.price}`, 800, h * 0.16, h * 0.86); }
    } else {
      x.font = `${Math.round(h * (corner ? 0.3 : 0.26))}px ${FONT}`;
      x.fillText(icon, w / 2, h * 0.24);
      fit(s.name, 900, h * (s.price ? 0.24 : 0.28), h * (s.price ? 0.56 : 0.64));
      if (s.price) { x.fillStyle = '#6b5a4a'; fit(`$${s.price}`, 800, h * 0.18, h * 0.84); }
    }
  });
}

/* 骰子造型（練習星星解鎖，清單在 data.js 的 DICE_SKINS）：底色、點的顏色、西瓜皮框、西瓜籽形狀的點、珍珠亮點、金屬、霓虹發光 */
const SKIN_LOOK = {
  classic: { bg: '#fffdf6', pip: '#3b2f2a', one: '#e8553d', edge: 0x3b2a22 },
  melon: { bg: '#e8443a', pip: '#1d1410', one: '#1d1410', rind: true, seed: true, edge: 0x1f6b2c },
  boba: { bg: '#d9b38c', pip: '#3a2418', one: '#3a2418', shine: true, edge: 0x5a3a22 },
  gold: { bg: '#f2c94c', pip: '#5a3d0a', one: '#c0392b', metal: true, edge: 0x7a5410 },
  shihu: { bg: '#d4a868', pip: '#2b1d10', one: '#2b1d10', spots: true, edge: 0x5a3c1e },
  eco: { bg: '#3fae6a', pip: '#ffffff', one: '#ffe066', shine: true, edge: 0x1b5e36 }, /* 第 312 輪：環保骰（綠底白點） */
  turtle: { bg: '#2b8fbf', pip: '#ffffff', one: '#8fd46a', shine: true, edge: 0x5b6b2e }, /* 第 326 輪：海龜骰（海水藍底、白點、一點是海龜綠，邊框是龜殼色） */
  beach: { bg: '#f3dfb0', pip: '#2b7fa8', one: '#ff7a59', shine: true, edge: 0xc9a46a }, /* 第 339 輪：淨灘骰（沙灘色底、海藍點、一點是珊瑚橘，邊框是乾沙色） */
  tour: { bg: '#1f8a70', pip: '#ffffff', one: '#ffd23f', shine: true, edge: 0x14594a }, /* 第 366 輪：環島骰（自行車道綠底、白點、一點是太陽黃） */
  tangyuan: { bg: '#b8763c', pip: ['#ff9bb5', '#fff8ee'], one: '#2b2220', shine: true, edge: 0x7a4a22 }, /* 第 386 輪：湯圓骰（黑糖薑湯色底、紅白湯圓輪流當點數、一點是芝麻湯圓，都有亮點像圓圓的湯圓） */
  deer: { bg: '#b8733a', pip: '#3a2210', one: '#3a2210', spots: '#fff1d6', shine: true, edge: 0x6b3f1c }, /* 第 356 輪：梅花鹿骰（鹿皮棕底、奶白色梅花斑點、深棕點數） */
  scholar: { bg: '#1f4e8c', pip: '#ffffff', one: '#f6c445', edge: 0x9fd3ff },
  champ: { bg: '#b3261e', pip: '#f6c445', one: '#fff3b0', shine: true, edge: 0xf6c445 },
  pine: { bg: '#f7c531', pip: '#4a2c06', one: '#2e8b3e', pine: true, shine: true, edge: 0x2e7d32 }, /* 第 290 輪：鳳梨皮的菱形格紋，一點是綠色的葉子色 */
  neon: { bg: '#1d1b3a', pip: ['#ff4fa3', '#4fd1ff', '#ffe14f', '#7dff6a', '#ff9f43', '#b98cff'], one: '#ff4fa3', glow: true, edge: 0xff4fa3 },
};
function pipTexture(n, skin = 'classic') {
  const k = SKIN_LOOK[skin] || SKIN_LOOK.classic;
  return canvasTex(128, 128, (x) => {
    x.fillStyle = k.bg; x.fillRect(0, 0, 128, 128);
    if (k.metal) { const g = x.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, '#fff3b0'); g.addColorStop(0.5, '#f2c94c'); g.addColorStop(1, '#c99a1e'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
    if (k.spots) { x.fillStyle = typeof k.spots === 'string' ? k.spots : '#9a6a38'; for (const [sx, sy, sr] of [[14, 64, 5], [64, 14, 5], [114, 64, 5], [64, 114, 5], [47, 47, 3.5], [81, 81, 3.5], [47, 81, 3.5], [81, 47, 3.5], [14, 14, 4], [114, 114, 4], [114, 14, 4], [14, 114, 4]]) { x.beginPath(); x.ellipse(sx, sy, sr * 1.3, sr, 0.6, 0, 7); x.fill(); } } /* 石虎斑點：避開點數的位置 */
    if (k.pine) { x.strokeStyle = '#c98a12'; x.lineWidth = 3; for (let i = -128; i < 256; i += 26) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.stroke(); x.beginPath(); x.moveTo(i + 128, 0); x.lineTo(i, 128); x.stroke(); } }
    if (k.rind) { x.lineWidth = 12; x.strokeStyle = '#2e8b3e'; x.strokeRect(6, 6, 116, 116); x.lineWidth = 5; x.strokeStyle = '#d7efb0'; x.strokeRect(14, 14, 100, 100); }
    const P = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]],
      5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] }[n];
    P.forEach(([cx, cy], i) => {
      const X = 30 + cx * 34, Y = 30 + cy * 34, r = n === 1 ? 17 : 12;
      x.fillStyle = n === 1 ? k.one : Array.isArray(k.pip) ? k.pip[i % k.pip.length] : k.pip;
      x.beginPath();
      if (k.seed) x.ellipse(X, Y, r * 0.62, r, 0.5, 0, 7); else x.arc(X, Y, r, 0, 7);
      x.fill();
      if (k.shine || k.seed) { x.fillStyle = '#ffffffaa'; x.beginPath(); x.arc(X - r * 0.25, Y - r * 0.35, r * 0.22, 0, 7); x.fill(); }
    });
  });
}
// 骰子六面：+x,-x,+y,-y,+z,-z 分別是 1,6,2,5,3,4；這是讓指定點數朝上的旋轉
const DIE_FACES = [1, 6, 2, 5, 3, 4];
function dieMaterials(skin) {
  const k = SKIN_LOOK[skin] || SKIN_LOOK.classic;
  return DIE_FACES.map((n) => {
    const map = pipTexture(n, skin);
    return new THREE.MeshStandardMaterial({ map, roughness: k.metal ? 0.3 : 0.5, metalness: k.metal ? 0.3 : 0, ...(k.glow ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.55 } : {}) });
  });
}
const DIE_ROT = { 1: [0, 0, Math.PI / 2], 6: [0, 0, -Math.PI / 2], 2: [0, 0, 0], 5: [Math.PI, 0, 0], 3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0] };

const lin = (color) => new THREE.Color(color); // 新版 three 會自己處理色彩空間
const std = (color, opt = {}) => new THREE.MeshStandardMaterial({ color: lin(color), roughness: 0.8, ...opt });
function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

function makeBuilding(level, color) {
  const g = new THREE.Group();
  const c = new THREE.Color(color);
  if (level === 1) { // 攤位
    g.add(box(0.5, 0.2, 0.3, std(0xe8c48a), 0, 0.1, 0));
    for (const s of [-1, 1]) g.add(box(0.03, 0.42, 0.03, std(0x8a6a4a), s * 0.25, 0.21, 0.14));
    const awn = box(0.62, 0.04, 0.44, std(c), 0, 0.44, 0.03); awn.rotation.x = 0.22; g.add(awn);
    g.add(box(0.1, 0.07, 0.1, std(0xff7043), -0.12, 0.235, 0.02));
    g.add(box(0.1, 0.07, 0.1, std(0xffd54f), 0.1, 0.235, 0.02));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), std(0xff5a3c, { emissive: 0xff5a3c, emissiveIntensity: 1.6 }));
    lamp.position.set(0.25, 0.36, 0.17); lamp.userData.noOutline = true; g.add(lamp);
  } else if (level === 2) { // 店面
    g.add(box(0.58, 0.46, 0.46, std(0xfff4dc), 0, 0.23, 0));
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.47, 0.26, 4), std(c));
    roof.rotation.y = Math.PI / 4; roof.position.y = 0.59; roof.castShadow = true; g.add(roof);
    g.add(box(0.13, 0.22, 0.02, std(0x8a5a3a), -0.13, 0.11, 0.235));
    g.add(box(0.18, 0.14, 0.02, std(0x9fd8ff), 0.12, 0.26, 0.235));
    g.add(box(0.6, 0.05, 0.1, std(c), 0, 0.4, 0.26));
    const glass = g.children[g.children.length - 2].material; glass.emissive = new THREE.Color(0xfff0b0); glass.emissiveIntensity = 0.9; glass.roughness = 0.2;
  } else if (level === 3) { // 大樓
    const win = canvasTex(64, 128, (x) => {
      x.fillStyle = `#${c.clone().lerp(new THREE.Color(0xffffff), 0.35).getHexString()}`; x.fillRect(0, 0, 64, 128);
      for (let r = 0; r < 6; r++) for (let k = 0; k < 3; k++) {
        x.fillStyle = (r * 3 + k) % 4 === 1 ? '#fff1a8' : '#cfeaff'; x.fillRect(8 + k * 18, 8 + r * 20, 12, 13);
      }
    });
    const glow = canvasTex(64, 128, (x) => { // 只有亮燈的窗戶會發光
      x.fillStyle = '#000'; x.fillRect(0, 0, 64, 128); x.fillStyle = '#ffe9a0';
      for (let r = 0; r < 6; r++) for (let k = 0; k < 3; k++) if ((r * 3 + k) % 4 === 1) x.fillRect(8 + k * 18, 8 + r * 20, 12, 13);
    });
    const wall = new THREE.MeshStandardMaterial({ map: win, roughness: 0.5, emissiveMap: glow, emissive: 0xffffff, emissiveIntensity: 2.2 });
    const cap = std(c);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 0.5), [wall, wall, cap, cap, wall, wall]);
    b.position.y = 0.5; b.castShadow = true; g.add(b);
    g.add(box(0.56, 0.06, 0.56, cap, 0, 1.03, 0));
    g.add(box(0.03, 0.26, 0.03, std(0x777777), 0.12, 1.19, -0.1));
    g.add(box(0.6, 0.05, 0.6, std(0xd8c7a8), 0, 0.025, 0));
  }
  return addOutline(g, 0.012, 0.09);
}

function makeTree(s = 1, kind = 0) {
  const g = new THREE.Group();
  g.add(box(0.07 * s, 0.22 * s, 0.07 * s, std(0x8a5a3a), 0, 0.11 * s, 0));
  const leaf = std(kind ? 0x74c267 : 0x5fae5a, { flatShading: true });
  if (kind) { // 圓圓的闊葉樹
    for (const [r, x, y, z] of [[0.2, 0, 0.36, 0], [0.14, 0.12, 0.3, 0.04], [0.13, -0.11, 0.32, -0.03], [0.12, 0.02, 0.5, 0]]) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 1), leaf);
      m.position.set(x * s, y * s, z * s); m.castShadow = true; g.add(m);
    }
  } else {
    for (const [r, y] of [[0.24, 0.32], [0.18, 0.5]]) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r * s, 0.3 * s, 7), leaf);
      m.position.y = y * s; m.castShadow = true; g.add(m);
    }
  }
  return addOutline(g, 0.012, 0.12);
}

function makeXmasTree() { /* 12 月彩蛋：聖誕樹（三層綠錐＋發光金星＋彩球） */
  const g = new THREE.Group();
  g.add(box(0.12, 0.2, 0.12, std(0x8a5a3a), 0, 0.1, 0));
  const leaf = std(0x2f8f4e, { flatShading: true });
  for (const [r, y, h] of [[0.42, 0.42, 0.42], [0.33, 0.68, 0.36], [0.22, 0.9, 0.3]]) { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), leaf); m.position.y = y; m.castShadow = true; g.add(m); }
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), std(0xffd23f, { emissive: lin(0xffb300), emissiveIntensity: 0.9 }));
  star.position.y = 1.12; g.add(star); g.userData.star = star;
  const cols = [0xe53935, 0xffd23f, 0x3f8fd6, 0xffffff];
  [[0.3, 0.3, 0], [-0.22, 0.32, 0.2], [0.05, 0.36, -0.26], [-0.12, 0.6, -0.15], [0.2, 0.6, 0.12], [0.02, 0.82, 0.14], [-0.1, 0.8, -0.05]]
    .forEach(([x, y, z], k) => g.add(sph(0.045, std(cols[k % 4], { emissive: lin(cols[k % 4]), emissiveIntensity: 0.3 }), x, y, z)));
  return addOutline(g, 0.012, 0.12);
}

function cyl(rt, rb, h, material, x = 0, y = 0, z = 0, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
const glowMat = (color, k = 1.4) => std(color, { emissive: new THREE.Color(color), emissiveIntensity: k });
// 特殊格子旁邊的立體地標（買地格子旁邊留給玩家蓋房子）
function makeLandmark(s) {
  const g = new THREE.Group();
  const roof4 = (r, h, color, y) => { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), std(color)); m.rotation.y = Math.PI / 4; m.position.y = y; m.castShadow = true; return m; };
  g.add(box(0.74, 0.05, 0.62, std(0xd8c7a8), 0, 0.025, 0)); // 地基
  if (s.type === 'station') { // 車站：站房＋月台＋小火車
    g.add(box(0.5, 0.3, 0.3, std(0xfff4dc), -0.08, 0.2, -0.1));
    g.add(box(0.58, 0.06, 0.38, std(0xb5533c), -0.08, 0.38, -0.1));
    g.add(box(0.16, 0.14, 0.16, std(0xfff4dc), -0.08, 0.48, -0.1));
    g.add(roof4(0.15, 0.1, 0xb5533c, 0.6)); g.children[g.children.length - 1].position.x = -0.08; g.children[g.children.length - 1].position.z = -0.1;
    const clock = cyl(0.045, 0.045, 0.02, glowMat(0xfff6c8, 0.8), -0.08, 0.48, -0.015); clock.rotation.x = Math.PI / 2; g.add(clock);
    g.add(box(0.1, 0.16, 0.02, std(0x8a5a3a), -0.08, 0.13, 0.055));
    g.add(box(0.7, 0.03, 0.05, std(0x6b5a4a), 0, 0.065, 0.2)); // 鐵軌
    g.add(box(0.3, 0.14, 0.13, std(0x3f8fd8), 0.1, 0.16, 0.2));
    g.add(box(0.3, 0.03, 0.14, std(0xffffff), 0.1, 0.2, 0.2));
    g.add(box(0.1, 0.1, 0.13, std(0x2c6fb0), 0.3, 0.14, 0.2));
  } else if (s.type === 'temple') { // 廟：紅柱、翹屋頂、燈籠
    g.add(box(0.6, 0.06, 0.46, std(0xcfc4b0), 0, 0.08, 0));
    g.add(box(0.44, 0.26, 0.3, std(0xd9483b), 0, 0.24, -0.02));
    for (const sx of [-1, 1]) g.add(cyl(0.03, 0.03, 0.28, std(0xb5302a), sx * 0.24, 0.25, 0.16, 8));
    g.add(box(0.12, 0.18, 0.02, std(0x5a3a2a), 0, 0.2, 0.135));
    const r1 = roof4(0.42, 0.14, 0xf0a030, 0.44); r1.scale.set(1, 1, 0.62); r1.position.z = -0.04; g.add(r1);
    g.add(box(0.26, 0.12, 0.16, std(0xd9483b), 0, 0.55, -0.04));
    const r2 = roof4(0.27, 0.14, 0xf0a030, 0.68); r2.scale.set(1, 1, 0.62); r2.position.z = -0.04; g.add(r2);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), std(0xffc93c, { metalness: 0.5, roughness: 0.3 })); tip.position.set(0, 0.77, -0.04); g.add(tip);
    g.add(box(0.2, 0.06, 0.02, std(0xffc93c), 0, 0.345, 0.14)); // 匾額
    for (const sx of [-1, 1]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glowMat(0xff5a3c)); l.position.set(sx * 0.13, 0.33, 0.2); l.userData.noOutline = true; g.add(l); }
  } else if (s.type === 'bank') { // 銀行：白柱、三角山牆、金幣
    g.add(box(0.62, 0.06, 0.44, std(0xe9e2d2), 0, 0.08, 0));
    g.add(box(0.5, 0.3, 0.3, std(0xf7f1e3), 0, 0.26, -0.04));
    for (const sx of [-0.2, -0.07, 0.07, 0.2]) g.add(cyl(0.028, 0.028, 0.3, std(0xffffff), sx, 0.26, 0.14, 10));
    g.add(box(0.6, 0.05, 0.42, std(0xe9e2d2), 0, 0.435, 0));
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.4, 3), std(0xf7f1e3));
    ped.rotation.z = Math.PI / 2; ped.rotation.y = Math.PI / 2; ped.scale.set(0.45, 1, 1); ped.position.set(0, 0.5, 0); ped.castShadow = true; g.add(ped);
    const coin = cyl(0.07, 0.07, 0.025, std(0xffc93c, { metalness: 0.5, roughness: 0.3, emissive: new THREE.Color(0xffb000), emissiveIntensity: 0.5 }), 0, 0.52, 0.215, 18);
    coin.rotation.x = Math.PI / 2; g.add(coin);
  } else if (s.type === 'shop') { // 便利商店：玻璃門面＋三色招牌
    g.add(box(0.6, 0.3, 0.4, std(0xffffff), 0, 0.2, -0.04));
    g.add(box(0.5, 0.2, 0.02, std(0xbfe6ff, { emissive: new THREE.Color(0xfff0b0), emissiveIntensity: 0.9, roughness: 0.2 }), 0, 0.17, 0.165));
    g.add(box(0.03, 0.2, 0.025, std(0x777777), 0, 0.17, 0.17));
    [0xf08a2c, 0x2e9d4c, 0xe0412b].forEach((c, k) => g.add(box(0.64, 0.035, 0.44, std(c), 0, 0.37 + k * 0.035, -0.04)));
    g.add(box(0.14, 0.14, 0.03, glowMat(0xffffff, 0.7), 0.18, 0.52, 0.16));
    g.add(box(0.03, 0.1, 0.03, std(0x777777), 0.18, 0.44, 0.15));
  } else if (s.type === 'lotto') { // 彩券行：小亭子＋大彩球
    g.add(box(0.4, 0.28, 0.3, std(0xfff4dc), 0, 0.19, -0.04));
    g.add(box(0.26, 0.12, 0.02, std(0x9fd8ff, { emissive: new THREE.Color(0xfff0b0), emissiveIntensity: 0.8 }), 0, 0.22, 0.115));
    g.add(box(0.5, 0.05, 0.42, std(0xffc93c), 0, 0.355, 0));
    g.add(cyl(0.02, 0.02, 0.16, std(0x777777), 0, 0.46, -0.04, 6));
    [[0xe0412b, 0, 0.6, -0.04, 0.1], [0x3f8fd8, -0.2, 0.44, 0.02, 0.06], [0x2e9d4c, 0.2, 0.44, 0.02, 0.06]].forEach(([c, x, y, z, r]) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), std(c, { roughness: 0.35 })); b.position.set(x, y, z); b.castShadow = true; g.add(b);
    });
  } else if (s.type === 'game') { // 遊戲攤：紅白條紋帳篷＋旗子
    const stripe = canvasTex(128, 32, (x) => { for (let k = 0; k < 8; k++) { x.fillStyle = k % 2 ? '#ffffff' : '#e8553d'; x.fillRect(k * 16, 0, 16, 32); } });
    const tentMat = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.8 });
    g.add(cyl(0.27, 0.27, 0.22, tentMat, 0, 0.16, 0, 16));
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.3, 16), tentMat); top.position.y = 0.42; top.castShadow = true; g.add(top);
    g.add(cyl(0.012, 0.012, 0.2, std(0x777777), 0, 0.66, 0, 6));
    g.add(box(0.12, 0.07, 0.01, std(0xffc93c), 0.06, 0.72, 0));
    g.add(box(0.12, 0.2, 0.02, std(0x5a3a2a), 0, 0.15, 0.265));
  } else if (s.type === 'card' && s.deck === 'fortune') { // 籤詩：籤筒
    g.add(cyl(0.15, 0.13, 0.34, std(0xc0392b), 0, 0.22, 0, 12));
    g.add(cyl(0.155, 0.155, 0.04, std(0xffc93c), 0, 0.3, 0, 12));
    [[-0.06, -0.03, -0.18], [0.05, 0.04, 0.2], [0, -0.05, 0.05], [0.07, -0.04, -0.3], [-0.05, 0.05, 0.32]].forEach(([x, z, tilt], k) => {
      const st = box(0.025, 0.3 + k * 0.02, 0.012, std(0xe8c48a), x, 0.5, z); st.rotation.z = tilt; g.add(st);
      const tip = box(0.027, 0.05, 0.014, std(0xe0412b), x - Math.sin(tilt) * 0.15, 0.5 + Math.cos(tilt) * 0.15 + k * 0.01, z); tip.rotation.z = tilt; g.add(tip);
    });
  } else if (s.type === 'card') { // 紅包：立著的大紅包
    const env = box(0.34, 0.46, 0.06, std(0xe0412b), 0, 0.3, 0); env.rotation.x = -0.18; g.add(env);
    const seal = box(0.12, 0.12, 0.02, std(0xffc93c, { metalness: 0.4, roughness: 0.35 }), 0, 0.34, 0.045); seal.rotation.x = -0.18; seal.rotation.z = Math.PI / 4; g.add(seal);
    g.add(box(0.34, 0.05, 0.065, std(0xffc93c), 0, 0.5, -0.035)); g.children[g.children.length - 1].rotation.x = -0.18;
    [[-0.26, 0.09], [0.27, 0.12]].forEach(([x, z]) => { const c = cyl(0.06, 0.06, 0.02, std(0xffc93c, { metalness: 0.5, roughness: 0.3 }), x, 0.065, z, 14); g.add(c); });
  } else if (s.type === 'start') { // 起點：拱門
    for (const sx of [-1, 1]) g.add(cyl(0.04, 0.04, 0.5, std(0xffffff), sx * 0.28, 0.3, 0, 10));
    g.add(box(0.7, 0.14, 0.08, std(0x2e9d4c), 0, 0.58, 0));
    g.add(box(0.5, 0.06, 0.085, std(0xffffff), 0, 0.58, 0));
    for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), std(sx < 0 ? 0xe0412b : 0xffc93c, { roughness: 0.35 })); b.position.set(sx * 0.28, 0.72, 0); b.castShadow = true; g.add(b); }
  } else if (s.type === 'jail') { // 颱風假：關著窗的小屋＋一把傘
    g.add(box(0.4, 0.26, 0.32, std(0xbfd8e8), -0.08, 0.18, -0.04));
    const r = roof4(0.36, 0.18, 0x5a7fa8, 0.4); r.position.x = -0.08; r.position.z = -0.04; g.add(r);
    g.add(box(0.12, 0.1, 0.02, std(0x8a5a3a), -0.08, 0.2, 0.125));
    g.add(cyl(0.012, 0.012, 0.3, std(0x777777), 0.24, 0.2, 0.12, 6));
    const um = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.09, 8), std(0xffc93c)); um.position.set(0.24, 0.37, 0.12); um.castShadow = true; g.add(um);
  } else if (s.type === 'gotojail') { // 颱風警報：警報塔
    g.add(cyl(0.05, 0.09, 0.5, std(0xeeeeee), 0, 0.3, 0, 8));
    g.add(box(0.2, 0.03, 0.2, std(0xe0412b), 0, 0.4, 0));
    g.add(cyl(0.07, 0.07, 0.07, glowMat(0xff5a3c, 1.8), 0, 0.59, 0, 10)); g.children[g.children.length - 1].userData.noOutline = true;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 10), std(0xffc93c)); horn.rotation.z = Math.PI / 2; horn.position.set(0.12, 0.48, 0); horn.castShadow = true; g.add(horn);
  } else return null;
  return addOutline(g, 0.012, 0.09);
}

function sph(r, material, x = 0, y = 0, z = 0, sy = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), material);
  m.position.set(x, y, z); m.scale.y = sy; m.castShadow = true;
  return m;
}
function cone(r, h, material, x = 0, y = 0, z = 0, seg = 8) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), material);
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
// 名勝格子旁邊的專屬地標：還沒蓋房子時放在空地中間，蓋了房子就縮小站到角落
function makeScenic(name) {
  const g = new THREE.Group();
  const add = (...m) => { g.add(...m); return m[0]; };
  const pad = (color) => add(box(0.74, 0.05, 0.62, std(color), 0, 0.025, 0));
  const water = (w, d, x = 0, z = 0) => add(box(w, 0.02, d, std(0x5ecbf0, { roughness: 0.15 }), x, 0.06, z));
  const lamp = (color, x, y, z, r = 0.035) => { const l = sph(r, glowMat(color, 1.3), x, y, z); l.userData.noOutline = true; l.castShadow = false; return add(l); };
  const lighthouse = (x, z, h = 0.5) => {
    add(cyl(0.05, 0.08, h, std(0xffffff), x, 0.05 + h / 2, z, 10));
    add(cyl(0.075, 0.075, 0.03, std(0x3b4a5a), x, 0.06 + h, z, 10));
    lamp(0xffe27a, x, 0.11 + h, z, 0.045);
    add(cone(0.06, 0.07, std(0xe0412b), x, 0.19 + h, z, 10));
  };
  const market = (colors, awning) => { // 夜市：一串燈籠＋兩個小攤
    pad(0xd8c7a8);
    for (const sx of [-1, 1]) add(cyl(0.015, 0.015, 0.5, std(0x6b5a4a), sx * 0.32, 0.3, 0.1, 6));
    add(box(0.64, 0.012, 0.012, std(0x6b5a4a), 0, 0.54, 0.1));
    colors.forEach((c, k) => lamp(c, -0.24 + k * 0.12, 0.49, 0.1, 0.04));
    for (const [x, c] of [[-0.17, awning[0]], [0.17, awning[1]]]) {
      add(box(0.24, 0.14, 0.18, std(0xe8c48a), x, 0.12, -0.12));
      const a = add(box(0.3, 0.03, 0.26, std(c), x, 0.3, -0.1)); a.rotation.x = 0.2;
      for (const s of [-1, 1]) add(box(0.02, 0.2, 0.02, std(0x8a6a4a), x + s * 0.12, 0.2, -0.02));
    }
  };
  const spring = (stone) => { // 溫泉：石頭圍一池水＋熱氣
    pad(0xcbbf9f);
    add(cyl(0.27, 0.29, 0.1, std(stone), 0, 0.1, 0, 12));
    add(cyl(0.22, 0.22, 0.03, std(0x7fe0e8, { roughness: 0.1 }), 0, 0.145, 0, 12));
    [[-0.06, 0.3, 0.02, 0.06], [0.07, 0.42, -0.03, 0.05], [0, 0.55, 0.01, 0.04]].forEach(([x, y, z, r]) => { const s = sph(r, std(0xffffff, { transparent: true, opacity: 0.8 }), x, y, z); s.castShadow = false; s.userData.noOutline = true; add(s); });
    add(sph(0.06, std(0x8a8a82), 0.3, 0.07, 0.2, 0.7), sph(0.05, std(0x9a9a92), -0.3, 0.07, -0.18, 0.7));
  };
  const mountain = (color, snow, x = 0, z = 0, r = 0.3, h = 0.5) => {
    add(cone(r, h, std(color, { flatShading: true }), x, 0.05 + h / 2, z, 6));
    if (snow) add(cone(r * 0.42, h * 0.4, std(0xffffff, { flatShading: true }), x, 0.05 + h * 0.81, z, 6));
  };
  const facade = (wall, trim, n = 3) => { // 老街：一排拱門立面
    pad(0xcfc4b0);
    add(box(0.66, 0.36, 0.22, std(wall), 0, 0.23, -0.1));
    add(box(0.7, 0.04, 0.26, std(trim), 0, 0.43, -0.1));
    for (let k = 0; k < n; k++) {
      const x = -0.22 + k * (0.44 / (n - 1));
      add(box(0.1, 0.18, 0.02, std(0x5a3a2a), x, 0.14, 0.015));
      add(box(0.09, 0.07, 0.02, std(0xbfe6ff, { emissive: new THREE.Color(0xfff0b0), emissiveIntensity: 0.7 }), x, 0.32, 0.015));
      add(box(0.12, 0.1, 0.06, std(wall), x, 0.5, -0.1), sph(0.05, std(trim), x, 0.56, -0.1));
    }
  };
  const pavilion = (wall, roof, tiers = 2) => { // 紅牆翹簷樓閣
    add(box(0.56, 0.1, 0.42, std(0xb0624a), 0, 0.1, 0));
    for (let k = 0; k < tiers; k++) {
      const s = 1 - k * 0.3, y = 0.15 + k * 0.24;
      add(box(0.4 * s, 0.16, 0.26 * s, std(wall), 0, y + 0.08, 0));
      const r = add(cone(0.38 * s, 0.12, std(roof), 0, y + 0.22, 0, 4)); r.rotation.y = Math.PI / 4; r.scale.z = 0.7;
    }
  };

  if (name.includes('溫泉')) spring(name === '礁溪溫泉' ? 0x9a9a92 : 0xb08a6a);
  else if (name === '羅東夜市') market([0xff5a3c, 0xffc93c, 0xff5a3c, 0xffc93c, 0xff5a3c], [0xe8553d, 0x3f8fd8]);
  else if (name === '六合夜市') market([0xff9800, 0xff5a3c, 0xff9800, 0xff5a3c, 0xff9800], [0xff9800, 0x2e9d4c]);
  else if (name === '花園夜市') market([0xff7ab0, 0x7ad0ff, 0xffe27a, 0x8ae08a, 0xff7ab0], [0xe53935, 0xfbc02d]);
  else if (name === '逢甲夜市') market([0xffe27a, 0xff5a3c, 0xffe27a, 0xff5a3c, 0xffe27a], [0xfbc02d, 0x8e6bbf]);
  else if (name === '基隆廟口') market([0xffd400, 0xffd400, 0xffd400, 0xffd400, 0xffd400], [0xffd400, 0xe0412b]);
  else if (name === '太魯閣') { // 峽谷：兩面岩壁夾一條溪＋紅橋
    pad(0x9fb89a); water(0.16, 0.62);
    for (const s of [-1, 1]) { add(box(0.24, 0.5, 0.5, std(0xa8a39a, { flatShading: true }), s * 0.22, 0.3, 0)); add(box(0.18, 0.2, 0.3, std(0xbab5aa), s * 0.25, 0.62, -0.06)); add(sph(0.08, std(0x5fae5a, { flatShading: true }), s * 0.26, 0.76, -0.06)); }
    add(box(0.3, 0.03, 0.07, std(0xe0412b), 0, 0.36, 0.12));
  } else if (name === '七星潭') { // 弧形海灣＋礫石＋星星
    pad(0xe6dcc0); water(0.74, 0.3, 0, 0.16);
    add(box(0.74, 0.025, 0.05, std(0xffffff), 0, 0.065, 0.0));
    [[-0.25, -0.12, 0.05], [-0.1, -0.2, 0.04], [0.05, -0.1, 0.055], [0.2, -0.2, 0.045], [0.3, -0.08, 0.035]].forEach(([x, z, r], k) => add(sph(r, std(k % 2 ? 0x8a8a82 : 0xb5b0a5), x, 0.07, z, 0.6)));
    const star = add(cone(0.07, 0.07, glowMat(0xffe27a, 1.2), 0, 0.42, -0.1, 5)); star.userData.noOutline = true;
    const star2 = add(cone(0.07, 0.07, glowMat(0xffe27a, 1.2), 0, 0.35, -0.1, 5)); star2.rotation.x = Math.PI; star2.userData.noOutline = true;
    add(cyl(0.01, 0.01, 0.3, std(0x777777), 0, 0.2, -0.1, 6));
  } else if (name === '池上') { // 稻田＋一棵大樹
    pad(0xcbbf7a);
    for (let k = 0; k < 4; k++) add(box(0.7, 0.03, 0.1, std(k % 2 ? 0xe2cf5a : 0x9fcf5a), 0, 0.065, -0.2 + k * 0.14));
    add(cyl(0.035, 0.045, 0.3, std(0x8a5a3a), 0.12, 0.2, -0.05, 8));
    add(sph(0.2, std(0x4f9e4a, { flatShading: true }), 0.12, 0.47, -0.05, 0.75), sph(0.13, std(0x5fae5a, { flatShading: true }), 0.0, 0.42, 0.0, 0.8));
  } else if (name === '綠島') { pad(0x5ecbf0); add(sph(0.3, std(0x5fae5a, { flatShading: true }), -0.05, 0.05, 0, 0.5)); lighthouse(0.12, -0.05, 0.4); add(sph(0.07, std(0x8a8a82), -0.28, 0.07, 0.18, 0.7)); }
  else if (name === '蘭嶼') { // 拼板舟
    pad(0x5ecbf0); add(sph(0.3, std(0x6ab36a, { flatShading: true }), 0.1, 0.05, -0.12, 0.6));
    add(box(0.42, 0.09, 0.12, std(0xffffff), -0.08, 0.13, 0.14));
    add(box(0.42, 0.03, 0.125, std(0xe0412b), -0.08, 0.13, 0.14));
    for (const s of [-1, 1]) { const e = add(box(0.06, 0.24, 0.1, std(0xffffff), -0.08 + s * 0.23, 0.22, 0.14)); e.rotation.z = -s * 0.5; add(box(0.03, 0.05, 0.05, std(0x2a2a2a), -0.08 + s * 0.3, 0.34, 0.14)); }
  } else if (name === '小琉球') { // 花瓶岩＋海龜
    pad(0x5ecbf0);
    add(cyl(0.07, 0.1, 0.22, std(0xa8a39a, { flatShading: true }), 0.12, 0.16, -0.08, 7), sph(0.19, std(0xb5b0a5, { flatShading: true }), 0.12, 0.36, -0.08, 0.7), sph(0.12, std(0x5fae5a, { flatShading: true }), 0.12, 0.47, -0.08, 0.5));
    add(sph(0.1, std(0x4f9e6a), -0.18, 0.09, 0.14, 0.5), sph(0.04, std(0x8ad09a), -0.07, 0.09, 0.14));
    for (const [x, z] of [[-0.24, 0.06], [-0.24, 0.22], [-0.12, 0.05], [-0.12, 0.23]]) add(sph(0.035, std(0x8ad09a), x, 0.07, z, 0.4));
  } else if (name === '墾丁大街') { // 椰子樹＋衝浪板
    pad(0xf1e0b0);
    const tr = add(cyl(0.03, 0.04, 0.5, std(0xb08a5a), -0.1, 0.3, 0, 7)); tr.rotation.z = 0.12;
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; const l = add(box(0.26, 0.02, 0.08, std(0x4f9e4a), -0.14 + Math.cos(a) * 0.12, 0.55, Math.sin(a) * 0.12)); l.rotation.y = -a; l.rotation.z = -0.35; }
    add(sph(0.035, std(0x8a5a3a), -0.12, 0.52, 0.04));
    const b1 = add(box(0.09, 0.4, 0.025, std(0xff7043), 0.2, 0.25, 0.05)); b1.rotation.z = -0.15;
    const b2 = add(box(0.09, 0.34, 0.025, std(0x3fb8d8), 0.3, 0.22, -0.02)); b2.rotation.z = 0.12;
  } else if (name === '鵝鑾鼻') { pad(0x9fd484); lighthouse(0, -0.05, 0.56); add(box(0.2, 0.12, 0.16, std(0xffffff), 0.2, 0.11, 0.05), box(0.22, 0.03, 0.18, std(0xb5533c), 0.2, 0.185, 0.05)); }
  else if (name === '駁二') { // 倉庫＋彩色貨櫃
    pad(0xbdb7ac);
    add(box(0.36, 0.26, 0.3, std(0xb0624a), -0.16, 0.18, -0.1));
    const rf = add(cyl(0.18, 0.18, 0.3, std(0x8a8f96), -0.16, 0.31, -0.1, 10)); rf.rotation.x = Math.PI / 2; rf.scale.y = 1; rf.scale.z = 0.5;
    [[0xe0412b, 0.2, 0.11, -0.12], [0x3f8fd8, 0.2, 0.11, 0.1], [0xffc93c, 0.2, 0.23, -0.02]].forEach(([c, x, y, z]) => add(box(0.26, 0.12, 0.14, std(c), x, y, z)));
  } else if (name === '旗津') { // 渡輪＋彩虹
    pad(0x5ecbf0);
    add(box(0.4, 0.1, 0.16, std(0xffffff), -0.05, 0.11, 0.12), box(0.24, 0.08, 0.12, std(0x3f8fd8), -0.08, 0.2, 0.12), cyl(0.025, 0.025, 0.1, std(0xe0412b), 0.0, 0.29, 0.12, 8));
    [0xe0412b, 0xffc93c, 0x2e9d4c, 0x3f8fd8].forEach((c, k) => { const t = new THREE.Mesh(new THREE.TorusGeometry(0.3 - k * 0.04, 0.02, 6, 20, Math.PI), std(c)); t.position.set(0, 0.06, -0.18); add(t); });
  } else if (name === '安平老街') { // 紅磚古堡＋白色瞭望塔
    pad(0x9fd484);
    add(box(0.62, 0.18, 0.4, std(0xb0503a), 0, 0.14, 0), box(0.44, 0.14, 0.28, std(0xc0604a), 0, 0.3, -0.02));
    add(cyl(0.05, 0.06, 0.34, std(0xffffff), 0.05, 0.54, -0.04, 8), cone(0.08, 0.1, std(0xe0412b), 0.05, 0.76, -0.04, 8));
    add(sph(0.1, std(0x4f9e4a, { flatShading: true }), -0.2, 0.42, 0.02));
  } else if (name === '赤崁樓') { pad(0x9fd484); pavilion(0xc0392b, 0x8a3a2a, 2); }
  else if (name === '阿里山') { // 山＋小火車＋日出
    pad(0x8fc47a); mountain(0x4f8a4a, false, -0.12, -0.08, 0.3, 0.5); mountain(0x5f9a55, false, 0.2, -0.12, 0.2, 0.34);
    const sun = add(sph(0.09, glowMat(0xffb03c, 1.5), 0.08, 0.5, -0.22)); sun.userData.noOutline = true;
    add(box(0.7, 0.02, 0.04, std(0x6b5a4a), 0, 0.065, 0.2), box(0.2, 0.1, 0.1, std(0xe0412b), -0.08, 0.13, 0.2), box(0.08, 0.14, 0.1, std(0xb5302a), 0.06, 0.15, 0.2), box(0.16, 0.08, 0.1, std(0xe8c48a), 0.22, 0.12, 0.2));
  } else if (name === '日月潭') { // 湖＋小船＋塔
    pad(0x8fc47a);
    const lake = add(cyl(0.3, 0.3, 0.02, std(0x5ecbf0, { roughness: 0.1 }), -0.03, 0.065, 0.05, 20)); lake.scale.z = 0.75;
    add(box(0.16, 0.04, 0.06, std(0xffffff), -0.1, 0.1, 0.1), box(0.08, 0.04, 0.05, std(0xe0412b), -0.1, 0.14, 0.1));
    mountain(0x5f9a55, false, 0.24, -0.16, 0.16, 0.24);
    for (let k = 0; k < 3; k++) { add(cyl(0.035 - k * 0.006, 0.04 - k * 0.006, 0.09, std(0xf2e2c0), 0.24, 0.34 + k * 0.11, -0.16, 8)); add(cone(0.065 - k * 0.01, 0.04, std(0xc0392b), 0.24, 0.4 + k * 0.11, -0.16, 8)); }
  } else if (name === '新竹廟口') { // 牌樓
    pad(0xcfc4b0);
    for (const s of [-1, 1]) add(cyl(0.035, 0.035, 0.46, std(0xc0392b), s * 0.24, 0.28, 0, 8));
    add(box(0.66, 0.05, 0.14, std(0xf0a030), 0, 0.53, 0), box(0.46, 0.1, 0.03, std(0x2e6f4a), 0, 0.44, 0), box(0.4, 0.04, 0.12, std(0xf0a030), 0, 0.62, 0));
    lamp(0xff5a3c, -0.1, 0.34, 0.03, 0.04); lamp(0xff5a3c, 0.1, 0.34, 0.03, 0.04);
  } else if (name === '大溪老街') facade(0xc98a6a, 0xf2e2c0, 3);
  else if (name === '大稻埕') facade(0xb0503a, 0xf7f1e3, 3);
  else if (name === '淡水老街') { // 紅色城堡＋夕陽
    pad(0x9fd484);
    add(box(0.36, 0.34, 0.3, std(0xc8452f), -0.08, 0.22, -0.04));
    for (const [x, z] of [[-0.24, -0.17], [0.08, -0.17], [-0.24, 0.09], [0.08, 0.09]]) add(box(0.07, 0.07, 0.07, std(0xc8452f), x, 0.42, z));
    add(cyl(0.008, 0.008, 0.2, std(0x777777), -0.08, 0.5, -0.04, 6), box(0.09, 0.06, 0.01, std(0x3f8fd8), -0.03, 0.56, -0.04));
    const sun = add(sph(0.1, glowMat(0xff8a3c, 1.4), 0.26, 0.16, -0.18, 1)); sun.userData.noOutline = true; water(0.26, 0.2, 0.24, 0.18);
  } else if (name === '九份') { // 山城階梯＋紅燈籠
    pad(0x8fc47a);
    [[0.6, 0.14, 0.12, 0.18, 0xd8c7a8], [0.5, 0.14, 0.26, 0.04, 0xe9d9b8], [0.38, 0.14, 0.4, -0.1, 0xf2e2c0]].forEach(([w, h, y, z, c]) => { add(box(w, h, 0.16, std(c), 0, y, z)); add(box(w + 0.04, 0.03, 0.2, std(0x5a4a42), 0, y + 0.085, z)); });
    [[-0.22, 0.2, 0.27], [0.22, 0.2, 0.27], [-0.16, 0.34, 0.13], [0.16, 0.34, 0.13], [0, 0.48, -0.01]].forEach(([x, y, z]) => lamp(0xff3c2c, x, y, z, 0.035));
  } else if (name === '西門町') { // 八角紅磚樓
    pad(0xbdb7ac);
    add(cyl(0.24, 0.24, 0.3, std(0xb0503a), 0, 0.2, 0, 8), cone(0.29, 0.16, std(0x5a4a42), 0, 0.43, 0, 8), cyl(0.08, 0.08, 0.08, std(0xb0503a), 0, 0.53, 0, 8), cone(0.1, 0.08, std(0x5a4a42), 0, 0.61, 0, 8));
    add(box(0.1, 0.16, 0.02, std(0xf7f1e3), 0, 0.14, 0.235));
    lamp(0xff5ab0, -0.3, 0.3, 0.2, 0.04); lamp(0x5ad0ff, 0.3, 0.3, 0.2, 0.04);
  } else if (name === '信義商圈') { // 節節高的摩天樓
    pad(0xbdb7ac);
    add(box(0.3, 0.14, 0.3, std(0x4f9aa8), 0, 0.12, 0));
    for (let k = 0; k < 5; k++) { const seg = add(cyl(0.12, 0.095, 0.1, std(0x5fb8c0, { roughness: 0.35, metalness: 0.2 }), 0, 0.24 + k * 0.1, 0, 4)); seg.rotation.y = Math.PI / 4; }
    add(cyl(0.012, 0.03, 0.16, std(0xdddddd), 0, 0.77, 0, 6));
    add(box(0.16, 0.2, 0.16, std(0x8aa0b8), 0.26, 0.15, 0.12), box(0.14, 0.3, 0.14, std(0x9ab0c8), -0.26, 0.2, -0.1));
  } else if (name === '清境農場') { // 草坡＋綿羊＋柵欄
    pad(0x8fd07a); add(sph(0.3, std(0x9fe08a, { flatShading: true }), 0, 0.04, -0.08, 0.45));
    [[-0.12, 0.2, 0.02], [0.14, 0.17, 0.1], [0.02, 0.24, -0.14]].forEach(([x, y, z]) => { add(sph(0.065, std(0xffffff), x, y, z, 0.85), sph(0.03, std(0x3b2f2a), x + 0.06, y + 0.02, z + 0.02)); });
    for (let k = 0; k < 5; k++) add(box(0.02, 0.1, 0.02, std(0xf7f1e3), -0.3 + k * 0.15, 0.1, 0.26));
    add(box(0.64, 0.02, 0.02, std(0xf7f1e3), 0, 0.12, 0.26));
  } else if (name === '合歡山') { pad(0x8fc47a); mountain(0x7a8a8a, true, -0.08, -0.04, 0.3, 0.56); mountain(0x8a9a9a, true, 0.2, 0.06, 0.18, 0.32); }
  else if (name === '梨山') { // 梨子樹
    pad(0x8fc47a);
    add(cyl(0.035, 0.045, 0.26, std(0x8a5a3a), 0, 0.18, 0, 8), sph(0.24, std(0x5fae5a, { flatShading: true }), 0, 0.46, 0, 0.8));
    [[-0.16, 0.4, 0.14], [0.12, 0.36, 0.18], [0.02, 0.5, 0.2], [0.2, 0.48, 0.04], [-0.2, 0.52, 0.0]].forEach(([x, y, z]) => add(sph(0.04, std(0xe8d85a), x, y, z, 1.2)));
    add(box(0.16, 0.08, 0.12, std(0xb08a5a), 0.24, 0.09, 0.18)); add(sph(0.035, std(0xe8d85a), 0.22, 0.15, 0.18), sph(0.035, std(0xe8d85a), 0.27, 0.15, 0.2));
  } else return null;
  return addOutline(g, 0.012, 0.09);
}

export function createView(stage, { onPick, canPoke } = {}) {
  let xmasStar = null; /* 12 月聖誕樹頂的星星（frame 迴圈讓它閃） */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:manipulation';
  stage.appendChild(canvas);
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  stage.appendChild(overlay);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const SKY = 0xbfe9f7;
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 34 * K, 62 * K);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // 柔和的環境反光，讓材質有黏土感
  scene.environmentIntensity = 0.3;
  pmrem.dispose();
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8c4a0, 0.7);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d6, 1.9);
  sun.position.set(-6, 12, 7); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -H - 4, right: H + 4, top: H + 4, bottom: -H - 4, near: 1, far: 50 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun);

  // 桌面與島
  // 海：低多邊形的面，每一格頂點會上下起伏
  const seaGeo = new THREE.PlaneGeometry(84, 84, 56, 56);
  const sea = new THREE.Mesh(seaGeo, std(0x4fbde8, { roughness: 0.3, flatShading: true }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.36; sea.receiveShadow = true; scene.add(sea);
  const seaPos = seaGeo.attributes.position;
  const islandW = L + PLOT * 2 + 0.5, islandD = L + PLOT + 0.75;
  const islandZ = (H + 0.25 - (H + PLOT + 0.5)) / 2;
  const foam = box(islandW + 0.95, 0.1, islandD + 0.95, std(0xffffff, { transparent: true, opacity: 0.55 }), 0, -0.34, islandZ); // 浪花
  foam.castShadow = false; scene.add(foam);
  scene.add(box(islandW + 0.45, 0.26, islandD + 0.45, std(0xf6e6c0), 0, -0.19, islandZ)); // 沙灘邊
  scene.add(box(islandW, 0.3, islandD, std(0x9fd484), 0, -0.12, islandZ)); // 草地
  const title = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.5), new THREE.MeshBasicMaterial({
    transparent: true,
    map: canvasTex(736, 240, (x, w, h) => {
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = `900 92px ${FONT}`; x.lineJoin = 'round';
      x.strokeStyle = '#ffffff'; x.lineWidth = 18; x.strokeText('環島大亨', w / 2 + 50, h / 2);
      x.fillStyle = '#3f7d3a'; x.fillText('環島大亨', w / 2 + 50, h / 2);
      x.font = '110px sans-serif'; x.fillText('🍉', 110, h / 2);
    }),
  }));
  title.rotation.x = -Math.PI / 2; title.scale.setScalar(K * 0.75); title.position.set(-2.95, 0.04, -2.2 * K); // 中間留給山路
  const road = box(0.5, 0.03, L - 2.7, std(0xe9d9a8), ROAD_X(), 0.045, 0); // 山路的路面
  road.castShadow = false; scene.add(road); scene.add(title);
  for (const [x, z, s] of [[-2.8, -2.9, 1.2], [2.8, -2.9, 1], [-2.9, -0.4, 0.9], [2.9, -0.2, 1.15], [-2.7, 1.3, 1], [2.8, 1.5, 0.9], [2.1, -1.1, 0.8], [-2.0, -1.3, 0.85]]) {
    const t = makeTree(s, Math.round(Math.abs(x * 7 + z * 3)) % 2); t.position.set(x * K, 0.03, z * K); scene.add(t);
  }
  if (new Date().getMonth() === 11 || /[?&]season=xmas/.test(location.search)) { /* 12 月：草地上多一棵聖誕樹（網址加 ?season=xmas 其他月份也看得到） */
    const xm = makeXmasTree(); xmasStar = xm.userData.star; xm.scale.setScalar(1.25 * K); xm.position.set(1.75 * K, 0.03, 2.0 * K); /* 放太上面會擋到骰子 */ scene.add(xm);
  }
  { // 草地上的小花
    const cols = [0xffffff, 0xffd84a, 0xff9ab0];
    for (let i = 0; i < 46; i++) {
      const a = i * 2.399, r = 0.9 + ((i * 37) % 23) / 23 * 2.4;
      const fx = Math.cos(a) * r, fz = Math.sin(a) * r * 0.95 - 0.1;
      if (Math.hypot((fx + 1.6) / 1.4, fz - 1.6) < 0.95 || (Math.abs(fx) < 2.5 && Math.abs(fz + 2.2) < 0.9) || (Math.abs(fx) < 1 && Math.abs(fz - 0.3) < 0.6)) continue;
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), std(cols[i % 3]));
      f.position.set(fx * K, 0.05, fz * K); f.scale.y = 0.6; scene.add(f);
    }
  }
  const pond = new THREE.Mesh(new THREE.CircleGeometry(0.75, 24), std(0x6fd3ee, { roughness: 0.08, metalness: 0.1 }));
  pond.rotation.x = -Math.PI / 2; pond.scale.set(1.4 * K, K, 1); pond.position.set(-1.6 * K, 0.035, 1.6 * K); scene.add(pond);
  /* 第 322 輪：池塘裡偶爾有一隻綠蠵龜浮上來探頭、游一小段再潛下去（純裝飾）；點到牠會講一句話、馬上潛走 */
  const pondT = makeChar('turtle'); pondT.scale.setScalar(0.6); /* 棋盤很大，太小只看得到一個綠點 */ pondT.visible = false; scene.add(pondT);
  const pt = { t: -1, next: 15 + Math.random() * 15, n: 0, found: 0, fast: false, from: new THREE.Vector3(), to: new THREE.Vector3() };
  /* 石虎出沒：草地上每隔一陣子有一隻小石虎小跑穿過去（純裝飾，不影響遊戲） */
  const critter = makeChar('shihu'); critter.scale.setScalar(0.5); critter.visible = false; scene.add(critter);
  const deerC = makeChar('deer'); deerC.scale.setScalar(0.5); deerC.visible = false; scene.add(deerC); /* 第 306 輪：有時候跑過草地的是梅花鹿（跳得比較高、比較慢） */
  const kit = makeChar('shihu'); kit.scale.setScalar(0.3); kit.visible = false; scene.add(kit); /* 第 269 輪：偶爾石虎媽媽帶一隻小石虎跟在後面 */
  const crit = { t: -1, next: 6 + Math.random() * 8, from: new THREE.Vector3(), to: new THREE.Vector3(), n: 0, fast: false, found: 0, family: false, fams: 0, deer: false, force: null, deers: 0, deerFound: 0 };

  // 格子
  const tiles = BOARD.map((s, i) => {
    const t = TILES[i];
    const side = std(0xf1e4c6);
    const top = new THREE.MeshStandardMaterial({ map: tileTexture(i), roughness: 0.85 });
    const rim = box(t.w - 0.03, 0.1, t.d - 0.03, std(INK), t.x, 0.08, t.z);
    const face = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.15, 0.1, t.d - 0.15), [side, side, top, side, side, side]);
    face.position.set(t.x, 0.11, t.z); face.receiveShadow = true; face.userData.sq = i;
    scene.add(rim, face);
    const plot = new THREE.Group(); plot.position.set(t.plot[0], 0.03, t.plot[1]); scene.add(plot);
    const mark = s.type === 'prop' ? makeScenic(s.name) : makeLandmark(s);
    if (mark) { mark.position.set(t.plot[0], 0.03, t.plot[1]); mark.scale.setScalar(1.15); scene.add(mark); }
    return { rim, face, top, plot, level: 0, owner: -1, mort: false, scenic: s.type === 'prop' ? mark : null };
  });

  // 骰子
  let dieMats = dieMaterials('classic'), diceSkin = 'classic';
  const dice = [-0.42, 0.42].map((x) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), dieMats);
    const edge = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ color: 0x3b2a22, side: THREE.BackSide })); edge.scale.setScalar(1.06); m.add(edge); m.userData.edge = edge;
    m.castShadow = true; m.position.set(DICE_X + x, 0.31, 0.3); m.userData.home = x; scene.add(m);
    return m;
  });

  function setDice(skin) { /* 換骰子造型：重畫六面貼圖、換黑邊顏色，舊的釋放掉 */
    if (!SKIN_LOOK[skin] || skin === diceSkin) return;
    diceSkin = skin;
    const old = dieMats; dieMats = dieMaterials(skin);
    dice.forEach((m) => { m.material = dieMats; m.userData.edge.material.color.setHex(SKIN_LOOK[skin].edge); });
    old.forEach((mt) => { mt.map.dispose(); mt.dispose(); });
  }

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.04, 8, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a4d).multiplyScalar(1.7) }));
  ring.rotation.x = Math.PI / 2; ring.visible = false; scene.add(ring);

  // ───────── 狀態 ─────────
  let tokens = [];       // { g, char, pos, out, swirl }
  let cur = -1, winner = -1, selected = null, speed = 1;
  const tweens = new Set();
  const HOME_Z = -0.75; // 鏡頭平常看的位置（島比棋盤往遠處多一排建築，所以往後一點）
  const focus = new THREE.Vector3(0, 0, HOME_Z), focusGoal = focus.clone();
  let zoom = 1, zoomGoal = 1;

  function tween(ms, fn, ease = (t) => t) {
    return new Promise((res) => {
      const tw = { t: 0, ms, fn, ease, done: false };
      tw.finish = () => { if (tw.done) return; tw.done = true; fn(1); tweens.delete(tw); res(); };
      tweens.add(tw);
      setTimeout(tw.finish, ms / speed + 150); // 分頁被藏起來、畫面不更新時也不會卡住
    });
  }
  const wait = (ms) => tween(ms, () => {});

  const fx = createParticles(scene);
  const post = createPost(renderer, scene, camera);
  const above = (pi, h = 0.6) => tokens[pi].g.position.clone().setY(tokens[pi].g.position.y + h);
  // 表情：換一下，過一會兒自己變回來
  function emote(pi, name, ms = 1400) {
    const t = tokens[pi];
    if (!t || t.out) return;
    t.g.userData.face.set(name);
    clearTimeout(t.faceTimer);
    t.faceTimer = setTimeout(() => { if (pi !== winner) t.g.userData.face.set('normal'); }, ms / speed);
  }

  const slotPos = (pi, sq) => {
    const t = TILES[sq];
    return new THREE.Vector3(t.x + SLOT[pi][0] * Math.min(1, t.w), 0.16, t.z + SLOT[pi][1] * Math.min(1, t.d) + 0.12);
  };

  function setOwner(sq, owner, pop) {
    const T = tiles[sq];
    T.owner = owner;
    T.rim.material.color.copy(lin(owner >= 0 ? tokens[owner].char.color : INK));
    T.rim.scale.set(1, owner >= 0 ? 1.5 : 1, 1);
    if (pop) {
      tween(350, (k) => { T.face.position.y = 0.11 + Math.sin(k * Math.PI) * 0.18; });
      const at = new THREE.Vector3(TILES[sq].x, 0.3, TILES[sq].z);
      if (owner >= 0) fx.burst('bit', at, 16, { color: tokens[owner].char.color, up: 3.2, spread: 1.1 });
      fx.burst('star', at, 5, { up: 2.2, spread: 0.8 });
    }
  }
  function setLevel(sq, level, pop) {
    const T = tiles[sq];
    if (T.scenic) { // 蓋了房子，名勝地標縮小站到空地左前角，把位置讓給房子
      T.scenic.scale.setScalar(level ? 0.5 : 1.15);
      T.scenic.position.set(TILES[sq].plot[0] - (level ? 0.3 : 0), 0.03, TILES[sq].plot[1] + (level ? 0.26 : 0));
    }
    if (T.level === level && T.plot.children.length === (level ? 1 : 0)) return;
    T.level = level;
    while (T.plot.children.length) T.plot.remove(T.plot.children[0]);
    if (!level) { if (pop) fx.burst('puff', new THREE.Vector3(TILES[sq].plot[0], 0.15, TILES[sq].plot[1]), 10, { up: 0.6, spread: 1.1 }); return; }
    const b = makeBuilding(level, GROUPS[BOARD[sq].group].color);
    if (T.scenic) b.position.set(0.1, 0, -0.06);
    T.plot.add(b);
    if (pop) {
      tween(450, (k) => b.scale.setScalar(Math.max(0.01, k)), easeBack);
      const at = new THREE.Vector3(TILES[sq].plot[0], 0.12, TILES[sq].plot[1]);
      fx.burst('puff', at, 9, { up: 0.5, spread: 1.0 });
      fx.burst('star', at.clone().setY(0.5), 7, { up: 2.6, spread: 0.9 });
    }
  }
  function setMort(sq, m) {
    tiles[sq].mort = m;
    tiles[sq].top.color.copy(lin(m ? 0x9a9a9a : 0xffffff));
  }

  const poking = new Set();
  function poke(pi) { /* 被戳：開心臉、壓扁再彈起來轉一圈、頭上冒一句話 */
    const t = tokens[pi];
    if (!t || t.out || poking.has(pi)) return;
    poking.add(pi);
    const lines = (t.char || CHARACTERS[0]).poke || ['嘿！']; /* t.char 是角色資料本身（不是代號） */
    floater(pi, `💬 ${lines[Math.floor(Math.random() * lines.length)]}`, true);
    emote(pi, 'happy', 1300); sfx('tap');
    const r0 = t.g.rotation.y;
    tween(560, (k) => {
      const a = Math.sin(k * Math.PI), b = Math.sin(k * Math.PI * 2);
      t.g.scale.set(TOKEN_SCALE * (1 + 0.15 * a), TOKEN_SCALE * (1 - 0.2 * b), TOKEN_SCALE * (1 + 0.15 * a));
      t.g.rotation.y = r0 + k * Math.PI * 2;
    }).then(() => { t.g.scale.setScalar(TOKEN_SCALE); t.g.rotation.y = 0; poking.delete(pi); }); /* 休息時本來就是 0：戳到一半正好在轉圈也不會歪著 */
  }
  function floater(pi, text, good) { floatAt(tokens[pi].g.position, text, good); }
  function pokeCritter() { /* 點到草地上的石虎：被發現了，講一句話、加速溜走 */
    if (crit.t < 0 || crit.fast) return;
    if (crit.deer) { const dl = ['呦～被你看到了！', '台灣梅花鹿，墾丁社頂看得到', '鹿鹿害羞，先跳走了', '福祿到！祝你抽到好籤']; floatAt(deerC.position, `🦌 ${dl[Math.floor(Math.random() * dl.length)]}`, true); sfx('tap'); crit.fast = true; crit.deerFound++; return; } /* 第 306 輪：點到梅花鹿只講一句話，不算進「發現石虎」 */
    const lines = crit.family ? ['石虎媽媽帶小孩出來散步！', '噓～小石虎在學過馬路', '一家人一起溜走了'] : ['被你發現了！', '石虎是保育類，看看就好', '噓～別告訴別人', '開車經過要慢慢開喔'];
    const ce = new CustomEvent('critterfound', { detail: {} });
    window.dispatchEvent(ce); /* main.js 記進生涯紀錄；同步執行，剛好升級時會填 detail.up */
    floatAt(critter.position, ce.detail.up || `🐆 ${lines[Math.floor(Math.random() * lines.length)]}`, true); sfx(ce.detail.up ? 'good' : 'tap');
    crit.fast = true; crit.found++;
  }
  function pokeTurtle() { /* 第 322 輪：點到池塘的綠蠵龜 */
    if (pt.t < 0 || pt.fast) return;
    const tl = ['綠蠵龜探頭換氣！', '澎湖望安是牠們的家', '看海龜不摸不追喔', '噗通～潛下去了'];
    const p = pondT.position.clone(); p.y = 0.25;
    floatAt(p, `🐢 ${tl[Math.floor(Math.random() * tl.length)]}`, true); sfx('tap');
    pt.fast = true; pt.found++; pt.t = Math.max(pt.t, 0.85); /* 直接開始潛水 */
  }
  function floatAt(pos, text, good) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;font:900 18px ${FONT};color:${good ? '#2e9d4c' : '#e0412b'};` +
      'text-shadow:0 0 3px #fff,0 0 3px #fff,0 2px 0 #fff;transform:translate(-50%,-50%);transition:top .9s ease-out,opacity .9s ease-out;white-space:nowrap'; /* 第 284 輪：只動上飄和淡出，夾邊時 left 不要滑過去 */
    const v = pos.clone(); v.y += 0.9; v.project(camera);
    const w = stage.clientWidth, h = stage.clientHeight;
    el.style.left = `${((v.x + 1) / 2) * w}px`; el.style.top = `${((1 - v.y) / 2) * h}px`;
    overlay.appendChild(el);
    /* 第 284 輪：窄手機上棋子靠棋盤左右邊時，飄字一半跑出棋盤被切掉（例如「🧨 大樓開幕，放鞭炮！」從 -40 像素開始）：中心夾在棋盤內 */
    const half = el.offsetWidth / 2 + 4;
    if (w > half * 2) el.style.left = `${Math.min(w - half, Math.max(half, ((v.x + 1) / 2) * w))}px`;
    requestAnimationFrame(() => { el.style.top = `${((1 - v.y) / 2) * h - 46}px`; el.style.opacity = '0'; });
    setTimeout(() => el.remove(), 1000);
  }

  async function showCard(e) {
    const el = document.createElement('div');
    const fortune = e.deck === 'fortune';
    el.innerHTML = `<div style="font-size:30px">${fortune ? '🎋' : '🧧'}</div><b>${fortune ? '籤詩' : '紅包'}</b><div style="margin-top:6px">${String(e.text).replace(/[<>&]/g, '')}</div>`; // 文字可能是連線房主傳來的，不當網頁內容
    el.style.cssText = `position:absolute;left:50%;top:44%;width:62%;max-width:260px;padding:14px 12px;text-align:center;font:600 15px ${FONT};` +
      `color:#3b2f2a;background:${fortune ? '#fff7d6' : '#ffe3df'};border:3px solid #3b2f2a;border-radius:16px;box-shadow:0 5px 0 #3b2f2a;` +
      'transform:translate(-50%,-50%) scale(.3) rotate(-8deg);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1) rotate(0)'; el.style.opacity = '1'; });
    await wait(1500);
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }

  /* 骰子對決：棋盤上的兩顆骰子一起擲（左邊是出卡的人、右邊是對手），再跳結果卡；贏的開心、輸的難過 */
  /* 第 372 輪：尾牙抽獎：中間跳一張卡，列出每個人擲幾點（主辦人 +1），中獎的亮著、沒中的變淡 */
  async function showRaffle(e) {
    const nm = (p) => `${tokens[p].char.icon}${tokens[p].char.name}`;
    const col = (r) => { const me = e.win.includes(r.p); return `<div style="flex:1;opacity:${me ? 1 : 0.45}"><div style="font-size:12px">${nm(r.p)}</div><div style="font-size:30px;line-height:1.1">${r.d}${r.p === e.p ? '<span style="font-size:13px">+1</span>' : ''}</div><div style="font-size:11px">${me ? '🎊 中獎' : '　'}</div></div>`; };
    const el = document.createElement('div');
    el.innerHTML = `<div style="font-size:13px">🎊 尾牙抽獎</div><div style="display:flex;align-items:flex-start;gap:4px;margin-top:4px">${e.rolls.map(col).join('')}</div>` +
      `<div style="margin-top:4px;font-size:14px">${e.win.map(nm).join('、')} ${e.win.length > 1 ? `同分，各領 $${e.each}` : `抽中 $${e.each}！`}</div>`;
    el.style.cssText = `position:absolute;left:50%;top:40%;width:250px;padding:10px 8px;text-align:center;font:800 16px ${FONT};` +
      'color:#3b2f2a;background:linear-gradient(#fffdf2,#ffe9b8);border:3px solid #3b2f2a;border-radius:14px;box-shadow:0 5px 0 #3b2f2a;' +
      'transform:translate(-50%,-50%) scale(.3);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    el.className = 'rafflebox';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1)'; el.style.opacity = '1'; });
    for (const r of e.rolls) emote(r.p, e.win.includes(r.p) ? 'happy' : 'sad');
    sfx('good');
    await wait(1700);
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }
  async function showDuel(e) {
    await rollDice(e.d1, e.d2);
    const A = tokens[e.p].char, B = tokens[e.target].char, W = e.win >= 0 ? tokens[e.win].char : null;
    const side = (c, d, me) => `<div style="flex:1;opacity:${e.win >= 0 && !me ? 0.45 : 1}"><div style="font-size:12px">${c.icon}${c.name}</div><div style="font-size:34px;line-height:1.1">${d}</div></div>`;
    const el = document.createElement('div');
    el.innerHTML = `<div style="font-size:13px">⚔️ 骰子對決</div><div style="display:flex;align-items:center;gap:4px;margin-top:4px">${side(A, e.d1, e.win === e.p)}<b style="font-size:14px">VS</b>${side(B, e.d2, e.win === e.target)}</div>` +
      `<div style="margin-top:4px;font-size:14px">${W ? `${W.icon}${W.name} 贏${e.amt ? ` $${e.amt}` : ''}！` : '平手，不算'}</div>`;
    el.style.cssText = `position:absolute;left:50%;top:40%;width:200px;padding:10px 8px;text-align:center;font:800 16px ${FONT};` +
      'color:#3b2f2a;background:linear-gradient(#fffdf2,#ffe9b8);border:3px solid #3b2f2a;border-radius:14px;box-shadow:0 5px 0 #3b2f2a;' +
      'transform:translate(-50%,-50%) scale(.3);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1)'; el.style.opacity = '1'; });
    if (e.win >= 0) { emote(e.win, 'happy'); emote(e.win === e.p ? e.target : e.p, 'sad'); sfx('good'); }
    await wait(1300);
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }

  /* 第 284 輪：交換禮物：兩個人中間秀一張禮物卡，先秀各自送出幾張、禮物盒轉一圈，再換成各自拿到幾張；拿到比較多的人開心 */
  async function showExchange(e) {
    const A = tokens[e.p] && tokens[e.p].char, B = tokens[e.target] && tokens[e.target].char;
    if (!A || !B) return;
    const n = (k) => Math.max(0, Math.min(9, Number(k) || 0));
    const cards = (k) => (n(k) ? '🃏'.repeat(n(k)) : '<span style="font-size:13px">空手</span>');
    const side = (c, k) => `<div style="flex:1"><div style="font-size:12px">${c.icon}${c.name}</div><div class="exc" style="font-size:18px;line-height:1.3;min-height:24px">${cards(k)}</div></div>`;
    const el = document.createElement('div');
    el.innerHTML = `<div style="font-size:13px">🎀 交換禮物</div><div style="display:flex;align-items:center;gap:4px;margin-top:4px">${side(A, e.gave)}<b class="exbox" style="font-size:26px;display:inline-block;transition:transform .45s">🎁</b>${side(B, e.got)}</div>` +
      `<div class="exmsg" style="margin-top:4px;font-size:14px">一起交換！</div>`;
    el.style.cssText = `position:absolute;left:50%;top:40%;width:220px;padding:10px 8px;text-align:center;font:800 16px ${FONT};` +
      'color:#3b2f2a;background:linear-gradient(#fff6f8,#ffd6e2);border:3px solid #3b2f2a;border-radius:14px;box-shadow:0 5px 0 #3b2f2a;' +
      'transform:translate(-50%,-50%) scale(.3);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1)'; el.style.opacity = '1'; });
    sfx('card');
    await wait(650);
    const box = el.querySelector('.exbox'), sides = el.querySelectorAll('.exc');
    if (box) box.style.transform = 'rotate(360deg) scale(1.25)';
    await wait(450);
    if (sides.length === 2) { sides[0].innerHTML = cards(e.got); sides[1].innerHTML = cards(e.gave); }
    const msg = el.querySelector('.exmsg');
    if (msg) msg.textContent = n(e.got) === n(e.gave) ? '一樣多，看運氣！' : `${(n(e.got) > n(e.gave) ? A : B).icon}${(n(e.got) > n(e.gave) ? A : B).name} 多拿 ${Math.abs(n(e.got) - n(e.gave))} 張！`;
    if (n(e.got) !== n(e.gave)) { const w = n(e.got) > n(e.gave) ? e.p : e.target; emote(w, 'happy'); emote(w === e.p ? e.target : e.p, 'sad'); sfx('good'); }
    else { emote(e.p, 'happy'); emote(e.target, 'happy'); }
    floater(e.p, `🎀 ＋${n(e.got)} 張`, n(e.got) >= n(e.gave)); floater(e.target, `🎀 ＋${n(e.gave)} 張`, n(e.gave) >= n(e.got));
    await wait(1100);
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }

  /* 台灣冷知識題目卡：抽到時秀題目和三個選項（跟回答按鈕同樣順序），大家可以一起猜；
     作答後再秀一次，選的那個標綠（對）或紅（錯），答錯也把正確答案標綠。題號、順序是連線傳來的，先檢查 */
  async function showQuiz(e) {
    const z = QUIZ[e.q], who = tokens[e.p] && tokens[e.p].char;
    if (!z || !who) return;
    const done = e.t === 'quiz', ord = Array.isArray(e.order) && e.order.length === 3 && e.order.every((k) => k === 0 || k === 1 || k === 2) ? e.order : [0, 1, 2];
    const opt = (k) => {
      const bg = done && k === 0 ? '#c8f0d2' : done && k === e.pick ? '#ffd0c8' : '#fff';
      return `<div style="margin-top:4px;padding:4px 6px;border:2px solid #3b2f2a;border-radius:8px;background:${bg};font-size:14px">${z.a[k]}${done && k === e.pick ? (e.ok ? ' ✅' : ' ❌') : ''}</div>`;
    };
    const el = document.createElement('div');
    el.innerHTML = `<div style="font-size:12px">🧠 台灣冷知識｜${who.icon}${who.name}${done ? (e.ok ? ' 答對了！' : ' 答錯了') : ' 被考了'}</div><div style="margin:4px 0 2px;font-size:15px">${z.q}</div>${ord.map(opt).join('')}`;
    el.style.cssText = `position:absolute;left:50%;top:42%;width:min(250px,72%);padding:10px 10px 12px;text-align:center;font:800 15px ${FONT};` +
      'color:#3b2f2a;background:linear-gradient(#fffdf2,#e8f4ff);border:3px solid #3b2f2a;border-radius:14px;box-shadow:0 5px 0 #3b2f2a;' +
      'transform:translate(-50%,-50%) scale(.3);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1)'; el.style.opacity = '1'; });
    if (done) emote(e.p, e.ok ? 'happy' : 'sad');
    await wait(done ? 1500 : 1400);
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }

  // 用道具卡：畫面中間跳出卡片
  async function showItem(e) {
    const it = ITEMS[e.card], who = tokens[e.p].char;
    const el = document.createElement('div');
    el.innerHTML = `<div style="font-size:34px;line-height:1.1">${it.icon}</div><b>${it.name}</b><div style="margin-top:4px;font-size:12px;font-weight:600">${who.icon}${who.name} 使用</div>`;
    el.style.cssText = `position:absolute;left:50%;top:40%;width:130px;padding:12px 8px;text-align:center;font:800 16px ${FONT};` +
      'color:#3b2f2a;background:linear-gradient(#fffdf2,#ffe9b8);border:3px solid #3b2f2a;border-radius:14px;box-shadow:0 5px 0 #3b2f2a;' +
      'transform:translate(-50%,-50%) scale(.3) rotate(10deg);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1) rotate(0)'; el.style.opacity = '1'; });
    emote(e.p, 'happy');
    fx.burst('star', above(e.p, 0.8), 6, { up: 2.2, spread: 0.8 });
    await wait(1000);
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }

  // 路障
  const blockMeshes = new Map();
  function setBlock(sq, on, pop) {
    if (on === blockMeshes.has(sq)) return;
    if (!on) { scene.remove(blockMeshes.get(sq)); blockMeshes.delete(sq); }
    else {
      const g = new THREE.Group();
      for (const s of [-1, 1]) g.add(box(0.05, 0.3, 0.05, std(0x6b4a2b), s * 0.26, 0.15, 0));
      for (let i = 0; i < 4; i++) g.add(box(0.15, 0.14, 0.06, std(i % 2 ? 0xffffff : 0xff7a1a), -0.225 + i * 0.15, 0.27, 0));
      addOutline(g, 0.01, 0.1);
      g.position.set(TILES[sq].x, 0.16, TILES[sq].z - 0.18);
      scene.add(g); blockMeshes.set(sq, g);
      if (pop) tween(350, (k) => g.scale.setScalar(Math.max(0.01, k)), easeBack);
    }
    if (pop) fx.burst('puff', new THREE.Vector3(TILES[sq].x, 0.25, TILES[sq].z - 0.18), 7, { up: 0.5, spread: 0.9 });
  }

  // 神明：圓牌子（好神金邊、壞神紫邊），在格子上飄著等人；附身後縮小跟在角色頭上
  const godTexCache = {};
  const godTex = (id) => (godTexCache[id] ||= canvasTex(128, 128, (x) => {
    const good = GODS[id].good;
    x.fillStyle = good ? '#e0a020' : '#6a4a9a'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill();
    x.fillStyle = good ? '#fff6cf' : '#e9defa'; x.beginPath(); x.arc(64, 64, 50, 0, 7); x.fill();
    x.font = '68px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(GODS[id].icon, 64, 70);
  }));
  const godSprite = (id, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: godTex(id), depthTest: false }));
    s.scale.setScalar(size); s.renderOrder = 5;
    return s;
  };
  const boardGods = new Map(); // sq → sprite
  function setBoardGod(sq, id, pop) {
    const old = boardGods.get(sq);
    if (old && old.userData.id === id) return;
    if (old) { scene.remove(old); boardGods.delete(sq); }
    if (!id) return;
    const s = godSprite(id, 0.8);
    s.userData = { id, phase: sq * 1.7 };
    s.position.set(TILES[sq].x, 1.0, TILES[sq].z);
    scene.add(s); boardGods.set(sq, s);
    if (pop) {
      tween(450, (k) => s.scale.setScalar(Math.max(0.01, 0.8 * k)), easeBack);
      fx.burst(GODS[id].good ? 'star' : 'puff', s.position.clone(), 8, { up: 1.6, spread: 1.0, color: GODS[id].good ? 0xffffff : 0xb9a0e8 });
    }
  }
  function setTokenGod(pi, id) {
    const t = tokens[pi];
    if (!t || (t.god ? t.god.userData.id : null) === (id || null)) return;
    if (t.god) { t.g.remove(t.god); t.god = null; }
    if (t.wheels) { t.g.remove(t.wheels); t.wheels = null; } /* 第 360 輪：換神明或神明離開，風火輪一起收 */
    if (!id) return;
    t.god = godSprite(id, 0.34);
    t.god.userData = { id };
    t.god.position.set(0.2, 1.02, 0);
    t.g.add(t.god);
    if (id === 'santaizi') { /* 第 360 輪：電音三太子附身，腳下一對風火輪一直轉（幾何、材質大家共用，不用 dispose） */
      wheelGeo ||= new THREE.TorusGeometry(0.11, 0.032, 8, 20);
      wheelMat ||= std(0xff7a1a, { emissive: lin(0xff3a00), emissiveIntensity: 0.85, roughness: 0.4 });
      const wg = new THREE.Group();
      for (const s of [-1, 1]) { const w = new THREE.Mesh(wheelGeo, wheelMat); w.rotation.x = Math.PI / 2; w.position.set(s * 0.14, 0.05, 0); wg.add(w); }
      wg.userData = { fire: 0 }; t.wheels = wg; t.g.add(wg);
    }
  }
  let wheelGeo = null, wheelMat = null;
  /* 第 275 輪：廟口擲筊。筊＝扁扁的半顆蛋：平面朝上、圓面朝上。一平一圓＝聖筊；兩個平面＝笑筊；兩個圓面＝陰筊 */
  let jiaoParts = null;
  function makeJiao() {
    if (!jiaoParts) {
      const dome = new THREE.SphereGeometry(0.5, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      const cap = new THREE.CircleGeometry(0.5, 16); cap.rotateX(Math.PI / 2); /* 平面朝下（筊的平面） */
      jiaoParts = { dome, cap, round: std(0xb3241c, { roughness: 0.45 }), flat: std(0xf08a5d, { roughness: 0.6 }) };
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(jiaoParts.dome, jiaoParts.round), new THREE.Mesh(jiaoParts.cap, jiaoParts.flat));
    g.scale.set(0.26, 0.09, 0.12);
    return g;
  }
  async function throwJiao(e) {
    const t = tokens[e.p];
    if (!t || t.out) return;
    const n = Math.max(1, Math.min(3, e.tries | 0)), base = t.g.position.clone();
    for (let i = 0; i < n; i++) {
      const last = i === n - 1, laugh = (e.p + i) % 2 === 0;
      const faces = last ? [true, false] : laugh ? [true, true] : [false, false]; /* true＝平面朝上 */
      const pair = faces.map((flatUp, k) => {
        const g = makeJiao(), side = k ? 1 : -1;
        const from = above(e.p, 1.15).add(new THREE.Vector3(side * 0.05, 0, 0));
        const to = new THREE.Vector3(base.x + side * 0.15, 0.17 + (flatUp ? 0.045 : 0), base.z + 0.3 + k * 0.04);
        const endX = flatUp ? Math.PI : 0, endY = side * 0.5 + i * 0.7, spin = (3 + k) * Math.PI * 2;
        g.position.copy(from); scene.add(g);
        return { g, from, to, endX, endY, spin };
      });
      await tween(430, (k) => pair.forEach((j) => {
        j.g.position.lerpVectors(j.from, j.to, k); j.g.position.y += Math.sin(k * Math.PI) * 0.25;
        j.g.rotation.set(j.endX + (1 - k) * j.spin, j.endY + (1 - k) * 2, (1 - k) * 1.2);
      }), (k) => 1 - (1 - k) * (1 - k));
      sfx('jiao');
      floatAt(pair[0].to.clone().setY(0.5), last ? '🙏 聖筊！' : laugh ? '😆 笑筊，再擲一次' : '😶 陰筊，再擲一次', last);
      if (last) { fx.burst('star', pair[0].to.clone().setY(0.3), 6, { up: 1.6, spread: 0.5 }); emote(e.p, 'happy'); }
      await wait(last ? 520 : 380);
      pair.forEach((j) => scene.remove(j.g));
    }
  }
  async function showGod(e) {
    const G = GODS[e.id], spr = e.sq != null ? boardGods.get(e.sq) : null;
    if (spr) { // 從格子飛到角色頭上
      boardGods.delete(e.sq);
      const a = spr.position.clone(), b = above(e.p, 1.0);
      await tween(420, (k) => { spr.position.lerpVectors(a, b, k); spr.position.y += Math.sin(k * Math.PI) * 0.5; spr.scale.setScalar(0.8 - 0.4 * k); }, easeOut);
      scene.remove(spr);
    } else if (e.from != null) {
      setTokenGod(e.from, null);
      fx.fly(G.good ? 'star' : 'puff', above(e.from, 0.9), above(e.p, 0.9), 8);
      emote(e.from, 'happy');
      await wait(420);
    }
    setTokenGod(e.p, e.id);
    floater(e.p, `${G.icon} ${G.name}附身`, G.good); emote(e.p, G.good ? 'happy' : 'sad', 1800);
    fx.burst(G.good ? 'star' : 'puff', above(e.p, 0.9), 10, { up: 2.2, spread: 0.9, color: G.good ? 0xffffff : 0xb9a0e8 });
    await wait(650);
  }
  // 目的地：格子上方一個會跳的紅色標記
  const goalPin = new THREE.Sprite(new THREE.SpriteMaterial({
    depthTest: false,
    map: canvasTex(128, 160, (x) => {
      x.fillStyle = '#e0412b'; x.beginPath(); x.moveTo(64, 158); x.lineTo(22, 86); x.lineTo(106, 86); x.closePath(); x.fill();
      x.beginPath(); x.arc(64, 62, 58, 0, 7); x.fill();
      x.fillStyle = '#fffdf2'; x.beginPath(); x.arc(64, 62, 46, 0, 7); x.fill();
      x.font = '62px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🎯', 64, 67);
    }),
  }));
  goalPin.scale.set(1.12, 1.4, 1); goalPin.renderOrder = 6; goalPin.visible = false; scene.add(goalPin);
  function setGoal(sq, pop) {
    goalPin.visible = sq != null && sq >= 0;
    if (!goalPin.visible) return;
    goalPin.position.set(TILES[sq].x, 1.25, TILES[sq].z);
    if (pop) {
      tween(500, (k) => goalPin.scale.set(1.12 * Math.max(0.01, k), 1.4 * Math.max(0.01, k), 1), easeBack);
      fx.burst('star', new THREE.Vector3(TILES[sq].x, 0.5, TILES[sq].z), 10, { up: 2.6, spread: 1.0 });
    }
  }
  // 貧窮神：紫色圓牌，跟在被纏上的角色頭上（在神明牌的另一邊）
  const poorTex = canvasTex(128, 128, (x) => {
    x.fillStyle = '#4a2f7a'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill();
    x.fillStyle = '#d9c8f5'; x.beginPath(); x.arc(64, 64, 50, 0, 7); x.fill();
    x.font = '68px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('👻', 64, 70);
  });
  function setTokenPoor(pi, on) {
    const t = tokens[pi];
    if (!t || !!t.poor === !!on) return;
    if (t.poor) { t.g.remove(t.poor); t.poor = null; return; }
    t.poor = new THREE.Sprite(new THREE.SpriteMaterial({ map: poorTex, depthTest: false }));
    t.poor.scale.setScalar(0.4); t.poor.renderOrder = 5; t.poor.position.set(-0.2, 1.05, 0);
    t.g.add(t.poor);
  }
  async function showPoor(e) {
    if (e.from != null && tokens[e.from] && !tokens[e.from].out) {
      setTokenPoor(e.from, false);
      fx.fly('puff', above(e.from, 0.9), above(e.p, 0.9), 8);
      emote(e.from, 'happy');
      await wait(420);
    }
    tokens.forEach((_, i) => setTokenPoor(i, i === e.p));
    floater(e.p, e.mini ? '👻 小遊戲墊底，貧窮神來了' : e.pass ? '👻 被甩到貧窮神' : '👻 貧窮神纏上了', false); emote(e.p, 'sad', 1800);
    fx.burst('puff', above(e.p, 0.9), 10, { up: 2.0, spread: 0.9, color: 0xb9a0e8 });
    await wait(700);
  }
  const POOR_ACT = { blocked: '🌊 媽祖擋下貧窮神', nap: '👻 貧窮神睡過頭', card: '👻 弄丟一張卡', sell: '👻 建築被賤賣', eat: '👻 亂花你的錢' };

  // 新聞快報：畫面中間的大字卡
  async function showNews(e) {
    const n = NEWS[e.id];
    const el = document.createElement('div');
    el.innerHTML = `<div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#fff;background:#e0412b;border-radius:999px;display:inline-block;padding:1px 10px">📰 新聞快報</div>` +
      `<div style="font-size:36px;line-height:1.2;margin-top:4px">${n.icon}</div><b style="font-size:19px">${n.name}</b>` +
      `<div style="margin-top:4px;font-size:14px;font-weight:600">${e.id === 'fest' ? `「${GROUPS[e.group].name}」區過路費加倍` : n.desc}${n.rounds ? `｜${n.rounds} 輪` : ''}</div>`;
    el.style.cssText = `position:absolute;left:50%;top:42%;width:70%;max-width:280px;padding:12px;text-align:center;font:800 16px ${FONT};` +
      'color:#3b2f2a;background:#fffdf2;border:3px solid #3b2f2a;border-radius:16px;box-shadow:0 5px 0 #3b2f2a;' +
      'transform:translate(-50%,-50%) scale(.3);opacity:0;transition:all .25s cubic-bezier(.3,1.5,.5,1)';
    overlay.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-50%) scale(1)'; el.style.opacity = '1'; });
    focusGoal.set(0, 0, HOME_Z); zoomGoal = 1;
    const sky = NEWS_SKY[e.id]; /* 有錢掉下來的新聞：整個棋盤上空下紅包／金幣 */
    if (sky) {
      for (let k = 0; k < sky.n; k++) {
        const at = new THREE.Vector3((Math.random() - 0.5) * L * 0.85, 4 + Math.random() * 1.5, (Math.random() - 0.5) * L * 0.85);
        fx.burst(sky.kind, at, 1, { up: sky.up ?? -1.5, spread: 0.3, delay: k * (sky.gap ?? 0.035), life: 1.8, size: sky.size, ...(sky.color ? { color: sky.color } : {}) });
      }
      setTimeout(() => sfx(sky.sound || 'coin'), 500); setTimeout(() => sfx(sky.sound || 'coin'), 900);
    }
    if (e.id === 'fest' && e.group) setFest(e.group, true); /* 夜市嘉年華：那一區掛燈籠 */
    if (e.id === 'tour') { tourOn = true; nextFlash = 0; }
    if (SIGNS[e.id]) setNewsSigns(lastState, true, e.id); /* 建材降價／返鄉潮／工資調漲／週年慶：棋盤插提醒牌子 */
    if (e.id === 'jam') { setJam(true); sfx('tap'); setTimeout(() => sfx('tap'), 160); } /* 連假大塞車：車子開出來，叭叭 */
    if (e.id === 'dark') { /* 大停電：燈閃兩下就暗掉，大家嚇一跳 */
      setBlackout(true, true);
      setTimeout(() => tokens.forEach((t, k) => { if (!t.out) emote(k, 'sad', 1500); }), 360);
    }
    if (e.id === 'fireworks') { /* 第 278 輪：跨年煙火：卡片上面倒數 3、2、1，接著棋盤上空一朵一朵炸開（六種顏色） */
      const cd = document.createElement('div');
      cd.style.cssText = `position:absolute;left:50%;top:calc(42% - 96px);transform:translate(-50%,-100%);white-space:nowrap;font:900 44px ${FONT};color:#fff;text-shadow:0 3px 0 #3b2f2a,0 0 14px #ff6f00;pointer-events:none`;
      overlay.appendChild(cd);
      ['3', '2', '1', '🎆 跨年快樂！'].forEach((s, k) => setTimeout(() => { cd.textContent = s; sfx(k < 3 ? 'step' : 'pao'); }, 150 + k * 330));
      setTimeout(() => cd.remove(), 2500);
      const COL = [0xff5252, 0xffd740, 0x40c4ff, 0xff80ab, 0x69f0ae, 0xffab40];
      for (let k = 0; k < 7; k++) { /* 太高、太小在畫面上看不到：壓在棋盤正上方 2.4～3.6、放大 */
        const at = new THREE.Vector3((Math.random() - 0.5) * L * 0.7, 2.4 + Math.random() * 1.2, (Math.random() - 0.5) * L * 0.6), c = COL[k % COL.length], d = 1.15 + k * 0.19;
        fx.burst('star', at, 14, { up: 0.8, spread: 2.8, delay: d, color: c, size: 3.8, life: 1.1 });
        fx.burst('bit', at, 10, { up: 0.5, spread: 3.2, delay: d, color: c, size: 3.6 });
      }
      setTimeout(() => sfx('pao'), 1900);
    }
    if (e.id === 'wind') for (let k = 0; k < 36; k++) setTimeout(() => { /* 大風吹：深綠葉、黃葉、白色風痕從左邊橫掃到右邊（淺綠會跟草地混在一起） */
      const z = (Math.random() - 0.5) * L * 0.8, y = 0.7 + Math.random() * 1.8;
      fx.fly('bit', new THREE.Vector3(-L * 0.55, y, z), new THREE.Vector3(L * 0.55, y + 0.3, z + (Math.random() - 0.5) * 2), 1, { color: [0x1e7a34, 0xf2b630, 0xf4fbe8][k % 3], size: 2.6 });
    }, k * 40);
    await wait(e.id === 'fireworks' ? 2600 : 1700); /* 煙火放完再收卡片 */
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }

  async function jump(pi, to) {
    zoomGoal = 1; focusGoal.set(0, 0, HOME_Z);
    await hop(pi, to, 750, 2.4);
    await wait(120);
  }
  const STATUS = { slow: '🐢 烏龜卡', stay: '⏸️ 停留卡', free: '🎫 免費通行', boost: '✨ 過路費加倍', shield: '🛡️ 護身符',
    slowHit: '🐢 只走 1 步', jamHit: '🚗 塞車少走', runHit: '🏃 路跑衝刺 +2', bikeHit: '🚲 多騎 2 步', wheelHit: '🕺 風火輪 +2', again: '🍀 再擲一次！', stayHit: '⏸️ 留在原地', freeHit: '🎫 免付過路費', dodge: '🐆 溜走了！免付過路費', godFree: '💰 財神爺免過路費', mazuSave: '🌊 媽祖保佑', saoLose: '☄️ 掉了一張卡', mosinBack: '👣 鬼打牆，往回走', reverseBack: '🔙 倒車，往回走' };

  async function rollDice(d1, d2) {
    focusGoal.set(0, 0, HOME_Z); zoomGoal = 1;
    const spins = dice.map(() => [6 + Math.random() * 6, 6 + Math.random() * 6, 4 + Math.random() * 6]);
    await tween(750, (k) => {
      dice.forEach((m, i) => {
        const r = DIE_ROT[i ? d2 : d1], q = (1 - k) ** 2;
        m.rotation.set(r[0] + spins[i][0] * q, r[1] + spins[i][1] * q, r[2] + spins[i][2] * q);
        m.position.y = 0.31 + Math.abs(Math.sin(k * Math.PI * 2.5)) * (1 - k) * 1.6;
        m.position.x = DICE_X + m.userData.home * (1 + (1 - k) * 1.2);
      });
    });
    dice.forEach((m) => fx.burst('puff', new THREE.Vector3(m.position.x, 0.08, m.position.z), 3, { up: 0.3, spread: 0.7, size: 0.7 }));
    await wait(280);
  }

  async function hop(pi, to, ms, height = 0.35) {
    const g = tokens[pi].g, a = g.position.clone(), b = slotPos(pi, to);
    await tween(ms, (k) => {
      g.position.lerpVectors(a, b, k);
      g.position.y = b.y + Math.sin(k * Math.PI) * height;
      const sq = 1 + Math.sin(k * Math.PI) * 0.12;
      g.scale.set(TOKEN_SCALE / sq, TOKEN_SCALE * sq, TOKEN_SCALE / sq);
    });
    tokens[pi].pos = to;
    fx.burst('puff', new THREE.Vector3(b.x, 0.14, b.z), 2, { up: 0.25, spread: 0.5, size: 0.55 });
  }

  async function moveToken(pi, path) {
    const ms = path.length > 12 ? 70 : 150;
    zoomGoal = 0.72;
    for (const sq of path) {
      focusGoal.set(TILES[sq].x * 0.55, 0, TILES[sq].z * 0.55 + HOME_Z * 0.45);
      await hop(pi, sq, ms);
      sfx('step'); // 每落一格「噠」一聲
    }
    await wait(120);
  }

  /* 第 279 輪：走到有別人站著的格子，兩邊打個招呼（只跟一個人講；台詞輪流換） */
  let meetN = 0, rentN = 0, homeN = 0, questFx = 0; /* rentN：第 344 輪地主台詞輪到第幾句 */
  async function meet(pi, sq) {
    const T = TILES[sq];
    if (!T || !tokens[pi] || tokens[pi].out) return;
    const k = tokens.findIndex((t, j) => j !== pi && t && !t.out && t.g.visible &&
      Math.abs(t.g.position.x - T.x) <= T.w / 2 + 0.05 && Math.abs(t.g.position.z - T.z - 0.12) <= T.d / 2 + 0.05);
    if (k < 0) return;
    const team = !!(lastState && lastState.teams && lastState.teams[pi] === lastState.teams[k]);
    const [a, b] = team ? MEET_TEAMS[meetN++ % MEET_TEAMS.length] : MEET_LINES[meetN++ % MEET_LINES.length]; /* 第 340 輪：隊友也輪流講 */
    floater(pi, a, true); emote(pi, 'happy');
    await wait(260);
    floater(k, b, true); emote(k, 'happy');
    await wait(420);
  }

  /* 第 280 輪：每打卡滿 5 個景點，相機喀嚓一下（白光一閃）＋飄字 */
  async function snap(pi, n) {
    if (!tokens[pi] || tokens[pi].out) return;
    const fl = document.createElement('div');
    fl.style.cssText = 'position:absolute;inset:0;background:#fff;opacity:.75;transition:opacity .4s ease-out;pointer-events:none';
    overlay.appendChild(fl);
    setTimeout(() => { fl.style.opacity = '0'; }, 40);
    setTimeout(() => fl.remove(), 600);
    sfx('shutter');
    floater(pi, `📷 打卡第 ${n} 個景點`, true); emote(pi, 'happy');
    await wait(560);
  }

  /* 第 282 輪：新聞「懸賞第一名」——追上第一名，警笛響、頭上飄字，第一名哭臉 */
  async function caught(e) {
    if (!tokens[e.p] || tokens[e.p].out) return;
    sfx('siren');
    floater(e.p, e.amt > 0 ? `🚨 抓到第一名！+$${e.amt}` : '🚨 抓到第一名！（他沒現金）', true); emote(e.p, 'happy');
    if (tokens[e.lead] && !tokens[e.lead].out) emote(e.lead, 'sad');
    await wait(640);
  }

  /* 第 281 輪：獼猴擲出同點，原地往上翻一個跟斗 */
  async function flip(pi) {
    const g = tokens[pi] && tokens[pi].g; if (!g) return;
    const y0 = g.position.y, r0 = g.rotation.x;
    sfx('card');
    await tween(560, (k) => { g.rotation.x = r0 - k * Math.PI * 2; g.position.y = y0 + Math.sin(k * Math.PI) * 0.55; }, (t) => t * t * (3 - 2 * t));
    g.rotation.x = r0; g.position.y = y0;
    fx.burst('star', above(pi, 0.3), 6, { up: 1.2, spread: 0.6 });
  }

  async function flyToJail(pi) {
    const g = tokens[pi].g;
    focusGoal.set(TILES[CONFIG.jailSquare].x * 0.3, 0, TILES[CONFIG.jailSquare].z * 0.3);
    emote(pi, 'sad', 2600);
    const spin = tween(800, (k) => { g.rotation.y = k * Math.PI * 6; });
    await hop(pi, CONFIG.jailSquare, 800, 2.2);
    await spin; g.rotation.y = 0;
    tokens[pi].swirl.visible = true;
  }

  async function fall(pi) {
    const g = tokens[pi].g;
    emote(pi, 'sad', 5000);
    fx.burst('puff', g.position.clone().setY(0.3), 8, { up: 0.5, spread: 0.9 });
    await tween(600, (k) => { g.rotation.z = k * Math.PI / 2; g.position.y = 0.16 + k * 0.1; });
    await tween(400, (k) => g.scale.setScalar(Math.max(0.01, (1 - k) * TOKEN_SCALE)));
    g.visible = false; tokens[pi].out = true;
  }

  // ───────── 對外介面 ─────────
  let epoch = 0;
  function reset(state) {
    epoch++;
    tokens.forEach((t) => { clearTimeout(t.faceTimer); scene.remove(t.g); });
    for (const sq of [...boardGods.keys()]) setBoardGod(sq, null, false);
    winner = -1;
    tokens = state.players.map((p, pi) => {
      const char = CHARACTERS.find((c) => c.id === p.char) || CHARACTERS[0]; /* 認不得的角色（新舊版本混著連線）當西瓜君，模型和名字才對得上 */
      const g = makeChar(char.id);
      if (XMAS) { /* 戴在模型最高點（貓、熊的耳朵之間）稍微往下，王冠改放在帽子上面 */
        g.updateMatrixWorld(true);
        const top = new THREE.Box3().setFromObject(g).max.y, hat = santaHat();
        hat.position.set(0.02, top - 0.08, 0); g.add(hat); g.userData.crownY = top + 0.42;
      }
      g.scale.setScalar(TOKEN_SCALE);
      const swirl = new THREE.Sprite(new THREE.SpriteMaterial({
        map: canvasTex(96, 96, (x) => { x.font = '72px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🌀', 48, 52); }),
        depthTest: false,
      }));
      swirl.scale.setScalar(0.34); swirl.position.y = 0.92; swirl.visible = false; g.add(swirl);
      scene.add(g);
      return { g, char, pos: p.pos, out: false, swirl, god: null, poor: null, blink: 1 + Math.random() * 3, faceTimer: 0 };
    });
    sync(state);
  }

  // 彩券行頭頂的頭獎看板：頭獎累積到 900 以上才掛出來，數字變了才重畫
  let jackSign = null, jackShown = 0;
  function setJackpot(n) {
    const show = Number.isFinite(n) && n >= 900 ? Math.round(n) : 0;
    if (show === jackShown) return;
    jackShown = show;
    if (jackSign) { scene.remove(jackSign); jackSign.material.map.dispose(); jackSign.material.dispose(); jackSign = null; }
    if (!show) return;
    const sq = BOARD.findIndex((s) => s.type === 'lotto');
    if (sq < 0 || !TILES[sq]) return;
    const tex = canvasTex(256, 96, (x, w, h) => {
      x.fillStyle = '#c0392b'; x.beginPath(); x.roundRect(4, 4, w - 8, h - 8, 18); x.fill();
      x.strokeStyle = '#ffd400'; x.lineWidth = 6; x.stroke();
      x.fillStyle = '#ffffff'; x.font = `900 26px ${FONT}`; x.textAlign = 'center'; x.fillText('🎰 彩券頭獎', w / 2, 38);
      x.fillStyle = '#ffe14d'; x.font = `900 36px ${FONT}`; x.fillText(`$${show}`, w / 2, 80);
    });
    jackSign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    jackSign.scale.set(2.2, 0.82, 1);
    jackSign.position.set(TILES[sq].x, 1.7, TILES[sq].z);
    jackSign.renderOrder = 5;
    scene.add(jackSign);
  }
  // 天色：打到後半段，天空和陽光慢慢轉成黃昏（最後一回合最橘）；回到第 1 回合又是白天
  const DAY = { sky: new THREE.Color(SKY), sun: new THREE.Color(0xfff0d6), hemi: new THREE.Color(0xffffff) };
  const DUSK = { sky: new THREE.Color(0xf6b98c), sun: new THREE.Color(0xffa860), hemi: new THREE.Color(0xffd9b8) };
  let duskShown = -1;
  let finale = false, nextFw = 0; /* 最後一回合：黃昏的天空不時放煙火 */
  let blackK = 0, blackOn = false, blackTimers = []; /* 大停電：0＝正常、1＝最暗（新聞那一輪整個棋盤暗下來） */
  const NIGHT = new THREE.Color(0x26304a);
  function applyLight() { /* 天色＝白天→黃昏（照回合）再疊上停電的暗 */
    const d = Math.max(0, duskShown);
    scene.background.copy(DAY.sky).lerp(DUSK.sky, d).lerp(NIGHT, blackK * 0.8);
    scene.fog.color.copy(scene.background);
    sun.color.copy(DAY.sun).lerp(DUSK.sun, d); sun.intensity = (1.9 - 0.35 * d) * (1 - 0.85 * blackK);
    hemi.color.copy(DAY.hemi).lerp(DUSK.hemi, d); hemi.intensity = 0.7 * (1 - 0.6 * blackK);
    scene.environmentIntensity = 0.3 * (1 - 0.7 * blackK);
  }
  function setBlackout(on, flick) { /* flick：燈先閃幾下再暗（電來的時候也閃一下再亮） */
    if (on === blackOn) return;
    blackOn = on; blackTimers.forEach(clearTimeout); blackTimers = [];
    const seq = !flick ? [on ? 1 : 0] : on ? [0.85, 0.15, 1, 0.35, 1] : [0.4, 1, 0];
    seq.forEach((k, i) => { const f = () => { blackK = k; applyLight(); }; if (flick) blackTimers.push(setTimeout(f, i * 120)); else f(); });
  }
  function setDusk(state) {
    const total = Math.max(2, state.maxRounds || 2), r = Math.min(total, Math.max(1, state.round || 1));
    finale = state.phase !== 'over' && (state.round || 1) >= total;
    const d = Math.round(Math.max(0, Math.min(1, ((r - 1) / (total - 1) - 0.55) / 0.45)) * 20) / 20; // 前 55% 是白天，之後線性轉黃昏
    if (d === duskShown) return;
    duskShown = d;
    applyLight();
  }
  // 「差一塊就集滿」的那塊空地：上方掛一個 👀（3 塊以上的組、其他都在同一個人手上、這塊還沒人買）
  /* 夜市嘉年華：過路費加倍的那一區，每格上方掛一盞紅燈籠輕輕晃（新聞結束就收掉） */
  const festMarks = [];
  let festGroup = null, lanternTex = null;
  function setFest(group, pop) {
    if (group === festGroup) return;
    festGroup = group;
    festMarks.forEach((m) => { scene.remove(m); m.material.dispose(); }); festMarks.length = 0;
    if (!group) return;
    lanternTex ||= canvasTex(96, 96, (x) => { x.font = '76px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🏮', 48, 54); });
    BOARD.forEach((s, sq) => {
      if (s.group !== group || s.type !== 'prop' || !TILES[sq]) return;
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: lanternTex, depthTest: false }));
      m.scale.set(0.85, 0.85, 1); m.position.set(TILES[sq].x, 1.15, TILES[sq].z); m.renderOrder = 3; m.userData.ph = sq * 1.7;
      scene.add(m); festMarks.push(m);
      if (pop) fx.burst('star', new THREE.Vector3(TILES[sq].x, 0.9, TILES[sq].z), 6, { up: 1.4, spread: 0.6 });
    });
  }
  /* 第 332 輪：用天燈卡時，從棋子頭上飄起一盞大天燈＋兩盞小的，邊晃邊往上飛，4.5 秒後淡掉收掉（跟夜市嘉年華共用燈籠貼圖） */
  const skyLamps = [];
  function skyLamp(pi) {
    if (!tokens[pi]) return;
    lanternTex ||= canvasTex(96, 96, (x) => { x.font = '76px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🏮', 48, 54); });
    const p = above(pi, 0.8);
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: lanternTex, transparent: true, depthTest: false, opacity: 0 }));
      m.renderOrder = 4; m.userData = { t: -k * 0.35, s: k ? 0.5 : 0.75, x: p.x + (k === 1 ? -0.35 : k === 2 ? 0.35 : 0), y: p.y, z: p.z, ph: k * 2.1 };
      m.position.set(m.userData.x, p.y, p.z); m.scale.setScalar(m.userData.s); scene.add(m); skyLamps.push(m);
    }
    fx.burst('star', p.clone(), 6, { up: 1.2, spread: 0.5 });
  }
  /* 第 346 輪：放颱風假的人頭上一朵小雨雲，一直滴藍色雨滴；假放完（sync 對狀態）就收掉 */
  const rainClouds = [];
  let cloudTex = null;
  function setRainCloud(pi, on) {
    if (on && !rainClouds[pi]) {
      cloudTex ||= canvasTex(96, 96, (x) => { x.font = '76px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🌧️', 48, 54); });
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthTest: false }));
      m.renderOrder = 4; m.scale.setScalar(0.55); m.userData = { t: Math.random() * 6, drip: 0 }; scene.add(m); rainClouds[pi] = m;
    } else if (!on && rainClouds[pi]) { scene.remove(rainClouds[pi]); rainClouds[pi].material.dispose(); rainClouds[pi] = null; }
  }
  /* 第 343 輪：月老牽紅線：包喜糖時兩隻棋子頭上拉一條彎彎的紅線，兩邊各冒一顆愛心往上飄，3 秒淡掉 */
  const redThreads = [];
  let heartTex = null;
  function redThread(a, b) {
    if (!tokens[a] || !tokens[b] || tokens[a].out || tokens[b].out) return;
    heartTex ||= canvasTex(96, 96, (x) => { x.font = '76px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('💞', 48, 54); });
    const pa = above(a, 0.5), pb = above(b, 0.5);
    const mid = pa.clone().add(pb).multiplyScalar(0.5); mid.y += 0.9 + pa.distanceTo(pb) * 0.15;
    const pts = new THREE.QuadraticBezierCurve3(pa, mid, pb).getPoints(28);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xe8203a, transparent: true, opacity: 0, depthTest: false }));
    line.renderOrder = 4; line.userData = { t: 0, line: true }; scene.add(line); redThreads.push(line);
    for (const p of [pa, pb]) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthTest: false, opacity: 0 }));
      m.renderOrder = 4; m.userData = { t: 0, x: p.x, y: p.y, z: p.z }; m.position.copy(p); m.scale.setScalar(0.5); scene.add(m); redThreads.push(m);
    }
    fx.burst('star', mid.clone(), 6, { up: 0.8, spread: 0.6 });
  }
  /* 連假大塞車：那一輪棋盤內圈有一排小汽車，走一下停一下 */
  const jamCars = [], carTex = {};
  let jamOn = false;
  function placeCar(m) {
    const u = ((m.userData.u % RING) + RING) % RING, i = Math.floor(u), f = u - i, a = TILES[i], b = TILES[(i + 1) % RING];
    const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, ax = Math.abs(x), az = Math.abs(z), IN = 1.05;
    m.position.set(ax >= az - 0.01 ? x - Math.sign(x) * IN : x, 0.3, az >= ax - 0.01 ? z - Math.sign(z) * (z > 0 ? 1.95 : IN) : z); /* 往島中央縮一點：開在格子內側的草地上（下排的房子蓋在內側，要再進來一排） */
  }
  function setJam(on) {
    if (on === jamOn) return;
    jamOn = on;
    jamCars.forEach((m) => { scene.remove(m); m.material.dispose(); }); jamCars.length = 0;
    if (!on) return;
    const icons = ['🚗', '🚙', '🚕', '🚌', '🛻'];
    for (let k = 0; k < 12; k++) {
      const ic = icons[k % icons.length];
      carTex[ic] ||= canvasTex(96, 96, (x) => { x.font = '70px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ic, 48, 54); });
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: carTex[ic] }));
      m.scale.set(0.72, 0.72, 1); m.renderOrder = 2; m.userData.u = k * (RING / 12) + 0.5; m.userData.ph = k * 1.3;
      scene.add(m); jamCars.push(m); placeCar(m);
    }
  }
  let tourOn = false, nextFlash = 0; /* 觀光旺季：有主人的地不時有遊客拍照（白色閃光） */
  /* 兩輪的新聞在棋盤上插小牌子提醒（一跳一跳）：建材降價→能升級的地（有主人、沒抵押、沒蓋滿）🚧7折；連假返鄉潮→車站 🧳×2；
     基本工資調漲→起點 💼+$100；超商週年慶→便利商店 🏪半價。不符合了（蓋滿、抵押、賣掉）就收那一塊，新聞結束全收。
     forceId：新聞剛出來時用（連線客人手上的狀態可能還是舊的） */
  const SIGNS = {
    build: { icon: '🚧', text: '7折', ok: (st, s, sq) => s.type === 'prop' && st.owner[sq] >= 0 && !st.mort[sq] && st.level[sq] < 3 },
    oil: { icon: '🧳', text: '×2', ok: (st, s) => s.type === 'station' },
    raise: { icon: '💼', text: `+$${CONFIG.raiseBonus}`, ok: (st, s) => s.type === 'start' },
    mart: { icon: '🏪', text: '半價', ok: (st, s) => s.type === 'shop' },
  };
  const signMarks = new Map(), signTex = {};
  let lastState = null;
  function setNewsSigns(state, pop, forceId) {
    const id = forceId || (state && state.news ? state.news.id : null), sg = SIGNS[id], want = new Set();
    if (sg && state && state.phase !== 'over') BOARD.forEach((s, sq) => { if (TILES[sq] && sg.ok(state, s, sq)) want.add(sq); });
    for (const [sq, m] of signMarks) if (!want.has(sq) || m.userData.id !== id) { scene.remove(m); m.material.dispose(); signMarks.delete(sq); }
    for (const sq of want) {
      if (signMarks.has(sq)) continue;
      signTex[id] ||= canvasTex(128, 128, (x, w) => { x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `64px ${FONT}`; x.fillText(sg.icon, w / 2, 44); x.font = `900 34px ${FONT}`; x.lineWidth = 8; x.strokeStyle = '#fff'; x.strokeText(sg.text, w / 2, 102); x.fillStyle = '#e0412b'; x.fillText(sg.text, w / 2, 102); });
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTex[id], depthTest: false }));
      m.scale.set(0.75, 0.75, 1); m.position.set(TILES[sq].x, 1.1, TILES[sq].z); m.renderOrder = 3; m.userData.ph = sq * 1.3; m.userData.id = id;
      scene.add(m); signMarks.set(sq, m);
      if (pop) fx.burst('star', new THREE.Vector3(TILES[sq].x, 0.9, TILES[sq].z), 5, { up: 1.3, spread: 0.5 });
    }
  }
  const nearMarks = new Map();
  let eyeTex = null;
  function setNearMarks(state) {
    const want = new Set();
    for (const g of Object.keys(GROUPS)) {
      const sqs = BOARD.map((s, i) => (s.group === g && s.type === 'prop' ? i : -1)).filter((i) => i >= 0);
      if (sqs.length < 3) continue;
      const free = sqs.filter((i) => state.owner[i] < 0);
      const owners = new Set(sqs.filter((i) => state.owner[i] >= 0).map((i) => state.owner[i]));
      if (free.length === 1 && owners.size === 1 && state.phase !== 'over' && !state.easySet) want.add(free[0]);
    }
    for (const [sq, m] of nearMarks) if (!want.has(sq)) { scene.remove(m); m.material.dispose(); nearMarks.delete(sq); }
    for (const sq of want) {
      if (nearMarks.has(sq) || !TILES[sq]) continue;
      eyeTex ||= canvasTex(96, 96, (x, w, h) => { x.fillStyle = '#ffd400'; x.strokeStyle = '#7a4a12'; x.lineWidth = 6; x.beginPath(); x.arc(w / 2, h / 2, 42, 0, Math.PI * 2); x.fill(); x.stroke(); x.font = `60px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('👀', w / 2, h / 2 + 4); });
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTex, depthTest: false }));
      m.scale.set(1.1, 1.1, 1); m.position.set(TILES[sq].x, 1.25, TILES[sq].z); m.renderOrder = 4;
      scene.add(m); nearMarks.set(sq, m);
    }
  }
  function sync(state) {
    setJackpot(state.jackpot);
    setNearMarks(state);
    setDusk(state);
    setBlackout(state.phase !== 'over' && !!state.news && state.news.id === 'dark', false); /* 讀檔、復原、斷線重連都對得上 */
    setFest(state.phase !== 'over' && state.news && state.news.id === 'fest' ? state.news.group || null : null, false);
    setJam(state.phase !== 'over' && !!state.news && state.news.id === 'jam');
    tourOn = state.phase !== 'over' && !!state.news && state.news.id === 'tour';
    setNewsSigns(state, false); lastState = state;
    state.players.forEach((p, pi) => setRainCloud(pi, !!p.jail && !p.bankrupt && state.phase !== 'over')); /* 第 346 輪：颱風假小雨雲 */
    rainClouds.forEach((m, pi) => { if (m && !state.players[pi]) setRainCloud(pi, false); });
    state.players.forEach((p, pi) => {
      const t = tokens[pi];
      t.out = p.bankrupt; t.g.visible = !p.bankrupt; t.pos = p.pos;
      t.g.position.copy(slotPos(pi, p.pos)); t.g.rotation.set(0, 0, 0); t.g.scale.setScalar(TOKEN_SCALE);
      t.swirl.visible = !!p.jail;
      setTokenGod(pi, p.god ? p.god.id : null);
      setTokenPoor(pi, state.poor === pi);
    });
    setGoal(state.goalOn && state.phase !== 'over' ? state.goal : null, false);
    for (const sq of [...boardGods.keys()]) if (!(state.gods || []).some((g) => g.sq === sq)) setBoardGod(sq, null, false);
    for (const g of state.gods || []) setBoardGod(g.sq, g.id, false);
    for (let sq = 0; sq < BOARD.length; sq++) {
      if (tiles[sq].owner !== state.owner[sq]) setOwner(sq, state.owner[sq], false);
      setLevel(sq, state.level[sq], false);
      if (tiles[sq].mort !== state.mort[sq]) setMort(sq, state.mort[sq]);
    }
    for (const sq of [...blockMeshes.keys()]) if (!state.blocks.includes(sq)) setBlock(sq, false, false);
    for (const sq of state.blocks) setBlock(sq, true, false);
    cur = state.phase === 'over' ? -1 : state.cur;
    winner = state.phase === 'over' && state.winner != null ? state.winner : -1;
    tokens.forEach((t, pi) => { clearTimeout(t.faceTimer); t.g.userData.face.set(pi === winner ? 'happy' : 'normal'); });
    if (state.lastDice) dice.forEach((m, i) => m.rotation.set(...DIE_ROT[state.lastDice[i]]));
    focusGoal.set(0, 0, HOME_Z); zoomGoal = 1;
  }

  async function play(events) {
    const my = epoch; /* 播到一半換新局（reset）：舊局剩下的事件不要畫到新局上 */
    for (const e of events) {
      if (my !== epoch) return;
      sfxEvent(e);
      switch (e.t) {
        case 'dice': await rollDice(e.d1, e.d2); break;
        case 'duel': await showDuel(e); break;
        case 'raffle': await showRaffle(e); break; /* 第 372 輪 */
        case 'pundit': floater(e.p, `🎙️ 喊盤：${STOCKS[e.stock] ? STOCKS[e.stock].icon + STOCKS[e.stock].name : ''}會大漲！`, true); await wait(600); break; /* 第 383 輪：財經名嘴 */
        case 'exchange': await showExchange(e); break;
        case 'move': await moveToken(e.p, e.path); if (e.path && e.path.length) { await meet(e.p, e.path[e.path.length - 1]); const hs = e.path[e.path.length - 1]; if (lastState && lastState.owner && lastState.owner[hs] === e.p && BOARD[hs].type === 'prop' && tokens[e.p] && !tokens[e.p].out) floater(e.p, HOME_LINES[homeN++ % HOME_LINES.length], true); } /* 第 351 輪：停在自己的地上說一句 */ if (e.snap) await snap(e.p, e.snap); break;
        case 'money':
          if (e.why === '獼猴特長：翻跟斗') await flip(e.p);
          if (typeof e.why === 'string' && e.why.includes('天燈卡')) skyLamp(e.p); /* 第 332 輪 */
          floater(e.p, `+$${e.amt}`, true); emote(e.p, 'happy');
          fx.burst('coin', above(e.p), Math.min(14, 4 + Math.round(e.amt / 40)), { up: 3, spread: 0.9 });
          await wait(380); break;
        case 'pay':
          if ((e.paid != null ? e.paid : e.amt) > 0) {
            const pv = e.paid != null ? e.paid : e.amt; /* 第 337 輪：飄字、飛金幣照真的付出去的金額（現金不夠時只付一部分，還清時再飄一次差額） */
            floater(e.p, `-$${pv}`, false); emote(e.p, 'sad');
            const n = Math.min(12, 3 + Math.round(pv / 50));
            if (e.to != null && !tokens[e.to].out) {
              floater(e.to, `+$${pv}`, true); emote(e.to, 'happy');
              if (typeof e.why === 'string' && e.why.includes('月老')) redThread(e.p, e.to); /* 第 343 輪 */
              fx.fly('coin', above(e.p), above(e.to, 0.4), n);
            } else fx.burst('coin', above(e.p), n, { up: 1.6, spread: 1.4 });
            await wait(480);
            if (e.to != null && tokens[e.to] && !tokens[e.to].out && pv >= RENT_LINE_MIN && /過路費$/.test(e.why || '')) { floater(e.to, RENT_LINES[rentN++ % RENT_LINES.length], true); await wait(320); } /* 第 344 輪：收到大筆過路費，地主說句話 */
          } else if (e.amt > 0) emote(e.p, 'sad'); /* 第 337 輪：一毛都付不出來，只難過、不飛錢 */
          break;
        case 'card': await showCard(e); break;
        case 'use': await showItem(e); break;
        case 'gain': floater(e.p, `🃏 ＋${ITEMS[e.card].icon}`, true); await wait(350); break;
        case 'jump': await jump(e.p, e.to); if (e.snap) await snap(e.p, e.snap); break;
        case 'block': setBlock(e.sq, e.on, true); await wait(350); break;
        case 'status': {
          const good = ['free', 'boost', 'shield', 'freeHit', 'dodge', 'godFree', 'mazuSave', 'again'].includes(e.kind);
          floater(e.p, STATUS[e.kind], good); emote(e.p, good ? 'happy' : 'sad');
          if (e.kind === 'mosinBack' && tokens[e.p]) { /* 第 285 輪：魔神仔帶路：棋子頭暈轉兩圈、冒紫色霧，接著往回走 */
            const tg = tokens[e.p].g, r0 = tg.rotation.y;
            fx.burst('puff', new THREE.Vector3(tg.position.x, 0.3, tg.position.z), 7, { up: 0.5, spread: 0.8, size: 0.7, color: 0xb9a0e8 });
            sfx('bad');
            await tween(620, (k) => { tg.rotation.y = r0 + k * Math.PI * 4; tg.rotation.z = Math.sin(k * Math.PI * 4) * 0.18; });
            tg.rotation.z = 0; tg.rotation.y = r0;
          }
          if (e.kind === 'dodge' && tokens[e.p]) { /* 第 270 輪：石虎溜走：棋子壓低身子原地轉一圈、冒一陣煙 */
            const tg = tokens[e.p].g, r0 = tg.rotation.y;
            fx.burst('puff', new THREE.Vector3(tg.position.x, 0.14, tg.position.z), 4, { up: 0.3, spread: 0.6, size: 0.6 });
            await tween(480, (k) => { tg.rotation.y = r0 + k * Math.PI * 2; const c = 1 - Math.sin(k * Math.PI) * 0.35; tg.scale.set(TOKEN_SCALE / Math.sqrt(c), TOKEN_SCALE * c, TOKEN_SCALE / Math.sqrt(c)); });
            tg.rotation.y = r0; tg.scale.setScalar(TOKEN_SCALE); await wait(80);
          } else await wait(520);
          break;
        }
        case 'blocked': floater(e.p, e.god ? '🌊 媽祖保佑' : e.charm ? '🧿 平安符抵銷' : '🛡️ 擋下了', true); emote(e.p, 'happy'); await wait(600); break;
        case 'godSpawn': setBoardGod(e.sq, e.id, true); await wait(450); break;
        case 'god': await showGod(e); break;
        case 'stop': if (e.kind === 'temple' && e.tries) await throwJiao(e); break;
        case 'poorLeave': setTokenPoor(e.p, false); floater(e.p, '👻 貧窮神被請走了', true); await wait(450); break; /* 第 375 輪：媽祖遶境 */
        case 'godLeave': setTokenGod(e.p, null); floater(e.p, `${GODS[e.id].icon} ${GODS[e.id].name}離開了`, !GODS[e.id].good); await wait(450); break;
        case 'news': await showNews(e); break;
        case 'newsEnd': if (e.id === 'dark' && blackOn) { setBlackout(false, true); await wait(420); } if (e.id === 'fest') setFest(null); if (e.id === 'jam') setJam(false); if (e.id === 'tour') tourOn = false; if (SIGNS[e.id]) setNewsSigns(null); break; /* 電來了：閃一下再亮；嘉年華結束收燈籠 */
        case 'goal':
          focusGoal.set(TILES[e.sq].x * 0.55, 0, TILES[e.sq].z * 0.55 + HOME_Z * 0.45); zoomGoal = 0.8;
          setGoal(e.sq, true); await wait(900); break;
        case 'setNear': { // 差一塊就集滿：棋子頭上飄字，最後那塊地冒一下星星
          if (TILES[e.sq]) fx.burst('star', new THREE.Vector3(TILES[e.sq].x, 0.4, TILES[e.sq].z), 8, { up: 1.8, spread: 0.7 });
          floater(e.p, '👀 差一塊！', true);
          await wait(350); break;
        }
        case 'setDone': { // 集滿整組：那一組每塊地都噴一次彩色碎片＋星星
          const t = tokens[e.p];
          BOARD.forEach((s, sq) => {
            if (s.group !== e.group || !TILES[sq]) return;
            const at = new THREE.Vector3(TILES[sq].x, 0.3, TILES[sq].z);
            fx.burst('bit', at, 14, { color: t.char.color, up: 3.6, spread: 1.2 });
            fx.burst('star', at, 6, { up: 2.8, spread: 0.9 });
          });
          floater(e.p, '🎉 集滿整組！', true); emote(e.p, 'happy', 1800);
          await wait(500); break;
        }
        case 'quest': { /* 第 353 輪：完成個人任務：頭上冒字、噴金色紙花和星星（之前只有紀錄一行字） */
          if (!tokens[e.p] || tokens[e.p].out) break;
          questFx++; floater(e.p, '📜 任務達成！', true); emote(e.p, 'happy', 1600);
          fx.burst('bit', above(e.p, 0.6), 16, { color: 0xf5c542, up: 3.2, spread: 1.1 });
          fx.burst('star', above(e.p, 0.9), 8, { up: 2.6, spread: 0.8 });
          await wait(450); break;
        }
        case 'arrive':
          goalPin.visible = false;
          floater(e.p, '🎯 搶先抵達！', true); emote(e.p, 'happy', 1800);
          fx.burst('star', above(e.p, 0.8), 14, { up: 3, spread: 1.2 });
          await wait(600); break;
        case 'poor': await showPoor(e); break;
        case 'wanted': await caught(e); break; /* 第 282 輪 */
        case 'poorAct': {
          const ok = e.kind === 'blocked' || e.kind === 'nap';
          floater(e.p, POOR_ACT[e.kind], ok); emote(e.p, ok ? 'happy' : 'sad'); await wait(650); break;
        }
        case 'lotto':
          floater(e.p, e.jackpot ? `🎰 頭獎 $${e.win}！` : e.win ? `🎟️ 中獎 $${e.win}` : '🎟️ 沒中', !!e.win); emote(e.p, e.win ? 'happy' : 'sad');
          if (e.win) fx.burst('star', above(e.p, 0.8), e.jackpot ? 30 : 12, { up: e.jackpot ? 3.6 : 2.8, spread: e.jackpot ? 1.6 : 1.1 });
          if (e.jackpot) { fx.burst('bit', above(e.p, 0.8), 24, { color: 0xffd400, up: 3.4, spread: 1.4 }); sfx('win'); }
          await wait(650); break;
        case 'quizAsk': await showQuiz(e); break;
        case 'quiz': floater(e.p, e.ok ? '🧠 答對了' : '🧠 答錯了', e.ok); await showQuiz(e); break;
        case 'game': floater(e.p, e.win ? '🎪 猜對了' : '🎪 猜錯了', e.win); emote(e.p, e.win ? 'happy' : 'sad'); await wait(550); break;
        case 'buy': setOwner(e.sq, e.p, true); emote(e.p, 'happy'); await wait(380); break;
        case 'build': case 'sell':
          focusGoal.set(TILES[e.sq].plot[0] * 0.6, 0, TILES[e.sq].plot[1] * 0.6); zoomGoal = 0.65;
          setLevel(e.sq, e.level, true); if (e.t === 'build' && e.p != null) emote(e.p, 'happy');
          if (e.t === 'build' && e.level >= 3) { /* 第 274 輪：大樓開幕放鞭炮，從左到右一串炸過去 */
            const px = TILES[e.sq].plot[0], pz = TILES[e.sq].plot[1];
            for (let i = 0; i < 12; i++) {
              const at = new THREE.Vector3(px - 0.36 + i * 0.065, 0.14, pz + 0.36), d = 0.15 + i * 0.06;
              fx.burst('bit', at, 3, { color: 0xd8282a, up: 1.5, spread: 0.5, delay: d });
              if (i % 2) fx.burst('star', at, 1, { color: 0xffc400, up: 1.8, spread: 0.4, delay: d, size: 0.6 });
              if (i % 4 === 3) fx.burst('puff', at, 1, { up: 0.4, spread: 0.3, delay: d + 0.05, size: 0.7 });
            }
            if (e.p != null) floater(e.p, '🧨 大樓開幕，放鞭炮！', true);
            await wait(900);
          } else await wait(480);
          break;
        case 'mortgage': setMort(e.sq, true); await wait(250); break;
        case 'unmortgage': setMort(e.sq, false); await wait(250); break;
        case 'jail': await flyToJail(e.p); setRainCloud(e.p, true); break; /* 第 346 輪：一進颱風假就下雨 */
        case 'free': tokens[e.p].swirl.visible = false; await wait(200); break;
        case 'bankrupt': await fall(e.p); break;
        case 'revive': { // 浴火重生：棋子在起點彈出來
          const t = tokens[e.p]; t.out = false; t.pos = 0;
          t.g.position.copy(slotPos(e.p, 0)); t.g.rotation.set(0, 0, 0); t.g.visible = true;
          await tween(500, (k) => t.g.scale.setScalar(Math.max(0.01, k * TOKEN_SCALE)));
          floater(e.p, '🔥 浴火重生！', true); emote(e.p, 'happy', 2000);
          break;
        }
        case 'turn': cur = e.p; focusGoal.set(0, 0, HOME_Z); zoomGoal = 1; await wait(250); break;
        case 'over': {
          finale = false;
          const w = e.winner ?? -1; cur = -1; winner = -1; // 先不設 winner：設了以後每一幀的上下晃動會蓋掉慶祝動畫，等動畫播完再設
          if (w >= 0 && tokens[w] && !tokens[w].out) { // 贏家：開心臉＋原地轉一圈跳起來＋三波彩帶
            const t = tokens[w];
            clearTimeout(t.faceTimer); t.g.userData.face.set('happy');
            floater(w, '🏆 獲勝！', true);
            const y0 = t.g.position.y;
            const COLORS = [0xe8553d, 0xffd400, 0x3aa76d, 0x3f8fd6, 0xb266d9];
            for (let k = 0; k < 3; k++) fx.burst('bit', above(w, 0.6), 18, { color: COLORS[(k * 2) % COLORS.length], up: 3.4 + k * 0.4, spread: 1.3 });
            await tween(700, (q) => { t.g.rotation.y = q * Math.PI * 2; t.g.position.y = y0 + Math.sin(q * Math.PI) * 0.5; });
            t.g.rotation.y = 0; t.g.position.y = y0;
            fx.burst('star', above(w, 0.8), 16, { up: 3, spread: 1.2 });
          }
          winner = w;
          break;
        }
      }
    }
  }

  function select(sq) {
    if (selected != null) tiles[selected].top.emissive.set(0x000000);
    selected = sq;
    if (sq != null) tiles[sq].top.emissive.set(0x3a1c08);
  }

  // 點選格子
  const ray = new THREE.Raycaster();
  let down = null;
  // 拖曳平移、雙指或滾輪縮放、點兩下回到全景
  const pan = new THREE.Vector3();
  let userZoom = 1, pinch = 0;
  const ptrs = new Map();
  const clampView = () => {
    userZoom = Math.min(1, Math.max(0.4, userZoom));
    const lim = (1 - userZoom) * 9 * K;
    pan.x = Math.min(lim, Math.max(-lim, pan.x)); pan.z = Math.min(lim, Math.max(-lim, pan.z));
  };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    if (ptrs.size === 1) {
      const k = (12 * K * userZoom) / canvas.clientWidth; // 一個像素大約等於多少世界單位
      pan.x -= (e.clientX - p[0]) * k; pan.z -= (e.clientY - p[1]) * k * 1.2;
    }
    p[0] = e.clientX; p[1] = e.clientY;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) userZoom *= pinch / d;
      pinch = d;
    }
    clampView();
  });
  const drop = (e) => { ptrs.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('pointerleave', drop);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); userZoom *= e.deltaY > 0 ? 1.1 : 0.9; clampView(); }, { passive: false });
  canvas.addEventListener('dblclick', () => { userZoom = 1; pan.set(0, 0, 0); });
  let multi = false; /* 這次手勢中途出現過兩根手指（縮放）：整組都不算點擊，全部放開才重來 */
  canvas.addEventListener('pointerdown', (e) => {
    if (ptrs.size) multi = true; else { down = [e.clientX, e.clientY]; multi = false; }
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  });
  canvas.addEventListener('pointerup', (e) => {
    drop(e);
    const d0 = down; if (!ptrs.size) down = null;
    if (multi) { if (!ptrs.size) multi = false; return; }
    if (!d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 8) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, camera);
    const hit = ray.intersectObjects(tiles.map((t) => t.face))[0];
    if (pondT.visible && !pt.fast) { /* 第 322 輪：點到池塘探頭的綠蠵龜（池塘不是格子，判斷順序放在最前面） */
      const tp = pondT.position.clone(); tp.y = 0.05;
      if (ray.ray.distanceToPoint(tp) < 0.3 && (!hit || ray.ray.origin.distanceTo(tp) <= hit.distance + 0.3)) { pokeTurtle(); return; }
    }
    if ((critter.visible || deerC.visible) && !crit.fast) { /* 點到（或很靠近）草地上跑過的石虎：牠很小，手機上放寬一點 */
      const cp = critter.position.clone(); cp.y += 0.15;
      const cd = ray.ray.origin.distanceTo(cp);
      if (ray.ray.distanceToPoint(cp) < 0.35 && (!hit || cd <= hit.distance + 0.3)) { pokeCritter(); return; }
    }
    let tk = -1, td = Infinity; /* 點到角色：戳一下（只是好玩，不影響遊戲，連線時也只有自己看得到） */
    tokens.forEach((t, k) => { if (!t.g.visible || t.out) return; const h = ray.intersectObject(t.g, true).find((x) => x.object.isMesh); if (h && h.distance < td) { td = h.distance; tk = k; } });
    if (tk >= 0 && (!hit || td <= hit.distance + 0.01) && (!canPoke || canPoke())) { poke(tk); return; } /* 正在選要放卡的格子時不戳，點角色那格一樣是選格子 */
    if (hit && onPick) onPick(hit.object.userData.sq);
  });

  // 畫質分級：跑不動就自動降一級（先降解析度，最後關掉後製）
  const QUALITY = [{ pr: 1, post: false }, { pr: 1.5, post: true }, { pr: 2, post: true }];
  let quality = 2, slow = 0, frames = 0, adapt = 'watch', baseline = 0;
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const pr = Math.min(window.devicePixelRatio || 1, QUALITY[quality].pr);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    post.setSize(w, h, pr);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  let last = performance.now(), clock = 0;
  function frame(now) {
    const raw = now - last;
    const dt = Math.min(60, raw); last = now; clock += dt / 1000;
    if (++frames > 40 && raw < 400) { // 開頭幾格和切回分頁那一格不算
      // 每 90 格算一次平均。超過 42 毫秒才算慢（有些螢幕本來就鎖 30 格＝33 毫秒）。
      // 慢的時候先試降一級；降了沒有變快（慢的原因不在畫質），就升回來、之後不再調。
      slow += raw;
      if (frames % 90 === 0 && adapt !== 'done') {
        const avg = slow / 90; slow = 0;
        if (adapt === 'trial') {
          if (avg < baseline * 0.75) adapt = 'watch';
          else { quality++; adapt = 'done'; resize(); }
        } else if (avg > 42 && quality > 0) { baseline = avg; quality--; adapt = 'trial'; resize(); }
      } else if (frames % 90 === 0) slow = 0;
    }
    fx.update(dt / 1000);
    for (let i = 0; i < seaPos.count; i++) {
      const x = seaPos.getX(i), y = seaPos.getY(i);
      seaPos.setZ(i, Math.sin(x * 0.55 + clock * 1.1) * 0.07 + Math.cos(y * 0.6 + clock * 0.9) * 0.07);
    }
    seaPos.needsUpdate = true;
    for (const tw of [...tweens]) {
      tw.t += dt * speed;
      const k = Math.min(1, tw.t / tw.ms);
      tw.fn(tw.ease(k));
      if (k >= 1) tw.finish();
    }
    for (const s of boardGods.values()) s.position.y = 1.0 + Math.sin(clock * 2.2 + s.userData.phase) * 0.08;
    if (goalPin.visible) goalPin.position.y = 1.25 + Math.abs(Math.sin(clock * 3)) * 0.18;
    focus.lerp(focusGoal, 0.07); zoom += (zoomGoal - zoom) * 0.07;
    const dist = 20.8 * K * zoom * userZoom * Math.max(1, 1 / camera.aspect);
    const look = focus.clone().add(pan);
    camera.position.set(look.x, Math.sin(0.98) * dist, look.z + Math.cos(0.98) * dist);
    camera.lookAt(look);
    tokens.forEach((t, pi) => {
      if (t.swirl.visible) t.swirl.material.rotation = -clock * 3;
      t.blink -= dt / 1000; // 眨眼
      if (t.blink < 0.12) t.g.userData.face.blink(0.1);
      if (t.blink < 0) { t.g.userData.face.blink(1); t.blink = 2 + Math.random() * 3; }
      if (pi === winner && Math.random() < 0.25) fx.burst('bit', new THREE.Vector3(t.g.position.x, 1.6, t.g.position.z), 1,
        { color: [0xff5d5d, 0xffd24a, 0x6ec9ff, 0x7ed957][Math.floor(Math.random() * 4)], up: 1.5, spread: 1.6 });
      if (pi === winner) { t.g.position.y = 0.16 + Math.abs(Math.sin(clock * 5)) * 0.35; t.g.rotation.y = Math.sin(clock * 5) * 0.4; }
    });
    if (tourOn && clock > nextFlash) { /* 觀光旺季：隨便挑一塊有主人的地閃一下 */
      nextFlash = clock + 0.45 + Math.random() * 0.5;
      const own = tiles.map((t, i) => (t.owner >= 0 && TILES[i] ? i : -1)).filter((i) => i >= 0);
      if (own.length) { const sq = own[Math.floor(Math.random() * own.length)]; fx.burst('star', new THREE.Vector3(TILES[sq].x, 0.85, TILES[sq].z), 5, { up: 0.9, spread: 0.35, life: 0.6, color: 0xffffff }); }
    }
    jamCars.forEach((m) => { const go = Math.max(0, Math.sin(clock * 1.6 + m.userData.ph)); m.userData.u += (dt / 1000) * 0.6 * go; placeCar(m); m.position.y = 0.3 + go * Math.abs(Math.sin(clock * 14)) * 0.03; }); /* 走一下停一下 */
    signMarks.forEach((m) => { m.position.y = 1.1 + Math.abs(Math.sin(clock * 3 + m.userData.ph)) * 0.07; }); /* 新聞牌子一跳一跳 */
    if (crit.t < 0 && clock > crit.next) { /* 石虎出沒：從草地一邊溜到另一邊，4 秒跑完，下一次 25～45 秒後 */
      const a = Math.random() * Math.PI * 2;
      crit.from.set(Math.cos(a) * 2.7 * K, 0.04, Math.sin(a) * 2.3 * K); crit.to.set(-crit.from.x * 0.9, 0.04, -crit.from.z * 0.7);
      critter.rotation.y = Math.atan2(crit.to.x - crit.from.x, crit.to.z - crit.from.z); critter.visible = true; crit.t = 0; crit.n++;
      crit.deer = crit.force != null ? !!crit.force : Math.random() < 0.3; crit.force = null; /* 第 306 輪：三成機會跑過去的是梅花鹿（force 給測試用） */
      crit.family = !crit.deer && Math.random() < 0.2; kit.rotation.y = critter.rotation.y; kit.visible = crit.family; if (crit.family) crit.fams++; /* 兩成機會是一家子 */
      critter.visible = !crit.deer; deerC.visible = crit.deer; deerC.rotation.y = critter.rotation.y; if (crit.deer) crit.deers++;
    }
    if (crit.t >= 0) {
      crit.t += dt / (crit.fast ? 1200 : crit.deer ? 5200 : 4000); /* 被點到就加速溜走；梅花鹿慢慢跳 */
      critter.position.lerpVectors(crit.from, crit.to, Math.min(1, crit.t)); critter.position.y = 0.04 + Math.abs(Math.sin(clock * 11)) * 0.07;
      if (crit.deer) deerC.position.set(critter.position.x, 0.04 + Math.abs(Math.sin(clock * 6)) * 0.2, critter.position.z); /* 梅花鹿一蹦一蹦，跳得比石虎高 */
      if (crit.family) { kit.position.lerpVectors(crit.from, crit.to, Math.max(0, Math.min(1, crit.t - 0.07))); kit.position.y = 0.04 + Math.abs(Math.sin(clock * 14 + 1)) * 0.05; } /* 小的跟在後面、跳得比較快 */
      if (crit.t >= 1.07 || (crit.t >= 1 && !crit.family)) { crit.t = -1; crit.fast = false; critter.visible = false; kit.visible = false; deerC.visible = false; crit.deer = false; crit.next = clock + 25 + Math.random() * 20; }
    }
    if (pt.t < 0 && clock > pt.next) { /* 第 322 輪：池塘綠蠵龜浮上來：在池塘裡挑一條短短的路線，7 秒游完，下一次 30～50 秒後 */
      const a = Math.random() * Math.PI * 2, cx = -1.6 * K, cz = 1.6 * K, rx = 0.75 * 1.4 * K * 0.55, rz = 0.75 * K * 0.55;
      pt.from.set(cx + Math.cos(a) * rx, 0, cz + Math.sin(a) * rz); pt.to.set(cx - Math.cos(a) * rx * 0.6, 0, cz - Math.sin(a) * rz * 0.6);
      pondT.rotation.y = Math.atan2(pt.to.x - pt.from.x, pt.to.z - pt.from.z); pondT.visible = true; pt.t = 0; pt.n++; pt.fast = false;
      fx.burst('bit', new THREE.Vector3(pt.from.x, 0.08, pt.from.z), 8, { color: 0xffffff, up: 0.35, spread: 0.3, life: 0.5 }); /* 浮上來濺起一點水花 */
    }
    if (pt.t >= 0) {
      pt.t += dt / (pt.fast ? 2500 : 7000);
      const u = Math.min(1, pt.t), rise = Math.min(1, u / 0.15, (1 - u) / 0.15); /* 前 15% 浮上來、最後 15% 潛下去 */
      pondT.position.lerpVectors(pt.from, pt.to, u); pondT.position.y = -0.36 + Math.max(0, rise) * 0.3 + Math.sin(clock * 3) * 0.012; /* 潛著時整隻在水面下 */
      if (pt.t >= 1) { pt.t = -1; pt.fast = false; pondT.visible = false; pt.next = clock + 30 + Math.random() * 20; }
    }
    for (let k = skyLamps.length - 1; k >= 0; k--) { /* 第 332 輪：天燈往上飄、左右晃，最後 1.5 秒淡掉 */
      const m = skyLamps[k], u = m.userData; u.t += dt / 1000;
      m.position.set(u.x + Math.sin(u.t * 1.3 + u.ph) * 0.25, u.y + Math.max(0, u.t) * 0.85, u.z + Math.cos(u.t * 1.1 + u.ph) * 0.15);
      m.material.opacity = Math.max(0, Math.min(1, u.t / 0.3, (4.5 - u.t) / 1.5)); m.scale.setScalar(u.s + Math.max(0, u.t) * 0.08);
      if (u.t >= 4.5) { scene.remove(m); m.material.dispose(); skyLamps.splice(k, 1); }
    }
    tokens.forEach((t) => { /* 第 360 輪：風火輪兩個反方向轉，每 0.3 秒冒兩顆火星 */
      if (!t || !t.wheels) return;
      t.wheels.children.forEach((w, k) => { w.rotation.z += dt * (k ? -0.012 : 0.012); });
      if ((t.wheels.userData.fire += dt) > 300 && t.g.visible) { t.wheels.userData.fire = 0; fx.burst('bit', t.g.position.clone().setY(t.g.position.y + 0.08), 2, { color: 0xff7a1a, up: 0.6, spread: 0.2 }); }
    });
    rainClouds.forEach((m, pi) => { /* 第 346 輪：小雨雲跟著棋子飄、每 0.26 秒滴兩滴 */
      if (!m || !tokens[pi]) return;
      const u = m.userData, p = tokens[pi].g.position; u.t += dt / 1000;
      m.visible = tokens[pi].g.visible;
      m.position.set(p.x + Math.sin(u.t * 1.2) * 0.05, p.y + 1.05 + Math.sin(u.t * 2) * 0.04, p.z);
      if ((u.drip += dt) > 260 && m.visible) { u.drip = 0; fx.burst('bit', m.position.clone().setY(m.position.y - 0.15), 2, { color: 0x4a90e2, up: -1.2, spread: 0.15 }); }
    });
    for (let k = redThreads.length - 1; k >= 0; k--) { /* 第 343 輪：月老紅線淡入、停一下、淡掉；愛心往上飄 */
      const m = redThreads[k], u = m.userData; u.t += dt / 1000;
      m.material.opacity = Math.max(0, Math.min(1, u.t / 0.3, (3 - u.t) / 0.8));
      if (!u.line) { m.position.set(u.x, u.y + u.t * 0.45, u.z); m.scale.setScalar(0.5 + u.t * 0.08); }
      if (u.t >= 3) { scene.remove(m); if (u.line) m.geometry.dispose(); m.material.dispose(); redThreads.splice(k, 1); }
    }
    festMarks.forEach((m) => { m.position.y = 1.15 + Math.sin(clock * 2.4 + m.userData.ph) * 0.07; m.material.rotation = Math.sin(clock * 1.8 + m.userData.ph) * 0.12; }); /* 燈籠輕輕晃 */
    if (xmasStar) { xmasStar.rotation.y = clock * 1.2; xmasStar.material.emissiveIntensity = 0.6 + 0.5 * Math.abs(Math.sin(clock * 2.2)); } /* 聖誕樹頂的星星慢慢轉、一閃一閃 */
    if (finale && clock >= nextFw) { /* 最後衝刺：棋盤上空一朵一朵煙火，1.5～3 秒一朵 */
      nextFw = clock + 1.5 + Math.random() * 1.5;
      const at = new THREE.Vector3((Math.random() - 0.5) * L * 0.7, 3.8 + Math.random() * 1.2, -L * 0.3 + Math.random() * L * 0.3); /* 太高、太遠會跑出畫面頂端 */
      const col = [0xff5d5d, 0xffd24a, 0x6ec9ff, 0xb266d9, 0x7ed957][Math.floor(Math.random() * 5)];
      fx.burst('bit', at, 28, { color: col, up: 0.6, spread: 2.6, size: 2.2, life: 1.3 });
      fx.burst('star', at, 4, { up: 0.4, spread: 0.6 });
    }
    const c = cur >= 0 && tokens[cur] && !tokens[cur].out ? tokens[cur] : null;
    ring.visible = !!c;
    if (c) {
      ring.position.set(c.g.position.x, 0.18, c.g.position.z);
      ring.scale.setScalar(1 + Math.sin(clock * 5) * 0.12);
    }
    if (QUALITY[quality].post) post.render(); else renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 第一名的棋子頭上戴 👑（掛在棋子底下，跟著一起走；-1 就拿掉）
  let crownSprite = null, crownOn = -1;
  function crown(pi) {
    if (pi === crownOn && (pi < 0 || (crownSprite && tokens[pi] && crownSprite.parent === tokens[pi].g))) return; /* 棋子重建過（重新整理、重新同步）就重掛 */
    if (crownSprite && crownSprite.parent) crownSprite.parent.remove(crownSprite);
    crownOn = pi;
    if (pi < 0 || !tokens[pi]) return;
    if (!crownSprite) {
      const tex = canvasTex(96, 96, (x, w, h) => { x.font = `72px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('👑', w / 2, h / 2 + 4); });
      crownSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
      crownSprite.scale.set(0.3, 0.3, 1); crownSprite.renderOrder = 6;
    }
    crownSprite.position.set(0, tokens[pi].g.userData.crownY || 0.74, 0);
    tokens[pi].g.add(crownSprite);
  }

  /* 第 282 輪：新聞「懸賞第一名」期間，第一名頭上掛一張懸賞單（掛在皇冠上面；-1 就拿掉） */
  let wantedSprite = null, wantedOn = -1;
  function wanted(pi) {
    if (pi === wantedOn && (pi < 0 || (wantedSprite && tokens[pi] && wantedSprite.parent === tokens[pi].g))) return;
    if (wantedSprite && wantedSprite.parent) wantedSprite.parent.remove(wantedSprite);
    wantedOn = pi;
    if (pi < 0 || !tokens[pi]) return;
    if (!wantedSprite) {
      const tex = canvasTex(200, 120, (x, w, h) => {
        x.fillStyle = '#fff3c4'; x.fillRect(6, 6, w - 12, h - 12);
        x.lineWidth = 8; x.strokeStyle = '#d32f2f'; x.strokeRect(6, 6, w - 12, h - 12);
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillStyle = '#d32f2f'; x.font = `bold 40px ${FONT}`; x.fillText('🚨 懸賞', w / 2, h * 0.37);
        x.fillStyle = '#3e2723'; x.font = `bold 36px ${FONT}`; x.fillText(`$${CONFIG.wanted}`, w / 2, h * 0.72);
      });
      wantedSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
      wantedSprite.scale.set(0.5, 0.3, 1); wantedSprite.renderOrder = 6;
    }
    wantedSprite.position.set(0, (tokens[pi].g.userData.crownY || 0.74) + 0.34, 0);
    tokens[pi].g.add(wantedSprite);
  }

  return { reset, sync, play, select, crown, wanted, setDice, setSpeed: (n) => { speed = n; }, say: (pi, text) => { if (tokens[pi]) floater(pi, text, true); }, // say＝在某位玩家頭上飄一段字（表情用）
    _dbg: { scene, camera, tiles, renderer, post, fx, frame, /* frame：測試用，視窗沒顯示時 rAF 不跑，可以自己接一條 setTimeout 迴圈 */ get blackK() { return blackK; }, get fest() { return festMarks.length; }, get jam() { return jamCars.length; }, get tour() { return tourOn; }, get dice() { return diceSkin; }, get signs() { return [...signMarks.values()].map((m) => m.userData.id); }, get quality() { return quality; }, setQuality(q) { quality = q; adapt = 'done'; resize(); }, get adapt() { return adapt; }, get tokens() { return tokens; }, get finale() { return finale; }, crit, critter, deerC, get lamps() { return skyLamps.length; }, get threads() { return redThreads.length; }, get clouds() { return rainClouds.filter(Boolean).length; }, get homes() { return homeN; }, get wheels() { return tokens.map((t) => !!(t && t.wheels)); }, get quests() { return questFx; }, pt, pondT } };
}
