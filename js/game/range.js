// Built-in three-lane map with four two-storey buildings. Everything is mirrored through the centre, so both teams get the same map.
// All the boxes together are one mesh with one material (surface.js): a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYERS, METRES, mapMaterial } from './surface.js';

const SINGLE = new Set(['concrete', 'crate', 'rust', 'teal', 'trim']); // objects with edges of their own. Walls are made of pieces, and their joins must not show
// What the material needs to know at each corner: which look, the place in its picture, and how far the edges of this face are
function dress(geo, look) {
  geo.computeBoundingBox(); const { position: p, normal: n, uv } = geo.attributes, rim = new Float32Array(p.count * 4), id = new Float32Array(p.count).fill(LAYERS.indexOf(look)), k = METRES[look], own = look === 'rust' || look === 'teal', fit = look === 'crate';
  for (let f = 0; f < p.count; f += 4) {
    const w = Math.max(uv.getX(f), uv.getX(f + 1), uv.getX(f + 2)), h = Math.max(uv.getY(f), uv.getY(f + 1), uv.getY(f + 2)), flat = Math.abs(n.getY(f)) > .7;
    for (let i = f; i < f + 4; i++) {
      const u = uv.getX(i), v = uv.getY(i); if (SINGLE.has(look)) rim.set([u, v, w, h], i * 4); else rim.set([50, 50, 100, 100], i * 4);
      if (fit) uv.setXY(i, u / w * Math.max(1, Math.round(w / k)), v / h * Math.max(1, Math.round(h / k))); // whole crates only
      else if (own) uv.setXY(i, u / w * Math.max(1, Math.round(w / k)), v / k);
      else if (flat) uv.setXY(i, p.getX(i) / k, -p.getZ(i) * Math.sign(n.getY(i)) / k); else uv.setXY(i, (p.getX(i) * n.getZ(i) - p.getZ(i) * n.getX(i)) / k, p.getY(i) / k); // the picture goes on from piece to piece
    }
  }
  geo.setAttribute('rim', new THREE.BufferAttribute(rim, 4)); geo.setAttribute('look', new THREE.BufferAttribute(id, 1)); return geo;
}
export function buildRange(material = mapMaterial()) {
  const g = new THREE.Group(), parts = [];
  // Box by centre x/z, bottom y. Mirrored through the centre unless `once`.
  const add = (look, geo) => parts.push(dress(geo, look));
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

  const m = new THREE.Mesh(mergeGeometries(parts), material); m.name = 'map'; g.add(m); parts.forEach(q => q.dispose());
  for (const [n, s] of [['a', -1], ['b', 1]]) for (let i = 0; i < 6; i++) { const o = new THREE.Object3D(); o.name = `spawn_${n}_${i}`; o.position.set(s * 33.5, .05, -15 + i * 6); g.add(o); }
  for (const [n, x, y, z] of [['a', -21, 0, -3], ['b', 0, 1.6, 0], ['c', 21, 0, 3]]) { const o = new THREE.Object3D(); o.name = 'flag_' + n; o.position.set(x, y + .03, z); g.add(o); }
  return g;
}
