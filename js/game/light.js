// Daylight for the whole game: the sky, the light that reaches each place, and the material patch that uses both.
// "Air" is a small 3D picture made once per map: how much open sky each point sees. It makes rooms, corners and ledges
// darker, for the map and for everybody who walks there, at the price of one texture read per pixel. No environment maps: they cost too much on weak GPUs.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
// Sun shadows with four reads instead of three.js's seventeen: a clean soft edge one texel wide, and much faster on weak GPUs
{ const C = THREE.ShaderChunk, a = C.shadowmap_pars_fragment.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), b = C.shadowmap_pars_fragment.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  if (a > 0 && b > a) C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF )
    vec2 sp = shadowCoord.xy * shadowMapSize - .5, sf = fract(sp), st = 1. / shadowMapSize, sb = (floor(sp) + .5) * st; sf = smoothstep(0., 1., sf);
    shadow = mix(mix(texture2DCompare(shadowMap, sb, shadowCoord.z), texture2DCompare(shadowMap, sb + vec2(st.x, 0.), shadowCoord.z), sf.x), mix(texture2DCompare(shadowMap, sb + vec2(0., st.y), shadowCoord.z), texture2DCompare(shadowMap, sb + st, shadowCoord.z), sf.x), sf.y);
  ` + C.shadowmap_pars_fragment.slice(b); }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const HAZE = new THREE.Color(0xb9bdb8);
const one = new THREE.Data3DTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1); one.needsUpdate = true;
export const U = { uAir: { value: one }, uAirMin: { value: V() }, uAirSize: { value: V(1, 1, 1) }, uCell: { value: .5 }, uSunDir: { value: V(-.5, .7, .4).normalize() }, uFlash: { value: new THREE.Vector4() }, uGrime: { value: null } };

const HEAD = /* glsl */`
uniform highp sampler3D uAir; uniform vec3 uAirMin, uAirSize, uSunDir; uniform float uCell; uniform vec4 uFlash;
vec3 skyLight(vec3 n) { float u = n.y * .5 + .5; return mix(vec3(.50, .45, .38), vec3(.80, .98, 1.22), u * u) + vec3(.34, .27, .18) * max(0., dot(n, uSunDir) * .5 + .5) * (1. - u * .5); }
vec3 skySeen(vec3 d) { float h = d.y; vec3 c = mix(vec3(.62, .63, .60), vec3(.30, .44, .62), smoothstep(0., .7, h)); c = mix(c, vec3(.20, .18, .15), smoothstep(.05, -.12, h)); return c + vec3(1., .85, .6) * pow(max(0., dot(d, uSunDir)), 24.) * .8; }
`;
const PLACE = /* glsl */`
WHERE
float air = texture(uAir, (wAt + wN * uCell * .9 - uAirMin) / uAirSize).r; air = mix(AIR_LOW, 1., air * air * (3. - 2. * air));
irradiance = skyLight(wN) * air * SKY_POWER;
if (uFlash.w > 0.) { vec3 to = uFlash.xyz - wAt; float q = dot(to, to); irradiance += vec3(1., .66, .32) * uFlash.w * max(.15, dot(wN, to) / sqrt(q + .01)) / (1. + q * .6); }
`;
// kind: 'scene' (any material, light only), 'map' (Lambert: grime and large stains), 'body' (Phong: cloth, skin, gear), 'gun' (Phong with metal and roughness per vertex)
export function lit(m, kind, o = {}) {
  const before = m.onBeforeCompile; m.onBeforeCompile = (s, r) => {
    before?.call(m, s, r); Object.assign(s.uniforms, U); m.userData.u && Object.assign(s.uniforms, m.userData.u);
    let f = HEAD.replace('AIR_LOW', '') + (kind === 'map' ? 'uniform sampler2D uGrime;\n' : 'uniform float uGloss;\n') + s.fragmentShader; if (kind === 'map') f = 'varying vec3 vWorld;\n' + f;
    f = f.replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\n' + PLACE.replace('WHERE', kind === 'map' ? 'vec3 wAt = vWorld;' : 'vec3 wAt = cameraPosition - vViewPosition * mat3(viewMatrix), wN = inverseTransformDirection(normal, viewMatrix);').replace('AIR_LOW', kind === 'map' ? '.42' : '.8').replace('SKY_POWER', '1.0'));
    if (kind === 'map') {
      s.vertexShader = 'varying vec3 vWorld;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
      // large soft stains break the repeating pattern; dirt gathers at the foot of walls and runs down from their tops
      f = f.replace('#include <map_fragment>', `#include <map_fragment>
        { float side = 1. - step(.7, abs(vFace.y)); vec4 g1 = texture2D(uGrime, mix(vWorld.xz * .043, vec2(vWorld.x + vWorld.z, vWorld.y * .3) * .13, side));
          diffuseColor.rgb *= mix(.74, 1.16, g1.r); float low = side * smoothstep(.75 + g1.g * .5, 0., mod(vWorld.y + 40., 40.)); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.55, .50, .43), low * .75);
          diffuseColor.rgb *= 1. - side * .30 * smoothstep(.52, .8, g1.b); }`);
      // The map is made of boxes, so the directions of the drawing on each face are known: much cheaper than working them out at every pixel
      const dirs = 'varying vec3 vFace, vAlong, vUpward;\n'; s.vertexShader = dirs + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFace = normal; vAlong = abs(normal.y) > .7 ? vec3(1., 0., 0.) : vec3(normal.z, 0., -normal.x); vUpward = cross(vFace, vAlong);'); f = dirs + f;
      f = f.replace('#include <normal_fragment_begin>', '').replace('#include <normal_fragment_maps>', 'vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2. - 1.; mapN.xy *= normalScale; vec3 wN = normalize(vAlong * mapN.x + vUpward * mapN.y + vFace * mapN.z), normal = normalize(mat3(viewMatrix) * wN);');
    } else if (kind !== 'scene') f = f.replace('#include <lights_phong_fragment>', '#include <lights_phong_fragment>\n' + (kind === 'gun' ? 'material.diffuseColor = diffuseColor.rgb * (1. - metal * .8); material.specularColor = mix(vec3(.04), diffuseColor.rgb, metal); material.specularShininess = exp2(1. + (1. - rough) * 8.);' : o.vertexGloss ? 'material.specularShininess = mix(5., 160., vColor.a);' : '')).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float gloss = uGloss; ${o.vertexGloss ? 'gloss = vColor.a;' : ''} ${kind === 'gun' ? 'gloss = 1. - rough;' : ''}
          vec3 e = normalize(vViewPosition), w = inverseTransformDirection(reflect(-e, normal), viewMatrix); float edge = pow(1. - clamp(dot(e, normal), 0., 1.), 4.);
          vec3 tint = ${kind === 'gun' ? 'mix(vec3(.04), diffuseColor.rgb, metal)' : 'vec3(.04)'}; reflectedLight.indirectSpecular += mix(skyLight(w) * .5, skySeen(w), gloss) * air * (tint * (.25 + gloss) + edge * (.03 + gloss * gloss * .75));
          ${o.skin ? 'float t = dot(normal, directionalLights[0].direction); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(.75, .20, .10) * directionalLights[0].color * RECIPROCAL_PI * smoothstep(-.35, .08, t) * smoothstep(.45, .08, t) * .30 * air;' : ''}
          ${o.cloth ? 'reflectedLight.indirectDiffuse += diffuseColor.rgb * edge * .35 * air;' : ''} }`);
    if (o.vertexGloss) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (vColor.a > .8) normal = nonPerturbedNormal; // glass is smooth');
    s.fragmentShader = f;
  };
  if (kind === 'scene') { /* nothing of its own */ } else if (kind === 'map') { U.uGrime.value ??= grime(); } else m.userData.u = { uGloss: { value: o.gloss ?? .2 } };
  m.customProgramCacheKey = () => 'lit' + kind + JSON.stringify([o.skin, o.cloth, o.vertexGloss, o.key]); return m;
}

// Smooth noise that repeats without a seam, 0..1
function clouds(S, f, oct, seed) {
  const out = new Float32Array(S * S); let amp = 1, sum = 0, s = seed; const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013904223 | 0) >>> 0) / 4294967296;
  for (let o = 0; o < oct; o++, f *= 2, amp *= .5) { const g = Float32Array.from({ length: f * f }, rnd); sum += amp; for (let y = 0; y < S; y++) { const v = y / S * f, j = v | 0, b = (v - j) ** 2 * (3 - 2 * (v - j)), r0 = j % f * f, r1 = (j + 1) % f * f; for (let x = 0; x < S; x++) { const u = x / S * f, i = u | 0, a = (u - i) ** 2 * (3 - 2 * (u - i)), k = (i + 1) % f; out[y * S + x] += amp * ((g[r0 + i] * (1 - a) + g[r0 + k] * a) * (1 - b) + (g[r1 + i] * (1 - a) + g[r1 + k] * a) * b); } } }
  for (let i = 0; i < out.length; i++) out[i] /= sum; return out;
}
function grime() { const S = 256, a = clouds(S, 4, 5, 3), b = clouds(S, 8, 4, 9), c = clouds(S, 6, 5, 21), d = new Uint8Array(S * S * 4); for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = Math.min(1, Math.max(0, (c[i] - .5) * 2 + .5)) * 255; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }

// Sky dome: hazy horizon, broken cloud, far rooftops and the glow around the sun. One picture, drawn once.
export function makeSky(sun) {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H), n = clouds(W, 5, 7, 77), k = clouds(W, 9, 5, 5), d = sun.clone().normalize(), mix = (a, b, t) => a + (b - a) * t, sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hz = [HAZE.r, HAZE.g, HAZE.b].map(v => new THREE.Color(v, v, v).convertLinearToSRGB().r * 255);
  for (let j = 0; j < H; j++) { const el = (.5 - (j + .5) / H) * Math.PI, y = Math.sin(el), r = Math.cos(el); for (let i = 0; i < W; i++) {
    const az = (i + .5) / W * Math.PI * 2, vx = -Math.cos(az) * r, vz = Math.sin(az) * r, s = Math.max(0, vx * d.x + y * d.y + vz * d.z), up = sm(0, .62, y); let R = mix(hz[0], 92, up), G = mix(hz[1], 128, up), B = mix(hz[2], 164, up);
    if (y > .01) { const q = 210 / (y + .16), u = ((vx * q + 5e3) | 0) % W, v = ((vz * q + 5e3) | 0) % W, m = n[v * W + u], cl = sm(.47, .66, m) * sm(.02, .22, y), sh = sm(.4, .75, k[v * W + u]); R = mix(R, mix(233, 168, sh), cl * .85); G = mix(G, mix(230, 172, sh), cl * .85); B = mix(B, mix(224, 178, sh), cl * .85); }
    const gl = s ** 6 * .28 + s ** 60 * .5 + (s > .9992 ? 1 : 0); R = mix(R, 255, Math.min(1, gl)); G = mix(G, 240, Math.min(1, gl)); B = mix(B, 212, Math.min(1, gl)); const o = (j * W + i) * 4; img.data[o] = R; img.data[o + 1] = G; img.data[o + 2] = B; img.data[o + 3] = 255; } }
  x.putImageData(img, 0, 0); let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, css = (t) => `rgb(${hz.map((v, i) => mix(v, [96, 102, 104][i], t) | 0)})`;
  for (const [t, h0, h1] of [[.16, 16, 44], [.34, 10, 34]]) { x.fillStyle = css(t); for (let i = -20; i < W;) { const w = 10 + rnd() * 34, h = h0 + rnd() * (h1 - h0) * (rnd() > .8 ? 1.35 : 1); x.fillRect(i, H / 2 - h, w, h + 60); if (rnd() > .5) x.fillRect(i + w * .3, H / 2 - h - 4, 5 + rnd() * 6, 5); if (rnd() > .75) x.fillRect(i + w * .6, H / 2 - h - 13, 1, 14); i += w + (rnd() > .65 ? rnd() * 14 : 0); } }
  const g = x.createLinearGradient(0, H / 2 - 40, 0, H / 2 + 6); g.addColorStop(0, `rgba(${hz.map(v => v | 0)},0)`); g.addColorStop(1, `rgba(${hz.map(v => v | 0)},.9)`); x.fillStyle = g; x.fillRect(0, H / 2 - 40, W, 46); x.fillStyle = css(0); x.fillRect(0, H / 2 + 6, W, H / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false })); m.frustumCulled = false; m.renderOrder = 9; m.material.transparent = false; m.name = 'sky';
  m.onBeforeRender = (r, s, cam) => { m.matrixWorld.makeScale(cam.far * .9, cam.far * .9, cam.far * .9).setPosition(cam.matrixWorld.elements[12], cam.matrixWorld.elements[13], cam.matrixWorld.elements[14]); m.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld); }; return m;
}

// Works for any map: depth pictures of it from many places in the sky, added up into the 3D picture.
let air = null;
export function bakeAir(renderer, map, bounds) {
  const size = bounds.getSize(V()).addScalar(1), min = bounds.min.clone().subScalar(.5); size.y = Math.min(size.y, 40); const cell = Math.max(.5, Math.max(size.x, size.z) / 160), w = Math.ceil(size.x / cell), d = Math.ceil(size.z / cell), h = Math.min(64, Math.ceil(size.y / cell)), N = 32;
  const rt = new THREE.WebGL3DRenderTarget(w, h, d, { depthBuffer: false }); rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter; rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.ClampToEdgeWrapping;
  const R = bounds.getSize(V()).length() / 2 + 1, mid = bounds.getCenter(V()), cam = new THREE.OrthographicCamera(-R, R, R, -R, 0, R * 2), P = Math.min(2048, Math.max(768, Math.ceil(R * 2 / .09))), shot = new THREE.WebGLRenderTarget(P, P, { depthTexture: new THREE.DepthTexture(P, P, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const scene = new THREE.Scene(); scene.children = [map]; scene.matrixWorldAutoUpdate = false; scene.overrideMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { t: { value: shot.depthTexture }, m: { value: new THREE.Matrix4() }, min: { value: min }, cell: { value: cell }, z: { value: 0 }, bias: { value: .12 / (R * 2) }, k: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform highp sampler2D t; uniform mat4 m; uniform vec3 min; uniform float cell, z, bias, k; void main() { vec4 p = m * vec4(min + vec3(gl_FragCoord.xy, z + .5) * cell, 1.); vec3 q = p.xyz * .5 + .5; gl_FragColor = vec4(step(q.z - bias, texture2D(t, q.xy).r) * k); }' });
  const quad = new FullScreenQuad(mat), was = { auto: renderer.autoClear, tone: renderer.toneMapping, sh: renderer.shadowMap.enabled, c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha() }; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.setClearColor(0, 0);
  for (let i = 0; i < d; i++) { renderer.setRenderTarget(rt, i); renderer.clear(); }
  for (let i = 0; i < N; i++) {
    const y = .12 + .86 * (i + .5) / N, a = i * 2.39996, r = Math.sqrt(1 - y * y); cam.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(R).add(mid); cam.lookAt(mid); cam.updateMatrixWorld(); renderer.autoClear = true; renderer.setRenderTarget(shot); renderer.render(scene, cam);
    mat.uniforms.m.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); mat.uniforms.k.value = (.45 + 1.1 * y) / N; renderer.autoClear = false; for (let z = 0; z < d; z++) { mat.uniforms.z.value = z; renderer.setRenderTarget(rt, z); quad.render(renderer); }
  }
  renderer.setRenderTarget(null); renderer.autoClear = was.auto; renderer.toneMapping = was.tone; renderer.shadowMap.enabled = was.sh; renderer.setClearColor(was.c, was.a); shot.depthTexture.dispose(); shot.dispose(); mat.dispose(); quad.dispose(); scene.overrideMaterial.dispose(); scene.children = [];
  air?.dispose(); air = rt; U.uAir.value = rt.texture; U.uAirMin.value.copy(min); U.uAirSize.value.set(w, h, d).multiplyScalar(cell); U.uCell.value = cell; return { w, h, d };
}
