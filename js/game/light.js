// Daylight for the whole game: the sky, the light that reaches each place, and the material patch that uses both.
// "Air" is a small 3D picture made once per map: how much open sky each point sees. It makes rooms, corners and ledges
// darker, for the map and for everybody who walks there, at the price of one texture read per pixel. No environment maps: they cost too much on weak GPUs.
// Sun shadows are two pictures: a large sharp one of the map, made once, and a small one that follows the player and holds only the people.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const HAZE = new THREE.Color(0xb9bdb8);
const one = new THREE.Data3DTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1); one.needsUpdate = true;
const none = new THREE.DepthTexture(1, 1); none.compareFunction = THREE.AlwaysCompare; none.needsUpdate = true; // no shadow anywhere
export const U = { uAir: { value: one }, uAirMin: { value: V() }, uAirSize: { value: V(1, 1, 1) }, uCell: { value: .5 }, uSunDir: { value: V(-.5, .7, .4).normalize() }, uSunColor: { value: new THREE.Color(0xffdcae).multiplyScalar(3.6) }, uFlash: { value: new THREE.Vector4() }, uClear: { value: 0 }, uGrime: { value: null },
  uShadow: { value: none }, uShadowAt: { value: new THREE.Matrix4().set(0, 0, 0, .5, 0, 0, 0, .5, 0, 0, 0, .5, 0, 0, 0, 1) }, uShadowSize: { value: new THREE.Vector2(1, 1) }, uShadowOff: { value: .05 }, uZoneAt: { value: new THREE.Matrix4() }, uZoneOn: { value: 0 }, uMoving: { value: none }, uMovingAt: { value: new THREE.Matrix4() }, uMovingOn: { value: 0 } };

export const SKY = /* glsl */`
uniform float uClear; uniform highp sampler3D uAir; uniform vec3 uAirMin, uAirSize, uSunDir; uniform float uCell; uniform vec4 uFlash;
vec3 skyLight(vec3 n) { float u = n.y * .5 + .5; return mix(vec3(.50, .45, .38), vec3(.80, .98, 1.22), u * u) + vec3(.34, .27, .18) * max(0., dot(n, uSunDir) * .5 + .5) * (1. - u * .5); }
vec3 skySeen(vec3 d) { float h = d.y; vec3 c = mix(vec3(.62, .63, .60), vec3(.30, .44, .62), smoothstep(0., .7, h)); c = mix(c, vec3(.20, .18, .15), smoothstep(.05, -.12, h)); return c + vec3(1., .85, .6) * pow(max(0., dot(d, uSunDir)), 24.) * .8; }
float airAt(vec3 p, vec3 n, float low) { float a = texture(uAir, (p + n * uCell * .9 - uAirMin) / uAirSize).r; return mix(low, 1., a * a * (3. - 2. * a)); }
vec3 flashAt(vec3 p, vec3 n) { if (uFlash.w <= 0.) return vec3(0.); vec3 to = uFlash.xyz - p; float q = dot(to, to); return vec3(1., .66, .32) * uFlash.w * max(.15, dot(n, to) / sqrt(q + .01)) / (1. + q * .6); }
`;
// Four reads that the graphics card itself blends give a soft clean edge three texels wide
export const SUN = /* glsl */`
uniform highp sampler2DShadow uShadow, uMoving; uniform mat4 uShadowAt, uZoneAt, uMovingAt; uniform vec2 uShadowSize; uniform float uMovingOn, uShadowOff, uZoneOn; uniform vec3 uSunColor;
float sunAt(vec3 p, vec3 n) {
  vec3 q = (uShadowAt * vec4(p + n * uShadowOff, 1.)).xyz;
  if (uZoneOn > 0.) { vec3 z = (uZoneAt * vec4(p + n * .06, 1.)).xyz, d = abs(z - .5); if (max(d.x, d.y) < .498) q = vec3(z.x * .5, z.yz); } // large maps: a second, sharp picture of the place where the battle is, on the left half
#ifdef LITE
  float a = texture(uShadow, q);
#else
  vec2 t = 1. / uShadowSize, uv = q.xy * uShadowSize, b = floor(uv + .5), s = uv + .5 - b; b = (b - .5) * t; vec2 w0 = 3. - 2. * s, w1 = 1. + 2. * s, o0 = ((2. - s) / w0 - 1.) * t, o1 = (s / w1 + 1.) * t;
  float a = (w0.x * w0.y * texture(uShadow, vec3(b + o0, q.z)) + w1.x * w0.y * texture(uShadow, vec3(b + vec2(o1.x, o0.y), q.z)) + w0.x * w1.y * texture(uShadow, vec3(b + vec2(o0.x, o1.y), q.z)) + w1.x * w1.y * texture(uShadow, vec3(b + o1, q.z))) * .0625;
#endif
  if (uMovingOn > 0. && a > 0.) { vec3 m = (uMovingAt * vec4(p + n * .03 + uSunDir * .08, 1.)).xyz, d = abs(m - .5); if (max(d.x, max(d.y, d.z)) < .5) a *= texture(uMoving, m); }
  return a;
}
`;
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/getShadow\( directionalShadowMap.*?vDirectionalShadowCoord\[ i \] \)/, 'sunAt( wAt, wN )');
const PLACE = /* glsl */`
float air = airAt(wAt, wN, AIR_LOW); irradiance = skyLight(wN) * air + flashAt(wAt, wN);
`;
// kind: 'scene' (any material, light only), 'body' (Phong: cloth, skin, gear), 'gun' (Phong with metal and roughness per vertex). The built-in map has its own material in surface.js.
export function lit(m, kind, o = {}) {
  const before = m.onBeforeCompile; m.onBeforeCompile = (s, r) => {
    before?.call(m, s, r); Object.assign(s.uniforms, U); m.userData.u && Object.assign(s.uniforms, m.userData.u);
    let f = SKY + SUN + 'uniform float uGloss;\n' + s.fragmentShader; f = f.replace('#include <lights_fragment_begin>', 'vec3 wAt = cameraPosition - vViewPosition * mat3(viewMatrix), wN = inverseTransformDirection(normal, viewMatrix);\n' + LIGHTS + PLACE.replace('AIR_LOW', '.8'));
    if (kind !== 'scene') f = f.replace('#include <lights_phong_fragment>', '#include <lights_phong_fragment>\n' + (kind === 'gun' ? 'material.diffuseColor = diffuseColor.rgb * (1. - metal * .8); material.specularColor = mix(vec3(.04), diffuseColor.rgb, metal); material.specularShininess = exp2(1. + (1. - rough) * 8.);' : o.vertexGloss ? 'material.specularShininess = mix(5., 160., vColor.a);' : '')).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float gloss = uGloss; ${o.vertexGloss ? 'gloss = vColor.a;' : ''} ${kind === 'gun' ? 'gloss = 1. - rough; reflectedLight.directSpecular /= 1. + 15. * max(reflectedLight.directSpecular.r, reflectedLight.directSpecular.g); /* the sun on a flat plate glints, but does not paint it white */' : ''}
          vec3 e = normalize(vViewPosition), w = inverseTransformDirection(reflect(-e, normal), viewMatrix); float edge = pow(1. - clamp(dot(e, normal), 0., 1.), 4.);
          vec3 tint = ${kind === 'gun' ? 'mix(vec3(.04), diffuseColor.rgb, metal)' : 'vec3(.04)'}; reflectedLight.indirectSpecular += mix(skyLight(w) * .5, skySeen(w), gloss) * air * (tint * (.25 + gloss) + edge * (.03 + gloss * gloss * .75));
          ${o.skin ? 'float t = dot(normal, directionalLights[0].direction); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(.75, .20, .10) * directionalLights[0].color * RECIPROCAL_PI * smoothstep(-.35, .08, t) * smoothstep(.45, .08, t) * .30 * air;' : ''}
          ${o.cloth ? 'reflectedLight.indirectDiffuse += diffuseColor.rgb * edge * .35 * air;' : ''} }`);
    if (o.vertexGloss) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (vColor.a > .8) normal = nonPerturbedNormal; // glass is smooth');
    s.fragmentShader = f;
  };
  if (kind !== 'scene') m.userData.u = { uGloss: { value: o.gloss ?? .2 } };
  m.customProgramCacheKey = () => 'lit' + kind + JSON.stringify([o.skin, o.cloth, o.vertexGloss, o.key]); return m;
}

// Smooth noise that repeats without a seam, 0..1
function clouds(S, f, oct, seed) {
  const out = new Float32Array(S * S); let amp = 1, sum = 0, s = seed; const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013904223 | 0) >>> 0) / 4294967296;
  for (let o = 0; o < oct; o++, f *= 2, amp *= .5) {
    const wide = new Float64Array(f * S), g = new Float32Array(f); sum += amp; // every line of random numbers is stretched to the full width once, and each row of the picture mixes two such lines
    for (let j = 0; j < f; j++) { for (let i = 0; i < f; i++) g[i] = rnd(); for (let x = 0; x < S; x++) { const u = x / S * f, i = u | 0, a = (u - i) ** 2 * (3 - 2 * (u - i)); wide[j * S + x] = g[i] * (1 - a) + g[(i + 1) % f] * a; } }
    for (let y = 0; y < S; y++) { const v = y / S * f, j = v | 0, b = (v - j) ** 2 * (3 - 2 * (v - j)), c = 1 - b, p = j % f * S, q = (j + 1) % f * S, to = y * S; for (let x = 0; x < S; x++) out[to + x] += amp * (wide[p + x] * c + wide[q + x] * b); }
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum; return out;
}
export function grime() { const S = 256, a = clouds(S, 4, 5, 3), b = clouds(S, 8, 4, 9), c = clouds(S, 6, 5, 21), d = new Uint8Array(S * S * 4); for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = Math.min(1, Math.max(0, (c[i] - .5) * 2 + .5)) * 255; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }

// Sky dome: hazy horizon, broken cloud, far rooftops and the glow around the sun. One picture, drawn once.
export function makeSky(sun) {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H), n = clouds(W, 5, 7, 77), k = clouds(W, 9, 5, 5), d = sun.clone().normalize(), mix = (a, b, t) => a + (b - a) * t, sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hz = [HAZE.r, HAZE.g, HAZE.b].map(v => new THREE.Color(v, v, v).convertLinearToSRGB().r * 255);
  const east = Float64Array.from({ length: W }, (_, i) => -Math.cos((i + .5) / W * Math.PI * 2)), north = Float64Array.from({ length: W }, (_, i) => Math.sin((i + .5) / W * Math.PI * 2));
  for (let j = 0; j < H; j++) { const el = (.5 - (j + .5) / H) * Math.PI, y = Math.sin(el), r = Math.cos(el), up = sm(0, .62, y), R0 = mix(hz[0], 92, up), G0 = mix(hz[1], 128, up), B0 = mix(hz[2], 164, up); for (let i = 0; i < W; i++) {
    const vx = east[i] * r, vz = north[i] * r, s = Math.max(0, vx * d.x + y * d.y + vz * d.z); let R = R0, G = G0, B = B0;
    if (y > .01) { const q = 210 / (y + .16), u = ((vx * q + 5e3) | 0) % W, v = ((vz * q + 5e3) | 0) % W, m = n[v * W + u], cl = sm(.47, .66, m) * sm(.02, .22, y), sh = sm(.4, .75, k[v * W + u]); R = mix(R, mix(233, 168, sh), cl * .85); G = mix(G, mix(230, 172, sh), cl * .85); B = mix(B, mix(224, 178, sh), cl * .85); }
    const gl = s ** 6 * .28 + (s > .6 ? s ** 60 * .5 : 0) + (s > .9992 ? 1 : 0); R = mix(R, 255, Math.min(1, gl)); G = mix(G, 240, Math.min(1, gl)); B = mix(B, 212, Math.min(1, gl)); const o = (j * W + i) * 4; img.data[o] = R; img.data[o + 1] = G; img.data[o + 2] = B; img.data[o + 3] = 255; } }
  x.putImageData(img, 0, 0); let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, css = (t) => `rgb(${hz.map((v, i) => mix(v, [96, 102, 104][i], t) | 0)})`;
  for (const [t, h0, h1] of [[.16, 16, 44], [.34, 10, 34]]) { x.fillStyle = css(t); for (let i = -20; i < W;) { const w = 10 + rnd() * 34, h = h0 + rnd() * (h1 - h0) * (rnd() > .8 ? 1.35 : 1); x.fillRect(i, H / 2 - h, w, h + 60); if (rnd() > .5) x.fillRect(i + w * .3, H / 2 - h - 4, 5 + rnd() * 6, 5); if (rnd() > .75) x.fillRect(i + w * .6, H / 2 - h - 13, 1, 14); i += w + (rnd() > .65 ? rnd() * 14 : 0); } }
  const g = x.createLinearGradient(0, H / 2 - 40, 0, H / 2 + 6); g.addColorStop(0, `rgba(${hz.map(v => v | 0)},0)`); g.addColorStop(1, `rgba(${hz.map(v => v | 0)},.9)`); x.fillStyle = g; x.fillRect(0, H / 2 - 40, W, 46); x.fillStyle = css(0); x.fillRect(0, H / 2 + 6, W, H / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false })); m.frustumCulled = false; m.renderOrder = 9; m.material.transparent = false; m.name = 'sky';
  m.onBeforeRender = (r, s, cam) => { m.matrixWorld.makeScale(cam.far * .9, cam.far * .9, cam.far * .9).setPosition(cam.matrixWorld.elements[12], cam.matrixWorld.elements[13], cam.matrixWorld.elements[14]); m.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld); }; return m;
}

// The map in one plain material, for pictures that only ask how far things are. Prepared maps bring a material for leaves and fences, and a simple shape of what is far.
function dark(map, look, simple) {
  const scene = new THREE.Scene(), plain = new THREE.MeshBasicMaterial(look), was = []; scene.children = [map]; scene.matrixWorldAutoUpdate = false;
  map.traverse(o => { if (!o.isMesh) return; const { far, near, dark, glass } = o.userData; was.push([o, o.material, o.visible, o.frustumCulled]); o.material = dark ?? plain; o.visible = !glass && !(simple ? far : near); }); return { scene, done() { for (const [o, m, v, c] of was) { o.material = m; o.visible = v; o.frustumCulled = c; } plain.dispose(); scene.children = []; } };
}
// Works for any map: depth pictures of it from many places in the sky, added up into the 3D picture.
let air = null;
// area: the part of the map that gets it (large maps), fine: how many cells along the longer side
export function bakeAir(renderer, map, bounds, area = bounds, fine = 160) {
  const size = area.getSize(V()).addScalar(1), min = area.min.clone().subScalar(.5); size.y = Math.min(size.y, 40); const cell = Math.max(.5, Math.max(size.x, size.z) / fine), w = Math.ceil(size.x / cell), d = Math.ceil(size.z / cell), h = Math.min(64, Math.ceil(size.y / cell)), N = 32;
  const rt = new THREE.WebGL3DRenderTarget(w, h, d, { depthBuffer: false, format: THREE.RedFormat }); rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter; rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.ClampToEdgeWrapping;
  const R = bounds.getSize(V()).length() / 2 + 1, mid = bounds.getCenter(V()), cam = new THREE.OrthographicCamera(-R, R, R, -R, 0, R * 2), P = Math.min(2048, Math.max(768, Math.ceil(R * 2 / .09))), shot = new THREE.WebGLRenderTarget(P, P, { depthTexture: new THREE.DepthTexture(P, P, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const { scene, done } = dark(map, { side: THREE.DoubleSide }, true);
  const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { t: { value: shot.depthTexture }, m: { value: new THREE.Matrix4() }, min: { value: min }, cell: { value: cell }, z: { value: 0 }, bias: { value: Math.max(.12, R * 2 / P * 1.2) / (R * 2) }, k: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform highp sampler2D t; uniform mat4 m; uniform vec3 min; uniform float cell, z, bias, k; void main() { vec4 p = m * vec4(min + vec3(gl_FragCoord.xy, z + .5) * cell, 1.); vec3 q = p.xyz * .5 + .5; gl_FragColor = vec4(step(q.z - bias, texture2D(t, q.xy).r) * k); }' });
  const quad = new FullScreenQuad(mat), was = { auto: renderer.autoClear, tone: renderer.toneMapping, sh: renderer.shadowMap.enabled, c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha() }; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.setClearColor(0, 0);
  for (let i = 0; i < d; i++) { renderer.setRenderTarget(rt, i); renderer.clear(); }
  for (let i = 0; i < N; i++) {
    const y = .12 + .86 * (i + .5) / N, a = i * 2.39996, r = Math.sqrt(1 - y * y); cam.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(R).add(mid); cam.lookAt(mid); cam.updateMatrixWorld(); renderer.autoClear = true; renderer.setRenderTarget(shot); renderer.render(scene, cam);
    mat.uniforms.m.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); mat.uniforms.k.value = (.45 + 1.1 * y) / N; renderer.autoClear = false; for (let z = 0; z < d; z++) { mat.uniforms.z.value = z; renderer.setRenderTarget(rt, z); quad.render(renderer); }
  }
  renderer.setRenderTarget(null); renderer.autoClear = was.auto; renderer.toneMapping = was.tone; renderer.shadowMap.enabled = was.sh; renderer.setClearColor(was.c, was.a); shot.depthTexture.dispose(); shot.dispose(); mat.dispose(); quad.dispose(); done();
  air?.dispose(); air = rt; U.uAir.value = rt.texture; U.uAirMin.value.copy(min); U.uAirSize.value.set(w, h, d).multiplyScalar(cell); U.uCell.value = cell; return { w, h, d };
}

// The shadow of the map itself. It never moves, so it is drawn once, as sharp as memory allows.
let cast = null;
export function bakeSun(renderer, map, bounds, S, zone = null) {
  const { scene, done } = dark(map, { side: THREE.DoubleSide, colorWrite: false }), on = renderer.shadowMap.enabled, W = zone ? S * 2 : S, depthTexture = new THREE.DepthTexture(W, S, THREE.UnsignedShortType); depthTexture.compareFunction = THREE.LessEqualCompare; depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
  const rt = new THREE.WebGLRenderTarget(W, S, { depthTexture, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); renderer.shadowMap.enabled = false; renderer.setRenderTarget(rt); renderer.clear(); const auto = renderer.autoClear; renderer.autoClear = false;
  const shoot = (b, x, w, into) => {
    const cam = new THREE.OrthographicCamera(), c = bounds.getCenter(V()), p = V(), box = new THREE.Box3(), deep = new THREE.Box3(); cam.position.copy(c).addScaledVector(U.uSunDir.value, bounds.getSize(V()).length()); cam.lookAt(c); cam.updateMatrixWorld();
    for (const [from, to] of [[b, box], [bounds, deep]]) for (let i = 0; i < 8; i++) to.expandByPoint(p.set(i & 1 ? from.min.x : from.max.x, i & 2 ? from.min.y : from.max.y, i & 4 ? from.min.z : from.max.z).applyMatrix4(cam.matrixWorldInverse));
    Object.assign(cam, { left: box.min.x - .5, right: box.max.x + .5, bottom: box.min.y - .5, top: box.max.y + .5, near: -deep.max.z - .5, far: -deep.min.z + .5 }); cam.updateProjectionMatrix(); rt.viewport.set(x, 0, w, S); rt.scissor.set(x, 0, w, S); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(scene, cam);
    into.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse); return (box.max.x - box.min.x) / w;
  };
  if (zone) shoot(zone, 0, S, U.uZoneAt.value); const texel = shoot(bounds, zone ? S : 0, S, U.uShadowAt.value); if (zone) U.uShadowAt.value.premultiply(new THREE.Matrix4().set(.5, 0, 0, .5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  renderer.autoClear = auto; renderer.setRenderTarget(null); renderer.shadowMap.enabled = on; done(); cast?.depthTexture.dispose(); cast?.dispose(); cast = rt; U.uShadow.value = depthTexture; U.uShadowSize.value.set(W, S); U.uZoneOn.value = zone ? 1 : 0; U.uShadowOff.value = zone ? Math.max(.05, texel * 1.6) : .05;
}
// The people: a small picture of what stands near the camera, drawn again as they move
export class Moving {
  constructor(sun, S = 1024, R = 26) {
    this.sun = sun; this.R = R; this.texel = R * 2 / S; const depthTexture = new THREE.DepthTexture(S, S, THREE.UnsignedShortType); depthTexture.compareFunction = THREE.LessEqualCompare; depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
    sun.castShadow = true; sun.shadow.mapSize.set(S, S); sun.shadow.map = new THREE.WebGLRenderTarget(S, S, { depthTexture, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 100 }); sun.shadow.camera.updateProjectionMatrix();
    this.depth = depthTexture; U.uMovingAt.value = sun.shadow.matrix; const m = new THREE.Matrix4().lookAt(U.uSunDir.value, V(), V(0, 1, 0)); this.right = V(); this.up = V(); m.extractBasis(this.right, this.up, V()); this.at = V();
  }
  on(yes) { U.uMovingOn.value = yes ? 1 : 0; U.uMoving.value = yes ? this.depth : none; }
  // Moves in whole texels, so the edges do not shimmer
  aim(camera, ahead = 18) { const { at, right, up, texel, sun } = this; camera.getWorldDirection(at); at.y = 0; at.normalize().multiplyScalar(ahead).add(camera.position); for (const d of [right, up]) { const v = at.dot(d); at.addScaledVector(d, Math.round(v / texel) * texel - v); } sun.target.position.copy(at); sun.position.copy(at).addScaledVector(U.uSunDir.value, 50); }
}
