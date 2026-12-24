// Walkable grid built from the walls of any map. Several floors per cell, one-way drops, A*.
// It is worked out on the spot for the built-in map, and once, ahead of time, for prepared maps (mapbake.js), which bring it with them: save() and the second argument.
import * as THREE from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), DOWN = V(0, -1, 0);
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1];

export class Nav {
  // area[i] === main: the part of the map where bots spend their time. On a large prepared map that is the place of the battle, and outer is the rest that connects to it.
  outer = -2;
  constructor(world, saved) { if (saved) this.restore(world, saved); else if (world) for (const _ of this.build(world, {})); }
  // The same work in small bites, for a page that must go on answering. shift: a cell whose middle is blocked may use another spot in it, so a coarse grid still passes through doors.
  static async slowly(world, o, tell) { const nav = new Nav(); for (const f of nav.build(world, o)) await tell(f); return nav; }
  *build(world, { cell, shift = false }) {
    this.world = world;
    this.shift = shift;
    const { min, max } = world.bounds, w = max.x - min.x, d = max.z - min.z;
    const s = this.s = cell ?? Math.max(.6, Math.sqrt(w * d / 26000)); this.x0 = min.x; this.z0 = min.z; this.nx = Math.ceil(w / s); this.nz = Math.ceil(d / s);
    this.first = new Int32Array(this.nx * this.nz + 1);
    const cap = new Capsule(V(), V(), .33), xs = [], ys = [], zs = [], cx = [], cz = [], floors = shift ? 8 : 5;
    // The lowest 35 cm are ignored: bots can step over that.
    const fits = (x, y, z) => { cap.start.set(x, y + .7, z); cap.end.set(x, y + 1.42, z); return !world.octree.capsuleIntersect(cap, true); };
    // Halfway between two cells: the way there, the way back and the crossing diagonals ask about the same spot, so its last answer is kept.
    const wide = this.nx * 2 + 1, spots = wide * (this.nz * 2 + 1), at = new Float64Array(spots * 3).fill(NaN), open = new Uint8Array(spots);
    const half = (c, x, y, z) => { const i = c * 3; if (Math.abs(at[i] - x) + Math.abs(at[i + 1] - y) + Math.abs(at[i + 2] - z) < 1e-6) return open[c] === 1; at[i] = x; at[i + 1] = y; at[i + 2] = z; const ok = fits(x, y, z); open[c] = ok ? 1 : 0; return ok; };
    const n = V(), o = V();
    const AROUND = [[.28, 0], [-.28, 0], [0, .28], [0, -.28], [.28, .28], [-.28, .28], [.28, -.28], [-.28, -.28]];
    for (let j = 0; j < this.nz; j++) { yield j / this.nz * .4; for (let i = 0; i < this.nx; i++) {
      this.first[j * this.nx + i] = xs.length; const x = min.x + (i + .5) * s, z = min.z + (j + .5) * s; let y = max.y + 1;
      for (let l = 0; l < floors; l++) { const h = world.ray(o.set(x, y, z), DOWN); if (!h) break; y = h.position.y - .06; if (h.triangle.getNormal(n).y <= .68) continue;
        if (fits(x, h.position.y, z)) { xs.push(x); ys.push(h.position.y); zs.push(z); cx.push(i); cz.push(j); }
        else if (shift) for (const [a, b] of AROUND) { const qx = x + a * s, qz = z + b * s, g = world.ray(o.set(qx, h.position.y + .4, qz), DOWN, .8); if (g && g.triangle.getNormal(n).y > .68 && fits(qx, g.position.y, qz)) { xs.push(qx); ys.push(g.position.y); zs.push(qz); cx.push(i); cz.push(j); break; } } }
    } }
    const N = this.n = xs.length; this.first[this.nx * this.nz] = N;
    this.x = Float32Array.from(xs); this.y = Float32Array.from(ys); this.z = Float32Array.from(zs); this.cx = Int16Array.from(cx); this.cz = Int16Array.from(cz);
    this.link = new Int32Array(N * 8).fill(-1); const drops = [];
    for (let a = 0; a < N; a++) { if (!(a & 255)) yield .4 + a / N * .55; for (let k = 0; k < 8; k++) {
      const i = cx[a] + DX[k], j = cz[a] + DZ[k]; if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
      const c = j * this.nx + i, run0 = shift ? 0 : Math.hypot(DX[k], DZ[k]) * s;
      for (let b = this.first[c]; b < this.first[c + 1]; b++) {
        const run = run0 || Math.max(.2, Math.hypot(xs[b] - xs[a], zs[b] - zs[a])), dy = ys[b] - ys[a], mx = (xs[a] + xs[b]) / 2, mz = (zs[a] + zs[b]) / 2;
        if (Math.abs(dy) > .3) {
          // A ramp or stairs rise bit by bit; a ledge jumps.
          let last = ys[a], ramp = Math.abs(dy) < run * 1.1; for (let q = 1; q <= 6 && ramp; q++) { const t = q / 6, h = world.ray(o.set(xs[a] + (xs[b] - xs[a]) * t, Math.max(ys[a], ys[b]) + .5, zs[a] + (zs[b] - zs[a]) * t), DOWN, 2); ramp = !!h && Math.abs(h.position.y - last) < .32; if (h) last = h.position.y; }
          // Drops: only where the whole fall is clear.
          if (!ramp) { if (dy < 0 && dy > -3.2 && fits(mx, ys[a], mz)) { const f = world.ray(o.set(xs[b], ys[a] + .5, zs[b]), DOWN, 5); let free = f && Math.abs(f.position.y - ys[b]) < .1; for (let y = ys[b] + .5; y < ys[a] + .3 && free; y += .5) free = fits(xs[b], y, zs[b]); if (free) drops.push(a, k, b); } continue; }
        }
        let ok = true; for (let q = 1, m = Math.max(2, Math.ceil(run / .45)); q < m && ok; q++) { const t = q / m, x = xs[a] + (xs[b] - xs[a]) * t, y = ys[a] + dy * t, z = zs[a] + (zs[b] - zs[a]) * t; ok = m === 2 ? half((cz[a] + cz[b] + 1) * wide + cx[a] + cx[b] + 1, x, y, z) : fits(x, y, z); }
        if (ok) { this.link[a * 8 + k] = b; break; }
      }
    } }
    // Areas that connect both ways. The biggest one is the playable map.
    this.area = new Int32Array(N).fill(-1); const size = []; const back = b => { for (let k = 0; k < 8; k++) if (this.link[b * 8 + (k + 4) % 8] >= 0) return true; return false; };
    for (let a = 0; a < N; a++) if (this.area[a] < 0) { const id = size.length, q = [a]; this.area[a] = id; let c = 0; while (q.length) { const u = q.pop(); c++; for (let k = 0; k < 8; k++) { const v = this.link[u * 8 + k]; if (v >= 0 && this.area[v] < 0 && back(v)) { this.area[v] = id; q.push(v); } } } size.push(c); }
    this.main = size.indexOf(Math.max(...size)); this.mainSize = size[this.main] ?? 0;
    for (let i = 0; i < drops.length; i += 3) { const [a, k, b] = [drops[i], drops[i + 1], drops[i + 2]]; if (this.link[a * 8 + k] < 0 && (this.area[b] === this.main || this.area[b] === this.area[a])) this.link[a * 8 + k] = b; }
    // Walking along walls costs a little more, so routes look natural.
    this.edge = new Uint8Array(N); for (let a = 0; a < N; a++) for (let k = 0; k < 8; k++) if (this.link[a * 8 + k] < 0) this.edge[a]++;
    this.ready(); yield 1;
  }
  ready() {
    const { n: N, x: xs, y: ys, z: zs } = this; this.g = new Float32Array(N); this.from = new Int32Array(N); this.mark = new Uint32Array(N); this.shut = new Uint32Array(N); this.stamp = 0; this.cost = new Float32Array(N); this.priced = new Uint32Array(N);
    this.run = new Float32Array(N * 8); for (let a = 0; a < N; a++) for (let k = 0; k < 8; k++) { const v = this.link[a * 8 + k]; if (v >= 0) this.run[a * 8 + k] = Math.hypot(xs[v] - xs[a], zs[v] - zs[a], ys[v] - ys[a]); }
  }
  // Links are kept as "which floor of the neighbouring cell"
  save(zone) {
    const { n: N } = this, level = new Uint8Array(N * 8).fill(255), at = (i, k) => (this.cz[i] + DZ[k]) * this.nx + this.cx[i] + DX[k]; for (let i = 0; i < N; i++) for (let k = 0; k < 8; k++) { const v = this.link[i * 8 + k]; if (v >= 0) level[i * 8 + k] = v - this.first[at(i, k)]; }
    const many = new Uint8Array(this.nx * this.nz); for (let c = 0; c < many.length; c++) many[c] = this.first[c + 1] - this.first[c]; const off = (a, c, o) => Int8Array.from(a, (v, i) => Math.round((v - (o + (c[i] + .5) * this.s)) / this.s * 200)), main = Uint8Array.from(this.area, (a, i) => a !== this.main ? 0 : !zone || (this.x[i] > zone[0] && this.x[i] < zone[2] && this.z[i] > zone[1] && this.z[i] < zone[3]) ? 1 : 2);
    return { about: { n: N, shift: this.shift, s: this.s, x0: this.x0, z0: this.z0, nx: this.nx, nz: this.nz, size: this.mainSize }, data: { many, y: Float32Array.from(this.y, v => Math.round(v * 512) / 512), dx: off(this.x, this.cx, this.x0), dz: off(this.z, this.cz, this.z0), level, main, edge: this.edge } };
  }
  restore(world, { about: a, data: d }) {
    this.world = world;
    this.shift = a.shift ?? (d.dx.some(Boolean) || d.dz.some(Boolean));
    Object.assign(this, { n: a.n, s: a.s, x0: a.x0, z0: a.z0, nx: a.nx, nz: a.nz, main: 1, outer: 2, mainSize: a.size, y: d.y, edge: d.edge }); const N = a.n, first = this.first = new Int32Array(a.nx * a.nz + 1); this.x = new Float32Array(N); this.z = new Float32Array(N); this.cx = new Int16Array(N); this.cz = new Int16Array(N); this.area = Int32Array.from(d.main); this.link = new Int32Array(N * 8).fill(-1);
    for (let c = 0, i = 0; c < first.length - 1; c++) { first[c] = i; for (let q = 0; q < d.many[c]; q++, i++) { this.cx[i] = c % a.nx; this.cz[i] = c / a.nx | 0; this.x[i] = a.x0 + (this.cx[i] + .5 + d.dx[i] / 200) * a.s; this.z[i] = a.z0 + (this.cz[i] + .5 + d.dz[i] / 200) * a.s; } first[c + 1] = i; }
    for (let i = 0; i < N; i++) for (let k = 0; k < 8; k++) { const l = d.level[i * 8 + k]; if (l !== 255) this.link[i * 8 + k] = first[(this.cz[i] + DZ[k]) * a.nx + this.cx[i] + DX[k]] + l; } this.ready();
  }
  pos(i, out = V()) { return out.set(this.x[i], this.y[i], this.z[i]); }
  // Closest node to a point at foot height
  at(p, reach = 3) {
    const ci = Math.floor((p.x - this.x0) / this.s), cj = Math.floor((p.z - this.z0) / this.s); let best = -1, bd = 1e9;
    for (let r = 0; r <= reach; r++) {
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
        const c = j * this.nx + i; for (let a = this.first[c]; a < this.first[c + 1]; a++) { const dy = Math.abs(this.y[a] - p.y); if (dy > 2.2) continue; const d = Math.hypot(this.x[a] - p.x, this.z[a] - p.z) + dy * 2 + (this.area[a] === this.main || this.area[a] === this.outer ? 0 : 3); if (d < bd) { bd = d; best = a; } }
      }
      if (best >= 0 && bd < (r + .5) * this.s + 1) break;
    }
    return best;
  }
  // A*. extra(node) adds cost per metre: danger, flanking, variety. eager > 1 looks straight at the goal first: a slightly longer way, found several times faster.
  path(a, b, extra, eager = 1.35) {
    if (a < 0 || b < 0) return null; if (a === b) return [b];
    const st = ++this.stamp, { g, from, mark, shut, link, x, y, z, run, cost, priced } = this, ids = this.heapIds ??= [], fs = this.heapCosts ??= [], h = i => { const p = x[i] - x[b], q = z[i] - z[b], r = y[i] - y[b]; return Math.sqrt(p * p + q * q + r * r) * eager; };
    // The search heap is private to this Nav. Returned paths remain independent.
    let size = 1;
    ids[0] = a;
    fs[0] = 0;
    g[a] = 0; mark[a] = st; from[a] = -1;
    while (size) {
      const u = ids[0], n = --size, li = ids[n], lf = fs[n];
      if (n) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && fs[c + 1] < fs[c]) c++; if (fs[c] >= lf) break; ids[i] = ids[c]; fs[i] = fs[c]; i = c; } ids[i] = li; fs[i] = lf; }
      if (u === b) { const out = []; for (let i = b; i >= 0; i = from[i]) out.push(i); return out.reverse(); }
      if (shut[u] === st) continue; shut[u] = st;
      for (let k = 0; k < 8; k++) {
        const v = link[u * 8 + k]; if (v < 0 || shut[v] === st) continue;
        if (priced[v] !== st) { priced[v] = st; cost[v] = 1 + this.edge[v] * .06 + (extra ? extra(v) : 0); } const c = g[u] + run[u * 8 + k] * cost[v];
        if (mark[v] === st && c >= g[v]) continue; g[v] = c; mark[v] = st; from[v] = u;
        let i = size++; const f = c + h(v); while (i) { const p = (i - 1) >> 1; if (fs[p] <= f) break; ids[i] = ids[p]; fs[i] = fs[p]; i = p; } ids[i] = v; fs[i] = f;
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
    if (u !== b) return false;
    // Shifted cell centres can leave a straight shortcut clipping an obstacle.
    const solid = this.world?.octree;
    if (!this.shift || !solid) return true;
    const cap = this.walkProbe ??= new Capsule(V(),V(),.35);
    const steps = Math.ceil(Math.hypot(dx,dz)/.3);
    for (let i=1; i<steps; i++) {
      const t=i/steps, x=this.x[a]+dx*t, y=this.y[a]+(this.y[b]-this.y[a])*t, z=this.z[a]+dz*t;
      cap.start.set(x,y+.72,z);
      cap.end.set(x,y+1.42,z);
      if (solid.capsuleIntersect(cap,true)) return false;
    }
    return true;
  }
  // Is there floor a short way from this node in a direction?
  open(a, dx, dz, dist) { let u = a; for (let t = this.s; t <= dist + .01; t += this.s) { const i = Math.floor((this.x[a] + dx * t - this.x0) / this.s), j = Math.floor((this.z[a] + dz * t - this.z0) / this.s), di = i - this.cx[u], dj = j - this.cz[u]; if (!di && !dj) continue; let k = 0; while (k < 8 && (DX[k] !== di || DZ[k] !== dj)) k++; if (k === 8) return false; const v = this.link[u * 8 + k]; if (v < 0 || this.y[u] - this.y[v] > .6) return false; u = v; } return true; }
  // Nearest nodes first, by steps. visit(node) returns true to stop.
  spread(a, max, visit) { const st = ++this.stamp, q = [a]; this.mark[a] = st; for (let i = 0; i < q.length && i < max; i++) { if (visit(q[i])) return q[i]; for (let k = 0; k < 8; k++) { const v = this.link[q[i] * 8 + k]; if (v >= 0 && this.mark[v] !== st) { this.mark[v] = st; q.push(v); } } } return -1; }
}

// Bump this version when the navigation build rules change.
export function navStamp(world) {
  const {v,f,count,thin}=world.octree;
  const sums=Array(10).fill(0);
  // Order independent: browsers can order nearly equal triangles differently.
  for(let i=0;i<count;i++){
    sums[9]+=f[i];
    for(let j=0;j<9;j++) sums[j]+=Math.round(v[i*9+j]*100);
  }
  return {version:1,count,thin:!!thin,sums};
}

// A stale or missing asset is a cache miss. The caller keeps Nav.slowly as fallback.
export function restoreTownNav(world,source) { return restoreBuiltinNav(world,'town',source); }

export async function restoreBuiltinNav(world, map, source) {
  if(map!=='town' && map!=='range') return null;
  source ??= new URL('../../assets/nav/'+map+'.bin',import.meta.url);
  if(typeof DecompressionStream==='undefined') return null;
  try {
    const response=source instanceof Response ? source : await fetch(source,{signal:AbortSignal.timeout(4000)});
    if(!response.ok || !response.body) return null;
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
    const {stamp,about:a,data:encoded}=await new Response(stream).json();
    const current=navStamp(world), {min,max}=world.bounds;
    if(stamp.version!==current.version || stamp.count!==current.count || stamp.thin!==current.thin ||
      current.sums.some((s,i)=>!Number.isSafeInteger(stamp.sums[i]) || Math.abs(s-stamp.sums[i])>(i===9?0:4))) return null;
    if(a.s!==.6 || a.shift!==(map==='town') || a.x0!==min.x || a.z0!==min.z ||
      a.nx!==Math.ceil((max.x-min.x)/a.s) || a.nz!==Math.ceil((max.z-min.z)/a.s) ||
      !Number.isSafeInteger(a.n) || a.n<1 || a.n>16*a.nx*a.nz) return null;
    const data={};
    for(const [key,Type] of Object.entries({many:Uint8Array,y:Float32Array,dx:Int8Array,dz:Int8Array,level:Uint8Array,main:Uint8Array,edge:Uint8Array})){
      const raw=atob(encoded[key]);
      const length=key==='many'?a.nx*a.nz:key==='level'?8*a.n:a.n;
      if(raw.length!==length*Type.BYTES_PER_ELEMENT) return null;
      const bytes=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
      data[key]=new Type(bytes.buffer);
    }
    if(data.many.reduce((s,x)=>s+x,0)!==a.n || !data.y.every(Number.isFinite)) return null;
    const nav=new Nav(world,{about:a,data});
    for(let i=0;i<nav.n;i++) for(let k=0;k<8;k++){
      const j=nav.link[i*8+k];
      if(data.level[i*8+k]!==255 && (j<0 || j>=nav.n || nav.cx[j]!==nav.cx[i]+DX[k] || nav.cz[j]!==nav.cz[i]+DZ[k])) return null;
    }
    return nav;
  } catch { return null; }
}
