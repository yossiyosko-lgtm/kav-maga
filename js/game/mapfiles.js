// Reads a map the way people really have it: a folder, a ZIP, or loose files; glTF, GLB, FBX, OBJ or DAE, with the pictures beside it under names that do not quite match.
// Pictures are only noted here, not opened: hundreds of them at full size would fill the memory. mapbake.js opens them one by one.
import * as THREE from 'three';
const MODELS = ['gltf', 'glb', 'fbx', 'obj', 'dae'], PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'gif', 'tga', 'dds', 'ktx2', 'tif', 'tiff'];
const ext = p => /\.([a-z0-9]+)$/i.exec(p)?.[1].toLowerCase() ?? '', stem = p => p.replace(/\.[a-z0-9]+$/i, ''), base = p => p.slice(p.lastIndexOf('/') + 1);
const plain = p => { p = String(p).split(/[?#]/)[0].replace(/\\/g, '/'); try { p = decodeURIComponent(p); } catch { /* a real % in the name */ } return p.replace(/^(\.\/|\/)+/, '').normalize('NFC').toLowerCase(); };

export class Files {
  constructor() { this.all = new Map(); this.byName = new Map(); }
  add(path, size, blob) { path = path.replace(/\\/g, '/'); if (/(^|\/)(__MACOSX|\.git|Thumbs\.db|desktop\.ini)/i.test(path)) return; const e = { path, key: plain(path), size, blob }; this.all.set(e.key, e); for (const k of [base(e.key), stem(base(e.key)) + '.*']) this.byName.has(k) ? this.byName.get(k).push(e) : this.byName.set(k, [e]); }
  get list() { return [...this.all.values()]; }
  get size() { return this.list.reduce((s, e) => s + e.size, 0); }
  of(...kinds) { return this.list.filter(e => kinds.includes(ext(e.key))); }
  // A file by the name another file calls it. Authors leave paths of their own computer in there, change capitals and convert pictures to another format.
  find(ref, from = '') {
    const want = plain(ref); if (!want) return null; const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '', parts = (dir + want).split('/'), path = []; for (const p of parts) if (p === '..') path.pop(); else if (p !== '.') path.push(p);
    const exact = this.all.get(path.join('/')) ?? this.all.get(want); if (exact) return exact; const name = base(want); let best = null, most = -1;
    for (const list of [this.byName.get(name), PICTURES.includes(ext(name)) || !ext(name) ? this.byName.get(stem(name) + '.*')?.filter(e => PICTURES.includes(ext(e.key))) : null]) {
      if (!list?.length) continue; const tail = stem(want).split('/').reverse(); for (const e of list) { const t = stem(e.key).split('/').reverse(); let n = 0; while (n < t.length && t[n] === tail[n]) n++; if (n > most) { most = n; best = e; } } break;
    }
    return best;
  }
}
const add = async (files, path, file) => { if (ext(path) === 'zip') await unzip(files, file, path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''); else files.add(path, file.size, async () => file); };
export async function fromList(list) { const files = new Files(); for (const f of list) await add(files, f.webkitRelativePath || f.name, f); return check(files); }
export async function fromDrop(data) {
  const files = new Files(), roots = [...data.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), loose = [...data.files];
  const walk = async e => { if (e.isFile) return add(files, e.fullPath.slice(1), await new Promise((ok, no) => e.file(ok, no))); const r = e.createReader(); for (;;) { const some = await new Promise((ok, no) => r.readEntries(ok, no)); if (!some.length) break; for (const c of some) await walk(c); } }; // at most a hundred names at a time
  if (roots.length) for (const e of roots) await walk(e); else for (const f of loose) await add(files, f.name, f); return check(files);
}
// From a web server: list = [{ path, size }]
export async function fromServer(list, at) {
  const files = new Files(); for (const { path, size } of list) { const blob = async () => { const r = await fetch(at + path.split('/').map(encodeURIComponent).join('/')); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.blob(); }; if (ext(path) === 'zip') await unzip(files, await blob()); else files.add(path, size, blob); } return check(files);
}
function check(files) {
  if (files.of(...MODELS).length) return files; const has = (...k) => files.of(...k).length, say = t => { throw new Error(t); };
  if (has('rar', '7z')) say('אי אפשר לפתוח RAR או 7z בדפדפן. צריך לחלץ את הקובץ ולגרור את התיקייה שיצאה');
  if (has('blend')) say('זה קובץ Blender. צריך לפתוח אותו ב־Blender ולייצא דרך File, Export, glTF 2.0');
  if (has('max', 'ma', 'mb', 'c4d', 'skp')) say('זה קובץ של תוכנת עיצוב. צריך לייצא ממנה ל־FBX או glTF');
  if (has('unitypackage', 'unity', 'uasset', 'umap')) say('זו חבילה של Unity או Unreal. צריך לייצא מהמנוע ל־FBX או glTF');
  say('לא נמצא קובץ מפה. אפשר glTF, GLB, FBX, OBJ או DAE, לבד, בתיקייה או בתוך ZIP');
}
// ZIP: the list of contents is at the end of the file, so only the parts that are needed are ever read
async function unzip(files, file, at = '') {
  const bytes = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer()), bad = () => new Error('קובץ ה־ZIP פגום'), from = Math.max(0, file.size - 66000), end = await bytes(from, file.size); let i = end.byteLength - 22; while (i >= 0 && end.getUint32(i, true) !== 0x06054b50) i--; if (i < 0) throw bad();
  let n = end.getUint16(i + 10, true), size = end.getUint32(i + 12, true), start = end.getUint32(i + 16, true);
  if (n === 0xffff || size === 0xffffffff || start === 0xffffffff) { if (i < 20 || end.getUint32(i - 20, true) !== 0x07064b50) throw bad(); const p = Number(end.getBigUint64(i - 12, true)), z = await bytes(p, p + 56); n = Number(z.getBigUint64(32, true)); size = Number(z.getBigUint64(40, true)); start = Number(z.getBigUint64(48, true)); }
  const d = await bytes(start, start + size), nested = []; let p = 0;
  for (let k = 0; k < n; k++) {
    if (d.getUint32(p, true) !== 0x02014b50) throw bad(); const flags = d.getUint16(p + 8, true), how = d.getUint16(p + 10, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true); let packed = d.getUint32(p + 20, true), full = d.getUint32(p + 24, true), off = d.getUint32(p + 42, true); const raw = new Uint8Array(d.buffer, d.byteOffset + p + 46, nl);
    let name; try { name = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { name = new TextDecoder('ibm866').decode(raw); }
    for (let x = p + 46 + nl, e = x + xl; x + 4 <= e;) { const id = d.getUint16(x, true), l = d.getUint16(x + 2, true); if (id === 1) { let q = x + 4; if (full === 0xffffffff) { full = Number(d.getBigUint64(q, true)); q += 8; } if (packed === 0xffffffff) { packed = Number(d.getBigUint64(q, true)); q += 8; } if (off === 0xffffffff) off = Number(d.getBigUint64(q, true)); } x += 4 + l; }
    p += 46 + nl + xl + cl; if (name.endsWith('/')) continue; if (flags & 1) throw new Error('קובץ ה־ZIP נעול בסיסמה');
    const blob = async () => { const h = await bytes(off, off + 30), s = off + 30 + h.getUint16(26, true) + h.getUint16(28, true), part = file.slice(s, s + packed); if (how === 0) return part; if (how !== 8) throw new Error('סוג דחיסה לא מוכר ב־ZIP. כדאי לחלץ אותו ולגרור את התיקייה'); return new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); };
    if (ext(name) === 'zip') nested.push([name, blob]); else files.add(at + name, full, blob);
  }
  for (const [name, blob] of nested) await unzip(files, await blob(), at + (name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : ''));
}

// Opens the model files and returns one scene. images: key -> { blob(), ext, name }; a texture's userData.src is its key.
export async function readScene(files, say = () => {}, only = null) {
  const images = new Map(), missing = new Set(), notes = [], root = new THREE.Group(); let from = '';
  const note = (key, blob, kind, name) => { if (!images.has(key)) images.set(key, { blob, ext: kind, name }); return key; };
  const stub = (ref, flip) => { const t = new THREE.Texture(); t.flipY = flip; if (/^(blob|data):/.test(ref)) t.userData.src = note(ref, async () => (await fetch(ref)).blob(), '', 'embedded'); else { const e = files.find(ref, from); if (e) t.userData.src = note(e.key, e.blob, ext(e.key), e.path); else if (ref) missing.add(base(plain(ref))); } return t; };
  // All the loaders of three.js open pictures through one of these two
  const was = [THREE.TextureLoader, THREE.DataTextureLoader].map(c => [c.prototype, c.prototype.load]); for (const [p] of was) p.load = (url, done) => { const t = stub(url, true); done?.(t); return t; };
  try {
    let models = files.of(...MODELS); if (only) models = models.filter(m => only.includes(m.path));
    const kinds = [['gltf', 'glb'], ['fbx'], ['obj'], ['dae']].map(k => models.filter(m => k.includes(ext(m.key)))).filter(l => l.length); models = kinds[0] ?? []; if (kinds.length > 1) notes.push(`המפה הגיעה בכמה סוגי קבצים, ונלקח ${ext(models[0].key).toUpperCase()}`); // the same map saved several times
    models.sort((a, b) => b.size - a.size); let n = 0;
    for (const m of models) { from = m.key; say(models.length > 1 ? `פותח קובץ ${++n} מתוך ${models.length}` : 'פותח את קובץ המפה'); await new Promise(r => setTimeout(r)); const o = await open[{ glb: 'gltf' }[ext(m.key)] ?? ext(m.key)](m, files, stub, note, missing); o.name ||= base(m.path); root.add(o); }
    if (!models.length) throw new Error('לא נמצא קובץ מפה');
    // Parts of a kit all lie on top of each other around the origin: that is a box of bricks, not a map
    if (models.length > 6) { const c = new THREE.Box3(), at = root.children.map(o => c.setFromObject(o).getCenter(new THREE.Vector3())), spread = new THREE.Box3().setFromPoints(at).getSize(new THREE.Vector3()).length(), whole = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).length(); if (spread < whole * .15) notes.push('נראה שאלה חלקים נפרדים ולא מפה בנויה: כולם נמצאים באותו מקום'); }
  } finally { for (const [p, f] of was) p.load = f; }
  return { root, images, missing: [...missing], notes };
}
const open = {
  async gltf(m, files, stub, note, missing) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'), { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js'), { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    const loader = new GLTFLoader(), draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'), urls = []; loader.setDRACOLoader(draco); loader.setMeshoptDecoder(MeshoptDecoder); let data;
    if (ext(m.key) === 'glb') data = await (await m.blob()).arrayBuffer();
    else { const j = JSON.parse(await (await m.blob()).text()); for (const b of j.buffers ?? []) if (b.uri && !b.uri.startsWith('data:')) { const f = files.find(b.uri, m.key); if (!f) throw new Error(`חסר הקובץ ${base(plain(b.uri))}, ובלעדיו אין צורה למפה`); urls.push(b.uri = URL.createObjectURL(await f.blob())); } data = JSON.stringify(j); }
    loader.pluginCallbacks.unshift(p => ({ name: 'pictures', async loadTexture(i) {
      const { json } = p, t = json.textures[i], x = t.extensions ?? {}, n = x.KHR_texture_basisu?.source ?? x.EXT_texture_webp?.source ?? x.EXT_texture_avif?.source ?? t.source, im = json.images[n]; if (!im) return stub('', false); let tex;
      if (im.uri) tex = stub(im.uri, false); else { tex = stub('', false); tex.userData.src = note(`${m.key}#${n}`, async () => new Blob([await p.getDependency('bufferView', im.bufferView)], { type: im.mimeType }), im.mimeType === 'image/ktx2' ? 'ktx2' : '', im.name || `picture ${n}`); } return tex; } }));
    const OLD = 'KHR_materials_pbrSpecularGlossiness'; // older downloads: three.js no longer reads it, and the whole map would be white
    loader.register(p => ({ name: OLD, getMaterialType: i => p.json.materials[i].extensions?.[OLD] ? THREE.MeshStandardMaterial : null, async extendMaterialParams(i, q) { const e = p.json.materials[i].extensions?.[OLD]; if (!e) return; const f = e.diffuseFactor ?? [1, 1, 1, 1]; q.color = new THREE.Color(f[0], f[1], f[2]); q.opacity = f[3]; q.metalness = 0; q.roughness = e.specularGlossinessTexture ? .7 : 1 - (e.glossinessFactor ?? 1) * .7; delete q.metalnessMap; delete q.roughnessMap; if (e.diffuseTexture) await p.assignTexture(q, 'map', e.diffuseTexture, THREE.SRGBColorSpace); } }));
    try { return (await loader.parseAsync(data, '')).scene; } catch (e) { console.error(e); throw new Error('קובץ המפה פגום או לא שלם'); } finally { urls.forEach(u => URL.revokeObjectURL(u)); draco.dispose(); }
  },
  async fbx(m) {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js'), data = await (await m.blob()).arrayBuffer(); let o; const man = new THREE.LoadingManager(); man.addHandler(/\.(tga|tiff?|dds|ktx2|exr|hdr)$/i, new THREE.TextureLoader(man));
    try { o = new FBXLoader(man).parse(data, ''); } catch (e) { console.error(e); throw new Error(/version/i.test(e.message) ? 'קובץ FBX ישן מדי. צריך לשמור אותו שוב כ־FBX 2014 ומעלה' : 'קובץ ה־FBX פגום או לא נתמך'); }
    // Which way is up, and how long is one unit: written in the file, and the loader does not apply either
    const head = new TextDecoder('latin1').decode(data.slice(0, 400000)), at = /[^l]UpAxis(?!Sign)/.exec(head); let up = 1; if (at) { const t = head.slice(at.index + 7, at.index + 60), b = /IntegerS\0\0\0\0I([\s\S])/.exec(t), a = /Integer",\s*"[^"]*",\s*(\d)/.exec(t); up = b ? b[1].charCodeAt(0) : a ? +a[1] : 1; }
    const g = new THREE.Group(); g.add(o); if (up === 2) o.rotation.x -= Math.PI / 2; g.userData.unit = (o.userData.unitScaleFactor ?? 1) / 100; g.scale.setScalar(g.userData.unit); return g;
  },
  async obj(m, files, stub, note, missing) {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js'), { MTLLoader } = await import('three/addons/loaders/MTLLoader.js'), text = await (await m.blob()).text(), loader = new OBJLoader(), names = new Set([...text.matchAll(/^mtllib\s+(.+?)\s*$/gm)].map(x => x[1])); names.add(stem(m.path) + '.mtl'); const all = {}; let any = null;
    for (const n of names) { const f = files.find(n, m.key); if (!f) { if (n !== stem(m.path) + '.mtl') missing.add(base(plain(n))); continue; } const c = new MTLLoader().parse(await (await f.blob()).text(), ''); c.preload(); any = c; Object.assign(all, c.materials); } if (any) { any.create = x => all[x]; loader.setMaterials(any); } return loader.parse(text);
  },
  async dae(m) { const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js'); const r = new ColladaLoader().parse(await (await m.blob()).text(), ''); if (!r) throw new Error('קובץ ה־DAE פגום'); return r.scene; }
};

// One picture, whatever its format, as something a canvas can draw
export async function picture(src, renderer) {
  const blob = await src.blob(), kind = src.ext || (await sniff(blob)); if (!['tga', 'dds', 'ktx2', 'tif', 'tiff'].includes(kind)) return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const data = await blob.arrayBuffer(), L = 'three/addons/loaders/';
  const flat = (d, w, h) => { const a = new Uint8ClampedArray(w * h * 4), n = d.length / (w * h); for (let i = 0; i < w * h; i++) { a[i * 4] = d[i * n]; a[i * 4 + 1] = d[i * n + (n > 2 ? 1 : 0)]; a[i * 4 + 2] = d[i * n + (n > 2 ? 2 : 0)]; a[i * 4 + 3] = n === 4 ? d[i * 4 + 3] : 255; } return createImageBitmap(new ImageData(a, w, h), { premultiplyAlpha: 'none' }); };
  if (kind === 'tga') { const { TGALoader } = await import(L + 'TGALoader.js'), t = new TGALoader().parse(data); return flat(t.data, t.width, t.height); }
  if (kind.startsWith('tif')) { const { TIFFLoader } = await import(L + 'TIFFLoader.js'), t = new TIFFLoader().parse(data); return flat(t.data, t.width, t.height); }
  let t; if (kind === 'dds') { const { DDSLoader } = await import(L + 'DDSLoader.js'), d = new DDSLoader().parse(data, false); if (!d.format) throw new Error('DDS'); t = new THREE.CompressedTexture(d.mipmaps.slice(0, 1), d.width, d.height, d.format); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; }
  else { const { KTX2Loader } = await import(L + 'KTX2Loader.js'), k = new KTX2Loader().setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/basis/').detectSupport(renderer), url = URL.createObjectURL(blob); t = await k.loadAsync(url); URL.revokeObjectURL(url); k.dispose(); }
  t.colorSpace = THREE.NoColorSpace; const w = t.image.width, h = t.image.height, rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), { FullScreenQuad } = await import('three/addons/postprocessing/Pass.js'); // the screen card opens these for us
  const q = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: t } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main() { gl_FragColor = texture2D(t, u); }', blending: THREE.NoBlending })), out = new Uint8Array(w * h * 4);
  renderer.setRenderTarget(rt); q.render(renderer); renderer.readRenderTargetPixels(rt, 0, 0, w, h, out); renderer.setRenderTarget(null); t.dispose(); rt.dispose(); q.material.dispose(); q.dispose(); return flat(out, w, h);
}
async function sniff(blob) { const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer()), t = String.fromCharCode(...b); return t.startsWith('DDS ') ? 'dds' : t.includes('KTX 20') ? 'ktx2' : /^(II\*|MM\0\*)/.test(t) ? 'tif' : 'png'; }
