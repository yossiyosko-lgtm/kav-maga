// The solid part of a map: rays and bodies against all its triangles. Bots ask "can I see him?" and bullets ask "what did I hit?" dozens of times per frame, and every person
// pushes against the walls. Everything is kept in flat arrays: fast to search, and nothing for the browser to go through when it cleans its memory
// (the octree of three.js held hundreds of thousands of small objects, and each cleaning stopped the game for a moment). Same rules as that octree: only front faces stop a ray.
import * as THREE from 'three';
const LEAF = 4, stack = new Int32Array(64), found = new Int32Array(512), clamp1 = x => x < 0 ? 0 : x > 1 ? 1 : x;
class Face { constructor(solid, i) { this.solid = solid; this.i = i; } getNormal(out) { const { n } = this.solid, k = this.i * 3; return out.set(n[k], n[k + 1], n[k + 2]); } }
export class Solid {
  constructor(root) {
    const list = [], p = new THREE.Vector3(); root.updateWorldMatrix(true, true);
    root.traverse(o => { if (!o.isMesh) return; const at = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : at.count; for (let i = 0; i + 2 < n; i += 3) for (let k = 0; k < 3; k++) { p.fromBufferAttribute(at, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld); list.push(p.x, p.y, p.z); } });
    const raw = Float64Array.from(list), n = raw.length / 9; list.length = 0;
    const box = new Float64Array(n * 6), mid = new Float64Array(n * 3), order = Int32Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const x = raw[i * 9 + a], y = raw[i * 9 + 3 + a], z = raw[i * 9 + 6 + a], lo = Math.min(x, y, z), hi = Math.max(x, y, z); box[i * 6 + a] = lo - 1e-5; box[i * 6 + 3 + a] = hi + 1e-5; mid[i * 3 + a] = (lo + hi) / 2; }
    const bounds = [], info = []; // per node: six numbers, and [first triangle, count] of a leaf or [right child, 0]; the left child is always the next node
    const build = (from, to) => {
      const id = info.length / 2; info.push(0, 0); const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], c = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = from; i < to; i++) for (let a = 0, t = order[i]; a < 3; a++) { b[a] = Math.min(b[a], box[t * 6 + a]); b[a + 3] = Math.max(b[a + 3], box[t * 6 + 3 + a]); const m = mid[t * 3 + a]; c[a] = Math.min(c[a], m); c[a + 3] = Math.max(c[a + 3], m); }
      bounds.push(...b); if (to - from <= LEAF) { info[id * 2] = from; info[id * 2 + 1] = to - from; return; }
      const s = [c[3] - c[0], c[4] - c[1], c[5] - c[2]], a = s[0] > s[1] ? (s[0] > s[2] ? 0 : 2) : s[1] > s[2] ? 1 : 2; order.subarray(from, to).sort((p, q) => mid[p * 3 + a] - mid[q * 3 + a]); const m = (from + to) >> 1;
      build(from, m); info[id * 2] = info.length / 2; build(m, to);
    };
    if (n) build(0, n); this.box = Float64Array.from(bounds); this.info = Int32Array.from(info); this.order = order;
    const v = this.v = new Float64Array(n * 9), N = this.n = new Float64Array(n * 3); // per triangle: one corner and the two edges that leave it, and the direction it faces
    order.forEach((t, i) => {
      const j = i * 9, q = t * 9; for (let a = 0; a < 3; a++) { v[j + a] = raw[q + a]; v[j + 3 + a] = raw[q + 3 + a] - raw[q + a]; v[j + 6 + a] = raw[q + 6 + a] - raw[q + a]; }
      const x = v[j + 4] * v[j + 8] - v[j + 5] * v[j + 7], y = v[j + 5] * v[j + 6] - v[j + 3] * v[j + 8], z = v[j + 3] * v[j + 7] - v[j + 4] * v[j + 6], l = Math.hypot(x, y, z) || 1; N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l;
    });
  }
  // Nearest triangle within `max` metres, or any one if that is enough. The answer is in this.t (distance); returns its number or -1.
  hit(ox, oy, oz, dx, dy, dz, max, any) {
    const { box, info, v } = this, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0, best = -1; this.t = max; if (!info.length) return -1; stack[sp++] = 0;
    while (sp) {
      const id = stack[--sp], k = id * 6; let lo = 0, hi = this.t, p = (box[k] - ox) * ix, q = (box[k + 3] - ox) * ix; if (p > q) { const s = p; p = q; q = s; } if (p > lo) lo = p; if (q < hi) hi = q;
      p = (box[k + 1] - oy) * iy; q = (box[k + 4] - oy) * iy; if (p > q) { const s = p; p = q; q = s; } if (p > lo) lo = p; if (q < hi) hi = q;
      p = (box[k + 2] - oz) * iz; q = (box[k + 5] - oz) * iz; if (p > q) { const s = p; p = q; q = s; } if (p > lo) lo = p; if (q < hi) hi = q; if (lo > hi) continue;
      const n = info[id * 2 + 1]; if (!n) { stack[sp++] = info[id * 2]; stack[sp++] = id + 1; continue; }
      for (let i = info[id * 2], e = i + n; i < e; i++) {
        const j = i * 9, ax = v[j + 3], ay = v[j + 4], az = v[j + 5], bx = v[j + 6], by = v[j + 7], bz = v[j + 8], px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz; if (det < 1e-12) continue; // seen from behind, or edge on
        const tx = ox - v[j], ty = oy - v[j + 1], tz = oz - v[j + 2], u = tx * px + ty * py + tz * pz; if (u < 0 || u > det) continue;
        const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax, w = dx * qx + dy * qy + dz * qz; if (w < 0 || u + w > det) continue;
        const t = (bx * qx + by * qy + bz * qz) / det; if (t < 0 || t >= this.t) continue; this.t = t; best = i; if (any) return best;
      }
    }
    return best;
  }
  ray(o, d, max) {
    const l = Math.hypot(d.x, d.y, d.z); if (!l) return null; const i = this.hit(o.x, o.y, o.z, d.x / l, d.y / l, d.z / l, max, false); if (i < 0) return null;
    const t = this.t; return { distance: t, position: new THREE.Vector3(o.x + d.x / l * t, o.y + d.y / l * t, o.z + d.z / l * t), triangle: new Face(this, i) };
  }
  // Nothing between two points
  clear(a, b) { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.hypot(x, y, z); return l < .05 || this.hit(a.x, a.y, a.z, x / l, y / l, z / l, l - .05, true) < 0; }
  // Is a standing body (a capsule from three.js) inside the walls? Returns the way out: { normal, depth }, or false.
  capsuleIntersect(cap) {
    const { box, info, v, n } = this, { start: S, end: E, radius: R } = cap; if (!info.length) return false; let sx = S.x, sy = S.y, sz = S.z; const rx = E.x - sx, ry = E.y - sy, rz = E.z - sz, bb = rx * rx + ry * ry + rz * rz;
    const x0 = Math.min(sx, E.x) - R, x1 = Math.max(sx, E.x) + R, y0 = Math.min(sy, E.y) - R, y1 = Math.max(sy, E.y) + R, z0 = Math.min(sz, E.z) - R, z1 = Math.max(sz, E.z) + R; let sp = 0, count = 0; stack[sp++] = 0;
    while (sp) {
      const id = stack[--sp], k = id * 6; if (box[k] > x1 || box[k + 3] < x0 || box[k + 1] > y1 || box[k + 4] < y0 || box[k + 2] > z1 || box[k + 5] < z0) continue;
      const m = info[id * 2 + 1]; if (!m) { stack[sp++] = info[id * 2]; stack[sp++] = id + 1; continue; } for (let i = info[id * 2], e = i + m; i < e && count < found.length; i++) found[count++] = i;
    }
    let hit = false;
    for (let f = 0; f < count; f++) {
      const i = found[f], j = i * 9, nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2], ax = v[j], ay = v[j + 1], az = v[j + 2], ux = v[j + 3], uy = v[j + 4], uz = v[j + 5], wx = v[j + 6], wy = v[j + 7], wz = v[j + 8];
      const d1 = nx * (sx - ax) + ny * (sy - ay) + nz * (sz - az) - R, d2 = d1 + nx * rx + ny * ry + nz * rz; if ((d1 > 0 && d2 > 0) || (d1 < -R && d2 < -R)) continue;
      // through the face itself
      const k = Math.abs(d1 / (Math.abs(d1) + Math.abs(d2))), px = sx + rx * k - ax, py = sy + ry * k - ay, pz = sz + rz * k - az, d00 = wx * wx + wy * wy + wz * wz, d01 = wx * ux + wy * uy + wz * uz, d02 = wx * px + wy * py + wz * pz, d11 = ux * ux + uy * uy + uz * uz, d12 = ux * px + uy * py + uz * pz, q = d00 * d11 - d01 * d01;
      if (q !== 0) { const a = (d11 * d02 - d01 * d12) / q, b = (d00 * d12 - d01 * d02) / q; if (a >= 0 && b >= 0 && a + b <= 1) { const depth = Math.abs(Math.min(d1, d2)); hit = true; sx += nx * depth; sy += ny * depth; sz += nz * depth; continue; } }
      // or past one of its edges
      for (let e = 0; e < 3; e++) {
        const ox = e === 1 ? ax + ux : e === 2 ? ax + wx : ax, oy = e === 1 ? ay + uy : e === 2 ? ay + wy : ay, oz = e === 1 ? az + uz : e === 2 ? az + wz : az, ex = e === 0 ? ux : e === 1 ? wx - ux : -wx, ey = e === 0 ? uy : e === 1 ? wy - uy : -wy, ez = e === 0 ? uz : e === 1 ? wz - uz : -wz;
        const gx = ox - sx, gy = oy - sy, gz = oz - sz, a = rx * ex + ry * ey + rz * ez, c = ex * ex + ey * ey + ez * ez, d = ex * gx + ey * gy + ez * gz, r = rx * gx + ry * gy + rz * gz, div = bb * c - a * a; let t1, t2;
        if (Math.abs(div) < 1e-10) { const p1 = -d / c, p2 = (a - d) / c; if (Math.abs(p1 - .5) < Math.abs(p2 - .5)) { t1 = 0; t2 = p1; } else { t1 = 1; t2 = p2; } } else { t1 = (d * a + r * -c) / -div; t2 = (t1 * a - d) / c; }
        t1 = clamp1(t1); t2 = clamp1(t2); const mx = sx + rx * t1 - ox - ex * t2, my = sy + ry * t1 - oy - ey * t2, mz = sz + rz * t1 - oz - ez * t2, l = Math.sqrt(mx * mx + my * my + mz * mz);
        if (l < R) { const depth = (R - l) / (l || 1); hit = true; sx += mx * depth; sy += my * depth; sz += mz * depth; break; }
      }
    }
    if (!hit) return false; const normal = new THREE.Vector3(sx - S.x, sy - S.y, sz - S.z), depth = normal.length(); return { normal: normal.normalize(), depth };
  }
}
