// Ammunition left behind by whoever dies: exactly the bullets they still had. Anyone can walk over it.
// Same weapon: the bullets fit as they are. Another weapon: counted in magazines, so a full one gives a full one.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { emit } from '../core/bus.js';
import { KITS } from '../core/rules.js';
import { play } from '../core/audio.js';
const MAX = 18, LIFE = 30, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), up = V(0, 1), size = V(), place = V(), q = new THREE.Quaternion(), mt = new THREE.Matrix4();
const empty = o => { for (const k in o) return false; return true; }; // no list of keys: this is asked for every pack and every player in every step
const boxes = () => { const g = []; return [g, (c, w, h, d, x, y, z, r = 0) => { const b = new THREE.BoxGeometry(w, h, d), k = new THREE.Color(c), a = new Float32Array(72); for (let i = 0; i < 24; i++) k.toArray(a, i * 3); b.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (r) b.rotateZ(r); b.translate(x, y, z); g.push(b); }]; };
function pouch() {
  const [g, box] = boxes(); box(0x4f5a34, .34, .13, .2, 0, .065, 0); box(0x3a4326, .35, .03, .21, 0, .135, 0); box(0x20261a, .05, .15, .212, -.09, .07, 0); box(0x20261a, .05, .15, .212, .09, .07, 0); box(0x1b2022, .05, .17, .08, -.05, .2, .03, .25); box(0x1b2022, .05, .17, .08, .02, .2, -.03, -.1); box(0xd3a044, .035, .02, .06, -.071, .292, .03, .25); box(0xd3a044, .035, .02, .06, .028, .292, -.03, -.1);
  return mergeGeometries(g);
}
// The open ammunition crate that the assault role puts down for the team
function crate() {
  const [g, box] = boxes(), wood = 0x5c6238, dark = 0x3b4126, brass = 0xc9973f; box(wood, .74, .05, .44, 0, .045, 0); for (const z of [-.2, .2]) { box(wood, .74, .27, .035, 0, .19, z); box(dark, .76, .04, .045, 0, .1, z); box(dark, .76, .04, .045, 0, .29, z); } for (const x of [-.355, .355]) { box(wood, .035, .27, .4, x, .19, 0); box(0x23281a, .03, .035, .16, x * 1.06, .22, 0); }
  box(wood, .74, .035, .44, 0, .44, -.33); for (let i = 0; i < 5; i++) box(0x20261c, .09, .17, .3, -.26 + i * .13, .2, 0); for (let i = 0; i < 5; i++) box(brass, .06, .03, .24, -.26 + i * .13, .295, 0); return mergeGeometries(g);
}
export class Drops {
  constructor(match) {
    this.m = match; this.list = []; this.rev = 0; // rev: changes whenever a pack appears or disappears
    const mk = (g, m) => { const i = new THREE.InstancedMesh(g, m, MAX); i.frustumCulled = false; i.count = 0; match.root.add(i); return i; };
    this.box = mk(pouch(), new THREE.MeshLambertMaterial({ vertexColors: true })); const ring = new THREE.RingGeometry(.36, .44, 28); ring.rotateX(-Math.PI / 2); this.ring = mk(ring, new THREE.MeshBasicMaterial({ color: 0xffc24b, transparent: true, opacity: .8, depthWrite: false }));
    this.crates = mk(crate(), this.box.material); const wide = new THREE.RingGeometry(1.92, 2, 48); wide.rotateX(-Math.PI / 2); this.reach = mk(wide, new THREE.MeshBasicMaterial({ color: 0x58b8ff, transparent: true, opacity: .5, depthWrite: false }));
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
  supply() { // crates of the assault role; the ring around one's own shows how near one must come
    const { m } = this, list = m.supplies ?? [], me = m.me, had = this.had ?? 0; this.had = me.guns.reduce((n, g) => n + g.reserve, 0);
    if (!m.client) for (const p of m.players) if (p.resupplyAt !== p.fedAt) { p.fedAt = p.resupplyAt; if (p.remote) m.net.to(p.id, { t: 'ammo', add: p.guns.map(g => g.w.mag), kit: false, frag: 1 }); else if (p === me) { emit('ammo', { amount: Math.max(0, this.had - had), kit: false }); play('ammo', .8); } }
    if (!list.length && !this.crates.count) return; let n = 0, own = 0;
    for (const b of list) { if (n >= MAX || b.until <= m.now) continue; const y = b.floor ??= (m.world.ray(b.pos, V(0, -1, 0), 4)?.position.y ?? b.pos.y - .35), out = Math.min(1, (b.until - m.now) * 2); this.crates.setMatrixAt(n++, mt.compose(place.set(b.pos.x, y, b.pos.z), q.setFromAxisAngle(up, b.pos.x * 7), size.setScalar(out))); if (b.team === m.team) this.reach.setMatrixAt(own++, mt.compose(place.setY(y + .03), q, size.set(1, 1, 1))); }
    this.crates.count = n; this.reach.count = own; this.crates.instanceMatrix.needsUpdate = this.reach.instanceMatrix.needsUpdate = true;
  }
  update(dt) {
    this.supply(); const m = this.m; if (!this.list.length && !this.drawn) return;
    for (const k of this.list) { k.t -= dt; if (!m.client) for (const p of m.players) {
      const at = p.cap.start, x = at.x - k.pos.x, z = at.z - k.pos.z; if (x * x + z * z > 1.1025 || !p.alive || p.down > 0 || m.now < (p.noPick ?? 0) || Math.abs(at.y - .35 - k.pos.y) > 1.1 || (!k.kit && empty(k.bullets))) continue;
      const had = p.guns.map(g => g.reserve), n = this.give(p, k), kit = k.kit && p.kits < (p.bot ? 1 : KITS); if (kit) { p.kits++; k.kit = false; } if ((n || kit) && p.remote) { p.noPick = m.now + .5; m.net.to(p.id, { t: 'ammo', add: p.guns.map((g, i) => g.reserve - had[i]), kit }); } // wait until his own browser knows
      if ((n || kit) && p === m.me) { emit('ammo', { amount: n, kit }); play('ammo', .8); } } }
    for (const k of this.list) if (k.t <= 0 || !m.client && !k.kit && empty(k.bullets)) { this.list = this.list.filter(k => k.t > 0 && (m.client || k.kit || !empty(k.bullets))); this.rev++; break; }
    const n = Math.min(MAX, this.list.length); this.box.count = this.ring.count = n; for (let i = 0; i < n; i++) { const k = this.list[i], out = Math.min(1, k.t / 1.5), beat = (1 + Math.sin(m.now * 4) * .07) * out; this.box.setMatrixAt(i, mt.compose(k.pos, q.setFromAxisAngle(up, k.turn), size.setScalar(out))); this.ring.setMatrixAt(i, mt.compose(place.copy(k.pos).setY(k.pos.y + .03), q, size.set(beat, 1, beat))); }
    this.box.instanceMatrix.needsUpdate = this.ring.instanceMatrix.needsUpdate = true; this.drawn = this.list.length;
  }
}
