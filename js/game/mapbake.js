// Turns any map into a light package that the game opens fast (mappack.js): done once per map, in the browser, by prepare.html or when somebody drops files on the maps screen.
// Thousands of objects become a few hundred pieces of about 32 metres, each drawn at once; hundreds of pictures become a few layered ones; far pieces get a simple shape;
// walls, floors and the bots' paths are worked out here, so a player's computer does not have to.
import * as THREE from 'three';
import { picture } from './mapfiles.js';
import { Solid, arrange, TWO, SEE, SOFT } from './solid.js';
import { Nav } from '../sim/nav.js';
const LIB = 'https://cdn.jsdelivr.net/npm/meshoptimizer@0.22.0/', V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const FORMAT = 1, LIMIT = 1000; // metres: positions travel over the network within 655 m of the middle
let last = 0; const breathe = async () => { if (performance.now() - last < 40) return; await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); last = performance.now(); };
const SKYISH = /sky(?!light|scraper|bridge|walk|line)|backdrop|cube_?map|hdri/i, HELPER = /^(ucx|ubx|usp|ucp)_|collider|collision|trigger_|navmesh|occluder/i, PLANTS = /(^|[^a-z])(leaf|leaves|foliage|trees?|plants?|grass|bush|bushes|shrubs?|ivy|hedge|weeds?|flowers?|branch|branches|vegetation|ferns?|palms?)([^a-z]|$)/, WATER = /(^|[^a-z])(water|ocean|river|sea|lake)([^a-z]|$)/;
const words = name => (name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); // so that a street is not a tree

// --- the package: big files that hold many pieces, each found by [file, start, length]
class Writer {
  constructor(name, most) { this.name = name; this.most = most; this.files = []; this.now = []; this.size = 0; }
  put(bytes) { if (this.size && this.size + bytes.byteLength > this.most) this.cut(); const at = [this.name + this.files.length, this.size, bytes.byteLength]; this.now.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)); this.size += bytes.byteLength; const pad = -this.size & 3; if (pad) { this.now.push(new Uint8Array(pad)); this.size += pad; } return at; }
  cut() { this.files.push(new Blob(this.now)); this.now = []; this.size = 0; }
  end() { if (this.size) this.cut(); return this.files; }
}
const zip = b => new Response(b.stream().pipeThrough(new CompressionStream('gzip'))).blob();

// One piece of the map while it grows. 32 bytes per corner: place, picture place, direction + metal, tint + roughness, layers. Corners that are the same are kept once.
class Piece {
  constructor(key, set, two, kind) { Object.assign(this, { key, set, two, kind }); this.n = 0; this.i = 0; this.room(256); this.index = new Uint32Array(1024); this.table = new Int32Array(1024).fill(-1); }
  room(n) { const b = new ArrayBuffer(n * 32), old = this.f; this.f = new Float32Array(b); this.w = new Uint32Array(b); if (old) this.f.set(old); this.cap = n; }
  corner(x, y, z, u, v, nrm, tint, look) {
    if (this.n === this.cap) { this.room(this.cap * 2); this.table = new Int32Array(this.cap * 2).fill(-1); for (let q = 0; q < this.n; q++) this.seat(q); }
    const { f, w } = this, k = this.n * 8; f[k] = x + 0; f[k + 1] = y + 0; f[k + 2] = z + 0; f[k + 3] = u + 0; f[k + 4] = v + 0; w[k + 5] = nrm; w[k + 6] = tint; w[k + 7] = look; return this.seat(this.n);
  }
  seat(q) { const { w, table } = this, k = q * 8, m = table.length - 1; let h = 0; for (let a = 0; a < 8; a++) { h = Math.imul(h ^ w[k + a], 0x9e3779b1); h ^= h >>> 15; } h &= m;
    for (;;) { const o = table[h]; if (o < 0) { table[h] = q; if (q === this.n) this.n++; return q; } const j = o * 8; let same = true; for (let a = 0; a < 8 && same; a++) same = w[j + a] === w[k + a]; if (same) return o; h = h + 1 & m; } }
  tri(a, b, c) { if (a === b || b === c || a === c) return; if (this.i + 3 > this.index.length) { const o = this.index; this.index = new Uint32Array(o.length * 2); this.index.set(o); } this.index[this.i++] = a; this.index[this.i++] = b; this.index[this.i++] = c; }
}

// All the parts of the scene, each with its place in the world
function collect(root) {
  root.updateMatrixWorld(true); const parts = [], marks = { a: [], b: [], flags: {} }, plain = new Map(), dropped = { sky: 0, helpers: 0 }, lods = new Set(); root.traverse(o => { const m = /^(.*?)[_ -]?lod_?0$/i.exec(o.name); if (m) lods.add(m[1].toLowerCase()); });
  const flat = (a, n) => { if (!a) return null; if (plain.has(a)) return plain.get(a); let r = a.array; if (!(r instanceof Float32Array) || a.isInterleavedBufferAttribute || a.itemSize !== n) { r = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) r[i * n + k] = k < a.itemSize ? a.getComponent(i, k) : 1; } plain.set(a, r); return r; };
  // A mark may be an empty point or a small box. A box stands on the place it marks, and is not part of the map.
  const boxes = [], whole = new THREE.Box3().setFromObject(root).getSize(V()).length(); root.traverse(o => {
    const m = /^(spawn_([ab])|flag_([abc]))(?![a-z])/i.exec(o.name); if (!m || boxes.some(b => { for (let q = o.parent; q; q = q.parent) if (q === b) return true; })) return; const p = o.getWorldPosition(V()), box = new THREE.Box3().setFromObject(o);
    if (!box.isEmpty() && box.getSize(V()).length() < whole * .1) { box.getCenter(p).setY(box.min.y); boxes.push(o); } if (m[2]) marks[m[2].toLowerCase()].push(p); else marks.flags[m[3].toLowerCase()] = p;
  }); for (const o of boxes) o.removeFromParent();
  root.traverseVisible(o => {
    if (!o.isMesh || !o.geometry?.attributes.position) return; const g = o.geometry, mats = [o.material].flat(), names = o.name + ' ' + (o.parent?.name ?? ''); if (HELPER.test(o.name)) { dropped.helpers++; return; } if (SKYISH.test(names + ' ' + mats.map(m => m?.name).join(' '))) { dropped.sky++; return; }
    const lod = /^(.*?)[_ -]?lod_?([1-9])$/i.exec(o.name); if (lod && lods.has(lod[1].toLowerCase())) return;
    let pos = flat(g.attributes.position, 3); if (o.isSkinnedMesh || g.morphAttributes.position?.length) { pos = new Float32Array(g.attributes.position.count * 3); const p = V(); for (let i = 0; i < pos.length / 3; i++) o.getVertexPosition(i, p).toArray(pos, i * 3); }
    const ix = g.index?.array ?? null, count = ix ? ix.length : pos.length / 3, groups = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }], r = g.drawRange, one = matrix => { for (const q of groups) { const from = Math.max(q.start, r.start), to = Math.min(q.start + q.count, count, r.start + r.count), mat = mats[q.materialIndex ?? 0]; if (to - from >= 3 && mat && mat.visible !== false) parts.push({ name: o.name, pos, nor: o.isSkinnedMesh ? null : flat(g.attributes.normal, 3), uv: [flat(g.attributes.uv, 2), flat(g.attributes.uv1, 2)], col: mat.vertexColors ? flat(g.attributes.color, 4) : null, ix, from, to: to - (to - from) % 3, mat, matrix }); } };
    if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { const m = new THREE.Matrix4(); o.getMatrixAt(i, m); one(m.premultiply(o.matrixWorld)); } else one(o.matrixWorld);
  });
  return { parts, marks, dropped };
}
// The part of the world that matters. A ground plane of 6 km or a forgotten tree far away must not decide how big the map is.
function measure(parts, turn) {
  const p = V(), at = [[], [], []], boxes = []; let up = [0, 0, 0];
  for (const q of parts) {
    const m = turn ? new THREE.Matrix4().multiplyMatrices(turn, q.matrix) : q.matrix, box = q.box = new THREE.Box3(), n = (q.to - q.from) / 3, step = Math.max(1, Math.floor(n / 500)), e1 = V(), e2 = V(), t = [V(), V(), V()];
    for (let i = 0; i < n; i++) { const some = i % step === 0; for (let k = 0; k < 3; k++) { const j = q.ix ? q.ix[q.from + i * 3 + k] : q.from + i * 3 + k; t[k].fromArray(q.pos, j * 3).applyMatrix4(m); box.expandByPoint(t[k]); }
      if (some) { p.copy(t[0]).add(t[1]).add(t[2]).divideScalar(3); at[0].push(p.x); at[1].push(p.y); at[2].push(p.z); const c = e1.subVectors(t[1], t[0]).cross(e2.subVectors(t[2], t[0])), a = c.length() || 1; for (const [k, v] of [Math.abs(c.x), Math.abs(c.y), Math.abs(c.z)].entries()) if (v > a * .98) up[k] += Math.min(a * step, 1e9); } }
    boxes.push(box);
  }
  if (!at[0].length) throw new Error('לא נמצאה גאומטריה בקובץ'); const core = new THREE.Box3(), pct = (a, f) => a[Math.min(a.length - 1, Math.floor(a.length * f))]; ['x', 'y', 'z'].forEach((k, i) => { const s = Float64Array.from(at[i]).sort(); core.min[k] = pct(s, .004); core.max[k] = pct(s, .996); });
  const size = core.getSize(V()), mid = core.getCenter(V()), wide = Math.max(size.x, size.z, 1e-6), limits = core.clone(), flat = b => Math.max(b.max.x - b.min.x, b.max.z - b.min.z), tall = b => b.max.y - b.min.y;
  const giant = new Set(); parts.forEach((q, i) => { const b = boxes[i], far = Math.max(Math.abs((b.min.x + b.max.x) / 2 - mid.x) - size.x, Math.abs((b.min.z + b.max.z) / 2 - mid.z) - size.z); if (flat(b) > wide * 1.6 || far > 0) giant.add(q); else limits.union(b); });
  if (giant.size) { const m = wide * .04; limits.min.x = Math.min(limits.min.x, core.min.x - m); limits.max.x = Math.max(limits.max.x, core.max.x + m); limits.min.z = Math.min(limits.min.z, core.min.z - m); limits.max.z = Math.max(limits.max.z, core.max.z + m); }
  return { limits, giant, domes: [...giant].filter(q => tall(q.box) > wide * .8 && flat(q.box) > wide * 1.6), up };
}

// --- materials and pictures
function describe(m, images) {
  const key = t => t?.userData?.src && images.has(t.userData.src) ? t.userData.src : null, lum = c => c ? Math.max(c.r, c.g, c.b) : 0, glow = lum(m.emissive) * (m.emissiveIntensity ?? 1), phong = m.isMeshPhongMaterial || m.isMeshLambertMaterial; let map = m.map, color = (m.color ?? new THREE.Color(1, 1, 1)).clone(), emission = 0;
  if (glow > .15 && !(m.emissiveMap && map)) { emission = Math.min(1, glow); color = m.emissive.clone().multiplyScalar(1 / Math.max(lum(m.emissive), 1e-3)); if (m.emissiveMap) map = m.emissiveMap; }
  if (map && phong && lum(color) < .05) color.setRGB(1, 1, 1); // many exporters write black where they mean "only the picture"
  const shine = m.roughness ?? (m.shininess != null && m.isMeshPhongMaterial ? clamp(Math.sqrt(2 / (m.shininess + 2)) * 1.3, .45, 1) : .9);
  return { name: m.name, map: key(map), alpha: key(m.alphaMap), normal: key(m.normalMap), bump: key(m.normalMap) ? null : key(m.bumpMap), rough: key(m.roughnessMap), channel: map?.channel ?? 0, uv: map ?? m.normalMap ?? null, flip: (map ?? m.normalMap)?.flipY ?? false, two: m.side === THREE.DoubleSide, turned: m.side === THREE.BackSide, color, opacity: m.transmission > .3 ? .28 : m.opacity ?? 1, see: m.transparent || m.transmission > .3, test: m.alphaTest > 0, strict: !phong && !m.isMeshBasicMaterial, metal: clamp(m.metalness ?? 0, 0, 1), roughness: clamp(shine, .06, 1), emission, area: 0, texels: 0, soft: PLANTS.test(words(m.name)), water: WATER.test(words(m.name)) };
}
const paper = (w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; return [c, x]; };
const pixels = (b, S) => { const [, x] = paper(S, S); x.drawImage(b, 0, 0, S, S); return x.getImageData(0, 0, S, S); };
const webp = (c, q) => c.convertToBlob({ type: 'image/webp', quality: q });

export async function bake({ root, images, missing = [], notes = [] }, { id = 'map', name = 'מפה', scale = 0, up = 0, renderer, say = () => {}, sharp = 230 } = {}) {
  const [{ MeshoptEncoder: E }, { MeshoptSimplifier: S }] = await Promise.all([import(LIB + 'meshopt_encoder.module.js'), import(LIB + 'meshopt_simplifier.module.js')]); await Promise.all([E.ready, S.ready]); const began = performance.now(), times = {}, clock = k => { times[k] = Math.round(performance.now() - began); }, warn = [...notes];
  say('מודד את המפה', .02); await breathe(); const { parts, marks, dropped } = collect(root); if (!parts.length) throw new Error('לא נמצאה גאומטריה בקובץ');
  let turn = up === 'z' ? new THREE.Matrix4().makeRotationX(-Math.PI / 2) : null, m = measure(parts, turn);
  if (!up) { const s = m.limits.getSize(V()), a = m.up; if (a[2] > a[1] * 2.5 && s.y > s.z * 1.6 && s.x > s.z * 1.6) { turn = new THREE.Matrix4().makeRotationX(-Math.PI / 2); m = measure(parts, turn); warn.push('המפה הייתה שכובה על הצד, והיא הועמדה'); } }
  const size0 = m.limits.getSize(V()), wide0 = Math.max(size0.x, size0.z); let k = scale; if (!k) { k = wide0 > 3000 && wide0 < 300000 ? .01 : wide0 < 6 && wide0 > .15 ? 100 : 1; if (k !== 1) warn.push(`קנה המידה שונה אוטומטית פי ${k}`); }
  const limits = m.limits, mid = limits.getCenter(V()); if (Math.max(size0.x, size0.z) * k > LIMIT) { const h = LIMIT / 2 / k; limits.min.x = Math.max(limits.min.x, mid.x - h); limits.max.x = Math.min(limits.max.x, mid.x + h); limits.min.z = Math.max(limits.min.z, mid.z - h); limits.max.z = Math.min(limits.max.z, mid.z + h); warn.push(`המפה גדולה מ־${LIMIT} מטר, ונלקח החלק האמצעי`); }
  const place = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -limits.min.y, -mid.z)); if (turn) place.multiply(turn);
  const box = new THREE.Box3(limits.min.clone().sub(V(mid.x, limits.min.y, mid.z)).multiplyScalar(k), limits.max.clone().sub(V(mid.x, limits.min.y, mid.z)).multiplyScalar(k)), size = box.getSize(V()), giants = m.giant, domes = new Set(m.domes); dropped.sky += domes.size; const list = parts.filter(q => !domes.has(q));

  // Which materials are used, over how much wall, and how many metres one picture covers
  const looks = new Map(); let total = 0; const M = new THREE.Matrix4(), N = new THREE.Matrix3(), a = V(), b = V(), c = V();
  for (const q of list) { let l = looks.get(q.mat); if (!l) looks.set(q.mat, l = describe(q.mat, images)); q.look = l; if (PLANTS.test(words(q.name))) l.soft = true; const n = (q.to - q.from) / 3, step = Math.max(1, Math.floor(n / 400)), uv = q.uv[l.channel] ?? q.uv[0]; total += n; q.M = M.multiplyMatrices(place, q.matrix).clone(); if (giants.has(q)) { l.area += 1e4; continue; }
    for (let i = 0; i < n; i += step) { const j = [0, 1, 2].map(e => q.ix ? q.ix[q.from + i * 3 + e] : q.from + i * 3 + e); a.fromArray(q.pos, j[0] * 3).applyMatrix4(q.M); b.fromArray(q.pos, j[1] * 3).applyMatrix4(q.M).sub(a); c.fromArray(q.pos, j[2] * 3).applyMatrix4(q.M).sub(a); const s = b.cross(c).length() / 2 * step; l.area += s; if (uv) { const [x, y, z] = j; l.texels += Math.abs((uv[y * 2] - uv[x * 2]) * (uv[z * 2 + 1] - uv[x * 2 + 1]) - (uv[z * 2] - uv[x * 2]) * (uv[y * 2 + 1] - uv[x * 2 + 1])) / 2 * step * (l.uv ? Math.abs(l.uv.repeat.x * l.uv.repeat.y) : 1); } } await breathe(); }
  clock('measure');

  // Pictures: every one is opened once, brought to a size that fits what it covers, and written again
  const tex = new Writer('tex-', 4e6), sheets = new Map(), all = [...looks.values()]; for (const l of all) l.metres = l.texels > 1e-6 ? Math.sqrt(l.area / l.texels) : 4;
  const want = new Map(); for (const l of all) { if (!l.map && !l.alpha && !l.normal && !l.bump && !l.rough) continue; const key = [l.map, l.alpha].join('|') + '#' + [l.normal, l.bump, l.rough].join('|'), w = want.get(key) ?? { looks: [], area: 0, metres: 0 }; w.looks.push(l); w.area += l.area; w.metres = Math.max(w.metres, l.metres); want.set(key, w); }
  const cost = s => s * s * 1.5 / 1048576, jobs = [...want.values()].sort((x, y) => y.area - x.area); let spent = 0, big = 0; for (const j of jobs) { j.S = j.metres > 7 && big < 24 ? 2048 : j.metres > 1.1 ? 1024 : 512; if (j.S === 2048) big++; spent += cost(j.S); } for (const j of [...jobs].reverse()) { if (spent <= sharp) break; while (j.S > 512 && spent > sharp) { spent -= cost(j.S) - cost(j.S / 2); j.S /= 2; } }
  const cache = new Map(), open = async key => { if (!key) return null; if (cache.has(key)) return cache.get(key); let p = null; try { p = await picture(images.get(key), renderer); } catch (e) { console.warn('picture', key, e); missing.push(images.get(key).name + ' (לא נפתח)'); } cache.set(key, p); return p; }; let done = 0;
  const work = async j => {
    const l = j.looks[0], map = await open(l.map), alpha = await open(l.alpha), normal = await open(l.normal), bump = await open(l.bump), rough = await open(l.rough), most = Math.max(...[map, alpha, normal, bump].filter(Boolean).map(p => Math.max(p.width, p.height)), 1); let s = j.S; while (s > 512 && s / 2 >= most * .75) s /= 2; j.S = s;
    let cover = 1, half = 0; if (alpha || map) { const d = pixels(alpha ?? map, 128).data; let on = 0, part = 0; for (let i = 0; i < d.length; i += 4) { const v = alpha ? d[i + 1] : d[i + 3]; if (v > 200) on++; else if (v > 40) part++; } cover = on / 16384; half = part / 16384; }
    for (const q of j.looks) { const holes = cover < (q.strict ? .998 : .95); q.kind = q.opacity < .97 && (q.see || !q.strict) ? 'glass' : q.test && holes ? 'mask' : (q.see || !q.strict) && holes ? (half > .3 ? 'glass' : 'mask') : 'solid'; } const see = j.looks.some(q => q.kind !== 'solid');
    if (map || (see && alpha)) { // colour; where one can see through, a second picture under it says where
      const [sheet, x] = paper(s, see ? s * 2 : s); if (map) x.drawImage(map, 0, 0, s, s); else { x.fillStyle = '#fff'; x.fillRect(0, 0, s, s); }
      if (see) { const im = x.getImageData(0, 0, s, s), d = im.data, h = alpha && pixels(alpha, s).data, low = x.createImageData(s, s), o = low.data; let r = 0, g = 0, e = 0, n = 0; for (let i = 0; i < d.length; i += 64) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; e += d[i + 2]; n++; } r /= n || 1; g /= n || 1; e /= n || 1; for (let i = 0; i < d.length; i += 4) { const v = h ? h[i + 1] : d[i + 3]; o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255; if (d[i + 3] < 24) { d[i] = r; d[i + 1] = g; d[i + 2] = e; } d[i + 3] = 255; } x.putImageData(im, 0, 0); x.putImageData(low, 0, s); }
      else { x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#000'; x.fillRect(0, 0, s, s); }
      j.color = await webp(sheet, .84);
    }
    if (normal || bump || rough) { // relief: across, up and roughness as three grey pictures, so the compression does not smear them
      const h = s / 2, [sheet, x] = paper(h, h * 3), im = x.createImageData(h, h * 3), o = im.data; o.fill(255); let n = normal && pixels(normal, h).data, high = bump && pixels(bump, h).data; const r = rough && pixels(rough, h).data; if (high) { let blue = 0; for (let i = 0; i < high.length; i += 64) blue += high[i + 2] - high[i]; if (blue / (high.length / 64) > 40) { n = high; high = null; } }
      for (let y = 0; y < h; y++) for (let q = 0; q < h; q++) { const i = (y * h + q) * 4, i2 = i + h * h * 4, i3 = i2 + h * h * 4; let X = 128, Y = 128; if (n) { X = n[i]; Y = n[i + 1]; } else if (high) { const f = (u, v) => high[((v + h) % h * h + (u + h) % h) * 4 + 1]; X = clamp(128 + (f(q - 1, y) - f(q + 1, y)) * .9, 0, 255); Y = clamp(128 - (f(q, y - 1) - f(q, y + 1)) * .9, 0, 255); } o[i] = o[i + 1] = o[i + 2] = X; o[i2] = o[i2 + 1] = o[i2 + 2] = Y; o[i3] = o[i3 + 1] = o[i3 + 2] = r ? r[i + 1] : 255; }
      x.putImageData(im, 0, 0); j.relief = await webp(sheet, .88);
    }
    for (const q of [l.map, l.alpha, l.normal, l.bump, l.rough]) if (q && !jobs.some(o => o !== j && !o.done && [o.looks[0].map, o.looks[0].alpha, o.looks[0].normal, o.looks[0].bump, o.looks[0].rough].includes(q))) { cache.get(q)?.close(); cache.delete(q); } j.done = true; say(`מכין תמונות: ${++done} מתוך ${jobs.length}`, .05 + .4 * done / jobs.length); await breathe();
  };
  for (const j of jobs) await work(j);
  for (const l of all) if (!l.kind) l.kind = l.opacity < .97 && l.see ? 'glass' : 'solid';
  // Layers: one stack of pictures for each size, and separate stacks where one can see through
  const sets = [], setOf = (S, see) => { let i = sets.findIndex(q => q.size === S && q.see === see); if (i < 0) i = sets.push({ size: S, see, color: [], relief: [] }) - 1; return i; };
  for (const j of jobs) { const [cb, rb] = await Promise.all([j.color, j.relief].map(async q => q && new Uint8Array(await q.arrayBuffer()))), cr = cb && tex.put(cb), rr = rb && tex.put(rb); for (const see of [false, true]) { const some = j.looks.filter(l => (l.kind !== 'solid') === see); if (!some.length) continue; const s = setOf(j.S, see), q = sets[s]; q.color.push(cr ? [...cr, j.looks.some(l => l.kind !== 'solid') ? 1 : 0] : null); const layer = q.color.length - 1; let relief = 65535; if (rr) { q.relief.push(rr); relief = q.relief.length - 1; } for (const l of some) Object.assign(l, { set: s, layer, relief }); } }
  for (const l of all) if (l.set === undefined) { const see = l.kind !== 'solid', i = sets.findIndex(q => q.see === see), s = i < 0 ? setOf(512, see) : i; let layer = sets[s].color.indexOf(null); if (layer < 0) layer = sets[s].color.push(null) - 1; Object.assign(l, { set: s, layer, relief: 65535 }); }
  clock('pictures');

  // The pieces
  const cell = clamp(Math.max(size.x, size.z) / 10, 24, 64), across = Math.ceil(size.x / cell) + 1, pieces = new Map(), sq = Math.sqrt, uvm = new THREE.Matrix3(), word = new Uint32Array(1), by = new Int8Array(word.buffer), bu = new Uint8Array(word.buffer); let kept = 0, seen = 0;
  for (const q of list) {
    const l = q.look, uv = q.uv[l.channel] ?? q.uv[0], nv = q.pos.length / 3; let lo = nv, hi = 0; if (q.ix) for (let i = q.from; i < q.to; i++) { const j = q.ix[i]; if (j < lo) lo = j; if (j > hi) hi = j; } else { lo = q.from; hi = q.to - 1; } const n = hi - lo + 1, P = new Float32Array(n * 3), T = new Float32Array(n * 2), D = new Uint32Array(n), C = new Uint32Array(n), e = q.M.elements, back = q.M.determinant() < 0 !== l.turned; N.getNormalMatrix(q.M); const ne = N.elements;
    if (l.uv) { l.uv.updateMatrix(); uvm.copy(l.uv.matrix); } else uvm.identity(); const te = uvm.elements, mw = l.kind === 'glass' ? l.opacity * 127 : l.emission > 0 ? -l.emission * 127 : l.metal * 127, rg = Math.round(l.roughness * 255), tint = (r, g, b) => { bu[0] = sq(clamp(r, 0, 1)) * 255 + .5; bu[1] = sq(clamp(g, 0, 1)) * 255 + .5; bu[2] = sq(clamp(b, 0, 1)) * 255 + .5; bu[3] = rg; return word[0]; }, same = tint(l.color.r, l.color.g, l.color.b);
    for (let i = 0; i < n; i++) { const j = (lo + i) * 3, x = q.pos[j], y = q.pos[j + 1], z = q.pos[j + 2]; P[i * 3] = Math.round((e[0] * x + e[4] * y + e[8] * z + e[12]) * 2048) / 2048; P[i * 3 + 1] = Math.round((e[1] * x + e[5] * y + e[9] * z + e[13]) * 2048) / 2048; P[i * 3 + 2] = Math.round((e[2] * x + e[6] * y + e[10] * z + e[14]) * 2048) / 2048;
      if (uv) { const u = uv[(lo + i) * 2], v = uv[(lo + i) * 2 + 1]; T[i * 2] = te[0] * u + te[3] * v + te[6]; const w = te[1] * u + te[4] * v + te[7]; T[i * 2 + 1] = l.flip ? 1 - w : w; }
      if (q.nor) { const a = q.nor[j], b = q.nor[j + 1], c = q.nor[j + 2], X = ne[0] * a + ne[3] * b + ne[6] * c, Y = ne[1] * a + ne[4] * b + ne[7] * c, Z = ne[2] * a + ne[5] * b + ne[8] * c, L = (l.turned ? -127 : 127) / (Math.hypot(X, Y, Z) || 1); by[0] = Math.round(X * L); by[1] = Math.round(Y * L); by[2] = Math.round(Z * L); by[3] = mw; D[i] = word[0]; }
      C[i] = q.col ? tint(l.color.r * q.col[(lo + i) * 4], l.color.g * q.col[(lo + i) * 4 + 1], l.color.b * q.col[(lo + i) * 4 + 2]) : same; }
    const look = (l.layer | l.relief << 16) >>> 0, shift = new Map(), x0 = box.min.x, z0 = box.min.z, cut = giants.has(q);
    const face = (ax, ay, az, bx, by_, bz, cx, cy, cz) => { const ux = bx - ax, uy = by_ - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az; let X = uy * vz - uz * vy, Y = uz * vx - ux * vz, Z = ux * vy - uy * vx; const L = 127 / (Math.hypot(X, Y, Z) || 1); by[0] = Math.round(X * L); by[1] = Math.round(Y * L); by[2] = Math.round(Z * L); by[3] = mw; return word[0]; };
    const give = (pt, ut, d, t) => { // one triangle: three places, three picture places, three directions, three tints
      const mx = (pt[0] + pt[3] + pt[6]) / 3, mz = (pt[2] + pt[5] + pt[8]) / 3, ci = Math.floor((mx - x0) / cell), cj = Math.floor((mz - z0) / cell), key = (cj * across + ci) * 64 + l.set * 8 + (l.kind === 'solid' ? 0 : l.kind === 'mask' ? 2 : 4) + (l.two ? 1 : 0); let p = pieces.get(key); if (!p) pieces.set(key, p = new Piece(key, l.set, l.two, l.kind)); (p.soft ??= []); let s = shift.get(key); if (!s) shift.set(key, s = [Math.floor(Math.min(ut[0], ut[2], ut[4])), Math.floor(Math.min(ut[1], ut[3], ut[5]))]);
      const i = []; for (let v = 0; v < 3; v++) i.push(p.corner(pt[v * 3], pt[v * 3 + 1], pt[v * 3 + 2], Math.round((ut[v * 2] - s[0]) * 8192) / 8192, Math.round((ut[v * 2 + 1] - s[1]) * 8192) / 8192, d[v], t[v], look)); const was = p.i; p.tri(i[0], i[1], i[2]); if (p.i > was) { p.soft.push(l.water ? 2 : l.soft ? 1 : 0); kept++; } };
    const pt = new Float64Array(9), ut = new Float64Array(6), d = [0, 0, 0], t = [0, 0, 0];
    for (let i = q.from; i < q.to; i += 3) {
      const j = [0, 1, 2].map(v => (q.ix ? q.ix[i + v] : i + v) - lo); if (back) { const s = j[1]; j[1] = j[2]; j[2] = s; } let out = false; for (let v = 0; v < 3; v++) { const g = j[v]; pt[v * 3] = P[g * 3]; pt[v * 3 + 1] = P[g * 3 + 1]; pt[v * 3 + 2] = P[g * 3 + 2]; ut[v * 2] = T[g * 2]; ut[v * 2 + 1] = T[g * 2 + 1]; d[v] = D[g]; t[v] = C[g]; if (pt[v * 3] < box.min.x - .01 || pt[v * 3] > box.max.x + .01 || pt[v * 3 + 2] < box.min.z - .01 || pt[v * 3 + 2] > box.max.z + .01) out = true; }
      if (!q.nor) d[0] = d[1] = d[2] = face(...pt); if (!out) give(pt, ut, d, t); else { // cut off what lies outside
        let poly = [0, 1, 2].map(v => [pt[v * 3], pt[v * 3 + 1], pt[v * 3 + 2], ut[v * 2], ut[v * 2 + 1]]); for (const [ax, at, s] of [[0, box.min.x, 1], [0, box.max.x, -1], [2, box.min.z, 1], [2, box.max.z, -1]]) { const o = []; for (let v = 0; v < poly.length; v++) { const a = poly[v], b = poly[(v + 1) % poly.length], da = (a[ax] - at) * s, db = (b[ax] - at) * s; if (da >= 0) o.push(a); if (da >= 0 !== db >= 0) { const f = da / (da - db); o.push(a.map((w, z) => w + (b[z] - w) * f)); } } poly = o; if (poly.length < 3) break; }
        for (let v = 2; v < poly.length; v++) { const f = [poly[0], poly[v - 1], poly[v]]; give(f.flatMap(w => w.slice(0, 3)), f.flatMap(w => w.slice(3)), [d[0], d[0], d[0]], t); } }
      if (!(++seen & 1023)) { say(`בונה את המפה: ${Math.round(seen / total * 100)}%`, .45 + .2 * seen / total); await breathe(); }
    }
  }
  root.traverse(o => { o.geometry?.dispose(); }); parts.length = list.length = 0; clock('pieces');

  // Order that suits the screen card, a simple shape for far away, and the walls for bullets and bodies
  const geo = new Writer('geo-', 8e6), chunks = [], tight = new THREE.Box3(), sv = [], st = [], sf = []; let corners = 0, sn = 0; let turnNo = 0, farTris = 0;
  for (const p of [...pieces.values()].sort((x, y) => x.key - y.key)) {
    pieces.delete(p.key); if (!p.i) continue; const index = p.index.slice(0, p.i), pos = p.f.subarray(0, p.n * 8), scale = S.getScale(pos, 8), own = new Uint32Array(p.n), seat = new Map();
    for (let v = 0; v < p.n; v++) { const key = `${p.w[v * 8]},${p.w[v * 8 + 1]},${p.w[v * 8 + 2]}`, o = seat.get(key); if (o === undefined) seat.set(key, v); own[v] = o ?? v; } // the same place counts once for walls
    for (const soft of [0, 1, 2]) { let ids = []; for (let i = 0; i < p.i; i += 3) if (p.soft[i / 3] === soft) { const x = own[index[i]], y = own[index[i + 1]], z = own[index[i + 2]]; if (x !== y && y !== z && x !== z) ids.push(x, y, z); } if (!ids.length) continue; ids = Uint32Array.from(ids); if (ids.length > 300) ids = S.simplify(ids, pos, 8, 0, .012 / scale, ['LockBorder'])[0]; const flag = (p.two ? TWO : 0) | (p.kind === 'solid' ? 0 : SEE) | (soft === 2 || (soft && p.kind !== 'solid') ? SOFT : 0), at = new Map(); for (let i = 0; i < ids.length; i += 3) { for (let v = 0; v < 3; v++) { const g = ids[i + v]; let s = at.get(g); if (s === undefined) { at.set(g, s = sn++); sv.push(pos[g * 8], pos[g * 8 + 1], pos[g * 8 + 2]); } st.push(s); } sf.push(flag); } }
    const [remap, used] = E.reorderMesh(index, true, false), out = new Uint32Array(used * 8), b0 = [1e9, 1e9, 1e9], b1 = [-1e9, -1e9, -1e9]; for (let v = 0; v < p.n; v++) { const t = remap[v]; if (t === 0xffffffff) continue; for (let a = 0; a < 8; a++) out[t * 8 + a] = p.w[v * 8 + a]; for (let a = 0; a < 3; a++) { const x = p.f[v * 8 + a]; if (x < b0[a]) b0[a] = x; if (x > b1[a]) b1[a] = x; } }
    const wide = used > 65535, bytes = i => wide ? new Uint8Array(i.buffer, i.byteOffset, i.byteLength) : new Uint8Array(Uint16Array.from(i).buffer), code = i => geo.put(E.encodeGltfBuffer(bytes(i), i.length, wide ? 4 : 2, 'TRIANGLES')); let far = null; if (p.kind === 'solid' && p.i > 900) { const f = S.simplify(index, new Float32Array(out.buffer), 8, Math.floor(p.i / 3 * .2) * 3, .07 / scale, ['LockBorder'])[0]; if (f.length < p.i * .7) { far = f.slice(); } }
    const c = { set: p.set, two: +p.two, kind: p.kind, n: used, i: p.i, wide: +wide, box: [...b0, ...b1].map(v => +v.toFixed(3)), v: geo.put(E.encodeVertexBuffer(new Uint8Array(out.buffer), used, 32)), near: code(index) }; if (far) { c.far = code(far); c.f = far.length; } farTris += (far ?? index).length / 3; corners += used; chunks.push(c); tight.expandByPoint(V(...b0)).expandByPoint(V(...b1)); say('מסדר את המפה לציור מהיר', .65 + .1 * ++turnNo / (turnNo + pieces.size)); await breathe();
  }
  clock('order');

  // The search tree for bullets and bodies, already in order
  say('בונה קירות ורצפות', .76); await breathe(); const n = st.length / 3, verts = Float32Array.from(sv), mids = new Float32Array(n * 3); sv.length = 0; for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const x = verts[st[i * 3] * 3 + a], y = verts[st[i * 3 + 1] * 3 + a], z = verts[st[i * 3 + 2] * 3 + a]; mids[i * 3 + a] = (Math.min(x, y, z) + Math.max(x, y, z)) / 2; }
  const order = arrange(mids, n), tris = new Uint32Array(n * 3), flags = new Uint8Array(n); order.forEach((t, i) => { for (let v = 0; v < 3; v++) tris[i * 3 + v] = st[t * 3 + v]; flags[i] = sf[t]; }); st.length = 0; const [vm, vn] = (() => { const r = new Int32Array(verts.length / 3).fill(-1); let c = 0; for (let i = 0; i < tris.length; i++) { const g = tris[i]; if (r[g] < 0) r[g] = c++; tris[i] = r[g]; } return [r, c]; })(), vs = new Float32Array(vn * 3); for (let v = 0; v < vm.length; v++) if (vm[v] >= 0) for (let a = 0; a < 3; a++) vs[vm[v] * 3 + a] = verts[v * 3 + a];
  const solid = new Solid({ verts: vs, tris, flags }); clock('walls'); const raw = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const world = { bounds: tight, ray: (o, d, max = 1e3) => solid.ray(o, d, max), clear: (x, y) => solid.clear(x, y), octree: solid, solid }, nav = await Nav.slowly(world, { cell: clamp(sq(size.x * size.z / 170000), .6, 1.2), shift: true }, async f => { say(`מחפש איפה אפשר ללכת: ${Math.round(f * 100)}%`, .77 + .2 * f); await breathe(); }); clock('paths');
  if (nav.mainSize < 30) throw new Error('לא נמצאה רצפה שאפשר לעמוד עליה. כדאי לבדוק את קנה המידה'); if (nav.mainSize * nav.s * nav.s < 300) warn.push('השטח שאפשר ללכת בו קטן מאוד. כדאי לבדוק את קנה המידה');
  const fixed = p => p.applyMatrix4(place), plan = places(nav, world, { a: marks.a.map(fixed), b: marks.b.map(fixed), flags: Object.fromEntries(Object.entries(marks.flags).map(([k, p]) => [k, fixed(p)])) }); clock('places');
  const saved = nav.save(plan.zone), navJson = { ...saved.about }; for (const [k, v] of Object.entries(saved.data)) navJson[k] = geo.put(raw(v));
  const json = { v: FORMAT, id, name, stamp: Date.now().toString(36), tris: kept, far: Math.round(farTris), corners, size: tight.getSize(V()).toArray().map(v => +v.toFixed(1)), box: [...tight.min.toArray(), ...tight.max.toArray()], sets, chunks, solid: { n: vn, t: n, verts: geo.put(E.encodeVertexBuffer(raw(vs), vn, 12)), tris: geo.put(E.encodeGltfBuffer(raw(tris), tris.length, 4, 'INDICES')), flags: geo.put(flags) }, nav: navJson, places: plan };
  say('אורז', .98); const out = new Map(); let i = 0; for (const f of geo.end()) out.set(`geo-${i++}.bin`, await zip(f)); i = 0; for (const f of tex.end()) out.set(`tex-${i++}.bin`, f); json.files = Object.fromEntries([...out].map(([k, f]) => [k, f.size])); out.set('map.json', new Blob([JSON.stringify(json)], { type: 'application/json' })); clock('pack');
  const report = { size: json.size, scale: k, tris: kept, wallTris: n, farTris: json.far, chunks: chunks.length, materials: all.length, pictures: jobs.length, sets: sets.map(q => `${q.size}${q.see ? ' see' : ''}: ${q.color.length}+${q.relief.length}`), nav: [nav.n, +nav.s.toFixed(2), nav.mainSize], marked: marks.a.length > 0 && marks.b.length > 0, missing: [...new Set(missing)], dropped, warn, bytes: [...out.values()].reduce((s, f) => s + f.size, 0), times };
  return { json, files: out, report };
}

// Where the match takes place. On a large map the teams would never meet, so the battle is set in the part with the most cover, about 130 metres across. Everyone may still walk anywhere.
function places(nav, world, marks) {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, ids = []; for (let i = 0; i < nav.n; i++) if (nav.area[i] === nav.main) ids.push(i); const at = i => nav.pos(i).add(V(0, .03, 0)), trio = p => p.toArray().map(v => +v.toFixed(2)), xs = ids.map(i => nav.x[i]).sort((a, b) => a - b), zs = ids.map(i => nav.z[i]).sort((a, b) => a - b), cut = a => [a[Math.floor(a.length * .003)], a[Math.floor(a.length * .997)]];
  let [x0, x1] = cut(xs), [z0, z1] = cut(zs); const SIDE = 135; let zone = [x0, z0, x1, z1];
  if (marks.a.length && marks.b.length) { const b = new THREE.Box3().setFromPoints([...marks.a, ...marks.b, ...Object.values(marks.flags)]).expandByScalar(25); zone = [Math.max(x0, b.min.x), Math.max(z0, b.min.z), Math.min(x1, b.max.x), Math.min(z1, b.max.z)]; }
  else if (x1 - x0 > SIDE * 1.15 || z1 - z0 > SIDE * 1.15) {
    const G = 9, w = Math.ceil((x1 - x0) / G), h = Math.ceil((z1 - z0) / G), sum = new Float64Array((w + 1) * (h + 1)), g = new Float64Array(w * h), per = (G / nav.s) ** 2; for (const i of ids) { const a = Math.floor((nav.x[i] - x0) / G), b = Math.floor((nav.z[i] - z0) / G); if (a >= 0 && b >= 0 && a < w && b < h) g[b * w + a] += (nav.edge[i] ? 1.6 : .5) / per; }
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) sum[(b + 1) * (w + 1) + a + 1] = Math.min(1.6, g[b * w + a]) + sum[b * (w + 1) + a + 1] + sum[(b + 1) * (w + 1) + a] - sum[b * (w + 1) + a]; const n = Math.round(SIDE / G), nw = Math.min(w, n), nh = Math.min(h, n); let best = -1;
    for (let b = 0; b + nh <= h; b++) for (let a = 0; a + nw <= w; a++) { const v = (sum[(b + nh) * (w + 1) + a + nw] - sum[b * (w + 1) + a + nw] - sum[(b + nh) * (w + 1) + a] + sum[b * (w + 1) + a]) * (1 - .12 * Math.hypot((a + nw / 2) / w - .5, (b + nh / 2) / h - .5)); if (v > best) { best = v; zone = [x0 + a * G, z0 + b * G, x0 + (a + nw) * G, z0 + (b + nh) * G]; } } }
  const inside = ids.filter(i => nav.x[i] >= zone[0] && nav.x[i] <= zone[2] && nav.z[i] >= zone[1] && nav.z[i] <= zone[3]), ys = inside.map(i => nav.y[i]).sort((a, b) => a - b), floor = ys[ys.length * .4 | 0], low = inside.filter(i => Math.abs(nav.y[i] - floor) < 3), high = inside.filter(i => nav.y[i] > floor + 2), pool = low.length > 200 ? low : inside, long = zone[2] - zone[0] > zone[3] - zone[1] ? 'x' : 'z', across = long === 'x' ? 'z' : 'x', wide = pool.filter(i => nav.edge[i] === 0), open = wide.length > 100 ? wide : pool, sorted = [...open].sort((a, b) => nav[long][a] - nav[long][b]), n = sorted.length;
  // Two starting places at opposite ends, near the middle of their side, with room for the whole team
  const camp = list => { const c = (zone[long === 'x' ? 1 : 0] + zone[long === 'x' ? 3 : 2]) / 2; let best = null; for (let t = 0; t < 60; t++) { const s = list[Math.floor(rnd() * list.length)], near = []; nav.spread(s, 900, i => { if (nav.edge[i] === 0 && near.every(q => Math.hypot(nav.x[q] - nav.x[i], nav.z[q] - nav.z[i]) > 1.9)) near.push(i); return near.length >= 10; }); const score = near.length * 6 - Math.abs(nav[across][s] - c) * .35; if (!best || score > best.score) best = { score, near: near.length ? near : [s] }; } return best.near; };
  let a = marks.a.length ? marks.a : camp(sorted.slice(0, Math.max(20, n * .07 | 0))).map(at), b = marks.b.length ? marks.b : camp(sorted.slice(-Math.max(20, n * .07 | 0))).map(at); const way = nav.path(nav.at(a[0]), nav.at(b[0]), null, 1) ?? [], flags = {};
  for (const [k, f] of [['a', .24], ['b', .5], ['c', .76]]) { let p = marks.flags[k]; if (!p) { const s = way.length ? way[way.length * f | 0] : sorted[n * f | 0]; let spot = nav.spread(s, 300, i => nav.edge[i] === 0 && nav.open(i, 1, 0, 1.6) && nav.open(i, -1, 0, 1.6) && nav.open(i, 0, 1, 1.6) && nav.open(i, 0, -1, 1.6)); p = at(spot < 0 ? s : spot); } flags[k] = trio(p); }
  const pick = l => trio(at(l[Math.floor(rnd() * l.length)])); return { zone: [...zone, floor].map(v => +v.toFixed(2)), spots: Array.from({ length: 240 }, (_, i) => pick(i % 5 === 0 && high.length > 30 ? high : inside)), spawns: { a: a.map(trio), b: b.map(trio) }, flags, way: Math.round(way.length * nav.s) };
}
