// Built-in three-lane map with four two-storey buildings. Everything is mirrored through the centre, so both teams get the same map.
// Boxes are merged per material: about ten draw calls for the whole map.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lit } from './light.js';

const rnd = (s => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013904223 | 0) >>> 0) / 4294967296)(7); // fixed seed: the map always looks the same
function texture(draw, metres) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); draw(x, S);
  const img = x.getImageData(0, 0, S, S), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (rnd() - .5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(1 / metres); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  // Relief from the same drawing: dark lines are joints and cracks
  const at = (i, j) => d[((j + S) % S * S + (i + S) % S) * 4], q = new Uint8Array(S * S * 4); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (j * S + i) * 4, a = (at(i - 1, j) - at(i + 1, j)) * .011, b = (at(i, j + 1) - at(i, j - 1)) * -.011, l = 127 / Math.sqrt(a * a + b * b + 1); q[k] = 128 + a * l; q[k + 1] = 128 + b * l; q[k + 2] = 128 + l; q[k + 3] = 255; }
  const n = new THREE.DataTexture(q, S, S); n.flipY = true; n.wrapS = n.wrapT = THREE.RepeatWrapping; n.repeat.copy(t.repeat); n.magFilter = THREE.LinearFilter; n.minFilter = THREE.LinearMipmapLinearFilter; n.generateMipmaps = true; n.needsUpdate = true; return { map: t, normalMap: n };
}
const stains = (x, S, n, a, r = 90) => { for (let i = 0; i < n; i++) { const px = rnd() * S, py = rnd() * S, q = r * (.3 + rnd()); for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, q); g.addColorStop(0, `rgba(40,42,38,${a})`); g.addColorStop(1, 'rgba(40,42,38,0)'); x.fillStyle = g; x.fillRect(px + ox - q, py + oy - q, q * 2, q * 2); } } };
const line = (x, a, w, ...p) => { x.strokeStyle = `rgba(30,32,30,${a})`; x.lineWidth = w; x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); };
const LOOK = {
  ground: [0xa7a294, 8, (x, S) => { stains(x, S, 16, .13); for (let i = 0; i <= 2; i++) { line(x, .3, 3, i * S / 2, 0, i * S / 2, S); line(x, .3, 3, 0, i * S / 2, S, i * S / 2); } for (let i = 0; i < 9; i++) { let a = rnd() * S, b = rnd() * S; const p = [a, b]; for (let k = 0; k < 6; k++) p.push(a += (rnd() - .5) * 60, b += rnd() * 30); line(x, .22, 1.4, ...p); } }],
  concrete: [0xbdbeb4, 4, (x, S) => { stains(x, S, 9, .12); line(x, .32, 3, 0, 1, S, 1); line(x, .22, 2, S / 2, 0, S / 2, S); line(x, .22, 2, 0, S / 2, S, S / 2); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = 'rgba(30,32,30,.3)'; x.beginPath(); x.arc((i + .5) * S / 4, (j + .5) * S / 4, 4, 0, 7); x.fill(); } }],
  plaster: [0xd9bd8c, 5, (x, S) => { stains(x, S, 14, .1, 120); for (let i = 0; i < 7; i++) { const a = rnd() * S * .8, b = rnd() * S * .8; x.fillStyle = 'rgba(120,98,80,.28)'; x.beginPath(); for (let k = 0; k < 9; k++) { const q = 12 + rnd() * 26, t = k / 9 * 6.28; x.lineTo(a + 40 + Math.cos(t) * q * 1.4, b + 40 + Math.sin(t) * q); } x.fill(); } }],
  brick: [0xb4785a, 2, (x, S) => { x.fillStyle = '#d6cfc4'; x.fillRect(0, 0, S, S); const h = S / 16, w = S / 8; for (let r = 0; r < 16; r++) for (let k = -1; k < 9; k++) { const v = 205 + rnd() * 50 | 0; x.fillStyle = `rgb(${v},${v - 12},${v - 18})`; x.fillRect((k + (r % 2) / 2) * w + 2, r * h + 2, w - 4, h - 4); } }],
  floor: [0x8d7a62, 3, (x, S) => { for (let i = 0; i < 12; i++) { const v = 205 + rnd() * 50 | 0; x.fillStyle = `rgb(${v},${v - 6},${v - 12})`; x.fillRect(0, i * S / 12, S, S / 12 - 2); line(x, .35, 2, 0, i * S / 12, S, i * S / 12); const b = rnd() * S; line(x, .4, 2, b, i * S / 12, b, (i + 1) * S / 12); } }],
  trim: [0x57605f, 3, (x, S) => stains(x, S, 6, .15)],
  teal: [0x4f8582, 2, corrugated], rust: [0xb4603a, 2, corrugated],
  ceiling: [0xe6e0d2, 4, (x, S) => { stains(x, S, 6, .07); for (let i = 0; i < 2; i++) { line(x, .2, 3, 0, i * S / 2, S, i * S / 2); line(x, .2, 3, i * S / 2, 0, i * S / 2, S); } }],
  crate: [0xc09a62, 1.2, (x, S) => { for (let i = 0; i < 6; i++) { const v = 215 + rnd() * 40 | 0; x.fillStyle = `rgb(${v},${v - 8},${v - 16})`; x.fillRect(0, i * S / 6, S, S / 6 - 3); } x.lineWidth = 34; x.strokeStyle = 'rgba(110,80,45,.45)'; x.strokeRect(17, 17, S - 34, S - 34); line(x, .25, 30, 20, S - 20, S - 20, 20); }],
};
function corrugated(x, S) { for (let i = 0; i < 10; i++) { const g = x.createLinearGradient(i * S / 10, 0, (i + 1) * S / 10, 0); g.addColorStop(0, '#8f8f8f'); g.addColorStop(.3, '#fff'); g.addColorStop(.65, '#f2f2f2'); g.addColorStop(1, '#8a8a8a'); x.fillStyle = g; x.fillRect(i * S / 10, 0, S / 10 + 1, S); } stains(x, S, 8, .16); }

export function buildRange() {
  const g = new THREE.Group(), parts = {};
  // Box by centre x/z, bottom y. Mirrored through the centre unless `once`.
  const add = (look, geo) => (parts[look] ??= []).push(geo);
  const shape = (w, h, d) => { const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; for (let i = 0; i < 24; i++) { const [u, v] = dims[i >> 2]; uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v); } return geo; };
  const once = (look, x, z, w, d, h, y = 0) => add(look, shape(w, h, d).translate(x, y + h / 2, z));
  const both = (look, x, z, w, d, h, y = 0) => { once(look, x, z, w, d, h, y); once(look, -x, -z, w, d, h, y); };
  const span = (look, x0, x1, z0, z1, y0, y1) => { if (x1 - x0 > .01 && z1 - z0 > .01 && y1 - y0 > .01) both(look, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y1 - y0, y0); };
  // Wall along x or z with holes [from, to, bottom, top] (heights above the storey floor)
  const T = .3, wall = (look, axis, at, from, to, y, h, holes = []) => {
    const put = (a, b, lo, hi) => axis === 'x' ? span(look, a, b, at - T / 2, at + T / 2, y + lo, y + hi) : span(look, at - T / 2, at + T / 2, a, b, y + lo, y + hi); let c = from;
    for (const [a, b, lo, hi] of [...holes].sort((p, q) => p[0] - q[0])) {
      put(c, a, 0, h); put(a, b, 0, lo); put(a, b, hi, h); c = b;
      if (lo > 0) { const s = T / 2 + .06; axis === 'x' ? span('trim', a - .08, b + .08, at - s, at + s, y + lo - .08, y + lo) : span('trim', at - s, at + s, a - .08, b + .08, y + lo - .08, y + lo); } // window sill
    }
    put(c, to, 0, h);
  };
  const slab = (x0, x1, z0, z1) => { span('floor', x0, x1, z0, z1, 3.04, 3.2); span('ceiling', x0, x1, z0, z1, 3, 3.04); };
  const F = 3.2, N = 16, STEP = .3;                                              // storey height, steps, tread depth
  // Solid stairs from a start point, rising along +x, -x, +z or -z
  const stairs = (axis, dir, start, a0, a1) => { for (let i = 0; i < N; i++) { const p = start + dir * i * STEP, q = p + dir * STEP, lo = Math.min(p, q), hi = Math.max(p, q), y = (i + 1) * F / N; axis === 'x' ? span('concrete', lo, hi, a0, a1, Math.max(0, y - .9), y) : span('concrete', a0, a1, lo, hi, Math.max(0, y - .9), y); } };
  const rail = (x0, x1, z0, z1, y = F) => { span('trim', x0, x1, z0, z1, y, y + 1); };
  const door = (a, b) => [a, b, 0, 2.35], win = (a, b, lo = 1, hi = 2.25) => [a, b, lo, hi];

  once('ground', 0, 0, 72, 48, 1, -1);
  both('concrete', 0, 24.5, 74, 1, 7); both('concrete', 36.5, 0, 1, 48, 7);

  // --- Block of flats: 14 x 8 m, stairs inside and outside
  { const L = -20, R = -6, A = 9, B = 17, h = F - .2, k = 'plaster', H = 2.8;
    wall(k, 'x', A, L, R, 0, h, [win(-18, -15), door(-11.4, -9.8)]);
    wall(k, 'x', B, L, R, 0, h, [win(-18.6, -16.2), door(-8.4, -6.8)]);
    wall(k, 'z', L, A + T / 2, B - T / 2, 0, h, [door(11.05, 12.55)]); wall(k, 'z', R, A + T / 2, B - T / 2, 0, h, [win(10.2, 12.4), door(13.2, 14.7)]);
    // upper floor with a stairwell at the back
    const x0 = -14.3, x1 = -10.6, z0 = 15.3, in0 = L - T / 2, in1 = R + T / 2;
    slab(in0, in1, A - T / 2, z0); slab(in0, x0, z0, B + T / 2); slab(x1, in1, z0, B + T / 2); span('trim', x0, x1, B - T / 2, B + T / 2, h, F);
    stairs('x', -1, -9.5, z0, B - T / 2); rail(x0, x1, z0 - .1, z0); rail(x1, x1 + .1, z0 - .1, B - T / 2);
    wall(k, 'x', A, L, R, F, H, [win(-18.6, -15.4), win(-13.6, -11.6), win(-9.8, -7.2)]); wall(k, 'x', B, L, R, F, H, [win(-18.4, -16), win(-9.4, -7.2)]);
    wall(k, 'z', L, A + T / 2, B - T / 2, F, H, [door(11.05, 12.55)]); wall(k, 'z', R, A + T / 2, B - T / 2, F, H, [win(10.2, 13), win(14, 16)]);
    span(k, -13.1, -12.9, A + T / 2, 11.2, F, F + H); span(k, -13.1, -12.9, 12.9, z0 - 1.6, F, F + H);                 // half partition upstairs
    span('trim', L - .4, R + .4, A - .4, B + .4, F + H + .04, F + H + .25); span('ceiling', L - .4, R + .4, A - .4, B + .4, F + H, F + H + .04);
    // outside stairs up to a landing
    stairs('z', -1, 17.5, L - T / 2 - 1.5, L - T / 2); span('concrete', L - T / 2 - 1.5, L - T / 2, 10.8, 12.7, h, F); rail(L - T / 2 - 1.5, L - T / 2 - 1.4, 10.8, 12.7); rail(L - T / 2 - 1.5, L - T / 2, 10.7, 10.8);
    both('crate', -13.2, 12.6, 2.2, 1.2, 1.1); both('crate', -17.6, 13.6, 1.2, 1.2, 1.2, F); both('crate', -8.2, 12.4, 1.2, 1.2, 1.2, F); }

  // --- Brick house: 9 x 7 m, a room and a terrace upstairs
  { const L = 12.5, R = 21.5, A = 9.5, B = 16.5, M = 12.6, h = F - .2, k = 'brick', H = 2.8;
    wall(k, 'x', A, L, R, 0, h, [door(13.1, 14.7)]); wall(k, 'x', B, L, R, 0, h, [door(19.8, 21.2)]);
    wall(k, 'z', L, A + T / 2, B - T / 2, 0, h, [door(12.7, 14.3)]); wall(k, 'z', R, A + T / 2, B - T / 2, 0, h, [win(12, 14.8)]);
    const x0 = 15.7, x1 = 19.4, z1 = 11.1;
    slab(L - T / 2, R + T / 2, z1, B + T / 2); slab(L - T / 2, x0, A - T / 2, z1); slab(x1, R + T / 2, A - T / 2, z1); span('trim', x0, x1, A - T / 2, A + T / 2, h, F);
    stairs('x', -1, 20.5, A + T / 2, z1); rail(x0, x1, z1, z1 + .1); rail(x1, x1 + .1, A + T / 2, z1 + .1);
    wall(k, 'x', A, L, R, F, 1.05); wall(k, 'z', L, A + T / 2, M - T / 2, F, 1.05); wall(k, 'z', R, A + T / 2, M - T / 2, F, 1.05); // terrace parapet
    wall(k, 'x', M, L, R, F, H, [door(13.4, 15), win(17, 20)]); wall(k, 'x', B, L, R, F, H, [win(13.4, 16.2), door(17.95, 19.4)]);
    wall(k, 'z', L, M + T / 2, B - T / 2, F, H, [win(13.6, 15.6)]); wall(k, 'z', R, M + T / 2, B - T / 2, F, H, [win(13.6, 15.6)]);
    span('trim', L - .4, R + .4, M - .5, B + .4, F + H + .04, F + H + .25); span('ceiling', L - .4, R + .4, M - .5, B + .4, F + H, F + H + .04);
    stairs('x', 1, 13, B + T / 2, B + T / 2 + 1.5); span('concrete', 17.8, 19.6, B + T / 2, B + T / 2 + 1.5, h, F); rail(17.8, 19.7, B + T / 2 + 1.4, B + T / 2 + 1.5); rail(19.6, 19.7, B + T / 2, B + T / 2 + 1.5);
    both('crate', 17.2, 14.2, 1.2, 1.2, 1.2); both('crate', 20.6, 15.6, 1, 1, 1, F); }

  // --- Middle platform with ramps
  once('concrete', 0, 0, 9, 7, 1.6);
  for (const s of [-1, 1]) add('concrete', shape(5.6, .3, 3).rotateZ(-s * .3).translate(s * 7.1, .68, 0));
  both('rust', 3.2, 2.6, 1.6, 1.2, 1.1, 1.6);
  // --- Containers, crates and spawn cover
  both('rust', 17, 3, 2.6, 7, 2.7); both('teal', 24, -8, 7, 2.6, 2.7); both('crate', 9.6, 19.6, 1.8, 1.8, 1.8); both('concrete', 3, 20, 5, .8, 1.2);
  both('concrete', 27, 13, .8, 8, 2.8); both('concrete', 29, 2, .8, 7, 2.8); both('concrete', 23.4, 21, 3, .8, 1.2); both('crate', 13, -4.5, 2, 2, 1.3); both('teal', 0, 12, 2.4, 5.6, 2.7);

  for (const [look, geos] of Object.entries(parts)) { const [color, metres, draw] = LOOK[look], m = new THREE.Mesh(mergeGeometries(geos), lit(new THREE.MeshLambertMaterial({ color, ...texture(draw, metres) }), 'map')); m.name = 'map_' + look; g.add(m); geos.forEach(q => q.dispose()); }
  for (const [n, s] of [['a', -1], ['b', 1]]) for (let i = 0; i < 6; i++) { const o = new THREE.Object3D(); o.name = `spawn_${n}_${i}`; o.position.set(s * 33.5, .05, -15 + i * 6); g.add(o); }
  for (const [n, x, y, z] of [['a', -21, 0, -3], ['b', 0, 1.6, 0], ['c', 21, 0, 3]]) { const o = new THREE.Object3D(); o.name = 'flag_' + n; o.position.set(x, y + .03, z); g.add(o); }
  return g;
}
