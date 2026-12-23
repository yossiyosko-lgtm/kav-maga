// Fast rays against the map. Bots ask "can I see him?" and bullets ask "what did I hit?" dozens of times per frame;
// the octree from three.js answers with lists of objects, this tree answers from flat arrays, many times faster. Same rule: only front faces stop a ray.
import * as THREE from 'three';
const LEAF = 4, stack = new Int32Array(64);
export class Solid {
  constructor(octree) {
    const set = new Set(), dig = t => { for (const x of t.triangles) set.add(x); t.subTrees.forEach(dig); }; dig(octree); const src = this.src = [...set], n = src.length;
    const box = new Float64Array(n * 6), mid = new Float64Array(n * 3), order = Int32Array.from({ length: n }, (_, i) => i);
    src.forEach((t, i) => { ['x', 'y', 'z'].forEach((k, a) => { const lo = Math.min(t.a[k], t.b[k], t.c[k]), hi = Math.max(t.a[k], t.b[k], t.c[k]); box[i * 6 + a] = lo - 1e-5; box[i * 6 + 3 + a] = hi + 1e-5; mid[i * 3 + a] = (lo + hi) / 2; }); });
    const bounds = [], info = []; // per node: six numbers, and [first triangle, count] of a leaf or [right child, 0]; the left child is always the next node
    const build = (from, to) => {
      const id = info.length / 2; info.push(0, 0); const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], c = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = from; i < to; i++) for (let a = 0, t = order[i]; a < 3; a++) { b[a] = Math.min(b[a], box[t * 6 + a]); b[a + 3] = Math.max(b[a + 3], box[t * 6 + 3 + a]); const m = mid[t * 3 + a]; c[a] = Math.min(c[a], m); c[a + 3] = Math.max(c[a + 3], m); }
      bounds.push(...b); if (to - from <= LEAF) { info[id * 2] = from; info[id * 2 + 1] = to - from; return; }
      const s = [c[3] - c[0], c[4] - c[1], c[5] - c[2]], a = s[0] > s[1] ? (s[0] > s[2] ? 0 : 2) : s[1] > s[2] ? 1 : 2; order.subarray(from, to).sort((p, q) => mid[p * 3 + a] - mid[q * 3 + a]); const m = (from + to) >> 1;
      build(from, m); info[id * 2] = info.length / 2; build(m, to);
    };
    if (n) build(0, n); this.box = Float64Array.from(bounds); this.info = Int32Array.from(info); this.order = order;
    const v = this.v = new Float64Array(n * 9); order.forEach((t, i) => { const { a, b, c } = src[t]; v.set([a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z], i * 9); });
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
    const t = this.t; return { distance: t, position: new THREE.Vector3(o.x + d.x / l * t, o.y + d.y / l * t, o.z + d.z / l * t), triangle: this.src[this.order[i]] };
  }
  // Nothing between two points
  clear(a, b) { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.hypot(x, y, z); return l < .05 || this.hit(a.x, a.y, a.z, x / l, y / l, z / l, l - .05, true) < 0; }
}
