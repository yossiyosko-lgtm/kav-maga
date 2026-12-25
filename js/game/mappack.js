// Opens a prepared map (mapbake.js) and draws it. The pictures travel as WebP and are packed here by the graphics card itself into the form it reads fastest (S3TC, a sixth of the memory),
// so a map with hundreds of pictures takes a few seconds and stays small. Each piece of the map is one draw; far pieces switch to their simple shape.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { U, SKY, SUN, grime } from './light.js';
import { Solid } from './solid.js';
import { Nav } from '../sim/nav.js';

// get(name, tell): the bytes of one file. say(text, 0..1). small: pictures at half their size, for weak graphics cards.
export async function openPack(json, get, renderer, { say = () => {}, small = false } = {}) {
  await MeshoptDecoder.ready; const names = Object.keys(json.files), total = names.reduce((s, n) => s + json.files[n], 0), got = {}, mega = v => (v / 1048576).toFixed(0), files = {}; let shown = 0;
  const tell = (n, v) => { got[n] = v; const sum = Object.values(got).reduce((a, b) => a + b, 0), now = performance.now(); if (now - shown > 80) { shown = now; say(`טוען את המפה: ${mega(sum)} מתוך ${mega(total)} מגה`, sum / total * .6); } };
  for (const n of names) files[n.replace('.bin', '')] = get(n, v => tell(n, v)).then(async b => n.startsWith('geo') ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : new Uint8Array(b)); for (const p of Object.values(files)) p.catch(() => {});
  const bytes = async ([f, at, n]) => (await files[f]).subarray(at, at + n), as = async (T, r) => { const b = await bytes(r); return new T(b.slice().buffer); }, unpack = async (r, n, size, mode) => { const out = new Uint8Array(n * size); MeshoptDecoder.decodeGltfBuffer(out, n, size, await bytes(r), mode); return out.buffer; };
  const root = new THREE.Group(), stacks = new Stacks(renderer, json.sets, small), looks = new Map(), pieces = []; root.name = 'map';
  try {
    const pictures = stacks.fill(bytes, f => say(`מכין את החומרים: ${Math.round(f * 100)}%`, .6 + f * .25));
    for (const c of json.chunks) {
      const n = c.n, raw = await unpack(c.v, n, 32, 'ATTRIBUTES'), f = new Float32Array(raw), w = new Uint32Array(raw), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), nrm = new Uint32Array(n), tint = new Uint32Array(n), look = new Uint32Array(n);
      for (let i = 0, k = 0; i < n; i++, k += 8) { pos[i * 3] = f[k]; pos[i * 3 + 1] = f[k + 1]; pos[i * 3 + 2] = f[k + 2]; uv[i * 2] = f[k + 3]; uv[i * 2 + 1] = f[k + 4]; nrm[i] = w[k + 5]; tint[i] = w[k + 6]; look[i] = w[k + 7]; }
      const box = new THREE.Box3(new THREE.Vector3(...c.box.slice(0, 3)), new THREE.Vector3(...c.box.slice(3))), ball = box.getBoundingSphere(new THREE.Sphere()), attr = { position: new THREE.BufferAttribute(pos, 3), uv: new THREE.BufferAttribute(uv, 2), face: new THREE.BufferAttribute(new Int8Array(nrm.buffer), 4, true), tint: new THREE.BufferAttribute(new Uint8Array(tint.buffer), 4, true), look: new THREE.BufferAttribute(new Uint16Array(look.buffer), 2) }; for (const a of Object.values(attr)) a.onUpload(function () { this.array = null; }); // it lives on the graphics card from now on
      const key = `${c.set}${c.kind}${c.two}`; if (!looks.has(key)) looks.set(key, { full: material(stacks, c, false), lite: material(stacks, c, true), dark: c.kind === 'mask' ? shade(stacks, c.set) : undefined }); const kind = looks.get(key), glass = c.kind === 'glass';
      const mesh = async (r, count, extra) => { const g = new THREE.BufferGeometry(), ix = await unpack(r, count, c.wide ? 4 : 2, 'TRIANGLES'), index = new THREE.BufferAttribute(c.wide ? new Uint32Array(ix) : new Uint16Array(ix), 1); index.onUpload(function () { this.array = null; }); for (const k in attr) g.setAttribute(k, attr[k]); g.setIndex(index); g.boundingBox = box; g.boundingSphere = ball;
        const m = new THREE.Mesh(g, kind.full); m.matrixAutoUpdate = false; m.renderOrder = glass ? 3 : c.kind === 'mask' ? 2 : 1; Object.assign(m.userData, { kind, glass, dark: kind.dark, tris: count / 3 }, extra); root.add(m); return m; };
      const near = await mesh(c.near, c.i, {}); let far = null; if (c.far) { far = await mesh(c.far, c.f, { near: true }); near.userData.far = true; far.visible = false; } pieces.push({ box, near, far });
    }
    say('מכין את המפה', .85); const q = json.solid, solid = new Solid({ verts: new Float32Array(await unpack(q.verts, q.n, 12, 'ATTRIBUTES')), tris: new Uint32Array(await unpack(q.tris, q.t * 3, 4, 'INDICES')), flags: await as(Uint8Array, q.flags) }); solid.thin = true;
    const v = json.nav, nav = new Nav(null, { about: v, data: { many: await as(Uint8Array, v.many), y: await as(Float32Array, v.y), dx: await as(Int8Array, v.dx), dz: await as(Int8Array, v.dz), level: await as(Uint8Array, v.level), main: await as(Uint8Array, v.main), edge: await as(Uint8Array, v.edge) } });
    await pictures; const b = json.box, p = json.places, at = a => new THREE.Vector3(...a);
    const pack = { json, root, solid, nav, bounds: new THREE.Box3(at(b.slice(0, 3)), at(b.slice(3))), zone: p.zone, spots: p.spots.map(at), spawns: { a: p.spawns.a.map(at), b: p.spawns.b.map(at) }, flags: { a: at(p.flags.a), b: at(p.flags.b), c: at(p.flags.c) }, looks,
      dress(lite) { for (const { near, far } of pieces) for (const m of [near, far]) if (m) m.material = m.userData.kind[lite ? 'lite' : 'full']; },
      // Far pieces show their simple shape. A little slack, so that nothing flickers at the border.
      aim(eye, reach) { for (const c of pieces) { if (!c.far) continue; const d = c.box.distanceToPoint(eye), on = c.far.visible; if (on ? d < reach - 3 : d > reach) { c.far.visible = !on; c.near.visible = on; } } },
      dispose() { for (const { near, far } of pieces) { near.geometry.dispose(); far?.geometry.dispose(); } for (const l of looks.values()) { l.full.dispose(); l.lite.dispose(); l.dark?.dispose(); } stacks.dispose(); } };
    root.userData.pack = pack; return pack;
  } catch (e) { stacks.dispose(); for (const c of pieces) { c.near.geometry.dispose(); c.far?.geometry.dispose(); } throw e; }
}

const HEAD = 'attribute vec4 face, tint; attribute vec2 look;', VERTEX = /* glsl */`
invariant gl_Position; ${HEAD} varying vec3 vWorld; varying vec2 vTex; varying vec4 vFace, vTint; flat varying vec2 vLook;
#include <fog_pars_vertex>
void main() { vTex = uv; vLook = look; vFace = face; vTint = tint; vWorld = position; vec4 mvPosition = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition;
#ifdef USE_FOG
  vFogDepth = -mvPosition.z;
#endif
}`;
// The same light as the built-in map (surface.js), on the author's own pictures
const FRAGMENT = /* glsl */`
precision highp sampler2DArray; uniform sampler2DArray uColor, uRelief; uniform sampler2D uGrime; varying vec3 vWorld; varying vec2 vTex; varying vec4 vFace, vTint; flat varying vec2 vLook;
#include <common>
#include <fog_pars_fragment>
${SKY}${SUN}
void main() {
  vec4 A = texture(uColor, vec3(vTex, vLook.x), uClear); float alpha = 1.;
#ifdef HOLES
  alpha = clamp((A.a - .5) / max(fwidth(A.a), 1e-4) + .5, 0., 1.); if (alpha < .1) discard;
#endif
  vec3 c = A.rgb * vTint.rgb * vTint.rgb, to = cameraPosition - vWorld; float rough = vTint.a, metal = max(vFace.w, 0.), glow = max(-vFace.w, 0.), dist = length(to), hollow = 1.; vec3 v = to / dist, face = normalize(vFace.xyz);
#ifdef TWO
  if (!gl_FrontFacing) face = -face;
#endif
#ifdef GLASS
  alpha = A.a * metal; metal = 0.;
#endif
  vec3 n = face;
#ifndef LITE
  if (vLook.y < 60000.) { // relief, without directions stored in the map: they are worked out from the neighbouring pixels
    vec4 B = texture(uRelief, vec3(vTex, vLook.y), uClear); vec2 slope = B.ag * 2. - 1.; vec3 q0 = dFdx(vWorld), q1 = dFdy(vWorld); vec2 s0 = dFdx(vTex), s1 = dFdy(vTex); vec3 p1 = cross(q1, face), p0 = cross(face, q0), T = p1 * s0.x + p0 * s1.x, S = p1 * s0.y + p0 * s1.y; float k = max(dot(T, T), dot(S, S)); if (k > 0.) n = normalize((T * slope.x - S * slope.y) * inversesqrt(k) * (dot(q0, cross(q1, face)) < 0. ? -1. : 1.) + face * sqrt(max(.05, 1. - dot(slope, slope)))); rough *= B.r; }
#endif
  float side = 1. - step(.7, abs(face.y)); vec4 g1 = texture2D(uGrime, mix(vWorld.xz * .043, vec2(vWorld.x + vWorld.z, vWorld.y * .3) * .13, side)); c *= mix(.88, 1.1, g1.r); rough = clamp(rough, .06, 1.);
  float air = airAt(vWorld, face, .56), nl = dot(n, uSunDir), nv = max(dot(n, v), .02); vec3 light = skyLight(n) * air, shine = vec3(0.), base = mix(vec3(.04), c, metal); c *= 1. - metal;
  if (dot(face, uSunDir) > .001 && nl > 0.) {
    float s = sunAt(vWorld, face); if (s > .004) { vec3 sun = uSunColor * s * nl; light += sun;
#ifndef LITE
      vec3 half1 = normalize(uSunDir + v); float a = rough * rough, a2 = max(a * a, 2e-4), nh = max(dot(n, half1), 0.), d = nh * nh * (a2 - 1.) + 1., f = 1. - max(dot(v, half1), 0.); f *= f * f * f * f; shine += sun * (base + (1. - base) * f) * a2 / (d * d * (nl + nv) * 2. * PI + 1e-4);
#endif
    }
  }
#ifdef HOLES
  else light += uSunColor * .3 * max(0., -dot(face, uSunDir)) * sunAt(vWorld, -face); // light shines through leaves
#endif
  light += flashAt(vWorld, n); float smooth1 = 1. - rough, e = 1. - nv; e *= e; e *= e * (1. - nv); vec3 mirror = reflect(-v, n); shine += mix(skyLight(mirror) * .5, skySeen(mirror), smooth1 * smooth1) * air * (base + (max(vec3(smooth1), base) - base + smooth1 * .25) * e);
#ifdef GLASS
  alpha = clamp(alpha + e * .7 + dot(shine, vec3(.33)) * .5, 0., 1.);
#endif
  gl_FragColor = vec4(c * light * RECIPROCAL_PI + shine + A.rgb * vTint.rgb * vTint.rgb * glow * 1.6, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
function material(stacks, { set, kind, two }, lite) {
  U.uGrime.value ??= grime(); const defines = {}; if (lite) defines.LITE = 1; if (two) defines.TWO = 1; if (kind === 'mask') defines.HOLES = 1; if (kind === 'glass') defines.GLASS = 1;
  return new THREE.ShaderMaterial({ fog: true, defines, side: two ? THREE.DoubleSide : THREE.FrontSide, transparent: kind === 'glass', depthWrite: kind !== 'glass', alphaToCoverage: kind === 'mask', vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...U, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 100 }, fogDensity: { value: 0 }, uColor: { value: stacks.sets[set].color }, uRelief: { value: stacks.sets[set].relief } } });
}
// Leaves and fences in pictures of depth, so that their shadow has holes too
const shade = (stacks, set) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: `${HEAD} varying vec2 vTex; flat varying vec2 vLook; void main() { vTex = uv; vLook = look; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, fragmentShader: 'precision highp sampler2DArray; uniform sampler2DArray uColor; varying vec2 vTex; flat varying vec2 vLook; void main() { if (texture(uColor, vec3(vTex, vLook.x)).a < .5) discard; gl_FragColor = vec4(1.); }', uniforms: { uColor: { value: stacks.sets[set].color } } });

// --- pictures, packed by the graphics card
export const FULL = '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }', SPREAD = `#version 300 es
precision highp float; uniform highp sampler2D t; uniform int kind; out vec4 o; float code(float v) { return v <= .0031308 ? v * 12.92 : 1.055 * pow(v, 1. / 2.4) - .055; }
void main() { ivec2 p = ivec2(gl_FragCoord.xy); int h = textureSize(t, 0).x; vec4 c = texelFetch(t, p, 0); o = kind == 0 ? vec4(c.rgb, 1.) : kind == 1 ? vec4(c.rgb, code(texelFetch(t, p + ivec2(0, h), 0).g)) : vec4(texelFetch(t, p + ivec2(0, h * 2), 0).g, texelFetch(t, p + ivec2(0, h), 0).g, 0., c.g); }`;
// Sixteen pixels become two colours and sixteen choices between them. DXT1 writes two blocks into one number of 128 bits, DXT5 one block with its own alpha.
export const SQUEEZE = `#version 300 es
precision highp float; precision highp int; uniform highp sampler2D t; uniform int level; uniform float boost; out uvec4 o;
#ifdef SRGB
vec3 code(vec3 v) { return mix(1.055 * pow(max(v, 1e-6), vec3(1. / 2.4)) - .055, v * 12.92, vec3(lessThanEqual(v, vec3(.0031308)))); }
#else
#define code(v) (v)
#endif
vec4 px[16];
void load(ivec2 b) { ivec2 m = textureSize(t, level) - 1; for (int i = 0; i < 16; i++) { vec4 c = texelFetch(t, min(b * 4 + ivec2(i & 3, i >> 2), m), level); px[i] = vec4(code(c.rgb), clamp(c.a * boost, 0., 1.)); } }
uint pack565(vec3 c) { uvec3 q = uvec3(clamp(c, 0., 1.) * vec3(31., 63., 31.) + .5); return q.r << 11 | q.g << 5 | q.b; }
vec3 open565(uint v) { return vec3(float(v >> 11), float(v >> 5 & 63u), float(v & 31u)) / vec3(31., 63., 31.); }
uvec2 colour() {
  vec3 m = vec3(0.), lo = vec3(1.), hi = vec3(0.); for (int i = 0; i < 16; i++) { m += px[i].rgb; lo = min(lo, px[i].rgb); hi = max(hi, px[i].rgb); } m /= 16.;
  vec3 a = vec3(0.), b = vec3(0.); for (int i = 0; i < 16; i++) { vec3 d = px[i].rgb - m; a += d * d; b += d.xyz * d.yzx; } mat3 C = mat3(a.x, b.x, b.z, b.x, a.y, b.y, b.z, b.y, a.z);
  vec3 x = hi - lo + 1e-5; for (int i = 0; i < 4; i++) { x = C * x; x /= max(max(abs(x.x), abs(x.y)), abs(x.z)) + 1e-12; } float l = dot(x, x); if (l < 1e-9) x = vec3(.577); else x /= sqrt(l);
  float p0 = 1e9, p1 = -1e9; for (int i = 0; i < 16; i++) { float d = dot(px[i].rgb - m, x); p0 = min(p0, d); p1 = max(p1, d); } float in1 = (p1 - p0) / 16.; uint c0 = pack565(m + x * (p1 - in1)), c1 = pack565(m + x * (p0 + in1)); if (c0 < c1) { uint q = c0; c0 = c1; c1 = q; } if (c0 == c1) return uvec2(c0 | c1 << 16, 0u);
  vec3 e0 = open565(c0), e1 = open565(c1), d = e0 - e1; float k = 3. / dot(d, d); uint bits = 0u; for (int i = 0; i < 16; i++) { int s = int(clamp(dot(px[i].rgb - e1, d) * k + .5, 0., 3.)); bits |= (s == 3 ? 0u : s == 2 ? 2u : s == 1 ? 3u : 1u) << (i * 2); } return uvec2(c0 | c1 << 16, bits);
}
uvec2 alpha() {
  float lo = 1., hi = 0.; for (int i = 0; i < 16; i++) { lo = min(lo, px[i].a); hi = max(hi, px[i].a); } uint a0 = uint(hi * 255. + .5), a1 = uint(lo * 255. + .5); if (a0 == a1) return uvec2(a0 | a1 << 8, 0u); uvec2 o = uvec2(a0 | a1 << 8, 0u); float k = 7. / (hi - lo);
  for (int i = 0; i < 16; i++) { int s = int(clamp((px[i].a - lo) * k + .5, 0., 7.)); uint c = s == 7 ? 0u : s == 0 ? 1u : uint(8 - s); int at = 16 + i * 3; if (at < 32) { o.x |= c << at; if (at > 29) o.y |= c >> (32 - at); } else o.y |= c << (at - 32); } return o;
}
void main() { ivec2 b = ivec2(gl_FragCoord.xy);
#ifdef PAIR
  load(ivec2(b.x * 2, b.y)); o.xy = colour(); load(ivec2(b.x * 2 + 1, b.y)); o.zw = colour();
#else
  load(b); o = uvec4(alpha(), colour());
#endif
}`;
class Stacks {
  constructor(renderer, sets, small) {
    const gl = this.gl = renderer.getContext(); this.renderer = renderer; this.made = []; const s3 = gl.getExtension('WEBGL_compressed_texture_s3tc'), srgb = gl.getExtension('WEBGL_compressed_texture_s3tc_srgb'), sharp = gl.getExtension('EXT_texture_filter_anisotropic'); this.pack = !!(s3 && srgb); this.F = { opaque: srgb?.COMPRESSED_SRGB_S3TC_DXT1_EXT, see: srgb?.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT, relief: s3?.COMPRESSED_RGBA_S3TC_DXT5_EXT }; this.small = small || !this.pack; // without packing the pictures are six times as heavy
    const most = sharp ? Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1; const make = (size, layers, kind) => {
      const S = this.small ? size / 2 : size, levels = Math.log2(S) + 1, tex = gl.createTexture(), t = new THREE.DataArrayTexture(null, S, S, layers), inner = this.pack ? this.F[kind] : kind === 'relief' ? gl.RGBA8 : gl.SRGB8_ALPHA8; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, inner, S, S, layers);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); if (sharp) gl.texParameteri(gl.TEXTURE_2D_ARRAY, sharp.TEXTURE_MAX_ANISOTROPY_EXT, kind === 'relief' ? Math.min(4, most) : most); Object.assign(renderer.properties.get(t), { __webglTexture: tex, __webglInit: true }); this.made.push([t, tex]); t.userData = { size, S, levels, inner, kind }; return t; };
    this.sets = sets.map(q => ({ q, color: make(q.size, q.color.length, q.see ? 'see' : 'opaque'), relief: q.relief.length ? make(q.size / 2, q.relief.length, 'relief') : null })); const flat = this.sets.find(s => s.relief)?.relief ?? make(8, 1, 'relief'); for (const s of this.sets) s.relief ??= flat;
  }
  async fill(bytes, tell) {
    const { gl, renderer } = this, jobs = []; for (const s of this.sets) { s.q.color.forEach((r, i) => jobs.push([s.color, r, i, r?.[3] ? 1 : 0])); s.q.relief.forEach((r, i) => jobs.push([s.relief, r, i, 2])); }
    const compile = (src, defs = '') => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, FULL], [gl.FRAGMENT_SHADER, src.replace('es\n', 'es\n' + defs)]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); return { p, at: n => gl.getUniformLocation(p, n) }; };
    const spread = compile(SPREAD), press = this.pack && { opaque: compile(SQUEEZE, '#define SRGB\n#define PAIR\n'), see: compile(SQUEEZE, '#define SRGB\n'), relief: compile(SQUEEZE) }, vao = gl.createVertexArray(), fbo = gl.createFramebuffer(), sheet = gl.createTexture(), temps = new Map(), out = gl.createTexture(), out2 = gl.createFramebuffer(), ring = Array.from({ length: 4 }, () => ({ b: gl.createBuffer(), size: 0, after: null })); let turn = 0, done = 0;
    if (this.pack) { gl.bindTexture(gl.TEXTURE_2D, out); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, 512, 512); gl.bindFramebuffer(gl.FRAMEBUFFER, out2); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0); }
    const temp = (S, f) => { const k = S + '/' + f; let t = temps.get(k); if (!t) { t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, Math.log2(S) + 1, f, S, S); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST); temps.set(k, t); } return t; };
    const put = (bitmap, tex, layer, mode) => {
      const { size, S, levels, inner, kind } = tex.userData, skip = Math.log2(size / S), f = kind === 'relief' ? gl.RGBA8 : gl.SRGB8_ALPHA8; renderer.resetState(); gl.bindVertexArray(vao); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true); gl.activeTexture(gl.TEXTURE0); const t = temp(size, f); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.viewport(0, 0, size, size);
      if (bitmap) { gl.bindTexture(gl.TEXTURE_2D, sheet); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texImage2D(gl.TEXTURE_2D, 0, f, gl.RGBA, gl.UNSIGNED_BYTE, bitmap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.useProgram(spread.p); gl.uniform1i(spread.at('kind'), mode); gl.drawArrays(gl.TRIANGLES, 0, 3); } else { gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D);
      if (!this.pack) { for (let l = 0; l < levels; l++) { const w = S >> l; gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, l + skip); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.made.find(m => m[0] === tex)[1]); gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, 0, 0, w, w); } return; }
      // Written now, collected three pictures later: by then it is ready and nobody waits
      const r = ring[turn++ % 4]; r.after?.(); const P = press[kind], pair = kind === 'opaque', plan = []; let at = 0; for (let l = 0; l < levels; l++) { const w = Math.max(1, S >> l), b = Math.max(1, w + 3 >> 2), cols = pair ? Math.max(1, b >> 1) : b; plan.push([l, w, b, cols, at, b * b * (pair ? 8 : 16)]); at += cols * b * 16; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, out2); gl.useProgram(P.p); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, r.b); if (r.size < at) { gl.bufferData(gl.PIXEL_PACK_BUFFER, at, gl.STREAM_COPY); r.size = at; } for (const [l, , b, cols, off] of plan) { gl.uniform1i(P.at('level'), l + skip); gl.uniform1f(P.at('boost'), kind === 'see' ? 1 + l * .1 : 1); gl.viewport(0, 0, cols, b); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, cols, b, gl.RGBA_INTEGER, gl.UNSIGNED_INT, off); } gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const glt = this.made.find(m => m[0] === tex)[1]; r.after = () => { r.after = null; gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, r.b); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, glt); for (const [l, w, , , off, n] of plan) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, w, w, 1, inner, n, off); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); };
    };
    renderer.resetState(); // the game may draw a frame before the first picture is here
    // The browser opens several pictures at once on its own threads; the graphics card takes them in turn
    let next = 0; const lane = async () => { for (;;) { const i = next++; if (i >= jobs.length || this.gone) return; const [tex, r, layer, mode] = jobs[i], bitmap = r && await createImageBitmap(new Blob([await bytes(r)], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); if (this.gone) return bitmap?.close(); put(bitmap, tex, layer, mode); renderer.resetState(); bitmap?.close(); tell(++done / jobs.length); } };
    try { await Promise.all(Array.from({ length: 8 }, lane)); if (!this.gone) for (let i = 0; i < 4; i++) ring[(turn + i) % 4].after?.(); }
    finally { for (const p of [spread, ...Object.values(press || {})]) gl.deleteProgram(p.p); gl.deleteVertexArray(vao); gl.deleteFramebuffer(fbo); gl.deleteFramebuffer(out2); for (const t of [sheet, out, ...temps.values()]) gl.deleteTexture(t); for (const r of ring) gl.deleteBuffer(r.b); renderer.resetState(); }
  }
  dispose() { this.gone = true; for (const [t, tex] of this.made) { this.gl.deleteTexture(tex); this.renderer.properties.remove(t); } this.made = []; }
}
