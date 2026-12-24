// Hand and weapon-part animation, shared by the first-person view and the soldiers. Pure functions: time in, pose out.
// Positions are in the weapon's own space (see models.js). A pose has: l / r (hand positions), lk / rk (0 = normal hold, 1 = holding a magazine or handle),
// mag (offset of the magazine, null = not shown), bolt (0..1 back), twist (bolt handle angle), tilt (0..1 how far the weapon is turned for loading), kick (small push).
const clamp = t => (t < 0 ? 0 : t > 1 ? 1 : t);
export const ease = (t, a, b) => { t = clamp((t - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), sum = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]);
export const rest = d => ({ l: d.fore, r: d.grip, lk: 0, rk: 0, mag: [0, 0, 0], bolt: 0, twist: 0, tilt: 0, kick: 0 });

// Moments inside a reload when something clicks
export const CUES = { mag: [.2, .6], empty: [.2, .6, .87], shell: [.6] };

// Magazine out, new one in, and with an empty chamber also the bolt. t runs 0..1.
export function reloadPose(d, t, empty) {
  const p = rest(d), low = sum(d.magAt, [-.1, -.36, .17]), reach = ease(t, .03, .15), out = ease(t, .18, .32), back = ease(t, .42, .59), away = out * (1 - back);
  p.tilt = ease(t, 0, .16) * (1 - ease(t, empty ? .88 : .72, empty ? 1 : .94)); p.kick = Math.sin(Math.PI * clamp((t - .57) / .1)) * .8;
  let hand = mix(d.fore, d.magAt, reach); if (t > .15) hand = mix(d.magAt, low, away); p.mag = t > .15 ? sub(hand, d.magAt) : [0, 0, 0]; p.lk = reach;
  if (t > .62) p.mag = [0, 0, 0];
  if (empty && d.turnBolt) { p.l = t > .62 ? mix(d.magAt, d.fore, ease(t, .62, .76)) : hand; p.lk = t > .62 ? 1 - ease(t, .62, .74) : reach; return t > .7 ? { ...p, ...turnBolt(d, (t - .7) / .29) } : p; }
  if (empty) {
    const open = (d.slide || .05) * (d.handle ? ease(t, .765, .84) : 1) * (1 - ease(t, .855, .885)), handle = sum(d.charge, d.release ? [.008 * ease(t, .8, .86), 0, 0] : [0, 0, open]); p.bolt = open / (d.slide || .05); // a knob is pulled first; a catch is only pressed
    if (t > .62) { hand = mix(d.magAt, handle, ease(t, .64, .78)); if (t > .88) { hand = mix(sum(d.charge, [-.02, .01, d.release ? 0 : d.slide || .05]), d.fore, ease(t, .89, 1)); p.lk = 1 - ease(t, .89, .98); } if (t > .85) p.kick = Math.max(p.kick, Math.sin(Math.PI * clamp((t - .85) / .08)) * .7); }
  } else if (t > .62) { hand = mix(d.magAt, d.fore, ease(t, .68, .9)); p.lk = 1 - ease(t, .7, .88); }
  p.l = hand; return p;
}
// One shell pushed into the tube
export function shellPose(d, t, empty) {
  const p = rest(d), low = sum(d.magAt, [-.09, -.3, .16]), up = ease(t, .12, .46), push = ease(t, .46, .64), down = ease(t, .72, 1);
  p.l = mix(sum(mix(low, d.magAt, up), [0, 0, -.055 * push]), low, down); p.mag = t < .66 ? sub(p.l, d.magAt) : null; p.lk = 1; p.kick = Math.sin(Math.PI * clamp((t - .54) / .2)) * .6; if (empty && !d.pump) p.bolt = 1; return p;
}
// Pump: the left hand slides the fore-end. k runs 0..1.
export function pump(d, k) { const p = rest(d), b = ease(k, .08, .42) * (1 - ease(k, .52, .9)); p.bolt = b; p.l = sum(d.fore, [0, 0, d.slide * b]); p.kick = -b * .5; p.mag = null; return p; }
// Bolt handle: up, back, forward, down, with the right hand.
export function turnBolt(d, k) {
  k = clamp(k); const twist = ease(k, .12, .3) * (1 - ease(k, .74, .88)), bolt = ease(k, .3, .48) * (1 - ease(k, .54, .74)), a = twist * 1.05, x = d.charge[0], y = d.charge[1] - d.bore, c = Math.cos(a), s = Math.sin(a), knob = [x * c - y * s, d.bore + x * s + y * c, d.charge[2] + d.slide * bolt];
  const on = ease(k, 0, .14) * (1 - ease(k, .86, 1)); return { r: mix(d.grip, sum(knob, [.012, -.012, .02]), on), rk: on, twist: a, bolt, tilt: on * .25, kick: 0 };
}
export function movePart(gun, p) {
  const d = gun.userData, { mag, bolt } = d.parts; mag.visible = !!p.mag && (!d.tube || p.shell === true); if (p.mag) mag.position.set(...p.mag);
  if (!bolt) return; const s = Math.sin(p.twist), c = Math.cos(p.twist); bolt.position.set(d.bore * s, d.bore * (1 - c), d.slide * p.bolt); bolt.rotation.z = p.twist; // turns around the bore
}
