// One shared online room. Whoever enters first claims the room's name on the PeerJS broker and becomes the host: their browser runs the match
// for everyone. The others connect straight to the host (WebRTC), or through relay.js when a network forbids that. If the host leaves, the next in line takes over and the match goes on.
import { emit, on } from '../core/bus.js';
import { settings } from '../core/settings.js';
import { MODES } from '../core/rules.js';
import { cleanLoad, current, downNews, hands } from './sync.js';
import * as relay from './relay.js';
import { isCast } from '../game/cast.js';
export const RATE = 30; // news per second
const VERSION = 7, MAX = 16, SILENT = 9000, LIB = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/+esm';
const tag = (new URLSearchParams(location.search).get('room') ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24); // ?room=name is a separate room
let NAME = `kav-maga-v${VERSION}-${tag || 'open'}`; const wait = ms => new Promise(r => setTimeout(r, ms));
// Servers that tell a computer its public address, needed for a direct line between two homes
const ICE = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };
let Peer, gate = null, run = 0, me = null, link = null, ticks = 0, resume = null, resumeAt = 0;
export const room = { state: 'off', host: false, id: null, people: [], opts: { mode: 'tdm', size: 4, difficulty: 'normal' }, live: false, note: '', via: '', ping: 0, match: null, begin: null, over: null, tag, supportsDown: true, capture: input => room.match && hands(room.match, input) };
// What happens to the wounded in the host's match, told to everybody
const tell = (type, news) => on(type, p => { if (room.host && room.match?.players.includes(p)) all(news(p)); }); tell('down', downNews); tell('revive', p => ({ t: 'up', n: p.n })); tell('ability', p => ({ t: 'gift', n: p.n }));
const changed = () => emit('room', room), say = (state, note = '') => { room.state = state; room.note = note; changed(); };
const load = () => ({ primary: settings.primary, secondary: settings.secondary, builds: { [settings.primary]: settings.builds[settings.primary], [settings.secondary]: settings.builds[settings.secondary] } });
const cleanLook = id => isCast(String(id)) ? String(id) : 'soldier'; // which character a player chose. Old pages do not know this field and show an ordinary soldier.
const cleanName = n => String(n ?? '').replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 14) || 'שחקן';

// --- connecting ---
// place: which prepared map everybody stands on, empty for the built-in one. Each has a room of its own, so nobody walks through walls that others do not see.
export async function join(place = '') {
  if (room.state !== 'off' && room.state !== 'error') return; NAME = `kav-maga-v${VERSION}-${tag || 'open'}${place && '-' + place}`; room.id = Math.random().toString(36).slice(2, 10); resume = null; await enter('מתחברים…');
}
async function enter(note) {
  const mine = ++run; say('joining', note);
  try {
    Peer ??= (await import(LIB)).Peer;
    for (let i = 0, dead = 0; i < 14 && dead < 2; i++) {
      const p = await claim(); if (mine !== run) return p?.destroy(); if (p) return host(p);
      const r = await dial(mine); if (mine !== run) return; if (r === true) return; if (r === 'full') return fail('הקרב מלא כרגע. נסו שוב בעוד כמה דקות.'); if (r === 'timeout') dead++; await wait(700 + Math.random() * 900); if (mine !== run) return;
    }
    fail('לא הצלחנו להתחבר לשחקנים האחרים. ייתכן שהרשת שלכם חוסמת חיבור ישיר. נסו שוב, או רשת אחרת.');
  } catch (e) { console.warn('room', e); if (mine === run) fail('אין חיבור לשרת ההיכרות. בדקו את האינטרנט ונסו שוב.'); }
}
export function fail(note) { close(); say('error', note); }
const opened = (p, ms = 12000) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('broker timeout')), ms); p.on('open', () => { clearTimeout(t); ok(true); }); p.on('error', e => { clearTimeout(t); no(e); }); });
async function claim() { const p = new Peer(NAME, ICE); try { await opened(p); return p; } catch (e) { p.destroy(); if (e.type === 'unavailable-id') return null; throw e; } }
async function dial(mine) {
  const p = new Peer(ICE); await opened(p).catch(e => { p.destroy(); throw e; }); if (mine !== run) return p.destroy();
  return new Promise(done => {
    // A direct line first. If it does not open quickly, the way around starts as well, and the first to open is used.
    let settled = false, used = null, alt = null; const around = () => { if (settled || used || alt) return; alt = relay.call(NAME); use(alt, null); };
    const end = r => { if (settled) return; settled = true; clearTimeout(t); clearTimeout(t2); if (r !== true) { p.destroy(); alt?.close(); } else if (link.relay) p.destroy(); else alt?.close(); done(r); }, t = setTimeout(() => end('timeout'), 17000), t2 = setTimeout(around, 1800);
    const use = (c0, peer) => {
      c0.on('open', (_, c = c0) => { if (mine !== run || settled || used) return c0.close(); used = c; clearTimeout(t2); if (c.relay) c.on('fast', m => get(m, c)); else quick(c, m => get(m, c)); c.send({ t: 'join', id: room.id, name: cleanName(settings.name), load: load(), look: settings.character }); });
      c0.on('data', (m, c = c0) => { if (m?.t === 'full') return end('full'); if (m?.t === 'hi' && !settled) { me = peer; link = c; c.last = performance.now(); room.host = false; room.via = c.relay ? 'relay' : 'direct'; room.ping = 0; end(true); } if (link === c) get(m, c); });
      c0.on('close', (_, c = c0) => { if (link === c) lost(); else if (used === c) end('gone'); else if (peer) around(); });
    };
    p.on('error', e => { if (e.type === 'peer-unavailable') end('gone'); else around(); }); use(p.connect(NAME, { reliable: true, serialization: 'json' }), p);
  });
}
// Second channel without retransmission, for positions: a late one is worthless
function quick(c, got) { try { const f = c.peerConnection.createDataChannel('fast', { negotiated: true, id: 100, ordered: false, maxRetransmits: 0 }); f.binaryType = 'arraybuffer'; f.onmessage = e => { try { got(typeof e.data === 'string' ? JSON.parse(e.data) : { bin: e.data }); } catch (x) { console.warn('fast', x); } }; c.fast = f; } catch (e) { console.warn('fast channel', e); } }
function fast(c, text, m, often) { if (often && c.relay && ticks % 2) return; /* half the news on the way around */ if (c.fast?.readyState === 'open') { if (c.fast.bufferedAmount < 3000) c.fast.send(text); /* a full line: skip this one, a newer one follows at once */ } else if (c.open) c.send(m); }

// --- host ---
function host(p) {
  me = p; room.host = true; room.live = false; room.people = [{ id: room.id, name: cleanName(settings.name), look: cleanLook(settings.character) }]; Object.assign(room.opts, resume?.opts);
  p.on('disconnected', () => { if (me === p && !p.destroyed) setTimeout(() => { if (me === p && !p.destroyed && p.disconnected) p.reconnect(); }, 1500); }); p.on('error', e => console.warn('host', e.type));
  const met = c => { const news = m => c.person && m?.i && guard(() => room.match?.fromPlayer(c.person.id, m)); c.last = performance.now(); if (c.relay) c.on('fast', m => { c.last = performance.now(); news(m); }); else c.on('open', () => quick(c, news)); c.on('data', m => guard(() => fromGuest(c, m))); c.on('close', () => gone(c)); };
  p.on('connection', met); gate = relay.host(NAME, met); room.via = ''; room.ping = 0;
  resumeAt = resume ? performance.now() + 4500 : 0; say('lobby', resume ? 'המארח יצא. אתם מריצים עכשיו את הקרב, והוא ממשיך מיד.' : '');
}
const guard = f => { try { f(); } catch (e) { console.warn('bad message', e); } };
function fromGuest(c, m) {
  c.last = performance.now(); if (!m || typeof m !== 'object') return;
  if (m.t === 'ping') return c.send({ t: 'pong', at: +m.at || 0 });
  if (m.t === 'join' && !c.person) {
    if (room.people.length >= MAX) { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); return; }
    const id = String(m.id ?? '').replace(/[^a-z0-9]/g, '').slice(0, 12); if (id.length < 6 || id === room.id) return c.close(); const old = room.people.find(q => q.id === id); if (old) { old.conn.close(); gone(old.conn); }
    let name = cleanName(m.name), i = 2; const base = name.slice(0, 11); while (room.people.some(q => q.name === name)) name = `${base} ${i++}`;
    c.person = { id, name, conn: c, load: cleanLoad(m.load), look: cleanLook(m.look) }; room.people.push(c.person); c.send({ t: 'hi' }); lobby();
    if (room.match) { room.match.enter(c.person); c.send(room.match.briefing()); for (const m of current(room.match)) c.send(m); }
  } else if (m.t === 'load' && c.person) { c.person.load = cleanLoad(m.load); room.match?.fromPlayer(c.person.id, { t: 'load', load: c.person.load }); if (m.look !== undefined && cleanLook(m.look) !== c.person.look) { c.person.look = cleanLook(m.look); lobby(); } }
  else if (m.t === 'act') { const now = performance.now(); if (!c.person || now - (c.person.acted ?? -9999) < 1500) return; c.person.acted = now; greet(c.person.id); }
  else if (c.person) room.match?.fromPlayer(c.person.id, m);
}
function gone(c) { if (!c.person || !room.host) return; const id = c.person.id; c.person = null; room.people = room.people.filter(q => q.conn !== c); room.match?.leave(id); lobby(); }
function lobby() { all({ t: 'lobby', people: room.people.map(({ id, name, look }) => ({ id, name, look })), opts: room.opts, live: room.live }); changed(); }
export function setOpt(k, v) { if (!room.host) return; room.opts[k] = v; lobby(); }
export function start() { if (!room.host || room.state !== 'lobby' || room.live) return; room.live = true; resumeAt = 0; const r = resume; room.people[0].name = cleanName(settings.name); lobby(); room.begin({ net: room, people: room.people, ...room.opts, resume: r }); resume = null; all(room.match.briefing()); }
// The match is over: everyone is back in the lobby and the host may start another
export function finished() { room.live = false; room.match = null; if (room.host) lobby(); else changed(); }

// --- guest ---
function get(m, c) {
  if (link !== c || !m) return; c.last = performance.now();
  try {
    if (m.t === 'lobby') { room.people = m.people.slice(0, MAX).map(p => ({ id: String(p.id), name: cleanName(p.name), look: cleanLook(p.look) })); room.opts = { mode: Object.hasOwn(MODES, m.opts.mode) ? m.opts.mode : 'tdm', size: +m.opts.size || 4, difficulty: String(m.opts.difficulty) }; room.live = !!m.live; if (room.state !== 'lobby') room.state = 'lobby'; room.note = ''; changed(); }
    else if (m.t === 'start') { room.live = true; resume = null; room.begin({ net: room, client: true, ...m }); }
    else if (m.t === 'pong') { const ms = Math.max(0, performance.now() - m.at); room.ping = Math.round(room.ping ? room.ping * .7 + ms * .3 : ms); }
    else if (m.t === 'act') room.act?.(String(m.id));
    else if (m.t !== 'hi' && m.t !== 'ping') room.match?.fromHost(m);
  } catch (e) { console.warn('from host', e); }
}
function lost() {
  const rank = Math.max(0, room.people.slice(1).findIndex(p => p.id === room.id)); resume = room.match && room.live && room.match.phase !== 'ended' ? room.match.legacy(room.opts) : null; const was = resume;
  close(true); room.over?.(); resume = was; const mine = ++run; say('joining', 'המארח יצא. מחברים את כולם מחדש…'); setTimeout(() => { if (mine === run) enter(room.note); }, 300 + rank * 2200);
}
// --- both ---
// A player waves. The host tells everybody else.
function greet(id) { if (id !== room.id) room.act?.(id); all({ t: 'act', id }, id); }
export function wave() { if (!room.live) return; if (room.host) greet(room.id); else room.send({ t: 'act' }); }
const stamp = m => room.match ? { ...m, T: room.match.now } : m; // when it happened, on the clock of the host
export function all(m, but) { m = stamp(m); for (const p of room.people) if (p.conn?.open && p.id !== but) p.conn.send(m); }
room.all = all; room.to = (id, m) => { const c = room.people.find(p => p.id === id)?.conn; if (c?.open) c.send(stamp(m)); };
room.fastAll = (m, but) => { const raw = m instanceof ArrayBuffer, text = raw ? m : JSON.stringify(m); if (raw) m = { get bin() { return [...new Uint8Array(text)]; } }; for (const p of room.people) if (p.conn?.open && p.id !== but) fast(p.conn, text, m, raw); };
room.send = m => { if (link?.open) link.send(room.match?.me ? { ...m, life: room.match.me.life } : m); }; room.fast = m => { if (link?.open) fast(link, JSON.stringify(m), m, true); };
function close(quiet) { const p = me, c = link; me = link = null; gate?.close(); gate = null; room.match = null; for (const q of room.people) q.conn?.close(); if (!quiet) room.people = []; room.live = room.host = false; c?.close(); p?.destroy(); }
export function leave() { run++; resume = null; close(); say('off'); }
export function tick() {
  ticks++; const now = performance.now();
  if (room.host) { if (ticks % RATE === 0) { all({ t: 'ping' }); for (const p of [...room.people]) if (p.conn && now - p.conn.last > SILENT) { const c = p.conn; c.close(); gone(c); } } if (resumeAt && now > resumeAt) start(); }
  else if (link) { if (ticks % RATE === 0) link.send({ t: 'ping', at: Math.round(now) }); if (now - link.last > SILENT) return lost(); }
  if (room.match && room.live) guard(() => room.match.sync(ticks));
}
on('settings', e => { if (room.state === 'off' || !['primary', 'secondary', 'builds', 'character'].includes(e.key)) return; if (room.host) { if (e.key === 'character' && room.people[0]) { room.people[0].look = cleanLook(settings.character); lobby(); } return; } room.send({ t: 'load', load: load(), look: settings.character }); });
addEventListener('pagehide', () => { if (room.state !== 'off') close(); });
