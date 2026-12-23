// One match. Alone against bots, as the host of an online match (o.net), or as a guest in one (o.net and o.client).
// The host decides everything except how the guests move; what travels between them is in js/net/sync.js.
import * as THREE from 'three';
import { emit } from '../core/bus.js';
import { settings, set } from '../core/settings.js';
import { WEAPONS, STREAKS } from '../core/weapons.js';
import { MODES, HEALTH, PART, REST, MEND, KITS, HEAL, NADES } from '../core/rules.js';
import { play } from '../core/audio.js';
import { build } from '../core/attachments.js';
import { weaponModel } from './models.js';
import { Soldier, rayCapsule } from './soldier.js';
import { ViewModel, SWAP, LIFT } from './viewmodel.js';
import { CUES } from './weaponanim.js';
import { Drops } from './drops.js';
import { Gear, SPEED } from './gear.js';
import { Effects } from './effects.js';
import { Bots } from './bots.js';
import * as cover from './cover.js';
import * as net from '../net/sync.js';

const NAMES = ['נץ', 'גחלת', 'אלמוג', 'סופה', 'ברקת', 'צוק', 'ינשוף', 'חמסין', 'רותם', 'דולב', 'כידון', 'ערבה', 'שלדג', 'טופז', 'זוהר'];
const PRIMARY = Object.keys(WEAPONS).filter(id => WEAPONS[id].slot === 1), RESPAWN = 2.6, CHOOSE = 5, EARLY = 1.6; // seconds: bots, player, and when the player may skip the wait
const { clamp, lerp } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, pick = a => a[Math.floor(Math.random() * a.length)];
const dirOf = (yaw, pitch = 0) => V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

const vec = v => [v.x, v.y, v.z].map(n => Math.round(n * 1000) / 1000);
const quietBots = { noise() {}, hurt() {}, died() {}, reset() {}, update() {}, command() {}, calm() {} }; // a guest's bots are only shown, the host thinks for them
// Real players are shuffled and dealt half and half; with an odd number the last one lands on a random side. Someone returning after the host left keeps his side.
export function split(people, known = {}) {
  const teams = {}, n = { a: 0, b: 0 }, put = (p, t) => { teams[p.id] = t; n[t]++; }, rest = []; for (const p of people) known[p.id] ? put(p, known[p.id].team) : rest.push(p);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  for (const p of rest) put(p, n.a === n.b ? pick(['a', 'b']) : n.a < n.b ? 'a' : 'b'); return teams;
}

export class Match {
  // o: { net, client, mode, size (players in a team), difficulty, people (host), resume (host, after the previous host left), and for a guest everything in briefing() }
  constructor(world, o = {}) {
    this.net = o.net ?? null; this.client = !!o.client; this.src = {}; this.teamSize = o.size ?? settings.bots; this.difficulty = o.difficulty ?? settings.difficulty; this.count = 0; this.old = o.resume ?? {}; this.tagAt = 0;
    this.world = world; this.modeId = MODES[o.mode] ? o.mode : settings.mode; this.mode = MODES[this.modeId];
    this.phase = 'countdown'; this.countdown = 3; this.time = this.mode.time; this.now = 0;
    this.scores = { a: 0, b: 0 }; this.root = new THREE.Group(); world.scene.add(this.root);
    this.fx = new Effects(this.root); this.drops = new Drops(this); this.gear = new Gear(this); this.scanUntil = 0; this.round = o.round || 1; this.pause = 0; this.squad = { kind: '', men: [] }; this.point = o.point ? V(...o.point) : world.flags.b.clone();
    if (o.resume && this.mode.rounds) this.round = 1 + o.resume.scores.a + o.resume.scores.b;
    this.flags = this.modeId === 'dom' ? ['a', 'b', 'c'].map(id => this.flag(id)) : [];
    this.bots = this.client ? quietBots : new Bots(this); this.players = [];
    if (this.client) return this.follow(o);
    if (o.resume) { if (!this.mode.rounds) this.time = o.resume.time; this.scores = { ...o.resume.scores }; this.flags.forEach((f, i) => { f.owner = o.resume.flags[i] ?? null; this.paintFlag(f); }); }
    const people = o.people ?? [{ id: 'me', name: settings.name || 'שחקן' }], teams = this.net ? split(people, this.old.stats) : { me: 'a' };
    this.join(people[0], teams[people[0].id], true); people.slice(1).forEach(p => this.join(p, teams[p.id])); for (const t of 'ab') this.fill(t);
    this.vm = new ViewModel(world.camera);
    this.players.forEach(p => this.spawn(p));
  }
  // A place to hold, with its ring on the ground
  flag(id, pos = this.world.flags[id]) {
    const f = { id, pos: pos.clone(), owner: null, progress: 0, by: null }; f.ring = new THREE.Mesh(new THREE.TorusGeometry(3, .06, 6, 48), new THREE.MeshBasicMaterial({ color: 0xffffff })); f.ring.rotation.x = Math.PI / 2; f.ring.position.copy(f.pos).y += .08; this.root.add(f.ring); return f;
  }
  // Rounds: the point in the middle opens, so that nobody can win by hiding
  openPoint() { if (!this.mode.rounds || this.flags.length) return; this.flags = [this.flag('b', this.point)]; emit('point'); play('ready'); }
  // Real player, here or on another computer
  join(person, team, mine) {
    this.team ??= team; const p = this.add(person.id, person.name, team, false, mine); p.load = person.load; const s = this.old.stats?.[person.id]; if (s) Object.assign(p, { kills: s.kills, deaths: s.deaths, score: s.score }); return p;
  }
  // Bots take the places nobody took
  fill(team) {
    const added = []; while (this.players.filter(p => p.team === team).length < this.teamSize) {
      const i = (this.old.bots ?? []).findIndex(b => b.team === team), was = i >= 0 ? this.old.bots.splice(i, 1)[0] : null, free = NAMES.filter(n => !this.players.some(p => p.name === n)), name = was && free.includes(was.name) ? was.name : pick(free) ?? 'בוט ' + this.count;
      const b = this.add('bot' + this.count, name, team, true); if (was) Object.assign(b, { kills: was.kills, deaths: was.deaths, score: was.score }); added.push(b);
    } return added;
  }
  prepareMe() {
    Object.assign(this.me, { pitch: 0, ads: 0, bloom: 0, recoil: 0, low: 0, climb: 0, burst: 0, nextShot: 0, fireBuf: 0, jumpBuf: 0, slide: 0, slideWait: 0, dip: 0, stepUp: 0, stride: 0, sprintOut: 0, streak: 0, ready: [], slot: 0, lastShot: -9, reload: 0, reloadTime: 1, rackTo: 0, swap: 0, lean: 0, cover: null, pace: 0, block: 0, tired: 0, lungs: 1, fear: 0, sx: 0, sy: 0, pushUp: 0, pushSide: 0, roll: 0, jolt: 0, joltV: 0, walk: 0, shots: 0, hint: '', heal: 0, arm: null, tossed: -9, haze: 0 });
  }
  // --- online ---
  // Guest: build the match the host describes
  follow(o) {
    this.phase = o.ph; this.countdown = o.c; this.time = o.time; this.scores = { ...o.scores }; if (o.flags.length) this.openPoint(); this.flags.forEach((f, i) => { f.pos.fromArray(o.flags[i].pos); f.ring.position.copy(f.pos).y += .08; f.owner = o.flags[i].owner; });
    this.team = o.roster.find(r => r.id === this.net.id).team; this.flags.forEach(f => this.paintFlag(f)); this.vm = new ViewModel(this.world.camera); this.setRoster(o.roster);
    for (const r of o.roster) { const p = this.players.find(q => q.n === r.n); Object.assign(p, { kills: r.kills, deaths: r.deaths, score: r.score }); if (r.alive) this.place(p, V(...r.at), r.at[3], net.cleanGuns(r.g), r.life); }
    if (!this.me.alive) { this.me.guns = net.cleanGuns([[settings.primary, settings.builds[settings.primary]], [settings.secondary, settings.builds[settings.secondary]]]).map(this.gun); this.me.respawn = CHOOSE; }
    this.drops.show(o.drops);
  }
  setRoster(list) {
    for (const p of [...this.players]) if (p !== this.me && !list.some(r => r.n === p.n)) this.remove(p);
    for (const r of list) if (!this.players.some(p => p.n === r.n)) this.add(r.id, String(r.name).slice(0, 20), r.team === 'b' ? 'b' : 'a', !!r.bot, r.id === this.net.id, r.n);
  }
  roster() { return this.players.map(p => ({ n: p.n, id: p.id, name: p.name, team: p.team, bot: p.bot })); }
  // Host: everything a newcomer needs
  briefing() {
    return { t: 'start', mode: this.modeId, point: vec(this.point), round: this.round, size: this.teamSize, difficulty: this.difficulty, ph: this.phase, c: this.countdown, time: this.time, scores: this.scores, flags: this.flags.map(f => ({ pos: vec(f.pos), owner: f.owner })), drops: net.dropList(this).l,
      roster: this.players.map((p, i) => ({ ...this.roster()[i], kills: p.kills, deaths: p.deaths, score: p.score, alive: p.alive, life: p.life, at: [...vec(this.feet(p)), p.yaw], g: p.guns.map(g => [g.id, g.w.picks]) })) };
  }
  // Host: a real player came in the middle. He takes a bot's place in the team with fewer real players.
  enter(person) {
    const n = t => this.players.filter(p => !p.bot && p.team === t).length, old = this.old.stats?.[person.id]?.team, team = old ?? (n('a') === n('b') ? pick(['a', 'b']) : n('a') < n('b') ? 'a' : 'b');
    const bots = this.players.filter(p => p.bot && p.team === team), out = bots.find(p => !p.alive) ?? bots[0]; let place = !this.closed; if (out && this.players.filter(p => p.team === team).length >= this.teamSize) { place ||= out.alive; this.remove(out); } // in the middle of a round he takes over a bot that is still standing, or waits
    const p = this.join(person, team); p.respawn = CHOOSE; this.net.all({ t: 'roster', list: this.roster() }); if (place) this.spawn(p);
  }
  leave(id) {
    const p = this.players.find(q => q.id === id && q.remote); if (!p || this.phase === 'ended') return; this.old.stats = { ...this.old.stats, [id]: { team: p.team, kills: p.kills, deaths: p.deaths, score: p.score } };
    const place = !this.closed || p.alive; this.remove(p); const added = this.fill(p.team); this.net.all({ t: 'roster', list: this.roster() }); if (place) added.forEach(b => this.spawn(b));
  }
  // Rounds: nobody is added while one is being fought
  get closed() { return !!this.mode.rounds && this.phase !== 'countdown'; }
  remove(p) { p.alive = false; this.players = this.players.filter(q => q !== p); p.body?.group.removeFromParent(); this.bots.died(p); }
  // What the next host needs if the present one leaves
  legacy(opts) {
    const brief = p => ({ team: p.team, kills: p.kills, deaths: p.deaths, score: p.score }), of = f => this.players.filter(f);
    return { opts: { ...opts, mode: this.modeId, size: this.teamSize, difficulty: this.difficulty }, time: this.time, scores: { ...this.scores }, flags: this.flags.map(f => f.owner), stats: Object.fromEntries(of(p => !p.bot).map(p => [p.id, brief(p)])), bots: of(p => p.bot).map(p => ({ name: p.name, ...brief(p) })) };
  }
  sync(tick) { net.sync(this, tick); }
  fromHost(m) { net.fromHost(this, m); }
  fromPlayer(id, m) { net.fromPlayer(this, id, m); }
  // Show the weapon a character is really holding
  hold(p) { const g = p.guns?.[p.slot], key = g && g.id + JSON.stringify(g.w.picks); if (!g || !p.body || p.held === key) return; p.held = key; p.body.take(weaponModel(g.id, g.w.picks, true)); }
  gun([id, saved]) { const w = build(id, saved); return { id, w, mag: w.mag, reserve: w.start }; }
  add(id, name, team, bot, mine = false, n = ++this.count) {
    const p = { n, id, name, remote: !bot && !mine, src: {}, buf: [], life: 0, low: 0, slot: 0, pitch: 0, respawn: 0, guns: [], team, bot, kills: 0, deaths: 0, score: 0, vel: V(), hp: HEALTH, armor: 0, kits: 0, frag: 0, smoke: 0, heal: 0, yaw: 0, alive: false, cap: this.world.capsule(this.world.spawns[team][0]), seenUntil: 0, hurtAt: -9, shield: 0 };
    if (mine) { this.me = p; this.prepareMe(); }
    else { const id = pick(['shaham', 'shaham', 'tzira']); p.guns = [this.gun([id])]; p.body = new Soldier(team === this.team ? 0x2f8fe0 : 0xe0341c, weaponModel(id, null, true), { team: p.team, seed: p.n }); p.body.group.visible = false; this.root.add(p.body.group); }
    this.players.push(p); return p;
  }
  // lean: -1 (left) to 1 (right)
  eye(p, lean = p.lean || 0) { const e = p.cap.end.clone(); e.y += .17 - (p.low || 0) * .55 - (p.stepUp || 0) - Math.abs(lean) * .06; if (lean) { e.x += Math.cos(p.yaw) * lean * cover.OUT; e.z -= Math.sin(p.yaw) * lean * cover.OUT; } return e; }
  feet(p) { return V(p.cap.start.x, p.cap.start.y - .35, p.cap.start.z); }
  floorAt(pos, last) { const h = this.world.ray(pos.clone().add(V(0, .25, 0)), V(0, -1, 0), 12); return h ? h.position.y : last ?? pos.y - 1.2; }
  spawn(p) {
    const list = this.world.spawns[p.team], foes = this.players.filter(q => q.alive && q.team !== p.team);
    const best = [...list].sort(() => Math.random() - .5).sort((x, y) => Math.min(99, ...foes.map(f => f.cap.start.distanceTo(y))) - Math.min(99, ...foes.map(f => f.cap.start.distanceTo(x))));
    const free = best.find(s => !this.players.some(q => q !== p && q.alive && q.cap.start.distanceTo(s) < 1.2)) ?? best[0];
    const c = this.world.bounds.getCenter(V()).sub(free), mine = settings.builds, guns = p.bot ? p.guns.map(g => [g.id, g.w.picks]) : p.remote ? p.load : [settings.primary, settings.secondary].map(id => [id, build(id, mine[id]).picks]);
    this.place(p, free, Math.atan2(-c.x, -c.z), guns, p.life + 1); this.net?.all({ t: 'spawn', n: p.n, at: [...vec(free), p.yaw], g: guns, life: p.life });
  }
  // Start a life
  place(p, at, yaw, guns, life) {
    p.cap = this.world.capsule(at); p.life = life; p.buf = []; p.lean = 0; p.eager = p.falling = false; p.slot = 0; p.guns = guns.map(this.gun); p.vel.set(0, 0, 0); p.hp = HEALTH; p.armor = 0; p.kits = p.bot ? 1 : KITS; p.frag = p.smoke = 1; p.heal = 0; p.boss = null; p.alive = true; p.killer = null; p.hurtAt = -9; p.shield = this.now + 1.2; p.ground = true; p.yaw = yaw; if (p.body) p.body.group.visible = true;
    if (p.bot) this.bots.reset(p); this.hold(p); if (!p.bot) p.streak = 0;
    if (p === this.me) { p.pitch = 0; p.streak = 0; p.low = p.slide = p.climb = p.stepUp = p.block = p.tired = p.fear = p.pushUp = p.pushSide = p.pace = 0; p.lungs = 1; p.mantle = p.cover = p.arm = null; this.squad = { kind: '', men: [] }; this.watching = null; this.equip(0, true); }
  }
  // Weapon for the next life. Also saved as the player's loadout.
  choose(id) { if (this.me.alive || !PRIMARY.includes(id) || id === settings.primary) return; set('primary', id); play('swap'); }
  equip(slot, now) { const m = this.me, g = m.guns[slot]; m.slot = slot; m.reload = 0; m.rackTo = 0; m.cycleAt = 0; m.lastShot = -9; m.swap = now ? LIFT : SWAP; m.climb = 0; m.fireBuf = 0; m.heal = 0; m.arm = null; play('swap'); this.vm.equip(g.id, g.w.picks, now); }
  // Pump once after loading an empty shotgun
  rack(m) { if (!m.reloadEmpty || !m.guns[m.slot].w.shell) return; m.reloadEmpty = false; m.rackTo = this.now + .5; m.cycleAt = this.now + .2; }
  eject(w) { const cam = this.world.camera, right = V(1, 0, 0).applyQuaternion(cam.quaternion), at = this.vm.port(); this.fx.casing(at, right.multiplyScalar(1.5 + Math.random()).add(V(Math.random() - .5, 1.6 + Math.random() * .8, Math.random() - .5)).add(this.me.vel), this.me.cap.start.y - .34, w.shell ? 0xb02a20 : 0xe0b050, w.shell ? 2.1 : w.slot === 2 ? .8 : 1); }
  size(id) { return WEAPONS[id].mag; }
  move(p, wish, speed, dt, jump) {
    const k = p.slide > 0 ? 1.6 : p.ground ? p.bot ? 13 : wish.lengthSq() > .01 ? 13 : 15 : 2.2; // a person needs a moment to start, stop and turn around
    p.vel.x += (wish.x * speed - p.vel.x) * (1 - Math.exp(-k * dt)); p.vel.z += (wish.z * speed - p.vel.z) * (1 - Math.exp(-k * dt));
    p.coyote = p.ground ? .1 : (p.coyote ?? 0) - dt;
    if (jump && p.coyote > 0) { p.vel.y = p.bot ? 6.9 : this.now - (p.landed ?? -9) < .45 ? 5.2 : 6.3; /* no strength for a full jump right after landing */ p.ground = false; p.coyote = 0; p.jumped = true; }
    const fall = p.vel.y, was = p.ground, y0 = p.cap.start.y; p.vel.y -= 20 * dt; let ground = false, wall = null;
    const n = p.bot ? 1 : Math.max(2, Math.ceil(p.vel.length() * dt / .1));
    for (let i = 0; i < n; i++) {
      p.cap.translate(p.vel.clone().multiplyScalar(dt / n));
      const r = this.world.octree.capsuleIntersect(p.cap);
      if (!r) continue;
      if (r.normal.y > .5) { ground = true; p.vel.y = Math.max(p.vel.y, -1); } else { wall = r.normal.clone(); p.vel.addScaledVector(r.normal, -Math.min(0, r.normal.dot(p.vel))); }
      p.cap.translate(r.normal.multiplyScalar(r.depth));
    }
    // Walk up low steps instead of stopping dead
    if (wall && was && wish.lengthSq() > .1 && -wall.dot(wish) > .3) {
      const l = Math.hypot(wall.x, wall.z) || 1, ix = -wall.x / l, iz = -wall.z / l, h = this.world.ray(p.cap.start.clone().add(V(ix * .38, .42, iz * .38)), V(0, -1, 0), .82), rise = h ? h.position.y - (p.cap.start.y - .35) : 0;
      if (h && rise > .03 && rise < .42) { const probe = p.cap.clone(); probe.translate(V(ix * .1, rise + .02, iz * .1)); if (!this.world.octree.capsuleIntersect(probe)) { p.cap.copy(probe); ground = true; p.vel.y = 0; if (!p.bot) p.stepUp = Math.min(.42, p.stepUp + rise); } }
    }
    if (!ground && was && !p.jumped && p.vel.y <= 0) { const h = this.world.ray(p.cap.start.clone(), V(0, -1, 0), .75); if (h) { const d = p.cap.start.y - .35 - h.position.y; if (d > 0 && d < .38) { p.cap.translate(V(0, -d + .005, 0)); const hit = this.world.octree.capsuleIntersect(p.cap); if (hit) p.cap.translate(hit.normal.multiplyScalar(hit.depth)); ground = true; p.vel.y = -1; if (!p.bot) p.stepUp -= d; } } } // stay glued to ramps and stairs
    if (ground) { if (!was && !p.bot && fall < -4) { p.dip = Math.min(1, -fall / 11); p.landed = this.now; play('step', 1.4); if (fall < -6.5) { p.vel.x *= .55; p.vel.z *= .55; } } p.jumped = false; }
    p.ground = ground; p.wall = wall;
    if (p.cap.start.y < this.world.bounds.min.y - 15) this.hurt(p, 999, null, 'body');
  }
  // Climb a ledge between knee and head height when jumping into it.
  tryMantle(m, fwd) {
    const c = m.cap.start, up = this.world.ray(c.clone().add(V(0, 1.6, 0)), fwd, .75), low = this.world.ray(c.clone(), fwd, .85) || this.world.ray(c.clone().add(V(0, .5, 0)), fwd, .85); if (up || !low) return false;
    const o = c.clone().addScaledVector(fwd, low.distance + .38); o.y += 1.65; const top = this.world.ray(o, V(0, -1, 0), 1.75); if (!top) return false;
    const rise = top.position.y - (c.y - .35); if (rise < .45 || rise > 1.75) return false; const to = this.world.capsule(top.position.clone().add(V(0, .03, 0))); if (this.world.octree.capsuleIntersect(to)) return false;
    m.mantle = { from: c.clone(), to: to.start.clone(), t: 0, time: .22 + rise * .14 }; m.slide = 0; play('step', 1.2); return true;
  }
  update(dt, input) {
    if (this.phase === 'ended') return;
    this.now += dt;
    if (this.phase === 'countdown' && !this.client) { this.countdown -= dt; if (this.countdown <= 0) { this.phase = 'live'; emit('start'); } }
    const live = this.phase === 'live';
    if (live && !this.client && !this.pause) this.time = Math.max(0, this.time - dt);
    this.updateMe(dt, input, live);
    for (const p of this.players) {
      if (!p.alive) { p.respawn -= dt; if (p.body?.rag) { p.body.fall(dt); p.body.detail(p.body.drop.pos.distanceTo(this.world.camera.position)); } if (!this.client && !this.mode.rounds && (p.respawn <= 0 || (p.eager && CHOOSE - p.respawn > EARLY))) this.spawn(p); }
      else if (p.body && (this.client || p.remote)) { net.puppet(this, p, dt); if (p.remote && !this.client) this.heard(p, dt); }
      else if (p.bot && live) this.bots.update(p, dt);
      if (p.alive && !this.client && this.now - p.hurtAt > REST) p.hp = Math.max(p.hp, Math.min(Math.ceil(p.hp / PART) * PART, p.hp + MEND * dt)); // the broken part heals, a lost one needs a bandage
      if (p.body && p.alive) this.poseBot(p, dt);
    }
    if (live && !this.client) this.updateFlags(dt);
    if (live && !this.client && this.mode.rounds) this.roundStep(dt); if (this.phase === 'ended') return;
    this.drops.update(dt); this.gear.update(dt);
    this.fx.update(dt, this.world.camera);
    const cam = this.world.camera; cam.updateMatrixWorld(); this.frustum ??= new THREE.Frustum(); this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); for (const p of this.players) if (p.body) p.body.cull(this.frustum, this.root, this.world, dt); this.world.people = this.players.filter(p => p.body).map(p => p.body);
    if (this.net && this.now > this.tagAt) { this.tagAt = this.now + .1; for (const p of this.players) p.tag = !p.bot && p !== this.me && p.alive && (p.team === this.me.team || (this.eye(p).distanceTo(cam.position) < 70 && this.seen(cam.position, this.eye(p)))); } // an enemy's name shows only while he is in plain view
    if (live && !this.client && !this.mode.rounds && (this.time <= 0 || this.scores.a >= this.mode.limit || this.scores.b >= this.mode.limit)) {
      this.finish(this.scores.a === this.scores.b ? null : this.scores.a > this.scores.b ? 'a' : 'b');
    }
  }
  // In view: no wall between, and no smoke
  seen(a, b) { return this.world.clear(a, b) && !this.gear.blocked(a, b); }
  // --- rounds: no way back into the fight until the next one ---
  roundStep(dt) {
    if (this.pause > 0) { this.pause -= dt; const { a, b } = this.scores, top = Math.max(a, b) >= this.mode.limit; if (top && this.pause < 1.8) this.finish(a > b ? 'a' : 'b'); else if (this.pause <= 0) this.nextRound(); return; }
    if (this.time <= this.mode.point) this.openPoint(); const n = this.left; if (n.a && n.b && this.time > 0) return; const hp = t => this.players.reduce((s, p) => s + (p.alive && p.team === t ? p.hp : 0), 0), d = n.a - n.b || hp('a') - hp('b'), w = !n.a && !n.b ? null : d > 0 ? 'a' : d < 0 ? 'b' : null; this.endRound(w);
  }
  endRound(w) {
    if (w) this.scores[w]++; this.pause = 4.5; this.net?.all({ t: 'round', w }); this.roundOver(w);
  }
  get left() { const n = { a: 0, b: 0 }; for (const p of this.players) if (p.alive) n[p.team]++; return n; }
  roundOver(w) { this.rested = true; emit('round', { winner: w }); if (w) for (const p of this.players) if (p.alive && p.team === w) p.score += 50; }
  nextRound() { this.round++; this.net?.all({ t: 'fresh', n: this.round, T: this.now }); this.fresh(); this.bots.calm(); for (const p of this.players) p.alive = false; for (const p of this.players) this.spawn(p); }
  fresh() { for (const f of this.flags) f.ring.removeFromParent(); this.flags = []; this.phase = 'countdown'; this.countdown = 3; this.time = this.mode.time; this.pause = 0; this.rested = false; this.scanUntil = 0; this.gear.clear(); this.drops.list = []; this.drops.rev++; this.drops.drawn = 1; emit('fresh', { round: this.round }); }
  finish(winner) { if (this.phase === 'ended') return; if (!this.client) this.net?.all({ t: 'board', l: this.players.map(p => [p.n, p.kills, p.deaths, p.score]) }), this.net?.all({ t: 'end', winner }); this.phase = 'ended'; emit('end', { winner }); }
  // Footsteps of a guest, for the bots
  heard(p, dt) { const v = Math.hypot(p.vel.x, p.vel.z); if (!p.ground || p.low > .5 || v < 2) return; p.stride = (p.stride ?? 0) + v * dt; if (p.stride > 1.8) { p.stride = 0; this.bots.noise(p, v > 6 ? 13 : 6); } }
  updateMe(dt, input, live) {
    const m = this.me, cam = this.world.camera;
    if (!m.alive) {
      m.ads = 0; this.vm.hide();
      cam.position.y = Math.max(cam.position.y - dt * 2.2, m.cap.start.y - .05); cam.rotation.z = lerp(cam.rotation.z, .5, Math.min(1, dt * 5));
      if (this.mode.rounds && m.respawn < CHOOSE - 2.2 && this.watch(m, cam, dt, input)) { /* looking over a teammate's shoulder until the next round */ }
      else if (m.killer?.alive) { const d = this.eye(m.killer).sub(cam.position), y = Math.atan2(-d.x, -d.z), k = Math.min(1, dt * 6); m.yaw += Math.atan2(Math.sin(y - m.yaw), Math.cos(y - m.yaw)) * k; m.pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - m.pitch) * k; cam.rotation.set(m.pitch, m.yaw, cam.rotation.z); }
      const dead = CHOOSE - m.respawn; if (dead <= .35) for (let i = 1; i < 6; i++) input.used('Digit' + i); else { // keys pressed in the fight do not choose a weapon
        PRIMARY.forEach((id, i) => { if (input.hit('Digit' + (i + 1))) this.choose(id); });
        const turn = (input.hit('WheelDown') ? 1 : 0) - (input.hit('WheelUp') ? 1 : 0); if (turn) this.choose(PRIMARY[(PRIMARY.indexOf(settings.primary) + turn + PRIMARY.length) % PRIMARY.length]);
        if (dead > EARLY && !this.mode.rounds && input.hit('Space')) { if (this.client) this.net.send({ t: 'deploy' }); else m.respawn = 0; }
      }
      input.dx = input.dy = 0; return;
    }
    const g = m.guns[m.slot], w = g.w, turn = .0021 * settings.sens * lerp(1, w.zoom, m.ads);
    const look = clamp(-input.dy * turn, -1, 1); m.yaw -= input.dx * turn; m.pitch = clamp(m.pitch + look, -1.5, 1.5); if (look < 0) m.climb = Math.max(0, m.climb + look); // pulling down counts as recoil control
    this.vm.look(input.dx, input.dy, dt); input.dx = input.dy = 0;
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), fwd = dirOf(m.yaw);
    const wish = V(-Math.sin(m.yaw) * f + Math.cos(m.yaw) * s, 0, -Math.cos(m.yaw) * f - Math.sin(m.yaw) * s); if (wish.lengthSq() > 1) wish.normalize();
    const crouch = input.down('KeyC'), tapC = input.want('KeyC', 220); m.slideWait -= dt; m.jumpBuf = input.hit('Space') ? .13 : m.jumpBuf - dt; m.fireBuf = input.hit('Fire') ? .24 : m.fireBuf - dt;
    if (this.phase !== 'ended') this.useGear(m, input, live, dt, f);
    const busy = m.heal > 0 || !!m.arm, sprinting = input.down('ShiftLeft') && f > 0 && !input.aim && !input.fire && m.fireBuf <= 0 && !m.mantle && !busy, ground = Math.hypot(m.vel.x, m.vel.z), aim = input.aim && !busy, tapV = input.want('KeyV', 220) && (m.cover || m.ground);
    // --- hugging a wall and leaning ---
    if (!live || sprinting || m.slide > 0 || m.mantle || m.jumpBuf > 0 || !m.ground && m.cover && this.now - m.cover.t > .3) m.cover = null;
    else if (tapV) { if (m.cover) { m.cover = null; input.used('KeyV'); } else { const w = cover.near(this.world, m.cap, fwd); if (w && m.ground) { input.used('KeyV'); m.cover = { n: w.n, t: this.now }; play('step', .8); m.joltV += 1.2; this.hugs = (this.hugs ?? 0) + 1; } } }
    const hug = m.cover ? cover.hold(this.world, m, wish, fwd, aim && !m.reload && !m.swap, dt) : null; if (!hug) m.cover = null; if (this.now > (m.hintAt ?? 0)) { m.hintAt = this.now + .2; m.hint = (this.hugs ?? 0) > 3 ? '' : m.cover ? 'cover' : m.ground && ground < 3.5 && !aim && cover.near(this.world, m.cap, fwd)?.d < .6 ? 'wall' : ''; }
    const tilt = sprinting || m.slide > 0 || m.mantle || !m.ground ? 0 : (input.down('KeyE') ? 1 : 0) - (input.down('KeyQ') ? 1 : 0) || hug?.lean || 0; m.lean += (cover.room(this.world, this.eye(m, 0), m.yaw, tilt) - m.lean) * (1 - Math.exp(-13 * dt)); if (Math.abs(m.lean) < .004) m.lean = 0;
    m.pace = clamp(m.pace + (sprinting ? dt / .28 : -dt / .2), 0, 1); m.tired = clamp(m.tired + (m.sprint ? dt / 9 : -dt / 5), 0, 1); m.fear *= Math.exp(-1.6 * dt);
    if (live && tapC && m.ground && ground > 5.6 && m.slideWait <= 0 && m.slide <= 0) { input.used('KeyC'); const d = m.vel.clone().setY(0).normalize(); m.vel.x = d.x * 9.6; m.vel.z = d.z * 9.6; m.slide = .62; m.slideDir = d; m.slideWait = 1; play('slide'); }
    m.slide = m.ground ? m.slide - dt : Math.min(m.slide, .1); m.sprint = sprinting && !crouch && m.slide <= 0; m.sprintOut = m.sprint ? .09 : Math.max(0, m.sprintOut - dt);
    const low = m.slide > 0 ? 1 : hug?.rise ? 0 : crouch || hug?.low ? .85 : 0, head = low < m.low && this.world.ray(m.cap.end.clone(), V(0, 1, 0), .4); if (!head) m.low += (low - m.low) * (1 - Math.exp(-14 * dt));
    if (m.mantle) {
      const a = m.mantle; a.t = Math.min(1, a.t + dt / a.time); const up = Math.min(1, a.t * 1.6), on = clamp((a.t - .35) / .65, 0, 1), to = V(lerp(a.from.x, a.to.x, on), lerp(a.from.y, a.to.y, up * (2 - up)), lerp(a.from.z, a.to.z, on)); m.cap.translate(to.sub(m.cap.start)); m.vel.set(fwd.x * 3, 0, fwd.z * 3);
      if (a.t >= 1) { m.mantle = null; m.ground = true; }
    } else if (!(live && f > 0 && (m.jumpBuf > 0 || (!m.ground && input.down('Space'))) && this.tryMantle(m, fwd))) {
      const jump = live && m.jumpBuf > 0 && m.coyote > 0; if (jump) { m.jumpBuf = 0; m.slide = 0; }
      if (m.slide > 0) this.move(m, m.slideDir, 5.2, dt, false); else this.move(m, !live ? V() : hug ? hug.go : wish, hug ? 2.9 : (m.sprint ? lerp(5, 7.5, m.pace) : crouch ? 2.7 : 5) * (f < 0 ? .82 : f ? 1 : .92) * w.move * lerp(1, .62, m.ads) * (1 - Math.abs(m.lean) * .35) * (m.heal ? .55 : 1), dt, jump);
    }
    if (!m.alive) return;
    m.stepUp *= Math.exp(-13 * dt); m.dip *= Math.exp(-9 * dt);
    const speed = Math.hypot(m.vel.x, m.vel.z), before = Math.floor(m.stride); if (m.ground && m.slide <= 0) m.stride += speed * dt / (m.sprint ? 1.9 : 1.55); if (Math.floor(m.stride) !== before) { play('step', (m.sprint ? .5 : .3) * (1 - m.low * .7)); if (m.low < .5 && !m.cover) this.bots.noise(m, m.sprint ? 13 : 6); }
    // the weapon does not fit through a wall: close to one it is pulled back and up, and cannot be aimed
    const view = dirOf(m.yaw, m.pitch), reach = w.slot === 2 ? .62 : .82, front = this.world.ray(this.eye(m), view, reach); m.block = lerp(m.block, front ? clamp((reach - front.distance) / .36, 0, 1) : 0, 1 - Math.exp(-13 * dt));
    const canAim = aim && !m.reload && !m.mantle && !m.swap && m.block < .45; m.ads = clamp(m.ads + (canAim ? dt / (w.adsTime ?? .2) : -dt / .15), 0, 1); const ads = m.ads * m.ads * (3 - 2 * m.ads);
    m.swap = Math.max(0, m.swap - dt);
    if (m.cycleAt && this.now >= m.cycleAt) { m.cycleAt = 0; play('swap', 1.3); setTimeout(() => play('swap', 1.1), 190); if (m.lastShot > 0 && this.now - m.lastShot < 1.2) this.eject(w); }
    if (m.reload > 0) {
      const was = 1 - m.reload / m.reloadTime; m.reload -= dt; const t = 1 - m.reload / m.reloadTime; for (const c of w.shell ? CUES.shell : m.reloadEmpty ? CUES.empty : CUES.mag) if (was < c && t >= c) play('swap', 1.5);
      if (m.reload <= 0) { const n = Math.min(w.shell ? 1 : w.mag + (g.mag ? 1 : 0) - g.mag, g.reserve); g.mag += n; /* one round stays in the chamber */ g.reserve -= n; m.reload = 0; if (w.shell) { if (g.mag < w.mag && g.reserve) m.reload = m.reloadTime; else this.rack(m); } }
    }
    if (input.want('Digit1') && !m.swap) { input.used('Digit1'); if (m.slot !== 0) return this.equip(0); }
    if (input.want('Digit2') && !m.swap) { input.used('Digit2'); if (m.slot !== 1) return this.equip(1); }
    if (input.hit('KeyF')) this.vm.inspect = 0;
    if (input.want('KeyR') || (!g.mag && !m.reload && g.reserve && this.now - m.lastShot > (w.shell ? .7 : .25))) if (!m.reload && !m.swap && !busy && g.mag < w.mag && g.reserve) { input.used('KeyR'); m.reload = m.reloadTime = w.shell ?? w.reload; m.reloadEmpty = !g.mag; }
    for (const st of STREAKS) if (live && input.hit('Digit' + st.key)) this.useStreak(st.id);
    // Recoil settles back to where the player was aiming
    if (this.now - m.lastShot > .09) { const d = Math.min(m.climb, (m.climb * 9 + .05) * dt); m.climb -= d; m.pitch -= d; m.burst = Math.max(0, m.burst - dt * 14); }
    // the kick arrives as a fast push over a few frames, not as a jump
    const push = 1 - Math.exp(-32 * dt), pu = m.pushUp * push, ps = m.pushSide * push; m.pushUp -= pu; m.pushSide -= ps; m.pitch = Math.min(1.5, m.pitch + pu); m.climb += pu * .8; m.yaw += ps;
    // breathing moves the sights; Shift while aiming holds the breath
    const braced = m.cover && hug?.busy ? .4 : 1, still = ads > .6 && input.down('ShiftLeft') && m.lungs > 0 && !m.gasp; m.lungs = clamp(m.lungs + (still ? -dt / 3.5 : dt / 4), 0, 1); if (!m.lungs) m.gasp = true; else if (m.lungs > .5) m.gasp = false;
    const amp = ads * (w.optic === 'full' ? .0034 : w.optic === 'mid' ? .002 : .0014) * (1 + speed * .22 + m.tired * 1.6 + m.fear * 2 + (m.gasp ? .9 : 0)) * (1 - m.low * .35) * braced * (still ? .1 : 1), T = this.now, ek = 1 - Math.exp(-8 * dt); m.sx += ((Math.sin(T * 1.13) + Math.sin(T * 2.41 + 1) * .5) * amp - m.sx) * ek; m.sy += ((Math.sin(T * 1.72 + 2) + Math.sin(T * 3.3) * .3) * amp - m.sy) * ek; m.braced = braced;
    m.bloom = Math.max(0, m.bloom - dt * 5); m.recoil = lerp(m.recoil, 0, 1 - Math.exp(-15 * dt));
    m.spread = (1 + m.fear * .5) * (.6 + .4 * braced) * lerp(w.spread * (.75 + speed * .09 + (m.ground ? 0 : .9) - m.low * .25), w.adsSpread * (m.ground ? .35 + speed * .22 : 4), ads) + m.bloom * w.spread * .28 * (1 - ads);
    const trigger = w.auto ? input.fire || m.fireBuf > 0 : m.fireBuf > 0; m.nextShot = Math.max(m.nextShot, this.now - dt);
    while (trigger && live && !busy && this.now - m.tossed > .4 && !m.swap && !m.mantle && m.sprintOut <= 0 && this.now >= m.nextShot && this.now >= m.rackTo) {
      if (m.reload) { if (!g.mag) break; m.reload = 0; this.rack(m); if (m.rackTo > this.now) break; }                       // firing cancels a reload
      m.nextShot += 60 / w.rpm; m.fireBuf = 0;
      if (!g.mag) { play('empty'); m.nextShot = this.now + .25; break; }
      this.fire(m, g, w, ads);
      if (!w.auto) break;
    }
    // camera + first-person weapon
    const eye = this.eye(m); eye.y -= m.dip * .13; const shake = settings.shake, on = m.ground && m.slide <= 0 ? Math.min(1.1, speed / 7) : 0, ph = m.stride * Math.PI; m.walk = lerp(m.walk, on * shake * (1 - ads * .8), 1 - Math.exp(-8 * dt));
    for (let left = dt; left > 0; left -= .016) { const h = Math.min(.016, left); m.joltV += (-320 * m.jolt - 20 * m.joltV) * h; m.jolt += m.joltV * h; }
    m.roll = lerp(m.roll, -s * .018 * (1 - ads) + (m.slide > 0 ? .06 : 0), Math.min(1, dt * 9)); eye.y += Math.cos(ph * 2) * .017 * m.walk; cam.position.copy(eye).addScaledVector(cover.rightOf(m.yaw), Math.sin(ph) * .014 * m.walk);
    cam.rotation.set(m.pitch + m.sy, m.yaw + m.sx, m.roll - m.lean * .17 + Math.sin(ph) * .0045 * m.walk + m.jolt * shake);
    const fov = settings.fov * lerp(1, w.zoom, ads) + (m.slide > 0 ? 8 : m.sprint ? 5 : 0); if (Math.abs(cam.fov - fov) > .02) { cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-20 * dt)); cam.updateProjectionMatrix(); }
    this.vm.update(dt, m, g, w, { ads, speed, side: s, now: this.now, block: m.block, lean: m.lean });
    m.haze = this.gear.inside(cam.position);
  }
  // Bandage, grenades and commands to bots
  useGear(m, input, live, dt, f) {
    const tapH = input.want('KeyH') && (m.heal > 0 || !m.swap && !m.arm), cancel = input.fire || m.fireBuf > 0 || m.mantle || (input.down('ShiftLeft') && f > 0) || m.slide > 0;
    if (m.heal > 0) { if (cancel || tapH || !live) { m.heal = 0; input.used('KeyH'); } else { const was = m.heal; m.heal -= dt; if (Math.floor(was / .55) !== Math.floor(m.heal / .55)) play('step', .5); if (m.heal <= 0) { m.heal = 0; m.kits--; m.hp = HEALTH; play('reload', .7); if (this.client) this.net.send({ t: 'heal' }); } } }
    else if (tapH && live && m.kits > 0 && m.hp < HEALTH - 1 && !cancel) { input.used('KeyH'); m.heal = HEAL; m.reload = 0; play('swap'); }
    for (const kind in NADES) { const { key } = NADES[kind]; if (!input.down(key) && !input.want(key)) { if (m.armLock === key) m.armLock = null; } else if (!m.arm && live && m[kind] > 0 && !m.swap && !m.mantle && m.armLock !== key && !input.aim) { input.used(key); m.arm = kind; m.armAt = this.now; m.heal = m.reload = 0; play('swap'); } }
    if (m.arm) {
      const { key, fuse } = NADES[m.arm], dir = dirOf(m.yaw, Math.min(1.45, m.pitch + .13)), from = this.eye(m), out = this.world.ray(from, dir, .45) ? .05 : .35, at = from.addScaledVector(dir, out), v = dir.multiplyScalar(SPEED).addScaledVector(m.vel, .5);
      if (input.aim || !live) { m.arm = null; m.armLock = key; this.gear.aim(null); } // the right mouse button puts it back
      else if (input.down(key) || this.now - m.armAt < .16) this.gear.aim(at, v, fuse);
      else { this.gear.aim(null); this.gear.toss(m, m.arm, at, v); this.bots.noise(m, 8); m.threw = m.arm; m.arm = null; m.tossed = this.now; m.joltV += .6; }
    } else if (this.gear.dots.visible) this.gear.aim(null);
    if (live && input.hit('KeyZ')) this.command(m, this.squad.kind === 'follow' && this.men().length ? 'free' : 'follow');
    if (live && input.hit('KeyX')) { const e = this.eye(m), d = dirOf(m.yaw, m.pitch), h = this.world.ray(e, d, 90); if (h) this.command(m, 'go', h.position.addScaledVector(d, -.4)); }
    const showGoal = this.squad.kind === 'go' && this.men().length > 0; this.gear.goal.visible = showGoal; if (showGoal) this.gear.goal.position.copy(this.squad.pos);
  }
  men() { return this.squad.men.map(([n, life]) => this.players.find(p => p.n === n && p.alive && p.life === life)).filter(Boolean); }
  command(m, kind, pos) { if (this.client) this.net.send({ t: 'order', k: kind, at: pos && vec(pos) }); else this.bots.command(m, kind, pos); }
  // The answer to a command: who listens
  obeyed(kind, men, pos) { this.squad = { kind: kind === 'free' ? '' : kind, men, pos }; play(men.length ? 'ready' : 'empty', .7); emit('squad', { kind, n: men.length }); }
  // Fallen in a round: behind a living teammate. A click moves to the next one.
  watch(m, cam, dt, input) {
    const mates = this.players.filter(p => p !== m && p.alive && p.team === m.team && p.body); if (!mates.length) { this.watching = null; return false; } if (!this.watching?.alive || input.hit('Fire') || input.hit('Space')) { const i = mates.indexOf(this.watching); this.watching = mates[(i + 1) % mates.length]; this.watchYaw = this.watching.yaw; }
    const p = this.watching, k = 1 - Math.exp(-7 * dt); this.watchYaw += Math.atan2(Math.sin(p.yaw - this.watchYaw), Math.cos(p.yaw - this.watchYaw)) * k; const pitch = (p.pitch || 0) * .5 - .08, back = dirOf(this.watchYaw, pitch).multiplyScalar(-2.3).addScaledVector(cover.rightOf(this.watchYaw), .55).add(V(0, .3, 0)), from = this.eye(p, 0), l = back.length(), h = this.world.ray(from, back, l + .25);
    cam.position.copy(from).addScaledVector(back.divideScalar(l), h ? Math.max(.1, h.distance - .25) : l); cam.rotation.set(pitch, this.watchYaw, 0); return true;
  }
  fire(m, g, w, ads) {
    g.mag--; m.lastShot = this.now; m.seenUntil = this.now + 1.5; m.shield = 0; this.bots.noise(m, w.noise); play(w.pellets > 1 || w.dmg > 60 ? 'heavy' : 'shot', w.quiet ? .3 : 1); if (w.shell || w.dmg > 60) m.cycleAt = this.now + (w.shell ? .3 : .55);
    this.world.camera.updateMatrixWorld(true); const from = this.eye(m), tip = this.barrel(from, this.vm.muzzle()); if (w.auto || w.slot === 2) this.eject(w); const marks = []; this.claims = [];
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * m.spread, base = dirOf(m.yaw + m.sx, m.pitch + m.sy), right = cover.rightOf(m.yaw + m.sx), up = V().crossVectors(right, base), d = base.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      const h = this.shoot(m, from, d, w); if (i < 4) { this.fx.tracer(tip, h.point); marks.push(h.point); }
    }
    if (this.client) { this.net.send({ t: 'fire', s: m.slot, p: marks.flatMap(vec), h: this.claims }); this.claims = null; } else this.net?.fastAll(net.shotNews(m, marks, w));
    // Learnable pattern: climbs, then drifts side to side. The first shots are the most accurate.
    const k = (m.low > .5 ? .72 : 1) * (m.braced < 1 ? .68 : 1) * (m.ground ? 1 : 1.4) * (1 + m.fear * .25) * lerp(1, .8, ads) * (w.auto ? Math.min(1, .55 + m.burst * .09) : 1), n = m.burst++, up = w.recoil * k * (n ? 1 : 1.15); m.pushUp += up; m.pushSide += w.recoil * k * (Math.sin(n * .75) * .55 + (Math.random() - .5) * .25);
    m.bloom = Math.min(3, m.bloom + .6); m.recoil = 1; m.shots++; const hard = clamp(w.recoil * 40, .3, 2); m.joltV += (Math.random() < .5 ? -1 : 1) * (.1 + Math.random() * .12) * hard * (1 - ads * .4); if (!w.quiet && (m.burst > 4 || hard > 1.5)) this.fx.smoke(tip, dirOf(m.yaw, m.pitch)); this.vm.shot(hard, ads);
  }
  // Where the shot appears to leave the gun: never on the far side of a wall the barrel pokes through.
  barrel(from, tip) { const d = tip.clone().sub(from), l = d.length(), h = this.world.ray(from, d.normalize(), l); return h ? from.clone().addScaledVector(d, Math.max(0, h.distance - .06)) : tip; }
  // Hitscan against the pose on screen. Returns { dist, point }.
  shoot(by, from, dir, w) {
    const wall = this.world.ray(from, dir, 400); let dist = wall ? wall.distance : 400, hit = null, zone = null;
    for (const p of this.players) {
      if (!p.alive || p.team === by.team) continue;
      const c = p.cap.start.clone().add(V(0, .55, 0)).sub(from), along = c.dot(dir); if (along < -1.5 || c.lengthSq() - along * along > 2.2) continue; // far from the line of fire
      const e = p.body ? null : this.eye(p), zones = p.body ? p.body.zones : [{ zone: 'head', a: e, b: e.clone().add(V(0, .04, 0)), r: .13 }, { zone: 'body', a: p.cap.start, b: e.clone().add(V(0, -.36, 0)), r: .24 }];
      const pad = by === this.me ? .012 + Math.min(.03, along * .0006) : 0;    // slight forgiveness for the player, grows with range
      for (const z of zones) { const t = rayCapsule(from, dir, z.a, z.b, z.r + (z.zone === 'head' ? pad * .5 : pad)); if (t < dist && this.world.clear(p.cap.start.clone().add(V(0, .6, 0)), from.clone().addScaledVector(dir, t))) { dist = t; hit = p; zone = z.zone; } } // a hand poking through a wall cannot be hit
    }
    const point = from.clone().addScaledVector(dir, dist);
    if (hit) { this.fx.body(point, dir); if (this.client) net.claim(this, hit, zone); else this.hurt(hit, this.damage(w, zone, dist), by, zone, w.name, dir, point); }
    else if (wall) this.fx.impact(point, wall.triangle.getNormal(V()), dir, by === this.me || point.distanceTo(this.me.cap.start) < 14);
    return { dist, point };
  }
  damage(w, zone, dist) { return w.dmg * (zone === 'head' ? w.head : zone === 'limb' ? .85 : zone === 'chest' ? 1.05 : 1) * clamp(1.25 - dist / w.range * .6, .4, 1); }
  hurt(p, dmg, by, zone, weapon = '', dir = V(0, 0, 0), at = null) {
    if (!p.alive) return; if (this.client) { if (p === this.me && !p.falling) { p.falling = true; this.net.send({ t: 'fall' }); } return; } // only the host takes health
    const head = zone === 'head';
    if (by && this.now < p.shield) { if (by === this.me) emit('hit', { blocked: true }); return; }
    const soak = Math.min(p.armor, dmg * .6); p.armor -= soak; p.hp -= dmg - soak; p.hurtAt = this.now;
    if (by?.remote && weapon === 'רימון') this.net.to(by.id, { t: 'mark', kill: p.hp <= 0 });
    if (by === this.me && by) { emit('hit', { head, kill: p.hp <= 0 }); play(p.hp <= 0 ? 'kill' : head ? 'headshot' : 'hit'); }
    p.body?.hit(dir, head ? .5 : .28); if (p.bot && by && by !== p) this.bots.hurt(p, by);
    if (p === this.me) this.felt(by); else if (p.remote) this.net.to(p.id, { t: 'hurt', hp: Math.max(0, p.hp), a: p.armor, b: by?.n });
    if (p.hp <= 0) this.kill(p, by, weapon, head, dir, at, dmg);
  }
  felt(by) { const m = this.me; emit('damage', { from: by ? by.cap.start.clone() : null }); play('hurt'); if (by) { m.pushUp += .006; m.pushSide += (Math.random() - .5) * .012; m.joltV += (Math.random() < .5 ? -1 : 1) * .7; m.fear = Math.min(1, m.fear + .3); } }
  // A bullet passed close by: the hands shake for a moment
  missed() { const m = this.me; play('whiz'); m.fear = Math.min(1, m.fear + .22); m.joltV += (Math.random() - .5) * .5; }
  // Someone died. Runs at the host and, when his news arrives, at every guest.
  kill(p, by, weapon, head, dir, at, dmg) {
    if (!this.client) { this.net?.all({ t: 'kill', v: p.n, b: by?.n, w: weapon, h: head, d: vec(dir), at: at && vec(at), dm: Math.round(dmg) }); this.drops.add(p); }
    p.hp = 0; p.alive = false; p.eager = false; p.deaths++; p.respawn = p.bot ? RESPAWN : CHOOSE; p.killer = by; p.killedWith = weapon; this.bots.died(p);
    if (p.body) p.body.die(p.vel, dir.clone().multiplyScalar(clamp(dmg / 22, 1, 3.4)).add(V(0, .25, 0)), at, (q, l) => this.floorAt(q, l));
    if (by) {
      by.kills++; by.score += 100; if (this.modeId === 'tdm' && !this.client) this.scores[by.team]++;
      if (!by.bot) {
        const mine = by === this.me; if (mine) emit('points', { amount: head ? 125 : 100, text: head ? 'פגיעת ראש' : 'חיסול' }); if (head) by.score += 25;
        by.ready ??= []; by.streak = (by.streak ?? 0) + 1; const st = STREAKS.find(s => s.kills === by.streak);
        if (st && !by.ready.includes(st.id)) { by.ready.push(st.id); if (mine) { emit('streak', { id: st.id, name: st.name, key: st.key }); play('ready'); } }
      }
    }
    emit('kill', { by: by && { name: by.name, team: by.team, me: by === this.me }, victim: { name: p.name, team: p.team, me: p === this.me }, weapon, head });
  }
  poseBot(p, dt) {
    const dist = p.cap.start.distanceTo(this.world.camera.position), puppet = this.client || p.remote, w = p.guns[p.slot].w;
    if (!puppet) { p.engaged = !!p.foe || p.alert; p.sprint = !p.engaged && p.vel.length() > 5; p.loading = p.reload > 0 || p.heal > 0; }
    if (!puppet) p.low = lerp(p.low, p.crouching && Math.hypot(p.vel.x, p.vel.z) < 3 ? .8 : 0, 1 - Math.exp(-9 * dt)); const steps = p.body.steps;
    p.body.detail(dist * this.world.camera.fov / settings.fov); p.body.pose({ feet: this.feet(p), yaw: p.yaw, pitch: p.pitch, vel: p.vel, ground: p.ground, crouch: p.low, lean: p.lean, slide: p.sliding, engaged: p.engaged, sprint: p.sprint, toss: clamp((this.now - (p.tossedAt ?? -9)) / .5, 0, 1), reload: puppet ? (p.loading ? Math.min(.99, p.loadT / w.reload) : 0) : p.heal > 0 ? Math.min(.99, 1 - p.heal / HEAL) : p.reload > 0 ? 1 - p.reload / w.reload : 0, empty: !p.guns[p.slot].mag }, dt, dist);
    if (p.body.steps !== steps && dist < 22) play('step', (1 - dist / 22) * (p.team === this.me.team ? .3 : .9));
  }
  useStreak(id, m = this.me) {
    const i = m.ready?.indexOf(id) ?? -1; if (i < 0) return; m.ready.splice(i, 1); if (this.client) this.net.send({ t: 'streak', id });
    if (id === 'scan' && m === this.me) this.scanUntil = this.now + 20;
    if (id === 'vest') m.armor = 100;
    if (id === 'strike' && !this.client) this.players.filter(p => p.alive && p.team !== m.team && !this.world.ray(this.eye(p), V(0, 1, 0))).slice(0, 3)
      .forEach(p => { this.fx.tracer(this.eye(p).add(V(0, 60, 0)), this.eye(p), true); this.hurt(p, 200, m, 'body', 'הפגזה', V(0, 1, 0), p.cap.start.clone()); });
    if (m === this.me) emit('used', { id });
  }
  updateFlags(dt) {
    if (this.pause > 0) return;
    for (const f of this.flags) {
      const n = { a: 0, b: 0 }; for (const p of this.players) if (p.alive && Math.hypot(p.cap.start.x - f.pos.x, p.cap.start.z - f.pos.z) < 3 && Math.abs(p.cap.start.y - f.pos.y) < 2.5) n[p.team]++;
      const t = n.a && !n.b ? 'a' : n.b && !n.a ? 'b' : null; f.contested = !!(n.a && n.b);
      if (t && t !== f.owner) {
        if (f.by !== t) { f.by = t; f.progress = 0; }
        f.progress += dt / 5 * Math.min(2, n[t]);
        if (f.progress >= 1 && this.mode.rounds) { f.owner = t; this.paintFlag(f); for (const p of this.players) if (p.alive && p.team === t && p.cap.start.distanceTo(f.pos) < 3.5) p.score += 200; this.endRound(t); return; }
        if (f.progress >= 1) { f.owner = t; f.progress = 0; f.by = null; this.net?.all({ t: 'cap', id: f.id, team: t }); this.captured(f, t); }
      } else if (!t && !f.contested) f.progress = Math.max(0, f.progress - dt / 5);
      if (f.owner && !this.mode.rounds) this.scores[f.owner] = Math.min(this.mode.limit, this.scores[f.owner] + dt / 4);
    }
  }
  paintFlag(f) { f.ring.material.color.set(!f.owner ? 0xffffff : f.owner === this.team ? 0x58b8ff : 0xff5a3c); }
  captured(f, t) {
    this.paintFlag(f); emit('capture', { id: f.id, team: t });
    for (const p of this.players) if (p.alive && p.team === t && p.cap.start.distanceTo(f.pos) < 3.5) { p.score += 200; if (p === this.me) emit('points', { amount: 200, text: 'כיבוש נקודה' }); }
  }
  get snapshot() {
    const m = this.me, g = m.guns[m.slot], w = g.w;
    return {
      phase: this.phase, online: !!this.net, ping: this.client ? this.net.ping : 0, mode: this.modeId, modeName: this.mode.name, countdown: this.countdown, timeLeft: Math.max(0, this.time), scores: this.scores, limit: this.mode.limit, round: this.mode.rounds ? { n: this.round, left: this.left, over: !!this.rested } : null, squad: { kind: this.squad.kind, n: this.men().length },
      me: { team: m.team, pos: m.cap.start, yaw: m.yaw, hp: m.hp, hpMax: HEALTH, parts: HEALTH / PART, kits: m.kits, frag: m.frag, smoke: m.smoke, heal: m.heal > 0 ? 1 - m.heal / HEAL : 0, arm: m.arm, haze: m.alive ? m.haze : 0, watching: m.alive ? null : this.watching?.name, armor: m.armor, alive: m.alive, shielded: this.now < m.shield, respawnIn: m.respawn, choices: PRIMARY, choice: settings.primary, canDeploy: !m.alive && !this.mode.rounds && CHOOSE - m.respawn > EARLY, killer: m.killer?.name, killedWith: m.killedWith, ads: m.ads, lean: m.lean, hint: m.hint, spread: m.spread ?? 0, sprint: m.sprint, streak: m.streak, ready: m.ready,
        weapon: { id: g.id, name: w.name, mag: g.mag, magSize: w.mag, reserve: g.reserve, reload: m.reload ? (w.shell ? (g.mag + 1 - m.reload / m.reloadTime) / w.mag : 1 - m.reload / m.reloadTime) : 0, optic: w.optic } },
      drops: this.drops.list.map(k => k.pos),
      players: this.players.map(p => ({ id: p.id, name: p.name, team: p.team, me: p === m, bot: p.bot, tag: p.tag && p.alive, alive: p.alive, pos: p.cap.start, low: p.low, kills: p.kills, deaths: p.deaths, score: p.score, squad: p.alive && this.squad.men.some(q => q[0] === p.n && q[1] === p.life), onMap: p.team === m.team || this.now < p.seenUntil || this.now < this.scanUntil })),
      flags: this.flags.map(({ id, pos, owner, progress, by, contested }) => ({ id, pos, owner, progress, by, contested })),
    };
  }
  dispose() { this.world.people = []; this.world.scene.remove(this.root); this.vm.dispose(); this.world.camera.rotation.z = 0; this.world.camera.fov = settings.fov; this.world.camera.updateProjectionMatrix(); }
}
