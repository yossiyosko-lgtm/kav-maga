// What travels between the host's match and the guests' matches. Movement belongs to each player's own browser (no lag when walking or aiming);
// health, deaths, scores, bots, flags and dropped ammunition belong to the host. A guest reports whom it hit; the host works out the damage from its own weapon table.
import * as THREE from 'three';
import { WEAPONS } from '../core/weapons.js';
import { HEALTH, HEAL, NADES } from '../core/rules.js';
import { picks } from '../core/attachments.js';
import { canAct } from '../core/roles.js';
import { emit } from '../core/bus.js';
import { play } from '../core/audio.js';
import { slideTo, pushOut } from '../sim/reach.js';
const { clamp, lerp } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const G = 1, RUN = 2, AIM = 4, LOAD = 8, SLIDE = 16, ALIVE = 32, SEEN = 64, SAFE = 128;
const c2 = n => Math.round(n * 100) / 100, c3 = n => Math.round(n * 1000) / 1000, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), vec = v => [c2(v.x), c2(v.y), c2(v.z)];
const fine = (a, n) => Array.isArray(a) && a.length >= n && a.slice(0, n).every(Number.isFinite), own = id => Object.hasOwn(WEAPONS, id);
const ZONES = ['head', 'chest', 'body', 'limb'];
export const cleanLoad = l => { const p = own(l?.primary) && WEAPONS[l.primary].slot === 1 ? l.primary : 'shaham', s = own(l?.secondary) && WEAPONS[l.secondary].slot === 2 ? l.secondary : 'ziz', b = l?.builds ?? {}; return [[p, picks(p, b[p])], [s, picks(s, b[s])]]; };
export const cleanGuns = g => (Array.isArray(g) ? g : []).slice(0, 2).filter(x => own(x?.[0])).map(([id, p]) => [id, picks(id, p)]);

function bits(M, p) {
  const me = p === M.me; return (p.ground ? G : 0) | (p.sprint ? RUN : 0) | ((me ? p.ads > .2 || M.now - p.lastShot < 2 : p.engaged) ? AIM : 0) | (p.reload > 0 || p.heal > 0 || p.loading ? LOAD : 0) | (p.slide > 0 || p.sliding ? SLIDE : 0) | (p.alive ? ALIVE : 0) | (M.now < p.seenUntil ? SEEN : 0) | (M.now < p.shield ? SAFE : 0);
}
const pack = (M, p) => [p.n, ...vec(p.cap.start), c3(wrap(p.yaw)), c3(p.pitch ?? 0), c2(p.low), bits(M, p), p.slot, Math.ceil(clamp(p.hp / HEALTH, 0, 1) * 127), Math.round(p.armor), c2(p.lean || 0)];
// One more byte for the wounded and the roles: lies on the ground, saves somebody, and how full the charge of his ability is (0 to 63)
const LIES = 128, SAVES = 64, state = p => (p.down > 0 ? LIES : 0) | (p.saving != null ? SAVES : 0) | Math.floor(clamp(p.charge ?? 0, 0, 1) * 63);
// The state of everybody as bytes: 17 per player, a quarter of the same thing as text. This is nearly all of the traffic, so it decides who can play on a weak line.
const PH = ['countdown', 'live', 'ended'], TEAM = [null, 'a', 'b'];
function packAll(M) {
  const P = M.players.filter(p => p.cap), F = M.flags, d = new DataView(new ArrayBuffer(24 + F.length * 5 + P.length * 17)); let o = 0; const u8 = v => d.setUint8(o++, v), i16 = v => { d.setInt16(o, clamp(Math.round(v), -32767, 32767)); o += 2; }, f = v => { d.setFloat32(o, v); o += 4; };
  u8(2); f(M.now); f(M.time); f(M.countdown); u8(Math.max(0, PH.indexOf(M.phase))); f(M.scores.a); f(M.scores.b); u8(F.length); for (const k of F) { u8(Math.max(0, TEAM.indexOf(k.owner ?? null)) | Math.max(0, TEAM.indexOf(k.by ?? null)) << 2 | (k.contested ? 16 : 0)); f(k.progress); } u8(P.length);
  for (const p of P) { const [n, x, y, z, yaw, pitch, low, b, slot, hp, armor, lean] = pack(M, p); d.setUint16(o, n); o += 2; i16(x * 50); i16(y * 50); i16(z * 50); i16(yaw * 10000); d.setInt8(o++, clamp(Math.round(pitch * 80), -127, 127)); u8(low * 200); u8(b); u8(clamp(hp, 0, 127) | (slot ? 128 : 0)); u8(clamp(armor, 0, 255)); d.setInt8(o++, Math.round(lean * 100)); u8(state(p)); }
  return d.buffer;
}
function unpackAll(bytes) {
  if (Array.isArray(bytes)) bytes = Uint8Array.from(bytes); const d = bytes instanceof ArrayBuffer ? new DataView(bytes) : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let o = 0; const u8 = () => d.getUint8(o++), i16 = () => (o += 2, d.getInt16(o - 2)), f = () => (o += 4, d.getFloat32(o - 4)); if (u8() !== 2) return {};
  const m = { T: f(), t: f(), c: f(), ph: PH[u8()], s: [f(), f()], f: [], p: [] }; for (let i = u8(); i > 0; i--) { const b = u8(); m.f.push([TEAM[b & 3] ?? null, f(), TEAM[b >> 2 & 3] ?? null, !!(b & 16)]); }
  for (let i = u8(); i > 0; i--) { o += 2; const a = [d.getUint16(o - 2), i16() / 50, i16() / 50, i16() / 50, i16() / 10000, d.getInt8(o++) / 80, u8() / 200, u8()], h = u8(); a.push(h >> 7, h & 127, u8(), d.getInt8(o++) / 100, u8()); m.p.push(a); } return m;
}
// Thirty times a second
export function sync(M, tick) {
  if (M.phase === 'ended') return; const { net } = M;
  if (M.client) { const m = M.me; if (m.alive && m.cap) net.fast({ i: [...pack(M, m).slice(1, 9), m.life, c3(M.now), m.guns[0].mag, m.guns[0].reserve, m.guns[1].mag, m.guns[1].reserve, c2(m.lean), m.helps ? 1 : 0, m.frag] }); return; }
  net.fastAll(packAll(M));
  if (tick % 30 === 0) net.all({ t: 'board', l: M.players.map(p => [p.n, p.kills, p.deaths, p.score]) });
  for (const p of M.players) if (p.saving !== (p.told ?? null)) { p.told = p.saving; net.all(saveNews(p)); }
  const boxes = (M.supplies ?? []).map(b => b.until).join(); if (boxes !== (M.sentBoxes ?? '')) { M.sentBoxes = boxes; net.all(boxList(M)); }
  if (M.drops.rev !== M.sentDrops) { M.sentDrops = M.drops.rev; net.all(dropList(M)); }
}
export const dropList = M => ({ t: 'drops', l: M.drops.list.map(k => [...vec(k.pos), c2(k.turn), c2(k.t)]) });

// --- the wounded, the medic and the abilities. The host decides who falls, who is saved and whose ability works; everybody counts the seconds alone. ---
export const downNews = p => ({ t: 'down', n: p.n, b: p.downedBy?.by?.n, w: p.downedBy?.weapon ?? '', h: !!p.downedBy?.head, left: c2(p.down) });
const saveNews = p => ({ t: 'save', n: p.n, q: p.saving, k: c2(p.saveProgress) }), boxList = M => ({ t: 'box', l: (M.supplies ?? []).map(b => [b.team === 'b' ? 1 : 0, ...vec(b.pos), c2(b.until - M.now)]) });
// What someone who comes in the middle has to hear besides the briefing
export const current = M => [...M.players.filter(p => p.alive && p.down > 0).map(downNews), ...M.players.filter(p => p.saving != null).map(saveNews), ...(M.supplies?.length ? [boxList(M)] : [])];
function rise(M, p) { p.down = p.giveUp = 0; p.downedBy = null; p.low = 0; p.hp = 50; p.hurtAt = M.now; for (const q of M.players) if (q.saving === p.n) { q.saving = null; q.saveProgress = 0; } M.event('revive', p); }
// Before every step of the match, at a guest: what he holds down, and the clocks of the others
export function hands(M, input) {
  if (!M.client) return; const m = M.me, now = M.now, dt = clamp(now - (M.handsAt ?? now), 0, .1), live = M.phase === 'live'; M.handsAt = now;
  for (const p of M.players) { if (p.down > 0) p.down = Math.max(.01, (p.fallEnd ?? now) - now); if (p.saving != null && p !== m) p.saveProgress = clamp((now - p.savedFrom) / 2.5, 0, .99); }
  if (M.supplies?.length) M.supplies = M.supplies.filter(b => b.until > now);
  m.helps = live && canAct(m) && input.down('KeyF'); if (input.hit('KeyB') && live && canAct(m) && m.saving == null && m.charge >= 1) M.net.send({ t: 'ability' });
  const space = live && m.down > 0 && input.down('Space'); if (!space) m.releaseSpace = false; m.giveUp = space && !m.releaseSpace ? m.giveUp + dt : 0; if (m.giveUp >= .6) { m.releaseSpace = true; M.net.send({ t: 'yield' }); }
}

// --- other people's characters: replay their positions slightly in the past ---
// How far in the past depends on the line: 0.1 s on a good one, more when news comes late or gets lost, so people keep moving smoothly instead of freezing and jumping.
function clock(M, src, T) {
  if (src.T !== undefined && T <= src.T) return; const lag = M.now - T; src.off = src.off === undefined || lag < src.off ? lag : src.off + (lag - src.off) * .01;
  if (src.T !== undefined) { const dry = Math.min(.6, M.now - src.off - src.T); src.need = Math.max(dry, (src.need ?? .08) - .0025); } src.T = T; // the wait that would have been enough until this news came; forgets slowly
}
const behind = (src, now) => { const want = clamp((src.need ?? .06) + .02, .07, .6), dt = clamp(now - (src.at ?? now), 0, .1); src.at = now; src.delay ??= .09; src.delay += clamp(want - src.delay, -.04 * dt, .35 * dt); return src.delay; }; // time never jumps, it only runs a little slower or faster
function note(M, p, src, T, a) { clock(M, src, T); const b = p.buf; if (b.length && T <= b.at(-1).T) return; b.push({ T, x: a[0], y: a[1], z: a[2], yaw: a[3], pitch: a[4], low: a[5], bits: a[6], slot: a[7], lean: a[10] || 0 }); if (b.length > 40) b.shift(); }
export function puppet(M, p, dt) {
  const b = p.buf, src = M.client ? M.src : p.src; if (!b?.length || src.off === undefined) return; const t = M.now - src.off - behind(src, M.now); while (b.length > 2 && b[1].T <= t) b.shift();
  const a = b[0], z = b[1] ?? a, span = z.T - a.T, k = span > 0 ? clamp((t - a.T) / span, 0, 1 + .12 / span) : 0, far = Math.hypot(z.x - a.x, z.y - a.y, z.z - a.z) > 4, q = far ? 1 : k, at = V(lerp(a.x, z.x, q), lerp(a.y, z.y, q), lerp(a.z, z.z, q)), was = p.cap.start.clone();
  // News late: what is shown is a guess, and a guess may not go through a wall. Ahead of the last news he slides along it, and between two far apart news he keeps out of the corner he went around.
  if (k > 1 && !far) { p.cap.translate(V(z.x, z.y, z.z).sub(was)); slideTo(M.world, p.cap, at); } else { p.cap.translate(at.clone().sub(was)); if (span > .1 && k < 1 && !far) pushOut(M.world, p.cap); }
  const v = span > 0 && !far && t < z.T + .25 ? V(z.x - a.x, z.y - a.y, z.z - a.z).divideScalar(span) : V(); p.vel.lerp(v, 1 - Math.exp(-14 * dt));
  const s = k > .5 ? z : a, turn = Math.min(k, 1); p.yaw = a.yaw + wrap(z.yaw - a.yaw) * turn; p.pitch = lerp(a.pitch, z.pitch, turn); p.low = lerp(a.low, z.low, turn); p.lean = lerp(a.lean, z.lean, turn);
  p.ground = !!(s.bits & G); p.sprint = !!(s.bits & RUN); p.engaged = !!(s.bits & AIM); p.loading = !!(s.bits & LOAD); p.sliding = !!(s.bits & SLIDE); if (s.bits & SEEN) p.seenUntil = Math.max(p.seenUntil, M.now + .1); if (M.client) p.shield = s.bits & SAFE ? M.now + .15 : 0;
  p.loadT = p.loading ? (p.loadT ?? 0) + dt : 0; if (p.guns[s.slot]) p.slot = s.slot; M.hold(p);
  if (!M.client) M.updateRescue(p, p.helps && M.phase === 'live' && !M.pause, dt);
}
// Someone else's shot: tracer, flash and sound
export function showShot(M, p, points, quiet) {
  if (!p.body || !p.alive) return; const e = M.eye(p), tip = M.barrel(e, p.body.muzzle()), me = M.me; p.body.shot(); if (!quiet) M.fx.flash(tip); for (const q of points) M.fx.tracer(tip, q);
  M.gunSound(p, { quiet }, e); if (p.team === me.team || !me.alive || !points[0]) return;
  const to = M.eye(me).sub(e), dir = points[0].clone().sub(e), l = dir.length(); dir.divideScalar(l || 1); if (to.dot(dir) < l - 1 && to.dot(dir) > 0 && to.clone().addScaledVector(dir, -to.dot(dir)).length() < 1.1) M.missed();
}
export const shotNews = (p, points, w) => ({ x: [p.n, w.quiet ? 1 : 0, w.pellets > 1 || w.dmg > 60 ? 1 : 0, ...points.slice(0, 4).flatMap(vec)] });
const triples = a => { const out = []; for (let i = 0; i + 2 < a.length && out.length < 4; i += 3) if (fine(a.slice(i), 3)) out.push(V(a[i], a[i + 1], a[i + 2])); return out; };

// --- host: news from a guest ---
export function fromPlayer(M, id, m) {
  const p = M.players.find(q => q.id === id && q.remote); if (!p) return;
  if (m.i) {
    if (!fine(m.i, 17)) return; const [x, y, z, yaw, pitch, low, b, slot, life, T, m0, r0, m1, r1, lean, helps, frag] = m.i; if (life !== p.life || !p.alive) return; const { min, max } = M.world.bounds;
    note(M, p, p.src, T, [clamp(x, min.x - 5, max.x + 5), clamp(y, min.y - 20, max.y + 30), clamp(z, min.z - 5, max.z + 5), wrap(yaw), clamp(pitch, -1.5, 1.5), clamp(low, 0, 1), b & (G | RUN | AIM | LOAD | SLIDE), slot ? 1 : 0, 0, 0, clamp(lean, -1, 1)]); p.helps = !!helps; p.frag = clamp(frag | 0, 0, 2);
    [[m0, r0], [m1, r1]].forEach(([a, r], i) => { const g = p.guns[i]; g.mag = clamp(a | 0, 0, g.w.mag + 1); g.reserve = clamp(r | 0, 0, g.w.reserve); }); return;
  }
  if (m.t === 'load') { p.load = m.load; return; }
  if (m.life !== p.life) return; // done in a life that is over, and only arrived now: it must not count in the new one
  if (m.t === 'heal') { if (canAct(p) && p.kits > 0 && p.hp < HEALTH && M.now - (p.healAt ?? -9) > HEAL * .8) { p.kits--; p.healAt = M.now; p.hp = HEALTH; } }
  else if (m.t === 'nade') { if (!canAct(p) || p.saving != null || M.phase !== 'live' || !Object.hasOwn(NADES, m.k) || !fine(m.at, 3) || !fine(m.v, 3)) return; const at = V(...m.at), v = V(...m.v).clampLength(0, 24); if (at.distanceTo(M.eye(p)) < 4) M.gear.toss(p, m.k, at, v); }
  else if (m.t === 'order') { if (p.alive && M.phase === 'live' && ['follow', 'go', 'free'].includes(m.k) && (m.k !== 'go' || fine(m.at, 3))) M.bots.command(p, m.k, m.k === 'go' ? V(...m.at) : null); }
  else if (m.t === 'deploy') p.eager = true; // back into the fight as soon as the rules allow
  else if (m.t === 'fall' && p.alive) M.kill(p, null, '', false, V(), null, 30); // out of the map: nobody can save him there
  else if (m.t === 'yield') { if (p.alive && p.down > 0 && p.down < 9.5) p.down = 1e-9; } // gives up. The next step of the match ends it, with the credit where it belongs
  else if (m.t === 'ability') M.activateRole(p);
  else if (m.t === 'streak') { if (canAct(p)) M.useStreak(m.id, p); }
  else if (m.t === 'fire' && canAct(p) && p.saving == null && M.phase === 'live') {
    const g = p.guns[m.s ? 1 : 0], w = g.w; p.heat = Math.max(0, (p.heat ?? 0) - (M.now - (p.heatAt ?? 0)) * w.rpm / 60); p.heatAt = M.now; if (p.heat > 7) return; p.heat++; // no faster than the weapon can fire
    p.slot = m.s ? 1 : 0; M.hold(p); p.shield = 0; if (!w.quiet) p.seenUntil = M.now + 1.5; M.bots.noise(p, w.noise); const points = triples(Array.isArray(m.p) ? m.p : []); showShot(M, p, points, w.quiet); M.net.fastAll(shotNews(p, points, w), p.id);
    const e = M.eye(p); for (const h of (Array.isArray(m.h) ? m.h : []).slice(0, w.pellets)) { const q = M.players.find(o => o.n === h?.[0]), zone = ZONES[h?.[1]]; if (!q || !zone || !q.alive || q.life !== h[2] || q.team === p.team) continue; const at = q.cap.start.clone().add(V(0, q.down > 0 ? .1 : zone === 'head' ? 1.15 : .7, 0)), dir = at.clone().sub(e), d = dir.length(); if (q.body) M.fx.body(at, dir.normalize()); else dir.normalize(); M.hurt(q, M.damage(w, zone, d), p, zone, w.name, dir, at); }
  }
}
// --- guest: my bullet hit someone on my screen ---
export function claim(M, q, zone) { if (M.now < q.shield) { emit('hit', { blocked: true }); return; } emit('hit', { head: zone === 'head' }); play(zone === 'head' ? 'headshot' : 'hit'); q.body?.hit(V(), .2); M.claims?.push([q.n, ZONES.indexOf(zone), q.life]); }
// --- guest: news from the host ---
// The byte of the wounded. The exact moment comes as a message; should one get lost on a bad line, a second later the byte puts it right.
function checkState(M, p, b) {
  p.charge = (b & 63) / 63; const lies = !!(b & LIES); if (lies === p.down > 0) { p.odd = null; return; } p.odd ??= M.now; if (M.now - p.odd < 1) return; p.odd = null;
  if (lies) { if (M.enterDown(p, null, '', false)) p.fallEnd = M.now + 9; } else rise(M, p);
}
export function fromHost(M, m) {
  const who = n => M.players.find(p => p.n === n); if (m.bin) m = unpackAll(m.bin);
  if (m.p && m.T !== undefined) {
    if (m.T <= (M.newest ?? -1)) return; M.newest = m.T; M.time = m.t; M.countdown = m.c; M.scores = { a: +m.s[0], b: +m.s[1] }; if (m.ph === 'live' && M.phase === 'countdown') { M.phase = 'live'; emit('start'); }
    for (const a of m.p) { if (!fine(a, 12)) continue; const p = who(a[0]); if (!p || m.T <= p.since) continue; if (p === M.me) { if (p.alive && a[7] & ALIVE) { p.toldAt = m.T; p.hp = a[9] / 127 * HEALTH; p.armor = a[10]; if (a[7] & SAFE) p.shield = M.now + .15; checkState(M, p, a[12]); } } else if (p.alive && a[7] & ALIVE) { note(M, p, M.src, m.T, a.slice(1)); checkState(M, p, a[12]); } }
    if (m.f.length && m.ph === 'live') M.openPoint(); m.f.forEach((f, i) => { const o = M.flags[i]; if (o) { o.owner = f[0]; o.progress = +f[1]; o.by = f[2]; o.contested = f[3]; } }); return;
  }
  if (m.x) { const p = who(m.x[0]); if (p) showShot(M, p, triples(m.x.slice(3)), !!m.x[1]); return; }
  // The two channels do not wait for each other: a state from before this event can still come after it, and would undo it. For this player only what is newer counts from now on.
  // And the other way around: when a newer state came first, the health it told stays.
  const since = (p, f) => { const T = Number.isFinite(m.T) ? Math.fround(m.T) : undefined /* the states carry their time as 32 bits */, { hp, armor } = p, late = T < p.toldAt; if (T !== undefined) p.since = T; f(); if (late) p.hp = hp, p.armor = armor; };
  if (m.t === 'spawn') { const p = who(m.n); if (p && fine(m.at, 4)) since(p, () => M.place(p, V(m.at[0], m.at[1], m.at[2]), m.at[3], cleanGuns(m.g), m.life)); }
  else if (m.t === 'kill') { const p = who(m.v), by = who(m.b); if (!p?.alive) return; if (by === M.me) { emit('hit', { head: m.h, kill: true }); play('kill'); } M.kill(p, by ?? null, String(m.w).slice(0, 20), !!m.h, fine(m.d, 3) ? V(...m.d) : V(), fine(m.at, 3) ? V(...m.at) : null, +m.dm || 30); }
  else if (m.t === 'down') { const p = who(m.n), left = clamp(+m.left || 10, .1, 10); if (!p?.alive) return; since(p, () => M.enterDown(p, who(m.b) ?? null, String(m.w).slice(0, 20), !!m.h)); p.down = left; p.fallEnd = M.now + left; }
  else if (m.t === 'up') { const p = who(m.n); if (!p?.alive) return; since(p, () => { if (p.down > 0) rise(M, p); }); }
  else if (m.t === 'save') { const p = who(m.n); if (p && p !== M.me) { p.saving = Number.isFinite(m.q) ? m.q : null; p.saveProgress = +m.k || 0; p.savedFrom = M.now - p.saveProgress * 2.5; } }
  else if (m.t === 'gift') { const p = who(m.n); if (p) M.event('ability', p); }
  else if (m.t === 'box') M.supplies = m.l.filter(a => fine(a, 5)).slice(0, 24).map(a => ({ team: a[0] ? 'b' : 'a', pos: V(a[1], a[2], a[3]), until: M.now + a[4], used: new Set() }));
  else if (m.t === 'hurt') { since(M.me, () => { M.me.hp = +m.hp; M.me.armor = +m.a; }); M.felt(who(m.b)); }
  else if (m.t === 'cap') { const f = M.flags.find(f => f.id === m.id); if (f) { f.owner = m.team; M.captured(f, m.team); } }
  else if (m.t === 'ammo') { let got = 0; m.add.forEach((n, i) => { const g = M.me.guns[i]; if (g) { const was = g.reserve; g.reserve = Math.min(g.w.reserve, was + (n | 0)); got += g.reserve - was; } }); if (m.kit) M.me.kits++; if (m.frag) M.me.frag = Math.max(1, M.me.frag); emit('ammo', { amount: got, kit: !!m.kit }); play('ammo', .8); }
  else if (m.t === 'drops') M.drops.show(m.l.filter(a => fine(a, 5)));
  else if (m.t === 'board') for (const [n, k, d, s] of m.l) { const p = who(n); if (p) { p.kills = +k; p.deaths = +d; p.score = +s; } }
  else if (m.t === 'roster') M.setRoster(m.list);
  else if (m.t === 'nade') { const p = who(m.n); if (p && Object.hasOwn(NADES, m.k) && fine(m.at, 3) && fine(m.v, 3)) M.gear.shown(m.id, p, m.k, V(...m.at), V(...m.v)); }
  else if (m.t === 'boom') { if (Object.hasOwn(NADES, m.k) && fine(m.at, 3)) M.gear.boom(m.id, m.k, V(...m.at), who(m.n)); }
  else if (m.t === 'squad') M.obeyed(m.k, m.men, fine(m.at, 3) ? V(...m.at) : null);
  else if (m.t === 'mark') { emit('hit', { kill: !!m.kill }); play('hit'); }
  else if (m.t === 'round') M.roundOver(m.w);
  else if (m.t === 'fresh') { M.newest = Math.max(M.newest ?? -1, Math.fround(+m.T)); M.round = +m.n || 1; M.fresh(); }
  else if (m.t === 'end') M.finish(m.winner);
}
