// The last step of every picture. The world is drawn into a sheet of its own size, and the sheet is laid over the whole screen and sharpened on the way.
// So a computer that cannot work out every pixel of its screen still shows a crisp picture, and all the text above it always has the full sharpness of the screen.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const MOST = 3.7e6; // pixels of the screen that are filled: on a 4K screen nobody sees a difference, and every card slows down
export class Picture {
  constructor(renderer) {
    this.renderer = renderer; this.sheet = null; this.beat = 0; this.took = []; this.gl = renderer.getContext(); this.clock = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.asked = null;
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: .3 } },
      vertexShader: 'varying vec2 u; void main() { u = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
      // Calm places are only stretched. Where something changes, twelve pixels around are weighed with a window that turns along the edge, so slanted edges stay smooth and fine marks stay clear.
      // Works on brightness alone, and never far outside what the four nearest pixels show: no white seams.
      fragmentShader: `precision highp float; varying vec2 u; uniform sampler2D t; uniform vec2 px; uniform float k;
#define G(X, Y) texelFetch(t, clamp(i + ivec2(X, Y), ivec2(0), top), 0).g
#define WEIGH(X, Y, O) vec4 O; { vec4 x = X - f.x, y = Y - f.y, a = (x * dir.x + y * dir.y) * sc.x, b = (y * dir.x - x * dir.y) * sc.y, d = min(a * a + b * b, 1. / lob), m1 = .4 * d - 1., m2 = lob * d - 1.; O = (1.5625 * m1 * m1 - .5625) * m2 * m2; }
void main() {
  vec3 e = texture2D(t, u).rgb; vec2 s = u / px - .5, f = fract(s); ivec2 i = ivec2(floor(s)), top = textureSize(t, 0) - 1; vec4 m = vec4(G(0, 0), G(1, 0), G(0, 1), G(1, 1)); float lo = min(min(m.x, m.y), min(m.z, m.w)), hi = max(max(m.x, m.y), max(m.z, m.w)), way = hi - lo;
  if (way > .02) {
    vec4 p = vec4(G(0, -1), G(1, -1), G(0, 2), G(1, 2)), q = vec4(G(-1, 0), G(-1, 1), G(2, 0), G(2, 1)); vec2 dir = vec2(m.y + m.w - m.x - m.z + .5 * (q.z + q.w - q.x - q.y), m.z + m.w - m.x - m.y + .5 * (p.z + p.w - p.x - p.y));
    float d2 = dot(dir, dir), len = clamp(d2 / (4. * way * way), 0., 1.); len *= len; dir = d2 < 1e-5 ? vec2(1., 0.) : dir * inversesqrt(d2); float lob = .5 - .29 * len; vec2 sc = vec2(1. + (1. / max(abs(dir.x), abs(dir.y)) - 1.) * len, 1. - .5 * len);
    WEIGH(vec4(0., 1., 0., 1.), vec4(0., 0., 1., 1.), wm) WEIGH(vec4(0., 1., 0., 1.), vec4(-1., -1., 2., 2.), wp) WEIGH(vec4(-1., -1., 2., 2.), vec4(0., 1., 0., 1.), wq)
    float y = clamp((dot(m, wm) + dot(p, wp) + dot(q, wq)) / dot(wm + wp + wq, vec4(1.)), lo, hi), around = dot(p + q, vec4(.125)); y = clamp(y + (y - around) * sqrt(clamp(min(lo, 1. - hi) / max(hi, 1e-3), 0., 1.)) * k, lo * .92, hi * 1.06);
    e += y - mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
  }
  gl_FragColor = vec4(clamp(e, 0., 1.), 1.);
}` }));
  }
  // width and height of the window, and how many pixels its screen has for each unit
  fit(width, height, ratio, most = MOST) {
    const r = Math.min(ratio, Math.sqrt(most / (width * height))), W = Math.round(width * r), H = Math.round(height * r), c = this.renderer.domElement; if (c.width !== W || c.height !== H || this.renderer.getPixelRatio() !== 1) { this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); } this.area = W * H;
  }
  // which part of the width and height is really worked out
  size(scale) {
    const { width: W, height: H } = this.renderer.domElement, w = Math.max(2, Math.round(W * scale)), h = Math.max(2, Math.round(H * scale)); this.scale = scale; this.took.length = 0; this.stale = !!this.asked; if (this.sheet?.width === w && this.sheet.height === h) return;
    this.sheet?.dispose(); const s = this.sheet = new THREE.WebGLRenderTarget(w, h, { samples: 4, resolveDepthBuffer: false, stencilBuffer: false, generateMipmaps: false, internalFormat: 'RGBA8', colorSpace: THREE.SRGBColorSpace });
    s.isXRRenderTarget = true; // three.js then finishes the colours in the sheet exactly as it does on the screen
    const m = this.quad.material.uniforms; m.t.value = s.texture; m.px.value.set(1 / w, 1 / h); m.k.value = scale > .95 ? .15 : .3;
  }
  draw(scene, camera) {
    const r = this.renderer, auto = r.autoClear, timed = this.watch(); r.setRenderTarget(this.sheet); r.render(scene, camera); r.setRenderTarget(null); r.autoClear = false; this.quad.render(r); r.autoClear = auto; if (timed) this.gl.endQuery(this.clock.TIME_ELAPSED_EXT);
  }
  // Now and then one picture is timed on the graphics card itself. True: this one is.
  watch() {
    const { gl, clock } = this; if (!clock) return false;
    if (this.asked) { if (!gl.getQueryParameter(this.asked, gl.QUERY_RESULT_AVAILABLE)) return false; if (!gl.getParameter(clock.GPU_DISJOINT_EXT) && !this.stale) { this.took.push(gl.getQueryParameter(this.asked, gl.QUERY_RESULT) / 1e6); if (this.took.length > 9) this.took.shift(); } gl.deleteQuery(this.asked); this.asked = null; this.stale = false; }
    if (this.beat++ % 5) return false; this.asked = gl.createQuery(); gl.beginQuery(clock.TIME_ELAPSED_EXT, this.asked); return true;
  }
  // Milliseconds the card needs for one picture, or 0 when that is not known (yet)
  get cost() { return this.took.length < 4 ? 0 : [...this.took].sort((a, b) => a - b)[this.took.length >> 1]; }
}
