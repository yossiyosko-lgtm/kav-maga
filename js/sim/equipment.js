import { Vector3, MathUtils } from 'three';
import { NADES, BLAST, SMOKE, KITS } from '../core/rules.js';
import { step } from './flight.js';
const { lerp, clamp } = MathUtils, V = (...a) => new Vector3(...a);
const MAX = 18, LIFE = 30;
export class Packs {
  constructor(m) { this.m = m; this.list = []; this.rev = 0; }
  add(p) {
    const bullets = {}; let mags = 0; for (const g of p.guns) { const n = g.mag + g.reserve; if (n > 0) { bullets[g.id] = n; mags += n / g.w.size; } } if (!mags && !p.kits) return;
    const feet = this.m.feet(p), hit = this.m.world.ray(feet.clone().add(V(0, .5, 0)), V(0, -1, 0), 14); if (!hit) return; feet.y = hit.position.y;
    if (this.list.length >= MAX) this.list.shift(); this.list.push({ pos: feet, bullets, kit: p.kits > 0, t: LIFE, turn: 0 }); this.rev++;
  }
  give(p, pack) {
    let took = 0; const order = p.bot ? p.guns : [p.guns[p.slot], p.guns[1 - p.slot]];
    const fill = (g, from, per) => { const n = Math.min(g.w.reserve - g.reserve, Math.floor(pack.bullets[from] * per + 1e-6)); if (n <= 0) return; g.reserve += n; took += n; pack.bullets[from] -= n / per; if (pack.bullets[from] * per < .5 || pack.bullets[from] < .5) delete pack.bullets[from]; };
    for (const g of order) if (pack.bullets[g.id]) fill(g, g.id, 1);
    for (const g of order) for (const id in pack.bullets) if (id !== g.id) fill(g, id, g.w.size / this.m.size(id));
    return took;
  }
  near(pos, far) { let best = null, d = far; for (const k of this.list) { const l = k.pos.distanceTo(pos); if (l < d) { d = l; best = k; } } return best; }
  update(dt) {
    const m = this.m;
    for (const k of this.list) {
      k.t -= dt;
      for (const p of m.players) {
      if (!p.alive || m.now < (p.noPick ?? 0) || (!Object.keys(k.bullets).length && !k.kit) || Math.hypot(p.cap.start.x - k.pos.x, p.cap.start.z - k.pos.z) > 1.05 || Math.abs(p.cap.start.y - .35 - k.pos.y) > 1.1) continue;
        this.give(p, k);
        if (k.kit && p.kits < (p.bot ? 1 : KITS)) { k.kit = false; p.kits++; }
      }
    }
    this.list = this.list.filter(k => k.t > 0 && (k.kit || Object.keys(k.bullets).length));
  }
}
export class Equipment {
  constructor(m) { this.m = m; this.list = []; this.clouds = []; }
  toss(by, kind, pos, v) {
    if (!by[kind] || !NADES[kind]) return;
    by[kind]--; by.shield = 0;
    this.list.push({ by, kind, pos, v, t: NADES[kind].fuse });
  }
  update(dt) {
    for (const n of this.list) {
      step(this.m.world, n);
      n.t -= dt;
      if (n.t > 0) continue;
      if (n.kind === 'frag') this.explode(n);
      else this.clouds.push({ pos: n.pos.clone().add(V(0, 1, 0)), t: 0, r: 0 });
    }
    this.list = this.list.filter(n => n.t > 0);
    for (const c of this.clouds) { c.t += dt; c.r = SMOKE.size * (1 - Math.exp(-c.t * 2.6)); }
    this.clouds = this.clouds.filter(c => c.t < SMOKE.life);
  }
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
}
