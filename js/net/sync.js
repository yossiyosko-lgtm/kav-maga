// What travels between the host's match and the guests' matches. Movement belongs to each player's own browser (no lag when walking or aiming);
// health, deaths, scores, bots, flags and dropped ammunition belong to the host. A guest reports whom it hit; the host works out the damage from its own weapon table.
import * as THREE from 'three';
import { WEAPONS } from '../core/weapons.js';
import { picks } from '../core/attachments.js';
import { emit } from '../core/bus.js';
import { play } from '../core/audio.js';
const { clamp, lerp } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const G = 1, RUN = 2, AIM = 4, LOAD = 8, SLIDE = 16, ALIVE = 32, SEEN = 64, SAFE = 128, DELAY = .1; // seconds behind the newest news, so there are always two positions to move between
const c2 = n => Math.round(n * 100) / 100, c3 = n => Math.round(n * 1000) / 1000, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), vec = v => [c2(v.x), c2(v.y), c2(v.z)];
const fine = (a, n) => Array.isArray(a) && a.length >= n && a.slice(0, n).every(Number.isFinite), own = id => Object.hasOwn(WEAPONS, id);
const ZONES = ['head', 'chest', 'body', 'limb'];
export const cleanLoad = l => { const p = own(l?.primary) && WEAPONS[l.primary].slot === 1 ? l.primary : 'shaham', s = own(l?.secondary) && WEAPONS[l.secondary].slot === 2 ? l.secondary : 'ziz', b = l?.builds ?? {}; return [[p, picks(p, b[p])], [s, picks(s, b[s])]]; };
export const cleanGuns = g => (Array.isArray(g) ? g : []).slice(0, 2).filter(x => own(x?.[0])).map(([id, p]) => [id, picks(id, p)]);

function bits(M, p) {
  const me = p === M.me; return (p.ground ? G : 0) | (p.sprint ? RUN : 0) | ((me ? p.ads > .2 || M.now - p.lastShot < 2 : p.engaged) ? AIM : 0) | (p.reload > 0 || p.loading ? LOAD : 0) | (p.slide > 0 || p.sliding ? SLIDE : 0) | (p.alive ? ALIVE : 0) | (M.now < p.seenUntil ? SEEN : 0) | (M.now < p.shield ? SAFE : 0);
}
const pack = (M, p) => [p.n, ...vec(p.cap.start), c3(wrap(p.yaw)), c3(p.pitch ?? 0), c2(p.low), bits(M, p), p.slot, Math.ceil(p.hp), Math.round(p.armor)];
// Every 50 ms
export function sync(M, tick) {
  if (M.phase === 'ended') return; const { net } = M;
  if (M.client) { const m = M.me; if (m.alive && m.cap) net.fast({ i: [...pack(M, m).slice(1, 9), m.life, c3(M.now), m.guns[0].mag, m.guns[0].reserve, m.guns[1].mag, m.guns[1].reserve] }); return; }
  net.fastAll({ T: c3(M.now), t: c2(M.time), c: c2(M.countdown), ph: M.phase, s: [c2(M.scores.a), c2(M.scores.b)], p: M.players.filter(p => p.cap).map(p => pack(M, p)), f: M.flags.map(f => [f.owner, c2(f.progress), f.by, !!f.contested]) });
  if (tick % 20 === 0) net.all({ t: 'board', l: M.players.map(p => [p.n, p.kills, p.deaths, p.score]) });
  if (M.drops.rev !== M.sentDrops) { M.sentDrops = M.drops.rev; net.all(dropList(M)); }
}
export const dropList = M => ({ t: 'drops', l: M.drops.list.map(k => [...vec(k.pos), c2(k.turn), c2(k.t)]) });

// --- other people's characters: replay their positions slightly in the past ---
function note(M, p, src, T, a) { const lag = M.now - T; src.off = src.off === undefined || lag < src.off ? lag : src.off + (lag - src.off) * .01; const b = p.buf; if (b.length && T <= b.at(-1).T) return; b.push({ T, x: a[0], y: a[1], z: a[2], yaw: a[3], pitch: a[4], low: a[5], bits: a[6], slot: a[7] }); if (b.length > 24) b.shift(); }
export function puppet(M, p, dt) {
  const b = p.buf, src = M.client ? M.src : p.src; if (!b?.length || src.off === undefined) return; const t = M.now - src.off - DELAY; while (b.length > 2 && b[1].T <= t) b.shift();
  const a = b[0], z = b[1] ?? a, span = z.T - a.T, k = span > 0 ? clamp((t - a.T) / span, 0, 1 + .12 / span) : 0, far = Math.hypot(z.x - a.x, z.y - a.y, z.z - a.z) > 4, q = far ? 1 : k, at = V(lerp(a.x, z.x, q), lerp(a.y, z.y, q), lerp(a.z, z.z, q)), was = p.cap.start.clone();
  p.cap.translate(at.clone().sub(was)); const v = span > 0 && !far && t < z.T + .25 ? V(z.x - a.x, z.y - a.y, z.z - a.z).divideScalar(span) : V(); p.vel.lerp(v, 1 - Math.exp(-14 * dt));
  const s = k > .5 ? z : a, turn = Math.min(k, 1); p.yaw = a.yaw + wrap(z.yaw - a.yaw) * turn; p.pitch = lerp(a.pitch, z.pitch, turn); p.low = lerp(a.low, z.low, turn);
  p.ground = !!(s.bits & G); p.sprint = !!(s.bits & RUN); p.engaged = !!(s.bits & AIM); p.loading = !!(s.bits & LOAD); p.sliding = !!(s.bits & SLIDE); if (s.bits & SEEN) p.seenUntil = Math.max(p.seenUntil, M.now + .1); if (M.client) p.shield = s.bits & SAFE ? M.now + .15 : 0;
  p.loadT = p.loading ? (p.loadT ?? 0) + dt : 0; if (p.guns[s.slot]) p.slot = s.slot; M.hold(p);
}
// Someone else's shot: tracer, flash and sound
export function showShot(M, p, points, quiet, heavy) {
  if (!p.body || !p.alive) return; const e = M.eye(p), tip = M.barrel(e, p.body.muzzle()), me = M.me, d = p.cap.start.distanceTo(me.cap.start); p.body.shot(); if (!quiet) M.fx.flash(tip); for (const q of points) M.fx.tracer(tip, q);
  play(heavy ? 'heavy' : 'shot', clamp(.6 - d / 80, 0, .5) * (quiet ? .25 : 1)); if (p.team === me.team || !me.alive || !points[0]) return;
  const to = M.eye(me).sub(e), dir = points[0].clone().sub(e), l = dir.length(); dir.divideScalar(l || 1); if (to.dot(dir) < l - 1 && to.dot(dir) > 0 && to.clone().addScaledVector(dir, -to.dot(dir)).length() < 1.1) play('whiz');
}
export const shotNews = (p, points, w) => ({ x: [p.n, w.quiet ? 1 : 0, w.pellets > 1 || w.dmg > 60 ? 1 : 0, ...points.slice(0, 4).flatMap(vec)] });
const triples = a => { const out = []; for (let i = 0; i + 2 < a.length && out.length < 4; i += 3) if (fine(a.slice(i), 3)) out.push(V(a[i], a[i + 1], a[i + 2])); return out; };

// --- host: news from a guest ---
export function fromPlayer(M, id, m) {
  const p = M.players.find(q => q.id === id && q.remote); if (!p) return;
  if (m.i) {
    if (!fine(m.i, 14)) return; const [x, y, z, yaw, pitch, low, b, slot, life, T, m0, r0, m1, r1] = m.i; if (life !== p.life || !p.alive) return; const { min, max } = M.world.bounds;
    note(M, p, p.src, T, [clamp(x, min.x - 5, max.x + 5), clamp(y, min.y - 20, max.y + 30), clamp(z, min.z - 5, max.z + 5), wrap(yaw), clamp(pitch, -1.5, 1.5), clamp(low, 0, 1), b & (G | RUN | AIM | LOAD | SLIDE), slot ? 1 : 0]);
    [[m0, r0], [m1, r1]].forEach(([a, r], i) => { const g = p.guns[i]; g.mag = clamp(a | 0, 0, g.w.mag); g.reserve = clamp(r | 0, 0, g.w.reserve); }); return;
  }
  if (m.t === 'load') p.load = m.load;
  else if (m.t === 'deploy') p.eager = true; // back into the fight as soon as the rules allow
  else if (m.t === 'fall' && p.alive) M.hurt(p, 999, null, 'body');
  else if (m.t === 'streak') M.useStreak(m.id, p);
  else if (m.t === 'fire' && p.alive && M.phase === 'live') {
    const g = p.guns[m.s ? 1 : 0], w = g.w; p.heat = Math.max(0, (p.heat ?? 0) - (M.now - (p.heatAt ?? 0)) * w.rpm / 60); p.heatAt = M.now; if (p.heat > 7) return; p.heat++; // no faster than the weapon can fire
    p.slot = m.s ? 1 : 0; M.hold(p); p.shield = 0; if (!w.quiet) p.seenUntil = M.now + 1.5; M.bots.noise(p, w.noise); const points = triples(Array.isArray(m.p) ? m.p : []); showShot(M, p, points, w.quiet, w.pellets > 1 || w.dmg > 60); M.net.fastAll(shotNews(p, points, w), p.id);
    const e = M.eye(p); for (const h of (Array.isArray(m.h) ? m.h : []).slice(0, w.pellets)) { const q = M.players.find(o => o.n === h?.[0]), zone = ZONES[h?.[1]]; if (!q || !zone || !q.alive || q.team === p.team) continue; const at = q.cap.start.clone().add(V(0, zone === 'head' ? 1.15 : .7, 0)), dir = at.clone().sub(e), d = dir.length(); if (q.body) M.fx.body(at, dir.normalize()); else dir.normalize(); M.hurt(q, M.damage(w, zone, d), p, zone, w.name, dir, at); }
  }
}
// --- guest: my bullet hit someone on my screen ---
export function claim(M, q, zone) { if (M.now < q.shield) { emit('hit', { blocked: true }); return; } emit('hit', { head: zone === 'head' }); play(zone === 'head' ? 'headshot' : 'hit'); q.body?.hit(V(), .2); M.claims?.push([q.n, ZONES.indexOf(zone)]); }
// --- guest: news from the host ---
export function fromHost(M, m) {
  const who = n => M.players.find(p => p.n === n);
  if (m.p && m.T !== undefined) {
    if (m.T <= (M.newest ?? -1)) return; M.newest = m.T; M.time = m.t; M.countdown = m.c; M.scores = { a: +m.s[0], b: +m.s[1] }; if (m.ph === 'live' && M.phase === 'countdown') { M.phase = 'live'; emit('start'); }
    for (const a of m.p) { if (!fine(a, 11)) continue; const p = who(a[0]); if (!p) continue; if (p === M.me) { if (p.alive && a[7] & ALIVE) { p.hp = a[9]; p.armor = a[10]; if (a[7] & SAFE) p.shield = M.now + .15; } } else if (p.alive && a[7] & ALIVE) note(M, p, M.src, m.T, a.slice(1)); }
    m.f.forEach((f, i) => { const o = M.flags[i]; if (o) { o.owner = f[0]; o.progress = +f[1]; o.by = f[2]; o.contested = f[3]; } }); return;
  }
  if (m.x) { const p = who(m.x[0]); if (p) showShot(M, p, triples(m.x.slice(3)), !!m.x[1], !!m.x[2]); return; }
  if (m.t === 'spawn') { const p = who(m.n); if (p && fine(m.at, 4)) M.place(p, V(m.at[0], m.at[1], m.at[2]), m.at[3], cleanGuns(m.g), m.life); }
  else if (m.t === 'kill') { const p = who(m.v), by = who(m.b); if (!p?.alive) return; if (by === M.me) { emit('hit', { head: m.h, kill: true }); play('kill'); } M.kill(p, by ?? null, String(m.w).slice(0, 20), !!m.h, fine(m.d, 3) ? V(...m.d) : V(), fine(m.at, 3) ? V(...m.at) : null, +m.dm || 30); }
  else if (m.t === 'hurt') { M.me.hp = +m.hp; M.me.armor = +m.a; M.felt(who(m.b)); }
  else if (m.t === 'cap') { const f = M.flags.find(f => f.id === m.id); if (f) { f.owner = m.team; M.captured(f, m.team); } }
  else if (m.t === 'ammo') { m.add.forEach((n, i) => { const g = M.me.guns[i]; if (g) g.reserve = Math.min(g.w.reserve, g.reserve + (n | 0)); }); emit('ammo', { amount: m.add[0] + m.add[1] }); play('reload', .8); }
  else if (m.t === 'drops') M.drops.show(m.l.filter(a => fine(a, 5)));
  else if (m.t === 'board') for (const [n, k, d, s] of m.l) { const p = who(n); if (p) { p.kills = +k; p.deaths = +d; p.score = +s; } }
  else if (m.t === 'roster') M.setRoster(m.list);
  else if (m.t === 'end') M.finish(m.winner);
}
