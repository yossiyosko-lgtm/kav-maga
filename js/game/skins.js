// The pictures of the weapons that come from files (steel.js). All weapons lie in one stack of small pictures, which is enough for the weapons of others;
// the ones in the player's own hands also get a place in a second stack, in full size. As in mappack.js, the graphics card packs the pictures itself, in small steps between frames.
import * as THREE from 'three';
import { FULL, SQUEEZE } from './mappack.js';
import { settings } from '../core/settings.js';

export const LAYERS = ['shaham', 'tzira', 'raam', 'ofek', 'ziz', 'm16', 'uzi', 'm1014', 'm9', 'extra'], HOME = 'assets/weapons/', WEARS = { svd: 'shaham' }; // the same order as in art/weapons/sheets.json
const FAR = 512, OWN = 4;
// What a material needs. One of these per renderer.
export const uniforms = () => ({ uGunC: { value: null }, uGunR: { value: null }, uNearC: { value: null }, uNearR: { value: null }, uSlot: { value: new Array(LAYERS.length).fill(-1) } });
// A corner of a weapon from a file has surf.x = -1, and its colour is not a colour but the place in the picture and the number of the layer.
export const LOOK = /* glsl */`
precision highp sampler2DArray; uniform sampler2DArray uGunC, uGunR, uNearC, uNearR; uniform float uSlot[${LAYERS.length}];
vec2 gunSlope = vec2(0.); vec2 gunX, gunY;
void gunSkin(vec3 at, out vec3 colour, out float metal, out float rough) {
  float slot = uSlot[int(at.z + .5)]; vec4 a, b;
  if (slot >= 0.) { a = textureGrad(uNearC, vec3(at.xy, slot), gunX, gunY); b = textureGrad(uNearR, vec3(at.xy, slot), gunX, gunY); } else { a = textureGrad(uGunC, at, gunX, gunY); b = textureGrad(uGunR, at, gunX, gunY); }
  colour = a.rgb; rough = clamp(b.r, .06, 1.); metal = b.b; gunSlope = b.ag * 2. - 1.;
}
vec3 gunBend(vec3 at, vec3 face) { // the directions of the picture on the surface are worked out from the neighbouring pixels
  vec3 q0 = dFdx(at), q1 = dFdy(at), p1 = cross(q1, face), p0 = cross(face, q0), T = p1 * gunX.x + p0 * gunY.x, S = p1 * gunX.y + p0 * gunY.y; float k = max(dot(T, T), dot(S, S)); if (k <= 0.) return face;
  return normalize((T * gunSlope.x - S * gunSlope.y) * inversesqrt(k) * (dot(q0, cross(q1, face)) < 0. ? -1. : 1.) + face * sqrt(max(.05, 1. - dot(gunSlope, gunSlope))));
}`;
const SPREAD = `#version 300 es
precision highp float; uniform highp sampler2D t; uniform ivec2 from; uniform int step1; uniform int kind; out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy) + from; if (kind == 0) { o = vec4(texelFetch(t, p, 0).rgb, 1.); return; } ivec2 d = ivec2(0, step1); o = vec4(texelFetch(t, p + d * 2, 0).r, texelFetch(t, p + d, 0).r, texelFetch(t, p + d * 3, 0).r, texelFetch(t, p, 0).r); }`;

export class Skins {
  constructor(renderer, u) { this.renderer = renderer; this.gl = renderer.getContext(); this.u = u; this.held = []; this.line = Promise.resolve(); const g = n => this.gl.getExtension(n), a = g('WEBGL_compressed_texture_s3tc'), b = g('WEBGL_compressed_texture_s3tc_srgb'); this.F = a && b ? [b.COMPRESSED_SRGB_S3TC_DXT1_EXT, a.COMPRESSED_RGBA_S3TC_DXT5_EXT] : null; this.sharp = g('EXT_texture_filter_anisotropic'); g('KHR_parallel_shader_compile'); this.start(); }
  stack(S, layers, kind) {
    const { gl, renderer } = this, tex = gl.createTexture(), t = new THREE.DataArrayTexture(null, S, S, layers), inner = this.F ? this.F[kind] : kind ? gl.RGBA8 : gl.SRGB8_ALPHA8; gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(S) + 1, inner, S, S, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); if (this.sharp) gl.texParameteri(gl.TEXTURE_2D_ARRAY, this.sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(this.sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    Object.assign(renderer.properties.get(t), { __webglTexture: tex, __webglInit: true }); t.userData = { S, tex, inner, kind }; renderer.resetState(); return t;
  }
  // The small programs that pack the pictures. The browser builds them on the side while the map loads; the first who asks for them (tools) checks that they came out well.
  start() {
    const { gl } = this, make = (src, defs = '') => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, FULL], [gl.FRAGMENT_SHADER, src.replace('es\n', 'es\n' + defs)]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.linkProgram(p); return { p, at: n => gl.getUniformLocation(p, n) }; };
    this.tool = { spread: make(SPREAD), press: this.F && [make(SQUEEZE, '#define SRGB\n#define PAIR\n'), make(SQUEEZE)], vao: gl.createVertexArray(), fbo: gl.createFramebuffer() };
  }
  tools() { const { gl, tool: t } = this; if (!t.fine) { for (const { p } of [t.spread, ...t.press ?? []]) if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('skins: ' + gl.getProgramInfoLog(p)); t.fine = true; } return t; }
  // One picture out of a sheet into one layer of a stack. from: its corner in the sheet, step: how far apart the four grey pictures lie.
  // Gives back what is left to do once the card has finished: see `settle`.
  put(sheet, stack, layer, from, step) {
    const { gl, renderer } = this, { S, tex, inner, kind } = stack.userData, T = this.tools(), L = Math.log2(S) + 1, clean = () => { gl.bindVertexArray(T.vao); for (const f of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(f); gl.colorMask(true, true, true, true); gl.activeTexture(gl.TEXTURE0); gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo); };
    const temp = gl.createTexture(); let out, pbo, last = () => {}; renderer.resetState(); clean(); gl.bindTexture(gl.TEXTURE_2D, temp); gl.texStorage2D(gl.TEXTURE_2D, L, kind ? gl.RGBA8 : gl.SRGB8_ALPHA8, S, S); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, temp, 0); gl.viewport(0, 0, S, S); gl.bindTexture(gl.TEXTURE_2D, sheet); gl.useProgram(T.spread.p); gl.uniform1i(T.spread.at('kind'), kind); gl.uniform2i(T.spread.at('from'), ...from); gl.uniform1i(T.spread.at('step1'), step); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindTexture(gl.TEXTURE_2D, temp); gl.generateMipmap(gl.TEXTURE_2D);
    if (!this.F) { for (let l = 0; l < L; l++) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, temp, l); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, 0, 0, S >> l, S >> l); } }
    else {
      const P = T.press[kind], pair = !kind, plan = []; let at = 0; for (let l = 0; l < L; l++) { const w = Math.max(1, S >> l), b = Math.max(1, w + 3 >> 2), cols = pair ? Math.max(1, b >> 1) : b; plan.push([l, w, b, cols, at, b * b * (pair ? 8 : 16)]); at += cols * b * 16; }
      out = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, out); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, plan[0][3], plan[0][2]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0); gl.bindTexture(gl.TEXTURE_2D, temp); gl.useProgram(P.p); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo = gl.createBuffer()); gl.bufferData(gl.PIXEL_PACK_BUFFER, at, gl.STREAM_COPY);
      for (const [l, , b, cols, off] of plan) { gl.uniform1i(P.at('level'), l); gl.uniform1f(P.at('boost'), 1); gl.viewport(0, 0, cols, b); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, cols, b, gl.RGBA_INTEGER, gl.UNSIGNED_INT, off); } gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      last = () => { gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, pbo); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); for (const [l, w, , , off, n] of plan) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, w, w, 1, inner, n, off); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); gl.deleteBuffer(pbo); };
    }
    gl.deleteTexture(temp); if (out) gl.deleteTexture(out); renderer.resetState(); return last;
  }
  // Collected only when it is ready, so that nobody waits for the card
  async settle(...work) {
    const { gl, renderer } = this, sign = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 8)); if (gl.getSyncParameter(sign, gl.SYNC_STATUS) === gl.SIGNALED) break; } gl.deleteSync(sign);
    renderer.resetState(); for (const f of work) f(); renderer.resetState();
  }
  async sheet(name, grey) {
    const r = await fetch(HOME + name); if (!r.ok || /html/.test(r.headers.get('content-type') ?? '')) throw new Error(name + ' ' + r.status); const bitmap = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { gl, renderer } = this, w = bitmap.width, h = bitmap.height, t = gl.createTexture();
    const each = 512; for (let y = 0; y < h; y += each) { // in strips, one per moment: a whole one would hold up the picture on the screen
      renderer.resetState(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); if (!y) { gl.texStorage2D(gl.TEXTURE_2D, 1, grey ? gl.R8 : gl.SRGB8_ALPHA8, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, w, Math.min(each, h - y), grey ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, bitmap); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); renderer.resetState(); await new Promise(r => setTimeout(r, 0));
    } bitmap.close(); return t;
  }
  // The small pictures of all weapons
  async open() {
    const [c, r] = await Promise.all([this.sheet('all.webp'), this.sheet('all-r.webp', true)]), C = this.stack(FAR, LAYERS.length, 0), R = this.stack(FAR, LAYERS.length, 1), rows = Math.ceil(LAYERS.length / 5) * FAR;
    const work = []; for (let i = 0; i < LAYERS.length; i++) { const at = [i % 5 * FAR, Math.floor(i / 5) * FAR]; work.push(this.put(c, C, i, at, 0), this.put(r, R, i, at, rows)); } await this.settle(...work); this.gl.deleteTexture(c); this.gl.deleteTexture(r); this.u.uGunC.value = C; this.u.uGunR.value = R; if (!this.u.uNearC.value) { this.u.uNearC.value = C; this.u.uNearR.value = R; } this.ready = true; for (const id of this.asked ?? []) this.near(id);
  }
  // The full pictures of this weapon, for the hands of the player. The one that was used least recently gives up its place.
  near(id) {
    id = WEARS[id] ?? id; const n = LAYERS.indexOf(id); if (n < 0) return; if (!this.ready) { (this.asked ??= []).push(id); return; } const i = this.held.indexOf(id); if (i >= 0) { this.held.splice(i, 1); this.held.push(id); return; } this.held.push(id);
    return this.line = this.line.then(async () => {
      if (!this.held.includes(id)) return; const small = settings.quality === 'low' || !this.F, S = small ? 1024 : 2048, folder = small ? 'half/' : 'full/'; if (!this.C) { this.C = this.stack(S, OWN, 0); this.R = this.stack(S, OWN, 1); this.S = S; this.folder = folder; this.free = [1, 2, 3]; this.u.uNearC.value = this.C; this.u.uNearR.value = this.R; await this.fetch('extra', 0); }
      if (!this.free.length) { const old = this.held.find(o => o !== id && this.u.uSlot.value[LAYERS.indexOf(o)] >= 0), at = LAYERS.indexOf(old); this.free.push(this.u.uSlot.value[at]); this.u.uSlot.value[at] = -1; this.held.splice(this.held.indexOf(old), 1); }
      const slot = this.free.pop(); try { await this.fetch(id, slot); } catch (e) { this.free.push(slot); this.held.splice(this.held.indexOf(id), 1); throw e; }
    }).catch(e => console.warn('weapon picture', id, e));
  }
  async fetch(id, slot) { const [c, r] = await Promise.all([this.sheet(this.folder + id + '.webp'), this.sheet(this.folder + id + '-r.webp', true)]); await this.settle(this.put(c, this.C, slot, [0, 0], 0)); await this.settle(this.put(r, this.R, slot, [0, 0], this.S)); this.gl.deleteTexture(c); this.gl.deleteTexture(r); this.u.uSlot.value[LAYERS.indexOf(id)] = slot; }
}
