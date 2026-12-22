// 開局畫面的角色展示：選角色時，旁邊的小框框有那個角色的 3D 模型在原地轉圈跳跳，並寫出特長。
// 用自己的一小塊 WebGL 畫布；開局畫面藏起來（開始遊戲）就停，不跟棋盤搶效能。手機不支援 WebGL 就只顯示文字。
import * as THREE from 'three';
import { makeChar } from './chars.js?v=427';
import { CHARACTERS } from './data.js?v=427';

export function charPreview(canvas, label) {
  let renderer = null, scene = null, cam = null, cur = null, id = null, raf = 0, t0 = 0, failed = false;
  const models = {};
  function init() {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch { failed = true; canvas.style.display = 'none'; return false; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(canvas.clientWidth || 96, canvas.clientHeight || 96, false);
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb59a7a, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1, 2, 2); scene.add(sun);
    cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(0, 0.5, 1.75); cam.lookAt(0, 0.32, 0);
    return true;
  }
  function frame() {
    raf = 0;
    if (!cur || canvas.offsetParent === null) return; // 開局畫面藏起來了：停
    const t = (performance.now() - t0) / 1000;
    cur.rotation.y = Math.sin(t * 0.9) * 0.9; // 左右轉身給人看，不整圈轉（背面比較無聊）
    cur.position.y = Math.abs(Math.sin(t * 3.2)) * 0.05;
    if (document.getElementById('mini')?.classList.contains('hidden') !== false) renderer.render(scene, cam); /* 開局畫面上在玩練習／派對小遊戲時先不畫 */
    raf = requestAnimationFrame(frame);
  }
  return {
    show(cid) {
      const c = CHARACTERS.find((x) => x.id === cid) || CHARACTERS[0];
      label.innerHTML = `<b>${c.icon} ${c.name}</b><span>特長「${c.skill}」：${c.skillDesc}</span>`;
      if (failed || (!renderer && !init())) return;
      if (id !== c.id) {
        if (cur) scene.remove(cur);
        cur = models[c.id] ||= makeChar(c.id);
        if (cur.userData.face) cur.userData.face.set('happy');
        scene.add(cur); id = c.id; t0 = performance.now();
      }
      if (!raf) raf = requestAnimationFrame(frame);
    },
  };
}
