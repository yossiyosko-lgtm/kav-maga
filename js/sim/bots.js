// Bot brains. Bots only know what they saw, heard, felt or were told by a teammate.
// They see only forwards, like a player's screen: nothing behind them, nothing behind a wall, and they fire only at someone in view at that moment.
// Bullets leave along the direction the bot is really facing: skill changes aim, never damage.
import { room } from '../game/cover.js';
import * as THREE from 'three';


import { HEALTH, HEAL, NADES, BLAST, SQUAD } from '../core/rules.js';
import { flight, SPEED } from './flight.js';

// react: seconds to notice an enemy in plain view. err: steady aim error (radians). wild: extra error on first sight.
// settle: seconds until aim calms down. turn: radians per second. call: delay before teammates know. rest: pause between bursts.
const SKILL = {
  easy:   { react: .75, err: .048, wild: .09, settle: .9, turn: 3.4, lag: .08, call: 2.5, rest: .75, head: 0, wits: .35 },
  normal: { react: .42, err: .030, wild: .07, settle: .55, turn: 4.8, lag: .045, call: 1.1, rest: .42, head: .08, wits: .75 },
  hard:   { react: .24, err: .017, wild: .04, settle: .35, turn: 6.8, lag: .02, call: .5, rest: .24, head: .22, wits: 1 },
};
const SIDE = 1.0, TALL = .75, SHARP = .4; // half of the view across and up/down (radians), and the middle part where things are noticed quickly
const { clamp } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), yawTo = (a, b) => Math.atan2(a.x - b.x, a.z - b.z);

// Choose patrol points from the walkable component in stable node order.
// Map markers and fallback spawns still belong to the map loader.
function patrolSpots(match) {
  const { nav, spots } = match.world;
  if (!nav.area || !nav.y || !nav.pos) return spots;
  const ids = [];
  for (let i = 0; i < nav.n; i++) if (nav.area[i] === nav.main) ids.push(i);
  if (ids.length < 40) return spots;
  const heights = ids.map(i => nav.y[i]).sort((a, b) => a - b);
  const high = ids.filter(i => nav.y[i] > heights[ids.length >> 1] + 2);
  return Array.from({ length: 240 }, (_, i) => {
    const pool = i % 5 === 0 && high.length > 30 ? high : ids;
    const p = nav.pos(match.pick(pool));
    p.y += .03;
    return p;
  });
}

const SHORT = new Set(['tzira','uzi']); // weapons that must come close
export class Bots {
  rnd(a, b) { return a + this.m.random() * (b - a); }
  bell() { return (this.m.random() + this.m.random() + this.m.random() - 1.5) * 1.15; }
  constructor(match) {
    this.m = match; this.nav = match.world.nav; this.intel = { a: new Map(), b: new Map() }; this.deaths = { a: [], b: [] }; this.orders = { a: new Map(), b: new Map() }; this.planAt = { a: 0, b: 0 }; this.nadeAt = { a: 0, b: 0 }; this.smokeAt = { a: 0, b: 0 }; this.paths = 0;
    this.spots = patrolSpots(match).map(pos => ({ pos, node: this.nav.at(pos), a: -99, b: -99 })).filter(s => s.node >= 0); const ys = this.spots.map(s => s.pos.y).sort((a, b) => a - b), mid = ys[ys.length >> 1] ?? 0; for (const s of this.spots) s.high = s.pos.y > mid + 2;
  }
  get skill() { return SKILL[this.m.difficulty] ?? SKILL.normal; }
  reset(p) {
    p.foe = null; p.pitch = 0; p.low = 0; p.lean = 0; p.crouching = false; p.alert = false; p.reload = 0; p.guns[0].mag = p.guns[0].w.mag; p.guns[0].reserve = p.guns[0].w.start;
    p.brain = { nerve: p.brain?.nerve ?? this.rnd(.25, .95), seed: this.rnd(0, 6), mem: new Map(), mode: 'go', think: this.rnd(0, .2), path: null, pi: 0, way: null, side: this.m.random() < .5 ? -1 : 1, sideAt: 0, ex: 0, ey: 0, tx: 0, ty: 0, errAt: 0, seen: 0, burst: 0, next: 0, waitTo: 0, stuck: 0, still: 0, lost: 0, near: 0, nearAt: 0, glance: 0, glanceAt: 0, jump: false, news: [], vis: null, visAt: -9, mark: null, gap: null, gapAt: -9 };
  }
  // A new round: old news is worthless
  calm() { for (const t of ['a', 'b']) { this.intel[t].clear(); this.deaths[t] = []; this.nadeAt[t] = this.m.now + 10; } }
  // --- senses ---
  // Sound gives a rough place, after a moment, and walls muffle footsteps.
  noise(by, reach) {
    const at = by.cap.start;
    for (const p of this.m.players) { if (!p.bot || !p.alive || p.team === by.team) continue; const d = p.cap.start.distanceTo(at); if (d > reach || (reach < 20 && d > reach * .6 && !this.m.world.clear(this.m.eye(p), at))) continue; this.tell(p, by, this.rough(p, at, .16, .22), .6, this.rnd(.15, .35)); }
  }
  // A guess at where something came from: angle off by up to `turn`, distance by up to `far` of itself
  rough(p, at, turn, far) { const o = p.cap.start, dx = at.x - o.x, dz = at.z - o.z, a = this.rnd(-turn, turn), k = 1 + this.rnd(-far, far), c = Math.cos(a) * k, s = Math.sin(a) * k; return V(o.x + dx * c - dz * s, at.y, o.z + dx * s + dz * c); }
  tell(p, foe, pos, sure, delay) { const n = p.brain.news; if (n.length > 8) n.shift(); n.push({ at: this.m.now + delay, foe, pos, sure }); }
  learn(p, foe, pos, sure) {
    const now = this.m.now, k = p.brain.mem.get(foe); if (k && k.sure > sure && now - k.t < 1.2) return;
    p.brain.mem.set(foe, { aware: k?.aware ?? 0, pos: pos.clone(), t: now, sure });
  }
  // Being hit tells the direction, not who or exactly where
  hurt(p, by) { const b = p.brain, wait = .12 + this.skill.react * .5; this.tell(p, by, this.rough(p, by.cap.start, .22, .3), .8, wait); b.think = Math.min(b.think, wait + .01); b.hitAt = this.m.now; if (b.mode === 'hold') b.waitTo = 0; }
  died(p) { const l = this.deaths[p.team]; l.push({ pos: p.cap.start.clone(), t: this.m.now }); if (l.length > 6) l.shift(); for (const q of this.m.players) q.brain?.mem.delete(p); this.intel.a.delete(p); this.intel.b.delete(p); for (const q of this.m.players) if (q.brain) q.brain.news = q.brain.news.filter(n => n.foe !== p); }
  // What p can see of q right now: null, or which parts are in the open and how far from the middle of the view.
  sightOrigin = V();
  sightHead = V();
  sightBody = V();
  sees(p, q) {
    const { m } = this, e = m.eye(p,undefined,this.sightOrigin), head = m.eye(q,undefined,this.sightHead), d = flat(e, head); if (d > 90) return null;
    const off = Math.abs(wrap(yawTo(e, head) - p.yaw)); if (off > SIDE || Math.abs(Math.atan2(head.y - .3 - e.y, d) - p.pitch) > TALL) return null; if (m.gear.blocked(e, head)) return null;
    const body = this.sightBody.copy(q.cap.start); body.y += .45 - (q.low || 0) * .3;
    const h = m.world.clear(e, head), b = m.world.clear(e, body); return h || b ? { head: h, body: b, off, d } : null;
  }
  look(p, gap) {
    const { m, skill } = this, b = p.brain; let best = null, score = 1e9; b.odd = null;
    for (const q of m.players) {
      if (!q.alive || q.team === p.team) continue;
      let k = b.mem.get(q); const v = this.sees(p, q); if (!v) { if (k) k.aware = Math.max(0, k.aware - gap * 1.5); continue; }
      if (!k) b.mem.set(q, k = { aware: 0, pos: q.cap.start.clone(), t: -99, sure: 0 });
      const { d, off } = v, moving = Math.hypot(q.vel.x, q.vel.z) > 1.5, firing = m.now < q.seenUntil, edge = off > SHARP ? (moving || firing ? .45 : .18) : 1; // from the corner of the eye mostly movement is noticed
      const rate = clamp(1.6 - d / 45, .3, 1.4) * edge * (v.head && v.body ? 1 : .6) * (q.low > .5 && !moving ? .6 : 1) * (m.now - k.t < 3 ? 2 : 1) * (firing ? 1.6 : 1);
      k.aware = Math.min(1, k.aware + gap / skill.react * rate); if (k.aware < 1) { if (k.aware > .3) b.odd = q.cap.start.clone(); continue; }   // noticed something: turn and check
      k.pos.copy(q.cap.start); k.t = m.now; k.sure = 1; const told = this.intel[p.team].get(q); if (!told || m.now - told.t > 1.5) this.intel[p.team].set(q, { pos: q.cap.start.clone().add(V(this.rnd(-2, 2), 0, this.rnd(-2, 2))), t: m.now, since: told && m.now - told.t < 4 ? told.since : m.now }); // a call-out now and then, not a live position
      const s = d + (q.down ? 18 : 0) - (q === p.foe ? 7 : 0) - (Math.abs(wrap(yawTo(q.cap.start, p.cap.start) - q.yaw)) < .25 ? 5 : 0); if (s < score) { score = s; best = q; }
    }
    return best;
  }
  // Where to look while expecting someone at `pos`: the place itself if it is in view, otherwise the opening nearest to it. Never stares at a wall.
  peek(p, pos) {
    const { m } = this, b = p.brain, e = m.eye(p), to = pos.clone().setY(pos.y + .5); if (m.world.clear(e, to)) return pos; if (b.gap && m.now - b.gapAt < .6) return b.gap;
    const y = yawTo(e, pos); let best = null, bs = -1e9; for (let i = -4; i <= 4; i++) { const a = y + i * .33, dir = V(-Math.sin(a), 0, -Math.cos(a)), h = m.world.ray(e, dir, 14), l = h ? h.distance : 14, v = Math.min(l, 14) - Math.abs(i) * 1.6; if (v > bs) { bs = v; best = e.clone().addScaledVector(dir, l).setY(e.y - .7); } }
    b.gapAt = m.now; return b.gap = best;
  }
  // Freshest useful knowledge about an enemy: own memory first, then call-outs.
  threat(p, age = 7) {
    const now = this.m.now; let best = null, bs = 1e9; const add = (foe, k) => { if (!foe.alive || now - k.t > age) return; const s = flat(p.cap.start, k.pos) + (now - k.t) * 5; if (s < bs) { bs = s; best = { foe, pos: k.pos, t: k.t }; } };
    for (const [f, k] of p.brain.mem) if (k.sure) add(f, k);
    for (const [f, k] of this.intel[p.team]) if (now - k.since > this.skill.call && flat(p.cap.start, k.pos) < 40) add(f, k);
    return best;
  }
  // --- decisions ---
  update(p, dt) {
    const { m, skill } = this, b = p.brain, w = p.guns[0].w, g = p.guns[0]; b.think -= dt;
    if (p.role === 'medic') {
      const threat = p.foe?.alive && !p.foe.down && b.vis && flat(p.cap.start,p.foe.cap.start) < 5;
      const patient = !threat && !b.cook && m.rescueTarget(p);
      const held = patient && !m.players.some(q =>
        q !== p && q.team === p.team && q.saving === patient.n);
      if (p.saving != null && !held) p.crouching = false;
      if (m.updateRescue(p,held,dt)) {
        p.heal = p.reload = 0;
        p.crouching = true;
        p.foe = null;
        b.path = b.way = null;
        b.think = 0;
        // Close the last metre while treating, without delaying a time-critical rescue.
        const toward = patient.cap.start.clone().sub(p.cap.start).setY(0);
        const gap = toward.length();
        const pace = gap > 1.05 ? Math.min(1.5, (gap-1.02)*6) : 0;
        m.move(p,toward.normalize(),pace,dt,false);
        if (p.alive) m.measureBarrel(p);
        if (p.saving == null) { p.crouching = false; b.mode = 'go'; }
        return;
      }
    }
    if (b.think <= 0 && this.wentAt !== m.now) { /* one new route per frame at most, the next bot thinks a frame later */ const gap = this.rnd(.12, .2); b.think = gap; this.decide(p, gap); }
    const foe = p.foe?.alive ? p.foe : null; if (foe) b.seen += dt;
    if (p.heal > 0) { p.heal -= dt; if (p.heal <= 0) { p.heal = 0; p.kits--; p.hp = HEALTH; b.think = 0; } }
    if (p.reload > 0) { p.reload -= dt; if (p.reload <= 0) { p.reload = 0; const n = Math.min(w.mag - g.mag, g.reserve); g.mag += n; g.reserve -= n; if (!g.mag) g.mag = Math.ceil(w.mag / 2); } } // out of everything: half a magazine, so a bot is never helpless
    if (foe && m.now - b.visAt > .05) { b.vis = this.sees(p, foe); b.visAt = m.now; } else if (!foe) b.vis = null;
    // where to walk
    const here = p.cap.start; let wish = (b.moveWish ??= V()).set(0,0,0), speed = 0;
    if (b.path) {
      if (!b.way || (flat(here, b.way) < .45 && Math.abs(here.y - .37 - b.way.y) < 1)) this.advance(p); // a drop counts only after landing
      // No closer to the next point for a while (fell off some stairs, for example): plan again from here.
      if (b.way) { const d = Math.hypot(b.way.x - here.x, b.way.y + .37 - here.y, b.way.z - here.z); if (b.way !== b.aimed || d < b.near - .25) { b.aimed = b.way; b.near = d; b.nearAt = m.now; } else if (m.now - b.nearAt > 1.1) { b.nearAt = m.now; if (b.goal && ++b.lost < 3) { const goal = b.goal; b.avoid = { x: b.way.x, z: b.way.z, t: b.lost > 1 ? m.now : -99 }; this.go(p, goal); } else { b.lost = 0; b.path = b.way = b.goal = null; b.mode = 'go'; b.perch = false; b.think = 0; } } }
      if (b.way) { wish.set(b.way.x - here.x, 0, b.way.z - here.z).normalize(); speed = b.mode === 'cover' ? 6 : !foe && b.rush ? b.rush : foe ? 3.3 : p.alert ? 4.3 : b.left > 7 ? 6 : 4.8; }
    } else if (foe && b.mode === 'fight') {
      const d = flat(here, foe.cap.start), like = SHORT.has(g.id) ? 9 : 17, y = yawTo(here, foe.cap.start), node = b.node;
      if (m.now > b.sideAt) { b.side *= -1; b.sideAt = m.now + this.rnd(.45, 1.3); }
      const push = d > like + 6 ? .6 : d < 5 ? -.7 : 0; wish.set(Math.cos(y) * b.side - Math.sin(y) * push, 0, -Math.sin(y) * b.side - Math.cos(y) * push).normalize();
      if (node >= 0 && !this.nav.open(node, wish.x, wish.z, 1.2)) { b.side *= -1; b.sideAt = m.now + this.rnd(.4, .9); wish.set(Math.cos(y) * b.side, 0, -Math.sin(y) * b.side); if (!this.nav.open(node, wish.x, wish.z, .7)) wish.set(0, 0, 0); }
      speed = p.crouching ? 0 : 3.4;
    }
    for (let j = 0; j < m.players.length; j++) {
      const q = m.players[j];
      if (q === p || !q.alive || q.team !== p.team) continue;
      const d = flat(here, q.cap.start);
      if (d < 1.1 && d > .01) {
        wish.x += (here.x - q.cap.start.x) / d * .7;
        wish.z += (here.z - q.cap.start.z) / d * .7;
        if (!speed) speed = 1.6;
      }
    }
    if (wish.lengthSq() > 1) wish.normalize(); if (p.heal > 0) speed = Math.min(speed, 2.2);
    // stuck: hop, then plan again around the spot
    if (speed > 2 && b.path) { if (Math.hypot(p.vel.x, p.vel.z) < speed * .3) b.still += dt; else b.still = Math.max(0, b.still - dt * 2); if (b.still > .45) { b.still = 0; b.stuck++; b.jump = true; b.avoid = { x: here.x + wish.x * .5, z: here.z + wish.z * .5, t: m.now }; if (b.stuck > 1) { b.stuck = 0; b.path = null; b.mode = 'go'; b.goal = null; b.think = 0; } } }
    // lean around a corner instead of stepping out, when that is enough to see the place
    if (m.now > (b.leanAt ?? 0)) { b.leanAt = m.now + this.rnd(.2, .35); b.lean = 0; const at = foe ? m.eye(foe) : b.know?.clone(); if (at && speed < 3.6 && p.ground && !p.reload && Math.abs(wrap(yawTo(here, at) - p.yaw)) < .7) { if (!foe) at.y += 1; if (!m.world.clear(m.eye(p, 0), at)) for (const s of [b.side, -b.side]) { const l = room(m.world, m.eye(p, 0), p.yaw, s); if (Math.abs(l) > .5 && m.world.clear(m.eye(p, l), at)) { b.lean = l; break; } } } }
    p.lean = (p.lean || 0) + ((b.lean || 0) - (p.lean || 0)) * (1 - Math.exp(-8 * dt)); if (b.lean && !b.path) speed = 0;
    // Use the last step's obstruction to move off a corner without retracing every ray.
    if (foe && b.vis && p.block > .6 && b.node >= 0 && !b.cook) {
      const x = Math.sin(p.yaw), z = Math.cos(p.yaw);
      for (const [dx,dz] of [[x,z],[z*b.side,-x*b.side],[-z*b.side,x*b.side]]) {
        if (!this.nav.open(b.node,dx,dz,.7)) continue;
        wish.set(dx,0,dz);
        speed = 3;
        break;
      }
    }
    const jump = b.jump && p.ground; if (jump) b.jump = false; m.move(p, wish, speed, dt, jump); if (!p.alive) return;
    if (speed > 5.5 && this.m.random() < dt * 2) this.noise(p, 9);
    this.aim(p, foe, dt, w);
    m.measureBarrel(p);
    if (foe && m.canShoot(p)) this.shoot(p, foe, dt, w, g);
  }
  aimEye = V();
  aimTarget = V();
  aim(p, foe, dt, w) {
    const { m, skill } = this, b = p.brain, e = m.eye(p,undefined,this.aimEye); let yaw, pitch = 0, rate = skill.turn;
    if (foe) {
      let t; if (b.vis) { t = m.eye(foe,undefined,this.aimTarget); t.y -= b.vis.head && (b.high || !b.vis.body) ? .02 : .4; t.addScaledVector(foe.vel, -skill.lag); (b.mark ??= V()).copy(t); } else t = b.mark ?? b.mem.get(foe).pos; // out of sight: keep aiming where it was last seen
      const amp = skill.err * (1 + Math.min(1.2, p.vel.length() * .09)) * (p.low > .5 ? .8 : 1) + skill.wild * Math.exp(-b.seen / skill.settle);
      if (m.now > b.errAt) { b.errAt = m.now + this.rnd(.14, .34); b.tx = this.bell() * amp; b.ty = this.bell() * amp * .8; }
      const k = 1 - Math.exp(-9 * dt); b.ex += (b.tx - b.ex) * k; b.ey += (b.ty - b.ey) * k;
      const line = yawTo(e, t), swing = b.seen > dt * 1.5 && b.last !== undefined ? clamp(wrap(line - b.last) / Math.max(dt, .001), -2.5, 2.5) : 0; b.last = line; b.lead = (b.lead ?? 0) + (swing - (b.lead ?? 0)) * Math.min(1, dt * 12); yaw = line + b.ex + b.lead * .065; // keep up while strafing
      pitch = Math.atan2(t.y - e.y, flat(e, t)) + b.ey; b.true = Math.abs(wrap(yawTo(e, t) - p.yaw));
    } else {
      const k = b.watch; rate *= .75; yaw = p.yaw;
      if (k) { yaw = yawTo(e, k); pitch = clamp(Math.atan2(k.y + .7 - e.y, Math.max(2, flat(e, k))), -.5, .5); }
      else if (b.way) yaw = yawTo(p.cap.start, b.way);
      if (m.now > b.glanceAt) { b.glanceAt = m.now + this.rnd(1.4, 3.6); b.glance = this.m.random() < .55 ? this.rnd(-1, 1) * (b.path ? .75 : 1.5) : 0; b.glanceTo = m.now + this.rnd(.35, .8); } // check the sides
      if (m.now < b.glanceTo && !(k && b.mode !== 'hold' && b.mode !== 'point')) yaw += b.glance;
    }
    const dy = wrap(yaw - p.yaw); p.yaw += clamp(dy * (1 - Math.exp(-14 * dt)), -rate * dt, rate * dt); p.pitch += clamp((pitch - p.pitch) * (1 - Math.exp(-12 * dt)), -rate * dt, rate * dt);
  }
  shoot(p, foe, dt, w, g) {
    const { m, skill } = this, b = p.brain, d = flat(p.cap.start, foe.cap.start);
    if (p.reload > 0 || p.heal > 0 || m.now < b.next) return; if (!g.mag) { p.reload = w.reload; return; }
    if (!b.vis || !(b.vis = this.sees(p, foe))) return; b.visAt = m.now;                       // no shot at anyone who is not in view this very moment
    if (b.true > .07 + .5 / Math.max(1, d) || m.now < foe.shield) return;
    if (b.burst <= 0) b.burst = Math.round(d < 9 ? this.rnd(7, 13) : d < 24 ? this.rnd(4, 7) : this.rnd(2, 4));
    g.mag--; b.burst--; b.next = m.now + 60 / w.rpm + (b.burst <= 0 ? skill.rest * this.rnd(.7, 1.4) * (d < 9 ? .5 : 1) : 0); p.seenUntil = Math.max(p.seenUntil,m.now + 1.5); p.shield = 0; b.high = this.m.random() < skill.head ? true : this.m.random() < .3 ? false : b.high;
    const e = m.eye(p), r = Math.sqrt(this.m.random()) * (w.adsSpread * 1.5 + .003), a = this.m.random() * 6.283, y = p.yaw + Math.cos(a) * r, x = p.pitch + Math.sin(a) * r, dir = V(-Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x));
    const h = m.shoot(p, e, dir, w);
    for (let i = 1; i < w.pellets; i++) {
      const radius = Math.sqrt(m.random()) * (w.adsSpread * 1.5 + .003);
      const angle = m.random() * Math.PI * 2;
      const yaw = p.yaw + Math.cos(angle) * radius, pitch = p.pitch + Math.sin(angle) * radius;
      m.shoot(p, e, V(-Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw)*Math.cos(pitch)), w);
    }
    m.event('botShot', p, e, h.point, w); b.ey += w.recoil * .5; this.noise(p, 38);
    const me = m.me; if (foe === me && h.dist > e.distanceTo(m.eye(me)) + 1) { const to = m.eye(me).sub(e), miss = to.clone().addScaledVector(dir, -to.dot(dir)).length(); if (miss < 1.1) m.missed(); }
  }
  decide(p, gap) {
    const { m, nav, skill } = this, b = p.brain, g = p.guns[0], w = g.w, here = p.cap.start, now = m.now; b.node = nav.at(m.feet(p)); for (const n of b.news) if (n.at <= now) this.learn(p, n.foe, n.pos, n.sure); b.news = b.news.filter(n => n.at > now);
    const was = p.foe?.alive ? p.foe : null, foe = this.look(p, gap); p.foe = foe; if (foe && foe !== was) { b.vis = this.sees(p, foe); b.visAt = now; b.mark = null; b.last = undefined; b.seen = 0; b.errAt = 0; b.burst = 0; b.high = this.m.random() < skill.head; b.next = Math.max(b.next, now + .06); p.crouching = this.m.random() < .28 && flat(here, foe.cap.start) > 10; b.sideAt = now + this.rnd(.3, .9); }
    const k = foe ? { foe, pos: foe.cap.start, t: now } : this.threat(p); b.know = k && now - k.t < 6 ? k.pos : null; p.alert = !!foe || (k && now - k.t < 4 && flat(here, k.pos) < 32); b.watch = k && (now - k.t < 5) && flat(here, k.pos) < 38 ? (foe ? k.pos : this.peek(p, k.pos)) : null; if (!foe && b.odd) { b.watch = b.odd; b.glanceTo = 0; }
    if (foe && p.heal > 0) p.heal = 0; if (p.heal > 0) return; const boss = this.boss(p);
    if (this.dodge(p)) return; if (b.cook && this.cook(p)) return;
    if (p.role === 'medic' && !boss && (!foe || foe.down || flat(here,foe.cap.start) > 8)) {
      let casualty = null, best = 25;
      for (const q of m.players) {
        if (!q.alive || q.team !== p.team || !(q.down > 2.5)) continue;
        const distance = here.distanceTo(q.cap.start);
        if (distance > best || !m.medicCanReach(p,q,q.down)) continue;
        if (m.players.some(r => r !== p && r.saving === q.n)) continue;
        casualty = q;
        best = distance;
      }
      if (casualty) {
        const goal = m.feet(casualty);
        if (b.mode !== 'rescue' || !b.path || !b.goal || flat(b.goal,goal) > 1) this.go(p,goal);
        b.mode = 'rescue';
        p.crouching = false;
        return;
      }
    }
    if (b.mode === 'rescue') { b.mode = 'go'; b.goal = b.path = b.way = null; p.crouching = false; }
    if (!foe && !p.reload && g.reserve && g.mag < w.mag * (p.alert ? .35 : .8)) p.reload = w.reload;
    const smart = this.m.random() < skill.wits, weak = p.hp < (.28 + (1 - b.nerve) * .34) * HEALTH, hurt = p.kits > 0 && p.hp < HEALTH * .62, dry = p.reload > .5 || g.mag === 0;
    if (b.mode === 'cover') {
      if (b.path && now < b.waitTo) return;                                      // still running to it
      if (foe && now - (b.hitAt ?? -9) < .5 && !b.again) { b.again = true; if (this.hide(p, foe)) return; }
      if (!foe && hurt && !p.reload) { this.bandage(p); return; }
      if (!foe && (p.hp < HEALTH * .5 || p.reload) && now < (b.restTo ??= now + this.rnd(2.5, 5))) { b.path = null; p.crouching = true; return; }
      b.mode = 'go'; b.goal = null; p.crouching = false; b.calm = now + 4;
    }
    if (foe) {
      const d = flat(here, foe.cap.start);
      if (smart && now > (b.calm ?? 0) && d > 4 && (weak || (dry && d > 7)) && this.hide(p, foe)) { if (weak && d > 9) this.screen(p, foe); return; }
      if (b.mode === 'point' && this.onPoint(p)) { b.path = null; b.mode = 'fight'; return; }
      if (d > (SHORT.has(g.id) ? 24 : 38) && b.nerve > .5 && !boss) { if (b.mode !== 'close' || !b.path) { b.mode = 'close'; p.crouching = false; this.go(p, m.feet(foe)); } return; }
      b.mode = 'fight'; b.path = null; return;
    }
    if (was || b.mode === 'fight' || b.mode === 'close') {                        // just lost sight of someone
      b.path = null; p.crouching = false; const r = this.m.random(); if (k && smart && this.plot(p, k)) return; if (k && !boss) { if (smart && r < .34) { b.mode = 'hold'; b.waitTo = now + this.rnd(1, 2.6); p.crouching = this.m.random() < .5; return; } this.chase(p, k, smart && r < .68); return; }
      b.mode = 'go'; b.goal = null;
    }
    if (b.mode === 'hold') { if (now < b.waitTo) return; p.crouching = false; if (k && b.nerve > .35 && !boss) { this.chase(p, k, smart && this.m.random() < .5); return; } b.mode = 'go'; b.goal = null; }
    if (b.mode === 'hunt') {
      if (!b.path) { if (b.prey) { b.mem.delete(b.prey); const t = this.intel[p.team].get(b.prey); if (t && t.t <= b.preyT) this.intel[p.team].delete(b.prey); } b.prey = null; b.mode = 'hold'; b.waitTo = now + this.rnd(.5, 1.1); return; }
      const f = b.prey && b.mem.get(b.prey); if (f && f.t > b.preyT + .8 && flat(f.pos, b.goal) > 5) this.chase(p, { foe: b.prey, pos: f.pos, t: f.t }, false); return;
    }
    if (hurt && !p.reload && (!k || now - k.t > 2.5 || flat(here, k.pos) > 25)) { this.bandage(p); return; }
    if (k && smart && now - k.t > .7 && this.plot(p, k)) return;
    if (boss) return this.obey(p, boss, k);
    if (b.fetch) { if (b.path && now < b.fetchTo && m.drops.list.includes(b.fetch)) return; b.fetch = null; b.goal = null; b.path = null; }
    if (g.reserve < w.mag && now > (b.fetchAt ?? 0)) { b.fetchAt = now + 3; const d = m.drops.near(m.feet(p), 16); if (d && this.go(p, d.pos)) { b.mode = 'go'; b.perch = false; p.crouching = false; b.fetch = d; b.fetchTo = now + 7; return; } } // low on bullets: collect what someone dropped
    if (m.flags.length) return this.objective(p, k);
    if (b.perch && b.path && !(k && now - k.t < 3 && flat(here, k.pos) < 11)) return;                                   // keep climbing to the position
    if (k && now - k.t < 6 && (b.nerve > .45 || flat(here, k.pos) < 22) && this.hunters(p, k.foe) < 2) { this.chase(p, k, smart && this.m.random() < .45); return; }
    if (b.perch && b.goal && !b.path && flat(here, b.goal) < 1.5) { b.perch = false; b.mode = 'hold'; b.waitTo = now + this.rnd(3, 7); return; } // overwatch
    if (!b.goal || !b.path) this.patrol(p);
  }
  // --- bandage, grenades, smoke ---
  bandage(p) { const b = p.brain; p.heal = HEAL; b.path = null; b.goal = null; b.mode = 'hold'; b.waitTo = this.m.now + HEAL; p.crouching = true; }
  // A grenade landed close: run to where it cannot reach. Not everyone notices in time.
  dodge(p) {
    const { m, nav, skill } = this, b = p.brain, n = m.gear.danger(p); if (!n || b.dodged === n || (n.by.team === p.team && n.by !== p)) return false; if (this.m.random() > .35 + skill.wits * .4) { if (n.t < .8) b.dodged = n; return false; } b.dodged = n; if (b.node < 0) return false;
    const at = V(); let rays = 0; const to = nav.spread(b.node, 500, i => { if (i % 3 || rays > 20) return false; nav.pos(i, at); const d = flat(at, n.pos); if (d > BLAST) return true; if (d < 2.5) return false; at.y += .8; rays++; return !m.world.clear(n.pos, at); });
    if (to < 0 || !this.go(p, nav.pos(to))) return false; p.heal = 0; b.mode = 'cover'; b.again = true; b.restTo = m.now + .5; b.waitTo = m.now + 2.5; p.crouching = false; return true;
  }
  // Someone is hiding there: worth a grenade?
  plot(p, k) {
    const { m } = this, b = p.brain, d = flat(p.cap.start, k.pos), now = m.now; if (p.frag < 1 || p.reload || d < 8.5 || d > 23 || now < this.nadeAt[p.team] || now - k.t > 5 || this.m.random() > .5) return false;
    this.nadeAt[p.team] = now + this.rnd(4, 8); b.cook = { kind: 'frag', at: k.pos.clone().setY(k.pos.y - .3), tries: 0 }; b.path = null; b.mode = 'hold'; b.waitTo = now + 1.6; return this.cook(p) || true;
  }
  // Smoke between me and him while I get away
  screen(p, foe) { const b = p.brain; if (p.smoke < 1 || this.m.now < this.smokeAt[p.team] || this.m.random() > this.skill.wits * .7) return; this.smokeAt[p.team] = this.m.now + this.rnd(12, 20); const o = p.cap.start, f = foe.cap.start, k = Math.min(.45, 6 / flat(o, f)); b.cook = { kind: 'smoke', at: V(o.x + (f.x - o.x) * k, o.y - .3, o.z + (f.z - o.z) * k), tries: 0 }; }
  // Looks for a throw that ends near the target, one or two guesses each time it thinks, the way a hand measures a distance.
  cook(p) {
    const { m } = this, b = p.brain, c = b.cook, e = m.eye(p), d = Math.max(2, flat(e, c.at)), y = yawTo(e, c.at), smoke = c.kind === 'smoke', { fuse } = NADES[c.kind]; if (p[c.kind] < 1 || (p.foe && !smoke)) { b.cook = null; return false; }
    for (let i = 0; i < 2; i++) {
      const up = this.rnd(.12, 1.05), v = Math.min(SPEED, Math.sqrt(d * 12 / Math.max(.3, Math.sin(up * 2))) * this.rnd(.72, 1)), a = y + this.rnd(-.05, .05), dir = V(-Math.sin(a) * Math.cos(up), Math.sin(up), -Math.cos(a) * Math.cos(up)), from = e.clone().addScaledVector(dir, .3); if (!m.world.clear(e, from)) continue; dir.multiplyScalar(v);
      const end = flight(m.world, from, dir, fuse), off = end.distanceTo(c.at); if (off > (smoke ? 3.5 : 3) || (!smoke && (end.distanceTo(p.cap.start) < BLAST + .8 || !m.world.clear(end.setY(end.y + .3), c.at.clone().setY(c.at.y + .8))))) continue;
      const slip = this.skill.err * 6; dir.x *= 1 + this.rnd(-slip, slip); dir.z *= 1 + this.rnd(-slip, slip); b.cook = null; b.watch = c.at; m.gear.toss(p, c.kind, from, dir); b.next = Math.max(b.next, m.now + .8); return !smoke;
    }
    if (++c.tries > 7) { b.cook = null; if (!smoke) b.waitTo = 0; } return !smoke;
  }
  // --- commands from a player ---
  boss(p) { const o = p.boss; if (o && (!o.by.alive || o.life !== o.by.life)) { p.boss = null; p.brain.rush = 0; } return p.boss; }
  command(by, kind, pos) {
    const { m, nav } = this, mates = m.players.filter(p => p.bot && p.alive && p.team === by.team), had = mates.filter(p => this.boss(p)?.by === by); let men = had; const calm = p => { const b = p.brain; b.path = null; b.goal = null; b.fetch = null; if (b.mode !== 'cover') b.mode = 'go'; b.think = Math.min(b.think, this.rnd(.05, .3)); p.crouching = false; };
    if (kind === 'free') { for (const p of had) { p.boss = null; p.brain.rush = 0; calm(p); } men = []; }
    else {
      men = [...had, ...mates.filter(p => !this.boss(p) && flat(p.cap.start, by.cap.start) < 45).sort((a, b) => flat(a.cap.start, by.cap.start) - flat(b.cap.start, by.cap.start))].slice(0, SQUAD); const spots = [], from = by.cap.start.clone();
      if (kind === 'go') { const n = nav.at(pos, 5), at = V(); if (n < 0) men = []; else { for (const edge of [1, 0]) nav.spread(n, 90, i => { if (edge && nav.edge[i] < 1) return false; nav.pos(i, at); if (spots.every(s => flat(s, at) > 1.4)) spots.push(at.clone()); return spots.length >= men.length; }); men.sort((a, b) => flat(a.cap.start, pos) - flat(b.cap.start, pos)); } }
      men.forEach((p, i) => { p.boss = { by, life: by.life, kind, i, spot: spots[i] ?? pos, from, goAt: 0 }; calm(p); });
    }
    const list = men.map(p => [p.n, p.life]); if (by === m.me) m.obeyed(kind, list, pos); else m.net.to(by.id, { t: 'squad', k: kind, men: list, at: pos && [pos.x, pos.y, pos.z] });
  }
  obey(p, o, k) {
    const { m } = this, b = p.brain, here = p.cap.start, now = m.now; if (b.mode === 'hunt' || b.mode === 'hold') b.mode = 'go'; b.perch = false;
    if (o.kind === 'go') {
      const d = flat(here, o.spot); b.rush = d > 6 ? 6.4 : 0; if (d > .9 && !(b.arrived === o && d < 2.5)) { p.crouching = false; if (!b.path && now > o.goAt) { o.goAt = now + 1; b.mode = 'go'; this.go(p, o.spot); } return; }
      b.arrived = o; b.rush = 0; b.path = null; b.mode = 'point'; p.crouching = true; if (!b.watch) { const y = yawTo(o.from, o.spot) + [0, .8, -.8][o.i % 3]; b.watch = this.peek(p, V(here.x - Math.sin(y) * 12, here.y - .35, here.z - Math.cos(y) * 12)); } return;
    }
    const L = o.by, l = L.cap.start, s = [1, -1, 0][o.i % 3], back = [1.6, 1.6, 3][o.i % 3], t = V(l.x + Math.cos(L.yaw) * s * 1.7 + Math.sin(L.yaw) * back, l.y - .35, l.z - Math.sin(L.yaw) * s * 1.7 + Math.cos(L.yaw) * back), d = flat(here, l); b.rush = d > 9 ? 7.6 : d > 6 ? 6.4 : 0;
    if (d > 5 || (d > 3.6 && b.path)) { p.crouching = false; if (now > o.goAt && (!b.path || flat(b.goal, t) > 2.2)) { o.goAt = now + .6; b.mode = 'go'; this.go(p, t); } return; }
    b.path = null; b.mode = 'point'; p.crouching = L.low > .5; if (!b.watch) { const y = L.yaw + [-.7, .7, 3.1][o.i % 3]; b.watch = this.peek(p, V(here.x - Math.sin(y) * 12, here.y - .35, here.z - Math.cos(y) * 12)); }
  }
  hunters(p, foe) { return this.m.players.filter(q => q !== p && q.alive && q.team === p.team && q.brain?.mode === 'hunt' && q.brain.prey === foe).length; }
  chase(p, k, flank) { const b = p.brain; b.mode = 'hunt'; b.prey = k.foe; b.preyT = k.t; p.crouching = false; if (!this.go(p, k.pos.clone().setY(k.pos.y - .35), flank ? k.pos : null)) { b.mode = 'go'; b.goal = null; } }
  // Nearest place the enemy cannot see
  hide(p, foe) {
    const { m, nav } = this, b = p.brain, eye = m.eye(foe), at = V(); if (b.node < 0) return false; let rays = 0;
    const n = nav.spread(b.node, 420, i => { if (nav.edge[i] < 1 || i % 2 || rays > 22) return false; nav.pos(i, at); if (flat(at, eye) < 5 || flat(at, p.cap.start) > flat(at, eye)) return false; at.y += 1.15; rays++; return !m.world.clear(eye, at); });
    if (n < 0 || !this.go(p, nav.pos(n))) return false; if (b.mode !== 'cover') b.again = false; b.mode = 'cover'; b.restTo = undefined; b.waitTo = m.now + 3.5; p.crouching = false; const g = p.guns[0]; if (!p.reload && g.reserve && g.mag < g.w.mag * .6) p.reload = g.w.reload; return true;
  }
  patrol(p) {
    const { m } = this, b = p.brain, here = p.cap.start, now = m.now; b.mode = 'go'; p.crouching = false;
    const mate = this.m.random() < .4 ? m.players.find(q => q !== p && q.alive && q.team === p.team && (!q.bot || q.brain.nerve > b.nerve) && flat(q.cap.start, here) < 45) : null; let best = null, bs = -1e9; const climb = here.y < 2.5 && this.m.random() < .65; // now and then take an upstairs position
    const enemy = m.world.spawns[p.team === 'a' ? 'b' : 'a'][0]; this.home ??= flat(m.world.spawns.a[0], m.world.spawns.b[0]) || 1;
    for (let i = 0; i < 14; i++) { const s = this.spots[Math.floor(this.m.random() * this.spots.length)]; if (!s) break; const d = flat(s.pos, here); let v = Math.min(now - s[p.team], 40) * .5 - Math.abs(d - 22) * .4 - flat(s.pos, enemy) / this.home * 9 * b.nerve; if (mate) v -= Math.abs(flat(s.pos, mate.cap.start) - 6) * .9; if (s.high) v += climb ? 16 : -3; if (d > 5 && v > bs) { bs = v; best = s; } }
    if (best) { best[p.team] = now; b.perch = best.high; this.go(p, best.pos); }
  }
  // Domination: spread the team over the points instead of all running to one
  plan(team) {
    const { m } = this, o = this.orders[team], load = {}; o.clear(); const rest = m.players.filter(p => p.bot && p.alive && p.team === team && !p.boss);
    for (const man of m.players) if (!man.bot && man.alive && man.team === team) for (const f of m.flags) if (flat(f.pos, man.cap.start) < 5) load[f.id] = .7;
    while (rest.length) { let pick = null, bs = -1; for (const p of rest) for (const f of m.flags) { const mine = f.owner === team, v = (mine ? (f.by && f.by !== team && f.progress > 0) || f.contested ? 3.4 : .55 : f.owner ? 2.4 : 2.8) * .42 ** (load[f.id] ?? 0) / (12 + flat(p.cap.start, f.pos)) * (p.brain.flag === f.id ? 1.25 : 1); if (v > bs) { bs = v; pick = [p, f]; } } const [p, f] = pick; o.set(p, f); load[f.id] = (load[f.id] ?? 0) + 1; rest.splice(rest.indexOf(p), 1); }
  }
  onPoint(p) { const f = this.m.flags.find(f => f.id === p.brain.flag); return f && f.owner !== p.team && flat(f.pos, p.cap.start) < 2.8; }
  objective(p, k) {
    const { m } = this, b = p.brain, now = m.now; if (now > this.planAt[p.team]) { this.planAt[p.team] = now + 1.5; this.plan(p.team); }
    const f = this.orders[p.team].get(p) ?? m.flags[0], d = flat(p.cap.start, f.pos), mine = f.owner === p.team && !f.contested && !(f.by && f.by !== p.team && f.progress > 0);
    if (k && now - k.t < 4 && flat(p.cap.start, k.pos) < 14 && d > 4 && this.hunters(p, k.foe) < 1) { this.chase(p, k, false); return; }
    if (b.flag !== f.id) { b.flag = f.id; b.path = null; b.goal = null; b.mode = 'go'; }
    if (d < 2.6 && !mine) { b.path = null; b.mode = 'point'; p.crouching = now - (b.hitAt ?? -9) > 2; return; }   // capture, looking around
    p.crouching = false; if (b.path) return;
    if (mine && d < 18) { if (now < b.waitTo) { b.mode = 'point'; p.crouching = true; return; } b.waitTo = now + this.rnd(4, 8); const s = this.spots.filter(s => flat(s.pos, f.pos) < (s.high ? 17 : 10)); b.mode = 'go'; const up = s.filter(s => s.high); if (up.length && this.m.random() < .5) s.splice(0, s.length, ...up); if (s.length) this.go(p, s[Math.floor(this.m.random() * s.length)].pos); return; }
    b.mode = 'go'; this.go(p, f.pos.clone().add(V(this.rnd(-1.3, 1.3), 0, this.rnd(-1.3, 1.3))));
  }
  // --- walking ---
  go(p, to, flank = null) {
    const { nav, m } = this, b = p.brain; b.node = nav.at(m.feet(p)); const end = nav.at(to, 5), here = p.cap.start; b.goal = to.clone();
    const recent = this.deaths[p.team], bad = this.routeHazards ??= [];
    bad.length = 0;
    for (let i=0; i<recent.length; i++) if (m.now - recent[i].t < 14) bad.push(recent[i].pos);
    const s = b.seed, lx = flank ? flank.x - here.x : 0, lz = flank ? flank.z - here.z : 0, len = Math.hypot(lx, lz) || 1;
    const path = nav.path(b.node, end, i => {
      const x = nav.x[i], z = nav.z[i]; let c = .35 + .35 * Math.sin(x * .16 + s) * Math.cos(z * .16 + s * 2);          // every bot likes slightly different routes
      if (b.avoid && m.now - b.avoid.t < 12 && Math.hypot(b.avoid.x - x, b.avoid.z - z) < 1) c += 6;                // got stuck there a moment ago
      for (let j=0; j<bad.length; j++) {
        const q=bad[j];
        if (Math.abs(q.x - x) < 5 && Math.abs(q.z - z) < 5) c += .8;
      }
      if (flank) { const t = ((x - here.x) * lx + (z - here.z) * lz) / len, off = Math.abs((x - here.x) * lz - (z - here.z) * lx) / len; if (t > 3 && t < len - 4 && off < 9) c += 2.6 * (1 - off / 9); } // stay off the line he is watching
      return c;
    });
    this.paths++; this.wentAt = m.now; b.path = path; b.pi = 0; b.way = null; b.still = 0; if (path) this.advance(p); return !!path;
  }
  advance(p) {
    const { nav, m } = this, b = p.brain, path = b.path, a = nav.at(m.feet(p)); if (!path) return;
    let j = b.pi; for (let i = Math.min(path.length - 1, b.pi + 16); i > b.pi; i--) if (a >= 0 && nav.walk(a, path[i])) { j = i; break; }
    if (j === b.pi && b.way) j = b.pi + 1;
    if (j >= path.length || (j === path.length - 1 && flat(nav.pos(path[j]), p.cap.start) < .5 && Math.abs(nav.y[path[j]] + .37 - p.cap.start.y) < 1)) { b.path = null; b.way = null; b.stuck = b.lost = 0; return; }
    b.pi = j; b.way = nav.pos(path[j]); b.left = (path.length - j) * nav.s + flat(b.way, p.cap.start);
  }
}
