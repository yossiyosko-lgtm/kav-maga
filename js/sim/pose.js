// Derived from the rest skeleton of assets/soldier.glb. World units in metres.
// Keep the joint equations in sync with Soldier.pose when the character changes.
import * as THREE from 'three';
import { supportShoulder, fitSupportWrist } from '../sim/support-hand.js';
import { liftOff, lowered } from '../sim/reach.js';
import { ground } from './lying.js';
import { rest, reloadPose } from '../game/weaponanim.js';
// One pose takes hundreds of vectors that live for a moment. V, Q and clone() hand them out from a ring and use them again, so the browser has no garbage to clean in the middle of a fight.
// Whatever has to stay longer than one calculation goes through keep().
class Vec extends THREE.Vector3 { clone() { return V(this.x, this.y, this.z); } }
class Quat extends THREE.Quaternion { clone() { return Q().copy(this); } }
const RING = 4096, vs = Array.from({ length: RING }, () => new Vec()), qs = Array.from({ length: RING }, () => new Quat()); let vi = 0, qi = 0;
const V = (x = 0, y = 0, z = 0) => { const v = vs[vi = (vi + 1) % RING]; v.x = x; v.y = y; v.z = z; return v; }, Q = () => qs[qi = (qi + 1) % RING].set(0, 0, 0, 1), keep = a => (a.isVector3 ? new Vec() : new Quat()).copy(a);
const { clamp, lerp, smoothstep } = THREE.MathUtils, X = keep(V(1)), Y = keep(V(0, 1)), TAU = Math.PI * 2;
const turned = new THREE.Euler(), euler = (x, y = 0, z = 0) => Q().setFromEuler(turned.set(x, y, z, 'YXZ'));
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const frame = new THREE.Matrix4();
function basis(a, t) { const m = frame, z = V().crossVectors(a, t); return Q().setFromRotationMatrix(m.makeBasis(a, t, z)); }
function ortho(a, t) { a = a.clone().normalize(); t = t.clone().addScaledVector(a, -t.dot(a)).normalize(); return basis(a, t); }
// Middle joint of a two-bone chain. pole = the direction the joint bends towards.
function bend(root, target, [l1, l2], pole) {
  const d = target.clone().sub(root); let len = d.length(); d.normalize(); const max = (l1 + l2) * .999; if (len > max) { len = max; target.copy(root).addScaledVector(d, len); } len = Math.max(len, Math.abs(l1 - l2) + .02);
  const c = clamp((l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), -1, 1), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return root.clone().addScaledVector(d, l1 * c).addScaledVector(p, l1 * Math.sqrt(1 - c * c));
}


const bones = {"hips": [null, 0.0, 0.95584, -0.06205000000000001],
  "spine": ["hips", 0.0, 0.009369999999999878, 0.06880000000000001],
  "spine1": ["spine", 1.7347234759768072e-19, 0.1542874999999999, -0.02262],
  "chest": ["spine1", -1.7347234759768072e-19, 0.06101750000000017, -0.008310000000000001],
  "neck": ["chest", 0.0, 0.3459349999999999, 0.03921],
  "head": ["neck", 0.0, 0.09641999999999995, 0.031970000000000005],
  "clavL": ["chest", 0.0230925, 0.27073250000000004, 0.05093],
  "uarmL": ["clavL", 0.17140875000000003, -0.029035000000000144, -0.005332500000000007],
  "larmL": ["uarmL", 0.16888499999999995, -0.191465, -0.002187500000000002],
  "handL": ["larmL", 0.13296125000000003, -0.12648375, 0.1876],
  "fing1L": ["handL", 0.05342312500000007, -0.05745562500000001, 0.07781687499999998],
  "fing2L": ["fing1L", 0.008694374999999921, -0.027873124999999943, 0.020182500000000048],
  "index1L": ["handL", 0.030968749999999934, -0.040240000000000054, 0.10618625000000001],
  "index2L": ["index1L", 0.003398750000000117, -0.01621499999999987, 0.023487499999999994],
  "thumb1L": ["handL", 0.0022100000000001008, -0.005983749999999954, 0.04947125000000005],
  "thumb2L": ["thumb1L", -0.023750000000000104, -0.00904124999999989, 0.02320624999999993],
  "ulegL": ["hips", 0.10976500000000003, 0.003742499999999871, 0.05822000000000001],
  "llegL": ["ulegL", 0.04079749999999996, -0.42743999999999993, 0.03458],
  "footL": ["llegL", 0.04579500000000003, -0.43781499999999995, -0.011834999999999998],
  "toeL": ["footL", 0.013514999999999971, -0.045277500000000165, 0.14265250000000002],
  "clavR": ["chest", -0.0230925, 0.27073250000000004, 0.05093],
  "uarmR": ["clavR", -0.17140875000000003, -0.029035000000000144, -0.005332500000000007],
  "larmR": ["uarmR", -0.16888499999999995, -0.191465, -0.002187500000000002],
  "handR": ["larmR", -0.13296125000000003, -0.12648375, 0.1876],
  "fing1R": ["handR", -0.05342312500000007, -0.05745562500000001, 0.07781687499999998],
  "fing2R": ["fing1R", -0.008694374999999921, -0.027873124999999943, 0.020182500000000048],
  "index1R": ["handR", -0.030968749999999934, -0.040240000000000054, 0.10618625000000001],
  "index2R": ["index1R", -0.003398750000000117, -0.01621499999999987, 0.023487499999999994],
  "thumb1R": ["handR", -0.0022100000000001008, -0.005983749999999954, 0.04947125000000005],
  "thumb2R": ["thumb1R", 0.023750000000000104, -0.00904124999999989, 0.02320624999999993],
  "ulegR": ["hips", -0.10976500000000003, 0.003742499999999871, 0.05822000000000001],
  "llegR": ["ulegR", -0.04079749999999996, -0.42743999999999993, 0.03458],
  "footR": ["llegR", -0.04579500000000003, -0.43781499999999995, -0.011834999999999998],
  "toeR": ["footR", -0.013514999999999971, -0.045277500000000165, 0.14265250000000002]};
export function makePose(joints = null) {
const REST = {}, OVER = {}, LEN = {}, HAND = {}, KIT = { REST, LEN, HAND };
for (const [name, [parent,x,y,z]] of Object.entries(bones)) {
  OVER[name] = parent;
  REST[name] = keep(V(x,y,z));
  if (joints) REST[name].copy(joints[name]);
  else if (parent) REST[name].add(REST[parent]);
}
  for (const s of 'LR') {
    LEN['arm' + s] = [REST['uarm' + s].distanceTo(REST['larm' + s]), REST['larm' + s].distanceTo(REST['hand' + s])];
    LEN['leg' + s] = [REST['uleg' + s].distanceTo(REST['lleg' + s]), REST['lleg' + s].distanceTo(REST['foot' + s])];
    const h = REST['hand' + s], a = REST['fing1' + s].clone().sub(h).normalize(), t = REST['index1' + s].clone().sub(REST['fing1' + s]); t.addScaledVector(a, -t.dot(a)).normalize();
    const n = V().crossVectors(a, t); if (s === 'L') n.negate(); HAND[s] = { a: keep(a), t: keep(t), n: keep(n), inv: keep(basis(a, t).invert()) };
  }

if (joints) for (const h of Object.values(HAND)) h.n.negate();
return class Pose {
  constructor(phase = 0, time = 0) {
    this.R = {}; this.P = {};
    for (const name in bones) { this.R[name] = keep(Q()); this.P[name] = keep(V()); }
    this.matrix = new THREE.Matrix4();
    this.weapon = { position: keep(V()), quaternion: keep(Q()), scale: keep(V(1,1,1)) };
    this.t = time;
    this.phase = phase; this.vf = this.vs = this.move = this.air = this.cr = this.sl = this.ready = this.ln = 0; this.flinch = keep(V()); this.kick = 0; this.lastYaw = null; this.turn = 0; this.zones = []; this.steps = 0;
  }
  // World (model-space) rotation of a bone; position follows from its parent.
  set(n, q) { this.R[n].copy(q); const p = OVER[n]; if (p) this.P[n].copy(REST[n]).sub(REST[p]).applyQuaternion(this.R[p]).add(this.P[p]); return this; }
  dir(n, child, d, twistFrom) { const base = this.R[twistFrom ?? OVER[n]], rest = REST[child].clone().sub(REST[n]).normalize(), loc = d.clone().normalize().applyQuaternion(base.clone().invert()); this.set(n, base.clone().multiply(Q().setFromUnitVectors(rest, loc))); }
  // Grip: palm centre reaches `at`, fingers along `a`, thumb side along `t`.
  arm(s, at, a, t, pole, curl = 1, contact = 0) {
    const H = HAND[s], q = ortho(a, t).multiply(H.inv), A = H.a.clone().applyQuaternion(q), N = H.n.clone().applyQuaternion(q), wrist = at.clone().addScaledVector(A, -.085).addScaledVector(N, -.028);
    this.set('uarm' + s, this.R['clav' + s]); const root = this.P['uarm' + s];
    if (this.supportGrip && s === 'L' && contact > 0)
      fitSupportWrist(wrist, root, LEN.armL, this.weapon.quaternion, contact);
    const el = bend(root, wrist, LEN['arm' + s], pole);
    this.dir('uarm' + s, 'larm' + s, el.clone().sub(root)); this.set('larm' + s, this.R['uarm' + s]); const fd = wrist.clone().sub(this.P['larm' + s]); this.dir('larm' + s, 'hand' + s, fd);
    const ax = REST['hand' + s].clone().sub(REST['larm' + s]).normalize(), rel = this.R['larm' + s].clone().invert().multiply(q), dot = rel.x * ax.x + rel.y * ax.y + rel.z * ax.z; let tw = 2 * Math.atan2(dot, rel.w); if (tw > Math.PI) tw -= TAU; if (tw < -Math.PI) tw += TAU;
    this.R['larm' + s].multiply(Q().setFromAxisAngle(ax, clamp(tw * .5, -1.3, 1.3))); this.set('hand' + s, q);
    const c = V().crossVectors(H.a, H.n), f = (n, p, k) => this.set(n + s, this.R[p + s].clone().multiply(Q().setFromAxisAngle(c, k * curl))); f('fing1', 'hand', 1.05); f('fing2', 'fing1', 1.15); f('index1', 'hand', s === 'R' ? .55 : .95); f('index2', 'index1', s === 'R' ? .7 : 1.05); f('thumb1', 'hand', .3); f('thumb2', 'thumb1', .5);
  }
  shot() { this.kick = 1; }
  hit(dir, power) { this.flinch.addScaledVector(dir.clone().applyAxisAngle(Y, -this.yaw + Math.PI), power); }

  pose(s, dt, data) {
    this.weapon.userData = data;
    this.yaw = s.yaw;
    this.matrix.makeRotationY(s.yaw + Math.PI).setPosition(s.feet);
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), f = -s.vel.x * sy - s.vel.z * cy, l = -s.vel.x * cy + s.vel.z * sy; // forward / left speed
    this.vf = damp(this.vf, f, 12, dt); this.vs = damp(this.vs, l, 12, dt); const v = Math.hypot(this.vf, this.vs), mv = smoothstep(v, .15, 1.2), run = clamp(v / 7, 0, 1);
    this.air = damp(this.air, s.ground ? 0 : 1, 10, dt); this.cr = damp(this.cr, s.crouch || 0, 12, dt); this.sl = damp(this.sl, s.slide ? 1 : 0, 14, dt); this.ln = damp(this.ln, s.lean || 0, 16, dt); this.ready = damp(this.ready, s.engaged ? 1 : s.sprint ? -1 : 0, 9, dt); this.kick = damp(this.kick, 0, 18, dt); this.flinch.multiplyScalar(Math.exp(-7 * dt)); this.t = this.t + dt;
    const cycle = lerp(1.15, 2.9, run) * (1 - this.cr * .25), stance = lerp(.62, .4, run); const before = Math.floor(this.phase * 2); this.phase += v * dt / cycle; if (Math.floor(this.phase * 2) !== before && mv > .5 && s.ground) this.steps++;
    const dx = v > .01 ? this.vs / v : 0, dz = v > .01 ? this.vf / v : 1, back = this.vf < -.3 ? -1 : 1, hipYaw = mv * clamp(Math.atan2(dx * back, Math.abs(dz) + .15), -.8, .8) * (1 - this.sl), breath = Math.sin(this.t * 1.7) * .012;
    const bob = Math.cos(this.phase * TAU * 2) * lerp(.012, .035, run) * mv, y = REST.hips.y - .035 - mv * lerp(.02, .06, run) - this.cr * .36 - this.sl * .22 + bob + this.air * .04;
    const idle = (1 - mv) * (1 - this.sl), lookout = idle * (1 - clamp(this.ready, 0, 1)), shift = Math.sin(this.t * .43) * .022 * idle, glance = lookout * (Math.sin(this.t * .61) * .35 + Math.sin(this.t * 1.37 + 2) * .16);
    this.P.hips.set(Math.sin(this.phase * TAU) * .018 * mv + shift - this.ln * .2, y - Math.abs(shift) * .25 - Math.abs(this.ln) * .03, -this.cr * .06 - this.sl * .1);
    const lean = (run * .16 * dz + this.cr * .22) * (1 - this.sl) - this.sl * .5, fx = this.flinch.x, fz = this.flinch.z;
    this.set('hips', euler(lean * .5 + fz * .15, hipYaw + Math.sin(this.phase * TAU) * .09 * mv, Math.sin(this.phase * TAU) * .035 * mv - shift * 1.4));
    for (const [side, off] of [['L', 0], ['R', .5]]) {
      const sg = side === 'L' ? 1 : -1, p = (this.phase + off) % 1, st = p < stance, reach = cycle * stance; let k, lift = 0, tilt = 0;
      if (st) { k = .5 - p / stance; tilt = smoothstep(-k, .2, .5) * .7 * mv - smoothstep(k, .32, .5) * .3 * mv; } else { const u = (p - stance) / (1 - stance), e = u * u * (3 - 2 * u); k = -.5 + e; lift = Math.sin(Math.PI * Math.min(1, u * 1.12)) ** 1.2 * lerp(.07, .24, run) * (u > .89 ? 0 : 1); tilt = lerp(.8, -.3, e); }
      const foot = V(sg * lerp(.15, .085, run * mv), REST['foot' + side].y, 0), idle = V(sg * .15 + 0, 0, side === 'L' ? .15 : -.16);
      foot.x += lerp(idle.x - sg * .15, dx * k * reach, mv); foot.z += lerp(idle.z * (1 + this.cr * .7), dz * k * reach - run * .06, mv); foot.y += lift * mv + Math.max(0, tilt) * .06 * mv; tilt *= mv * back;
      if (this.cr > .3 && side === 'R' && mv < .5) { tilt = Math.max(tilt, this.cr * .8); foot.y += this.cr * .06; }
      if (this.air > .02) { foot.lerp(V(sg * .13, this.P.hips.y - (side === 'L' ? .55 : .68), side === 'L' ? .22 : -.18), this.air); tilt = lerp(tilt, .5, this.air); }
      if (this.sl > .02) { foot.lerp(V(sg * .13, side === 'L' ? .16 : .12, side === 'L' ? .82 : .38), this.sl); tilt = lerp(tilt, side === 'L' ? -.6 : .2, this.sl); }
      this.set('uleg' + side, this.R.hips); const hip = this.P['uleg' + side], pole = V(sg * .22 + Math.sin(hipYaw) * .8, 0, 1), knee = bend(hip, foot, LEN['leg' + side], pole); this.leg(side, hip, knee, foot, pole);
      const fq = euler(tilt, hipYaw * .8 + sg * .12); this.set('foot' + side, fq); this.set('toe' + side, tilt > 0 && st ? euler(tilt * .25, hipYaw * .8 + sg * .12) : fq);
    }
    // Upper body: stays on the aim direction whatever the legs do
    const pitch = s.pitch * .85, blade = -.34 * (.5 + .5 * Math.max(0, this.ready)), sway = Math.sin(this.phase * TAU) * .10 * mv * run;
    const up = (k, extra = 0) => euler(lean * (.5 + k * .4) - pitch * k * .75 + breath + fz * k * .5 - this.kick * .03 * k + extra, lerp(hipYaw, blade - sway, k), -fx * k * .4 + this.sl * .1 + this.ln * (.26 + k * .36));
    this.set('spine', up(.25)); this.set('spine1', up(.55)); this.set('chest', up(1)); this.set('neck', euler(-pitch * .6 + lean * .4, blade * .4, fx * .1)); this.set('head', euler(-pitch * .9 + .06 + .1 * Math.max(0, this.ready) - fz * .2, -.05 + glance, .17 * Math.max(0, this.ready) - shift + this.ln * .3));
    this.supportGrip = !joints && !this.weapon.userData.pistol;
    this.set('clavL', this.supportGrip ? supportShoulder(this.R.chest) : this.R.chest); this.set('clavR', this.R.chest);
    const w = this.weapon.userData, r = this.ready, down = clamp(1 - Math.abs(r) * (r > 0 ? 1 : 0), 0, 1);
    const pocket = V(-.105, 1.445 + .055 * Math.max(0, this.ready) - (joints ? .058 : 0), joints ? .103 : .115).sub(REST.chest).applyQuaternion(this.R.chest).add(this.P.chest);
    // a corner or a window sill beside the weapon, or leaning left: it comes from the right shoulder to under the eye (reach.js)
    this.snug = damp(this.snug ?? 0, s.block < 0 ? 1 : 0, s.block < 0 ? 30 : 5, dt); pocket.x += .13 * Math.max(this.snug, -this.ln); pocket.y += .07 * this.snug;
    // muzzle lowered when nobody is around, and further down when a wall is in its way (reach.js): then the butt is pulled in as well
    this.tuck = damp(this.tuck ?? 0, Math.max(0, s.block || 0), s.block > (this.tuck ?? 0) ? 60 : 9, dt); const near = smoothstep(this.tuck, 0, .12); if (near) pocket.z = lerp(pocket.z, Math.min(pocket.z, .07), near);
    const aim = euler(lowered(-s.pitch + down * .55 + (r < 0 ? -r * .1 : 0) - this.kick * .025, this.tuck, near), (down * .35 + (r < 0 ? -r * .45 : 0)) * (1 - near * .5), this.ln * .2);
    const fwd = V(0, 0, 1).applyQuaternion(aim); this.weapon.position.copy(pocket).addScaledVector(fwd, w.butt - this.kick * .035).add(V(0, -.02 - down * .05, 0)); if (s.ground) this.weapon.position.addScaledVector(fwd, -liftOff(w.id, this.weapon.position.y, fwd.y)); this.weapon.quaternion.copy(aim).multiply(Q().setFromAxisAngle(Y, Math.PI));
    const act = s.reload ? reloadPose(w, s.reload, s.empty) : rest(w);
    // left arm swings a grenade
    if (s.toss < 1 && !s.reload) { const t = s.toss, on = Math.min(1, t * 7) * Math.min(1, (1 - t) * 4), k = Math.min(1, Math.max(0, t - .15) * 2.6), to = [-.28 + .1 * k, (.32 - .12 * k) * (1 - near * .9), .3 - .85 * k]; act.l = act.l.map((v, i) => v + (to[i] - v) * on); act.lk = on; }
    this.tilt = damp(this.tilt ?? 0, act.tilt * (1 - near * .8), 12, dt); this.weapon.quaternion.multiply(euler(this.tilt * .25, this.tilt * .25, -this.tilt * .3)); this.hands(this.weapon, act); ground(this, KIT, s, dt); this.measure();
  }
  leg(side, hip, knee, foot, pole) {
    const mk = (a, b, n, c) => { const d = b.clone().sub(a).normalize(), rest = REST[c].clone().sub(REST[n]).normalize(); this.set(n, ortho(d, pole).multiply(ortho(rest, V(0, 0, 1)).invert())); };
    mk(hip, knee, 'uleg' + side, 'lleg' + side); mk(this.P['uleg' + side].clone().add(knee).sub(hip), foot, 'lleg' + side, 'foot' + side);
  }
  hands(weapon, act) { grip(this, weapon, act, V(-.75, -1, -.15), V(.55, -1, -.1)); }
  // Hit zones in world space, taken from the pose that was actually drawn.
  measure() {
    const m = this.matrix, put = (out, n, x = 0, y = 0, z = 0) => out.set(x, y, z).applyQuaternion(this.R[n]).add(this.P[n]).applyMatrix4(m);
    if (!this.areas) { const z = (zone, r, from, to) => ({ zone, r, from, to, a: keep(V()), b: keep(V()) }); this.head = keep(V()); this.areas = [z('head', .118, ['head', 0, .05, .045], ['head', 0, .13, .035]), z('chest', .175, ['spine1'], ['chest', 0, .2, .01]), z('body', .165, ['hips', 0, -.03, 0], ['spine1'])]; for (const s of 'LR') this.areas.push(z('limb', .07, ['uarm' + s], ['larm' + s]), z('limb', .06, ['larm' + s], ['hand' + s]), z('limb', .095, ['uleg' + s], ['lleg' + s]), z('limb', .075, ['lleg' + s], ['foot' + s])); }
    if (joints && !this.fitted) {
      const [head,chest,body] = this.areas;
      head.r = .124; head.from = ['head',0,.09,-.01]; head.to = ['head',0,.17,-.02];
      chest.from = body.to = ['spine1',0,.06,0]; this.fitted = true;
    }
    for (const z of this.areas) { put(z.a, ...z.from); put(z.b, ...z.to); } put(this.head, 'head', 0, joints ? .125 : .09, .04); this.zones = this.areas;
  }
}
}
export const Pose = makePose();
// Puts both hands on the weapon. The weapon is in the rig's model space, barrel along its local -Z.
function grip(rig, weapon, p, poleR, poleL) {
  const w = weapon.userData, q = weapon.quaternion, at = (x, y, z) => V(x, y, z).multiply(weapon.scale).applyQuaternion(q).add(weapon.position), d = (x, y, z) => V(x, y, z).applyQuaternion(q);
  const turn = (a, b, k) => d(...a).lerp(d(...b), k), hold = [[.45, -.3, -1], [0, 1, -.1]], under = [[.9, .45, -.3], [.1, .1, -1]], [a, t] = w.pistol ? hold : under; // hand directions: around a handle, or under the fore-end
  rig.arm('R', at(...p.r), turn([-.25, -.12, -1], [-.8, .2, -.6], p.rk), turn([0, 1, -.1], [0, .8, .5], p.rk), poleR);
  rig.arm('L', at(...p.l), turn(a, hold[0], p.lk), turn(t, hold[1], p.lk), poleL, w.pistol ? 1.05 : .9 + p.lk * .1, 1 - p.lk);
}
