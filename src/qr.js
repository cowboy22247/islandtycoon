/* 房間 QR code 產生器（12/22）：在自己的裝置上算，不用外部網站，房號不會傳出去。
   只做這個遊戲用得到的：位元組模式、錯誤更正等級 M、第 1～9 版（最多 180 位元組），照 ISO/IEC 18004。
   qrMatrix(文字) → 二維陣列（true＝黑格），太長回 null；qrSvg(文字) → 可以直接放進網頁的 SVG，太長回空字串 */

/* 每版：[總字碼數, 每塊的更正碼數, 塊數, 對位圖案的座標]（等級 M） */
const VERS = [null, [26, 10, 1, []], [44, 16, 1, [6, 18]], [70, 26, 1, [6, 22]], [100, 18, 2, [6, 26]], [134, 24, 2, [6, 30]],
  [172, 16, 4, [6, 34]], [196, 18, 4, [6, 22, 38]], [242, 22, 4, [6, 24, 42]], [292, 22, 5, [6, 26, 46]]];

/* GF(256) 乘法（多項式 0x11D），算錯誤更正碼用 */
function mul(a, b) {
  let r = 0;
  for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11d); r ^= ((b >>> i) & 1) * a; }
  return r;
}
function eccOf(data, n) {
  const gen = Array(n).fill(0); gen[n - 1] = 1;
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) { gen[j] = mul(gen[j], root); if (j + 1 < n) gen[j] ^= gen[j + 1]; }
    root = mul(root, 2);
  }
  const rem = Array(n).fill(0);
  for (const b of data) {
    const f = b ^ rem.shift(); rem.push(0);
    gen.forEach((g, i) => { rem[i] ^= mul(g, f); });
  }
  return rem;
}

/* 八種遮罩：x＝欄、y＝列，結果是 0 的格子要反轉 */
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

/* 扣分：同色連太長、2×2 同色、像定位圖案的排列、黑白比例太偏。分數最低的遮罩最好掃 */
function penalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  for (const at of [(i, j) => m[i][j], (i, j) => m[j][i]]) {
    for (let i = 0; i < n; i++) {
      let run = 0, line = '';
      for (let j = 0; j < n; j++) {
        run = j && at(i, j) === at(i, j - 1) ? run + 1 : 1;
        if (run === 5) p += 3; else if (run > 5) p++;
        line += at(i, j) ? '1' : '0';
      }
      for (const pat of ['10111010000', '00001011101']) for (let k = line.indexOf(pat); k >= 0; k = line.indexOf(pat, k + 1)) p += 40;
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (y && x && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
  }
  return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  const ver = VERS.findIndex((v) => v && bytes.length + 2 <= v[0] - v[1] * v[2]);
  if (ver < 0) return null;
  const [total, ecLen, blocks, align] = VERS[ver], cap = total - ecLen * blocks, n = ver * 4 + 17;

  /* 1. 資料：模式 4 位元＋長度 8 位元＋內容＋結尾，剩下的補 EC、11 */
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);

  /* 2. 分塊、算更正碼、交錯排列（前面幾塊短、後面幾塊多一個） */
  const base = Math.floor(cap / blocks), shorts = blocks - (cap % blocks), parts = [];
  for (let i = 0, at = 0; i < blocks; i++) { const len = base + (i < shorts ? 0 : 1); parts.push(data.slice(at, at + len)); at += len; }
  const eccs = parts.map((d) => eccOf(d, ecLen)), words = [];
  for (let i = 0; i <= base; i++) for (const d of parts) if (i < d.length) words.push(d[i]);
  for (let i = 0; i < ecLen; i++) for (const e of eccs) words.push(e[i]);

  /* 3. 固定圖案：定位、對位、時序線、格式（先佔位）、版本 */
  const m = Array.from({ length: n }, () => Array(n).fill(false)), fixed = Array.from({ length: n }, () => Array(n).fill(false));
  const set = (x, y, v) => { m[y][x] = !!v; fixed[y][x] = true; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
    if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
  }
  for (const cx of align) for (const cy of align) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === n - 7) || (cx === n - 7 && cy === 6)) continue; /* 這三個角是定位圖案 */
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const format = (mask) => {
    let rem = mask; /* 等級 M 的代號是 00，所以資料就是遮罩編號 */
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412, bit = (i) => (f >>> i) & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, 1);
  };
  format(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const v = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, (v >>> i) & 1); set(b, a, (v >>> i) & 1); }
  }

  /* 4. 從右下角開始，兩欄一組上下來回填資料 */
  bits = words.map((w) => w.toString(2).padStart(8, '0')).join('');
  let at = 0, up = true;
  for (let right = n - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5; /* 跳過直的時序線 */
    for (let k = 0; k < n; k++) for (const x of [right, right - 1]) {
      const y = up ? n - 1 - k : k;
      if (!fixed[y][x]) m[y][x] = bits[at++] === '1';
    }
  }

  /* 5. 八種遮罩都試，挑最好掃的 */
  const flip = (k) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[k](x, y) === 0) m[y][x] = !m[y][x]; };
  let best = 0, low = Infinity;
  for (let k = 0; k < 8; k++) { flip(k); format(k); const p = penalty(m); if (p < low) { low = p; best = k; } flip(k); }
  flip(best); format(best);
  return m;
}

/* 四邊各留 4 格白邊（規格要求，少了會掃不到）；底一定是白的，不跟著網頁配色 */
export function qrSvg(text) {
  const m = qrMatrix(text);
  if (!m) return '';
  const n = m.length + 8;
  const d = m.map((row, y) => row.map((v, x) => (v ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
  return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="加入房間的 QR code" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
