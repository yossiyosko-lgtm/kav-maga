// Walkable grid built from any map's collision octree. Several floors per cell, one-way drops, A*.
import * as THREE from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), DOWN = V(0, -1, 0);
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1];

export class Nav {
  constructor(world) {
    const { min, max } = world.bounds, w = max.x - min.x, d = max.z - min.z;
    const s = this.s = Math.max(.6, Math.sqrt(w * d / 26000)); this.x0 = min.x; this.z0 = min.z; this.nx = Math.ceil(w / s); this.nz = Math.ceil(d / s);
    this.first = new Int32Array(this.nx * this.nz + 1);
    const cap = new Capsule(V(), V(), .33), xs = [], ys = [], zs = [], cx = [], cz = [];
    // The lowest 35 cm are ignored: bots can step over that.
    const fits = (x, y, z) => { cap.start.set(x, y + .7, z); cap.end.set(x, y + 1.42, z); return !world.octree.capsuleIntersect(cap); };
    const n = V(), o = V();
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      this.first[j * this.nx + i] = xs.length; const x = min.x + (i + .5) * s, z = min.z + (j + .5) * s; let y = max.y + 1;
      for (let l = 0; l < 5; l++) { const h = world.ray(o.set(x, y, z), DOWN); if (!h) break; y = h.position.y - .06; if (h.triangle.getNormal(n).y > .68 && fits(x, h.position.y, z)) { xs.push(x); ys.push(h.position.y); zs.push(z); cx.push(i); cz.push(j); } }
    }
    const N = this.n = xs.length; this.first[this.nx * this.nz] = N;
    this.x = Float32Array.from(xs); this.y = Float32Array.from(ys); this.z = Float32Array.from(zs); this.cx = Int16Array.from(cx); this.cz = Int16Array.from(cz);
    this.link = new Int32Array(N * 8).fill(-1); const drops = [];
    for (let a = 0; a < N; a++) for (let k = 0; k < 8; k++) {
      const i = cx[a] + DX[k], j = cz[a] + DZ[k]; if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
      const c = j * this.nx + i, run = Math.hypot(DX[k], DZ[k]) * s;
      for (let b = this.first[c]; b < this.first[c + 1]; b++) {
        const dy = ys[b] - ys[a], mx = (xs[a] + xs[b]) / 2, mz = (zs[a] + zs[b]) / 2;
        if (Math.abs(dy) > .3) {
          // A ramp or stairs rise bit by bit; a ledge jumps.
          let last = ys[a], ramp = Math.abs(dy) < run * 1.1; for (let q = 1; q <= 6 && ramp; q++) { const t = q / 6, h = world.ray(o.set(xs[a] + (xs[b] - xs[a]) * t, Math.max(ys[a], ys[b]) + .5, zs[a] + (zs[b] - zs[a]) * t), DOWN, 2); ramp = !!h && Math.abs(h.position.y - last) < .32; if (h) last = h.position.y; }
          // Drops: only where the whole fall is clear.
          if (!ramp) { if (dy < 0 && dy > -3.2 && fits(mx, ys[a], mz)) { const f = world.ray(o.set(xs[b], ys[a] + .5, zs[b]), DOWN, 5); let free = f && Math.abs(f.position.y - ys[b]) < .1; for (let y = ys[b] + .5; y < ys[a] + .3 && free; y += .5) free = fits(xs[b], y, zs[b]); if (free) drops.push(a, k, b); } continue; }
        }
        let ok = true; for (let q = 1, m = Math.max(2, Math.ceil(run / .45)); q < m && ok; q++) { const t = q / m; ok = fits(xs[a] + (xs[b] - xs[a]) * t, ys[a] + dy * t, zs[a] + (zs[b] - zs[a]) * t); }
        if (ok) { this.link[a * 8 + k] = b; break; }
      }
    }
    // Areas that connect both ways. The biggest one is the playable map.
    this.area = new Int32Array(N).fill(-1); const size = []; const back = b => { for (let k = 0; k < 8; k++) if (this.link[b * 8 + (k + 4) % 8] >= 0) return true; return false; };
    for (let a = 0; a < N; a++) if (this.area[a] < 0) { const id = size.length, q = [a]; this.area[a] = id; let c = 0; while (q.length) { const u = q.pop(); c++; for (let k = 0; k < 8; k++) { const v = this.link[u * 8 + k]; if (v >= 0 && this.area[v] < 0 && back(v)) { this.area[v] = id; q.push(v); } } } size.push(c); }
    this.main = size.indexOf(Math.max(...size)); this.mainSize = size[this.main] ?? 0;
    for (let i = 0; i < drops.length; i += 3) { const [a, k, b] = [drops[i], drops[i + 1], drops[i + 2]]; if (this.link[a * 8 + k] < 0 && (this.area[b] === this.main || this.area[b] === this.area[a])) this.link[a * 8 + k] = b; }
    // Walking along walls costs a little more, so routes look natural.
    this.edge = new Uint8Array(N); for (let a = 0; a < N; a++) for (let k = 0; k < 8; k++) if (this.link[a * 8 + k] < 0) this.edge[a]++;
    this.g = new Float32Array(N); this.from = new Int32Array(N); this.mark = new Uint32Array(N); this.shut = new Uint32Array(N); this.stamp = 0; this.cost = new Float32Array(N); this.priced = new Uint32Array(N);
    this.run = new Float32Array(N * 8); for (let a = 0; a < N; a++) for (let k = 0; k < 8; k++) { const v = this.link[a * 8 + k]; if (v >= 0) this.run[a * 8 + k] = Math.hypot(xs[v] - xs[a], zs[v] - zs[a], ys[v] - ys[a]); }
  }
  pos(i, out = V()) { return out.set(this.x[i], this.y[i], this.z[i]); }
  // Closest node to a point at foot height
  at(p, reach = 3) {
    const ci = Math.floor((p.x - this.x0) / this.s), cj = Math.floor((p.z - this.z0) / this.s); let best = -1, bd = 1e9;
    for (let r = 0; r <= reach; r++) {
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
        const c = j * this.nx + i; for (let a = this.first[c]; a < this.first[c + 1]; a++) { const dy = Math.abs(this.y[a] - p.y); if (dy > 2.2) continue; const d = Math.hypot(this.x[a] - p.x, this.z[a] - p.z) + dy * 2 + (this.area[a] === this.main ? 0 : 3); if (d < bd) { bd = d; best = a; } }
      }
      if (best >= 0 && bd < (r + .5) * this.s + 1) break;
    }
    return best;
  }
  // A*. extra(node) adds cost per metre: danger, flanking, variety. eager > 1 looks straight at the goal first: a slightly longer way, found several times faster.
  path(a, b, extra, eager = 1.35) {
    if (a < 0 || b < 0) return null; if (a === b) return [b];
    const st = ++this.stamp, { g, from, mark, shut, link, x, y, z, run, cost, priced } = this, ids = [a], fs = [0], h = i => { const p = x[i] - x[b], q = z[i] - z[b], r = y[i] - y[b]; return Math.sqrt(p * p + q * q + r * r) * eager; };
    g[a] = 0; mark[a] = st; from[a] = -1;
    while (ids.length) {
      const u = ids[0], li = ids.pop(), lf = fs.pop(), n = ids.length;
      if (n) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && fs[c + 1] < fs[c]) c++; if (fs[c] >= lf) break; ids[i] = ids[c]; fs[i] = fs[c]; i = c; } ids[i] = li; fs[i] = lf; }
      if (u === b) { const out = []; for (let i = b; i >= 0; i = from[i]) out.push(i); return out.reverse(); }
      if (shut[u] === st) continue; shut[u] = st;
      for (let k = 0; k < 8; k++) {
        const v = link[u * 8 + k]; if (v < 0 || shut[v] === st) continue;
        if (priced[v] !== st) { priced[v] = st; cost[v] = 1 + this.edge[v] * .06 + (extra ? extra(v) : 0); } const c = g[u] + run[u * 8 + k] * cost[v];
        if (mark[v] === st && c >= g[v]) continue; g[v] = c; mark[v] = st; from[v] = u;
        let i = ids.length; const f = c + h(v); while (i) { const p = (i - 1) >> 1; if (fs[p] <= f) break; ids[i] = ids[p]; fs[i] = fs[p]; i = p; } ids[i] = v; fs[i] = f;
      }
    }
    return null;
  }
  // Can a bot walk in a straight line between two nodes? Height must change evenly, so nobody cuts into the side of stairs.
  walk(a, b) {
    const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], n = Math.ceil(Math.hypot(dx, dz) / (this.s * .5)); let u = a;
    for (let q = 1; q <= n; q++) {
      const i = Math.floor((this.x[a] + dx * q / n - this.x0) / this.s), j = Math.floor((this.z[a] + dz * q / n - this.z0) / this.s), di = i - this.cx[u], dj = j - this.cz[u]; if (!di && !dj) continue;
      let k = 0; while (k < 8 && (DX[k] !== di || DZ[k] !== dj)) k++; if (k === 8) return false; u = this.link[u * 8 + k]; if (u < 0 || Math.abs(this.y[u] - this.y[a] - (this.y[b] - this.y[a]) * q / n) > .3) return false;
    }
    return u === b;
  }
  // Is there floor a short way from this node in a direction?
  open(a, dx, dz, dist) { let u = a; for (let t = this.s; t <= dist + .01; t += this.s) { const i = Math.floor((this.x[a] + dx * t - this.x0) / this.s), j = Math.floor((this.z[a] + dz * t - this.z0) / this.s), di = i - this.cx[u], dj = j - this.cz[u]; if (!di && !dj) continue; let k = 0; while (k < 8 && (DX[k] !== di || DZ[k] !== dj)) k++; if (k === 8) return false; const v = this.link[u * 8 + k]; if (v < 0 || this.y[u] - this.y[v] > .6) return false; u = v; } return true; }
  // Nearest nodes first, by steps. visit(node) returns true to stop.
  spread(a, max, visit) { const st = ++this.stamp, q = [a]; this.mark[a] = st; for (let i = 0; i < q.length && i < max; i++) { if (visit(q[i])) return q[i]; for (let k = 0; k < 8; k++) { const v = this.link[q[i] * 8 + k]; if (v >= 0 && this.mark[v] !== st) { this.mark[v] = st; q.push(v); } } } return -1; }
}
