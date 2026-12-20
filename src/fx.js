// 畫面特效：描邊、粒子、後製（發光＋模型屋式的遠近模糊）。只給 view3d.js 用。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ───────── 描邊：把模型放大一點、只畫背面，看起來就像卡通外框 ─────────
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x3b2a22, side: THREE.BackSide });
export function addOutline(root, th = 0.012, minSize = 0.06) {
  const list = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.noOutline) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m && m.isMeshStandardMaterial && !m.transparent) list.push(o);
  });
  const size = new THREE.Vector3();
  for (const m of list) {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    m.geometry.boundingBox.getSize(size);
    const sx = size.x * Math.abs(m.scale.x), sy = size.y * Math.abs(m.scale.y), sz = size.z * Math.abs(m.scale.z);
    if (Math.max(sx, sy, sz) < minSize) continue;
    const o = new THREE.Mesh(m.geometry, OUTLINE);
    o.scale.set(1 + (2 * th) / Math.max(sx, 0.02), 1 + (2 * th) / Math.max(sy, 0.02), 1 + (2 * th) / Math.max(sz, 0.02));
    o.userData.noOutline = true; o.raycast = () => {};
    m.add(o);
  }
  return root;
}

// ───────── 粒子：金幣、星星、煙、彩紙 ─────────
function tex(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const TEX = {
  coin: () => tex((x) => {
    x.fillStyle = '#b8791a'; x.beginPath(); x.arc(32, 32, 28, 0, 7); x.fill();
    x.fillStyle = '#ffd24a'; x.beginPath(); x.arc(32, 30, 25, 0, 7); x.fill();
    x.fillStyle = '#b8791a'; x.font = '900 34px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('$', 32, 32);
  }),
  star: () => tex((x) => {
    x.fillStyle = '#fff3a0'; x.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 12 : 29, a = (i / 10) * Math.PI * 2 - Math.PI / 2; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    x.fill();
  }),
  puff: () => tex((x) => {
    const g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  }),
  bit: () => tex((x) => { x.fillStyle = '#fff'; x.fillRect(14, 20, 36, 24); }),
};
const KIND = {
  coin: { size: 0.2, grav: 7, life: 0.9, glow: 1.5 },
  star: { size: 0.24, grav: 2, life: 0.8, glow: 1.9 },
  puff: { size: 0.34, grav: -0.3, life: 0.6, glow: 1, grow: 1.8 },
  bit: { size: 0.13, grav: 5, life: 1.3, glow: 1.1, spin: 9 },
};

export function createParticles(scene) {
  const cache = {}, live = [], idle = [];
  const getTex = (k) => (cache[k] ||= TEX[k]());

  function spawn(kind, pos, o = {}) {
    if (live.length > 220) return;
    const K = KIND[kind];
    const s = idle.pop() || new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, transparent: true }));
    s.material.map = getTex(kind);
    s.material.color.set(o.color ?? 0xffffff).multiplyScalar(K.glow);
    s.material.opacity = 1; s.material.rotation = Math.random() * 6;
    s.position.copy(pos);
    const size = K.size * (o.size ?? 1) * (0.8 + Math.random() * 0.4);
    s.scale.setScalar(size);
    s.userData = {
      K, size, t: -(o.delay ?? 0), life: (o.life ?? K.life) * (0.8 + Math.random() * 0.4),
      v: o.v || new THREE.Vector3(), from: o.to ? pos.clone() : null, to: o.to || null, arc: o.arc ?? 1,
    };
    s.visible = s.userData.t >= 0;
    scene.add(s); live.push(s);
  }

  // 從一個點往外噴
  function burst(kind, pos, n, o = {}) {
    const up = o.up ?? 2.6, spread = o.spread ?? 1.2;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = spread * (0.35 + Math.random() * 0.65);
      spawn(kind, pos, { ...o, v: new THREE.Vector3(Math.cos(a) * r, up * (0.6 + Math.random() * 0.6), Math.sin(a) * r) });
    }
  }
  // 從 a 飛到 b（付過路費的金幣）
  function fly(kind, a, b, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const p = a.clone(); p.x += (Math.random() - 0.5) * 0.2; p.z += (Math.random() - 0.5) * 0.2;
      spawn(kind, p, { ...o, to: b, delay: i * 0.045, life: 0.55, arc: 0.9 + Math.random() * 0.6 });
    }
  }

  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i], u = s.userData;
      u.t += dt;
      if (u.t < 0) continue;
      s.visible = true;
      const k = u.t / u.life;
      if (k >= 1) { scene.remove(s); live.splice(i, 1); idle.push(s); continue; }
      if (u.to) {
        s.position.lerpVectors(u.from, u.to, k);
        s.position.y += Math.sin(k * Math.PI) * u.arc;
      } else {
        u.v.y -= u.K.grav * dt;
        s.position.addScaledVector(u.v, dt);
        if (s.position.y < 0.08 && u.K.grav > 0) { s.position.y = 0.08; u.v.y *= -0.35; u.v.x *= 0.6; u.v.z *= 0.6; }
      }
      if (u.K.spin) s.material.rotation += u.K.spin * dt;
      if (u.K.grow) s.scale.setScalar(u.size * (1 + k * u.K.grow));
      s.material.opacity = u.to ? 1 : Math.min(1, (1 - k) * 2.2);
    }
  }
  return { burst, fly, update };
}

// ───────── 後製 ─────────
// 模型屋感：畫面上下兩端稍微模糊（tilt-shift），再加一點暗角和飽和度
const TiltShader = {
  uniforms: { tDiffuse: { value: null }, uAspect: { value: 1 }, uAmount: { value: 0.007 }, uCenter: { value: 0.5 }, uBand: { value: 0.36 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uAspect, uAmount, uCenter, uBand; varying vec2 vUv;
    void main(){
      float d = abs(vUv.y - uCenter);
      float r = uAmount * smoothstep(uBand, 0.55, d);
      vec4 c = texture2D(tDiffuse, vUv);
      if (r > 0.0004) {
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996, q = sqrt((float(i) + 0.5) / 12.0) * r;
          c += texture2D(tDiffuse, vUv + vec2(cos(a) / uAspect, sin(a)) * q);
        }
        c /= 13.0;
      }
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, 1.12);
      vec2 v = vUv - 0.5;
      c.rgb *= 1.0 - dot(v, v) * 0.38;
      gl_FragColor = c;
    }`,
};

export function createPost(renderer, scene, camera) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.55, 1.0);
  composer.addPass(bloom);
  const tilt = new ShaderPass(TiltShader);
  composer.addPass(tilt);
  composer.addPass(new OutputPass());
  return {
    bloom, tilt,
    setSize(w, h, pr) { composer.setPixelRatio(pr); composer.setSize(w, h); tilt.uniforms.uAspect.value = w / h; },
    render() { composer.render(); },
  };
}
