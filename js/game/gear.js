// Grenades and smoke. Every computer flies the same grenade by the same rules; the host alone decides when and where it goes off and whom it hurts.
import * as THREE from 'three';
import { NADES, BLAST, SMOKE } from '../core/rules.js';
import { play } from '../core/audio.js';
import { U } from './light.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), { clamp, lerp } = THREE.MathUtils, G = 12, H = 1 / 60, none = new THREE.Matrix4().makeScale(0, 0, 0), DOTS = 26, CLOUDS = 8, vec = v => [v.x, v.y, v.z].map(n => Math.round(n * 1000) / 1000);
export const SPEED = 17;
// One 60th of a second in the air, on the ground or off a wall. Returns how hard it hit something.
function step(world, n) {
  n.v.y -= G * H; const l = n.v.length(); if (l < 1e-4) return 0; const dir = n.v.clone().divideScalar(l), h = world.ray(n.pos, dir, l * H + .07); if (!h) { n.pos.addScaledVector(n.v, H); return 0; }
  const N = h.triangle.getNormal(V()), into = -n.v.dot(N); n.pos.copy(h.position).addScaledVector(N, .07); n.v.addScaledVector(N, into).multiplyScalar(.66).addScaledVector(N, into * .36); return into;
}
// The whole way of a throw, for the dots on the screen and for bots choosing how to throw
export function flight(world, pos, v, fuse, each) { const n = { pos: pos.clone(), v: v.clone() }; for (let i = 0; i < fuse * 60; i++) { step(world, n); each?.(n.pos, i); } return n.pos; }
export function model(kind) {
  const g = new THREE.Group(), add = (geo, color, y = 0, x = 0) => { const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color })); m.position.set(x, y, 0); g.add(m); };
  if (kind === 'frag') { const b = new THREE.SphereGeometry(.034, 12, 9); b.scale(1, 1.22, 1); add(b, 0x323c22); add(new THREE.CylinderGeometry(.013, .015, .026, 8), 0x565852, .048); add(new THREE.BoxGeometry(.012, .062, .014), 0x8b8d86, .03, .034); }
  else if (kind === 'smoke') { add(new THREE.CylinderGeometry(.029, .029, .105, 12), 0x7f8a86); add(new THREE.CylinderGeometry(.0295, .0295, .018, 12), 0xd9ded6, .02); add(new THREE.CylinderGeometry(.012, .015, .024, 8), 0x55585a, .063); add(new THREE.BoxGeometry(.011, .07, .013), 0x8b8d86, .035, .03); }
  else { const b = new THREE.CylinderGeometry(.036, .036, .075, 16); add(b, 0xe9e4d6); add(new THREE.CylinderGeometry(.037, .037, .02, 16), 0xb9402f); } // bandage
  return g;
}
// A cloud is one ball, and the shader walks through it in a few steps, reading ready-made puffs from a small 3D texture. The ball is a single layer to draw, so smoke stays cheap on a weak screen card.
// Seen from inside, it starts 1.3 m from the eye: the weapon and whoever stands that close stay clear, everything further is covered.
const NEAR = 'gl_Position.z = (1.3 * -projectionMatrix[2][2] + projectionMatrix[3][2]) / 1.3 * gl_Position.w;';
let puffs = null;
function puffTexture(n = 32, cells = 4) { // rounded lumps that repeat without a seam
  if (puffs) return puffs; const pts = Array.from({ length: cells ** 3 }, () => [Math.random(), Math.random(), Math.random()]), data = new Uint8Array(n ** 3), mod = a => (a + cells) % cells;
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
    const px = x / n * cells, py = y / n * cells, pz = z / n * cells, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz); let d = 9;
    for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = pts[(mod(cz + k) * cells + mod(cy + j)) * cells + mod(cx + i)], a = cx + i + q[0] - px, b = cy + j + q[1] - py, c = cz + k + q[2] - pz, e = a * a + b * b + c * c; if (e < d) d = e; }
    data[o] = 255 * clamp(1 - Math.sqrt(d) * .95, 0, 1);
  }
  puffs = new THREE.Data3DTexture(data, n, n, n); puffs.format = THREE.RedFormat; puffs.minFilter = puffs.magFilter = THREE.LinearFilter; puffs.wrapS = puffs.wrapT = puffs.wrapR = THREE.RepeatWrapping; puffs.unpackAlignment = 1; puffs.needsUpdate = true; return puffs;
}
const cloud = inside => ({
  side: inside ? THREE.BackSide : THREE.FrontSide, transparent: true, depthWrite: false, defines: { STEPS: inside ? 5 : 7, FINE: inside ? 0 : 1 },
  vertexShader: `varying vec3 w; void main() { vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; ${inside ? NEAR : ''} }`,
  fragmentShader: `precision highp sampler3D; uniform sampler3D puff; uniform vec3 c, sun; uniform float r, floorY, a, t; varying vec3 w;
    void main() {
      vec3 d = normalize(w - cameraPosition), o = cameraPosition - c; float R = r * 1.14, b = dot(o, d), h = b * b - dot(o, o) + R * R; if (h <= 0.) discard; h = sqrt(h); float n = max(-b - h, 0.), f = -b + h;
      if (d.y < 0.) f = min(f, max(0., (floorY - cameraPosition.y) / d.y)); float l = f - n; if (l <= 0.) discard;
      float s = l / float(STEPS), k = n + s * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))), see = 1., lit = 0.;
      for (int i = 0; i < STEPS; i++, k += s) {
        vec3 q = o + d * k; float base = 1.06 - length(q) / R; if (base <= 0.) continue; vec3 m = q * .15 + vec3(t * .006, -t * .012, t * .004); float big = texture(puff, m).r, thick = base - (1. - big) * .42; if (thick <= 0.) continue;
        #if FINE
          if (thick < .3) { thick -= (1. - texture(puff, m * 2.7).r) * .15; if (thick <= 0.) continue; } float side = (big - texture(puff, m + sun * .055).r) * 1.5;
        #else
          float side = (big - .5) * .3;
        #endif
        float gone = 1. - exp(-min(thick * 7., 1.) * s * 2.6), light = clamp(.5 + side + q.y / R * .32, 0., 1.); lit += see * gone * light; see *= 1. - gone; if (see < .03) { see = 0.; break; }
      }
      float cover = 1. - see; if (cover < .004) discard; gl_FragColor = vec4(mix(vec3(.17, .18, .19), vec3(.74, .73, .70), lit / cover), cover * a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
export class Gear {
  constructor(match) {
    this.m = match; this.list = []; this.clouds = []; this.id = 0; this.acc = 0; const root = match.root;
    this.pool = { frag: [], smoke: [] }; const ball = new THREE.SphereGeometry(1.04, 20, 14);
    this.balls = Array.from({ length: CLOUDS }, () => { const uniforms = { puff: { value: puffTexture() }, sun: U.uSunDir, c: { value: V() }, r: { value: 1 }, floorY: { value: 0 }, a: { value: 0 }, t: { value: 0 } }, mk = inside => { const b = new THREE.Mesh(ball, new THREE.ShaderMaterial({ ...cloud(inside), uniforms })); b.visible = false; b.renderOrder = 6; b.matrixAutoUpdate = false; b.frustumCulled = false; root.add(b); return b; }; return { uniforms, out: mk(false), in: mk(true) }; });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffc24b, transparent: true, opacity: .85, depthWrite: false }), DOTS); this.dots.frustumCulled = false; this.dots.visible = false; root.add(this.dots);
    const ring = (a, b, color) => { const g = new THREE.RingGeometry(a, b, 36); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .75, depthWrite: false })); m.visible = false; root.add(m); return m; };
    this.land = ring(.34, .42, 0xffc24b); this.goal = ring(.55, .7, 0x58b8ff);
  }
  clear() { for (const n of this.list) this.put(n); this.list = []; this.clouds = []; for (const b of this.balls) b.out.visible = b.in.visible = false; }
  put(n) { n.body.visible = false; this.pool[n.kind].push(n.body); }
  // p throws. id is empty at a guest until the host's answer arrives.
  add(p, kind, pos, v, id = null) { const body = this.pool[kind].pop() ?? model(kind); if (!body.parent) this.m.root.add(body); body.visible = true; body.scale.setScalar(1.25); const n = { id, kind, by: p, pos: pos.clone(), v: v.clone(), t: NADES[kind].fuse, spin: Math.random() * 6, body }; p.tossedAt = this.m.now; this.list.push(n); return n; }
  // The real throw. Runs at the host (for everybody) and at the guest who throws.
  toss(p, kind, pos, v) {
    const { m } = this; if (!(p[kind] > 0)) return; p[kind]--; p.shield = 0; play('swap', p === m.me ? 1.2 : .8, p === m.me ? {} : this.from(pos));
    if (m.client) { this.add(p, kind, pos, v); m.net.send({ t: 'nade', k: kind, at: vec(pos), v: vec(v) }); return; }
    const n = this.add(p, kind, pos, v, ++this.id); m.net?.all({ t: 'nade', id: n.id, n: p.n, k: kind, at: vec(pos), v: vec(v) });
  }
  // News from the host
  shown(id, p, kind, pos, v) { const mine = p === this.m.me && this.list.find(n => n.id === null && n.kind === kind); if (mine) mine.id = id; else this.add(p, kind, pos, v, id); }
  boom(id, kind, pos, by) { const n = this.list.find(q => q.id === id) ?? this.list.find(q => q.id === null && q.by === by && q.kind === kind); if (n) { this.put(n); this.list.splice(this.list.indexOf(n), 1); } this.effect(kind, pos); }
  from(pos) { return { source: pos, listener: this.m.world.camera }; } // audio.js pans it and lowers it with the distance
  effect(kind, pos) {
    const { m } = this, d = m.world.camera.position.distanceTo(pos);
    if (kind === 'frag') { m.fx.blast(pos); play('explosion', clamp(1.6 + d / 40, 1.6, 2), { ...this.from(pos), gun: true, indoor: !!m.world.ray(pos, V(0, 1, 0), 8) }); const k = clamp(1 - d / 22, 0, 1); if (m.me.alive && k) { m.me.joltV += (Math.random() < .5 ? -1 : 1) * k * k * 5; m.me.fear = Math.min(1, m.me.fear + k * .9); } return; }
    play('smoke', 1.3, this.from(pos)); let sum = 0; const o = pos.clone().add(V(0, .7, 0)); for (let i = 0; i < 8; i++) { const h = m.world.ray(o, V(Math.cos(i * .785), 0, Math.sin(i * .785)), SMOKE.size); sum += Math.min(SMOKE.size, (h ? h.distance : SMOKE.size) + .5); } // fills a small room, spreads in the open
    if (this.clouds.length >= CLOUDS) this.clouds.shift(); this.clouds.push({ pos: pos.clone().add(V(0, .9, 0)), full: Math.max(1.8, sum / 8), floor: pos.y - .07, t: 0, r: .1, at: Math.random() * 50 });
  }
  // Thick smoke between two points: nobody can see through it, bots included. Very close people still see each other.
  blocked(a, b) {
    if (!this.clouds.length) return false; const d = b.clone().sub(a), len = d.length(); if (len < 1.5) return false; d.divideScalar(len);
    for (const c of this.clouds) { if (c.t > SMOKE.life - 1.2 || c.t < .35) continue; const o = a.clone().sub(c.pos), k = o.dot(d), r = c.r * .93, h = k * k - o.lengthSq() + r * r; if (h <= 0) continue; const s = Math.sqrt(h); if (Math.min(len, -k + s) - Math.max(0, -k - s) > 1.5) return true; } return false;
  }
  // 0 to 1: how deep a point is inside smoke
  inside(p) { let v = 0; for (const c of this.clouds) v = Math.max(v, clamp((c.r - p.distanceTo(c.pos)) / 1.2, 0, 1) * clamp((SMOKE.life - c.t) / 2, 0, 1)); return v; }
  // A grenade about to go off near p, for bots
  danger(p) { for (const n of this.list) if (n.kind === 'frag' && n.t < 2 && n.pos.distanceTo(p.cap.start) < BLAST - .3 && this.m.world.clear(this.m.eye(p), n.pos)) return n; return null; }
  explode(n) {
    const { m } = this, at = n.pos.clone(); at.y += .12;
    for (const p of [...m.players]) {
      if (!p.alive || (p.team === n.by.team && p !== n.by)) continue; const chest = p.cap.start.clone(); chest.y += .45; const d = chest.distanceTo(at); if (d > BLAST || !(m.world.clear(at, chest) || m.world.clear(at, m.eye(p)))) continue; // walls stop it
      m.hurt(p, d < 1.7 ? 200 : lerp(165, 18, (d - 1.7) / (BLAST - 1.7)), p === n.by ? null : n.by, 'body', p === n.by ? 'רימון עצמי' : 'רימון', chest.clone().sub(at).normalize(), chest);
    }
  }
  // Dots along the way while the key is held
  aim(pos, v, fuse) {
    if (!pos) { this.dots.visible = this.land.visible = false; return; } const cam = this.m.world.camera.position, every = Math.ceil(fuse * 60 / DOTS), at = new THREE.Matrix4(); let i = 0; const end = flight(this.m.world, pos, v, fuse, (p, k) => { if (k % every === every - 1 && i < DOTS) { const s = .012 + p.distanceTo(cam) * .0052; this.dots.setMatrixAt(i++, at.makeScale(s, s, s).setPosition(p)); } }); while (i < DOTS) this.dots.setMatrixAt(i++, none);
    this.dots.instanceMatrix.needsUpdate = this.dots.visible = this.land.visible = true; this.land.position.copy(end); this.land.position.y -= .04; this.land.scale.setScalar(1 + end.distanceTo(cam) * .09);
  }
  update(dt) {
    const { m } = this, cam = m.world.camera.position; this.acc = Math.min(.1, this.acc + dt); let ticks = 0; while (this.acc >= H) { this.acc -= H; ticks++; }
    for (const n of [...this.list]) {
      for (let i = 0; i < ticks; i++) { const hit = step(m.world, n); if (hit > 1.5 && n.pos.distanceTo(cam) < 18) play('bounce', clamp(hit / 6, .2, 1), this.from(n.pos)); } n.t -= dt; n.spin += Math.min(14, n.v.length() * 2) * dt; n.body.position.copy(n.pos); n.body.rotation.set(n.spin, n.spin * .6, 0);
      if (n.t > 0) continue; if (m.client) { if (n.t < -2.5) { this.put(n); this.list.splice(this.list.indexOf(n), 1); } continue; } // a guest waits for the host's word
      this.put(n); this.list.splice(this.list.indexOf(n), 1); m.net?.all({ t: 'boom', id: n.id, n: n.by.n, k: n.kind, at: vec(n.pos) }); this.effect(n.kind, n.pos); if (n.kind === 'frag') this.explode(n);
    }
    for (const c of this.clouds) { c.t += dt; c.r = c.full * (1 - Math.exp(-c.t * 2.6)); } this.clouds = this.clouds.filter(c => c.t < SMOKE.life);
    this.balls.forEach((b, i) => { const c = this.clouds[i]; if (!c) { b.out.visible = b.in.visible = false; return; } const u = b.uniforms, inn = cam.distanceTo(c.pos) < c.r * 1.2 + .15; u.c.value.copy(c.pos); u.r.value = c.r; u.floorY.value = c.floor; u.a.value = clamp((SMOKE.life - c.t) / 2, 0, 1); u.t.value = c.at + c.t; b.out.visible = !inn; b.in.visible = inn; for (const k of [b.out, b.in]) { const R = c.r * 1.14; k.matrix.makeScale(R, R, R).setPosition(c.pos); k.matrixWorldNeedsUpdate = true; } });
  }
}
