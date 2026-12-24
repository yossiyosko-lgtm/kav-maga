// The solid part of a map: rays and bodies against all its triangles. Bots ask "can I see him?" and bullets ask "what did I hit?" dozens of times per frame, and every person
// pushes against the walls. Everything is kept in flat arrays: fast to search, and nothing for the browser to go through when it cleans its memory
// (the octree of three.js held hundreds of thousands of small objects, and each cleaning stopped the game for a moment). Same rules as that octree: only front faces stop a ray.
import * as THREE from 'three';
const LEAF = 4, stack = new Int32Array(64), enter = new Float64Array(64), found = new Int32Array(4096), line = new Float64Array(7), clamp1 = x => x < 0 ? 0 : x > 1 ? 1 : x;
// What a triangle is made of. TWO: a sheet that counts from both sides. SEE: one can see through it (glass, a fence, leaves). SOFT: leaves, nothing stops there but sight.
// BODY: only bodies are stopped (railings, wire fences): one sees and shoots through it.
export const TWO = 1, SEE = 2, SOFT = 4, BODY = 8;
class Face { constructor(solid, i, side) { this.solid = solid; this.i = i; this.side = side; } getNormal(out) { const { n } = this.solid, k = this.i * 3, s = this.side; return out.set(n[k] * s, n[k + 1] * s, n[k + 2] * s); } }

// The order in which the search tree wants its triangles: halved along the longest side again and again. With the triangles kept in this order the tree itself needs no storage,
// and building it is one quick pass, so a prepared map stores its triangles this way (mapbake.js). mid: middle of every triangle.
export function arrange(mid, n) {
  const order = new Int32Array(n); for (let i = 0; i < n; i++) order[i] = i;
  const split = (from, to) => {
    if (to - from <= LEAF) return; let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = from; i < to; i++) { const k = order[i] * 3, x = mid[k], y = mid[k + 1], z = mid[k + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const a = x1 - x0 > y1 - y0 ? (x1 - x0 > z1 - z0 ? 0 : 2) : y1 - y0 > z1 - z0 ? 1 : 2, m = (from + to) >> 1, b = (a + 1) % 3, c = (a + 2) % 3, at = i => { const k = order[i] * 3; return mid[k + a] + mid[k + b] * .01 + mid[k + c] * .003; }; let lo = from, hi = to - 1; // many triangles share a middle: the other two sides keep neighbours together
    while (lo < hi) { // everything below the middle to the left of it, without sorting the rest
      const p = at((lo + hi) >> 1); let i = lo, j = hi; while (i <= j) { while (at(i) < p) i++; while (at(j) > p) j--; if (i <= j) { const t = order[i]; order[i++] = order[j]; order[j--] = t; } }
      if (m <= j) hi = j; else if (m >= i) lo = i; else break;
    }
    split(from, m); split(m, to);
  };
  split(0, n); return order;
}
export class Solid {
  // thin: bodies are stopped by the back of every wall too (maps made by others often have walls of a single sheet)
  // verts: x, y, z. tris: three corners each, in the order of arrange(). flags: one number per triangle, or nothing.
  constructor({ verts, tris, flags = new Uint8Array(tris.length / 3) }) {
    const n = this.count = tris.length / 3, v = this.v = new Float32Array(n * 9), N = this.n = new Float32Array(n * 3); this.f = flags; // per triangle: one corner and the two edges that leave it, and the direction it faces
    for (let i = 0, j = 0; i < n; i++, j += 9) {
      const a = tris[i * 3] * 3, b = tris[i * 3 + 1] * 3, c = tris[i * 3 + 2] * 3; for (let k = 0; k < 3; k++) { v[j + k] = verts[a + k]; v[j + 3 + k] = verts[b + k] - verts[a + k]; v[j + 6 + k] = verts[c + k] - verts[a + k]; }
      const x = v[j + 4] * v[j + 8] - v[j + 5] * v[j + 7], y = v[j + 5] * v[j + 6] - v[j + 3] * v[j + 8], z = v[j + 3] * v[j + 7] - v[j + 4] * v[j + 6], l = Math.hypot(x, y, z) || 1; N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l;
    }
    const sizes = new Map(), nodes = n => { if (n <= LEAF) return 1; let c = sizes.get(n); if (!c) sizes.set(n, c = 1 + nodes(n >> 1) + nodes(n - (n >> 1))); return c; }, total = n ? nodes(n) : 0;
    const box = this.box = new Float32Array(total * 6), info = this.info = new Int32Array(total * 2); let next = 0; // per node: six numbers, and [first triangle, count] of a leaf or [right child, 0]; the left child is always the next node
    const build = (from, to) => {
      const id = next++, k = id * 6; if (to - from > LEAF) { const m = (from + to) >> 1, l = id + 1; build(from, m); const r = info[id * 2] = next; build(m, to); for (let a = 0; a < 3; a++) { box[k + a] = Math.min(box[l * 6 + a], box[r * 6 + a]); box[k + 3 + a] = Math.max(box[l * 6 + 3 + a], box[r * 6 + 3 + a]); } return; }
      info[id * 2] = from; info[id * 2 + 1] = to - from; for (let a = 0; a < 3; a++) { let lo = 1e9, hi = -1e9; for (let i = from; i < to; i++) for (let q = 0; q < 3; q++) { const c = verts[tris[i * 3 + q] * 3 + a]; if (c < lo) lo = c; if (c > hi) hi = c; } box[k + a] = lo - 1e-4; box[k + 3 + a] = hi + 1e-4; }
    };
    if (n) build(0, n); this.wall = 0;
  }
  // All the meshes under an object, as they stand
  static from(root) {
    const verts = [], p = new THREE.Vector3(); root.updateWorldMatrix(true, true);
    root.traverse(o => { if (!o.isMesh) return; const at = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : at.count; for (let i = 0; i + 2 < n; i += 3) for (let k = 0; k < 3; k++) { p.fromBufferAttribute(at, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld); verts.push(p.x, p.y, p.z); } });
    return Solid.sorted(Float32Array.from(verts));
  }
  // Three corners after another, nine numbers per triangle, and a flag for each
  static sorted(verts, kinds) {
    const n = verts.length / 9, mid = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const x = verts[i * 9 + a], y = verts[i * 9 + 3 + a], z = verts[i * 9 + 6 + a]; mid[i * 3 + a] = (Math.min(x, y, z) + Math.max(x, y, z)) / 2; }
    const tris = new Uint32Array(n * 3), flags = new Uint8Array(n); arrange(mid, n).forEach((t, i) => { tris[i * 3] = t * 3; tris[i * 3 + 1] = t * 3 + 1; tris[i * 3 + 2] = t * 3 + 2; if (kinds) flags[i] = kinds[t]; }); return new Solid({ verts, tris, flags });
  }
  // `line` holds the ray: start, direction, length. (Numbers handed to a function one by one each leave a small object behind for the browser to clean, and this runs dozens of times per frame.)
  // Nearest triangle within that length, or any one if that is enough. The answer is in this.t (distance); returns its number or -1. skip: kinds of triangles that do not count.
  // The nearer half is searched first, so that most of what lies behind it never has to be opened. Of two triangles at the same distance the one with the lower number counts, whatever the order.
  hit(any, skip) {
    const { box, info, v, f } = this, ox = line[0], oy = line[1], oz = line[2], dx = line[3], dy = line[4], dz = line[5], ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0, best = -1, id = 0, near = this.t = line[6]; if (!info.length) return -1;
    if (any) id = this.wall; // a view is most often blocked by the same wall as the last one: ask there first
    for (let first = any; ; first = false) {
      const n = info[id * 2 + 1];
      if (n) for (let i = info[id * 2], e = i + n; i < e; i++) {
        const j = i * 9, ax = v[j + 3], ay = v[j + 4], az = v[j + 5], bx = v[j + 6], by = v[j + 7], bz = v[j + 8], px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det0 = ax * px + ay * py + az * pz; let det = det0, s = 1; if (det0 < 1e-12) { if (det0 > -1e-12 || !(f[i] & TWO)) continue; /* seen from behind, or edge on */ det = -det0; s = -1; }
        const tx = ox - v[j], ty = oy - v[j + 1], tz = oz - v[j + 2], u = (tx * px + ty * py + tz * pz) * s; if (u < 0 || u > det) continue;
        const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax, w = (dx * qx + dy * qy + dz * qz) * s; if (w < 0 || u + w > det) continue;
        const t = (bx * qx + by * qy + bz * qz) / det0; if (t < 0 || t > near || t === near && i > best || f[i] & skip) continue; this.t = near = t; best = i; if (any) { this.wall = id; return best; }
      } else if (!first) {
        const l = id + 1, r = info[id * 2]; let k = l * 6, a = 0, hi = near, p = (box[k] - ox) * ix, q = (box[k + 3] - ox) * ix; if (p > q) { const s = p; p = q; q = s; } if (p > a) a = p; if (q < hi) hi = q;
        p = (box[k + 1] - oy) * iy; q = (box[k + 4] - oy) * iy; if (p > q) { const s = p; p = q; q = s; } if (p > a) a = p; if (q < hi) hi = q; p = (box[k + 2] - oz) * iz; q = (box[k + 5] - oz) * iz; if (p > q) { const s = p; p = q; q = s; } if (p > a) a = p; if (q < hi) hi = q; const left = a <= hi;
        k = r * 6; let b = 0; hi = near; p = (box[k] - ox) * ix; q = (box[k + 3] - ox) * ix; if (p > q) { const s = p; p = q; q = s; } if (p > b) b = p; if (q < hi) hi = q;
        p = (box[k + 1] - oy) * iy; q = (box[k + 4] - oy) * iy; if (p > q) { const s = p; p = q; q = s; } if (p > b) b = p; if (q < hi) hi = q; p = (box[k + 2] - oz) * iz; q = (box[k + 5] - oz) * iz; if (p > q) { const s = p; p = q; q = s; } if (p > b) b = p; if (q < hi) hi = q;
        if (b <= hi) { if (!left) { id = r; continue; } if (b < a) { stack[sp] = l; enter[sp++] = a; id = r; } else { stack[sp] = r; enter[sp++] = b; id = l; } continue; } if (left) { id = l; continue; }
      }
      if (first) { id = 0; continue; } do { if (!sp) return best; id = stack[--sp]; } while (enter[sp] > near);
    }
  }
  ray(o, d, max) {
    const l = Math.hypot(d.x, d.y, d.z); if (!l) return null; line[0] = o.x; line[1] = o.y; line[2] = o.z; line[3] = d.x / l; line[4] = d.y / l; line[5] = d.z / l; line[6] = max; const i = this.hit(false, SOFT | BODY); if (i < 0) return null;
    const t = this.t; return { distance: t, position: new THREE.Vector3(o.x + d.x / l * t, o.y + d.y / l * t, o.z + d.z / l * t), triangle: new Face(this, i, d.x * this.n[i * 3] + d.y * this.n[i * 3 + 1] + d.z * this.n[i * 3 + 2] > 0 ? -1 : 1) };
  }
  // Can one see from a to b? Leaves hide, unless `skip` names them.
  clear(a, b, skip = 0) { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.sqrt(x * x + y * y + z * z); if (l < .05) return true; line[0] = a.x; line[1] = a.y; line[2] = a.z; line[3] = x / l; line[4] = y / l; line[5] = z / l; line[6] = l - .05; return this.hit(true, skip | BODY) < 0; }
  // Is a standing body (a capsule from three.js) inside the walls? Returns the way out: { normal, depth }, or false. any: only whether it is.
  capsuleIntersect(cap, any) {
    const { box, info, v, n, f: F } = this, { start: S, end: E, radius: R } = cap; if (!info.length) return false; let sx = S.x, sy = S.y, sz = S.z; const rx = E.x - sx, ry = E.y - sy, rz = E.z - sz, bb = rx * rx + ry * ry + rz * rz;
    const x0 = Math.min(sx, E.x) - R, x1 = Math.max(sx, E.x) + R, y0 = Math.min(sy, E.y) - R, y1 = Math.max(sy, E.y) + R, z0 = Math.min(sz, E.z) - R, z1 = Math.max(sz, E.z) + R; let sp = 0, count = 0; stack[sp++] = 0;
    while (sp) {
      const id = stack[--sp], k = id * 6; if (box[k] > x1 || box[k + 3] < x0 || box[k + 1] > y1 || box[k + 4] < y0 || box[k + 2] > z1 || box[k + 5] < z0) continue;
      const m = info[id * 2 + 1]; if (!m) { stack[sp++] = info[id * 2]; stack[sp++] = id + 1; continue; } for (let i = info[id * 2], e = i + m; i < e && count < found.length; i++) if (!(F[i] & SOFT)) found[count++] = i;
    }
    let hit = false;
    for (let f = 0; f < count; f++) {
      const i = found[f], j = i * 9; let nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2]; const ax = v[j], ay = v[j + 1], az = v[j + 2], ux = v[j + 3], uy = v[j + 4], uz = v[j + 5], wx = v[j + 6], wy = v[j + 7], wz = v[j + 8];
      if ((F[i] & TWO || this.thin) && nx * (sx + rx * .5 - ax) + ny * (sy + ry * .5 - ay) + nz * (sz + rz * .5 - az) < 0) { nx = -nx; ny = -ny; nz = -nz; } // a sheet pushes to the side one stands on
      const d1 = nx * (sx - ax) + ny * (sy - ay) + nz * (sz - az) - R, d2 = d1 + nx * rx + ny * ry + nz * rz; if ((d1 > 0 && d2 > 0) || (d1 < -R && d2 < -R)) continue;
      // through the face itself
      const k = Math.abs(d1 / (Math.abs(d1) + Math.abs(d2))), px = sx + rx * k - ax, py = sy + ry * k - ay, pz = sz + rz * k - az, d00 = wx * wx + wy * wy + wz * wz, d01 = wx * ux + wy * uy + wz * uz, d02 = wx * px + wy * py + wz * pz, d11 = ux * ux + uy * uy + uz * uz, d12 = ux * px + uy * py + uz * pz, q = d00 * d11 - d01 * d01;
      if (q !== 0) { const a = (d11 * d02 - d01 * d12) / q, b = (d00 * d12 - d01 * d02) / q; if (a >= 0 && b >= 0 && a + b <= 1) { const depth = Math.abs(Math.min(d1, d2)); if (any) return true; hit = true; sx += nx * depth; sy += ny * depth; sz += nz * depth; continue; } }
      // or past one of its edges
      for (let e = 0; e < 3; e++) {
        const ox = e === 1 ? ax + ux : e === 2 ? ax + wx : ax, oy = e === 1 ? ay + uy : e === 2 ? ay + wy : ay, oz = e === 1 ? az + uz : e === 2 ? az + wz : az, ex = e === 0 ? ux : e === 1 ? wx - ux : -wx, ey = e === 0 ? uy : e === 1 ? wy - uy : -wy, ez = e === 0 ? uz : e === 1 ? wz - uz : -wz;
        const gx = ox - sx, gy = oy - sy, gz = oz - sz, a = rx * ex + ry * ey + rz * ez, c = ex * ex + ey * ey + ez * ez, d = ex * gx + ey * gy + ez * gz, r = rx * gx + ry * gy + rz * gz, div = bb * c - a * a; let t1, t2;
        if (Math.abs(div) < 1e-10) { const p1 = -d / c, p2 = (a - d) / c; if (Math.abs(p1 - .5) < Math.abs(p2 - .5)) { t1 = 0; t2 = p1; } else { t1 = 1; t2 = p2; } } else { t1 = (d * a + r * -c) / -div; t2 = (t1 * a - d) / c; }
        t1 = clamp1(t1); t2 = clamp1(t2); const mx = sx + rx * t1 - ox - ex * t2, my = sy + ry * t1 - oy - ey * t2, mz = sz + rz * t1 - oz - ez * t2, l = Math.sqrt(mx * mx + my * my + mz * mz);
        if (l < R) { if (any) return true; const depth = (R - l) / (l || 1); hit = true; sx += mx * depth; sy += my * depth; sz += mz * depth; break; }
      }
    }
    if (!hit) return false; const normal = new THREE.Vector3(sx - S.x, sy - S.y, sz - S.z), depth = normal.length(); return { normal: normal.normalize(), depth };
  }
}
