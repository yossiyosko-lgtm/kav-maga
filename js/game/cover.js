// Leaning and hugging walls. The lean is part of a player's real position: his eye, his bullets and his hit zones all move with it (see Match.eye).
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), { clamp } = THREE.MathUtils;
export const OUT = .42;                       // metres the eye moves sideways in a full lean
const REACH = .95, CHEST = .5, TALL = 1.05;   // heights above the lower capsule point: chest, and a standing look over the top
const STEPS = [.18, .36, .54];
export const rightOf = yaw => V(Math.cos(yaw), 0, -Math.sin(yaw));
// How far a player can lean before his head meets a wall. base = the eye without any lean.
export function room(world, base, yaw, lean) { if (!lean) return 0; const s = Math.sign(lean), h = world.ray(base, rightOf(yaw).multiplyScalar(s), OUT + .2); return h ? s * Math.min(Math.abs(lean), clamp((h.distance - .2) / OUT, 0, 1)) : lean; }
function wall(world, at, dir) { const h = world.ray(at, dir, REACH); if (!h) return null; const n = h.triangle.getNormal(V()); if (Math.abs(n.y) > .35) return null; n.y = 0; return { n: n.normalize(), d: h.distance }; }
// The nearest upright wall within reach, with a preference for the one the player looks at
export function near(world, cap, fwd) {
  const at = cap.start.clone(); at.y += CHEST; let best = null, bs = 9;
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, dir = V(Math.sin(a), 0, Math.cos(a)), w = wall(world, at, dir); if (w && w.d - dir.dot(fwd) * .2 < bs) { bs = w.d - dir.dot(fwd) * .2; best = w; } }
  return best;
}
// What the wall looks like from here: null when it is gone. right = along the wall, to the right of someone facing it.
// edge.r / edge.l = metres to the corner on that side (or null); low = one can look over it standing.
export function feel(world, cap, n) {
  const at = cap.start.clone(); at.y += CHEST; const into = n.clone().negate(), w = wall(world, at, into); if (!w) return null; n = w.n; into.copy(n).negate();
  const right = V(n.z, 0, -n.x), edge = {}; for (const [k, s] of [['r', 1], ['l', -1]]) { edge[k] = null; for (const d of STEPS) { const p = at.clone().addScaledVector(right, s * d); if (!world.clear(at, p)) break; if (!world.ray(p, into, REACH + .15)) { edge[k] = d; break; } } }
  const top = cap.start.clone(); top.y += TALL; return { n, d: w.d, right, edge, low: !world.ray(top, into, REACH + .35) };
}
// One step in cover. Returns where to walk and how to lean, or null to let go of the wall.
export function hold(world, m, wish, fwd, aim, dt) {
  const c = feel(world, m.cap, m.cover.n); if (!c) return null; const away = wish.dot(c.n); m.cover.off = away > .5 && !aim ? (m.cover.off ?? 0) + dt : 0; if (m.cover.off > .16) return null; // pulling away for a moment lets go
  const facing = -fwd.dot(c.n), corner = d => d !== null && d <= .2; let along = wish.dot(c.right), lean = 0, rise = false, peek = 0;
  if (aim && facing > .1) {
    if (c.low) rise = true;
    else { const { r, l } = c.edge, look = fwd.dot(c.right); peek = r !== null && l !== null ? (r === l ? Math.sign(look) || 1 : r < l ? 1 : -1) : r !== null ? 1 : l !== null ? -1 : 0; if (peek) { const d = peek > 0 ? r : l; lean = corner(d) ? peek : 0; along = corner(d) ? 0 : peek * .8; } } // slide to the corner first, then lean out
  }
  const stop = (along > 0 && corner(c.edge.r)) || (along < 0 && corner(c.edge.l)); if (stop) along = 0; const v = m.vel.dot(c.right); if ((v > 0 && corner(c.edge.r)) || (v < 0 && corner(c.edge.l))) m.vel.addScaledVector(c.right, -v); // never drift out into the open
  const go = c.right.clone().multiplyScalar(along).addScaledVector(c.n, -clamp((c.d - .36) * 4, 0, .5));
  m.cover = { ...m.cover, ...c }; return { go, lean, rise, busy: aim && facing > .1 && !!(c.low || peek), low: c.low };
}
