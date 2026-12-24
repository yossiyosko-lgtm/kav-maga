import { lieRoom } from './lying.js';
import { barrelLength, barrelRoom } from './reach.js';
import { canAct } from '../core/roles.js';
import { CUES } from '../game/weaponanim.js';
import * as THREE from 'three';
import * as cover from '../game/cover.js';
import { STREAKS } from '../core/weapons.js';
import { HEALTH, PART, REST, MEND } from '../core/rules.js';
const { clamp, lerp } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const dirOf = (yaw, pitch = 0) => V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const TAU = Math.PI * 2, CHOOSE = 5, EARLY = 1.6, RESPAWN = 2.6;
import { rayCapsule } from './collision.js';
export class Simulation {
  // Scratch vectors never escape a synchronous move or ray query.
  moveDelta = V();
  barrelEye = V();
  event() {}
  abilityStep(dt) {
    if (this.client || this.pause || this.net && !this.net.supportsDown) return;
    this.supplies ??= [];
    for (const p of this.players) {
      if (!canAct(p)) continue;
      p.charge = Math.min(1,(p.charge || 0) + dt/40);
      if (p.bot && p.charge >= 1 && this.now >= (p.tryAbilityAt ?? 0)) {
        p.tryAbilityAt = this.now + .5;
        this.activateRole(p);
      }
    }
    for (const box of this.supplies) {
      if (box.until <= this.now) continue;
      for (const q of this.players) {
        if (q.team !== box.team || !canAct(q) || box.used.has(q.n) || q.resupplyAt > this.now ||
            q.cap.start.distanceTo(box.pos) > 2 || !this.world.clear(box.pos,this.eye(q))) continue;
        if (q.frag && q.guns.every(g => g.reserve >= g.w.reserve)) continue;
        for (const g of q.guns) g.reserve = Math.min(g.w.reserve,g.reserve+g.w.mag);
        q.frag = Math.max(1,q.frag);
        q.resupplyAt = this.now + 25;
        box.used.add(q.n);
      }
    }
    while (this.supplies.length && this.supplies[0].until <= this.now) this.supplies.shift();
  }
  activateRole(p) {
    if (this.client || this.net && !this.net.supportsDown || !canAct(p) || p.saving != null ||
        !(p.charge >= 1) || this.phase !== 'live' || this.pause) return false;
    const near = (q,r) => q.team === p.team && canAct(q) && q.cap.start.distanceTo(p.cap.start) <= r &&
      (q === p || this.world.clear(this.eye(p),this.eye(q)));
    let used = false;
    if (p.role === 'assault') {
      if (p.bot && !this.players.some(q => near(q,5) && (!q.frag || q.guns.some(g => g.reserve < g.w.mag)))) return false;
      this.supplies ??= [];
      this.supplies.push({team:p.team,pos:p.cap.start.clone(),until:this.now+20,used:new Set()});
      used = true;
    } else if (p.role === 'sniper') {
      for (const q of this.players) {
        if (!canAct(q) || q.team === p.team || q.cap.start.distanceTo(p.cap.start)>12 || q.scanReady > this.now) continue;
        q.seenUntil = Math.max(q.seenUntil,this.now+20);
        q.scanReady = this.now+30;
        used = true;
      }
    } else for (const q of this.players) {
      if (!near(q,6)) continue;
      if (p.role === 'medic' && q.hp < HEALTH && !(q.healedAt > this.now)) {
        q.hp = Math.min(HEALTH,q.hp+35);
        q.healedAt = this.now+10;
        used = true;
      }
      if (p.role === 'breacher' && q.armor < 50 && !(q.vestAt > this.now)) {
        q.armor = 50;
        q.vestAt = this.now+20;
        used = true;
      }
    }
    if (used) { p.charge = 0; this.event('ability',p,p.role); }
    return used;
  }
  measureBarrel(p) {
    const gun = p.guns[p.slot];
    if (gun && (gun.lengthBarrel !== gun.w.picks?.barrel || gun.lengthId !== gun.id)) {
      gun.lengthBarrel = gun.w.picks?.barrel;
      gun.lengthId = gun.id;
      gun.reach = barrelLength(gun.id,gun.w.picks);
    }
    p.block = gun ? barrelRoom(this.world, this.eye(p,undefined,this.barrelEye), p.yaw, p.pitch || 0,
      gun.reach) : 0;
    return p.block;
  }
  canShoot(p) { return canAct(p) && p.saving == null && !(p.block > .6); }
  enterDown(p, by, weapon, head) {
    // Legacy peer rooms cannot represent downed players until protocol 6.
    if (p.down || (this.net && !this.net.supportsDown) || this.modeId === 'range'
        || p.cap.start.y < this.world.bounds.min.y - 15) return false;
    Object.assign(p, {down:10, downedBy:{by,weapon,head}, hp:60, armor:0,
      shield:this.now+.7, saving:null, saveProgress:0, giveUp:0, releaseSpace:true,
      arm:null, mantle:null, cover:null, heal:0, slide:0, sprint:false, lean:0,
      reload:0, ads:0, low:1, fireBuf:0, jumpBuf:0});
    p.vel.x = p.vel.z = 0;
    this.event('down',p,by);
    return true;
  }
  medicCanReach(medic, casualty, remaining) {
    if (medic.team !== casualty.team || medic.role !== 'medic' || !canAct(medic)) return false;
    // Allow a rescue already in progress to finish, even in the final seconds.
    const distance = medic.cap.start.distanceTo(casualty.cap.start);
    if (medic.saving === casualty.n && distance <= 2) return true;
    const travel = Math.max(0,distance - 2) / (medic.bot ? 5 : 7.5);
    return distance <= 25 && travel + 2.5 <= remaining + 1e-8;
  }
  tickDown(p,dt,input) {
    if (!p.down || this.client || this.pause) return;
    const remaining = Math.max(0,p.down-dt);
    const space = input?.down('Space');
    if (!space) p.releaseSpace = false;
    p.giveUp = space && !p.releaseSpace ? p.giveUp + dt : 0;
    const abandoned = p.bot && remaining <= 7 && !this.players.some(q =>
      this.medicCanReach(q,p,remaining));
    p.down = remaining;
    if (remaining < 1e-8 || abandoned || p.giveUp >= .6-1e-9) {
      const {by,weapon,head} = p.downedBy;
      this.kill(p,by,weapon,head,V(),null,0);
    }
  }
  rescueEye = V();
  rescuePoint = V();
  rescueTarget(medic) {
    if (!canAct(medic) || medic.role !== 'medic') return null;
    let target = null, distance = 2;
    for (let i=0; i<this.players.length; i++) {
      const p = this.players[i];
      if (!p.alive || !(p.down > 0) || p.team !== medic.team) continue;
      if (medic.saving != null && medic.saving !== p.n) continue;
      const d = medic.cap.start.distanceTo(p.cap.start);
      if (d > distance) continue;
      this.rescuePoint.copy(p.cap.start);
      this.rescuePoint.y += .25;
      if (!this.world.clear(this.eye(medic,undefined,this.rescueEye),this.rescuePoint)) continue;
      target = p;
      distance = d;
    }
    return target;
  }
  updateRescue(medic, held, dt) {
    const target = held && this.rescueTarget(medic);
    if (!target) {
      if (medic.saving == null && medic.saveProgress === 0) return false;
      medic.saving = null;
      medic.saveProgress = 0;
      return false;
    }
    medic.saving = target.n;
    medic.saveProgress = Math.min(1, medic.saveProgress + dt / 2.5);
    if (this.client) {
      medic.saveProgress = Math.min(.99,medic.saveProgress);
      return true;
    }
    if (medic.saveProgress >= 1 - 1e-9) {
      target.down = 0;
      target.hp = 50;
      target.hurtAt = this.now;
      target.downedBy = null;
      target.shield = 0;
      target.low = 0;
      for (const q of this.players) if (q.saving === target.n) {
        q.saving = null;
        q.saveProgress = 0;
      }
      medic.charge = Math.min(1,(medic.charge || 0)+.25);
      this.event('revive', target, medic);
    }
    return true;
  }
  pick(list) { return list[Math.floor(this.random() * list.length)]; }
  move(p, wish, speed, dt, jump) {
    const k = p.slide > 0 ? 1.6 : p.ground ? p.bot ? 13 : wish.lengthSq() > .01 ? 13 : 15 : 2.2; // a person needs a moment to start, stop and turn around
    p.vel.x += (wish.x * speed - p.vel.x) * (1 - Math.exp(-k * dt)); p.vel.z += (wish.z * speed - p.vel.z) * (1 - Math.exp(-k * dt));
    p.coyote = p.ground ? .1 : (p.coyote ?? 0) - dt;
    if (jump && p.coyote > 0) { p.vel.y = p.bot ? 6.9 : this.now - (p.landed ?? -9) < .45 ? 5.2 : 6.3; /* no strength for a full jump right after landing */ p.ground = false; p.coyote = 0; p.jumped = true; }
    const fall = p.vel.y, was = p.ground, y0 = p.cap.start.y; p.vel.y -= 20 * dt; let ground = false, wall = null;
    const n = p.bot ? 1 : Math.max(2, Math.ceil(p.vel.length() * dt / .1));
    for (let i = 0; i < n; i++) {
      p.cap.translate(this.moveDelta.copy(p.vel).multiplyScalar(dt / n));
      const r = this.world.octree.capsuleIntersect(p.cap);
      if (!r) continue;
      if (r.normal.y > .5) { ground = true; p.vel.y = Math.max(p.vel.y, -1); } else { wall = r.normal.clone(); p.vel.addScaledVector(r.normal, -Math.min(0, r.normal.dot(p.vel))); }
      p.cap.translate(r.normal.multiplyScalar(r.depth));
    }
    // Walk up low steps instead of stopping dead
    if (wall && was && wish.lengthSq() > .1 && -wall.dot(wish) > .3) {
      const l = Math.hypot(wall.x, wall.z) || 1, ix = -wall.x / l, iz = -wall.z / l, h = this.world.ray(p.cap.start.clone().add(V(ix * .38, .42, iz * .38)), V(0, -1, 0), .82), rise = h ? h.position.y - (p.cap.start.y - .35) : 0;
      if (h && rise > .03 && rise < .42) { const probe = p.cap.clone(); probe.translate(V(ix * .1, rise + .02, iz * .1)); if (!this.world.octree.capsuleIntersect(probe)) { p.cap.copy(probe); ground = true; p.vel.y = 0; if (!p.bot) p.stepUp = Math.min(.42, p.stepUp + rise); } }
    }
    if (!ground && was && !p.jumped && p.vel.y <= 0) { const h = this.world.ray(p.cap.start.clone(), V(0, -1, 0), .75); if (h) { const d = p.cap.start.y - .35 - h.position.y; if (d > 0 && d < .38) { p.cap.translate(V(0, -d + .005, 0)); const hit = this.world.octree.capsuleIntersect(p.cap); if (hit) p.cap.translate(hit.normal.multiplyScalar(hit.depth)); ground = true; p.vel.y = -1; if (!p.bot) p.stepUp -= d; } } } // stay glued to ramps and stairs
    if (ground) { if (!was && !p.bot && fall < -4) { p.dip = Math.min(1, -fall / 11); p.landed = this.now; this.event('sound', 'step', 1.4); if (fall < -6.5) { p.vel.x *= .55; p.vel.z *= .55; } } p.jumped = false; }
    p.ground = ground; p.wall = wall;
    if (p.cap.start.y < this.world.bounds.min.y - 15) this.hurt(p, 999, null, 'body');
  }
  // Climb a ledge between knee and head height when jumping into it.
  tryMantle(m, fwd) {
    const c = m.cap.start, up = this.world.ray(c.clone().add(V(0, 1.6, 0)), fwd, .75), low = this.world.ray(c.clone(), fwd, .85) || this.world.ray(c.clone().add(V(0, .5, 0)), fwd, .85); if (up || !low) return false;
    const o = c.clone().addScaledVector(fwd, low.distance + .38); o.y += 1.65; const top = this.world.ray(o, V(0, -1, 0), 1.75); if (!top) return false;
    const rise = top.position.y - (c.y - .35); if (rise < .45 || rise > 1.75) return false; const to = this.world.capsule(top.position.clone().add(V(0, .03, 0))); if (this.world.octree.capsuleIntersect(to)) return false;
    m.mantle = { from: c.clone(), to: to.start.clone(), t: 0, time: .22 + rise * .14 }; m.slide = 0; this.event('sound', 'step', 1.2); return true;
  }
  roundStep(dt) {
    if (this.pause > 0) { this.pause -= dt; const { a, b } = this.scores, top = Math.max(a, b) >= this.mode.limit; if (top && this.pause < 1.8) this.finish(a > b ? 'a' : 'b'); else if (this.pause <= 0) this.nextRound(); return; }
    if (this.time <= this.mode.point) this.openPoint(); const n = this.left; if (n.a && n.b && this.time > 0) return; const hp = t => this.players.reduce((s, p) => s + (canAct(p) && p.team === t ? p.hp : 0), 0), d = n.a - n.b || hp('a') - hp('b'), w = !n.a && !n.b ? null : d > 0 ? 'a' : d < 0 ? 'b' : null; this.endRound(w);
  }
  updateFlags(dt) {
    if (this.pause > 0) return;
    for (const f of this.flags) {
      const n = { a: 0, b: 0 }; for (const p of this.players) if (canAct(p) && Math.hypot(p.cap.start.x - f.pos.x, p.cap.start.z - f.pos.z) < 3 && Math.abs(p.cap.start.y - f.pos.y) < 2.5) n[p.team]++;
      const t = n.a && !n.b ? 'a' : n.b && !n.a ? 'b' : null; f.contested = !!(n.a && n.b);
      if (t && t !== f.owner) {
        if (f.by !== t) { f.by = t; f.progress = 0; }
        f.progress += dt / 5 * Math.min(2, n[t]);
        if (f.progress >= 1 && this.mode.rounds) { f.owner = t; this.paintFlag(f); for (const p of this.players) if (canAct(p) && p.team === t && p.cap.start.distanceTo(f.pos) < 3.5) p.score += 200; this.endRound(t); return; }
        if (f.progress >= 1) { f.owner = t; f.progress = 0; f.by = null; this.captured(f, t); }
      } else if (!t && !f.contested) f.progress = Math.max(0, f.progress - dt / 5);
      if (f.owner && !this.mode.rounds) this.scores[f.owner] = Math.min(this.mode.limit, this.scores[f.owner] + dt / 4);
    }
  }
  trace(by, from, dir, w) {
    const wall = this.world.ray(from, dir, 400); let dist = wall ? wall.distance : 400, hit = null, zone = null;
    for (const p of this.players) {
      if (p.hidden || !p.alive || p.team === by.team) continue;
      const c = p.cap.start.clone().add(V(0, .55, 0)).sub(from), along = c.dot(dir); if (along < -1.5 || c.lengthSq() - along * along > 2.2) continue; // far from the line of fire
      const e = p.zones ? null : this.eye(p), zones = p.zones ? p.zones : [{ zone: 'head', a: e, b: e.clone().add(V(0, .04, 0)), r: .13 }, { zone: 'body', a: p.cap.start, b: e.clone().add(V(0, -.36, 0)), r: .24 }];
      const pad = by === this.me ? .012 + Math.min(.03, along * .0006) : 0;    // slight forgiveness for the player, grows with range
      for (const z of zones) { const t = rayCapsule(from, dir, z.a, z.b, z.r + (z.zone === 'head' ? pad * .5 : pad)); if (t < dist && this.world.clear(p.cap.start.clone().add(V(0, .6, 0)), from.clone().addScaledVector(dir, t))) { dist = t; hit = p; zone = z.zone; } } // a hand poking through a wall cannot be hit
    }
    const point = from.clone().addScaledVector(dir, dist);
    return { wall, hit, zone, point, dist };
  }
  damage(w, zone, dist) { return w.dmg * (zone === 'head' ? w.head : zone === 'limb' ? .85 : zone === 'chest' ? 1.05 : 1) * clamp(1.25 - dist / w.range * .6, .4, 1); }
  killCredit(p,by,weapon,head) {
    const original = p.downedBy;
    if (!original?.by) return {by,weapon,head};
    if (!this.client && by && by !== original.by && by.team !== p.team) {
      by.assists = (by.assists ?? 0) + 1;
      by.score += 25;
      by.charge = Math.min(1,(by.charge ?? 0)+.08);
      if (by === this.me) this.event('points',{amount:25,text:'סיוע'});
    }
    return original;
  }
  scoreKill(p, by, weapon, head) {
    p.waitForSpaceRelease = !!p.down || !!p.downedBy;
    const elapsed = p.downedBy ? 10 - p.down : 0;
    p.down = 0;
    p.downedBy = null;
    for (const q of this.players) if (q.saving === p.n) this.updateRescue(q,false,0);
    p.hp = 0; p.alive = false; p.eager = false; p.deaths++; p.respawn = Math.max(0,(p.bot ? RESPAWN : CHOOSE) - elapsed); p.killer = by; p.killedWith = weapon; this.bots.died(p);
    if (by) {
      by.charge = Math.min(1,(by.charge || 0)+.12);
      by.kills++; by.score += 100; if (this.modeId === 'tdm' && !this.client) this.scores[by.team]++;
      if (!by.bot) {
        const mine = by === this.me; if (mine) this.event('points', { amount: head ? 125 : 100, text: head ? 'פגיעת ראש' : 'חיסול' }); if (head) by.score += 25;
        by.ready ??= []; by.streak = (by.streak ?? 0) + 1; const st = STREAKS.find(s => s.kills === by.streak);
        if (st && (st.id === 'strike' || (this.net && !this.net.supportsDown)) && !by.ready.includes(st.id)) { by.ready.push(st.id); if (mine) { this.event('streak', { id: st.id, name: st.name, key: st.key }); this.event('sound', 'ready'); } }
      }
    }
  }
  trigger(m, g, w, live, busy, input, dt, ads) {
    const trigger = w.auto ? input.fire || m.fireBuf > 0 : m.fireBuf > 0; m.nextShot = Math.max(m.nextShot, this.now - dt);
    while (trigger && this.canShoot(m) && live && !busy && this.now - m.tossed > .4 && !m.swap && !m.mantle && m.sprintOut <= 0 && this.now >= m.nextShot && this.now >= m.rackTo) {
      if (m.reload) { if (!g.mag) break; m.reload = 0; this.rack(m); if (m.rackTo > this.now) break; }                       // firing cancels a reload
      m.nextShot += 60 / w.rpm; m.fireBuf = 0;
      if (!g.mag) { this.event('sound', 'empty'); m.nextShot = this.now + .25; break; }
      this.fire(m, g, w, ads);
      if (!w.auto) break;
    }
  }
  spreadRay(m) {
      const a = this.random() * TAU, r = Math.sqrt(this.random()) * m.spread, base = dirOf(m.yaw + m.sx, m.pitch + m.sy), right = cover.rightOf(m.yaw + m.sx), up = V().crossVectors(right, base), d = base.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      return d;
  }
  recoil(m, w, ads) {
    const k = (m.low > .5 ? .72 : 1) * (m.braced < 1 ? .68 : 1) * (m.ground ? 1 : 1.4) * (1 + m.fear * .25) * lerp(1, .8, ads) * (w.auto ? Math.min(1, .55 + m.burst * .09) : 1), n = m.burst++, up = w.recoil * k * (n ? 1 : 1.15); m.pushUp += up; m.pushSide += w.recoil * k * (Math.sin(n * .75) * .55 + (this.random() - .5) * .25);
  }
  lyingSpace(p) {
    if (p.down > 0) p.lie = lieRoom(this.world,this.feet(p),p.yaw,p.lie);
    return p.down > 0 ? p.lie : undefined;
  }
  poseYaw(p) {
    if (p.saving == null) return p.yaw;
    const target = this.players.find(q => q.n === p.saving);
    if (!target?.down) return p.yaw;
    const x = p.cap.start.x-target.cap.start.x, z = p.cap.start.z-target.cap.start.z;
    return Math.hypot(x,z) < .01 ? p.yaw : Math.atan2(x,z);
  }
  eye(p, lean = p.lean || 0, out = V()) {
    if (p.down > 0) {
      const lie = this.lyingSpace(p);
      const eye = out.copy(p.cap.start);
      eye.y -= .35;
      eye.y += .60 + .28*lie.curl;
      return eye;
    }
    const e = out.copy(p.cap.end); e.y += .17 - (p.low || 0) * .55 - (p.stepUp || 0) - Math.abs(lean) * .06; if (lean) { e.x += Math.cos(p.yaw) * lean * cover.OUT; e.z -= Math.sin(p.yaw) * lean * cover.OUT; } return e; }
  feet(p) { return V(p.cap.start.x, p.cap.start.y - .35, p.cap.start.z); }
  heard(p, dt) { const v = Math.hypot(p.vel.x, p.vel.z); if (!p.ground || p.low > .5 || v < 2) return; p.stride = (p.stride ?? 0) + v * dt; if (p.stride > 1.8) { p.stride = 0; this.bots.noise(p, v > 6 ? 13 : 6); } }
  seen(a, b) { return this.world.clear(a, b) && !this.gear.blocked(a, b); }
  get left() { const n = { a: 0, b: 0 }; for (const p of this.players) if (canAct(p)) n[p.team]++; return n; }
  roundOver(w) { this.rested = true; this.event('round', { winner: w }); if (w) for (const p of this.players) if (p.alive && p.team === w) p.score += 50; }
  rack(m) { if (!m.reloadEmpty || !m.guns[m.slot].w.shell || !m.guns[m.slot].w.manual) return; m.reloadEmpty = false; m.rackTo = this.now + .5; m.cycleAt = this.now + .2; }
  control(m, dt, input, live, sensitivity) {
    const g = m.guns[m.slot], w = g.w, turn = .0021 * sensitivity * lerp(1, w.zoom, m.ads);
    const look = clamp(-input.dy * turn, -1, 1); m.yaw -= input.dx * turn; m.pitch = clamp(m.pitch + look, -1.5, 1.5); if (look < 0) m.climb = Math.max(0, m.climb + look); // pulling down counts as recoil control
    this.event('look', input.dx, input.dy, dt); input.dx = input.dy = 0;
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), fwd = dirOf(m.yaw);
    const wish = V(-Math.sin(m.yaw) * f + Math.cos(m.yaw) * s, 0, -Math.cos(m.yaw) * f - Math.sin(m.yaw) * s); if (wish.lengthSq() > 1) wish.normalize();
    if (m.down > 0) {
      this.move(m,live ? wish : V(),1,dt,false);
      return m.alive ? {g,w,ads:0,speed:Math.hypot(m.vel.x,m.vel.z),s} : null;
    }
    const rescuing = this.updateRescue(m,live && input.down('KeyF'),dt);
    if (rescuing) {
      this.move(m,V(),0,dt,false);
      return m.alive ? {g,w,ads:0,speed:0,s:0} : null;
    }
    if (live && input.hit('KeyB')) this.activateRole(m);
    const crouch = input.down('KeyC'), tapC = input.want('KeyC', 220); m.slideWait -= dt; m.jumpBuf = input.hit('Space') ? .13 : m.jumpBuf - dt; m.fireBuf = input.hit('Fire') ? .24 : m.fireBuf - dt;
    if (this.phase !== 'ended') this.useGear(m, input, live, dt, f);
    const busy = m.heal > 0 || !!m.arm, sprinting = input.down('ShiftLeft') && f > 0 && !input.aim && !input.fire && m.fireBuf <= 0 && !m.mantle && !busy, ground = Math.hypot(m.vel.x, m.vel.z), aim = input.aim && !busy, tapV = input.want('KeyV', 220) && (m.cover || m.ground);
    // --- hugging a wall and leaning ---
    if (!live || sprinting || m.slide > 0 || m.mantle || m.jumpBuf > 0 || !m.ground && m.cover && this.now - m.cover.t > .3) m.cover = null;
    else if (tapV) { if (m.cover) { m.cover = null; input.used('KeyV'); } else { const w = cover.near(this.world, m.cap, fwd); if (w && m.ground) { input.used('KeyV'); m.cover = { n: w.n, t: this.now }; this.event('sound', 'step', .8); m.joltV += 1.2; this.hugs = (this.hugs ?? 0) + 1; } } }
    const hug = m.cover ? cover.hold(this.world, m, wish, fwd, aim && !m.reload && !m.swap, dt) : null; if (!hug) m.cover = null; if (this.now > (m.hintAt ?? 0)) { m.hintAt = this.now + .2; m.hint = (this.hugs ?? 0) > 3 ? '' : m.cover ? 'cover' : m.ground && ground < 3.5 && !aim && cover.near(this.world, m.cap, fwd)?.d < .6 ? 'wall' : ''; }
    const tilt = sprinting || m.slide > 0 || m.mantle || !m.ground ? 0 : (input.down('KeyE') ? 1 : 0) - (input.down('KeyQ') ? 1 : 0) || hug?.lean || 0; m.lean += (cover.room(this.world, this.eye(m, 0), m.yaw, tilt) - m.lean) * (1 - Math.exp(-13 * dt)); if (Math.abs(m.lean) < .004) m.lean = 0;
    m.pace = clamp(m.pace + (sprinting ? dt / .28 : -dt / .2), 0, 1); m.tired = clamp(m.tired + (m.sprint ? dt / 9 : -dt / 5), 0, 1); m.fear *= Math.exp(-1.6 * dt);
    if (live && tapC && m.ground && ground > 5.6 && m.slideWait <= 0 && m.slide <= 0) { input.used('KeyC'); const d = m.vel.clone().setY(0).normalize(); m.vel.x = d.x * 9.6; m.vel.z = d.z * 9.6; m.slide = .62; m.slideDir = d; m.slideWait = 1; this.event('sound', 'slide'); }
    m.slide = m.ground ? m.slide - dt : Math.min(m.slide, .1); m.sprint = sprinting && !crouch && m.slide <= 0; m.sprintOut = m.sprint ? .09 : Math.max(0, m.sprintOut - dt);
    const low = m.slide > 0 ? 1 : hug?.rise ? 0 : crouch || hug?.low ? .85 : 0, head = low < m.low && this.world.ray(m.cap.end.clone(), V(0, 1, 0), .4); if (!head) m.low += (low - m.low) * (1 - Math.exp(-14 * dt));
    if (m.mantle) {
      const a = m.mantle; a.t = Math.min(1, a.t + dt / a.time); const up = Math.min(1, a.t * 1.6), on = clamp((a.t - .35) / .65, 0, 1), to = V(lerp(a.from.x, a.to.x, on), lerp(a.from.y, a.to.y, up * (2 - up)), lerp(a.from.z, a.to.z, on)); m.cap.translate(to.sub(m.cap.start)); m.vel.set(fwd.x * 3, 0, fwd.z * 3);
      if (a.t >= 1) { m.mantle = null; m.ground = true; }
    } else if (!(live && f > 0 && (m.jumpBuf > 0 || (!m.ground && input.down('Space'))) && this.tryMantle(m, fwd))) {
      const jump = live && m.jumpBuf > 0 && m.coyote > 0; if (jump) { m.jumpBuf = 0; m.slide = 0; }
      if (m.slide > 0) this.move(m, m.slideDir, 5.2, dt, false); else this.move(m, !live ? V() : hug ? hug.go : wish, hug ? 2.9 : (m.sprint ? lerp(5, 7.5, m.pace) : crouch ? 2.7 : 5) * (f < 0 ? .82 : f ? 1 : .92) * w.move * lerp(1, .62, m.ads) * (1 - Math.abs(m.lean) * .35) * (m.heal ? .55 : 1), dt, jump);
    }
    if (!m.alive) return;
    m.stepUp *= Math.exp(-13 * dt); m.dip *= Math.exp(-9 * dt);
    const speed = Math.hypot(m.vel.x, m.vel.z), before = Math.floor(m.stride); if (m.ground && m.slide <= 0) m.stride += speed * dt / (m.sprint ? 1.9 : 1.55); if (Math.floor(m.stride) !== before) { this.event('sound', 'step', (m.sprint ? .5 : .3) * (1 - m.low * .7)); if (m.low < .5 && !m.cover) this.bots.noise(m, m.sprint ? 13 : 6); }
    // the weapon does not fit through a wall: close to one it is pulled back and up, and cannot be aimed
    this.measureBarrel(m);
    const canAim = aim && !m.reload && !m.mantle && !m.swap && m.block <= .6; m.ads = clamp(m.ads + (canAim ? dt / (w.adsTime ?? .2) : -dt / .15), 0, 1); const ads = m.ads * m.ads * (3 - 2 * m.ads);
    m.swap = Math.max(0, m.swap - dt);
    if (m.cycleAt && this.now >= m.cycleAt) { m.cycleAt = 0; this.event('sound', w.shell ? 'pump' : 'bolt', 1); if (m.lastShot > 0 && this.now - m.lastShot < 1.2) this.eject(w); }
    if (m.reload > 0) {
      const was = 1 - m.reload / m.reloadTime; m.reload -= dt; const t = 1 - m.reload / m.reloadTime; const cues = w.shell ? CUES.shell : m.reloadEmpty ? CUES.empty : CUES.mag;
      for (let i = 0; i < cues.length; i++) if (was < cues[i] && t >= cues[i])
        this.event('sound', w.shell ? 'magIn' : ['magOut', 'magIn', 'bolt'][i], 1);
      if (m.reload <= 0) { const n = Math.min(w.shell ? 1 : w.mag + (g.mag ? 1 : 0) - g.mag, g.reserve); g.mag += n; /* one round stays in the chamber */ g.reserve -= n; m.reload = 0; if (w.shell) { if (g.mag < w.mag && g.reserve) m.reload = m.reloadTime; else this.rack(m); } }
    }
    if (input.want('Digit1') && !m.swap) { input.used('Digit1'); if (m.slot !== 0) return this.equip(0); }
    if (input.want('Digit2') && !m.swap) { input.used('Digit2'); if (m.slot !== 1) return this.equip(1); }
    if (input.hit('KeyF')) this.event('inspect');
    if (input.want('KeyR') || (!g.mag && !m.reload && g.reserve && this.now - m.lastShot > (w.shell ? .7 : .25))) if (!m.reload && !m.swap && !busy && g.mag < w.mag && g.reserve) { input.used('KeyR'); m.reload = m.reloadTime = w.shell ?? w.reload; m.reloadEmpty = !g.mag; }
    for (const st of STREAKS) if (live && input.hit('Digit' + st.key)) this.useStreak(st.id);
    // Recoil settles back to where the player was aiming
    if (this.now - m.lastShot > .09) { const d = Math.min(m.climb, (m.climb * 9 + .05) * dt); m.climb -= d; m.pitch -= d; m.burst = Math.max(0, m.burst - dt * 14); }
    // the kick arrives as a fast push over a few frames, not as a jump
    const push = 1 - Math.exp(-32 * dt), pu = m.pushUp * push, ps = m.pushSide * push; m.pushUp -= pu; m.pushSide -= ps; m.pitch = Math.min(1.5, m.pitch + pu); m.climb += pu * .8; m.yaw += ps;
    // breathing moves the sights; Shift while aiming holds the breath
    const braced = m.cover && hug?.busy ? .4 : 1, still = ads > .6 && input.down('ShiftLeft') && m.lungs > 0 && !m.gasp; m.lungs = clamp(m.lungs + (still ? -dt / 3.5 : dt / 4), 0, 1); if (!m.lungs) m.gasp = true; else if (m.lungs > .5) m.gasp = false;
    const amp = ads * (w.optic === 'full' ? .0034 : w.optic === 'mid' ? .002 : .0014) * (1 + speed * .22 + m.tired * 1.6 + m.fear * 2 + (m.gasp ? .9 : 0)) * (1 - m.low * .35) * braced * (still ? .1 : 1), T = this.now, ek = 1 - Math.exp(-8 * dt); m.sx += ((Math.sin(T * 1.13) + Math.sin(T * 2.41 + 1) * .5) * amp - m.sx) * ek; m.sy += ((Math.sin(T * 1.72 + 2) + Math.sin(T * 3.3) * .3) * amp - m.sy) * ek; m.braced = braced;
    m.bloom = Math.max(0, m.bloom - dt * 5); m.recoil = lerp(m.recoil, 0, 1 - Math.exp(-15 * dt));
    m.spread = (1 + m.fear * .5) * (.6 + .4 * braced) * lerp(w.spread * (.75 + speed * .09 + (m.ground ? 0 : .9) - m.low * .25), w.adsSpread * (m.ground ? .35 + speed * .22 : 4), ads) + m.bloom * w.spread * .28 * (1 - ads);
    this.trigger(m, g, w, live, busy, input, dt, ads);







    return { g, w, ads, speed, s };
  }
  awardCapture(f, t) {
    for (const p of this.players) if (canAct(p) && p.team === t && p.cap.start.distanceTo(f.pos) < 3.5) { p.score += 200; if (p === this.me) this.event('points', { amount: 200, text: 'כיבוש נקודה' }); }
  }
}
