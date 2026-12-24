// Is there room for the weapon? Shared by the drawn soldiers, the calculated ones (pose.js) and the rules, so that all of them give the same answer.
import { Vector3 } from 'three';
export const STEEP = 1.5;                  // radians: how far down a barrel can be turned
const MARGIN = .24;                        // metres: from the middle of the body to the butt, and what stays free in front of the muzzle (a lean, a step, a wall at an angle)
// Metres from the butt to the muzzle, as built in js/game/models.js: butt to origin, origin to the end of the plain barrel, and the brake on it
const SIZE = { shaham: [.4, .61, .055], tzira: [.34, .32, 0], raam: [.41, .66, 0], ofek: [.45, .72, .055], ziz: [.5, .15, 0],
  m16: [.4, .585, .044], uzi: [.36, .262, 0], m1014: [.415, .6, 0], svd: [.432, .73, .066], m9: [.5, .14, 0] }, MORE = { long: .11, quiet: .192, choke: .05 };
export function barrelLength(id, picks) { const [butt, barrel, brake] = SIZE[id] ?? SIZE.shaham, kind = picks?.barrel; return butt + barrel + (MORE[kind] ?? 0) + (kind === 'quiet' || kind === 'choke' ? 0 : brake); }
const dir = new Vector3(), hold = new Vector3();
// 0: the barrel is free. Above 0: how far it has to be turned down so that its tip stays on this side of the wall (1 = STEEP). eye: where he looks from, with the lean.
// -1: he sees and shoots freely, but the weapon at his right shoulder would touch a corner or a window sill, so he should hold it closer to the eye. Nothing is forbidden then.
export function barrelRoom(world, eye, yaw, pitch, length) {
  const c = Math.cos(pitch), far = (length + MARGIN) / Math.max(.3, c); dir.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  const wall = world.ray(eye, dir, far); if (wall) return Math.min(1, Math.acos(Math.max(0, Math.min(1, (wall.distance * c - MARGIN) / length))) / STEEP);
  hold.set(eye.x + Math.cos(yaw) * .15, eye.y - .18, eye.z - Math.sin(yaw) * .15); return world.ray(hold, dir, far) ? -1 : 0;
}
// How far the weapon slides back along itself so that its tip does not go into the floor, when it points down and he crouches. y: height of the weapon, down: how steeply it points (0 to -1).
export function liftOff(id, y, down) { if (down > -.4) return 0; const [, barrel, brake] = SIZE[id] ?? SIZE.shaham, tip = y + down * (barrel + brake + (id === 'ziz' || id === 'm9' ? .19 : .14)); return tip < .04 ? Math.min(.45, (tip - .04) / down) : 0; } // .14: the longest barrel one can put on it
// The same for the pose: turn = how far down the barrel points already, tuck = the answer above. on: 0 to 1, how much of the hold is changed.
export const lowered = (turn, tuck, on) => turn + (Math.max(turn, tuck * STEEP) - turn) * on;

// --- bodies and things that move without anybody steering them ---
const way = new Vector3(), side = new Vector3();
// Moves a standing body (capsule) to `to`, in steps shorter than itself, and slides along whatever is in the way. For people whose news is late: they may be shown further ahead, never inside a wall.
export function slideTo(world, cap, to) {
  const n = Math.ceil(way.copy(to).sub(cap.start).length() / .2); for (let i = 0; i < n; i++) { cap.translate(way.copy(to).sub(cap.start).clampLength(0, .2)); pushOut(world, cap); }
}
export function pushOut(world, cap) { for (let i = 0; i < 3; i++) { const r = world.solid.capsuleIntersect(cap); if (!r || r.depth < .002) return; cap.translate(side.copy(r.normal).multiplyScalar(r.depth)); } }
// Keeps a small ball on its side of the walls. from: a place that was free. at: where it wants to be, corrected here. Floors do not count (floor = whoever falls takes care of them). Returns the wall's direction, or null.
export function stayOut(world, from, at, r) {
  let hit = null; for (let i = 0; i < 2; i++) {
    way.copy(at).sub(from); const far = way.length(); if (far < 1e-5) return hit; const h = world.ray(from, way, far + r); if (!h) return hit; h.triangle.getNormal(side); if (side.y > .6) return hit;
    const gap = side.dot(way.copy(at).sub(h.position)); if (gap >= r) return hit; at.addScaledVector(side, r - gap); hit = side;
  }
  if (world.ray(from, way.copy(at).sub(from), way.length())) at.copy(from); return hit; // a corner: stay where it was
}
