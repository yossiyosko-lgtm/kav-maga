import * as THREE from 'three';
const G = 12, H = 1 / 60;
export const SPEED = 17;
// One 60th of a second in the air, on the ground or off a wall. Returns how hard it hit something.
export function step(world, n) {
  n.v.y -= G * H; const l = n.v.length(); if (l < 1e-4) return 0; const dir = n.v.clone().divideScalar(l), h = world.ray(n.pos, dir, l * H + .07); if (!h) { n.pos.addScaledVector(n.v, H); return 0; }
  const N = h.triangle.getNormal(new THREE.Vector3()), into = -n.v.dot(N); n.pos.copy(h.position).addScaledVector(N, .07); n.v.addScaledVector(N, into).multiplyScalar(.66).addScaledVector(N, into * .36); return into;
}
// The whole way of a throw, for the dots on the screen and for bots choosing how to throw
export function flight(world, pos, v, fuse, each) { const n = { pos: pos.clone(), v: v.clone() }; for (let i = 0; i < fuse * 60; i++) { step(world, n); each?.(n.pos, i); } return n.pos; }
