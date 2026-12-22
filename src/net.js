// 連線層：PeerJS（瀏覽器點對點）。房主用房號當自己的 ID，客人連過去。
// 只負責把 JSON 訊息送到對面；誰能做什麼由 room.js 決定。
// 用的是 PeerJS 的公用配對伺服器，只會經手房號和連線資訊，遊戲內容走點對點。
const PREFIX = 'xigua-tycoon-v1-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉容易看錯的 I、O、0、1

export function randomCode() {
  return Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const hasPeer = () => typeof window.Peer === 'function';
// 心跳：對方直接關掉分頁或斷網時，瀏覽器不一定會通知「連線關了」，所以自己數——太久沒聽到對方就當作斷線
const PING_EVERY = 3000, DEAD_AFTER = 12000;

// 房主：h = { onOpen(), onData(connId, msg), onClose(connId), onError(type) }
export function openHost(code, h) {
  if (!hasPeer()) { setTimeout(() => h.onError('no-lib'), 0); return { send() {}, close() {} }; }
  const peer = new window.Peer(PREFIX + code, { debug: 1 });
  const conns = new Map();
  let n = 0, closing = false;
  peer.on('open', () => h.onOpen());
  peer.on('error', (e) => h.onError(e.type));
  peer.on('disconnected', () => { if (!closing && !peer.destroyed) peer.reconnect(); }); // 跟配對伺服器斷了就重連，已連上的客人不受影響
  /* 12/22：自己關掉時不能重連：PeerJS 的 destroy() 會先發 disconnected 才標成 destroyed，舊版在這時 reconnect，
     留下一條佔著房號的殭屍連線（同一個網頁裡想用同一個房號接回房間，一直「房號被佔用」，要重新整理才放掉） */
  peer.on('connection', (c) => {
    const id = ++n;
    const gone = () => { if (conns.delete(id)) { seen.delete(id); h.onClose(id); } };
    c.on('open', () => { conns.set(id, c); seen.set(id, Date.now()); });
    c.on('data', (d) => {
      if (!conns.has(id)) return;
      seen.set(id, Date.now());
      if (d && d.t === 'ping') { if (c.open) c.send({ t: 'pong' }); return; }
      h.onData(id, d);
    });
    c.on('close', gone);
    c.on('error', gone);
  });
  const seen = new Map(); // 每條連線最後一次有消息的時間
  const beat = setInterval(() => {
    for (const [id, c] of [...conns]) {
      if (Date.now() - seen.get(id) < DEAD_AFTER) continue;
      conns.delete(id); seen.delete(id);
      try { c.close(); } catch {}
      h.onClose(id);
    }
  }, PING_EVERY);
  return {
    send(id, msg) { const c = conns.get(id); if (c && c.open) c.send(msg); },
    close() { closing = true; clearInterval(beat); peer.destroy(); },
  };
}

// 客人：h = { onOpen(), onData(msg), onClose(), onError(type) }
export function openGuest(code, h) {
  if (!hasPeer()) { setTimeout(() => h.onError('no-lib'), 0); return { send() {}, close() {} }; }
  const peer = new window.Peer(undefined, { debug: 1 });
  let conn = null, closed = false, opened = false;
  const timer = setTimeout(() => { if (!opened && !closed) h.onError('timeout'); }, 15000);
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    conn.on('open', () => { opened = true; last = Date.now(); clearTimeout(timer); h.onOpen(); });
    conn.on('data', (d) => { last = Date.now(); if (d && d.t === 'pong') return; h.onData(d); });
    conn.on('close', lost);
    conn.on('error', lost);
  });
  peer.on('error', (e) => { if (!closed) h.onError(e.type); });
  let last = 0, dead = false;
  const lost = () => { if (!closed && !dead) { dead = true; h.onClose(); } };
  const beat = setInterval(() => {
    if (!opened || closed || dead) return;
    if (Date.now() - last > DEAD_AFTER) return lost(); // 房主太久沒回應
    if (conn && conn.open) conn.send({ t: 'ping' });
  }, PING_EVERY);
  return {
    send(msg) { if (conn && conn.open) conn.send(msg); },
    close() { closed = true; clearTimeout(timer); clearInterval(beat); peer.destroy(); },
  };
}
