// Extra characters beside the soldiers of soldier.js. Each comes from a folder under assets/characters/ that art/build_person.py packed, with recorded clips: Idle, Walk, Run, Talk, Wave, and a face that moves.
// In a fight the game's own pose holds and aims the weapon, crouches, slides, loads and falls. The clips do the rest: the legs always, and the whole body while nobody is around, with the weapon carried in the right hand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Soldier, Arms, measures, V, Q, keep, euler, damp, bend, ortho, grip, use, unpack } from './soldier.js';
import { lit } from './light.js';
import { settings } from '../core/settings.js';
const { clamp, lerp, smoothstep } = THREE.MathUtils, Y = new THREE.Vector3(0, 1, 0), TAU = Math.PI * 2;

export const CAST = {
  soldier: { name: 'לוחמי היחידה', about: 'לכל לוחם פנים, מדים וציוד משלו.' },
  arye: { name: 'אריה', about: 'מדי זית, קסדה, משקפיים ואפוד. זז, מדבר ומנופף בתנועות משלו.', dir: 'assets/characters/arye/', full: 'Arye-v8.glb', light: 'Arye-v8-mobile.glb', drop: [0, -.058, -.012], stride: { Walk: 1.49, Run: 1.5 } }, // stride: metres on the ground in one round of the clip
};
export const isCast = id => Object.hasOwn(CAST, id) && !!CAST[id].dir;
const SIDES = { Left: 'L', Right: 'R' }, BONES = { Hips: 'hips', Spine: 'spine1', Chest: 'chest', Neck: 'neck', Head: 'head' }, LIMBS = { Shoulder: 'clav', UpperArm: 'uarm', LowerArm: 'larm', Hand: 'hand', UpperLeg: 'uleg', LowerLeg: 'lleg', Foot: 'foot', Toes: 'toe', Index1: 'index1', Index2: 'index2', Thumb1: 'thumb1', Thumb2: 'thumb2' };
for (const s in SIDES) for (const n in LIMBS) BONES[s + n] = LIMBS[n] + SIDES[s];

// --- loading ---
const kits = {}, wait = {};
const fileOf = id => settings.quality === 'high' ? CAST[id].full : CAST[id].light; // one version at a time: the full one only for strong computers
export const kitOf = id => kits[id];
export function loadCast(id, progress) {
  const file = isCast(id) && fileOf(id); if (!file) return Promise.resolve(null); if (kits[id]?.file === file) return Promise.resolve(kits[id]);
  return wait[file] ??= new GLTFLoader().loadAsync(CAST[id].dir + file, progress).then(g => { const old = kits[id]; kits[id] = prepare(id, file, g); if (old) { old.scene.traverse(o => o.geometry?.dispose()); for (const m of Object.values(old.maps)) { m.map?.dispose(); m.normalMap?.dispose(); } } return kits[id]; }).finally(() => { delete wait[file]; });
}
// Everybody of the cast, ready to be drawn without a stop in the middle of a fight. Whoever fails to load stays an ordinary soldier.
export async function gather(world) {
  for (const id of Object.keys(CAST).filter(isCast)) try {
    const old = kits[id], kit = await loadCast(id); if (kit === old) continue; for (const m of Object.values(kit.maps)) for (const t of [m.map, m.normalMap]) if (t) world.renderer.initTexture(t);
    const one = new Actor(0x2f8fe0, new THREE.Group(), { kit }); await world.renderer.compileAsync(one.group, world.camera, world.scene);
  } catch (e) { console.warn('character', id, e); }
}
// Bare skin inside a sleeve becomes thinner from the wrist up, so that it never comes out through the cloth when the hand bends
function tuck({ geometry: { attributes: { position: p } }, skeleton }, REST) {
  const v = V(), m = skeleton.bones[0].matrixWorld.clone().multiply(skeleton.boneInverses[0]), back = m.clone().invert(); // the file keeps the points in a scale of its own
  for (const s of 'LR') {
    const wrist = REST['hand' + s], d = wrist.clone().sub(REST['larm' + s]), long = d.length(), at = V(); d.divideScalar(long); keep(d);
    for (let i = 0; i < p.count; i++) { at.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m); v.copy(at).sub(wrist); const t = v.dot(d), k = smoothstep(-t, .005, .04) * .55; if (!k || -t > long || v.addScaledVector(d, -t).length() > .07) continue; at.addScaledVector(v, -k).applyMatrix4(back); p.setXYZ(i, at.x, at.y, at.z); }
  }
}
function prepare(id, file, gltf) {
  const scene = gltf.scene, REST = {}, places = {}, over = {}, side = [], maps = {}, skins = []; scene.updateMatrixWorld(true);
  scene.traverse(o => {
    if (o.isBone) { places[o.name] = keep(o.getWorldPosition(V())); over[o.name] = o.parent.isBone ? o.parent.name : null; if (BONES[o.name]) REST[BONES[o.name]] = places[o.name]; }
    if (!o.isMesh) return; const m = o.material; if (o.name !== 'mesh_shadow') maps[m.name] ??= m; unpack(o); if (m.name === 'skin') skins.push(o); o.frustumCulled = false; o.receiveShadow = !/lens|hair|eyes/.test(o.name);
  });
  for (const o of skins) tuck(o, REST);
  // the soldier has three joints in the back and one for three fingers; this body has two and three
  REST.spine = keep(places.Hips.clone().lerp(places.Spine, .5)); for (const s in SIDES) { const l = SIDES[s], mid = k => keep(['Middle', 'Ring', 'Pinky'].reduce((a, n) => a.add(places[s + n + k]), V()).divideScalar(3)); REST['fing1' + l] = mid(1); REST['fing2' + l] = mid(2); for (const n of ['Middle', 'Ring', 'Pinky']) side.push({ name: s + n + 1, turn: 'fing1' + l, over: 'hand' + l, rest: places[s + n + 1], from: REST['hand' + l] }, { name: s + n + 2, turn: 'fing2' + l, over: 'fing1' + l, up: s + n + 1, rest: places[s + n + 2], from: places[s + n + 1] }); }
  for (const t of Object.values(maps)) if (t.map) t.map.anisotropy = 4;
  scene.traverse(o => { if (!o.isMesh) return; if (o.name === 'mesh_shadow') { o.material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); o.castShadow = true; } else if (o.material.name !== 'team') o.material = paint(o.material.name, maps); });
  const kit = { ...measures(scene, REST, V(...CAST[id].drop)), id, file, side, maps, team: new Map() };
  kit.clips = Object.fromEntries(gltf.animations.map(a => [a.name, new Clip(a, over)])); return kit;
}
const BRIGHT = { gear: 1.5, team: 1, skin: 1.55, hair: 1.05, eyes: 1.1 };
function paint(name, maps, color = 0xffffff) {
  const { map, normalMap } = maps[name] ?? {}, m = new THREE.MeshPhongMaterial({ map, normalMap, color: new THREE.Color(color).multiplyScalar(BRIGHT[name] ?? 1), vertexColors: /gear|team|skin/.test(name), specular: { eyes: 0x888888, skin: 0x1c1a19 }[name] ?? 0x0b0b0b, shininess: { eyes: 220, skin: 22 }[name] ?? 6, side: /skin|eyes/.test(name) ? THREE.FrontSide : THREE.DoubleSide });
  if (name === 'hair') m.alphaTest = .34; if (name === 'lens') { m.color.set(0x20242a); m.transparent = true; m.opacity = .1; m.depthWrite = false; m.specular.set(0xffffff); m.shininess = 300; m.forceSinglePass = true; return m; } if (name === 'team') { m.emissive.set(color); m.emissiveIntensity = .3; }
  return lit(m, 'body', { gloss: { skin: .28, eyes: .95, hair: .12 }[name], skin: name === 'skin', cloth: name === 'gear', vertexGloss: name === 'gear' || name === 'team' });
}

// --- clips ---
// All turns are measured from the person, not from the joint above, like in soldier.js. A clip keeps them ready for every recorded picture.
class Clip {
  constructor(a, over) {
    this.name = a.name; const tr = {}; for (const t of a.tracks) { const [n, k] = t.name.split('.'); (tr[n] ??= {})[k] = t; } const { times } = tr.Hips.quaternion; this.n = times.length; this.length = times[this.n - 1]; this.place = tr.Hips.position.values; this.turns = {};
    const q = new THREE.Quaternion(), p = new THREE.Quaternion(), all = {}; for (const n in over) { const own = tr[n]?.quaternion?.values, up = all[over[n]], out = all[n] = new Float32Array(this.n * 4); for (let i = 0; i < this.n * 4; i += 4) { own ? q.fromArray(own, i) : q.identity(); if (up) q.premultiply(p.fromArray(up, i)); q.toArray(out, i); } if (BONES[n]) this.turns[BONES[n]] = out; }
  }
}
const MOVES = Object.values(BONES).filter(n => !/index|thumb/.test(n));
// One picture of a clip, or a mix of a few
class Take {
  constructor() { this.R = {}; for (const n of MOVES) this.R[n] = keep(Q()); this.hips = keep(V()); }
  // w: how much of what was here before gives way
  put(clip, t, w = 1) {
    const x = (t / clip.length % 1 + 1) % 1 * (clip.n - 1), i = Math.floor(x), f = x - i, j = Math.min(i + 1, clip.n - 1);
    for (const n of MOVES) { const a = clip.turns[n], r = this.R[n], k = i * 4, l = j * 4, s = a[k] * a[l] + a[k + 1] * a[l + 1] + a[k + 2] * a[l + 2] + a[k + 3] * a[l + 3] < 0 ? -f : f, g = 1 - f; const q = Q(); q._x = a[k] * g + a[l] * s; q._y = a[k + 1] * g + a[l + 1] * s; q._z = a[k + 2] * g + a[l + 2] * s; q._w = a[k + 3] * g + a[l + 3] * s; q.normalize(); w >= 1 ? r.copy(q) : r.slerp(q, w); }
    const h = clip.place, p = V(lerp(h[i * 3], h[j * 3], f), lerp(h[i * 3 + 1], h[j * 3 + 1], f), lerp(h[i * 3 + 2], h[j * 3 + 2], f)); w >= 1 ? this.hips.copy(p) : this.hips.lerp(p, w); return this;
  }
}
const take = new Take(), other = new Take(); // work places: one person is worked out at a time
const mirrored = q => { const r = Q(); r._x = q._x; r._y = -q._y; r._z = -q._z; r._w = q._w; return r; }, across = n => n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L');

// Three fingers that the soldier moves as one: same turn, each around its own joint
const fingers = Base => class extends Base {
  joint(name) { if (BONES[name]) return super.joint(BONES[name]); const s = this.kit.side.find(s => s.name === name); this.own ??= {}; return [this.R[s.turn], this.own[name] = keep(s.rest)]; }
  flush() { for (const s of this.kit.side) this.own[s.name].copy(s.rest).sub(s.from).applyQuaternion(this.R[s.over]).add(s.up ? this.own[s.up] : this.P[s.over]); super.flush(); }
};
const LEFT = ['uarmL', 'larmL', 'handL'], FING = ['fing1', 'fing2', 'index1', 'index2', 'thumb1', 'thumb2'];
const ACTS = { Wave: 2.5, Talk: 3.2 }; // seconds

export class Actor extends fingers(Soldier) {
  constructor(color, weapon, look) {
    super(color, weapon, look); this.who = this.kit.id; this.free = 1; this.acting = null; this.faces = []; this.mood = {}; this.blink = 1 + Math.random() * 3; this.clock = 0;
    this.mesh.near = this.mesh.near.filter(o => { if (!/sleeves|fp/.test(o.name)) return true; o.removeFromParent(); return false; }); // those are for the first-person view
    let team = this.kit.team.get(color); if (!team) this.kit.team.set(color, team = paint('team', this.kit.maps, color));
    for (const o of [...this.mesh.near, ...this.mesh.far]) { if (/team/.test(o.name)) o.material = team; if (o.morphTargetDictionary) this.faces.push(o); } this.detail(0);
  }
  act(name) { if (this.kit.clips[name] && !this.rag && !this.acting) this.acting = { name, t: 0, k: 0 }; }
  pose(s, dt, dist = 0) { this.now = s; this.span = Math.min(.1, (this.owed || 0) + dt); super.pose(s, dt, dist); this.clock += dt; if (dist < 9 && this.seen !== false) this.face(dt, s.engaged); }
  // The base pose calls this last, when its own body and weapon stand ready. The clips come in here, and then the hands take hold.
  hands(weapon, act) {
    const { R, P, kit, now: s, span: dt } = this, { REST } = kit, { Idle, Walk, Run } = kit.clips, still = Q();
    const v = Math.hypot(this.vf, this.vs), mv = smoothstep(v, .15, 1.2), fast = smoothstep(v, 1.9, 4), run = clamp(v / 7, 0, 1), ready = clamp(this.ready, 0, 1), busy = s.reload || s.toss < 1;
    this.free = damp(this.free, busy ? 0 : 1, 10, dt); const calm = (1 - this.air) * (1 - this.sl) * (1 - smoothstep(this.cr, .05, .5)), w = calm * (1 - Math.min(1, Math.abs(this.ln) * 2)) * this.free * (1 - smoothstep(ready, .02, .6)) * (1 - smoothstep(this.tuck, 0, .12));
    const step = this.phase % 1; if (mv < .999) take.put(Idle, this.t); if (mv > .001) { take.put(Walk, step * Walk.length, mv < .999 ? mv : 1); if (fast > 0) take.put(Run, step * Run.length, fast * mv); }
    const dx = v > .01 ? this.vs / v : 0, dz = v > .01 ? this.vf / v : 1, back = this.vf < -.3 ? -1 : 1, hipYaw = mv * clamp(Math.atan2(dx * back, Math.abs(dz) + .15), -.8, .8) * (1 - this.sl), yaw = k => Q().setFromAxisAngle(Y, hipYaw * k), T = take.R;
    const was = { L: [P.footL.clone(), R.footL.clone(), R.toeL.clone()], R: [P.footR.clone(), R.footR.clone(), R.toeR.clone()] }, hold = REST.chest.clone().negate().add(V(-.105, 1.445, .115)).add(kit.drop), pocket = hold.clone().applyQuaternion(R.chest).add(P.chest);
    // back and head
    if (w > .001) {
      const to = (n, q) => this.set(n, R[n].clone().slerp(q, w)), bow = euler(this.flinch.z * .4, 0, -this.flinch.x * .4), glance = euler(-s.pitch * .9, this.look(dt) * (1 - mv));
      P.hips.lerp(take.hips, w); to('hips', yaw(1).multiply(T.hips)); to('spine', yaw(.75).multiply(T.hips.clone().slerp(T.spine1, .5))); to('spine1', yaw(.5).multiply(T.spine1)); to('chest', yaw(.15).multiply(bow).multiply(T.chest)); to('neck', euler(-s.pitch * .4).multiply(T.neck)); to('head', glance.multiply(T.head));
    }
    // legs: the steps of the clip, stretched to the speed and turned to where he goes
    const cycle = lerp(1.15, 2.9, run) * (1 - this.cr * .25), stretch = cycle / lerp(CAST[kit.id].stride.Walk, CAST[kit.id].stride.Run, fast), c = calm * lerp(1 - ready, 1, mv);
    if (c > .001 || w > .001) for (const l of 'LR') {
      const sg = l === 'L' ? 1 : -1, foot = REST['uleg' + l].clone().sub(REST.hips).applyQuaternion(T.hips).add(REST['lleg' + l].clone().sub(REST['uleg' + l]).applyQuaternion(T['uleg' + l])).add(REST['foot' + l].clone().sub(REST['lleg' + l]).applyQuaternion(T['lleg' + l])), z = foot.z * lerp(1, stretch, mv), far = .74 * Math.tanh(z / .74);
      foot.y += take.hips.y; foot.x += dx * far * mv; foot.z = lerp(foot.z + take.hips.z, dz * far, mv); const turn = n => { const q = T[n + l].clone(); if (back < 0) q.slerp(still, mv * .6); return yaw(.8).multiply(q); };
      const [p0, r0, t0] = was[l], at = p0.lerp(foot, c), fq = r0.slerp(turn('foot'), c), tq = t0.slerp(turn('toe'), c), pole = V(sg * .16 + Math.sin(hipYaw) * .8, 0, 1);
      this.set('uleg' + l, R.hips); const hip = P['uleg' + l].clone(); this.leg(l, hip, bend(hip, at, kit.LEN['leg' + l], pole), at, pole); this.set('foot' + l, fq); this.set('toe' + l, tq);
    }
    // the weapon hangs in the right hand while nobody is around, and comes up to the shoulder when somebody is
    const arm = (from, n, flip) => R.chest.clone().multiply(flip ? mirrored(from.chest).invert() : from.chest.clone().invert()).multiply(flip ? mirrored(from[across(n)]) : from[n]); // the clip's arm, on the chest as it stands now
    const ahead = R.chest.clone().multiply(euler(0, -.42, .1)); // the left shoulder goes forward with the weapon
    const g = w * (1 - fast * mv); // running, both hands hold it, like every soldier
    this.set('clavL', g > .001 ? ahead.slerp(arm(T, 'clavL'), g) : ahead); this.set('clavR', g > .001 ? R.chest.clone().slerp(arm(T, 'clavR'), g) : R.chest); let pole = V(-.75, -1, -.15);
    if (g > .001) {
      weapon.position.add(hold.applyQuaternion(R.chest).add(P.chest).sub(pocket)); const H = kit.HAND.R, part = (a, b) => REST[b].clone().sub(REST[a]).applyQuaternion(arm(T, a)), sh = P.clavR.clone().add(part('clavR', 'uarmR')), el = sh.clone().add(part('uarmR', 'larmR')), fore = part('larmR', 'handR'), wr = el.clone().add(fore), palm = wr.clone().add(H.a.clone().multiplyScalar(.085).addScaledVector(H.n, .028).applyQuaternion(arm(T, 'handR')));
      const up = clamp(Math.atan2(fore.y, Math.max(.02, fore.z)) * .42 + .22, -.42, .5), q = euler(-up, .07 + hipYaw * .3).multiply(Q().setFromAxisAngle(Y, Math.PI)), at = palm.sub(V(...act.r).multiply(weapon.scale).applyQuaternion(q)); at.x -= .02;
      weapon.position.lerp(at, g); weapon.quaternion.slerp(q, g); pole = pole.normalize().lerp(el.clone().sub(sh.lerp(wr, .5)).normalize(), g); // the elbow stays where the clip has it
    }
    grip(this, weapon, act, pole, V(.55, -1, -.1)); if (g > .001) this.left(n => arm(T, n), g);
    // talking and waving: the left hand, because the right one holds the weapon
    const a = this.acting; if (!a) return; a.t += dt; const end = ACTS[a.name]; if (a.t >= end) { this.acting = null; return; }
    a.k = Math.min(smoothstep(a.t, 0, .35), 1 - smoothstep(a.t, end - .4, end)) * calm * this.free * (1 - ready); if (a.k < .001) return; const O = other.put(kit.clips[a.name], a.t).R; this.left(n => arm(O, n, a.name === 'Wave'), a.k); this.set('head', R.head.clone().slerp(euler(-s.pitch * .9).multiply(a.name === 'Wave' ? mirrored(O.head) : O.head), a.k * .7));
  }
  // A long weapon: the left hand takes hold as far forward as the arm reaches, and not in the air beside the gun
  arm(s, at, a, t, pole, curl) {
    if (s === 'L') {
      const H = this.kit.HAND.L, q = ortho(a, t).multiply(H.inv), o = at.clone().addScaledVector(H.a.clone().applyQuaternion(q), -.085).addScaledVector(H.n.clone().applyQuaternion(q), -.028).sub(this.P.clavL).sub(this.kit.REST.uarmL.clone().sub(this.kit.REST.clavL).applyQuaternion(this.R.clavL)), d = V(0, 0, 1).applyQuaternion(this.weapon.quaternion), [u, l] = this.kit.LEN.armL, far = (u + l) * .985, b = o.dot(d), c = o.lengthSq() - far * far;
      if (c > 0 && b < 0) at = at.clone().addScaledVector(d, -b - Math.sqrt(Math.max(0, b * b - c)));
    }
    super.arm(s, at, a, t, pole, curl);
  }
  left(from, w) { const { R } = this; for (const n of LEFT) this.set(n, R[n].clone().slerp(from(n), w)); const open = from('handL'); for (const n of FING) this.set(n + 'L', R[n + 'L'].clone().slerp(open, w)); }
  look(dt) { return Math.sin(this.t * .61) * .32 + Math.sin(this.t * 1.37 + 2) * .14; } // glances around
  // Hit zones follow the drawn body. The joint of this head sits lower than the soldier's, and the helmet is bigger
  measure() { super.measure(); if (!this.set1) { this.set1 = true; const [head, chest, body] = this.areas; head.r = .124; head.from = ['head', 0, .09, -.01]; head.to = ['head', 0, .17, -.02]; /* found by covering the drawn head and helmet */ chest.from = body.to = ['spine1', 0, .06, 0]; super.measure(); } this.head.set(0, .125, .04).applyQuaternion(this.R.head).add(this.P.head).applyMatrix4(this.model.matrixWorld); }
  die(...a) { this.acting = null; super.die(...a); for (const k in this.mood) this.mood[k] = 0; this.express({ Blink: .85, MouthOpen: .25 }, 1); }
  // The face: blinks, speaks, smiles when it waves, and hardens in a fight
  face(dt, tense) {
    if (!this.faces.length) return; const t = this.clock, a = this.acting ?? this.role, talk = a?.name === 'Talk', wave = a?.name === 'Wave', smile = this.smile || wave ? 1 : 0; this.blink -= dt; if (this.blink < 0) this.blink = 1.8 + Math.random() * 3; const shut = this.blink < .2 ? 1 - Math.abs(this.blink / .1 - 1) : 0;
    this.express({ Blink: shut, Smile: smile * .8, Teeth: smile * .65, MouthOpen: talk ? Math.max(0, .34 + .46 * Math.sin(t * 15) * Math.sin(t * 4.3 + 1)) : 0, Pucker: talk ? Math.max(0, .55 * Math.sin(t * 3.7 + 2)) : 0, BrowsUp: talk ? .5 + .5 * Math.sin(t * 2.1) : smile * .4, Frown: tense && !talk ? .7 : 0 }, dt);
  }
  express(want, dt) { const m = this.mood; for (const k in want) { m[k] = lerp(m[k] ?? 0, want[k], Math.min(1, dt * (k === 'Blink' ? 60 : 14))); for (const o of this.faces) { const i = o.morphTargetDictionary[k]; if (i !== undefined) o.morphTargetInfluences[i] = m[k] < .004 ? 0 : m[k]; } } }
  // Without a weapon and without a fight, for the character screen: the clips exactly as they were recorded
  play(name, dt) {
    const { clips, REST } = this.kit; use(this.kit); if (this.role?.name !== name) { this.past = this.role; this.role = { name, t: 0 }; } const now = this.role, old = this.past; now.t += dt; if (old) old.t += dt; const k = old ? smoothstep(now.t, 0, .3) : 1; if (k >= 1) this.past = null;
    if (k < 1) take.put(clips[old.name], old.t); take.put(clips[name], now.t, k); this.weapon.visible = false; this.rag = null; this.clock += dt; this.t = (this.t ?? 0) + dt; const T = take.R; this.P.hips.copy(take.hips); for (const n in REST) { const s = n.slice(-1); this.set(n, T[n] ?? (n === 'spine' ? T.hips.clone().slerp(T.spine1, .5) : T['hand' + s])); }
    this.flush(); this.model.updateWorldMatrix(true, false); this.face(dt, false);
  }
}

// The arms and bare hands of an extra character in the first-person view
class ActorArms extends fingers(Arms) {
  constructor(kit) { super(kit, ['sleeves', 'fp']); this.group.position.set(0, -1.44 + .8 * (1.422 - kit.REST.uarmL.y), -.12 - .8 * (.0216 - kit.REST.uarmL.z)); }
  update(gunRoot, gun, act) {
    super.update(gunRoot, gun, act); if (!act.wave) return; const { k, at, roll } = act.wave, s = this.group.scale.x, turn = Q().setFromAxisAngle(Y, Math.PI), d = (x, y, z) => V(x, y, z).applyQuaternion(turn), H = this.kit.HAND.L, palm = H.a.clone().multiplyScalar(.085).addScaledVector(H.n, .028).applyQuaternion(this.R.handL).add(this.P.handL);
    const a = H.a.clone().applyQuaternion(this.R.handL).lerp(d(Math.sin(roll), Math.cos(roll), .12), k), t = H.t.clone().applyQuaternion(this.R.handL).lerp(d(Math.cos(roll), -Math.sin(roll), .1), k); this.arm('L', palm.lerp(at.clone().sub(this.group.position).divideScalar(s).applyQuaternion(turn), k), a, t, V(.8, -1, -.2), lerp(.9, .05, k)); this.flush();
  }
}
export const armsOf = id => kits[id] ? new ActorArms(kits[id]) : new Arms();

// --- the character screen ---
// Stands on the map itself, in the light of the game. show: what the screen asks for, { id, clip, from }; a new from starts the clip again. Clip 'Aim' is the fighting pose.
export class Stand {
  constructor(world, show) { this.world = world; this.show = show; this.yaw = 0; this.spot = this.place(); this.clip = ''; this.root = new THREE.Group(); world.scene.add(this.root); }
  // A place with room in front of him, something to see behind him, and the sun on his face
  place() {
    const { world } = this, sun = V(-.7, 1.1, .5).normalize(), all = [...world.spawns.a.slice(0, 8), ...world.spawns.b.slice(0, 8)]; let best = null;
    for (const p of all) { const lit = !world.ray(p.clone().add(V(0, 1.6, 0)), sun.clone(), 60); for (let i = 0; i < 16; i++) { const a = i * TAU / 16, d = V(-Math.sin(a), 0, -Math.cos(a)), free = (from, dir, far) => world.ray(from, dir, far)?.distance ?? far; let front = 9; for (const s of [-.8, 0, .8]) for (const h of [.35, 1.3]) front = Math.min(front, free(p.clone().add(V(-d.z * s, h, d.x * s)), d.clone(), 6)); const behind = free(p.clone().add(V(0, 1.3, 0)), d.clone().negate(), 30), score = Math.min(front, 4.4) * 10 + Math.min(behind, 22) * .4 + (lit ? 6 : 0) + (d.x * sun.x + d.z * sun.z) * 5; if (!best || score > best.score) best = { score, at: keep(p), yaw: a, dir: keep(d) }; } }
    return best;
  }
  update(dt) {
    const { show, world, spot } = this, kit = kits[show.id], id = kit ? show.id : 'soldier'; dt = Math.min(dt, .1); show.missing = isCast(show.id) && !kit;
    if (!this.body || this.id !== id || this.kit !== kit) { this.body?.group.removeFromParent(); const gun = show.gun(); this.body = kit ? new Actor(0x2f8fe0, gun, { team: 'a', seed: 3, kit }) : new Soldier(0x2f8fe0, gun, { team: 'a', seed: 3 }); this.id = id; this.kit = kit; this.clip = ''; this.root.add(this.body.group); world.people = [this.body]; }
    const b = this.body; b.group.visible = !show.missing; b.detail(0); if (this.from !== show.from || this.clip !== show.clip) { this.from = show.from; this.clip = show.clip; this.since = 0; b.role = null; } this.since += dt;
    if (kit && show.clip !== 'Aim') { b.group.position.copy(spot.at); b.group.rotation.y = spot.yaw + this.yaw; b.play(show.clip === 'Wave' && this.since > ACTS.Wave ? 'Idle' : show.clip, dt); }
    else { b.weapon.visible = true; b.role = null; b.pose({ feet: spot.at, yaw: spot.yaw + this.yaw, pitch: 0, vel: V(), ground: true, crouch: 0, lean: 0, engaged: show.clip === 'Aim', toss: 1, reload: 0 }, dt); }
    const cam = world.camera, wide = innerWidth > 760; cam.fov = 36; cam.position.copy(spot.at).addScaledVector(spot.dir, 3.5); cam.position.y += 1.25; cam.lookAt(V().copy(spot.at).setY(spot.at.y + .98)); cam.setViewOffset(innerWidth, innerHeight, wide ? innerWidth * .19 : 0, wide ? 0 : innerHeight * .2, innerWidth, innerHeight); // he stands beside the panel
  }
  dispose() { this.root.removeFromParent(); this.world.people = []; const cam = this.world.camera; cam.clearViewOffset(); cam.fov = settings.fov; cam.updateProjectionMatrix(); }
}

// --- in a match ---
// match.js makes a soldier for everybody. dress() exchanges the body of whoever should look different, right after the match is made and whenever people come and go.
// A real player looks as he chose (room.people carries it). One bot of the player's team is the character himself, unless a real player already is.
export function dress(match) {
  if (!match.dressed) for (const id of Object.keys(CAST).filter(isCast)) {
    const name = CAST[id].name, chosen = match.net ? match.net.people.some(q => q.look === id) : settings.character === id;
    if (!match.client && !chosen) { const bots = match.players.filter(p => p.bot), b = bots.find(p => p.team === match.team) ?? bots[0]; if (b && !match.players.some(p => p.name === name)) b.name = name; } // the name travels to the others, and by it they know him
  }
  match.dressed = true; for (const p of match.players) { if (!p.body || p.body.rag) continue; const who = lookOf(match, p); if ((p.body.who ?? 'soldier') !== who) swap(match, p, who); }
  match.vm?.wear(kits[settings.character] ? settings.character : 'soldier');
}
function lookOf(match, p) { const id = p.bot ? Object.keys(kits).find(k => CAST[k].name === p.name) : match.net?.people.find(q => q.id === p.id)?.look; return kits[id] ? id : 'soldier'; }
function swap(match, p, who) {
  const old = p.body, color = p.team === match.team ? 0x2f8fe0 : 0xe0341c, look = { team: p.team, seed: p.n }, b = kits[who] ? new Actor(color, old.weapon, { ...look, kit: kits[who] }) : new Soldier(color, old.weapon, look);
  b.phase = old.phase; b.t = old.t; b.steps = old.steps; b.group.visible = old.group.visible; b.group.position.copy(old.group.position); b.group.rotation.copy(old.group.rotation); old.group.removeFromParent(); match.root.add(b.group); p.body = b;
}
// Small things that show he is alive: greets before the fight, answers an order, chats with a friend beside him when it is quiet, celebrates
export function enliven(match, dt) {
  for (const p of match.players) {
    const b = p.body; if (!b?.act || !p.alive) continue; if (match.phase === 'countdown') { if (!b.greeted && match.countdown < 2.6) { b.greeted = true; b.act('Wave'); } continue; }
    if (!p.bot || p.engaged || p.vel.length() > .4) { b.quiet = 4 + Math.random() * 6; continue; } b.quiet = (b.quiet ?? 6) - dt; if (b.quiet > 0) continue; b.quiet = 12 + Math.random() * 14; const at = p.cap.start; if (match.players.some(q => q !== p && q.alive && q.team === p.team && q.cap.start.distanceTo(at) < 4)) b.act('Talk');
  }
}
export function answer(match) { for (const [n] of match.squad?.men ?? []) match.players.find(p => p.n === n)?.body?.act?.('Talk'); }
export function act(match, id, name) { match.players.find(p => p.id === id && !p.bot)?.body?.act?.(name); }
