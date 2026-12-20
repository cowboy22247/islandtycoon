// 房間邏輯（主機端）：座位、選角、開局、驗證客人的動作、斷線與重連。
// 不碰網路：怎麼把訊息送給某條連線由外面的 send(conn, msg) 決定，所以可以在 Node 裡用假連線測試。
//
// 客人 → 主機：{t:'hello', clientId, ver}  {t:'char', char}  {t:'name', name}  {t:'act', action}  {t:'emote', i}
// 主機 → 客人：{t:'lobby', seats, you}  {t:'start', state, you}  {t:'ev', events, state}
//              {t:'sync', state, log, you}  {t:'full', reason}  {t:'reject'}
import { CHARACTERS, cleanName } from './data.js?v=422';

const NEXT_KIND = { open: 'bot', bot: 'closed', closed: 'open' };

export function createRoom({ send, onChange = () => {}, onGuestAction = () => false, getSync = () => null, onEmote = () => {}, ver = null }) {
  const tag = ver != null ? { ver } : {}; /* 版本號跟著大廳／同步送出去，客人那邊對不上就提示重新整理 */
  const seats = [
    { kind: 'host', char: CHARACTERS[0].id, online: true, clientId: 'host', conn: null, pi: -1 },
    ...[1, 2, 3].map(() => ({ kind: 'open', char: null, online: false, clientId: null, conn: null, pi: -1 })),
  ];
  const room = { seats, started: false, short: false, off: [] }; // short＝房主選了 10 回合短局（只是給客人看的，開局時由房主的畫面決定）

  const taken = (except) => new Set(seats.filter((s, i) => i !== except && s.char && s.kind !== 'open' && s.kind !== 'closed').map((s) => s.char));
  const freeChar = (except) => CHARACTERS.find((c) => !taken(except).has(c.id)).id;
  const view = () => seats.map((s) => ({ kind: s.kind, char: s.char, online: s.online, name: s.name || '' }));
  const guests = () => seats.map((s, i) => [s, i]).filter(([s]) => s.kind === 'guest' && s.online);

  function pushLobby() {
    for (const [s, i] of guests()) send(s.conn, { t: 'lobby', seats: view(), you: i, short: room.short, off: room.off, ...tag });
    onChange();
  }
  room.broadcast = (msg) => { for (const [s] of guests()) send(s.conn, msg); };

  room.handle = (conn, msg) => {
    if (!msg || typeof msg !== 'object') return;
    const idx = seats.findIndex((s) => s.kind === 'guest' && s.conn === conn);
    if (msg.t === 'hello') {
      const id = String(msg.clientId || '').slice(0, 64);
      if (!id) return;
      if (ver != null && msg.ver !== ver) return send(conn, { t: 'full', reason: '你和房主的遊戲版本不一樣：請兩邊都重新整理網頁（按 F5 或下拉重新載入）再加入' }); /* 新舊版本混著玩，認不得的新聞、小遊戲會讓舊版當掉 */
      let i = seats.findIndex((s) => s.kind === 'guest' && s.clientId === id); // 重連：回到原座位
      if (i < 0) {
        if (room.started) return send(conn, { t: 'full', reason: '這個房間已經開始遊戲了' });
        i = seats.findIndex((s) => s.kind === 'open');
        if (i < 0) return send(conn, { t: 'full', reason: '房間滿了' });
        Object.assign(seats[i], { kind: 'guest', clientId: id, char: freeChar(i) });
      }
      Object.assign(seats[i], { conn, online: true });
      if (room.started) {
        const s = getSync();
        send(conn, { t: 'sync', state: s.state, log: s.log, you: seats[i].pi, ...tag });
        onChange();
      } else pushLobby();
    } else if (msg.t === 'char' && idx >= 0 && !room.started) {
      if (CHARACTERS.some((c) => c.id === msg.char) && !taken(idx).has(msg.char)) seats[idx].char = msg.char;
      pushLobby();
    } else if (msg.t === 'name' && idx >= 0 && !room.started) {
      seats[idx].name = cleanName(msg.name);
      pushLobby();
    } else if (msg.t === 'emote' && idx >= 0 && room.started) {
      onEmote(seats[idx].pi, msg.i | 0); // 表情：交給外面決定要不要顯示、轉發
    } else if (msg.t === 'act' && idx >= 0 && room.started) {
      if (!onGuestAction(seats[idx].pi, msg.action)) send(conn, { t: 'reject' });
    }
  };

  room.connClosed = (conn) => {
    const s = seats.find((x) => x.kind === 'guest' && x.conn === conn);
    if (!s) return;
    if (room.started) { s.online = false; s.conn = null; onChange(); } // 遊戲中：留著座位，先由電腦代打
    else { Object.assign(s, { kind: 'open', char: null, online: false, clientId: null, conn: null, name: '' }); pushLobby(); }
  };

  // 房主操作
  room.cycleSeat = (i) => {
    const s = seats[i];
    if (room.started || !NEXT_KIND[s.kind]) return;
    s.kind = NEXT_KIND[s.kind];
    s.char = s.kind === 'bot' ? freeChar(i) : null;
    pushLobby();
  };
  room.setHostName = (name) => { if (!room.started) { seats[0].name = cleanName(name); pushLobby(); } };
  room.setHostChar = (char) => {
    if (!room.started && !taken(0).has(char)) seats[0].char = char;
    pushLobby();
  };
  // 房主關掉了哪些玩法（中文名稱的陣列，一樣只是給客人看的）
  room.setOff = (list) => {
    const v = Array.isArray(list) ? list.slice(0, 8).map((x) => String(x).slice(0, 20)) : [];
    if (room.started || JSON.stringify(v) === JSON.stringify(room.off)) return;
    room.off = v; pushLobby();
  };
  room.setShort =(v) => { if (room.started || room.short === !!v) return; room.short = !!v; pushLobby(); };
  const playing = () => seats.filter((s) => ['host', 'guest', 'bot'].includes(s.kind));
  room.canStart = () => !room.started && playing().length >= 2;

  // 開局：回傳給 createGame 用的玩家清單；空位直接關掉
  room.start = () => {
    if (!room.canStart()) return null;
    room.started = true;
    seats.forEach((s) => { if (s.kind === 'open') s.kind = 'closed'; });
    return playing().map((s, pi) => {
      s.pi = pi;
      return { name: (s.kind !== 'bot' && s.name) || CHARACTERS.find((c) => c.id === s.char).name, char: s.char, bot: s.kind === 'bot' };
    });
  };
  room.announceStart = (state) => {
    for (const [s] of guests()) send(s.conn, { t: 'start', state, you: s.pi });
  };
  room.isOffline = (pi) => seats.some((s) => s.pi === pi && s.kind === 'guest' && !s.online);
  room.hostPi = () => seats[0].pi;
  room.view = view;
  return room;
}
