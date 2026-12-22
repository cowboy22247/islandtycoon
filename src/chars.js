// Q 版二頭身角色：全部用程式拼出來，不用外部素材。原點在腳底，臉朝 +z（鏡頭方向）。
import * as THREE from 'three';
import { addOutline } from './fx.js?v=427';

const lin = (color) => new THREE.Color(color); // 新版 three 會自己處理色彩空間
const mat = (color, opt = {}) => new THREE.MeshStandardMaterial({ color: lin(color), roughness: 0.75, ...opt });
function ball(r, material, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), material);
  m.scale.set(sx, sy, sz); m.castShadow = true;
  return m;
}
function at(mesh, x, y, z) { mesh.position.set(x, y, z); return mesh; }

// 臉：平常（睜眼）、開心（瞇眼 ^ ^）、難過（閉眼 + 眼淚）。回傳的控制器掛在 g.userData.face
function face(g, headY, headZ, { eye = 0x1b1b1b, iris = null, gap = 0.085, blush = true, eyeY = 0 } = {}) {
  const black = new THREE.MeshBasicMaterial({ color: eye });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const tearM = new THREE.MeshBasicMaterial({ color: 0x6ec9ff });
  const open = [], happy = [], sad = [];
  for (const s of [-1, 1]) {
    const o = new THREE.Group(); o.position.set(s * gap, headY + eyeY, headZ);
    if (iris) o.add(at(ball(0.04, new THREE.MeshBasicMaterial({ color: lin(iris) }), 1, 1, 0.5), 0, 0, -0.004));
    o.add(ball(iris ? 0.024 : 0.032, black, 1, 1.15, 0.5));
    o.add(at(ball(0.011, white), 0.012, 0.014, 0.014));
    g.add(o); open.push(o);
    const arc = () => new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 6, 12, Math.PI), black);
    const h = arc(); h.position.set(s * gap, headY + eyeY - 0.012, headZ + 0.006); g.add(h); happy.push(h);
    const d = arc(); d.rotation.z = Math.PI; d.position.set(s * gap, headY + eyeY + 0.012, headZ + 0.006); g.add(d); sad.push(d);
    const tear = at(ball(0.018, tearM, 0.8, 1.4, 0.6), s * gap, headY + eyeY - 0.045, headZ + 0.012); g.add(tear); sad.push(tear);
    if (blush) g.add(at(ball(0.032, new THREE.MeshBasicMaterial({ color: lin(0xff9a9a), transparent: true, opacity: 0.75 }), 1.2, 0.6, 0.3),
      s * (gap + 0.055), headY + eyeY - 0.05, headZ - 0.02));
  }
  const f = {
    name: 'normal', mouth: null,
    set(name) {
      f.name = name;
      open.forEach((m) => { m.visible = name === 'normal'; });
      happy.forEach((m) => { m.visible = name === 'happy'; });
      sad.forEach((m) => { m.visible = name === 'sad'; });
      if (f.mouth) { f.mouth.rotation.z = name === 'sad' ? 0 : Math.PI; f.mouth.position.y = f.mouthY - (name === 'sad' ? 0.022 : 0); }
    },
    blink(k) { open.forEach((m) => { m.scale.y = k; }); }, // k：1 睜開、0.1 閉上
  };
  f.set('normal');
  g.userData.face = f;
  return f;
}

function limbs(g, bodyMat, footMat) {
  for (const s of [-1, 1]) {
    g.add(at(ball(0.05, footMat, 1, 0.7, 1.25), s * 0.07, 0.035, 0.02));
    g.add(at(ball(0.045, bodyMat, 0.9, 1.3, 0.9), s * 0.155, 0.19, 0.0));
  }
}

function stripeTexture(base, dark) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 256, 128);
  x.strokeStyle = dark; x.lineWidth = 11; x.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    x.beginPath();
    for (let y = 0; y <= 128; y += 8) {
      const px = i * 32 + 16 + Math.sin(y / 9 + i) * 5;
      y ? x.lineTo(px, y) : x.moveTo(px, y);
    }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function xigua() {
  const g = new THREE.Group();
  const tee = mat(0xff5d5d), skin = mat(0x2f8f3e);
  g.add(at(ball(0.13, tee, 1, 1.05, 0.9), 0, 0.17, 0));
  for (const [sx, sy] of [[-0.05, 0.2], [0.04, 0.14], [0.0, 0.24]]) // 西瓜籽
    g.add(at(ball(0.014, new THREE.MeshBasicMaterial({ color: 0x2b1a12 }), 0.8, 1.3, 0.5), sx, sy, 0.115));
  limbs(g, skin, mat(0x245f2d));
  const head = ball(0.21, new THREE.MeshStandardMaterial({ map: stripeTexture('#49b653', '#1f7a33'), roughness: 0.6 }), 1.05, 0.95, 1);
  g.add(at(head, 0, 0.45, 0));
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.08, 6), mat(0x6b4a2b));
  g.add(at(stem, 0, 0.67, 0));
  const leaf = ball(0.05, mat(0x7ed957), 1.4, 0.25, 0.7); leaf.rotation.z = 0.5;
  g.add(at(leaf, 0.06, 0.68, 0));
  const f = face(g, 0.44, 0.2);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 12, Math.PI), new THREE.MeshBasicMaterial({ color: 0x1b1b1b }));
  smile.rotation.z = Math.PI; g.add(at(smile, 0, 0.405, 0.2));
  f.mouth = smile; f.mouthY = 0.405;
  return g;
}

function cat({ fur, belly, ear, iris = null, stripe = null }) {
  const g = new THREE.Group();
  const furM = mat(fur), bellyM = mat(belly);
  g.add(at(ball(0.13, furM, 1, 1.05, 0.9), 0, 0.17, 0));
  g.add(at(ball(0.085, bellyM, 1, 1.1, 0.5), 0, 0.16, 0.085));
  limbs(g, furM, bellyM);
  g.add(at(ball(0.2, furM, 1.08, 0.92, 1), 0, 0.44, 0));
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.13, 4), furM);
    e.castShadow = true; e.rotation.y = Math.PI / 4; e.rotation.z = -s * 0.25;
    g.add(at(e, s * 0.13, 0.63, 0));
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.08, 4), mat(ear));
    inner.rotation.y = Math.PI / 4; inner.rotation.z = -s * 0.25;
    g.add(at(inner, s * 0.128, 0.622, 0.022));
  }
  if (stripe) for (const dx of [-0.05, 0, 0.05])
    g.add(at(ball(0.018, mat(stripe), 0.7, 0.5, 2.2), dx, 0.615, 0.06));
  g.add(at(ball(0.07, bellyM, 1.2, 0.75, 0.6), 0, 0.385, 0.165)); // 嘴邊白毛
  g.add(at(ball(0.016, new THREE.MeshBasicMaterial({ color: lin(0xff8fa3) }), 1.3, 0.8, 0.8), 0, 0.405, 0.205));
  face(g, 0.45, 0.185, { iris, gap: 0.09 });
  for (let i = 0; i < 5; i++) { // 尾巴
    const a = i / 4;
    g.add(at(ball(0.035 - a * 0.008, furM), 0.12 + a * 0.1, 0.1 + a * a * 0.2, -0.1 - a * 0.03));
  }
  return g;
}

function capy() {
  const g = new THREE.Group();
  const fur = mat(0xb07a4f), dark = mat(0x7a4f32);
  g.add(at(ball(0.145, fur, 1.05, 1, 0.95), 0, 0.17, 0));
  limbs(g, fur, dark);
  g.add(at(ball(0.19, fur, 1.05, 0.9, 1.05), 0, 0.43, 0));
  g.add(at(ball(0.12, fur, 1.15, 0.8, 0.9), 0, 0.395, 0.13)); // 長鼻吻
  g.add(at(ball(0.05, dark, 1.5, 0.7, 0.6), 0, 0.42, 0.225));
  for (const s of [-1, 1]) {
    g.add(at(ball(0.04, dark, 1, 1, 0.5), s * 0.14, 0.59, -0.02));
    g.add(at(ball(0.009, new THREE.MeshBasicMaterial({ color: 0x2b1a12 })), s * 0.025, 0.425, 0.255));
  }
  face(g, 0.47, 0.16, { gap: 0.1, blush: true });
  g.add(at(ball(0.065, mat(0xff9f1c, { roughness: 0.5 }), 1, 0.9, 1), 0, 0.655, 0)); // 頭上的橘子
  const leaf = ball(0.03, mat(0x4caf50), 1.5, 0.3, 0.8); leaf.rotation.z = 0.4;
  g.add(at(leaf, 0.02, 0.72, 0));
  return g;
}

function bear() { // 台灣黑熊：黑色圓身、胸前白色 V 字、圓耳、淺棕色鼻吻
  const g = new THREE.Group();
  const fur = mat(0x232323), muzzle = mat(0xc9a27a), white = mat(0xf5f0e6);
  g.add(at(ball(0.15, fur, 1.05, 1, 0.95), 0, 0.17, 0));
  limbs(g, fur, mat(0x111111));
  for (const s of [-1, 1]) { const v = ball(0.05, white, 1.6, 0.45, 0.4); v.rotation.z = s * 0.6; g.add(at(v, s * 0.045, 0.235, 0.135)); }
  g.add(at(ball(0.19, fur, 1.05, 0.95, 1), 0, 0.43, 0));
  g.add(at(ball(0.085, muzzle, 1.15, 0.85, 0.9), 0, 0.395, 0.15));
  g.add(at(ball(0.03, mat(0x111111), 1.3, 0.8, 0.7), 0, 0.42, 0.225));
  for (const s of [-1, 1]) g.add(at(ball(0.055, fur, 1, 1, 0.6), s * 0.15, 0.59, -0.01));
  face(g, 0.47, 0.16, { gap: 0.1, blush: true, eye: 0x000000, iris: 0xffffff }); // 黑毛黑眼睛看不到：加白色眼白
  return g;
}

function magpie() { // 台灣藍鵲：黑頭、寶藍身體、紅嘴紅腳、黃眼睛、長長的藍尾巴尾端白色
  const g = new THREE.Group();
  const blue = mat(0x1f5fd1), black = mat(0x1b1b1b), red = mat(0xe53935, { roughness: 0.5 }), white = mat(0xf7f7f7);
  g.add(at(ball(0.15, blue, 1, 1.05, 0.95), 0, 0.17, 0));
  limbs(g, blue, red);
  const tail = ball(0.07, blue, 0.65, 0.3, 2.6); tail.rotation.x = 0.5; g.add(at(tail, 0, 0.22, -0.28));
  g.add(at(ball(0.045, white, 0.8, 0.35, 0.9), 0, 0.31, -0.44));
  g.add(at(ball(0.19, black, 1.02, 0.95, 1), 0, 0.43, 0));
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 14), red); beak.rotation.x = Math.PI / 2; beak.castShadow = true;
  g.add(at(beak, 0, 0.405, 0.24));
  face(g, 0.47, 0.16, { gap: 0.1, blush: true, eye: 0x000000, iris: 0xffd54a }); // 黑頭配黃眼睛，跟真的藍鵲一樣
  return g;
}

function shihu() { // 石虎：土黃色身體、黑色斑點、額頭兩條白線、綠黃色眼睛（用貓的身體加花紋）
  const g = cat({ fur: 0xc59a5c, belly: 0xf3e8d0, ear: 0x3a2e22, iris: 0xc6d64a });
  const dark = mat(0x3a2a1a), white = mat(0xfaf6ec);
  for (const [x, y, z] of [[-0.09, 0.22, 0.07], [0.09, 0.22, 0.07], [-0.12, 0.13, 0.03], [0.12, 0.13, 0.03], [-0.07, 0.17, -0.09], [0.07, 0.17, -0.09], [0, 0.27, -0.08]])
    g.add(at(ball(0.022, dark, 1.3, 1, 0.6), x, y, z));
  for (const s of [-1, 1]) {
    g.add(at(ball(0.014, white, 0.6, 2.4, 0.5), s * 0.035, 0.57, 0.155)); /* 額頭兩條白線 */
    g.add(at(ball(0.024, dark, 1, 1.2, 0.6), s * 0.2, 0.47, 0.04)); /* 臉頰的斑 */
    g.add(at(ball(0.02, dark, 1.2, 1, 0.6), s * 0.085, 0.6, 0.07)); /* 頭頂的斑 */
    g.add(at(ball(0.018, dark, 1.2, 1, 0.6), s * 0.16, 0.55, 0.06));
  }
  return g;
}

function monkey() { /* 第 281 輪：台灣獼猴：灰褐色毛、粉紅色的臉和耳朵、淺色肚子、尾巴往後翹、頭頂一撮毛 */
  const g = new THREE.Group();
  const fur = mat(0x8c6c4c), belly = mat(0xd8c4a4), pink = mat(0xf2a99f), dark = mat(0x5c4430);
  g.add(at(ball(0.145, fur, 1, 1.05, 0.95), 0, 0.17, 0));
  g.add(at(ball(0.09, belly, 1.05, 1.15, 0.5), 0, 0.165, 0.1));
  limbs(g, fur, dark);
  [[0.15, -0.16, 0.034], [0.24, -0.23, 0.031], [0.33, -0.26, 0.028], [0.42, -0.25, 0.026]].forEach(([y, z, r]) => g.add(at(ball(r, fur), 0, y, z)));
  g.add(at(ball(0.19, fur, 1.02, 0.95, 1), 0, 0.43, 0));
  g.add(at(ball(0.135, pink, 1.15, 1, 0.62), 0, 0.425, 0.12)); /* 粉紅色的臉要露出頭的表面才看得到 */
  g.add(at(ball(0.046, mat(0xe58f86), 1.2, 0.75, 0.6), 0, 0.37, 0.205)); /* 小小凸出的嘴（不畫鼻孔，不然像豬鼻子） */
  for (const s of [-1, 1]) g.add(at(ball(0.048, pink, 0.55, 1, 0.9), s * 0.195, 0.45, -0.01));
  g.add(at(ball(0.06, fur, 1.5, 0.55, 1.1), 0, 0.605, -0.03));
  face(g, 0.47, 0.195, { gap: 0.072, blush: true, eye: 0x2a1a10 });
  return g;
}

function deer() { /* 第 304 輪：台灣梅花鹿：栗棕色身體、背上白色梅花斑、淺色肚子和鼻吻、黑鼻頭、兩支小鹿角、白色短尾巴 */
  const g = new THREE.Group();
  const fur = mat(0xb0652c), belly = mat(0xf2dfc4), spot = mat(0xfbf6ea), dark = mat(0x3a2a1c), horn = mat(0xd9c49a);
  g.add(at(ball(0.145, fur, 1, 1.02, 0.95), 0, 0.17, 0));
  g.add(at(ball(0.088, belly, 1.05, 1.1, 0.5), 0, 0.16, 0.1));
  limbs(g, fur, dark);
  [[0.1, 0.24, 0.09], [-0.1, 0.24, 0.09], [0.13, 0.15, 0.06], [-0.13, 0.15, 0.06], [0.06, 0.29, 0.03], [-0.06, 0.29, 0.03], [0.12, 0.25, -0.04], [-0.12, 0.25, -0.04]]
    .forEach(([x, y, z]) => { const n = new THREE.Vector3(x, y - 0.17, z).normalize(); g.add(at(ball(0.017, spot, 1, 1, 0.5), n.x * 0.147, 0.17 + n.y * 0.15, n.z * 0.14)); }); /* 白斑貼在身體表面 */
  g.add(at(ball(0.035, spot, 1, 0.8, 0.8), 0, 0.2, -0.145)); /* 白色短尾巴 */
  g.add(at(ball(0.18, fur, 1, 0.97, 1), 0, 0.43, 0));
  g.add(at(ball(0.08, belly, 1.1, 0.8, 0.95), 0, 0.385, 0.145));
  g.add(at(ball(0.027, mat(0x1a1a1a), 1.3, 0.8, 0.7), 0, 0.405, 0.222));
  for (const s of [-1, 1]) {
    const ear = ball(0.05, fur, 1.7, 0.7, 0.5); ear.rotation.z = s * 0.35; g.add(at(ear, s * 0.2, 0.52, -0.01));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.15, 8), horn); beam.rotation.z = -s * 0.3; beam.castShadow = true; g.add(at(beam, s * 0.085, 0.655, -0.03));
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.075, 8), horn); tine.rotation.z = s * 0.55; tine.castShadow = true; g.add(at(tine, s * 0.085, 0.69, -0.03));
  }
  face(g, 0.47, 0.172, { gap: 0.082, blush: true, eye: 0x1a120c });
  return g;
}

function turtle() { /* 第 321 輪：綠蠵龜：橄欖綠皮膚、背上棕綠色龜殼（一格一格的殼紋）、淺黃色肚甲和下巴、鰭狀前肢 */
  const g = new THREE.Group();
  const skin = mat(0x8fae5a), belly = mat(0xf1e3a6), shell = mat(0x5b6b2e), scute = mat(0x7f8f3e), dark = mat(0x4c5a26);
  g.add(at(ball(0.145, skin, 1, 1.02, 0.95), 0, 0.17, 0));
  g.add(at(ball(0.095, belly, 1.05, 1.15, 0.5), 0, 0.165, 0.1)); /* 肚甲 */
  limbs(g, skin, dark);
  g.add(at(ball(0.17, shell, 1.05, 1.1, 0.62), 0, 0.2, -0.085)); /* 背上的龜殼 */
  const sz = (x, y) => -0.085 - 0.105 * Math.sqrt(Math.max(0, 1 - (x / 0.1785) ** 2 - ((y - 0.2) / 0.187) ** 2)); /* 殼紋貼在殼的表面 */
  for (const [x, y] of [[0, 0.28], [0, 0.18], [-0.085, 0.24], [0.085, 0.24], [-0.085, 0.13], [0.085, 0.13], [0, 0.085]]) g.add(at(ball(0.038, scute, 1.15, 1, 0.35), x, y, sz(x, y)));
  for (const s of [-1, 1]) { const fl = ball(0.05, skin, 0.45, 1.7, 0.9); fl.rotation.z = s * 0.55; g.add(at(fl, s * 0.19, 0.15, 0.03)); } /* 鰭狀前肢 */
  g.add(at(ball(0.17, skin, 1.02, 0.95, 1), 0, 0.43, 0));
  g.add(at(ball(0.07, belly, 1.3, 0.7, 0.8), 0, 0.37, 0.12)); /* 淺色下巴 */
  face(g, 0.47, 0.162, { gap: 0.08, blush: true, eye: 0x1a1a10 });
  return g;
}

function buffalo() { /* 第 385 輪：台灣水牛：深灰色身體、彎月形的大牛角、淺色鼻吻和兩個鼻孔、橫著長的耳朵、尾巴尖一撮毛 */
  const g = new THREE.Group();
  const hide = mat(0x56616d), belly = mat(0x8c96a0), muzzle = mat(0xc4b9ab), dark = mat(0x2a3036), horn = mat(0xdccfb4);
  g.add(at(ball(0.15, hide, 1.05, 1, 0.97), 0, 0.17, 0));
  g.add(at(ball(0.09, belly, 1.05, 1.1, 0.5), 0, 0.16, 0.1));
  limbs(g, hide, dark);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.1, 6), hide); tail.rotation.x = 0.5; tail.castShadow = true; g.add(at(tail, 0, 0.16, -0.16));
  g.add(at(ball(0.022, dark, 1, 1.3, 1), 0, 0.115, -0.185)); /* 尾巴尖一撮毛 */
  g.add(at(ball(0.18, hide, 1.05, 0.95, 1), 0, 0.43, 0));
  g.add(at(ball(0.088, muzzle, 1.3, 0.8, 0.85), 0, 0.37, 0.14)); /* 鼻吻 */
  for (const s of [-1, 1]) g.add(at(ball(0.014, dark, 1, 1.2, 0.6), s * 0.034, 0.38, 0.215)); /* 鼻孔 */
  for (const s of [-1, 1]) { const ear = ball(0.05, hide, 1.7, 0.6, 0.5); ear.rotation.z = s * 0.25; g.add(at(ear, s * 0.205, 0.47, -0.01)); } /* 橫著長的耳朵 */
  const horns = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.026, 8, 28, Math.PI), horn); /* 一整個 U 字：中間藏在頭裡，兩邊從頭頂側面長出來往上彎 */
  horns.rotation.set(-0.35, 0, Math.PI); horns.castShadow = true; g.add(at(horns, 0, 0.72, -0.05));
  face(g, 0.47, 0.166, { gap: 0.085, blush: true, eye: 0x111418 });
  return g;
}

function build(id) {
  switch (id) {
    case 'xigua': return xigua();
    case 'guabao': return cat({ fur: 0xf2b544, belly: 0xfff6e0, ear: 0xffb3b3, stripe: 0xd98e1f });
    case 'roubao': return cat({ fur: 0x9b6b4a, belly: 0xf3e2cf, ear: 0xf2a6a6, stripe: 0x6e4a31 });
    case 'bobo': return cat({ fur: 0x3d434c, belly: 0x5a616b, ear: 0xd98a9a, iris: 0xffd54a });
    case 'bear': return bear();
    case 'magpie': return magpie();
    case 'shihu': return shihu();
    case 'monkey': return monkey();
    case 'deer': return deer();
    case 'turtle': return turtle();
    case 'buffalo': return buffalo();
    default: return capy();
  }
}
export function makeChar(id) { return addOutline(build(id), 0.011, 0.065); }
