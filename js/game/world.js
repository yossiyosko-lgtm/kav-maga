// Rendering, map loading, collision and the automatic minimap.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Capsule } from 'three/addons/math/Capsule.js';
import { settings } from '../core/settings.js';
import { HAZE, U, Moving, bakeAir, bakeSun, lit, makeSky } from './light.js';
import { buildRange } from './range.js';
import { depthOnly, mapMaterial, paintSurfaces } from './surface.js';
import { Solid } from './solid.js';
import { Nav } from './nav.js';
import { Soldier } from './soldier.js';

const DOWN = new THREE.Vector3(0, -1, 0);
// What a slow graphics card gives up, the least visible first: sharpness of the picture, how often the shadows of people are drawn (every n-th frame, 0 = never), relief of the walls.
const STEPS = [[1, 1, 0], [.92, 2, 0], [.84, 2, 0], [.84, 2, 1], [.74, 3, 1], [.64, 0, 1], [.52, 0, 1]];
export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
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
    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const q = { low: .7, mid: 1, high: Math.min(devicePixelRatio, 1.75) }[settings.quality] * this.step[0];
    this.renderer.setPixelRatio(q); this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
  }
  get step() { return STEPS[this.level]; }
  // How much to give up for the graphics card (0 to 6) and for the processor (0 to 2)
  tune(level, thrift = this.thrift) {
    level = Math.max(0, Math.min(STEPS.length - 1, level)); this.thrift = thrift; Soldier.lazy = thrift; if (level === this.level) return; const sharp = this.step[0]; this.level = level; if (this.step[0] !== sharp) this.resize(); this.dress();
  }
  dress() { const m = this.map?.userData.looks; if (m) m.mesh.material = this.step[2] || settings.quality === 'low' ? m.lite : m.full; }
  // Keeps the game smooth on slow computers. ms: time since the last picture, own: the part of it that went into thinking (people, bots, display).
  adapt(ms, own) {
    if (ms > 250) return; const a = this.pace ??= { n: 0, sum: 0, own: 0, hold: 0, wait: 8, last: 0, tries: 0 }; a.n++; a.sum += ms; a.own += own; if (a.n < 45 && a.sum < 1100) return; const mean = a.sum / a.n, busy = a.own / a.n, now = performance.now() / 1000; a.n = a.sum = a.own = 0;
    if (mean > 19.5 && now > a.hold) {
      if (busy > 6 && this.thrift < 2) this.tune(this.level, this.thrift + 1);
      else if (a.tries >= 2 && mean > a.first * .93) { a.tries = 0; if (this.thrift < 2) this.tune(this.level, 2); else { this.tune(0); a.hold = now + 60; } } // the graphics card is not what slows it down (a 30 Hz screen, a busy processor)
      else if (this.level < STEPS.length - 1) { if (!a.tries) a.first = mean; a.tries++; if (now - a.up < 6) a.wait = Math.min(120, a.wait * 2); a.last = now; this.tune(this.level + (mean > 28 ? 2 : 1)); }
    } else if (mean < 17.6) { a.tries = 0; if (this.level > 0 && now - a.last > a.wait) { a.up = a.last = now; this.tune(this.level - 1); } }
  }
  // def: { builtin:true } or { url, scale }
  async load(def) {
    const root = new THREE.Group();
    if (def.builtin) { await paintSurfaces(this.renderer); root.add(buildRange()); }
    else { let g; try { g = await this.loader.loadAsync(def.url); } catch (e) { console.error(e); throw new Error('הקובץ לא נמצא, פגום או לא GLB תקין'); } g.scene.scale.multiplyScalar(def.scale || 1); root.add(g.scene); }
    root.updateMatrixWorld(true);
    let tris = 0; const marks = { a: [], b: [], flags: {} };
    root.traverse(o => {
      const m = /^(spawn_([ab])|flag_([abc]))/i.exec(o.name);
      if (m) { const p = o.getWorldPosition(new THREE.Vector3()); if (m[2]) marks[m[2].toLowerCase()].push(p); else marks.flags[m[3].toLowerCase()] = p; }
      if (o.isMesh) { o.receiveShadow = true; if (!def.builtin) for (const q of [o.material].flat()) if (!q.isMeshBasicMaterial) lit(q, 'scene'); tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; }
    });
    const bounds = new THREE.Box3().setFromObject(root);
    if (!tris || bounds.isEmpty()) throw new Error('לא נמצאה גאומטריה בקובץ');
    const solid = new Solid(root);
    // Commit only after everything succeeded, so a bad file leaves the current map in place.
    if (this.map) { this.scene.remove(this.map); this.map.traverse(o => { if (o.isMesh) { o.geometry.dispose(); [o.material].flat().forEach(m => { m.map?.dispose(); m.dispose(); }); } }); this.map.userData.looks?.full.dispose(); this.map.userData.looks?.lite.dispose(); }
    root.traverse(o => { o.matrixAutoUpdate = false; });
    if (def.builtin) { const d = new THREE.Mesh(root.children[0].children[0].geometry, depthOnly); d.name = 'depth'; d.renderOrder = -2; d.matrixAutoUpdate = false; const mesh = root.children[0].children[0]; mesh.renderOrder = 1; root.add(d); root.userData.looks = { mesh, full: mesh.material, lite: mapMaterial(true) }; } // depth first, people next, and only then the walls that are really seen
    this.map = root; this.solid = this.octree = solid; this.bounds = bounds; this.scene.add(root); this.dress();
    this.opaque = true; root.traverse(o => { for (const m of [o.material ?? []].flat()) if (m.transparent || m.alphaTest > 0 || m.alphaMap) this.opaque = false; }); // people behind a fence or a leaf are still seen
    const size = bounds.getSize(new THREE.Vector3()), c = bounds.getCenter(new THREE.Vector3()), r = Math.hypot(size.x, size.z) / 2;
    this.scene.fog = new THREE.Fog(HAZE, 6, r * 4.5 + 40);
    this.camera.far = r * 5 + 100; this.camera.updateProjectionMatrix();
    bakeSun(this.renderer, root, bounds, settings.quality === 'low' ? 2048 : 4096); bakeAir(this.renderer, root, bounds);
    this.nav = new Nav(this); this.findSpots(marks); this.shootMinimap();
    this.info = { tris: Math.round(tris), size: size.toArray().map(n => +n.toFixed(1)), marked: marks.a.length > 0 && marks.b.length > 0 };
    return this.info;
  }
  capsule(p) { return new Capsule(new THREE.Vector3(p.x, p.y + .37, p.z), new THREE.Vector3(p.x, p.y + 1.45, p.z), .35); }
  ray(o, d, max = 1e3) { return this.solid.ray(o, d, max); }
  clear(a, b) { return this.solid.clear(a, b); }
  // Is a person standing at `at` (feet) completely behind walls? Sixteen places on and around him, half of them in every call: whoever steps out appears at once, and nobody is drawn for nothing.
  hidden(at, yaw, turn) {
    const { solid, camera: { position: e } } = this, dx = at.x - e.x, dz = at.z - e.z, l = Math.hypot(dx, dz); if (l < 1.5) return false; const rx = dz / l, rz = -dx / l;
    const open = (x, y, z) => { const a = x - e.x, b = y - e.y, c = z - e.z, d = Math.hypot(a, b, c); return solid.hit(e.x, e.y, e.z, a / d, b / d, c / d, d - .05, true) < 0; };
    if (open(at.x, at.y + 1.3, at.z) || open(at.x - Math.sin(yaw) * .7, at.y + 1.35, at.z - Math.cos(yaw) * .7)) return false;
    for (let i = turn & 1; i < 16; i += 2) { const s = ((i * 5 % 16 & 3) - 1.5) * .36, h = .2 + (i >> 2) * .5; if (open(at.x + rx * s, at.y + h, at.z + rz * s)) return false; } return true;
  }
  // Walkable spots for bots/spawns when the map has no spawn_a / spawn_b / flag_* nodes.
  findSpots(marks) {
    const { min, max } = this.bounds, spots = [];
    for (let i = 0; i < 1200 && spots.length < 160; i++) {
      const o = new THREE.Vector3(THREE.MathUtils.lerp(min.x, max.x, Math.random()), max.y + 1, THREE.MathUtils.lerp(min.z, max.z, Math.random()));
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
    const ys = ids.map(i => nav.y[i]).sort((a, b) => a - b), high = ids.filter(i => nav.y[i] > ys[ys.length >> 1] + 2), pick = a => nav.pos(a[Math.floor(Math.random() * a.length)]).add(new THREE.Vector3(0, .03, 0));
    this.spots = ids.length < 40 ? low : Array.from({ length: 240 }, (_, i) => pick(i % 5 === 0 && high.length > 30 ? high : ids));
    this.spawns = { a: marks.a.length ? marks.a : low.slice(0, n), b: marks.b.length ? marks.b : low.slice(-n) };
    const near = t => { const x = THREE.MathUtils.lerp(min[ax], max[ax], t), o = ax === 'x' ? 'z' : 'x', m = (min[o] + max[o]) / 2; return low.reduce((q, p) => Math.hypot(p[ax] - x, p[o] - m) < Math.hypot(q[ax] - x, q[o] - m) ? p : q); };
    this.flags = { a: marks.flags.a ?? near(.25), b: marks.flags.b ?? near(.5), c: marks.flags.c ?? near(.75) };
  }
  shootMinimap() {
    const { min, max } = this.bounds, w = max.x - min.x, h = max.z - min.z, k = 1024 / Math.max(w, h), y = max.y + 5;
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, .1, max.y - min.y + 10);
    cam.position.set((min.x + max.x) / 2, y, (min.z + max.z) / 2); cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z);
    const cv = document.createElement('canvas'); cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
    const { near, far } = this.scene.fog; this.scene.fog.near = 1e6; this.scene.fog.far = 2e6; this.sky.visible = this.motes.visible = false;
    this.renderer.setPixelRatio(1); this.renderer.setSize(cv.width, cv.height, false); this.renderer.render(this.scene, cam);
    cv.getContext('2d').drawImage(this.canvas, 0, 0, cv.width, cv.height);
    Object.assign(this.scene.fog, { near, far }); this.sky.visible = this.motes.visible = true; this.resize();
    this.minimap = { image: cv, minX: min.x, minZ: min.z, scale: k };
  }
  flyover(t) {
    const c = this.bounds.getCenter(new THREE.Vector3()), s = this.bounds.getSize(new THREE.Vector3()), r = Math.max(s.x, s.z) * .5, a = t * .035 + 2.4;
    this.camera.position.set(c.x + Math.cos(a) * r, this.bounds.min.y + r * .55 + 2, c.z + Math.sin(a) * r);
    this.camera.lookAt(c.x, this.bounds.min.y, c.z);
  }
  render() {
    const every = this.step[1], moving = every > 0 && settings.quality !== 'low' && this.people.length > 0; this.moving.on(moving); if (moving && this.beat++ % Math.max(every, this.thrift ? 2 : 1) === 0) { this.moving.aim(this.camera); this.renderer.shadowMap.needsUpdate = true; }
    this.motes.material.uniforms.t.value = performance.now() / 1000; this.renderer.render(this.scene, this.camera);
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
