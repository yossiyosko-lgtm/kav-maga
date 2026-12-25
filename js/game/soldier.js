// The human character: procedural animation, two-handed weapon IK, ragdoll and per-limb hit zones.
// Bones in assets/soldier.glb have identity rest rotations; the model faces +Z and its left side is +X.
import * as THREE from 'three';
import { supportShoulder, fitSupportWrist } from '../sim/support-hand.js';
import { liftOff, lowered, stayOut } from '../sim/reach.js';
import { ground } from '../sim/lying.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { lit } from './light.js';
import { rest, reloadPose, movePart } from './weaponanim.js';
// One pose takes hundreds of vectors that live for a moment. V, Q and clone() hand them out from a ring and use them again, so the browser has no garbage to clean in the middle of a fight.
// Whatever has to stay longer than one calculation goes through keep().
class Vec extends THREE.Vector3 { clone() { return V(this.x, this.y, this.z); } }
class Quat extends THREE.Quaternion { clone() { return Q().copy(this); } }
const RING = 4096, vs = Array.from({ length: RING }, () => new Vec()), qs = Array.from({ length: RING }, () => new Quat()); let vi = 0, qi = 0;
const V = (x = 0, y = 0, z = 0) => { const v = vs[vi = (vi + 1) % RING]; v.x = x; v.y = y; v.z = z; return v; }, Q = () => qs[qi = (qi + 1) % RING].set(0, 0, 0, 1), keep = a => (a.isVector3 ? new Vec() : new Quat()).copy(a);
const { clamp, lerp, smoothstep } = THREE.MathUtils, X = keep(V(1)), Y = keep(V(0, 1)), TAU = Math.PI * 2;
const turned = new THREE.Euler(), euler = (x, y = 0, z = 0) => Q().setFromEuler(turned.set(x, y, z, 'YXZ'));
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const sphere = new THREE.Sphere(keep(V()), 1.5), up = keep(V()), OVER = {}; let base, maps = {}, blob;
// The measures of the body in work: where the joints stand at rest, how long the limbs are, how the hands lie. Every character has its own set (kit), and use() puts it in place before any calculation.
let REST, LEN, HAND; const use = kit => { REST = kit.REST; LEN = kit.LEN; HAND = kit.HAND; };

// Cheap lit materials, shared by everybody who has the same colours. All people use the same pictures: a different tone costs no download.
const made = new Map(), BRIGHT = { skin: 1.75, cloth: 1.35, gear: 1.35 };
function material(name, tint = 0xffffff) {
  const key = name + tint; if (made.has(key)) return made.get(key); const { map, normalMap } = maps[name], m = new THREE.MeshPhongMaterial({ map, normalMap, color: new THREE.Color(tint).multiplyScalar(BRIGHT[name] ?? 1), vertexColors: name === 'gear' || name === 'team', specular: name === 'eyes' ? 0x888888 : name === 'skin' ? 0x1c1a19 : 0x0b0b0b, shininess: name === 'eyes' ? 220 : name === 'skin' ? 22 : 6, side: name === 'gear' || name === 'team' ? THREE.DoubleSide : THREE.FrontSide });
   lit(m, 'body', { gloss: { skin: .28, eyes: .95, cloth: .04 }[name], skin: name === 'skin', cloth: name === 'cloth', vertexGloss: m.vertexColors }); made.set(key, m); return m;
}
// The file stores positions as small whole numbers, for a short download. Graphics drivers on Windows are slow with that format, so it becomes plain numbers here.
// three.js also wants to know how far every body reaches, and works it out from each of its 45,000 corners the first time that body is drawn, in the middle of a fight. One answer fits all (it only decides who is drawn first).
function unpack(o) { const g = o.geometry; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.3); for (const n of ['position', 'normal']) { const a = g.attributes[n], f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); } g.setAttribute(n, new THREE.BufferAttribute(f, 3)); } }
const gunDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); // its own, because the one inside three.js would change program between bodies and weapons in every frame
const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); // seen only by the sun: a light copy of the body that throws the shadow
const TONES = [0xffffff, 0xf6e9e0, 0xe2cabb, 0xc4a694, 0x93705d, 0xf0ddd0], DRESS = { a: [0xffffff, 0xf3efe4, 0xe6ead9], b: [0x8f9aa6, 0x86909a, 0x99a0a3] };
export async function loadSoldier(progress) {
  const gltf = await new GLTFLoader().loadAsync('assets/soldier.glb', progress), template = gltf.scene, REST = {}; template.updateMatrixWorld(true);
  template.traverse(o => { if (o.isBone) { REST[o.name] = keep(o.getWorldPosition(V())); OVER[o.name] = o.parent.isBone ? o.parent.name : null; } if (o.isMesh) { const n = o.material.name; unpack(o); maps[n] ??= o.material; if (maps[n].map) maps[n].map.anisotropy = 4; o.frustumCulled = false; o.receiveShadow = true; if (o.name === 'mesh_shadow') { o.material = ghost; o.castShadow = true; o.receiveShadow = false; } else o.material = material(n); } });
  base = measures(template, REST);
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  blob = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}
// scene: a loaded character. REST: the place of each bone at rest, by the names of soldier.glb. drop: how much lower than the soldier's shoulder this one holds the weapon
export function measures(scene, REST, drop = V()) {
  const LEN = {}, HAND = {};
  for (const s of 'LR') {
    LEN['arm' + s] = [REST['uarm' + s].distanceTo(REST['larm' + s]), REST['larm' + s].distanceTo(REST['hand' + s])];
    LEN['leg' + s] = [REST['uleg' + s].distanceTo(REST['lleg' + s]), REST['lleg' + s].distanceTo(REST['foot' + s])];
    const h = REST['hand' + s], a = REST['fing1' + s].clone().sub(h).normalize(), t = REST['index1' + s].clone().sub(REST['fing1' + s]); t.addScaledVector(a, -t.dot(a)).normalize();
    const n = V().crossVectors(a, t); if (s === 'R') n.negate(); /* where the palm looks: the fingers close towards it */ HAND[s] = { a: keep(a), t: keep(t), n: keep(n), inv: keep(basis(a, t).invert()) };
  }
  return { scene, REST, LEN, HAND, drop: keep(drop) };
}
const frame = new THREE.Matrix4();
function basis(a, t) { const m = frame, z = V().crossVectors(a, t); return Q().setFromRotationMatrix(m.makeBasis(a, t, z)); }
function ortho(a, t) { a = a.clone().normalize(); t = t.clone().addScaledVector(a, -t.dot(a)).normalize(); return basis(a, t); }
// Middle joint of a two-bone chain. pole = the direction the joint bends towards.
function bend(root, target, [l1, l2], pole) {
  const d = target.clone().sub(root); let len = d.length(); d.normalize(); const max = (l1 + l2) * .999; if (len > max) { len = max; target.copy(root).addScaledVector(d, len); } len = Math.max(len, Math.abs(l1 - l2) + .02);
  const c = clamp((l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), -1, 1), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return root.clone().addScaledVector(d, l1 * c).addScaledVector(p, l1 * Math.sqrt(1 - c * c));
}
// R and P hold the turn and the place of every bone, measured from the person and not from the bone above it. That is also what the graphics card needs, so they go straight into its table
// (skeleton.update), only when the pose really changed. The thirty bone objects of three.js stay out of the scene: walking through them for twelve people cost more than the animation itself.
class Rig {
  constructor(meshes, kit = base) {
    use(kit); this.kit = kit; this.group = new THREE.Group(); this.model = clone(kit.scene); this.model.rotation.y = Math.PI; this.group.add(this.model); this.P = {}; this.R = {}; this.mesh = { near: [], far: [] };
    const roots = []; this.model.traverse(o => { if (o.isBone && !o.parent.isBone) roots.push(o); }); for (const n in REST) { this.R[n] = keep(Q()); this.P[n] = keep(REST[n]); }
    const drop = []; this.model.traverse(o => { if (!o.isMesh) return; if (o.name === 'mesh_shadow' && !meshes) { this.caster = o; o.visible = false; return; } const far = o.name.startsWith('mesh_lod'), k = o.name.replace('mesh_', '').replace('lod_', ''); if (meshes && (far || !meshes.includes(k))) return drop.push(o); this.mesh[far ? 'far' : 'near'].push(o); }); drop.forEach(o => o.removeFromParent());
    const parts = [...this.mesh.near, ...this.mesh.far, ...(this.caster ? [this.caster] : [])]; const { skeleton } = parts[0], order = skeleton.bones.map((b, i) => { const [r, p] = this.joint(b.name); return { r, p, e: skeleton.boneInverses[i].elements }; }); // one table per character
    for (const o of parts) { o.skeleton = skeleton; o.bindMode = THREE.DetachedBindMode; o.bindMatrix.identity(); o.bindMatrixInverse.identity(); this.model.add(o); o.matrix.identity(); o.matrixAutoUpdate = false; o.updateMatrixWorld = THREE.Object3D.prototype.updateMatrixWorld; } for (const o of roots) o.removeFromParent();
    this.moved = true; skeleton.update = () => {
      if (!this.moved) return; this.moved = false; const out = skeleton.boneMatrices; let k = 0;
      for (const { r, p, e } of order) {
        const x = r._x, y = r._y, z = r._z, w = r._w, a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - w * z), c = 2 * (x * z + w * y), d = 2 * (x * y + w * z), f = 1 - 2 * (x * x + z * z), g = 2 * (y * z - w * x), h = 2 * (x * z - w * y), i = 2 * (y * z + w * x), j = 1 - 2 * (x * x + y * y);
        for (let n = 0; n < 16; n += 4, k += 4) { const u = e[n], v = e[n + 1], t = e[n + 2]; out[k] = a * u + b * v + c * t; out[k + 1] = d * u + f * v + g * t; out[k + 2] = h * u + i * v + j * t; out[k + 3] = 0; } out[k - 4] += p.x; out[k - 3] += p.y; out[k - 2] += p.z; out[k - 1] = 1;
      } if (skeleton.boneTexture) skeleton.boneTexture.needsUpdate = true;
    };
  }
  joint(name) { return [this.R[name], this.P[name]]; } // which turn and place move a bone of the drawn model
  // World (model-space) rotation of a bone; position follows from its parent.
  set(n, q) { this.R[n].copy(q); const p = OVER[n]; if (p) this.P[n].copy(REST[n]).sub(REST[p]).applyQuaternion(this.R[p]).add(this.P[p]); return this; }
  dir(n, child, d, twistFrom) { const base = this.R[twistFrom ?? OVER[n]], rest = REST[child].clone().sub(REST[n]).normalize(), loc = d.clone().normalize().applyQuaternion(base.clone().invert()); this.set(n, base.clone().multiply(Q().setFromUnitVectors(rest, loc))); }
  flush() { this.moved = true; }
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
    const c = V().crossVectors(H.a, H.n), f = (n, p, k) => this.set(n + s, this.R[p + s].clone().multiply(Q().setFromAxisAngle(c, k * curl))); f('fing1', 'hand', 1.05); f('fing2', 'fing1', 1.15); f('index1', 'hand', s === 'R' ? .14 : .95); f('index2', 'index1', s === 'R' ? .82 : 1.05); /* the right one lies along the weapon and bends only at the trigger */ const T = THUMB[s === 'R' || curl > 1 ? 'grip' : 'under'], out = REST['thumb2' + s].clone().sub(REST['thumb1' + s]).normalize(); // the thumb goes over to the other side of what the hand holds, and lies along it
    for (const [i, n] of ['thumb1', 'thumb2'].entries()) { const [x, y, z] = T[i], to = H.a.clone().multiplyScalar(x).addScaledVector(H.t, y).addScaledVector(H.n, z).normalize(); this.set(n + s, q.clone().multiply(Q().setFromUnitVectors(out, to))); }
  }
}
const THUMB = { grip: [[.35, 0, .94], [.88, -.12, .46]], under: [[.45, .25, .86], [.42, .35, .84]] }; // directions of its two parts: along the fingers, towards the thumb side, where the palm looks

export class Soldier extends Rig {
  static lazy = 0; // a slow processor: poses further away are worked out less often
  // look: { team, seed }. The seed decides the face, so every player sees the same person without sending anything.
  constructor(color, weapon, look = {}) {
    super(null, look.kit); this.take(weapon); this.phase = Math.random(); this.vf = this.vs = this.move = this.air = this.cr = this.sl = this.ready = this.ln = 0; this.flinch = keep(V()); this.kick = 0; this.lastYaw = null; this.turn = 0; this.zones = []; this.steps = 0;
    const h = Math.imul((look.seed ?? 0) + 11, 2654435761) >>> 0, any = (n, k) => (h >>> k) % n, kit = any(4, 5), dress = DRESS[look.team] ?? DRESS.a, cloth = dress[any(3, 9)], wear = { wrap: kit === 1 || kit === 2, glasses: kit === 2 || kit === 3 }; // bare face, face wrap, both, glasses
    if (this.kit === base) for (const list of Object.values(this.mesh)) for (let i = list.length - 1; i >= 0; i--) { const o = list[i], k = o.name.replace('mesh_', '').replace('lod_', ''); if (wear[k] === false) { o.removeFromParent(); list.splice(i, 1); } else if (k === 'team') { o.material = material('team', color); o.material.emissive.set(color); o.material.emissiveIntensity = .3; } else if (k === 'skin') o.material = material('skin', TONES[any(6, 13)]); else if (k !== 'eyes') o.material = material(k === 'cloth' || k === 'sleeves' ? 'cloth' : 'gear', cloth); }
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(.95, .95), blob); this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = .02; this.group.add(this.shadow); this.detail(0);
  }
  static near = 7.5; // metres. World.resize() brings it closer when the picture has fewer pixels: a body of 60,000 triangles that is 60 pixels tall only costs time
  detail(dist) { const far = this.far = dist > Soldier.near * (this.far ? .95 : 1.05); /* a small gap between the two ways, so that nobody at the border changes back and forth */ for (const o of this.mesh.near) o.visible = !far; for (const o of this.mesh.far) o.visible = far; }
  // Skip drawing whoever is outside the camera's view or behind walls.
  get at() { return this.rag ? this.rag.p.hips.x : this.group.position; }
  cull(frustum, root, world, dt) {
    this.world = world; // also for the fall: a body stops at walls
    sphere.center.copy(this.at); if (!this.rag) sphere.center.y += .95; let seen = frustum.intersectsSphere(sphere);
    if (seen && world.opaque) { this.turns = (this.turns ?? 0) + 1; const eye = world.camera.position, behind = this.rag ? !Object.values(this.rag.p).some(q => world.clear(eye, up.copy(q.x).setY(q.x.y + .1))) : world.hidden(this.at, this.group.rotation.y, this.turns); this.lost = behind ? (this.lost ?? 1) + dt : 0; if (this.lost > .25) seen = false; } // a moment of grace, against flicker
    if (seen !== !!this.group.parent) seen ? root.add(this.group) : this.group.removeFromParent(); this.seen = seen; }
  take(weapon) { this.weapon?.removeFromParent(); this.weapon = weapon; if (weapon.userData.parts) { const { body } = weapon.userData.parts; body.castShadow = true; body.customDepthMaterial = gunDepth; } this.model.add(weapon); }
  shot() { this.kick = 1; }
  hit(dir, power) { this.flinch.addScaledVector(dir.clone().applyAxisAngle(Y, -this.group.rotation.y + Math.PI), power); }
  // Goes along with the feet without bending anything: the body as it was, and where it can be hit
  follow(x, y, z) { const g = this.group.position, dx = x - g.x, dy = y - g.y, dz = z - g.z; g.set(x, y, z); for (const h of this.zones) for (const q of [h.a, h.b]) { q.x += dx; q.y += dy; q.z += dz; } if (!this.head) return; this.head.x += dx; this.head.y += dy; this.head.z += dz; }
  // s: { feet, yaw, pitch, vel, ground, crouch, slide, engaged, sprint, reload, block (reach.js), down, lie, saving (lying.js) }
  pose(s, dt, dist = 0) {
    // Far or unseen characters refresh their bones less often; position and hit zones still move every frame.
    this.owed = (this.owed || 0) + dt; const lazy = Soldier.lazy, every = this.rag || !this.zones.length ? 1 : this.seen === false ? 3 + lazy : dist > 16 ? 2 + (lazy >> 1) : dist > 7.5 && lazy ? 2 : 1;
    if ((this.tick = (this.tick || 0) + 1) % every && this.owed < .13) return this.follow(s.feet.x, s.feet.y, s.feet.z); // (but when pictures are very late, once for each picture)
    dt = Math.min(.1, this.owed); this.owed = 0; use(this.kit);
    this.rag = null; this.shadow.visible = true; this.group.position.copy(s.feet); this.group.rotation.y = s.yaw;
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), f = -s.vel.x * sy - s.vel.z * cy, l = -s.vel.x * cy + s.vel.z * sy; // forward / left speed
    this.vf = damp(this.vf, f, 12, dt); this.vs = damp(this.vs, l, 12, dt); const v = Math.hypot(this.vf, this.vs), mv = smoothstep(v, .15, 1.2), run = clamp(v / 7, 0, 1);
    this.air = damp(this.air, s.ground ? 0 : 1, 10, dt); this.cr = damp(this.cr, s.crouch || 0, 12, dt); this.sl = damp(this.sl, s.slide ? 1 : 0, 14, dt); this.ln = damp(this.ln, s.lean || 0, 16, dt); this.ready = damp(this.ready, s.engaged ? 1 : s.sprint ? -1 : 0, 9, dt); this.kick = damp(this.kick, 0, 18, dt); this.flinch.multiplyScalar(Math.exp(-7 * dt)); this.t = (this.t ?? Math.random() * 9) + dt;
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
    this.supportGrip = this.kit === base && !this.weapon.userData.pistol;
    this.set('clavL', this.supportGrip ? supportShoulder(this.R.chest) : this.R.chest); this.set('clavR', this.R.chest);
    const w = this.weapon.userData, r = this.ready, down = clamp(1 - Math.abs(r) * (r > 0 ? 1 : 0), 0, 1);
    const pocket = V(-.105, 1.445 + .055 * Math.max(0, this.ready), .115).add(this.kit.drop).sub(REST.chest).applyQuaternion(this.R.chest).add(this.P.chest);
    // a corner or a window sill beside the weapon, or leaning left: it comes from the right shoulder to under the eye (reach.js)
    this.snug = damp(this.snug ?? 0, s.block < 0 ? 1 : 0, s.block < 0 ? 30 : 5, dt); pocket.x += .13 * Math.max(this.snug, -this.ln); pocket.y += .07 * this.snug;
    // muzzle lowered when nobody is around, and further down when a wall is in its way (reach.js): then the butt is pulled in as well
    this.tuck = damp(this.tuck ?? 0, Math.max(0, s.block || 0), s.block > (this.tuck ?? 0) ? 60 : 9, dt); const near = smoothstep(this.tuck, 0, .12); if (near) pocket.z = lerp(pocket.z, Math.min(pocket.z, .07), near);
    const aim = euler(lowered(-s.pitch + down * .55 + (r < 0 ? -r * .1 : 0) - this.kick * .025, this.tuck, near), (down * .35 + (r < 0 ? -r * .45 : 0)) * (1 - near * .5), this.ln * .2);
    const fwd = V(0, 0, 1).applyQuaternion(aim); this.weapon.position.copy(pocket).addScaledVector(fwd, w.butt - this.kick * .035).add(V(0, -.02 - down * .05, 0)); if (s.ground) this.weapon.position.addScaledVector(fwd, -liftOff(w.id, this.weapon.position.y, fwd.y)); this.weapon.quaternion.copy(aim).multiply(Q().setFromAxisAngle(Y, Math.PI));
    const act = s.reload ? reloadPose(w, s.reload, s.empty) : rest(w);
    // left arm swings a grenade
    if (s.toss < 1 && !s.reload) { const t = s.toss, on = Math.min(1, t * 7) * Math.min(1, (1 - t) * 4), k = Math.min(1, Math.max(0, t - .15) * 2.6), to = [-.28 + .1 * k, (.32 - .12 * k) * (1 - near * .9), .3 - .85 * k]; act.l = act.l.map((v, i) => v + (to[i] - v) * on); act.lk = on; }
    movePart(this.weapon, act); this.tilt = damp(this.tilt ?? 0, act.tilt * (1 - near * .8), 12, dt); this.weapon.quaternion.multiply(euler(this.tilt * .25, this.tilt * .25, -this.tilt * .3)); this.hands(this.weapon, act); ground(this, this.kit, s, dt); this.flush(); this.model.updateWorldMatrix(true, false); this.measure();
  }
  leg(side, hip, knee, foot, pole) {
    const mk = (a, b, n, c) => { const d = b.clone().sub(a).normalize(), rest = REST[c].clone().sub(REST[n]).normalize(); this.set(n, ortho(d, pole).multiply(ortho(rest, V(0, 0, 1)).invert())); };
    mk(hip, knee, 'uleg' + side, 'lleg' + side); mk(this.P['uleg' + side].clone().add(knee).sub(hip), foot, 'lleg' + side, 'foot' + side);
  }
  hands(weapon, act) { grip(this, weapon, act, V(-.75, -1, -.15), V(.55, -1, -.1)); }
  // Hit zones in world space, taken from the pose that was actually drawn.
  measure() {
    const m = this.model.matrixWorld, put = (out, n, x = 0, y = 0, z = 0) => out.set(x, y, z).applyQuaternion(this.R[n]).add(this.P[n]).applyMatrix4(m);
    if (!this.areas) { const z = (zone, r, from, to) => ({ zone, r, from, to, a: keep(V()), b: keep(V()) }); this.head = keep(V()); this.areas = [z('head', .118, ['head', 0, .05, .045], ['head', 0, .13, .035]), z('chest', .175, ['spine1'], ['chest', 0, .2, .01]), z('body', .165, ['hips', 0, -.03, 0], ['spine1'])]; for (const s of 'LR') this.areas.push(z('limb', .07, ['uarm' + s], ['larm' + s]), z('limb', .06, ['larm' + s], ['hand' + s]), z('limb', .095, ['uleg' + s], ['lleg' + s]), z('limb', .075, ['lleg' + s], ['foot' + s])); }
    for (const z of this.areas) { put(z.a, ...z.from); put(z.b, ...z.to); } put(this.head, 'head', 0, .09, .04); this.zones = this.areas;
  }
  muzzle() { return this.weapon.localToWorld(new THREE.Vector3(0, .01, this.weapon.userData.muzzle)); }

  // --- verlet ragdoll ---
  die(vel, push, at, floorAt) {
    const m = this.model.matrixWorld, names = ['hips', 'neck', 'head', 'uarmL', 'uarmR', 'larmL', 'larmR', 'handL', 'handR', 'ulegL', 'ulegR', 'llegL', 'llegR', 'footL', 'footR'], p = {};
    for (const n of names) { const pos = (n === 'head' ? V(0, .1, .02).applyQuaternion(this.R.head).add(this.P.head) : this.P[n].clone()).applyMatrix4(m), near = Math.exp(-((pos.distanceTo(at ?? pos) / .3) ** 2)), v = vel.clone().multiplyScalar(.8).addScaledVector(push, .5 + 2.2 * near); if (/lleg/.test(n)) v.addScaledVector(V(-Math.sin(this.group.rotation.y), 0, -Math.cos(this.group.rotation.y)), 1.1); p[n] = { x: keep(pos), o: keep(pos.clone().addScaledVector(v, -1 / 60)), r: n === 'head' ? .11 : n === 'hips' || n === 'neck' || n.startsWith('uarm') ? .12 : .06, f: floorAt(pos) }; }
    // Nobody's hand starts on the other side: every joint is measured from the middle of the body, which always stands in the open
    if (this.world) for (const q of Object.values(p)) { const mid = V(this.group.position.x, q.x.y, this.group.position.z), was = q.x.clone(); stayOut(this.world, mid, q.x, .03); q.o.add(q.x.clone().sub(was)); q.s = keep(q.x); }
    const link = (a, b, k = 1, min = 0) => ({ a: p[a], b: p[b], d: p[a].x.distanceTo(p[b].x), k, min }), L = [];
    for (const [a, b] of [['hips', 'neck'], ['neck', 'head'], ['neck', 'uarmL'], ['neck', 'uarmR'], ['uarmL', 'uarmR'], ['hips', 'ulegL'], ['hips', 'ulegR'], ['ulegL', 'ulegR'], ['uarmL', 'ulegL'], ['uarmR', 'ulegR'], ['uarmL', 'ulegR'], ['uarmR', 'ulegL'], ['hips', 'uarmL'], ['hips', 'uarmR'], ['head', 'uarmL'], ['head', 'uarmR']]) L.push(link(a, b));
    for (const s of 'LR') { L.push(link('uarm' + s, 'larm' + s), link('larm' + s, 'hand' + s), link('uleg' + s, 'lleg' + s), link('lleg' + s, 'foot' + s)); L.push({ ...link('uarm' + s, 'hand' + s), min: .24 }, { ...link('uleg' + s, 'foot' + s), min: .42 }, { ...link('hand' + s, 'hips'), min: .2 }); } L.push({ ...link('llegL', 'llegR'), min: .16 }, { ...link('footL', 'footR'), min: .14 });
    this.rag = { p, L, acc: 0, age: 0, floorAt }; this.shadow.visible = false; this.zones = [];
    const wq = this.weapon.getWorldQuaternion(Q()); this.drop = { pos: keep(this.weapon.getWorldPosition(V())), q: keep(wq), v: vel.clone().multiplyScalar(.5).addScaledVector(push, .4).add(V(0, .6, 0)), spin: 1 };
  }
  // The dropped weapon: its middle stops at walls, and an end that would stick into one pushes the whole weapon back
  clearGun(w) {
    w.s ??= keep(V(this.group.position.x, w.pos.y, this.group.position.z)); if (stayOut(this.world, w.s, w.pos, .06)) { w.v.x *= .3; w.v.z *= .3; }
    const { muzzle, butt } = this.weapon.userData; for (const z of [muzzle, butt * (this.weapon.userData.pistol ? .25 : 1)]) { const end = V(0, .01, z).applyQuaternion(w.q).add(w.pos), free = end.clone(); if (stayOut(this.world, w.pos, free, .02)) w.pos.add(free.sub(end).setY(0)); }
    w.s.copy(w.pos);
  }
  fall(dt) {
    const g = this.rag; if (!g || g.age > 2.2) return; use(this.kit); g.acc = Math.min(.25, g.acc + dt); g.age += dt; const P = Object.values(g.p);
    while (g.acc >= 1 / 60) {
      g.acc -= 1 / 60; for (const q of P) { const v = q.x.clone().sub(q.o).multiplyScalar(.985); q.o.copy(q.x); q.x.add(v); q.x.y -= 9.8 / 3600; if (Math.abs(q.x.x - q.o.x) + Math.abs(q.x.z - q.o.z) > .02) q.f = g.floorAt(q.x, q.f); }
      for (let i = 0; i < 7; i++) { for (const { a, b, d, min } of g.L) { const e = b.x.clone().sub(a.x), len = e.length() || 1e-4; if (min && len >= min) continue; e.multiplyScalar((len - (min || d)) / len * .5); a.x.add(e); b.x.sub(e); }
        for (const q of P) if (q.x.y < q.f + q.r) { q.x.y = q.f + q.r; q.o.x = lerp(q.o.x, q.x.x, .35); q.o.z = lerp(q.o.z, q.x.z, .35); q.o.y = q.x.y; } }
      if (this.world) for (const q of P) { if (Math.abs(q.x.x - q.s.x) + Math.abs(q.x.y - q.s.y) + Math.abs(q.x.z - q.s.z) < .002) continue; if (stayOut(this.world, q.s, q.x, Math.min(q.r, .08))) q.o.lerp(q.x, .5); q.s.copy(q.x); }
      const w = this.drop, fl = g.p.hips.f; if (w.pos.y > fl + .05) { w.v.y -= 9.8 / 60; w.pos.addScaledVector(w.v, 1 / 60); w.q.premultiply(Q().setFromAxisAngle(X, .05 * w.spin)); } else { w.pos.y = fl + .045; const flat = Q().setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(w.q, 'YXZ').y, Math.PI / 2, 'YXZ')); w.q.slerp(flat, .25); }
      if (this.world) this.clearGun(w);
    }
    this.group.position.set(0, 0, 0); this.group.rotation.y = Math.PI; this.group.updateMatrixWorld(true); // model space == world space while on the ground
    const x = n => g.p[n].x, lat = x('uarmL').clone().sub(x('uarmR')).normalize(), up = x('neck').clone().sub(x('hips')).normalize(), chest = basis2(lat, up), hl = x('ulegL').clone().sub(x('ulegR')).normalize(), hips = basis2(hl, up);
    this.P.hips.copy(x('ulegL')).add(x('ulegR')).multiplyScalar(.5).add(V(0, REST.hips.y - REST.ulegL.y, REST.hips.z - REST.ulegL.z).applyQuaternion(hips)); this.set('hips', hips); this.set('spine', hips.clone().slerp(chest, .35)); this.set('spine1', hips.clone().slerp(chest, .7)); this.set('chest', chest); this.dir('neck', 'head', x('head').clone().sub(x('neck'))); this.set('head', this.R.neck);
    for (const s of 'LR') {
      this.set('clav' + s, chest); this.dir('uarm' + s, 'larm' + s, x('larm' + s).clone().sub(x('uarm' + s))); this.dir('larm' + s, 'hand' + s, x('hand' + s).clone().sub(x('larm' + s))); this.set('hand' + s, this.R['larm' + s]); const c = V().crossVectors(HAND[s].a, HAND[s].n);
      for (const [n, q, k] of [['fing1', 'hand', .5], ['fing2', 'fing1', .6], ['index1', 'hand', .35], ['index2', 'index1', .5], ['thumb1', 'hand', .2], ['thumb2', 'thumb1', .3]]) this.set(n + s, this.R[q + s].clone().multiply(Q().setFromAxisAngle(c, k)));
      this.dir('uleg' + s, 'lleg' + s, x('lleg' + s).clone().sub(x('uleg' + s))); this.dir('lleg' + s, 'foot' + s, x('foot' + s).clone().sub(x('lleg' + s))); this.set('foot' + s, this.R['lleg' + s].clone().multiply(euler(.35))); this.set('toe' + s, this.R['foot' + s]);
    }
    this.weapon.position.copy(this.drop.pos); this.weapon.quaternion.copy(this.drop.q); this.flush();
  }
}
export { V, Q, keep, euler, damp, bend, ortho, grip, use, unpack };
function basis2(lat, up) { const z = V().crossVectors(lat, up).normalize(), u = V().crossVectors(z, lat).normalize(); return Q().setFromRotationMatrix(frame.makeBasis(lat, u, z)); }
// Puts both hands on the weapon. The weapon is in the rig's model space, barrel along its local -Z.
function grip(rig, weapon, p, poleR, poleL) {
  const w = weapon.userData, q = weapon.quaternion, at = (x, y, z) => V(x, y, z).multiply(weapon.scale).applyQuaternion(q).add(weapon.position), d = (x, y, z) => V(x, y, z).applyQuaternion(q);
  const turn = (a, b, k) => d(...a).lerp(d(...b), k), hold = [[.45, -.3, -1], [0, 1, -.1]], under = [[.9, .45, -.3], [.1, .1, -1]], [a, t] = w.pistol ? hold : under; // hand directions: around a handle, or under the fore-end
  rig.arm('R', at(...p.r), turn([-.25, -.12, -1], [-.8, .2, -.6], p.rk), turn([0, 1, -.1], [0, .8, .5], p.rk), poleR);
  rig.arm('L', at(...p.l), turn(a, hold[0], p.lk), turn(t, hold[1], p.lk), poleL, w.pistol ? 1.05 : .9 + p.lk * .1, 1 - p.lk);
}

// First-person arms: same sleeves and gloves, shoulders fixed just outside the view.
export class Arms extends Rig {
  constructor(kit, meshes = ['sleeves', 'gloves']) { super(meshes, kit); this.group.scale.setScalar(.8); this.group.position.set(0, -1.44, -.12); this.tmp = new THREE.Object3D(); for (const n of ['hips', 'spine', 'spine1', 'chest', 'neck', 'head', 'clavL', 'clavR']) this.set(n, Q()); const reach = V(-.1, -.06, .3); this.P.clavL.add(reach); } // left shoulder forward, so the hand reaches the fore-end
  update(gunRoot, gun, act) {
    // gun transform in camera space -> rig model space
    use(this.kit);
    const t = this.tmp, s = this.group.scale.x, turn = Q().setFromAxisAngle(Y, Math.PI); t.userData = gun.userData; t.quaternion.copy(turn).multiply(gunRoot.quaternion); t.position.copy(gunRoot.position).sub(this.group.position).divideScalar(s).applyQuaternion(turn); t.scale.copy(gunRoot.scale).divideScalar(s);
    grip(this, t, act, V(-.8, -1, -.2), V(.7, -1, -.2)); this.flush();
  }
}
// Distance along a unit ray to a capsule, or Infinity.
export function rayCapsule(o, d, a, b, r) {
  const ba = b.clone().sub(a), oa = o.clone().sub(a), bb = ba.dot(ba), bd = ba.dot(d), bo = ba.dot(oa), od = d.dot(oa), oo = oa.dot(oa), A = bb - bd * bd; let B = bb * od - bo * bd, C = bb * oo - bo * bo - r * r * bb, h = B * B - A * C;
  if (A > 1e-9 && h >= 0) { const t = (-B - Math.sqrt(h)) / A, y = bo + t * bd; if (y > 0 && y < bb) return t > 0 ? t : Infinity; }
  let best = Infinity; for (const c of [a, b]) { const oc = o.clone().sub(c); B = d.dot(oc); C = oc.dot(oc) - r * r; h = B * B - C; if (h > 0) { const t = -B - Math.sqrt(h); if (t > 0) best = Math.min(best, t); } } return best;
}
