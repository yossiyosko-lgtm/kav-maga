// The player's own weapon and arms on screen: aiming, sway, walking, sprinting, crouching, sliding, climbing, landing, swapping, loading and firing.
import * as THREE from 'three';
import { armsOf, kitOf } from './cast.js';
import { settings } from '../core/settings.js';
import { weaponModel, closeUp } from './models.js';
import { U } from './light.js';
import { model } from './gear.js';
import { rest, reloadPose, shellPose, pump, turnBolt, movePart, ease } from './weaponanim.js';
const { clamp, lerp } = THREE.MathUtils, S = .78, damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const FIRST = -3; // drawn before everything else, so that nothing is painted behind the weapon
export const SWAP = .36, LIFT = .23; // seconds: whole change of weapon, and its second half
function star() { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.translate(32, 32); for (let i = 0; i < 7; i++) { x.rotate(Math.PI * 2 / 7 + i * .3); const g = x.createLinearGradient(0, 0, 31, 0); g.addColorStop(0, 'rgba(255,238,190,1)'); g.addColorStop(1, 'rgba(255,140,40,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(0, -5); x.lineTo(20 + (i % 3) * 5, 0); x.lineTo(0, 5); x.fill(); } const g = x.createRadialGradient(0, 0, 0, 0, 0, 15); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(1, 'rgba(255,190,90,0)'); x.fillStyle = g; x.fillRect(-32, -32, 64, 64); return new THREE.CanvasTexture(c); }

// One's own hands and weapon are never cut by a wall: they are drawn first, and into the nearest tenth of the depth, where nothing of the map ever comes.
const near = r => r.getContext().depthRange(0, .1), all = r => r.getContext().depthRange(0, 1);
const front = o => { o.traverse(m => { if (m.isMesh) { m.onBeforeRender = near; m.onAfterRender = all; } }); return o; };

export class ViewModel {
  constructor(camera) {
    this.camera = camera; this.root = new THREE.Group(); this.root.scale.setScalar(S); this.wear(settings.character); camera.add(this.root); this.root.renderOrder = FIRST; this.waving = -1;
    const glow = new THREE.MeshBasicMaterial({ map: star(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true }), side = new THREE.PlaneGeometry(.3, .13); side.rotateY(Math.PI / 2); side.translate(0, 0, -.13);
    this.flash = new THREE.Group(); this.flash.add(new THREE.Mesh(new THREE.PlaneGeometry(.2, .2), glow), new THREE.Mesh(side, glow)); this.root.add(front(this.flash)); this.flash.visible = false;
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(.0013, 12), new THREE.MeshBasicMaterial({ color: 0xff2a1a, depthTest: false, transparent: true })); this.dot.renderOrder = 5; this.dot.visible = false; camera.add(this.dot);
    this.props = Object.fromEntries(['kit', 'frag', 'smoke'].map(k => { const p = front(model(k)); p.visible = false; p.renderOrder = FIRST; camera.add(p); return [k, p]; })); this.hands = 0;
    this.swayX = this.swayY = this.bob = this.run = this.low = this.air = this.strafe = this.tilt = this.show = this.dip = 0; this.inspect = -1; this.wasLow = 0; this.sp = { z: 0, x: 0, y: 0, r: 0 }; this.sv = { z: 0, x: 0, y: 0, r: 0 };
  }
  // Sleeves and hands of the chosen character
  wear(id) { const kit = kitOf(id); if (this.arms && this.kit === kit) return; const old = this.arms; this.kit = kit; this.arms = armsOf(id); this.arms.group.renderOrder = this.arms.model.renderOrder = FIRST; front(this.arms.group); if (old) { this.arms.group.visible = old.group.visible; old.group.removeFromParent(); } this.camera.add(this.arms.group); }
  // Waves with the left hand. Only a character with bare hands of its own does it.
  greet() { if (!this.kit || this.waving >= 0 || this.busy || this.hands || !this.root.visible) return false; this.waving = 0; return true; }
  // now = true puts it straight in the hands (after a respawn)
  equip(id, picks, now) { closeUp(id); const g = weaponModel(id, picks); this.inspect = -1; if (this.gun && !now) this.next = g; else this.take(g); }
  take(g) { if (this.gun) this.root.remove(this.gun); this.gun = g; this.next = null; g.renderOrder = FIRST; this.root.add(front(g)); this.flash.position.set(0, g.userData.bore, g.userData.muzzle - .02); }
  look(dx, dy, dt) { const k = Math.min(1, dt * 12); this.swayX = lerp(this.swayX, clamp(dx * .0011, -.05, .05), k); this.swayY = lerp(this.swayY, clamp(dy * .0011, -.05, .05), k); }
  hide() { for (const k in this.props) this.props[k].visible = false; this.root.visible = this.arms.group.visible = this.dot.visible = false; this.inspect = -1; }
  muzzle() { return this.root.localToWorld(this.flash.position.clone()); }
  port() { return this.root.localToWorld(new THREE.Vector3(...this.gun.userData.port)); }
  pose(m, g, w, now) {
    const d = this.gun.userData, since = now - m.lastShot;
    if (this.next || g.id !== d.id) return rest(d);
    if (m.reload > 0) { const t = 1 - m.reload / m.reloadTime; if (w.shell) return { ...shellPose(d, t, m.reloadEmpty), shell: true, tilt: 1 }; return reloadPose(d, t, m.reloadEmpty); }
    if (d.pump) return since < .66 ? pump(d, (since - .1) / .5) : now < m.rackTo ? pump(d, 1 - (m.rackTo - now) / .5) : rest(d);
    if (d.turnBolt) return since < 1.15 && since > .16 ? { ...rest(d), ...turnBolt(d, (since - .16) / .95) } : rest(d);
    const p = rest(d); if (d.handle) return p; // its knob stays still when it fires
    p.bolt = now < m.rackTo ? 1 - ease(1 - (m.rackTo - now) / .5, .5, .62) : g.mag ? 1 - ease(since, .015, .075) : 1; return p; // stays open on the last round
  }
  // Every shot pushes the weapon on four springs: back, up, sideways and around the barrel. It swings a little past its place, like something heavy in the hands.
  shot(hard, ads) { const v = this.sv, f = 1 - ads, any = () => (Math.random() < .5 ? -1 : 1) * (.5 + Math.random() * .5); v.z += lerp(1.05, .7, ads) * Math.min(1.5, .6 + hard * .4); v.x += (.55 + 1.0 * f) * hard * (f + .12); v.y += any() * .5 * hard * (f + .05); v.r += any() * 1.5 * Math.min(1.3, hard) * (.35 + f * .65); }
  spring(dt) { const { sp, sv } = this; for (let left = dt; left > 0; left -= .012) { const h = Math.min(.012, left); for (const k in sp) { sv[k] += (-(k === 'z' ? 420 : 300) * sp[k] - (k === 'z' ? 26 : 19) * sv[k]) * h; sp[k] += sv[k] * h; } } }
  // s: { ads, speed, side, dt, now, slide, sprint }
  update(dt, m, g, w, s) {
    this.spring(dt); const { sp } = this;
    const { ads, now } = s, free = 1 - ads; if (this.next && m.swap <= LIFT) this.take(this.next); const d = this.gun.userData;
    this.bob = damp(this.bob, m.ground && m.slide <= 0 ? s.speed / 7.5 : 0, 9, dt); this.run = damp(this.run, m.sprint && !m.reload && !m.swap ? 1 : 0, 12, dt); this.low = damp(this.low, m.low > .4 ? 1 : 0, 10, dt);
    this.dip = damp(this.dip, clamp((m.low - this.wasLow) / Math.max(dt, .001) * .02, -.05, .05), 14, dt); this.wasLow = m.low; this.air = damp(this.air, m.ground ? 0 : clamp(m.vel.y, -7, 7), 9, dt); this.strafe = damp(this.strafe, s.side, 8, dt);
    this.wall = damp(this.wall ?? 0, ease(s.block ?? 0, .45, .62), 13, dt); // a wall in the way (reach.js): down by the time one can no longer shoot, above .6
    const p = this.pose(m, g, w, now); this.tilt = damp(this.tilt, p.tilt, 16, dt); this.kick = damp(this.kick ?? 0, p.kick, 30, dt);
    const saving = m.saving != null, fallen = m.down > 0; this.away = damp(this.away ?? 0, fallen ? 1 : 0, fallen ? 9 : 6, dt); // on the ground the weapon hangs on the back; a medic at work has a bandage in his hand
    const busy = saving || fallen || m.reload || m.heal > 0 || m.arm || m.swap || m.sprint || ads > .05 || now - m.lastShot < .3 || m.mantle || m.slide > 0; this.busy = !!busy; if (busy) this.inspect = this.waving = -1; if (this.waving >= 0 && (this.waving += dt) > 2.2) this.waving = -1; if (this.inspect >= 0 && (this.inspect += dt / 2.8) > 1) this.inspect = -1; this.show = damp(this.show, this.inspect >= 0 ? 1 : 0, 9, dt);
    const ph = m.stride * Math.PI, bx = Math.sin(ph) * (.015 + this.run * .022) * this.bob * (1 - ads * .92), by = -Math.abs(Math.cos(ph)) * (.013 + this.run * .014) * this.bob * (1 - ads * .92), breath = Math.sin(now * 1.6) * .0022 * (1 - ads * .8) * (1 - this.low * .5);
    const dn = Math.max(this.away * 1.6, this.next ? ease(1 - (m.swap - LIFT) / (SWAP - LIFT), 0, 1) : ease(m.swap / LIFT, 0, 1)), up = m.mantle ? Math.sin(Math.PI * m.mantle.t) : 0, slide = m.slide > 0 ? 1 : 0; this.sl = damp(this.sl ?? 0, slide, 12, dt);
    const t = this.tilt, low = this.low * free * (1 - t), r = this.run * (1 - t), k = this.wall * free * (1 - t), q = this.show, turn = this.inspect >= 0 ? this.inspect : 0, a1 = q * ease(turn, 0, .3) * (1 - ease(turn, .42, .62)), a2 = q * ease(turn, .45, .66) * (1 - ease(turn, .86, 1)), hold = d.pistol ? .02 : 0;
    this.root.position.set(lerp(.17 - hold, 0, ads) + bx - this.swayX * (1 - ads * .7) - r * .035 - low * .035 - t * .05 - (a1 + a2) * .07, lerp(-.185 + hold, -d.line * S, ads) + by + breath + this.swayY * (1 - ads * .7) + t * .035 - dn * .32 - r * .045 - up * .3 - m.dip * .05 - this.dip + low * .022 - this.air * .0045 * free + (a1 + a2) * .05 - k * .03, lerp(-.5, d.eye ?? (d.pistol ? -.38 : -.2), ads) + sp.z + k * .17 + r * .05 + low * .035 + this.kick * .012 + (a1 + a2) * .04);
    this.root.rotation.set(sp.x + k * .85 + t * .2 - dn * .95 - r * .3 + this.air * .008 * free + this.kick * .035 + a1 * .15 + a2 * .1, sp.y + k * .3 + this.swayX * 1.2 + r * (.62 + Math.sin(ph) * .06) + t * .2 + a1 * .75 - a2 * .3, sp.r + k * .2 - s.lean * .1 * free - t * (w.shell ? .7 : .42) + r * .15 - this.swayX * 1.5 - this.strafe * .035 * free + low * .13 + this.sl * .3 * free + dn * .25 - a1 * .5 + a2 * .75);
    // the left hand leaves the weapon for a bandage or a grenade, and the weapon sinks aside
    const since = now - m.tossed, item = m.heal > 0 || saving ? 'kit' : m.arm || (since < .34 ? m.threw : null); this.hands = damp(this.hands, item ? 1 : 0, 12, dt); if (this.hands < .01) this.hands = 0; if (item) this.item = item;
    if (this.hands) {
      const h = this.hands, at = this.held ??= new THREE.Vector3(), swing = since < .34 ? ease(since, 0, .2) : 0, drop = since < .34 ? ease(since, .2, .34) : 0;
      if (this.item === 'kit') { const a = now * 7.5; at.set(.03 + Math.cos(a) * .045, -.2 + Math.sin(a) * .05, -.4 + Math.sin(a * .5) * .03); } else at.set(-.17 + swing * .13 - drop * .1, -.12 + Math.sin(now * 2.2) * .004 + swing * .16 - drop * .4, -.43 - swing * .27 + drop * .1);
      this.root.position.x += h * .05; this.root.position.y -= h * (this.item === 'kit' ? .05 : .09); this.root.rotation.x -= h * .3; this.root.rotation.z -= h * .22; this.root.updateMatrix();
      const l = at.clone().applyMatrix4(this.root.matrix.clone().invert()); p.l = p.l.map((v, i) => v + (l.getComponent(i) - v) * h); p.lk = Math.max(p.lk ?? 0, h);
    }
    this.wave = damp(this.wave ?? 0, this.waving >= 0 && this.waving < 1.95 ? 1 : 0, 11, dt); if (this.wave > .01) { this.wavePlace ??= new THREE.Vector3(); const a = Math.sin(this.waving * 9) * .3; p.wave = { k: this.wave, at: this.wavePlace.set(-.19 + a * .12, -.085, -.46), roll: a - .1 }; }
    for (const k in this.props) { const o = this.props[k]; o.visible = this.hands > .3 && k === this.item && (k === 'kit' || !!m.arm); if (o.visible) { o.position.copy(this.held); if (k !== 'kit') { o.position.x += .012; o.position.y += .05; o.position.z += .012; o.scale.setScalar(1.15); } o.rotation.set(k === 'kit' ? now * 6 : .2, .4, k === 'kit' ? 1.2 : -.25); } }
    const vis = !(w.optic && ads > .9) && this.away < .96; this.root.visible = this.arms.group.visible = vis;
    if (vis) { movePart(this.gun, p); this.arms.update(this.root, this.gun, p); }
    const lit = now - m.lastShot < .035 && m.lastShot > 0 && !this.next; this.flash.visible = lit; if (lit) { const at = this.muzzle(); U.uFlash.value.set(at.x, at.y, at.z, w.quiet ? 1 : 6); this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar((w.quiet ? .3 : w.pellets > 1 || w.dmg > 60 ? 1.5 : .8) + Math.random() * .35); }
    if (d.dot) { this.root.updateMatrix(); const c = new THREE.Vector3(0, d.line, d.dot.z).applyMatrix4(this.root.matrix), hx = d.dot.w * S * .9, hy = d.dot.h * S * .9; this.dot.position.set(0, 0, c.z); this.dot.scale.setScalar(Math.abs(c.z) / .37); this.dot.visible = vis && Math.abs(c.x) < hx && Math.abs(c.y) < hy; } else this.dot.visible = false; // the dot stays on the aim point, seen only through the glass
  }
  dispose() { this.camera.remove(...Object.values(this.props), this.root, this.arms.group, this.dot); }
}
