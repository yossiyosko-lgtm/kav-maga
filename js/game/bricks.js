// Building a large map out of simple pieces. Everything is written straight into flat arrays, one set for every 32 metres of the map, so only what the camera sees is drawn.
// Three things come out: the walls (one material, surface.js), the cards (flat pictures with holes: leaves, wire fences, signs) and what is hard (bullets, sight and bodies).
// Places are in metres inside the present frame: in(x, y, z, turn, make) opens a frame of its own, so a room or a car is written once and put anywhere.
import * as THREE from 'three';
import { LAYERS, METRES } from './surface.js';
import { Solid, SEE, SOFT, BODY } from './solid.js';

const EDGED = new Set(['concrete', 'crate', 'rust', 'teal', 'trim']); // single objects with rubbed edges. Walls are made of pieces, and their joins must not show
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(n => { const a = Math.abs(n[1]) > .5 ? [1, 0, 0] : [n[2], 0, -n[0]], b = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]; return { n, a, b }; });
const p = new THREE.Vector3(), q = new THREE.Vector3(), RIM = 200, OPEN = 50, WIDE = 100, code = v => Math.round(Math.sqrt(Math.min(4, Math.max(0, v)) / 4) * 255), WHITE = [1, 1, 1, 1], turnY = new THREE.Matrix4();
// Growing flat arrays of one block. rim is kept in steps of 5 mm
class List {
  constructor(n = 512) { this.n = this.i = 0; this.wide = []; /* corners of large faces, which hide what is behind them */ this.size(n); this.idx = new Uint32Array(n * 2); }
  size(n) { const grow = (T, k, was) => { const a = new T(n * k); if (was) a.set(was); return a; }; this.pos = grow(Float32Array, 3, this.pos); this.nor = grow(Int8Array, 4, this.nor); this.uv = grow(Float32Array, 2, this.uv); this.rim = grow(Uint16Array, 4, this.rim); this.look = grow(Uint8Array, 4, this.look); this.tint = grow(Uint8Array, 4, this.tint); this.max = n; }
  // m: where the present frame stands (sixteen numbers), t: the coded tint
  vert(m, x, y, z, nx, ny, nz, u, v, r0, r1, r2, r3, id, t) {
    if (this.n === this.max) this.size(this.max * 2); const n = this.n++, a = n * 3, b = n * 4, { pos, nor, uv, rim, tint } = this; pos[a] = m[0] * x + m[4] * y + m[8] * z + m[12]; pos[a + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; pos[a + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    nor[b] = Math.round((m[0] * nx + m[4] * ny + m[8] * nz) * 127); nor[b + 1] = Math.round((m[1] * nx + m[5] * ny + m[9] * nz) * 127); nor[b + 2] = Math.round((m[2] * nx + m[6] * ny + m[10] * nz) * 127); uv[n * 2] = u; uv[n * 2 + 1] = v; rim[b] = r0 * RIM; rim[b + 1] = r1 * RIM; rim[b + 2] = r2 * RIM; rim[b + 3] = r3 * RIM; this.look[b] = id; tint[b] = t[0]; tint[b + 1] = t[1]; tint[b + 2] = t[2]; tint[b + 3] = t[3];
  }
  tri(a, b, c) { if (this.i + 3 > this.idx.length) { const was = this.idx; this.idx = new Uint32Array(was.length * 2); this.idx.set(was); } this.idx[this.i++] = a; this.idx[this.i++] = b; this.idx[this.i++] = c; }
}
const coded = tint => { const t = (tint ?? WHITE).map(code); if (t.length < 4) t.push(code(1)); return t; };

// The last corners of a shape: many triangles share theirs, and each one costs the graphics card the same work again
const SEEN = 48, seen = new Float32Array(SEEN * 8);

export class Bricks {
  constructor(cell = 32) { this.cell = cell; this.room = ''; /* furniture of this house, drawn only near it */ this.blocks = new Map(); const none = () => ({ pos: [], nor: [], uv: [], tint: [], idx: [] }); this.flat = none(); this.veil = none(); this.verts = []; this.flags = []; this.m = new THREE.Matrix4(); }
  in(x, y, z, turn, make) { const was = this.m; this.m = was.clone().multiply(new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z)); make(); this.m = was; return this; }
  // w, h, d: the size of the piece. Small and thin ones are kept apart, in blocks of half the size: from far away nobody misses them.
  block(x, y, z, w, h, d) { const [, mid, max] = [w, h, d].sort((a, b) => a - b), small = max < .5 || mid < .17, c = small ? this.cell / 2 : this.cell; p.set(x, y, z).applyMatrix4(this.m); const k = this.room && !small ? 'r' + this.room : (small ? 's' : '') + Math.floor(p.x / c) + ',' + Math.floor(p.z / c); let b = this.blocks.get(k); if (!b) { this.blocks.set(k, b = new List()); b.small = small; b.room = !small && !!this.room; } return b; }

  // A box: middle of its floor, then width (x), height, depth (z). o: tint [r, g, b, roughness] as multipliers, ghost (nothing stops there), flag (what kind of hard), edge (rubbed edges or not)
  box(look, x, y, z, w, h, d, o = {}) {
    const k = METRES[look], id = LAYERS.indexOf(look), t = coded(o.tint), own = look === 'rust' || look === 'teal', fit = look === 'crate', edged = o.edge ?? EDGED.has(look), cy = y + h / 2, B = this.block(x, cy, z, w, h, d), m = this.m.elements, sx = w / 2, sy = h / 2, sz = d / 2;
    for (const { n, a, b } of FACES) {
      if (n[1] < 0 && y <= .001 && !o.tilt) continue; // nobody sees what a thing stands on
      const ha = Math.abs(a[0] * sx + a[2] * sz), hb = Math.abs(b[0] * sx) + Math.abs(b[1] * sy) + Math.abs(b[2] * sz), first = B.n, W = ha * 2, H = hb * 2, nu = Math.max(1, Math.round(W / k)), nv = Math.max(1, Math.round(H / k));
      for (let c = 0; c < 4; c++) {
        const i = c === 1 || c === 2 ? 1 : -1, j = c > 1 ? 1 : -1, px = x + n[0] * sx + a[0] * i * ha + b[0] * j * hb, py = cy + n[1] * sy + b[1] * j * hb, pz = z + n[2] * sz + a[2] * i * ha + b[2] * j * hb; let u, v;
        if (fit) { u = (i + 1) / 2 * nu; v = (j + 1) / 2 * nv; } // whole crates only
        else if (own) { u = (i + 1) / 2 * nu; v = (j + 1) * hb / k; }
        else { u = (px * a[0] + pz * a[2]) / k; v = (px * b[0] + py * b[1] + pz * b[2]) / k; } // the picture goes on from piece to piece
        if (edged) B.vert(m, px, py, pz, n[0], n[1], n[2], u, v, (i + 1) * ha, (j + 1) * hb, W, H, id, t); else B.vert(m, px, py, pz, n[0], n[1], n[2], u, v, OPEN, OPEN, WIDE, WIDE, id, t);
      }
      if (W * H > 1.2 && !o.tilt && !B.small && !B.room) B.wide.push(first, first + 1, first + 2, first, first + 2, first + 3); else { B.tri(first, first + 1, first + 2); B.tri(first, first + 2, first + 3); }
    }
    if (!o.ghost) this.wall3(x, y, z, w, h, d, o.flag); return this;
  }
  // Only for bullets and bodies: never drawn
  wall3(x, y, z, w, h, d, flag = 0) {
    const c = [x, y + h / 2, z], s = [w / 2, h / 2, d / 2]; for (const { n, a, b } of FACES) { const at = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => p.set(...[0, 1, 2].map(e => c[e] + n[e] * s[e] + a[e] * i * Math.abs(a[0] * s[0] + a[2] * s[2]) + b[e] * j * Math.abs(b[0] * s[0] + b[1] * s[1] + b[2] * s[2]))).applyMatrix4(this.m).toArray()); for (const i of [0, 1, 2, 0, 2, 3]) this.verts.push(...at[i]); this.flags.push(flag, flag); } return this;
  }
  // From here to there
  span(look, x0, x1, z0, z1, y0, y1, o) { if (x1 - x0 > .01 && z1 - z0 > .01 && y1 - y0 > .01) this.box(look, (x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, o); return this; }
  // Any shape from three.js. Smooth ones too. Not hard by itself. round: [metres around, metres along] keeps the shape's own picture. keep: the shape will be used again
  shape(look, geo, o = {}) {
    if (!o.round && geo.index && !o.keep) { const g = geo.toNonIndexed(); geo.dispose(); geo = g; }
    const { position: P, normal: N, uv: T } = geo.attributes, k = METRES[look], id = LAYERS.indexOf(look), t = coded(o.tint), m = this.m.elements, A = P.array, D = N.array; geo.boundingBox ?? geo.computeBoundingBox(); const { min, max } = geo.boundingBox, B = this.block((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2, max.x - min.x, max.y - min.y, max.z - min.z), at = new Uint32Array(P.count); let side = 1, sign = 1, many = 0;
    for (let i = 0, a = 0; i < P.count; i++, a += 3) {
      const x = A[a], y = A[a + 1], z = A[a + 2]; let u, v;
      if (o.round) { u = T.getX(i) * o.round[0] / k; v = T.getY(i) * o.round[1] / k; }
      else { if (i % 3 === 0) { const nx = D[a] + D[a + 3] + D[a + 6], ny = D[a + 1] + D[a + 4] + D[a + 7], nz = D[a + 2] + D[a + 5] + D[a + 8]; side = Math.abs(ny) > 1.9 ? 1 : Math.abs(nx) > Math.abs(nz) ? 0 : 2; sign = Math.sign(side ? nz : nx) || 1; } u = (side === 0 ? -z * sign : side === 1 ? x : x * sign) / k; v = (side === 1 ? -z : y) / k; } // the picture is laid on each triangle from the side it faces
      const nx = D[a], ny = D[a + 1], nz = D[a + 2]; let old = -1; for (let q = Math.max(0, many - SEEN); q < many; q++) { const e = q % SEEN * 8; if (seen[e] === x && seen[e + 1] === y && seen[e + 2] === z && Math.abs(seen[e + 3] - nx) + Math.abs(seen[e + 4] - ny) + Math.abs(seen[e + 5] - nz) < .02 && Math.abs(seen[e + 6] - u) + Math.abs(seen[e + 7] - v) < 1e-4) { old = B.n - many + q; break; } }
      if (old < 0) { const e = many++ % SEEN * 8; seen[e] = x; seen[e + 1] = y; seen[e + 2] = z; seen[e + 3] = nx; seen[e + 4] = ny; seen[e + 5] = nz; seen[e + 6] = u; seen[e + 7] = v; old = B.n; B.vert(m, x, y, z, nx, ny, nz, u, v, OPEN, OPEN, WIDE, WIDE, id, t); } at[i] = old;
    }
    const ix = geo.index, n = ix ? ix.count : P.count; for (let i = 0; i < n; i += 3) B.tri(at[ix ? ix.getX(i) : i], at[ix ? ix.getX(i + 1) : i + 1], at[ix ? ix.getX(i + 2) : i + 2]); if (!o.keep) geo.dispose(); return this;
  }
  // A standing pillar: middle of its floor, radius below, height
  pole(look, x, y, z, r, h, o = {}) { const top = o.top ?? r, n = o.sides ?? 10, g = new THREE.CylinderGeometry(top, r, h, n, 1, !!o.open); g.translate(x, y + h / 2, z); this.shape(look, g, { ...o, round: [Math.max(METRES[look], Math.round(r * 6.28 / METRES[look]) * METRES[look]), h] }); if (!o.ghost) { const s = r * 1.77; this.wall3(x, y, z, s, h, s, o.flag); } return this; }
  // A lying pillar along x (or z)
  roll(look, x, y, z, r, l, o = {}) { const g = new THREE.CylinderGeometry(r, r, l, o.sides ?? 12); if (o.along === 'z') g.rotateX(Math.PI / 2); else g.rotateZ(Math.PI / 2); g.translate(x, y, z); return this.shape(look, g, o); }
  // A flat picture out of the sheet, standing in the frame: middle, width, height. turn is around the upright axis, lean tips it back, spin turns the picture itself. veil: half seen through (wire, stains)
  card(part, x, y, z, w, h, turn = 0, o = {}) {
    const g = new THREE.PlaneGeometry(w, h); if (o.spin) g.rotateZ(o.spin); if (o.lean) g.rotateX(o.lean); if (o.roll) g.rotateZ(o.roll); g.applyMatrix4(turnY.makeRotationY(turn)); g.translate(x, y, z); const { position: P, normal: N, uv: T } = g.attributes, F = o.veil ? this.veil : this.flat, first = F.pos.length / 3, [u0, v0, u1, v1] = part, c = o.shade ?? 1;
    for (let i = 0; i < 4; i++) { p.fromBufferAttribute(P, i).applyMatrix4(this.m); if (o.normal) q.set(...o.normal); else q.fromBufferAttribute(N, i).transformDirection(this.m); F.pos.push(p.x, p.y, p.z); F.nor.push(q.x, q.y, q.z); F.uv.push(u0 + (u1 - u0) * T.getX(i), v0 + (v1 - v0) * T.getY(i)); F.tint.push(c, c, c); } const ix = g.index; for (let i = 0; i < 6; i++) F.idx.push(first + ix.getX(i)); g.dispose(); return this;
  }

  // --- parts of houses ---
  // Wall along x or z with holes [from, to, bottom, top, kind] (heights above the storey floor). kind 'bare': no frame, 'open': a window without a middle bar
  wall(look, axis, at, from, to, y, h, holes = [], o = {}) {
    const T = o.thick ?? .3, piece = (l, a, b, c, d, lo, hi, q) => (axis === 'x' ? this.span(l, a, b, c, d, y + lo, y + hi, q) : this.span(l, c, d, a, b, y + lo, y + hi, q)), put = (a, b, lo, hi, l = look, t = T, q = o) => {
      piece(l, a, b, at - t / 2, at + t / 2, lo, hi, q); if (q === o && o.inner) { const s = o.inner.side, e = at + s * T / 2, f = e + s * .015; piece(o.inner.look ?? 'stucco', a, b, Math.min(e, f), Math.max(e, f), lo, hi, { ghost: true, edge: false, tint: o.inner.tint }); } }; let c = from; // inner: { side: 1 or -1, look, tint }: what the room sees
    for (const [a, b, lo, hi, kind] of [...holes].sort((u, v) => u[0] - v[0])) {
      put(c, a, 0, h); put(a, b, 0, lo); put(a, b, hi, h); c = b; const frame = { tint: o.frame ?? [2.2, 2.1, 1.9], ghost: true, edge: false };
      if (kind === 'bare') continue; const f = .07, w = T + .06; put(a, a + f, lo, hi, 'trim', w, frame); put(b - f, b, lo, hi, 'trim', w, frame); put(a + f, b - f, hi - f, hi, 'trim', w, frame); // door posts and window frames
      if (lo > 0) { put(a - .06, b + .06, lo - .07, lo, 'concrete', T + .14, { edge: false, ghost: true, tint: [1.2, 1.2, 1.15] }); if (b - a > 1.5 && kind !== 'open') put((a + b) / 2 - f / 2, (a + b) / 2 + f / 2, lo, hi - f, 'trim', .06, frame); }
    }
    put(c, to, 0, h);
  }
  // Ground in pieces, so that no piece is larger than a block
  ground(look, x0, x1, z0, z1, y, o = {}) { const c = this.cell / 2; for (let x = x0; x < x1 - .01;) { const e = Math.min(x1, (Math.floor(x / c + .001) + 1) * c); for (let z = z0; z < z1 - .01;) { const f = Math.min(z1, (Math.floor(z / c + .001) + 1) * c); this.span(look, x, e, z, f, o.deep ?? y - .4, y, { edge: false, ...o }); z = f; } x = e; } return this; }
  // Floor of an upper storey with a hole for the stairs: [x0, x1, z0, z1]
  slab(x0, x1, z0, z1, y, hole, { top = 'floor', tint } = {}) {
    { const o = { edge: false, tint: [1.2, 1.16, 1.06, 1] }, e = .035, t = .34; this.span('concrete', x0 - e, x1 + e, z0 - e, z0 + t, y - .2, y, o); this.span('concrete', x0 - e, x1 + e, z1 - t, z1 + e, y - .2, y, o); this.span('concrete', x0 - e, x0 + t, z0 + t, z1 - t, y - .2, y, o); this.span('concrete', x1 - t, x1 + e, z0 + t, z1 - t, y - .2, y, o); x0 += t; x1 -= t; z0 += t; z1 -= t; if (hole) hole = [Math.max(hole[0], x0), Math.min(hole[1], x1), Math.max(hole[2], z0), Math.min(hole[3], z1)]; } // seen from outside: a band of concrete
    const put = (a, b, c, d) => { this.span(top, a, b, c, d, y - .16, y, { tint, edge: false }); this.span('ceiling', a, b, c, d, y - .2, y - .16, { ghost: true, tint: [1.6, 1.62, 1.66, 1] }); }; if (!hole) return put(x0, x1, z0, z1); const [a, b, c, d] = hole; put(x0, a, z0, z1); put(b, x1, z0, z1); put(a, b, z0, c); put(a, b, d, z1);
  }
  // Solid stairs from a start point, rising along +x, -x, +z or -z between two sides. guard: the open side (0 or 1) gets a handrail, so nobody walks into the steps from there
  stairs(axis, dir, start, a0, a1, rise = 3.2, y0 = 0, { look = 'concrete', tread = .3, n = 16, tint, guard } = {}) {
    for (let i = 0; i < n; i++) { const s = start + dir * i * tread, e = s + dir * tread, lo = Math.min(s, e), hi = Math.max(s, e), y = y0 + (i + 1) * rise / n, low = Math.max(y0, y - .9); if (axis === 'x') this.span(look, lo, hi, a0, a1, low, y, { tint }); else this.span(look, a0, a1, lo, hi, low, y, { tint }); }
    if (guard !== undefined) this.handrail(axis, start + dir * tread, dir * tread, n - 1, guard ? a1 - .05 : a0 + .05, y0 + rise / n, rise / n);
    return start + dir * n * tread;
  }
  // A handrail that climbs with the steps. from: where its first step begins, go: length of a step (with its direction), up: height of a step
  handrail(axis, from, go, n, side, y, up) {
    const dark = { ghost: true, edge: false, tint: [.8, .8, .85] }, put = (t, l, y0, h, w, o) => axis === 'x' ? this.box('trim', from + t, y0, side, l, h, w, o) : this.box('trim', side, y0, from + t, w, h, l, o);
    for (let i = 0; i < n; i += 2) put(go * (i + .5), .03, y + i * up, up + .9, .03, dark);
    for (const [h, thick] of [[.93, .055], [.5, .025]]) { const g = new THREE.BoxGeometry(Math.hypot(go * n, up * n), thick, thick); g.rotateZ(Math.atan2(up, Math.abs(go))); if (go < 0) g.rotateY(Math.PI); if (axis === 'z') g.rotateY(-Math.PI / 2); g.translate(axis === 'x' ? from + go * n / 2 : side, y + up * (n / 2 + .5) + h, axis === 'x' ? side : from + go * n / 2); this.shape('trim', g, dark); }
    for (let i = 0; i < n; i += 3) { const k = Math.min(3, n - i), l = Math.abs(go) * k, t = from + go * (i + k / 2); if (axis === 'x') this.wall3(t, y + i * up, side, l, up * k + .95, .05, BODY); else this.wall3(side, y + i * up, t, .05, up * k + .95, l, BODY); } return this;
  }
  // A railing one can see and shoot through, and lean on
  rail(x0, z0, x1, z1, y, h = 1) { const l = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(-(z1 - z0), x1 - x0), dark = { ghost: true, edge: false, tint: [.8, .8, .85] }; this.in((x0 + x1) / 2, y, (z0 + z1) / 2, a, () => { this.box('trim', 0, h - .05, 0, l, .05, .07, dark); this.box('trim', 0, .08, 0, l, .03, .03, dark); for (let i = 0, n = Math.max(1, Math.round(l / .16)); i <= n; i++) this.box('trim', -l / 2 + l * i / n, 0, 0, .022, h - .03, .022, dark); this.wall3(0, 0, 0, l, h, .07, BODY); }); }

  // What comes out: { walls: [geometry per block], small: [the same for small pieces], rooms: [the same for the furniture of each house], cards, veil: geometry of the flat pictures, solid }
  done() {
    const pack = L => {
      const g = new THREE.BufferGeometry(), n = L.n, set = (name, a, k, norm = false) => g.setAttribute(name, new THREE.BufferAttribute(a.slice(0, n * k), k, norm)); set('position', L.pos, 3); set('normal', L.nor, 4, true); set('uv', L.uv, 2); set('rim', L.rim, 4); set('look', L.look, 4); set('tint', L.tint, 4, true);
      const all = new (n > 65535 ? Uint32Array : Uint16Array)(L.wide.length + L.i); all.set(L.wide); all.set(L.idx.subarray(0, L.i), L.wide.length); g.userData.wide = L.wide.length; g.setIndex(new THREE.BufferAttribute(all, 1)); /* the large faces first */ g.computeBoundingSphere(); g.computeBoundingBox(); return g;
    }, flat = F => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(F.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(F.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(F.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(F.tint, 3)); g.setIndex(F.idx); g.computeBoundingSphere(); return g; }, all = [...this.blocks.values()];
    return { walls: all.filter(b => !b.small && !b.room).map(pack), rooms: all.filter(b => b.room).map(pack), small: all.filter(b => b.small).map(pack), cards: flat(this.flat), veil: flat(this.veil), solid: Solid.sorted(Float32Array.from(this.verts), Uint8Array.from(this.flags)) };
  }
}
export { SEE, SOFT, BODY };
