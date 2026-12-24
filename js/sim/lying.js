// A wounded soldier on hands and knees, and a medic who kneels over him. One source for the drawn soldier (soldier.js, cast.js) and the calculated one (pose.js), so the hit zones cannot drift apart.
// Everything is in the person's own space: he looks towards +Z, his left is +X, the ground is y = 0. rig: anything with set(), leg(), R, P and weapon. kit: { REST, LEN, HAND } of his body.
import { Vector3, Quaternion, Matrix4, Euler, MathUtils } from 'three';
const { clamp, lerp, smoothstep } = MathUtils, RING = 512, vs = Array.from({ length: RING }, () => new Vector3()), qs = Array.from({ length: RING }, () => new Quaternion()); let vi = 0, qi = 0; // work places used in turns, nothing for the browser to clean
const V = (x = 0, y = 0, z = 0) => vs[vi = (vi + 1) % RING].set(x, y, z), Q = q => q ? qs[qi = (qi + 1) % RING].copy(q) : qs[qi = (qi + 1) % RING].identity(), C = v => V(v.x, v.y, v.z);
const turned = new Euler(), euler = (x, y = 0, z = 0) => Q().setFromEuler(turned.set(x, y, z, 'YXZ')), damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt)), frame = new Matrix4(), TAU = Math.PI * 2;
function ortho(a, t) { a = C(a).normalize(); t = C(t); t.addScaledVector(a, -t.dot(a)).normalize(); return Q().setFromRotationMatrix(frame.makeBasis(a, t, V().crossVectors(a, t))); }
function bend(root, target, [l1, l2], pole) {
  const d = C(target).sub(root); let len = d.length(); d.normalize(); const max = (l1 + l2) * .999; if (len > max) { len = max; target.copy(root).addScaledVector(d, len); } len = Math.max(len, Math.abs(l1 - l2) + .02);
  const c = clamp((l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), -1, 1), p = C(pole).addScaledVector(d, -pole.dot(d)).normalize(); return C(root).addScaledVector(d, l1 * c).addScaledVector(p, l1 * Math.sqrt(1 - c * c));
}
const FINGERS = ['fing1', 'fing2', 'index1', 'index2', 'thumb1', 'thumb2'], ARM = ['uarm', 'larm', 'hand', ...FINGERS], BACK = ['hips', 'spine', 'spine1', 'chest', 'neck', 'head'];
const SLUNG = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0))); // the weapon on the back, butt at the shoulder and barrel towards the legs

// How long the body is on the ground, from the middle: ahead and behind. Where that does not fit he sits up on his heels, no longer than somebody who stands.
const LONG = [.76, .70], SHORT = [.36, .34], WIDE = .3;
const flat = new Vector3(), low = new Vector3(), side = new Vector3(), DOWN = new Vector3(0, -1, 0);
// Where a lying body has room. shift: metres forward (or back), curl: 0 stretched to 1 curled up, tilt: the slope under him. Rays along both sides of the body and its middle, and only for whoever is down.
export function lieRoom(world, feet, yaw, out = {}) {
  if (Math.abs(out.x - feet.x) + Math.abs(out.y - feet.y) + Math.abs(out.z - feet.z) < .01 && Math.abs(out.yaw - yaw) < .01) return out; out.x = feet.x; out.y = feet.y; out.z = feet.z; out.yaw = yaw; // he did not move: nothing to look for
  const x = -Math.sin(yaw), z = -Math.cos(yaw), free = s => { let d = 1.1; for (const w of [-WIDE, 0, WIDE]) for (const h of [.2, .55]) { const r = world.ray(low.set(feet.x - z * w, feet.y + h, feet.z + x * w), flat.set(x * s, 0, z * s), d); if (r && Math.abs(r.triangle.getNormal(side).y) < .6 && r.distance < d) d = r.distance; } return d; };
  const f = free(1), b = free(-1), need = LONG[0] + LONG[1], least = SHORT[0] + SHORT[1], k = out.curl = clamp((need - f - b) / (need - least), 0, 1), lo = lerp(LONG[1], SHORT[1], k) - b, hi = f - lerp(LONG[0], SHORT[0], k); out.shift = lo > hi ? (lo + hi) / 2 : clamp(0, lo, hi);
  const floor = s => { const d = Math.min(.5, (s > 0 ? f : b) - .05), r = world.ray(low.set(feet.x + x * s * d, feet.y + .75, feet.z + z * s * d), DOWN, 1.5); const k = r ? (.75 - r.distance) / d : 0; return Math.abs(k) > .95 ? 0 : k; /* a ledge is no slope */ }; out.tilt = clamp((floor(1) - floor(-1)) / 2, -.75, .75); return out;
}

const G = { hips: new Vector3(), turn: {}, foot: { L: new Vector3(), R: new Vector3() }, knee: { L: new Vector3(), R: new Vector3() }, sole: { L: new Quaternion(), R: new Quaternion() }, hand: { L: { at: new Vector3(), a: new Vector3(), t: new Vector3(), pole: new Vector3() }, R: { at: new Vector3(), a: new Vector3(), t: new Vector3(), pole: new Vector3() } }, curl: { L: .25, R: .25 } };
for (const n of BACK) G.turn[n] = new Quaternion();
const back = (a, b, c, d, e, f, yaw = 0, roll = 0) => [a, b, c, d, e, f].forEach((x, i) => G.turn[BACK[i]].copy(euler(x, yaw * i / 5, roll * (1 - i / 5))));

// Brings the body from whatever it does now to the goal G. k: 0 to 1; the knees go first, the back and the arms after them.
function settle(rig, { REST, LEN, HAND }, k) {
  const { R, P } = rig, legs = smoothstep(k, 0, .75), top = smoothstep(k, .2, 1), was = {}; for (const s of 'LR') { was['foot' + s] = C(P['foot' + s]); for (const n of ['foot', 'toe', ...ARM]) was[n + s + 'q'] = Q(R[n + s]); }
  const clav = { L: Q(R.clavL), R: Q(R.clavR) }; P.hips.lerp(G.hips, legs); for (const n of BACK) rig.set(n, Q(R[n]).slerp(G.turn[n], n === 'hips' ? legs : top));
  for (const s of 'LR') {
    const sg = s === 'L' ? 1 : -1; rig.set('uleg' + s, R.hips); const hip = C(P['uleg' + s]), foot = was['foot' + s].lerp(G.foot[s], legs), pole = V(sg * .22, 0, 1).lerp(C(G.knee[s]).sub(hip).normalize(), legs); rig.leg(s, hip, bend(hip, foot, LEN['leg' + s], pole), foot, pole);
    rig.set('foot' + s, was['foot' + s + 'q'].slerp(G.sole[s], legs)); rig.set('toe' + s, was['toe' + s + 'q'].slerp(G.sole[s], legs));
    rig.set('clav' + s, clav[s].slerp(R.chest, top)); hand(rig, REST, LEN, HAND[s], s, G.hand[s], G.curl[s]); if (top < 1) for (const n of ARM) rig.set(n + s, was[n + s + 'q'].slerp(R[n + s], top));
  }
  const w = rig.weapon, d = w.userData; w.position.lerp(V(-.2, .33 - d.butt * (d.pistol ? .3 : 1), -.17).applyQuaternion(R.chest).add(P.chest), top); w.quaternion.slerp(Q(R.chest).multiply(SLUNG), top);
}
// The palm at `at`, fingers along a, thumb side along t, the elbow towards pole
function hand(rig, REST, LEN, H, s, { at, a, t, pole }, curl) {
  const { R, P } = rig, q = ortho(a, t).multiply(H.inv), wrist = C(at).addScaledVector(C(H.a).applyQuaternion(q), -.085); rig.set('uarm' + s, R['clav' + s]); const root = C(P['uarm' + s]), el = bend(root, wrist, LEN['arm' + s], pole);
  aim(rig, REST, 'uarm' + s, 'larm' + s, el.sub(root), 'clav' + s); rig.set('larm' + s, R['uarm' + s]); aim(rig, REST, 'larm' + s, 'hand' + s, wrist.sub(P['larm' + s]), 'uarm' + s);
  const ax = C(REST['hand' + s]).sub(REST['larm' + s]).normalize(), rel = Q(R['larm' + s]).invert().multiply(q); let tw = 2 * Math.atan2(rel.x * ax.x + rel.y * ax.y + rel.z * ax.z, rel.w); if (tw > Math.PI) tw -= TAU; if (tw < -Math.PI) tw += TAU;
  rig.set('larm' + s, Q(R['larm' + s]).multiply(Q().setFromAxisAngle(ax, clamp(tw * .5, -1.3, 1.3)))); rig.set('hand' + s, q); const c = V().crossVectors(H.a, H.n); FINGERS.forEach((n, i) => rig.set(n + s, Q(R[(i % 2 ? FINGERS[i - 1] : 'hand') + s]).multiply(Q().setFromAxisAngle(c, curl * (i < 4 ? 1 : .4)))));
}
function aim(rig, REST, n, child, d, from) { const base = rig.R[from], rest = C(REST[child]).sub(REST[n]).normalize(), loc = d.normalize().applyQuaternion(Q(base).invert()); rig.set(n, Q(base).multiply(Q().setFromUnitVectors(rest, loc))); }

// The end of every pose. s: down (seconds left, 0 = stands), lie (lieRoom), saving (number of the one he saves, or null)
export function ground(rig, kit, s, dt) {
  const down = s.down > 0; rig.felled = clamp((rig.felled ?? 0) + (down ? dt / .75 : -dt / .9), 0, 1); rig.kneel = clamp((rig.kneel ?? 0) + (s.saving != null && !down ? dt / .35 : -dt / .3), 0, 1);
  if (rig.felled <= 0 && rig.kneel <= 0) return; const { REST } = kit, t = rig.t, ankle = REST.footL.y;
  if (rig.kneel > 0) { // one knee on the ground, both hands at work on the one who lies in front of him
    const press = Math.sin(t * 7.5) * .5 + .5, sway = Math.sin(t * 1.9) * .03; G.hips.set(0, .5, -.07); back(.5, .6, .7, .82 + press * .04, .85, .95, sway);
    G.foot.L.set(.17, ankle, .3); G.knee.L.set(.2, .55, .42); G.sole.L.copy(euler(0, .12)); G.foot.R.set(-.14, .11, -.42); G.knee.R.set(-.13, .05, .02); G.sole.R.copy(euler(1.35));
    for (const l of 'LR') { const g = l === 'L' ? 1 : -1, h = G.hand[l]; h.at.set(g * .075, .43 - press * .05 + (g > 0 ? 0 : .02), .52 + sway * g); h.a.set(-g * .45, -.35, 1); h.t.set(-g, 0, -.45); h.pole.set(g, -.1, -.6); G.curl[l] = .35; } settle(rig, kit, rig.kneel);
  }
  if (rig.felled > 0) {
    const L = s.lie ?? {}, ease = down && rig.felled < .2 ? 60 : 14; rig.lieAt = damp(rig.lieAt ?? 0, L.shift ?? 0, ease, dt); rig.lieCurl = damp(rig.lieCurl ?? 0, L.curl ?? 0, ease, dt); rig.lieTilt = damp(rig.lieTilt ?? 0, L.tilt ?? 0, ease, dt);
    const c = rig.lieCurl, v = Math.hypot(rig.vf, rig.vs), mv = down ? smoothstep(v, .05, .5) : 0, still = 1 - mv, z0 = rig.lieAt; rig.creep = ((rig.creep ?? 0) + (rig.vf < -.15 ? -1 : 1) * v * dt / .56 + 1) % 1;
    const step = o => { const p = (rig.creep + o) % 1; return p < .5 ? [1 - 4 * p, 0] : [4 * p - 3, Math.sin((p - .5) * TAU)]; }, breath = Math.sin(t * 3.1), reach = mv * (1 - c * .6), hy = lerp(.41, .25, c) + breath * .006, hz = z0 + lerp(-.08, -.1, c), roll = Math.sin(rig.creep * TAU) * .09 * mv - still * .1;
    G.hips.set(Math.sin(rig.creep * TAU) * .025 * mv, hy, hz); const a = lerp(1.27, .3, c); back(a, a + .04, a + .06, a + .1 - breath * .015, lerp(.95, .5, c), lerp(.5, .35, c) - s.pitch * .5 + still * .16 + breath * .02, 0, roll);
    for (const l of 'LR') {
      const g = l === 'L' ? 1 : -1, [k, up] = step(l === 'L' ? .6 : .1), dy = .065 + up * .03 * mv - hy, dz = lerp(.07, .36, c) + k * .13 * reach, [thigh, shin] = kit.LEN['leg' + l], side = Math.sqrt(Math.max(.0004, thigh * thigh - dy * dy - dz * dz)), hx = REST['uleg' + l].x; // the knee lies on the ground, as far to the side as the thigh is long
      G.knee[l].set(hx + g * Math.min(side, .2), .065 + up * .03 * mv, hz + dz); const toe = V(-g * .18, .035, -1).normalize(); G.foot[l].copy(G.knee[l]).addScaledVector(toe, shin); G.sole[l].copy(euler(2.35, -g * .1));
      const [m, lift] = step(l === 'L' ? 0 : .5), h = G.hand[l]; h.at.set(g * lerp(.21, .17, c), lerp(.045, .24, smoothstep(c, .35, 1)) + lift * .07 * mv, hz + lerp(.62, .3, c) + m * .14 * reach); h.a.set(-g * .12, -.06 + lift * .3 * mv, 1); h.t.set(-g, 0, -.1); h.pole.set(g * .8, .15, -1); G.curl[l] = .18;
    }
    if (still > 0) { const h = G.hand.R, w = V(-.05, .1, .16).applyQuaternion(G.turn.spine1).add(V(0, hy + .1, hz + .15)); h.at.lerp(w, still); h.a.lerp(V(1, -.1, .15), still); h.t.lerp(V(0, .25, 1), still); h.pole.lerp(V(-.5, -.2, -1), still); G.curl.R = lerp(.18, .4, still); } // he does not move: the right hand presses the wound
    settle(rig, kit, rig.felled);
    const q = euler(-Math.atan(rig.lieTilt) * smoothstep(rig.felled, .3, 1)); for (const n in rig.P) if (REST[n]) { rig.P[n].applyQuaternion(q); rig.R[n].premultiply(q); } rig.weapon.position.applyQuaternion(q); rig.weapon.quaternion.premultiply(q); // stairs and slopes
  }
}
