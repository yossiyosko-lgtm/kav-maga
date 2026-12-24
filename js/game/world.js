// Rendering, map loading, collision and the automatic minimap.
import * as THREE from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';
import { settings, hand } from '../core/settings.js';
import { HAZE, U, Moving, bakeAir, bakeSun, makeSky } from './light.js';
import { buildRange } from './range.js';
import { buildTown, layTown } from './town.js';
import { depthOnly, mapMaterial, paintSurfaces, dropStale } from './surface.js';
import { Solid, SEE, SOFT } from './solid.js';
import { openPack } from './mappack.js';
import { source } from './maplib.js';
import { seeded } from '../sim/clock.js';
import { Nav, restoreTownNav, restoreBuiltinNav } from '../sim/nav.js'; // the walking grids of the town and the range are packed by tools/pack-nav.mjs: run it again after moving anything there
import { Soldier } from './soldier.js';
import { Picture } from './picture.js';

const DOWN = new THREE.Vector3(0, -1, 0), spot = new THREE.Vector3(); // `spot` is used again by every call of hidden()
// What a slow graphics card gives up, the least visible first: how much of the screen's width and height is really worked out (picture.js sharpens the rest),
// how often the shadows of people are drawn (every n-th frame, 0 = never), relief of the walls.
const STEPS = [[1, 1, 0], [.88, 1, 0], [.78, 2, 0], [.69, 2, 0], [.69, 2, 1], [.6, 3, 1], [.52, 0, 1], [.45, 0, 1]], GOAL = 12.5; // milliseconds of the card for one picture that leave room for everything else at 60 pictures a second
export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' }); this.view = new Picture(this.renderer); // smooth edges are made in the sheet, see picture.js
    this.renderer.shadowMap.enabled = true; this.renderer.debug.checkShaderErrors = location.search.includes('debug'); // asking for errors makes the browser wait for the graphics driver
    this.renderer.shadowMap.autoUpdate = false; // render() decides when
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.3;
    // Only people are drawn into the moving shadow picture: their light copies, which the view itself never shows, and their weapons
    this.level = this.thrift = this.beat = 0; this.people = []; const shadows = this.renderer.shadowMap, draw = shadows.render.bind(shadows), only = new THREE.Object3D(); shadows.render = (lights, scene, camera) => {
      if (!shadows.needsUpdate) return; const list = only.children, guns = [], eye = this.camera.position; list.length = 0;
      for (const b of this.people) {
        if (!b.group.visible) continue; const at = b.at; if (at.distanceTo(this.moving.at) > this.moving.R + 2) continue; const near = at.distanceToSquared(eye); if (!b.group.parent) { if (near > 300) continue; b.group.updateMatrixWorld(true); } // someone out of view close by still throws a shadow into it
        b.caster.visible = true; list.push(b.caster); const gun = b.weapon.userData.parts?.body; if (gun && near < 400) guns.push(gun);
      } list.push(...guns); // bodies first, then weapons: they need different programs
      draw(lights, only, camera); for (const b of this.people) b.caster.visible = false; };
    this.scene = new THREE.Scene();
    this.scene.background = HAZE;
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, .04, 600);
    this.camera.rotation.order = 'YXZ';
    this.sun = new THREE.DirectionalLight(0xffdcae, 3.6);
    this.scene.add(this.camera, this.sun, this.sun.target, new THREE.HemisphereLight(0xcfe4ee, 0x6d685e, 1.7));
    U.uSunDir.value.set(-.7, 1.1, .5).normalize(); this.moving = new Moving(this.sun); this.sky = makeSky(U.uSunDir.value); this.motes = motes(); this.scene.add(this.sky, this.motes);
    this.map = this.solid = this.octree = null; /* octree: the name other files know it by */ this.bounds = new THREE.Box3();
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    this.shown = false; this.view.fit(innerWidth, innerHeight, devicePixelRatio, hand && settings.quality === 'low' ? 1.7e6 : undefined); /* the points of a phone's screen are too small to see: half of them look the same */ this.view.size(this.part(this.step)); U.uClear.value = Math.max(-.6, Math.log2(this.view.sheet.width / this.canvas.width) * .8); // fewer pixels would also choose coarser pictures for the walls: ask for the finer ones
    Soldier.near = 7.5 * Math.min(1, this.view.sheet.height / 760); // the finest bodies are for people who are at least 110 pixels tall
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
  }
  get step() { return STEPS[this.level]; }
  // Which part of the screen's width and height a step works out, and what that costs the graphics card compared with other steps
  part([k]) { const { sharp, quality } = settings; return sharp === 'full' ? 1 : Math.min(k, sharp === 'light' ? .6 : 1, Math.sqrt(({ low: 1e6, mid: 2.1e6 }[quality] ?? 1e9) / this.view.area)); }
  weight(step) { const k = this.part(step); return (.25 + k * k) * (step[2] || settings.quality === 'low' ? .82 : 1); }
  // How much to give up for the graphics card (0 to 6) and for the processor (0 to 2)
  tune(level, thrift = this.thrift) {
    level = Math.max(0, Math.min(STEPS.length - 1, level)); this.thrift = thrift; Soldier.lazy = thrift; if (level === this.level) return; const sharp = this.step[0]; this.level = level; if (this.step[0] !== sharp) this.resize(); this.dress();
  }
  // ms: time of a whole picture at the present step. Chooses the sharpest step that this computer can hold. A step that held in an earlier match on this screen is better knowledge than a measurement while loading.
  start(ms) { const now = this.weight(this.step); this.first = ms; let to = 0; while (to < STEPS.length - 1 && 3 + (ms - 3) * this.weight(STEPS[to]) / now > 15) to++; this.pace = null; this.tune(Math.min(to, this.held() ?? to), 0); }
  held(level) { const key = [this.view.area, settings.quality, settings.sharp, settings.map].join(); try { if (level === undefined) { const [k, v] = JSON.parse(localStorage.getItem('kav-maga-held') ?? '[]'); return k === key && STEPS[v] ? v : undefined; } localStorage.setItem('kav-maga-held', JSON.stringify([key, level])); } catch { /* a private window keeps nothing */ } }
  dress() { const { looks: m, pack } = this.map?.userData ?? {}, lite = !!this.step[2] || settings.quality === 'low'; if (m) for (const q of m.meshes ?? [m.mesh]) q.material = lite ? m.lite : m.full; pack?.dress(lite); }
  // Keeps the game smooth on slow computers. ms: time since the last picture, own: the part of it that went into thinking (people, bots, display).
  adapt(ms, own) {
    if (ms > 250) return; const a = this.pace ??= { all: [], own: 0, sum: 0, hold: 0, wait: 6, last: 0, tries: 0, ripe: 0 }; a.all.push(ms); a.sum += ms; a.own += own; const n = a.all.length; if (n < 45 && a.sum < 1100) return;
    const mean = a.sum / n, busy = a.own / n, now = performance.now() / 1000, card = this.view.cost, sorted = a.all.sort((x, y) => x - y); this.speed = { median: sorted[n >> 1], p95: sorted[Math.floor(n * .95)], card, busy }; a.all = []; a.sum = a.own = 0;
    if (card && mean < 19.5 && now - (a.last || (a.last = now)) > 20 && a.kept !== this.level) this.held(a.kept = this.level);
    const down = to => { if (now - (a.up ?? -99) < 8) a.wait = Math.min(120, a.wait * 2); a.last = now; a.ripe = 0; this.tune(to); };
    if (mean > 19.5 && now > a.hold) {
      a.ripe = 0; if (busy > 6 && this.thrift < 2) this.tune(this.level, this.thrift + 1);
      else if (card) { if (card > GOAL + 1.5 && this.level < STEPS.length - 1) { let to = this.level + 1; while (to < STEPS.length - 1 && card * this.weight(STEPS[to]) / this.weight(this.step) > GOAL) to++; down(to); } } // the card itself says how much is too much. If it is not to blame (a 30 Hz screen, a busy processor), the picture stays
      else if (a.tries >= 2 && mean > a.first * .93) { a.tries = 0; if (this.thrift < 2) this.tune(this.level, 2); else { this.tune(0); a.hold = now + 60; } } // the graphics card is not what slows it down
      else if (this.level < STEPS.length - 1) { if (!a.tries) a.first = mean; a.tries++; down(this.level + (mean > 28 ? 2 : 1)); }
    } else if (mean < 17.6) {
      a.tries = 0; const room = this.level > 0 && now - a.last > a.wait && (!card || card * this.weight(STEPS[this.level - 1]) / this.weight(this.step) < GOAL - .5); a.ripe = room ? a.ripe + 1 : 0; // better only when the card shows room for it, twice in a row: no jumping back and forth
      if (a.ripe > 1) { a.ripe = 0; a.up = a.last = now; this.tune(this.level - 1); }
    }
  }
  // def: { builtin: true }, or a map from maplib.js. say(text, 0..1) tells how far it is.
  async load(def, say = () => {}) {
    let root, solid, pack = null, town = null, from = null, tris = 0;
    if (def.town) { say('בונה את הרובע', .1); const painted = paintSurfaces(this.renderer, true); painted.catch(() => {}); await new Promise(r => setTimeout(r)); const laid = layTown(); /* the graphics driver prepares the painters meanwhile */ say('צובע את הקירות', .3); await painted; town = buildTown(laid); ({ root, solid } = town); root.updateMatrixWorld(true); }
    else if (def.builtin) { root = new THREE.Group(); await paintSurfaces(this.renderer); root.add(buildRange()); root.updateMatrixWorld(true); solid = Solid.from(root); }
    else { from = await source(def, this.renderer, say); pack = await openPack(from.json, from.get, this.renderer, { say, small: settings.quality === 'low' }); ({ root, solid } = pack); }
    // Commit only after everything succeeded, so a bad file leaves the current map in place.
    const old = this.map; if (old) { this.scene.remove(old); if (old.userData.pack) old.userData.pack.dispose(); else { old.traverse(o => o.isMesh && o.geometry.dispose()); const { full, lite, more = [] } = old.userData.looks; for (const m of [full, lite, ...more]) m.dispose(); } } dropStale();
    root.traverse(o => { o.matrixAutoUpdate = false; if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
    if (def.builtin && !town) { const mesh = root.children[0].children[0], d = new THREE.Mesh(mesh.geometry, depthOnly); d.name = 'depth'; d.renderOrder = -2; d.matrixAutoUpdate = false; mesh.renderOrder = 1; root.add(d); root.userData.looks = { mesh, full: mesh.material, lite: mapMaterial(true) }; } // depth first, people next, and only then the walls that are really seen
    const land = this.land = pack?.bounds ?? town?.bounds ?? new THREE.Box3().setFromObject(root); this.map = root; this.solid = this.octree = solid; this.scene.add(root); this.dress(); this.opaque = true;
    // bounds: what the match knows. On a large map it is centred on the place of the battle, so that everybody comes to life facing it.
    this.bounds = land; const zone = this.zone = pack ? { x: (pack.zone[0] + pack.zone[2]) / 2, y: pack.zone[4], z: (pack.zone[1] + pack.zone[3]) / 2, r: Math.max(pack.zone[2] - pack.zone[0], pack.zone[3] - pack.zone[1]) / 2 } : null; if (zone) { const w = Math.max(land.max.x - zone.x, zone.x - land.min.x), d = Math.max(land.max.z - zone.z, zone.z - land.min.z); this.bounds = new THREE.Box3(new THREE.Vector3(zone.x - w, land.min.y, zone.z - d), new THREE.Vector3(zone.x + w, land.max.y, zone.z + d)); }
    const size = land.getSize(new THREE.Vector3()), r = Math.hypot(size.x, size.z) / 2, S = settings.quality === 'low' ? 2048 : 4096;
    this.scene.fog = new THREE.Fog(HAZE, 6, Math.min(800, r * 4.5 + 40)); this.camera.far = Math.min(1000, r * 5 + 100); this.camera.updateProjectionMatrix(); say('מחשב אור וצל', .97);
    if (pack) { const at = new THREE.Box3(new THREE.Vector3(pack.zone[0] - 15, Math.max(land.min.y, zone.y - 6), pack.zone[1] - 15), new THREE.Vector3(pack.zone[2] + 15, Math.min(land.max.y, zone.y + 14), pack.zone[3] + 15)), air = land.clone(); air.min.y = Math.max(land.min.y, zone.y - 10); bakeSun(this.renderer, root, land, S, r > 110 ? at : null); bakeAir(this.renderer, root, land, air, 380); }
    else { bakeSun(this.renderer, root, land, S); bakeAir(this.renderer, root, land, land, town ? 230 : 160); }
    if (pack) { this.nav = pack.nav; this.nav.world = this; this.spots = pack.spots; this.spawns = pack.spawns; this.flags = pack.flags; } else if (town) { let at = 0; this.nav = await restoreTownNav(this) ?? await Nav.slowly(this, { shift: true, cell: .6 }, f => { if (performance.now() - at < 60) return; at = performance.now(); say('מחשב מסלולים לבוטים', .4 + f * .55); return new Promise(r => setTimeout(r)); }); this.findSpots(town.marks); }
    else { this.nav = (def.builtin && await restoreBuiltinNav(this, 'range')) || new Nav(this); this.findSpots({ a: [], b: [], flags: {} }); }
    // Both faces of the walls are ready before the fight. Otherwise the first change of step (tune) builds a program for the card in the middle of it. The first map is done by warm.js
    if (old) { const { looks } = root.userData, both = new THREE.Group(), shape = looks ? looks.mesh.geometry : pack?.root.children[0]?.geometry; if (shape) for (const l of looks ? [looks] : pack.looks.values()) for (const m of [l.full, l.lite]) both.add(new THREE.Mesh(shape, m)); await this.renderer.compileAsync(both, this.camera, this.scene); }
    this.shootMinimap(); this.info = { tris: Math.round(pack?.json.tris ?? tris), size: size.toArray().map(n => +n.toFixed(1)), marked: from?.report?.marked ?? false, report: from?.report, keep: from?.keep };
    return this.info;
  }
  capsule(p) { return new Capsule(new THREE.Vector3(p.x, p.y + .37, p.z), new THREE.Vector3(p.x, p.y + 1.45, p.z), .35); }
  ray(o, d, max = 1e3) { return this.solid.ray(o, d, max); }
  clear(a, b) { return this.solid.clear(a, b); }
  // Is a person standing at `at` (feet) completely behind walls? Sixteen places on and around him, half of them in every call: whoever steps out appears at once, and nobody is drawn for nothing.
  hidden(at, yaw, turn) {
    const { solid } = this, e = this.camera.position, dx = at.x - e.x, dz = at.z - e.z, l = Math.hypot(dx, dz); if (l < 1.5) return false; const rx = dz / l, rz = -dx / l;
    spot.x = at.x; spot.y = at.y + 1.3; spot.z = at.z; if (solid.clear(e, spot, SEE | SOFT)) return false; spot.x = at.x - Math.sin(yaw) * .7; spot.y = at.y + 1.35; spot.z = at.z - Math.cos(yaw) * .7; if (solid.clear(e, spot, SEE | SOFT)) return false;
    for (let i = turn & 1; i < 16; i += 2) { const s = ((i * 5 % 16 & 3) - 1.5) * .36, h = .2 + (i >> 2) * .5; spot.x = at.x + rx * s; spot.y = at.y + h; spot.z = at.z + rz * s; if (solid.clear(e, spot, SEE | SOFT)) return false; } return true;
  }
  // Walkable spots for bots and spawns on the built-in map. Prepared maps bring theirs (mapbake.js).
  // The same places every time, so that a match can be played again exactly.
  findSpots(marks) {
    const { min, max } = this.bounds, spots = [], random = seeded(20261223);
    for (let i = 0; i < 1200 && spots.length < 160; i++) {
      const o = new THREE.Vector3(THREE.MathUtils.lerp(min.x, max.x, random()), max.y + 1, THREE.MathUtils.lerp(min.z, max.z, random()));
      const h = this.ray(o, DOWN);
      if (!h) continue;
      const p = h.position.clone(); p.y += .03;
      if (h.triangle.getNormal(new THREE.Vector3()).y > .8 && !this.octree.capsuleIntersect(this.capsule(p))) spots.push(p);
    }
    if (!spots.length) throw new Error('לא נמצאה רצפה שאפשר לעמוד עליה. כדאי לבדוק את קנה המידה');
    const joined = spots.filter(p => { const n = this.nav.at(p, 1); return n >= 0 && this.nav.area[n] === this.nav.main; }); if (joined.length >= 12) spots.splice(0, spots.length, ...joined); // only places that connect to each other
    spots.sort((a, b) => a.y - b.y); // roofs are high: prefer the lower part
    const low = spots.slice(0, Math.max(6, Math.ceil(spots.length * .7)));
    const ax = max.x - min.x > max.z - min.z ? 'x' : 'z';
    low.sort((a, b) => a[ax] - b[ax]);
    const n = Math.max(2, Math.ceil(low.length * .15));
    // Bots patrol everywhere they can walk, upper floors included.
    const nav = this.nav, ids = []; for (let i = 0; i < nav.n; i++) if (nav.area[i] === nav.main) ids.push(i);
    const ys = ids.map(i => nav.y[i]).sort((a, b) => a - b), high = ids.filter(i => nav.y[i] > ys[ys.length >> 1] + 2), pick = a => nav.pos(a[Math.floor(random() * a.length)]).add(new THREE.Vector3(0, .03, 0));
    this.spots = ids.length < 40 ? low : Array.from({ length: 240 }, (_, i) => pick(i % 5 === 0 && high.length > 30 ? high : ids));
    this.spawns = { a: marks.a.length ? marks.a : low.slice(0, n), b: marks.b.length ? marks.b : low.slice(-n) };
    const near = t => { const x = THREE.MathUtils.lerp(min[ax], max[ax], t), o = ax === 'x' ? 'z' : 'x', m = (min[o] + max[o]) / 2; return low.reduce((q, p) => Math.hypot(p[ax] - x, p[o] - m) < Math.hypot(q[ax] - x, q[o] - m) ? p : q); };
    this.flags = { a: marks.flags.a ?? near(.25), b: marks.flags.b ?? near(.5), c: marks.flags.c ?? near(.75) };
  }
  shootMinimap() {
    const { min, max } = this.land, w = max.x - min.x, h = max.z - min.z, k = (Math.max(w, h) > 160 ? 2048 : 1024) / Math.max(w, h), y = max.y + 5;
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, .1, max.y - min.y + 10);
    cam.position.set((min.x + max.x) / 2, y, (min.z + max.z) / 2); cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z);
    const cv = document.createElement('canvas'); cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
    const { near, far } = this.scene.fog; this.scene.fog.near = 1e6; this.scene.fog.far = 2e6; this.sky.visible = this.motes.visible = false;
    this.view.fit(cv.width, cv.height, 1); this.view.size(1); this.view.draw(this.scene, cam);
    cv.getContext('2d').drawImage(this.canvas, 0, 0, cv.width, cv.height);
    Object.assign(this.scene.fog, { near, far }); this.sky.visible = this.motes.visible = true; this.resize();
    this.minimap = { image: cv, minX: min.x, minZ: min.z, scale: k };
  }
  flyover(t) {
    const c = this.bounds.getCenter(new THREE.Vector3()), s = this.bounds.getSize(new THREE.Vector3()), r = this.zone?.r ?? Math.max(s.x, s.z) * .5, y = this.zone?.y ?? this.bounds.min.y, a = t * .035 + 2.4;
    this.camera.position.set(c.x + Math.cos(a) * r, y + r * .55 + 2, c.z + Math.sin(a) * r);
    this.camera.lookAt(c.x, y, c.z);
  }
  render() {
    const every = this.step[1], moving = every > 0 && settings.quality !== 'low' && this.people.length > 0; this.moving.on(moving); if (moving && this.beat++ % Math.max(every, this.thrift ? 2 : 1) === 0) { this.moving.aim(this.camera); this.renderer.shadowMap.needsUpdate = true; }
    this.map?.userData.looks?.aim?.(this.camera.position, settings.quality === 'high' ? 60 : this.step[2] ? 26 : 38);
    this.map?.userData.pack?.aim(this.camera.position, settings.quality === 'high' ? 90 : this.step[2] ? 34 : 46);
    this.motes.material.uniforms.t.value = performance.now() / 1000; this.view.draw(this.scene, this.camera); this.shown = true;
  }
}
// Dust in the air around the camera, moved by the shader alone
function motes(n = 160) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, () => Math.random() * 14), 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: 'uniform float t; varying float a; void main() { vec3 p = position + vec3(t * .22, sin(t * .3 + position.x) * .25 - t * .03, t * .1); p = mod(p - cameraPosition, 14.) - 7.; vec4 v = viewMatrix * vec4(cameraPosition + p, 1.); float d = -v.z; a = smoothstep(7., 4., length(p)) * smoothstep(.4, 1.4, d) * .3; gl_Position = projectionMatrix * v; gl_PointSize = clamp(9. / max(d, .1), 1., 5.); }',
    fragmentShader: 'varying float a; void main() { float r = length(gl_PointCoord - .5); gl_FragColor = vec4(1., .95, .84, a * smoothstep(.5, .1, r)); }' }));
  m.frustumCulled = false; m.renderOrder = 10; return m;
}
