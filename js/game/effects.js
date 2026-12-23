// Pooled shot effects: moving tracers, wall dust, sparks, bullet holes and hit puffs. Nothing is allocated per shot.
import * as THREE from 'three';
import { U } from './light.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Z = V(0, 0, 1), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
function soft(hard) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(hard, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); }
const puffTex = soft(.25), holeTex = soft(.45);
export class Effects {
  constructor(root) {
    const pool = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; for (let i = 0; i < n; i++) m.setMatrixAt(i, hidden); root.add(m); return m; };
    const basic = o => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o });
    this.tr = pool(new THREE.BoxGeometry(1, 1, 1), basic({ color: 0xffdf9a, blending: THREE.AdditiveBlending }), 48); this.trs = Array(48).fill(null); this.ti = 0;
    this.holes = pool(new THREE.PlaneGeometry(.09, .09), basic({ color: 0x14100c, map: holeTex, opacity: .85, polygonOffset: true, polygonOffsetFactor: -3 }), 90); this.hi = 0;
    this.puffs = pool(new THREE.PlaneGeometry(1, 1), basic({ map: puffTex, opacity: .5 }), 160); this.ps = Array(160).fill(null); this.pi = 0; for (let i = 0; i < 160; i++) this.puffs.setColorAt(i, new THREE.Color(1, 1, 1));
    this.cases = pool(new THREE.CylinderGeometry(.0045, .0045, .024, 6), new THREE.MeshLambertMaterial(), 26); this.cs = Array(26).fill(null); this.ci = 0; for (let i = 0; i < 26; i++) this.cases.setColorAt(i, new THREE.Color(1, 1, 1));
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion();
  }
  tracer(a, b, slow) { const d = b.clone().sub(a), len = d.length(); if (len < .5) return; this.trs[this.ti] = { a: a.clone(), d: d.divideScalar(len), len, at: 0, speed: slow ? 110 : 260 }; this.ti = (this.ti + 1) % 48; }
  puff(pos, vel, size, grow, life, color, g = 0) { this.ps[this.pi] = { pos: pos.clone(), vel, size, grow, life, t: life, g }; this.puffs.setColorAt(this.pi, new THREE.Color(color)); this.puffs.instanceColor.needsUpdate = true; this.pi = (this.pi + 1) % 160; }
  casing(pos, vel, floor, color, size) { this.cs[this.ci] = { pos, vel, floor, size, t: 1.6, a: Math.random() * 6, spin: 14 + Math.random() * 16, axis: V(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize() }; this.cases.setColorAt(this.ci, new THREE.Color(color)); this.cases.instanceColor.needsUpdate = true; this.ci = (this.ci + 1) % 26; }
  flash(p) { U.uFlash.value.set(p.x, p.y, p.z, 5); this.puff(p, V(), .3, 2, .045, 0xffd48a); }
  smoke(p, dir) { this.puff(p, dir.clone().multiplyScalar(1.1).add(V(Math.random() * .3 - .15, .35, Math.random() * .3 - .15)), .025, .28, .4 + Math.random() * .25, 0x8d8f90); }
  // A grenade: flash, a ball of fire, dust along the ground, flying dirt, then dark smoke that rises, and a burnt mark
  blast(p) {
    U.uFlash.value.set(p.x, p.y + .5, p.z, 40); const r = (a, b) => a + Math.random() * (b - a), any = (k, up = 0) => V(r(-1, 1), r(-.3, 1), r(-1, 1)).multiplyScalar(k).add(V(0, up, 0)), near = k => p.clone().add(V(r(-k, k), r(.35, .35 + k), r(-k, k))), hot = (a, b, c) => new THREE.Color(a, b, c), mid = p.clone().add(V(0, .8, 0));
    for (let i = 0; i < 18; i++) this.puff(near(1.5), any(1.6, 2.2), r(2, 3.2), 1.3, r(1.2, 2.6), [0x3d3935, 0x565049, 0x6d655a][i % 3], -.4);
    for (let i = 0; i < 14; i++) { const a = i * .449 + r(-.2, .2); this.puff(p.clone().add(V(0, .45, 0)), V(Math.cos(a), .07, Math.sin(a)).multiplyScalar(r(9, 16)), 1.1, 2, r(.55, 1), 0xb3a68c); }
    for (let i = 0; i < 22; i++) this.puff(p.clone().add(V(0, .4, 0)), any(13, 8), r(.08, .2), 0, r(.6, 1.1), i % 3 ? 0x3b3229 : 0xffb050, 15);
    for (let i = 0; i < 14; i++) this.puff(near(1.2), any(6, 2.5), r(1.6, 2.6), 6, r(.2, .42), i % 2 ? hot(1.5, .42, .06) : hot(2.1, .9, .18)); this.puff(mid, V(), 4.5, 26, .09, hot(5, 4, 2.6)); this.puff(mid, V(), 3, 14, .17, hot(3.4, 1.9, .7));
    this.m.compose(p.clone().add(V(0, -.06, 0)), this.q.setFromUnitVectors(Z, V(0, 1, 0)), V(30, 30, 30)); this.holes.setMatrixAt(this.hi, this.m); this.holes.instanceMatrix.needsUpdate = true; this.hi = (this.hi + 1) % 90;
  }
  impact(p, n, dir, detailed) {
    this.m.compose(p.clone().addScaledVector(n, .006), this.q.setFromUnitVectors(Z, n), V(1, 1, 1)); this.holes.setMatrixAt(this.hi, this.m); this.holes.instanceMatrix.needsUpdate = true; this.hi = (this.hi + 1) % 90;
    if (!detailed) return; const out = dir.clone().reflect(n);
    for (let i = 0; i < 3; i++) this.puff(p, n.clone().multiplyScalar(.6 + Math.random()).add(V(Math.random() - .5, Math.random() * .6, Math.random() - .5)), .07, 1.1, .35 + Math.random() * .25, 0xb3a994, .6);
    for (let i = 0; i < 3; i++) this.puff(p, out.clone().multiplyScalar(2 + Math.random() * 4).add(V(Math.random() - .5, Math.random(), Math.random() - .5).multiplyScalar(2.5)), .022, 0, .18 + Math.random() * .14, 0xffd890, 9);
  }
  body(p, dir) { for (let i = 0; i < 4; i++) this.puff(p, dir.clone().multiplyScalar(-.8 + Math.random() * 1.6).add(V(Math.random() - .5, Math.random() * .7, Math.random() - .5)), .05, .8, .22 + Math.random() * .14, i ? 0x6e1f17 : 0xa89a80, 2); }
  update(dt, cam) {
    const mid = V(), s = V(); let dirty = false; U.uFlash.value.w *= Math.exp(-26 * dt); if (U.uFlash.value.w < .01) U.uFlash.value.w = 0;
    this.trs.forEach((t, i) => { if (!t) return; dirty = true; t.at += t.speed * dt; const tail = Math.max(0, t.at - 5), head = Math.min(t.len, t.at); if (tail >= t.len) { this.trs[i] = null; this.tr.setMatrixAt(i, hidden); return; } mid.copy(t.a).addScaledVector(t.d, (tail + head) / 2); const w = .007 + mid.distanceTo(cam.position) * .0007; this.tr.setMatrixAt(i, this.m.compose(mid, this.q.setFromUnitVectors(Z, t.d), s.set(w, w, head - tail))); });
    if (dirty) this.tr.instanceMatrix.needsUpdate = true; dirty = false;
    this.cs.forEach((c, i) => { if (!c) return; dirty = true; c.t -= dt; if (c.t <= 0) { this.cs[i] = null; this.cases.setMatrixAt(i, hidden); return; } c.vel.y -= 9.8 * dt; c.pos.addScaledVector(c.vel, dt); c.a += c.spin * dt; if (c.pos.y < c.floor) { c.pos.y = c.floor; c.vel.y *= -.35; c.vel.x *= .5; c.vel.z *= .5; c.spin *= .5; } this.cases.setMatrixAt(i, this.m.compose(c.pos, this.q.setFromAxisAngle(c.axis, c.a), s.setScalar(c.size))); });
    if (dirty) this.cases.instanceMatrix.needsUpdate = true; dirty = false; cam.getWorldQuaternion(this.q);
    this.ps.forEach((p, i) => { if (!p) return; dirty = true; p.t -= dt; if (p.t <= 0) { this.ps[i] = null; this.puffs.setMatrixAt(i, hidden); return; } p.vel.y -= p.g * dt; p.vel.multiplyScalar(Math.exp(-2.5 * dt)); p.pos.addScaledVector(p.vel, dt); const k = p.t / p.life, r = (p.size + p.grow * (p.life - p.t)) * Math.min(1, k * 2); this.puffs.setMatrixAt(i, this.m.compose(p.pos, this.q, s.set(r, r, r))); });
    if (dirty) this.puffs.instanceMatrix.needsUpdate = true;
  }
}
