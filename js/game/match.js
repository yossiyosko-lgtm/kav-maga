import { assignRole, resetRescue, squadWeapon } from '../core/roles.js';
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
import { Soldier } from './soldier.js';
import { ViewModel, SWAP, LIFT } from './viewmodel.js';

import { Drops } from './drops.js';
import { Gear, SPEED } from './gear.js';
import { Effects } from './effects.js';
import { Bots } from '../sim/bots.js';
import * as cover from './cover.js';
import * as net from '../net/sync.js';

const NAMES = ['נץ', 'גחלת', 'אלמוג', 'סופה', 'ברקת', 'צוק', 'ינשוף', 'חמסין', 'רותם', 'דולב', 'כידון', 'ערבה', 'שלדג', 'טופז', 'זוהר'];
import { kit, take } from '../core/kit.js';
const RESPAWN = 2.6, CHOOSE = 5, EARLY = 1.6; // seconds: bots, player, and when the player may skip the wait
const { clamp, lerp } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const dirOf = (yaw, pitch = 0) => V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

const vec = v => [v.x, v.y, v.z].map(n => Math.round(n * 1000) / 1000);
const quietBots = { noise() {}, hurt() {}, died() {}, reset() {}, update() {}, command() {}, calm() {} }; // a guest's bots are only shown, the host thinks for them
// Real players are shuffled and dealt half and half; with an odd number the last one lands on a random side. Someone returning after the host left keeps his side.
export function split(people, known = {}, random = Math.random) {
  const teams = {}, n = { a: 0, b: 0 }, put = (p, t) => { teams[p.id] = t; n[t]++; }, rest = []; for (const p of people) known[p.id] ? put(p, known[p.id].team) : rest.push(p);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  for (const p of rest) put(p, n.a === n.b ? (random() < .5 ? 'a' : 'b') : n.a < n.b ? 'a' : 'b'); return teams;
}

import { Simulation } from '../sim/simulation.js';
import { Clock, seeded } from '../sim/clock.js';
export class Match extends Simulation {
  event(type, ...args) {
    if (type === 'look') return this.vm.look(...args);
    if (type === 'inspect') { this.vm.inspect = 0; return; }

    if (type === 'sound') return play(...args);
    if (type !== 'botShot') return emit(type, ...args);
    const [p, e, point, w] = args;
    this.gunSound(p, w, e);
    const tip = this.barrel(e, p.body.muzzle());
    p.body.shot(); this.fx.flash(tip); this.fx.tracer(tip, point);
    this.net?.fastAll(net.shotNews(p, [point], w));
  }
  // o: { net, client, mode, size (players in a team), difficulty, people (host), resume (host, after the previous host left), and for a guest everything in briefing() }
  constructor(world, o = {}) {
    super();
    this.seed = o.seed ?? (Math.random() * 4294967296 >>> 0);
    this.random = seeded(this.seed);
    this.clock = new Clock();
    this.tick = this.tick.bind(this);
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
    const people = o.people ?? [{ id: 'me', name: settings.name || 'שחקן' }], teams = this.net ? split(people, this.old.stats, this.random) : { me: 'a' };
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
    this.team ??= team; const p = this.add(person.id, person.name, team, false, mine); p.load = mine ? net.cleanLoad(settings) : person.load; const s = this.old.stats?.[person.id]; if (s) Object.assign(p, { kills: s.kills, deaths: s.deaths, score: s.score, charge: s.charge ?? 0 }); return p;
  }
  // Bots take the places nobody took
  fill(team) {
    const added = []; while (this.players.filter(p => p.team === team).length < this.teamSize) {
      const i = (this.old.bots ?? []).findIndex(b => b.team === team), was = i >= 0 ? this.old.bots.splice(i, 1)[0] : null, free = NAMES.filter(n => !this.players.some(p => p.name === n)), name = was && free.includes(was.name) ? was.name : this.pick(free) ?? 'בוט ' + this.count;
      const b = this.add('bot' + this.count, name, team, true); if (was) Object.assign(b, { kills: was.kills, deaths: was.deaths, score: was.score, charge: was.charge ?? 0 }); added.push(b);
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
    const n = t => this.players.filter(p => !p.bot && p.team === t).length, old = this.old.stats?.[person.id]?.team, team = old ?? (n('a') === n('b') ? this.pick(['a', 'b']) : n('a') < n('b') ? 'a' : 'b');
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
    const brief = p => ({ team: p.team, charge:p.charge ?? 0, kills: p.kills, deaths: p.deaths, score: p.score }), of = f => this.players.filter(f);
    return { opts: { ...opts, mode: this.modeId, size: this.teamSize, difficulty: this.difficulty }, time: this.time, scores: { ...this.scores }, flags: this.flags.map(f => f.owner), stats: Object.fromEntries(of(p => !p.bot).map(p => [p.id, brief(p)])), bots: of(p => p.bot).map(p => ({ name: p.name, ...brief(p) })) };
  }
  sync(tick) { net.sync(this, tick); }
  fromHost(m) { net.fromHost(this, m); }
  fromPlayer(id, m) { net.fromPlayer(this, id, m); }
  // Show the weapon a character is really holding
  hold(p) { const g = p.guns?.[p.slot], key = g && g.id + JSON.stringify(g.w.picks); if (!g || !p.body || p.held === key) return; p.held = key; p.body.take(weaponModel(g.id, g.w.picks, true)); }
  gun([id, saved]) { const w = build(id, saved); return { id, w, mag: w.mag, reserve: w.start }; }
  add(id, name, team, bot, mine = false, n = ++this.count) {
    const p = { n, id, name, remote: !bot && !mine, src: {}, buf: [], life: 0, down: 0, saving: null, saveProgress: 0, low: 0, slot: 0, pitch: 0, respawn: 0, guns: [], team, bot, kills: 0, deaths: 0, score: 0, vel: V(), hp: HEALTH, armor: 0, kits: 0, frag: 0, smoke: 0, heal: 0, yaw: 0, alive: false, cap: this.world.capsule(this.world.spawns[team][0]), seenUntil: 0, hurtAt: -9, shield: 0 };
    if (mine) { this.me = p; this.prepareMe(); }
    else { const id = squadWeapon(this.players,team,list => this.pick(list)); p.guns = [this.gun([id])]; p.body = new Soldier(team === this.team ? 0x2f8fe0 : 0xe0341c, weaponModel(id, null, true), { team: p.team, seed: p.n }); p.body.phase = this.random(); p.body.t = this.random() * 9; p.body.group.visible = false; this.root.add(p.body.group); }
    this.players.push(p); return p;
  }
  // lean: -1 (left) to 1 (right)
  floorAt(pos, last) { const h = this.world.ray(pos.clone().add(V(0, .25, 0)), V(0, -1, 0), 12); return h ? h.position.y : last ?? pos.y - 1.2; }
  spawn(p) {
    const list = this.world.spawns[p.team], foes = this.players.filter(q => q.alive && q.team !== p.team);
    const best = [...list].sort(() => this.random() - .5).sort((x, y) => Math.min(99, ...foes.map(f => f.cap.start.distanceTo(y))) - Math.min(99, ...foes.map(f => f.cap.start.distanceTo(x))));
    const free = best.find(s => !this.players.some(q => q !== p && q.alive && q.cap.start.distanceTo(s) < 1.2)) ?? best[0];
    const c = this.world.bounds.getCenter(V()).sub(free), mine = settings.builds, guns = p.bot ? p.guns.map(g => [g.id, g.w.picks]) : p.remote ? p.load : [settings.primary, settings.secondary].map(id => [id, build(id, mine[id]).picks]);
    this.place(p, free, Math.atan2(-c.x, -c.z), guns, p.life + 1); this.net?.all({ t: 'spawn', n: p.n, at: [...vec(free), p.yaw], g: guns, life: p.life });
  }
  // Start a life
  place(p, at, yaw, guns, life) {
    resetRescue(p);
    p.cap = this.world.capsule(at); p.life = life; p.buf = []; p.lean = p.unposed = 0; p.eager = p.falling = false; p.slot = 0; p.guns = guns.map(this.gun); assignRole(p); p.vel.set(0, 0, 0); p.hp = HEALTH; p.armor = 0; p.kits = p.bot ? 1 : KITS; p.frag = p.smoke = 1; p.heal = 0; p.boss = null; p.alive = true; p.killer = null; p.hurtAt = -9; p.shield = this.now + 1.2; p.ground = true; p.yaw = yaw; if (p.body) p.body.group.visible = true;
    if (p.bot) this.bots.reset(p); this.hold(p); if (!p.bot) p.streak = 0;
    if (p === this.me) { p.pitch = 0; p.streak = 0; p.low = p.slide = p.climb = p.stepUp = p.block = p.tired = p.fear = p.pushUp = p.pushSide = p.pace = 0; p.lungs = 1; p.mantle = p.cover = p.arm = null; this.squad = { kind: '', men: [] }; this.watching = null; this.equip(0, true); }
  }
  // Weapon for the next life. Also saved as the player's loadout.
  choose(id) { if ((this.me.alive && !this.me.down) || !kit().includes(id) || id === settings.primary) return; take(id); this.me.load = net.cleanLoad(settings); this.net?.choice?.(); play('swap'); }
  equip(slot, now) { const m = this.me, g = m.guns[slot]; m.slot = slot; m.reload = 0; m.rackTo = 0; m.cycleAt = 0; m.lastShot = -9; m.swap = now ? LIFT : SWAP; m.climb = 0; m.fireBuf = 0; m.heal = 0; m.arm = null; play('swap'); this.vm.equip(g.id, g.w.picks, now); }
  // Pump once after loading an empty shotgun
  eject(w) { const cam = this.world.camera, right = V(1, 0, 0).applyQuaternion(cam.quaternion), at = this.vm.port(); this.fx.casing(at, right.multiplyScalar(1.5 + Math.random()).add(V(Math.random() - .5, 1.6 + Math.random() * .8, Math.random() - .5)).add(this.me.vel), this.me.cap.start.y - .34, w.shell ? 0xb02a20 : 0xe0b050, w.shell ? 2.1 : w.slot === 2 ? .8 : 1); }
  size(id) { return WEAPONS[id].mag; }

  // each: what must follow every step, however many of them one picture has to make up
  update(dt, input, each) { this.clock.advance(dt, input, (d, i) => { this.tick(d, i); each?.(this.me); }); }
  tick(dt, input) {
    if (this.phase === 'ended') return;
    this.now += dt; const seen = !this.clock.more; // several steps in one picture (a slow phone): bodies are bent, fall and are looked for once, in the step that is seen. p.unposed is the time each has waited for it
    if (this.phase === 'countdown' && !this.client) { this.countdown -= dt; if (this.countdown <= 0) { this.phase = 'live'; emit('start'); } }
    const live = this.phase === 'live';
    if (live && !this.client && !this.pause) this.time = Math.max(0, this.time - dt);
    if (live) this.abilityStep(dt);
    this.net?.capture?.(input);
    if (live) for (const p of this.players) if (p.down) this.tickDown(p,dt,p === this.me ? input : null);
    this.updateMe(dt, input, live);
    this.net?.predicted?.(this.me);
    for (const p of this.players) {
      if (p.hidden) continue; if (p.body) p.unposed = (p.unposed || 0) + dt;
      if (!p.alive) { p.respawn -= dt; if (seen && p.body?.rag) { p.body.fall(p.unposed); p.body.detail(p.body.drop.pos.distanceTo(this.world.camera.position)); } if (!this.client && !this.mode.rounds && (p.respawn <= 0 || (p.eager && CHOOSE - p.respawn > EARLY))) this.spawn(p); }
      else if (p.body && (this.client || p.remote)) { net.puppet(this, p, dt); if (p.remote && !this.client) this.heard(p, dt); }
      else if (p.bot && live) { if (p.down) this.move(p,V(),0,dt,false); else this.bots.update(p, dt); }
      if (p.alive && !p.down && !this.client && this.now - p.hurtAt > REST) p.hp = Math.max(p.hp, Math.min(Math.ceil(p.hp / PART) * PART, p.hp + MEND * dt)); // the broken part heals, a lost one needs a bandage
      if (p.body && p.alive) { this.stance(p, dt); if (seen) this.poseBot(p, p.unposed); else p.body.follow(p.cap.start.x, p.cap.start.y - .35, p.cap.start.z); } // where they can be hit and seen moves in every step
    }
    if (live && !this.client) this.updateFlags(dt);
    if (live && !this.client && this.mode.rounds) this.roundStep(dt); if (this.phase === 'ended') return;
    this.drops.update(dt); this.gear.update(dt);
    this.fx.update(dt, this.world.camera); if (seen) {
    const cam = this.world.camera; cam.updateMatrixWorld(); this.frustum ??= new THREE.Frustum(); this.frustum.setFromProjectionMatrix((this.frustumMatrix ??= new THREE.Matrix4()).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); for (const p of this.players) if (p.body && !p.hidden) { p.body.cull(this.frustum, this.root, this.world, p.unposed); p.unposed = 0; } const visibleBodies = this.visibleBodies ??= [];
    visibleBodies.length = 0;
    for (const player of this.players) if (player.body && !player.hidden) visibleBodies.push(player.body);
    this.world.people = visibleBodies; }
    if (this.net && this.now > this.tagAt) { this.tagAt = this.now + .1; for (const p of this.players) p.tag = !p.hidden && !p.bot && p !== this.me && p.alive && (p.team === this.me.team || (this.eye(p).distanceTo(this.world.camera.position) < 70 && this.seen(this.world.camera.position, this.eye(p)))); } // an enemy's name shows only while he is in plain view
    if (live && !this.client && !this.mode.rounds && (this.time <= 0 || this.scores.a >= this.mode.limit || this.scores.b >= this.mode.limit)) {
      this.finish(this.scores.a === this.scores.b ? null : this.scores.a > this.scores.b ? 'a' : 'b');
    }
  }
  // In view: no wall between, and no smoke
  // --- rounds: no way back into the fight until the next one ---

  endRound(w) {
    if (w) this.scores[w]++; this.pause = 4.5; this.net?.all({ t: 'round', w }); this.roundOver(w);
  }
  nextRound() { this.round++; this.net?.all({ t: 'fresh', n: this.round, T: this.now }); this.fresh(); this.bots.calm(); for (const p of this.players) p.alive = false; for (const p of this.players) this.spawn(p); }
  fresh() { this.supplies = []; for (const f of this.flags) f.ring.removeFromParent(); this.flags = []; this.phase = 'countdown'; this.countdown = 3; this.time = this.mode.time; this.pause = 0; this.rested = false; this.scanUntil = 0; this.gear.clear(); this.drops.list = []; this.drops.rev++; this.drops.drawn = 1; emit('fresh', { round: this.round }); }
  finish(winner) { if (this.phase === 'ended') return; if (!this.client) this.net?.all({ t: 'board', l: this.players.map(p => [p.n, p.kills, p.deaths, p.score]) }), this.net?.all({ t: 'end', winner }); this.phase = 'ended'; emit('end', { winner }); }
  // Footsteps of a guest, for the bots
  updateMe(dt, input, live) {
    const m = this.me, cam = this.world.camera;
    if (!m.alive) {
      if (!input.down('Space')) m.waitForSpaceRelease = false;
      m.ads = 0; this.vm.hide();
      cam.position.y = Math.max(cam.position.y - dt * 2.2, m.cap.start.y - .05); cam.rotation.z = lerp(cam.rotation.z, .5, Math.min(1, dt * 5));
      if (this.mode.rounds && m.respawn < CHOOSE - 2.2 && this.watch(m, cam, dt, input)) { /* looking over a teammate's shoulder until the next round */ }
      else if (m.killer?.alive) { const d = this.eye(m.killer).sub(cam.position), y = Math.atan2(-d.x, -d.z), k = Math.min(1, dt * 6); m.yaw += Math.atan2(Math.sin(y - m.yaw), Math.cos(y - m.yaw)) * k; m.pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - m.pitch) * k; cam.rotation.set(m.pitch, m.yaw, cam.rotation.z); }
      const dead = CHOOSE - m.respawn; if (dead <= .35) for (let i = 1; i < 6; i++) input.used('Digit' + i); else { // keys pressed in the fight do not choose a weapon
        const choices = kit();
        choices.forEach((id, i) => { if (input.hit('Digit' + (i + 1))) this.choose(id); });
        const turn = (input.hit('WheelDown') ? 1 : 0) - (input.hit('WheelUp') ? 1 : 0); if (turn) this.choose(choices[(choices.indexOf(settings.primary) + turn + choices.length) % choices.length]);
        if (dead > EARLY && !this.mode.rounds && !m.waitForSpaceRelease && input.hit('Space')) { if (this.client) this.net.send({ t: 'deploy' }); else m.respawn = 0; }
      }
      input.dx = input.dy = 0; return;
    }
    const state = this.control(m, dt, input, live, settings.sens);
    if (!state) return; // weapon swap
    const { g, w, ads, speed, s } = state;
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
    if (m.heal > 0) { if (cancel || tapH || !live) { m.heal = 0; input.used('KeyH'); } else { const was = m.heal; m.heal -= dt; if (Math.floor(was / .55) !== Math.floor(m.heal / .55)) play('bandage', .55); if (m.heal <= 0) { m.heal = 0; m.kits--; m.hp = HEALTH; play('bandage', .7); if (this.client) this.net.send({ t: 'heal' }); } } }
    else if (tapH && live && m.kits > 0 && m.hp < HEALTH - 1 && !cancel) { input.used('KeyH'); m.heal = HEAL; m.reload = 0; play('bandage'); }
    for (const kind in NADES) { const { key } = NADES[kind]; if (!input.down(key) && !input.want(key)) { if (m.armLock === key) m.armLock = null; } else if (!m.arm && live && m[kind] > 0 && !m.swap && !m.mantle && m.armLock !== key && !input.aim) { input.used(key); m.arm = kind; m.armAt = this.now; m.heal = m.reload = 0; play('pin'); } }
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
  gunSound(p, w, at) {
    const mine = p === this.me;
    const indoor = !!this.world.ray(at, V(0, 1, 0), 8);
    play(w.quiet ? 'quiet' : p.guns[p.slot].id, (mine ? 1 : .7) * (w.quiet ? .4 : 1),
      { gun: true, indoor, source: mine ? null : at, listener: this.world.camera });
  }
  fire(m, g, w, ads) {
    g.mag--; m.lastShot = this.now; m.seenUntil = Math.max(m.seenUntil,this.now + 1.5); m.shield = 0; this.bots.noise(m, w.noise); this.gunSound(m, w, this.eye(m)); if (w.manual) m.cycleAt = this.now + (w.shell ? .3 : .55);
    this.world.camera.updateMatrixWorld(true); const from = this.eye(m), tip = this.barrel(from, this.vm.muzzle()); if (!w.manual) this.eject(w); const marks = []; this.claims = [];
    for (let i = 0; i < w.pellets; i++) {
      const d = this.spreadRay(m);
      const h = this.shoot(m, from, d, w); if (i < 4) { this.fx.tracer(tip, h.point); marks.push(h.point); }
    }
    if (this.client) { this.net.send({ t: 'fire', s: m.slot, p: marks.flatMap(vec), h: this.claims }); this.claims = null; } else this.net?.fastAll(net.shotNews(m, marks, w));
    // Learnable pattern: climbs, then drifts side to side. The first shots are the most accurate.
    this.recoil(m, w, ads);
    m.bloom = Math.min(3, m.bloom + .6); m.recoil = 1; m.shots++; const hard = clamp(w.recoil * 40, .3, 2); m.joltV += (this.random() < .5 ? -1 : 1) * (.1 + this.random() * .12) * hard * (1 - ads * .4); if (!w.quiet && (m.burst > 4 || hard > 1.5)) this.fx.smoke(tip, dirOf(m.yaw, m.pitch)); this.vm.shot(hard, ads);
  }
  // Where the shot appears to leave the gun: never on the far side of a wall the barrel pokes through.
  barrel(from, tip) { const d = tip.clone().sub(from), l = d.length(), h = this.world.ray(from, d.normalize(), l); return h ? from.clone().addScaledVector(d, Math.max(0, h.distance - .06)) : tip; }
  // Hitscan against the pose on screen. Returns { dist, point }.
  shoot(by, from, dir, w) {
    const { wall, hit, zone, point, dist } = this.trace(by, from, dir);

    if (hit) { this.fx.body(point, dir); if (this.client) { if (!this.net.authoritative) net.claim(this, hit, zone); } else this.hurt(hit, this.damage(w, zone, dist), by, zone, w.name, dir, point); }
    else if (wall) this.fx.impact(point, wall.triangle.getNormal(V()), dir, by === this.me || point.distanceTo(this.me.cap.start) < 14);
    return { dist, point };
  }

  hurt(p, dmg, by, zone, weapon = '', dir = V(0, 0, 0), at = null) {
    if (!p.alive) return; if (this.client) { if (p === this.me && !p.falling) { p.falling = true; this.net.send({ t: 'fall' }); } return; } // only the host takes health
    const head = zone === 'head';
    if (by && this.now < p.shield) { if (by === this.me) emit('hit', { blocked: true }); return; }
    const soak = Math.min(p.armor, dmg * .6); p.armor -= soak; p.hp -= dmg - soak; p.hurtAt = this.now;
    if (p.hp <= 0) this.enterDown(p,by,weapon,head);
    if (by?.remote && weapon === 'רימון') this.net.to(by.id, { t: 'mark', kill: p.hp <= 0 });
    if (by === this.me && by) { emit('hit', { head, kill: p.hp <= 0 }); play(p.hp <= 0 ? 'kill' : head ? 'headshot' : 'hit'); }
    p.body?.hit(dir, head ? .5 : .28); if (p.bot && by && by !== p) this.bots.hurt(p, by);
    if (p === this.me) this.felt(by); else if (p.remote) this.net.to(p.id, { t: 'hurt', hp: Math.max(0, p.hp), a: p.armor, b: by?.n });
    if (p.hp <= 0) this.kill(p, by, weapon, head, dir, at, dmg);
  }
  felt(by) { const m = this.me; emit('damage', { from: by ? by.cap.start.clone() : null }); play('hurt'); if (by) { m.pushUp += .006; m.pushSide += (this.random() - .5) * .012; m.joltV += (this.random() < .5 ? -1 : 1) * .7; m.fear = Math.min(1, m.fear + .3); } }
  // A bullet passed close by: the hands shake for a moment
  missed() { const m = this.me; play('whiz'); m.fear = Math.min(1, m.fear + .22); m.joltV += (this.random() - .5) * .5; }
  // Someone died. Runs at the host and, when his news arrives, at every guest.
  kill(p, by, weapon, head, dir, at, dmg) {
    ({by,weapon,head}=this.killCredit(p,by,weapon,head));
    if (!this.client) { this.net?.all({ t: 'kill', v: p.n, b: by?.n, w: weapon, h: head, d: vec(dir), at: at && vec(at), dm: Math.round(dmg) }); this.drops.add(p); }
    this.scoreKill(p, by, weapon, head);
    if (p.body) { p.unposed = 0; p.body.die(p.vel, dir.clone().multiplyScalar(clamp(dmg / 22, 1, 3.4)).add(V(0, .25, 0)), at, (q, l) => this.floorAt(q, l)); }

    emit('kill', { by: by && { name: by.name, team: by.team, me: by === this.me }, victim: { name: p.name, team: p.team, me: p === this.me }, weapon, head });
  }
  // What others can notice about a bot: how low he is, whether he fights, runs or loads
  stance(p, dt) {
    if (this.client || p.remote) return;
    p.engaged = !!p.foe || p.alert; p.sprint = !p.engaged && p.vel.length() > 5; p.loading = p.reload > 0 || p.heal > 0;
    if (!p.down) p.low = lerp(p.low, p.crouching && Math.hypot(p.vel.x, p.vel.z) < 3 ? .8 : 0, 1 - Math.exp(-9 * dt));
  }
  poseBot(p, dt) {
    const dist = p.cap.start.distanceTo(this.world.camera.position), puppet = this.client || p.remote, w = p.guns[p.slot].w;
    const steps = p.body.steps;
    p.body.detail(dist * this.world.camera.fov / settings.fov); if (puppet || this.phase !== 'live') this.measureBarrel(p);
    // Each actor owns its pose input; cast members can retain it between frames.
    const state = p.poseInput ??= {feet:V()};
    state.feet.copy(p.cap.start);
    state.feet.y -= .35;
    state.lie = this.lyingSpace(p);
    state.down = p.down;
    state.saving = p.saving;
    state.saveProgress = p.saveProgress;
    state.block = p.block;
    state.yaw = this.poseYaw(p);
    state.pitch = p.pitch;
    state.vel = p.vel;
    state.ground = p.ground;
    state.crouch = p.low;
    state.lean = p.lean;
    state.slide = p.sliding;
    state.engaged = p.engaged;
    state.sprint = p.sprint;
    state.toss = clamp((this.now - (p.tossedAt ?? -9)) / .5, 0, 1);
    state.reload = puppet ? (p.loading ? Math.min(.99, p.loadT / w.reload) : 0) : p.heal > 0 ? Math.min(.99, 1 - p.heal / HEAL) : p.reload > 0 ? 1 - p.reload / w.reload : 0;
    state.empty = !p.guns[p.slot].mag;
    p.body.pose(state,dt,dist);
    p.zones = p.body.zones;
    if (p.body.steps !== steps && dist < 22) play('step', p.team === this.me.team ? .3 : .9, { source: p.cap.start, listener: this.world.camera });
  }
  useStreak(id, m = this.me) {
    const i = m.ready?.indexOf(id) ?? -1; if (i < 0) return; m.ready.splice(i, 1); if (this.client) this.net.send({ t: 'streak', id });
    if (id === 'scan' && m === this.me) this.scanUntil = this.now + 20;
    if (id === 'vest') m.armor = 100;
    if (id === 'strike' && !this.client) this.players.filter(p => p.alive && p.team !== m.team && !this.world.ray(this.eye(p), V(0, 1, 0))).slice(0, 3)
      .forEach(p => { this.fx.tracer(this.eye(p).add(V(0, 60, 0)), this.eye(p), true); this.hurt(p, 200, m, 'body', 'הפגזה', V(0, 1, 0), p.cap.start.clone()); });
    if (m === this.me) emit('used', { id });
  }

  paintFlag(f) { f.ring.material.color.set(!f.owner ? 0xffffff : f.owner === this.team ? 0x58b8ff : 0xff5a3c); }
  captured(f, t) {
    if (!this.client) this.net?.all({ t: 'cap', id: f.id, team: t });     this.paintFlag(f); emit('capture', { id: f.id, team: t });
    this.awardCapture(f, t);
  }
  // A live HUD view owned by this match. Every optional value is refreshed on every read.
  get snapshot() {
    const m = this.me, g = m.guns[m.slot], w = g.w;
    const view = this.hudView ??= {
      me: {weapon:{}}, squad:{}, supplies:[], drops:[], players:[], flags:[]
    };
    view.phase = this.phase;
    view.online = !!this.net;
    view.ping = this.client ? this.net.ping : 0;
    view.mode = this.modeId;
    view.modeName = this.mode.name;
    view.countdown = this.countdown;
    view.timeLeft = Math.max(0, this.time);
    view.scores = this.scores;
    view.limit = this.mode.limit;
    if (this.mode.rounds) {
      const round = view.round ??= {};
      round.n = this.round;
      round.left = this.left;
      round.over = !!this.rested;
    } else view.round = null;
    view.squad.kind = this.squad.kind;
    view.squad.n = 0;
    const me = view.me, weapon = me.weapon;
    me.role = m.role;
    me.down = m.down;
    me.saving = m.saving;
    me.saveProgress = m.saveProgress;
    me.charge = m.charge;
    me.team = m.team;
    me.pos = m.cap.start;
    me.yaw = m.yaw;
    me.hp = m.hp;
    me.hpMax = HEALTH;
    me.parts = HEALTH / PART;
    me.kits = m.kits;
    me.frag = m.frag;
    me.smoke = m.smoke;
    me.heal = m.heal > 0 ? 1 - m.heal / HEAL : 0;
    me.arm = m.arm;
    me.haze = m.alive ? m.haze : 0;
    me.watching = m.alive ? null : this.watching?.name;
    me.armor = m.armor;
    me.alive = m.alive;
    me.shielded = this.now < m.shield;
    me.respawnIn = m.respawn;
    me.choices = kit();
    me.choice = settings.primary;
    me.canDeploy = !m.alive && !this.mode.rounds && CHOOSE - m.respawn > EARLY;
    me.killer = m.killer?.name;
    me.killedWith = m.killedWith;
    me.ads = m.ads;
    me.lean = m.lean;
    me.hint = m.hint;
    me.spread = m.spread ?? 0;
    me.sprint = m.sprint;
    me.streak = m.streak;
    me.ready = m.ready;
    weapon.id = g.id;
    weapon.name = w.name;
    weapon.mag = g.mag;
    weapon.magSize = w.mag;
    weapon.reserve = g.reserve;
    weapon.reload = m.reload ? (w.shell ? (g.mag + 1 - m.reload / m.reloadTime) / w.mag : 1 - m.reload / m.reloadTime) : 0;
    weapon.optic = w.optic;
    let count = 0;
    if (this.supplies) for (let i=0; i<this.supplies.length; i++) {
      const box = this.supplies[i];
      if (box.team === m.team) view.supplies[count++] = box.pos;
    }
    view.supplies.length = count;
    view.drops.length = this.drops.list.length;
    for (let i=0; i<view.drops.length; i++) view.drops[i] = this.drops.list[i].pos;
    view.players.length = this.players.length;
    for (let i=0; i<this.players.length; i++) {
      const p = this.players[i], row = view.players[i] ??= {};
      row.n = p.n;
      row.role = p.role;
      row.down = p.down;
      row.saving = p.saving;
      row.saveProgress = p.saveProgress;
      row.id = p.id;
      row.name = p.name;
      row.team = p.team;
      row.me = p === m;
      row.bot = p.bot;
      row.tag = p.tag && p.alive;
      row.alive = p.alive;
      row.pos = p.cap.start;
      row.low = p.low;
      row.kills = p.kills;
      row.deaths = p.deaths;
      row.score = p.score;
      row.squad = false;
      if (p.alive) for (let j=0; j<this.squad.men.length; j++) {
        const member = this.squad.men[j];
        if (member[0] === p.n && member[1] === p.life) {
          row.squad = true;
          view.squad.n++;
        }
      }
      row.onMap = !p.hidden && (p.team === m.team || this.now < p.seenUntil || this.now < this.scanUntil);
    }
    view.flags.length = this.flags.length;
    for (let i=0; i<this.flags.length; i++) {
      const f = this.flags[i], flag = view.flags[i] ??= {};
      flag.id = f.id;
      flag.pos = f.pos;
      flag.owner = f.owner;
      flag.progress = f.progress;
      flag.by = f.by;
      flag.contested = f.contested;
    }
    return view;
  }
  dispose() { this.world.people = []; this.world.scene.remove(this.root); this.vm.dispose(); this.world.camera.rotation.z = 0; this.world.camera.fov = settings.fov; this.world.camera.updateProjectionMatrix(); }
}
