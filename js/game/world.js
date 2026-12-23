// Rendering, map loading, collision and the automatic minimap.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Octree } from 'three/addons/math/Octree.js';
import { Capsule } from 'three/addons/math/Capsule.js';
import { settings } from '../core/settings.js';
import { HAZE, U, bakeAir, lit, makeSky } from './light.js';
import { buildRange } from './range.js';
import { Nav } from './nav.js';

const DOWN = new THREE.Vector3(0, -1, 0);
export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // render() decides when
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.3;
    // The bodies that throw shadows (soldier.js) are drawn only into the shadow picture, never into the view
    const shadows = this.renderer.shadowMap, draw = shadows.render.bind(shadows); shadows.render = (lights, scene, camera) => { if (!shadows.needsUpdate) return; const show = v => scene.traverse(o => { if (o.name === 'mesh_shadow') o.visible = v; }); show(true); draw(lights, scene, camera); show(false); };
    this.scene = new THREE.Scene();
    this.scene.background = HAZE;
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, .04, 600);
    this.camera.rotation.order = 'YXZ';
    this.sun = new THREE.DirectionalLight(0xffdcae, 3.6);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -.0006; this.sun.shadow.normalBias = .04;
    this.scene.add(this.camera, this.sun, this.sun.target, new THREE.HemisphereLight(0xcfe4ee, 0x6d685e, 1.7));
    U.uSunDir.value.set(-.7, 1.1, .5).normalize(); this.sky = makeSky(U.uSunDir.value); this.motes = motes(); this.scene.add(this.sky, this.motes);
    this.map = null; this.octree = null; this.bounds = new THREE.Box3();
    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const q = { low: .7, mid: 1, high: Math.min(devicePixelRatio, 1.75) }[settings.quality] * (this.sharp ?? 1);
    this.renderer.setPixelRatio(q); this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
  }
  // Keeps the game smooth on slow computers: when frames come late the picture is drawn a little less sharp, and sharp again when there is time.
  adapt(ms) {
    if (ms > 250) return; const a = this.pace ??= { n: 0, sum: 0, hold: 0, wait: 8, last: 0, drops: 0 }; a.n++; a.sum += ms; if (a.n < 45) return; const mean = a.sum / a.n, now = performance.now() / 1000; a.n = a.sum = 0; this.sharp ??= 1; let to = this.sharp;
    if (mean > 19.5 && now > a.hold) {
      if (a.drops >= 2 && mean > a.first * .93) { to = 1; a.drops = 0; a.hold = now + 60; } // the picture is not what slows it down (a 30 Hz screen, a busy processor)
      else if (to > .6) { if (!a.drops) a.first = mean; a.drops++; to = Math.max(.6, to - (mean > 26 ? .16 : .08)); if (now - a.up < 6) a.wait = Math.min(120, a.wait * 2); a.last = now; }
    } else if (mean < 17.6) { a.drops = 0; if (to < 1 && now - a.last > a.wait) { to = Math.min(1, to + .08); a.up = a.last = now; } }
    if (to !== this.sharp) { this.sharp = to; this.resize(); }
  }
  // def: { builtin:true } or { url, scale }
  async load(def) {
    const root = new THREE.Group();
    if (def.builtin) root.add(buildRange());
    else { let g; try { g = await this.loader.loadAsync(def.url); } catch (e) { console.error(e); throw new Error('הקובץ לא נמצא, פגום או לא GLB תקין'); } g.scene.scale.multiplyScalar(def.scale || 1); root.add(g.scene); }
    root.updateMatrixWorld(true);
    let tris = 0; const marks = { a: [], b: [], flags: {} };
    root.traverse(o => {
      const m = /^(spawn_([ab])|flag_([abc]))/i.exec(o.name);
      if (m) { const p = o.getWorldPosition(new THREE.Vector3()); if (m[2]) marks[m[2].toLowerCase()].push(p); else marks.flags[m[3].toLowerCase()] = p; }
      if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (!def.builtin) for (const q of [o.material].flat()) if (!q.isMeshBasicMaterial) lit(q, 'scene'); tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; }
    });
    const bounds = new THREE.Box3().setFromObject(root);
    if (!tris || bounds.isEmpty()) throw new Error('לא נמצאה גאומטריה בקובץ');
    const octree = new Octree(); octree.fromGraphNode(root);
    // Commit only after everything succeeded, so a bad file leaves the current map in place.
    if (this.map) { this.scene.remove(this.map); this.map.traverse(o => { if (o.isMesh) { o.geometry.dispose(); [o.material].flat().forEach(m => { m.map?.dispose(); m.dispose(); }); } }); }
    root.traverse(o => { o.matrixAutoUpdate = false; });
    this.map = root; this.octree = octree; this.bounds = bounds; this.scene.add(root);
    const size = bounds.getSize(new THREE.Vector3()), c = bounds.getCenter(new THREE.Vector3()), r = Math.hypot(size.x, size.z) / 2;
    this.scene.fog = new THREE.Fog(HAZE, 6, r * 4.5 + 40);
    this.camera.far = r * 5 + 100; this.camera.updateProjectionMatrix();
    this.sun.position.set(c.x - r * .7, bounds.max.y + r * 1.1, c.z + r * .5); this.sun.target.position.copy(c);
    const s = this.sun.shadow.camera; s.left = s.bottom = -r * 1.1; s.right = s.top = r * 1.1; s.near = 1; s.far = r * 4 + size.y * 2; s.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true; bakeAir(this.renderer, root, bounds);
    this.nav = new Nav(this); this.findSpots(marks); this.shootMinimap();
    this.info = { tris: Math.round(tris), size: size.toArray().map(n => +n.toFixed(1)), marked: marks.a.length > 0 && marks.b.length > 0 };
    return this.info;
  }
  capsule(p) { return new Capsule(new THREE.Vector3(p.x, p.y + .37, p.z), new THREE.Vector3(p.x, p.y + 1.45, p.z), .35); }
  ray(o, d, max = 1e3) { const h = this.octree.rayIntersect(new THREE.Ray(o, d)); return h && h.distance < max ? h : null; }
  clear(a, b) { const d = b.clone().sub(a), l = d.length(); return !this.ray(a, d.normalize(), l - .05); }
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
    const fog = this.scene.fog; this.scene.fog = null; this.sky.visible = this.motes.visible = false;
    this.renderer.setPixelRatio(1); this.renderer.setSize(cv.width, cv.height, false); this.renderer.render(this.scene, cam);
    cv.getContext('2d').drawImage(this.canvas, 0, 0, cv.width, cv.height);
    this.scene.fog = fog; this.sky.visible = this.motes.visible = true; this.resize();
    this.minimap = { image: cv, minX: min.x, minZ: min.z, scale: k };
  }
  flyover(t) {
    const c = this.bounds.getCenter(new THREE.Vector3()), s = this.bounds.getSize(new THREE.Vector3()), r = Math.max(s.x, s.z) * .5, a = t * .035 + 2.4;
    this.camera.position.set(c.x + Math.cos(a) * r, this.bounds.min.y + r * .55 + 2, c.z + Math.sin(a) * r);
    this.camera.lookAt(c.x, this.bounds.min.y, c.z);
  }
  render() {
    // Moving shadows: every second frame, and on the lowest quality only those of the map
    this.frame = (this.frame ?? 0) + 1; if (settings.quality !== 'low' && this.frame % (settings.quality === 'high' ? 1 : 2) === 0) this.renderer.shadowMap.needsUpdate = true;
    this.motes.material.uniforms.t.value = performance.now() / 1000; this.renderer.render(this.scene, this.camera); }
}
// Dust in the air around the camera, moved by the shader alone
function motes(n = 160) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, () => Math.random() * 14), 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: 'uniform float t; varying float a; void main() { vec3 p = position + vec3(t * .22, sin(t * .3 + position.x) * .25 - t * .03, t * .1); p = mod(p - cameraPosition, 14.) - 7.; vec4 v = viewMatrix * vec4(cameraPosition + p, 1.); float d = -v.z; a = smoothstep(7., 4., length(p)) * smoothstep(.4, 1.4, d) * .3; gl_Position = projectionMatrix * v; gl_PointSize = clamp(9. / max(d, .1), 1., 5.); }',
    fragmentShader: 'varying float a; void main() { float r = length(gl_PointCoord - .5); gl_FragColor = vec4(1., .95, .84, a * smoothstep(.5, .1, r)); }' }));
  m.frustumCulled = false; m.renderOrder = 10; return m;
}
