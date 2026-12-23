// Ammunition left behind by whoever dies: exactly the bullets they still had. Anyone can walk over it.
// Same weapon: the bullets fit as they are. Another weapon: counted in magazines, so a full one gives a full one.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { emit } from '../core/bus.js';
import { KITS } from '../core/rules.js';
import { play } from '../core/audio.js';
const MAX = 18, LIFE = 30, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), up = V(0, 1), size = V(), place = V(), q = new THREE.Quaternion(), mt = new THREE.Matrix4();
function pouch() {
  const g = []; const box = (c, w, h, d, x, y, z, r = 0) => { const b = new THREE.BoxGeometry(w, h, d), k = new THREE.Color(c), a = new Float32Array(72); for (let i = 0; i < 24; i++) k.toArray(a, i * 3); b.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (r) b.rotateZ(r); b.translate(x, y, z); g.push(b); };
  box(0x4f5a34, .34, .13, .2, 0, .065, 0); box(0x3a4326, .35, .03, .21, 0, .135, 0); box(0x20261a, .05, .15, .212, -.09, .07, 0); box(0x20261a, .05, .15, .212, .09, .07, 0); box(0x1b2022, .05, .17, .08, -.05, .2, .03, .25); box(0x1b2022, .05, .17, .08, .02, .2, -.03, -.1); box(0xd3a044, .035, .02, .06, -.071, .292, .03, .25); box(0xd3a044, .035, .02, .06, .028, .292, -.03, -.1);
  return mergeGeometries(g);
}
export class Drops {
  constructor(match) {
    this.m = match; this.list = []; this.rev = 0; // rev: changes whenever a pack appears or disappears
    const mk = (g, m) => { const i = new THREE.InstancedMesh(g, m, MAX); i.frustumCulled = false; i.count = 0; match.root.add(i); return i; };
    this.box = mk(pouch(), new THREE.MeshLambertMaterial({ vertexColors: true })); const ring = new THREE.RingGeometry(.36, .44, 28); ring.rotateX(-Math.PI / 2); this.ring = mk(ring, new THREE.MeshBasicMaterial({ color: 0xffc24b, transparent: true, opacity: .8, depthWrite: false }));
  }
  add(p) {
    const bullets = {}; let mags = 0; for (const g of p.guns) { const n = g.mag + g.reserve; if (n > 0) { bullets[g.id] = n; mags += n / g.w.size; } } if (!mags && !p.kits) return;
    const feet = this.m.feet(p), hit = this.m.world.ray(feet.clone().add(V(0, .5, 0)), V(0, -1, 0), 14); if (!hit) return; feet.y = hit.position.y;
    if (this.list.length >= MAX) this.list.shift(); this.list.push({ pos: feet, bullets, kit: p.kits > 0, t: LIFE, turn: Math.random() * 6 }); this.rev++;
  }
  // Online guests only draw the packs: the host decides who picks up what
  show(list) { this.list = list.slice(-MAX).map(([x, y, z, turn, t]) => ({ pos: V(x, y, z), turn, t, bullets: {} })); this.drawn = 1; }
  // Fills the spare ammunition of p's weapons from a pack. Returns the number of bullets taken.
  give(p, pack) {
    let took = 0; const order = p.bot ? p.guns : [p.guns[p.slot], p.guns[1 - p.slot]];
    const fill = (g, from, per) => { const n = Math.min(g.w.reserve - g.reserve, Math.floor(pack.bullets[from] * per + 1e-6)); if (n <= 0) return; g.reserve += n; took += n; pack.bullets[from] -= n / per; if (pack.bullets[from] * per < .5 || pack.bullets[from] < .5) delete pack.bullets[from]; };
    for (const g of order) if (pack.bullets[g.id]) fill(g, g.id, 1);
    for (const g of order) for (const id in pack.bullets) if (id !== g.id) fill(g, id, g.w.size / this.m.size(id));
    return took;
  }
  near(pos, far) { let best = null, d = far; for (const k of this.list) { const l = k.pos.distanceTo(pos); if (l < d) { d = l; best = k; } } return best; }
  update(dt) {
    const m = this.m; if (!this.list.length && !this.drawn) return;
    for (const k of this.list) { k.t -= dt; if (!m.client) for (const p of m.players) {
      if (!p.alive || m.now < (p.noPick ?? 0) || (!Object.keys(k.bullets).length && !k.kit) || Math.hypot(p.cap.start.x - k.pos.x, p.cap.start.z - k.pos.z) > 1.05 || Math.abs(p.cap.start.y - .35 - k.pos.y) > 1.1) continue;
      const had = p.guns.map(g => g.reserve), n = this.give(p, k), kit = k.kit && p.kits < (p.bot ? 1 : KITS); if (kit) { p.kits++; k.kit = false; } if ((n || kit) && p.remote) { p.noPick = m.now + .5; m.net.to(p.id, { t: 'ammo', add: p.guns.map((g, i) => g.reserve - had[i]), kit }); } // wait until his own browser knows
      if ((n || kit) && p === m.me) { emit('ammo', { amount: n, kit }); play('reload', .8); } } }
    const count = this.list.length; if (this.list.some(k => k.t <= 0 || !m.client && !k.kit && !Object.keys(k.bullets).length)) this.list = this.list.filter(k => k.t > 0 && (m.client || k.kit || Object.keys(k.bullets).length)); if (this.list.length !== count) this.rev++;
    const n = Math.min(MAX, this.list.length); this.box.count = this.ring.count = n; for (let i = 0; i < n; i++) { const k = this.list[i], out = Math.min(1, k.t / 1.5), beat = (1 + Math.sin(m.now * 4) * .07) * out; this.box.setMatrixAt(i, mt.compose(k.pos, q.setFromAxisAngle(up, k.turn), size.setScalar(out))); this.ring.setMatrixAt(i, mt.compose(place.copy(k.pos).setY(k.pos.y + .03), q, size.set(beat, 1, beat))); }
    this.box.instanceMatrix.needsUpdate = this.ring.instanceMatrix.needsUpdate = true; this.drawn = this.list.length;
  }
}
