// Everything the graphics card needs in a match is prepared while the loading screen is up. Otherwise the first shot, the first grenade and the first fallen
// soldier each stop the game for a moment, because the browser builds a program for the card only when it is first drawn.
import * as THREE from 'three';
import { Match } from './match.js';
import { weaponModel, closeUp } from './models.js';
import { dress } from './cast.js';
import { WEAPONS } from '../core/weapons.js';
import { settings } from '../core/settings.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), nothing = () => false, still = { dx: 0, dy: 0, fire: false, aim: false, down: nothing, hit: nothing, want: nothing, used() {} };
// Loading leaves a lot of rubbish in memory, and the browser cleans it when it likes, often in the first fight. Large pieces of memory that are thrown away at once make it clean now,
// behind the loading screen. sign disappears when that has happened. It makes the later pauses rarer; it does not rule them out.
async function sweep() {
  if (!window.WeakRef) return; const sign = (() => new WeakRef({}))(), job = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  for (let i = 0; i < 60; i++) { await job(); new Array(250000).fill(i + .5); await job(); if (!sign.deref()) return; }
}
export async function warm(world, hud) {
  const { renderer, scene, camera } = world, m = new Match(world, { mode: 'dom', size: 3, difficulty: 'normal' }), seen = [];
  try {
    dress(m); m.phase = 'live'; for (let i = 0; i < 3; i++) m.update(1 / 60, still); camera.updateMatrixWorld(true);
    const at = camera.position.clone().add(camera.getWorldDirection(V()).multiplyScalar(4)), up = V(0, 1, 0), dir = V(0, 0, 1);
    m.fx.impact(at, up, dir, true); m.fx.body(at, dir); m.fx.blast(at.clone()); m.fx.smoke(at, up); m.fx.flash(at); m.fx.tracer(camera.position, at); m.fx.casing(at.clone(), V(), -9, 0xffffff, 1);
    m.gear.clouds.push({ pos: at.clone(), full: 2, floor: at.y - 1, t: 1, r: 2, at: 0 }); for (const kind of ['frag', 'smoke']) m.gear.add(m.me, kind, at, V()); m.gear.aim(camera.position.clone(), V(0, 2, -5), .5); m.drops.add(m.me); m.update(1 / 60, still);
    closeUp(settings.secondary); closeUp(settings.primary); for (const id in WEAPONS) { const g = weaponModel(id, settings.builds[id]), s = weaponModel(id, null, true); m.vm.root.add(g); m.root.add(s); s.position.copy(at); } // shapes of all weapons, for the hands and for others
    const { looks, pack } = world.map.userData; if (looks) m.root.add(new THREE.Mesh(looks.mesh.geometry, looks.lite)); if (pack) for (const l of pack.looks.values()) m.root.add(new THREE.Mesh(pack.root.children[0].geometry, l.lite));
    for (const p of m.players) if (p.body) { m.root.add(p.body.group); p.body.group.visible = true; }
    scene.traverse(o => { if (o.name === 'mesh_shadow') return; seen.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    await renderer.compileAsync(scene, camera); for (let i = 0; i < 2; i++) { world.render(); await new Promise(r => setTimeout(r, 0)); }
    for (const [o, v, c] of seen) { o.visible = v; o.frustumCulled = c; }
    hud.mount(); const t = performance.now(); for (let i = 0; i < 90 && performance.now() - t < 350; i++) { m.update(1 / 60, still); if (i < 12) hud.render(m.snapshot, world, i === 3); if (i % 30 === 9) { world.render(); await new Promise(r => setTimeout(r, 0)); } } // the browser also learns to run the code itself fast
    // How strong is this computer? The time of whole pictures, best of a few tries (the computer may still be busy with loading), decides where the match starts. World.adapt goes on from there.
    // It is measured in the middle of the scale, because the largest picture would hold up a weak computer for a long time.
    world.tune(3, 0); const gl = renderer.getContext(), px = new Uint8Array(4); let best = 1e9; const since = performance.now(); for (let i = 0; i < 3 || (best > 10 && i < 9 && performance.now() - since < 600); i++) { const t = performance.now(); for (let k = 0; k < 4; k++) world.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); best = Math.min(best, (performance.now() - t) / 4); await new Promise(r => setTimeout(r, 0)); }
    world.start(best);
  } catch (e) { console.warn('warm', e); for (const [o, v, c] of seen) { o.visible = v; o.frustumCulled = c; } } finally { hud.unmount(); m.dispose(); } await sweep(); await sweep();
}
