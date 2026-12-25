// Weapon models. Most come from files (steel.js); what the files do not have, and every weapon whose file did not arrive, is built here in code. Barrel towards -Z, Y up, metres. Each weapon has three parts that move on their own:
// body, mag (magazine, or the shell in hand) and bolt (bolt, slide or pump). One material for everything, so a part is one draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { settings } from '../core/settings.js';
import { lit } from './light.js';
import { picks } from '../core/attachments.js';
import { WEAPONS } from '../core/weapons.js';
import { arsenal } from './arsenal.js';
import { steel, loadSteel, arrived } from './steel.js';
import { Skins, LOOK, HOME, uniforms } from './skins.js';

// colour, metalness, roughness
const MAT = { steel: [0x2c3337, .85, .34], black: [0x14181a, .4, .5], alloy: [0x3a4549, .65, .42], poly: [0x1c2123, 0, .72], tan: [0x6f5735, 0, .66], wood: [0x6b3a1b, 0, .42], brass: [0xc9973f, .95, .25], red: [0x9c2018, 0, .45], glass: [0x122a38, .9, .08], white: [0xe8eee6, 0, .5],
  matte: [0x34393c, .35, .52], park: [0x373e42, .6, .46], syn: [0x2b3033, 0, .58], alu: [0x5a6063, .7, .5], lamin: [0x5a2b13, 0, .4], leath: [0x3a2a1e, 0, .7] };
const COLOUR = `float metal, rough; gunX = dFdx(vColor.xy); gunY = dFdy(vColor.xy); bool skin = vSurf.x < -.5;
if (skin) { vec3 c; gunSkin(vColor, c, metal, rough); diffuseColor.rgb *= c; }
else { float grain = n3(vAt * vec3(90., 90., 34.) + 40.); metal = vSurf.x; rough = clamp(vSurf.y + (grain - .5) * .22, .05, 1.); diffuseColor.rgb *= vColor * (.84 + .32 * grain); }`, BEND = '#include <normal_fragment_maps>\nif (skin) normal = gunBend(-vViewPosition, normal);';
// Metalness and roughness come from the vertices; a little noise breaks up flat surfaces. A weapon from a file takes everything from its pictures (skins.js).
function paint(u) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: .8 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); s.vertexShader = 'attribute vec2 surf; varying vec2 vSurf; varying vec3 vAt;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vAt = position;');
    s.fragmentShader = LOOK + `varying vec2 vSurf; varying vec3 vAt;
      float h3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1)), f.x), f.y), f.z); }\n` + s.fragmentShader
      .replace('#include <color_fragment>', COLOUR).replace('#include <normal_fragment_maps>', BEND).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;');
  };
  return m;
}
// The same surface for the game itself, without an environment map (light.js works out a cheap reflection of the sky)
function paintFast(u) {
  const m = new THREE.MeshPhongMaterial({ vertexColors: true }); m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); s.vertexShader = 'attribute vec2 surf; varying vec2 vSurf; varying vec3 vAt;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vAt = position;');
    s.fragmentShader = LOOK + `varying vec2 vSurf; varying vec3 vAt;
      float h3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1)), f.x), f.y), f.z); }\n` + s.fragmentShader
      .replace('#include <color_fragment>', COLOUR).replace('#include <normal_fragment_maps>', BEND);
  }; return lit(m, 'gun');
}
const inGame = uniforms(); let skins, plain = false; export const gunMaterial = paintFast(inGame);
// First the shapes, then the small pictures of all of them. False when something is missing: those weapons are built in code.
export async function loadWeapons(renderer, tell) {
  skins = new Skins(renderer, inGame); const all = await loadSteel(tell); try { await skins.open(); } catch (e) { console.warn('weapon pictures', e); plain = true; return false; } return all;
}
const lensMaterial = new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: .09, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });

class Kit {
  parts = { body: [], mag: [], bolt: [] };
  constructor(far) { this.far = far; }
  tag = null; // the upgrade slot the next pieces belong to, for the pictures on the equipment screen
  as(slot, f) { this.tag = slot; const v = f(); this.tag = null; return v; }
  add(part, mat, g, edges) {
    if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat; } g.deleteAttribute('uv');
    const [hex, metal, rough] = MAT[mat], c = new THREE.Color(hex), n = g.attributes.position.count, nor = g.attributes.normal, col = new Float32Array(n * 3), surf = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const bevel = edges && Math.abs(nor.getX(i)) > .3 && Math.abs(nor.getX(i)) < .9, k = bevel ? 1.7 : 1; col.set([c.r * k, c.g * k, c.b * k], i * 3); surf.set([metal, bevel ? rough * .8 : rough], i * 2); } // worn edges catch the light
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('surf', new THREE.BufferAttribute(surf, 2)); g.tag = this.tag ?? (part === 'mag' ? 'mag' : null); this.parts[part].push(g); return this;
  }
  // A part from a file (steel.js)
  put(part, g, tag) { g.tag = tag ?? this.tag; this.parts[part].push(g); return this; }
  // Side outline [[z, y], ...] cut from a plate w thick, with bevelled edges and perhaps holes
  cut(part, mat, pts, w, x = 0, holes = []) {
    const flat = l => l.map(([z, y]) => new THREE.Vector2(z, y)), s = new THREE.Shape(flat(pts)); for (const h of holes) s.holes.push(new THREE.Path(flat(h))); const b = Math.min(.0035, w * .22), g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 });
    g.translate(0, 0, b - w / 2); g.rotateY(-Math.PI / 2); g.translate(x, 0, 0); return this.add(part, mat, g, true);
  }
  box(part, mat, w, h, d, x, y, z, rx = 0) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); g.translate(x, y, z); return this.add(part, mat, g); }
  rod(part, mat, r, z0, z1, y = 0, x = 0, r1 = r, seg = 14) { const g = new THREE.CylinderGeometry(r1, r, z1 - z0, seg); g.rotateX(Math.PI / 2); g.translate(x, y, (z0 + z1) / 2); return this.add(part, mat, g); } // r at z0, r1 at z1
  ball(part, mat, r, x, y, z) { const g = new THREE.SphereGeometry(r, 10, 8); g.translate(x, y, z); return this.add(part, mat, g); }
  // Open tube you can look through
  ring(part, mat, out, inn, z0, z1, y, x = 0, seg = 20) { const g = new THREE.LatheGeometry([[inn, z0], [out, z0], [out, z1], [inn, z1], [inn, z0]].map(([a, b]) => new THREE.Vector2(a, b)), seg); g.rotateX(Math.PI / 2); g.translate(x, y, 0); const f = g.toNonIndexed(); f.computeVertexNormals(); g.dispose(); return this.add(part, mat, f); }
  rail(z0, z1, y, part = 'body') { this.box(part, 'black', .018, .006, z1 - z0, 0, y + .003, (z0 + z1) / 2); for (let z = z0 + .006; z < z1; z += .019) this.box(part, 'black', .022, .005, .01, 0, y + .0085, z); return this; }
  slots(mat, w, h, d, x, y, zs) { for (const z of zs) for (const s of [-1, 1]) this.box('body', mat, w, h, d, s * x, y, z); return this; }
  guard(z0, z1, y0, y1) { return this.box('body', 'black', .012, .004, z1 - z0, 0, y1, (z0 + z1) / 2).box('body', 'black', .012, y0 - y1, .004, 0, (y0 + y1) / 2, z0).box('body', 'steel', .006, .026, .006, 0, (y0 + y1) / 2 + .006, (z0 + z1) / 2 + .004, -.25); }
}
const lower = (pts, top, k, slant = .3) => pts.map(([z, y]) => y < top ? [z + (y - top) * (k - 1) * slant, top + (y - top) * k] : [z, y]); // longer or shorter magazine

// Sights. y = top of the rail. Each returns the height of the line of sight and, for a red dot, where its lens is.
function irons(k, y, rear, front, part = 'body') {
  const h = y + .03; k.ring(part, 'black', .0125, .0098, rear - .003, rear + .003, h).box(part, 'black', .02, .018, .012, 0, y + .01, rear).box(part, 'black', .003, .024, .008, -.0155, y + .022, rear).box(part, 'black', .003, .024, .008, .0155, y + .022, rear);
  k.box(part, 'black', .024, .012, .016, 0, y + .006, front).box(part, 'steel', .0026, .022, .003, 0, y + .019, front).box(part, 'white', .0026, .004, .0034, 0, y + .028, front); for (const s of [-1, 1]) k.box(part, 'black', .003, .034, .01, s * .013, y + .024, front, 0); return { line: h };
}
function reflex(k, y, z, part = 'body', s = 1) {
  const h = y + .034 * s, w = .027 * s, t = .021 * s; k.box(part, 'black', .032 * s, .012 * s, .062 * s, 0, y + .005 * s, z + .012 * s).box(part, 'steel', .008, .009, .012, .02 * s, y + .008 * s, z + .02 * s);
  for (const d of [-1, 1]) k.box(part, 'black', .004 * s, t * 2, .016 * s, d * w, h, z); k.box(part, 'black', w * 2 + .004 * s, .004 * s, .02 * s, 0, h + t, z).box(part, 'black', w * 2 + .004 * s, .004 * s, .016 * s, 0, h - t, z); return { line: h, dot: { z, w: w - .003, h: t - .003 } };
}
function scope(k, y, z0, z1, r, big) {
  const h = y + r + .02; k.rod('body', 'black', r * .66, z0 + .05, z1 - .05, h, 0, r * .66, k.far ? 14 : 36).rod('body', 'black', r * big, z0, z0 + .05, h, 0, r * big, k.far ? 14 : 36).rod('body', 'black', r * big, z0 + .05, z0 + .075, h, 0, r * .66, k.far ? 14 : 36).rod('body', 'black', r * .66, z1 - .07, z1 - .05, h, 0, r * .95, k.far ? 14 : 36).rod('body', 'black', r * .95, z1 - .05, z1, h, 0, r * .95, k.far ? 14 : 36);
  k.rod('body', 'glass', r * big * .88, z0 - .0015, z0, h, 0, r * big * .88, k.far ? 14 : 36).rod('body', 'glass', r * .8, z1, z1 + .0015, h, 0, r * .8, k.far ? 14 : 36); const m = (z0 + z1) / 2;
  k.box('body', 'steel', .02, .02, .024, 0, h + r * .66 + .004, m).box('body', 'steel', .02, .02, .024, r * .66 + .004, h, m); for (const z of [m - .055, m + .05]) k.ring('body', 'steel', r * .66 + .005, r * .6, z - .009, z + .009, h).box('body', 'steel', .022, h - r * .6 - y, .018, 0, (y + h - r * .6) / 2, z);
  return { line: h };
}
// Muzzle end: longer barrel, silencer or choke. Returns the z of the tip.
function muzzle(k, type, r, z, y, brake) {
  if (type === 'long') { k.rod('body', 'steel', r, z - .11, z + .01, y); z -= .11; }
  if (type === 'quiet') { k.rod('body', 'black', .0205, z - .19, z + .015, y, 0, .0205, 20).rod('body', 'steel', .0215, z - .02, z - .008, y, 0, .0215, 20).rod('body', 'steel', .015, z - .1925, z - .19, y); for (let i = 0; i < 5; i++) k.ring('body', 'steel', .0211, .02, z - .165 + i * .026, z - .16 + i * .026, y); return z - .192; }
  if (type === 'choke') { k.rod('body', 'steel', r + .006, z - .05, z + .02, y, 0, r + .003).ring('body', 'black', r + .0065, r, z - .03, z - .02, y); return z - .05; }
  if (brake) { k.rod('body', 'black', r + .006, z - .055, z, y); for (const d of [.012, .026, .04]) k.box('body', 'steel', r * 2 + .0135, .006, .007, 0, y, z - .055 + d); return z - .055; } return z;
}
const MAKE = {
  shaham(k, p) {
    k.cut('body', 'alloy', [[-.2, -.004], [-.2, .044], [.185, .044], [.2, .03], [.2, -.004]], .05).cut('body', 'black', [[-.115, 0], [.2, 0], [.2, -.028], [.16, -.044], [.0, -.046], [-.004, -.078], [-.1, -.078], [-.112, -.04]], .043);
    k.cut('body', 'tan', [[-.47, -.012], [-.47, .036], [-.455, .046], [-.198, .046], [-.198, -.036], [-.44, -.036]], .054).slots('black', .003, .013, .042, .0262, .018, [-.42, -.36, -.3, -.24]).slots('black', .003, .007, .042, .0262, -.014, [-.42, -.36, -.3, -.24]);
    k.as('barrel', () => k.rod('body', 'steel', .0105, -.61, -.2, .012)).rod('body', 'steel', .006, -.52, -.46, .033).box('body', 'black', .026, .042, .026, 0, .02, -.515).rail(-.455, .175, .044);
    k.box('body', 'black', .002, .024, .076, .0246, .02, .038).box('body', 'steel', .003, .01, .02, -.0225, -.02, .1).rod('body', 'steel', .005, -.001, .003, -.02, .0215).box('body', 'black', .006, .012, .03, .024, .008, .1);
    k.box('bolt', 'steel', .003, .017, .07, .0252, .021, .038).box('bolt', 'steel', .013, .009, .016, -.031, .03, -.02).box('bolt', 'black', .006, .012, .02, -.038, .03, -.02);
    k.cut('body', 'tan', [[.092, -.04], [.15, -.04], [.186, -.142], [.18, -.154], [.137, -.158], [.112, -.09]], .036).slots('black', .002, .004, .03, .0177, -.1, [.142]).slots('black', .002, .004, .03, .0177, -.115, [.147]).slots('black', .002, .004, .03, .0177, -.13, [.152]).guard(.018, .096, -.046, -.08);
    k.rod('body', 'steel', .0155, .2, .36, .008);
    k.tag = 'stock'; if (p.grip === 'light') k.box('body', 'steel', .008, .008, .13, .011, -.03, .325, .42).box('body', 'steel', .008, .008, .13, -.011, -.03, .325, .42).cut('body', 'black', [[.378, .03], [.4, .03], [.405, -.095], [.385, -.095]], .034);
    else k.cut('body', 'tan', [[.235, .03], [.395, .034], [.4, -.1], [.372, -.104], [.318, -.034], [.235, -.018]], .042).cut('body', 'black', [[.395, .036], [.41, .034], [.414, -.1], [.399, -.104]], .038).slots('black', .002, .01, .05, .0207, .006, [.31]); k.tag = null;
    const n = { std: 1, big: 1.32, fast: .84 }[p.mag]; k.cut('mag', 'black', lower([[-.095, -.05], [-.012, -.05], [-.02, -.12], [-.04, -.18], [-.062, -.222], [-.14, -.196], [-.118, -.15], [-.102, -.1]], -.05, n), .027);
    for (const y of [-.11, -.145, -.18]) k.box('mag', 'steel', .0285, .004, .058, 0, -.05 + (y + .05) * n, -.066 + (y + .11) * .35 * n, -.24); if (p.mag === 'fast') k.box('mag', 'tan', .03, .03, .04, 0, -.19, -.1, -.35);
    k.tag = 'fore'; if (p.grip === 'fore') k.cut('body', 'black', [[-.42, -.034], [-.26, -.034], [-.3, -.07], [-.33, -.076], [-.4, -.046]], .03); k.tag = null;
    const s = k.as('sight', () => p.sight === 'iron' ? irons(k, .055, .13, -.43) : p.sight === 'dot' ? reflex(k, .055, .09) : scope(k, .055, -.12, .15, .024, 1.1));
    return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0105, -.61, .012, true)), bore: .012, port: [.03, .022, .03], slide: .06, grip: [0, -.085, .125], fore: [0, p.grip === 'fore' ? -.05 : -.03, p.grip === 'fore' ? -.33 : -.29], magAt: [0, -.17, -.07], charge: [-.045, .03, -.02], butt: .4 };
  },
  tzira(k, p) {
    k.cut('body', 'black', [[-.17, -.03], [-.17, .034], [-.155, .044], [.17, .044], [.185, .03], [.185, -.022], [.13, -.034], [-.06, -.036]], .05).cut('body', 'poly', [[-.125, -.03], [-.045, -.03], [-.052, -.078], [-.126, -.078]], .038);
    k.cut('body', 'tan', [[-.29, -.02], [-.29, .03], [-.17, .034], [-.17, -.034], [-.275, -.034]], .046).slots('black', .003, .012, .026, .0222, .006, [-.262, -.224, -.187]).rail(-.28, .165, .044); k.as('barrel', () => k.rod('body', 'steel', .0105, -.32, -.2, .01));
    k.box('body', 'steel', .002, .022, .06, .0246, .02, .0).box('bolt', 'alloy', .003, .015, .052, .0254, .02, .0).box('bolt', 'steel', .014, .009, .013, -.031, .026, -.1).ball('bolt', 'black', .008, -.04, .026, -.1).box('body', 'steel', .003, .01, .018, -.0258, -.012, .075);
    k.cut('body', 'poly', [[.06, -.03], [.115, -.03], [.143, -.13], [.136, -.14], [.098, -.142], [.078, -.08]], .035).slots('black', .002, .004, .028, .0172, -.09, [.105]).slots('black', .002, .004, .028, .0172, -.105, [.109]).slots('black', .002, .004, .028, .0172, -.12, [.113]).guard(-.03, .064, -.034, -.07);
    k.tag = 'stock'; if (p.grip === 'light') k.box('body', 'black', .034, .05, .008, 0, .005, .189); else k.rod('body', 'steel', .0055, .18, .335, .012, .019).rod('body', 'steel', .0055, .18, .335, .012, -.019).cut('body', 'black', [[.328, .034], [.344, .034], [.35, -.085], [.336, -.088]], .046).box('body', 'black', .044, .01, .03, 0, .012, .2); k.tag = null;
    const n = { std: 1, big: 1.3, fast: .84 }[p.mag]; k.cut('mag', 'steel', lower([[-.113, -.05], [-.058, -.05], [-.064, -.14], [-.078, -.235], [-.134, -.224], [-.12, -.14]], -.05, n, .12), .025); for (const y of [-.12, -.15, -.18]) k.box('mag', 'black', .0265, .004, .04, 0, -.05 + (y + .05) * n, -.092 + (y + .12) * .12); k.box('mag', 'black', .03, .01, .062, 0, -.05 - .185 * n, -.107, -.18);
    if (p.mag === 'fast') k.box('mag', 'tan', .029, .028, .036, 0, -.2, -.1, -.15);
    k.tag = 'fore'; if (p.grip === 'fore') k.cut('body', 'black', [[-.275, -.032], [-.18, -.032], [-.205, -.072], [-.235, -.076]], .03); k.tag = null;
    const s = k.as('sight', () => p.sight === 'iron' ? irons(k, .055, .13, -.265) : reflex(k, .055, .08));
    return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0105, -.32, .01, false)), bore: .01, port: [.03, .022, 0], slide: .05, grip: [0, -.08, .09], fore: [0, p.grip === 'fore' ? -.055 : -.03, -.225], magAt: [0, -.18, -.095], charge: [-.048, .026, -.1], butt: .34 };
  },
  raam(k, p) {
    k.cut('body', 'steel', [[-.14, -.04], [-.14, .036], [.09, .04], [.14, .026], [.16, -.004], [.15, -.034], [.1, -.044]], .046).box('body', 'black', .002, .02, .074, .0232, .012, -.03); k.as('barrel', () => k.rod('body', 'steel', .0145, -.66, -.14, .02, 0, .0145, 18).ring('body', 'black', .0147, .0118, -.663, -.655, .02));
    const tube = { std: -.55, big: -.63, fast: -.5 }[p.mag]; k.tag = 'mag'; k.rod('body', 'steel', .0135, tube, -.14, -.012, 0, .0135, 16).rod('body', 'black', .0148, tube - .012, tube + .006, -.012, 0, .0148, 16).box('body', 'black', .012, .04, .016, 0, .004, tube + .03); if (p.mag === 'fast') for (let i = 0; i < 4; i++) k.rod('body', 'red', .0085, -.02, .035, .024 - i * .017, -.031).rod('body', 'brass', .0088, .02, .036, .024 - i * .017, -.031); k.tag = null;
    k.box('body', 'black', .007, .004, .5, 0, .0375, -.4); for (let z = -.63; z < -.16; z += .05) k.box('body', 'black', .005, .005, .008, 0, .035, z);
    k.rod('bolt', 'wood', .0265, -.43, -.25, -.014, 0, .0265, 16).rod('bolt', 'wood', .021, -.445, -.43, -.014, 0, .0265, 16); for (let i = 0; i < 8; i++) k.ring('bolt', 'black', .0272, .025, -.415 + i * .021, -.411 + i * .021, -.014, 0, 16); k.box('bolt', 'steel', .004, .008, .11, .0165, -.012, -.2).box('bolt', 'steel', .004, .008, .11, -.0165, -.012, -.2);
    k.tag = 'stock'; if (p.grip === 'light') k.cut('body', 'poly', [[.13, .02], [.17, -.0], [.21, -.04], [.235, -.13], [.19, -.14], [.17, -.07], [.13, -.038]], .036); else k.cut('body', 'wood', [[.13, .022], [.18, .002], [.24, -.006], [.405, .012], [.41, -.108], [.38, -.114], [.25, -.066], [.2, -.062], [.13, -.038]], .042).cut('body', 'black', [[.405, .014], [.422, .013], [.427, -.11], [.41, -.11]], .039); k.tag = null;
    k.guard(.03, .115, -.042, -.074); k.rod('mag', 'red', .0098, -.045, .008, -.052).rod('mag', 'brass', .0102, .006, .02, -.052);
    k.tag = 'fore'; if (p.grip === 'fore') k.cut('bolt', 'black', [[-.4, -.036], [-.28, -.036], [-.31, -.078], [-.345, -.082]], .028); k.tag = null;
    k.tag = 'sight'; let s; if (p.sight === 'dot') { k.rail(-.12, .1, .037); s = reflex(k, .048, .04); } else { k.box('body', 'black', .022, .008, .012, 0, .042, .07); for (const d of [-1, 1]) k.box('body', 'black', .006, .011, .01, d * .0085, .051, .07); k.box('body', 'black', .006, .012, .008, 0, .044, -.64).ball('body', 'brass', .0038, 0, .053, -.64); s = { line: .054 }; } k.tag = null;
    return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0145, -.66, .02, false)), bore: .02, port: [.03, .014, -.03], slide: .1, pump: true, tube: true, grip: [0, -.045, .185], fore: [0, p.grip === 'fore' ? -.062 : -.04, -.34], magAt: [0, -.075, -.02], charge: [0, -.04, -.34], butt: .41 };
  },
  ofek(k, p) {
    k.cut('body', 'tan', [[-.32, -.03], [-.32, .008], [-.29, .018], [.17, .018], [.17, -.036], [.08, -.046], [-.11, -.046], [-.14, -.034]], .054).slots('black', .003, .01, .06, .0262, -.008, [-.27, -.19]).rod('body', 'steel', .021, -.13, .17, .03, 0, .021, 18).rod('body', 'steel', .0165, -.2, -.13, .03, 0, .02); k.as('barrel', () => k.rod('body', 'steel', .0118, -.72, -.2, .03, 0, .015, 16)); for (const z of [-.62, -.52, -.42]) k.ring('body', 'black', .0142, .011, z, z + .012, .03);
    k.box('body', 'black', .004, .02, .08, .0195, .036, .03).rail(-.12, .15, .049); for (const s of [-1, 1]) k.rod('body', 'black', .006, -.33, -.13, -.046, s * .02).ball('body', 'black', .009, s * .02, -.046, -.128); k.box('body', 'steel', .05, .014, .024, 0, -.038, -.32);
    k.rod('bolt', 'steel', .0125, .06, .2, .03).rod('bolt', 'black', .015, .185, .21, .03, 0, .011).box('bolt', 'steel', .042, .008, .01, .036, .022, .125).ball('bolt', 'black', .0115, .06, .017, .125);
    k.cut('body', 'poly', [[.09, -.036], [.145, -.036], [.176, -.13], [.17, -.142], [.13, -.146], [.105, -.08]], .038).guard(.005, .092, -.046, -.08);
    k.tag = 'stock'; if (p.grip === 'light') k.rod('body', 'steel', .008, .17, .44, .0).rod('body', 'steel', .008, .2, .44, -.09).box('body', 'steel', .01, .1, .01, 0, -.045, .24, .3).cut('body', 'black', [[.435, .03], [.452, .03], [.456, -.11], [.44, -.112]], .036); else k.cut('body', 'tan', [[.168, .016], [.44, .016], [.44, -.022], [.3, -.026], [.168, -.03]], .046).cut('body', 'tan', [[.36, -.022], [.44, -.022], [.444, -.112], [.41, -.116]], .044).cut('body', 'poly', [[.25, .016], [.41, .016], [.4, .038], [.27, .038]], .034).cut('body', 'black', [[.44, .022], [.458, .02], [.462, -.112], [.444, -.114]], .042); k.tag = null;
    const n = { std: 1, big: 1.6, fast: .8 }[p.mag]; k.cut('mag', 'black', lower([[-.095, -.04], [-.005, -.04], [-.01, -.11], [-.1, -.104]], -.04, n, .05), .034).box('mag', 'steel', .036, .006, .094, 0, -.04 - .062 * n, -.053, -.06); if (p.mag === 'fast') k.box('mag', 'tan', .037, .02, .04, 0, -.1, -.05);
    const s = k.as('sight', () => p.sight === 'x2' ? scope(k, .06, -.06, .13, .023, 1.05) : p.sight === 'x6' ? scope(k, .06, -.26, .15, .031, 1.3) : scope(k, .06, -.19, .14, .027, 1.2));
    return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0118, -.72, .03, true)), bore: .03, port: [.03, .036, .03], slide: .08, turnBolt: true, grip: [0, -.085, .125], fore: [0, -.032, -.22], magAt: [0, -.1, -.05], charge: [.062, .017, .125], butt: .45 };
  },
  ziz(k, p) {
    k.cut('body', 'poly', [[-.135, -.02], [-.135, .006], [.082, .006], [.09, -.004], [.072, -.022], [.03, -.026], [-.02, -.024]], .028).cut('body', 'poly', [[.022, -.018], [.076, -.018], [.098, -.135], [.092, -.144], [.05, -.146], [.034, -.07]], .031).slots('black', .002, .06, .03, .0152, -.08, [.064]).guard(-.034, .03, -.022, -.054).box('body', 'black', .018, .005, .06, 0, -.023, -.095);
    k.cut('bolt', 'steel', [[-.145, .006], [-.145, .032], [-.138, .038], [.084, .038], [.09, .03], [.09, .006]], .029).box('bolt', 'black', .002, .014, .044, .0141, .028, -.01); for (const z of [.045, .053, .061, .069, .077]) for (const s of [-1, 1]) k.box('bolt', 'black', .002, .024, .003, s * .0142, .021, z); k.as('barrel', () => k.rod('body', 'steel', .0075, -.15, -.02, .02));
    const n = { std: 0, big: .035, fast: 0 }[p.mag]; k.cut('mag', 'steel', [[.034, -.03], [.072, -.03], [.091, -.142 - n], [.055, -.144 - n]], .02).cut('mag', p.mag === 'fast' ? 'tan' : 'black', [[.048, -.145 - n], [.102, -.142 - n], [.105, -.156 - n], [.05, -.16 - n]], .031);
    k.tag = 'sight'; let s; if (p.sight === 'dot') s = reflex(k, .036, .055, 'bolt', .72); else { for (const d of [-1, 1]) k.box('bolt', 'black', .0065, .009, .008, d * .0075, .042, .078).box('bolt', 'white', .002, .003, .0084, d * .0075, .043, .0782); k.box('bolt', 'black', .004, .009, .008, 0, .042, -.13).box('bolt', 'white', .0024, .003, .0084, 0, .0445, -.13); s = { line: .0455 }; } k.tag = null;
    return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0075, -.15, .02, false)), bore: .02, port: [.02, .035, -.01], slide: .038, grip: [0, -.07, .055], fore: [.02, -.085, .05], magAt: [0, -.165, .078], charge: [0, .045, .06], butt: .5, pistol: true };
  },
};
Object.assign(MAKE, arsenal({ reflex, scope, muzzle, lower }));
const cache = {}, STEEL = steel({ reflex, scope, muzzle }), maker = id => STEEL[id] && arrived(id) && !plain ? STEEL[id] : MAKE[id];
const join = list => { if (!list.length) return new THREE.BufferGeometry(); if (list.some(g => g.index)) for (const g of list) if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); return mergeGeometries(list); }; // shapes from files share their corners
function made(id, p, far = false) {
  const from = maker(id), file = from === STEEL[id], key = id + file + (far && file) + Object.values(p); if (cache[key]) return cache[key];
  const k = new Kit(far && file), data = from(k, p), geo = {}; for (const n in k.parts) geo[n] = join(k.parts[n]); geo.arms = k.parts.bolt.length ? join([geo.body, geo.bolt]) : geo.body;
  for (const list of Object.values(k.parts)) list.forEach(g => g.dispose()); return cache[key] = { geo, data };
}
// Asks for the large pictures of a weapon that is about to be in the player's hands. Only four fit, so never for all of them.
export const closeUp = id => { skins?.near(id); };
// A weapon to hold. `simple` joins the bolt to the body (other players). userData: hand positions, muzzle, line of sight and the moving parts.
export function weaponModel(id, saved, simple = false, material = gunMaterial) {
  const { geo, data } = made(id, picks(id, saved), simple), g = new THREE.Group(), body = new THREE.Mesh(simple ? geo.arms : geo.body, material), mag = new THREE.Mesh(geo.mag, material), bolt = simple ? null : new THREE.Mesh(geo.bolt, material);
  g.add(body, mag); if (bolt) g.add(bolt); mag.visible = !data.tube; g.userData = { ...data, id, parts: { body, mag, bolt } };
  if (data.dot && !simple) { const lens = new THREE.Mesh(new THREE.PlaneGeometry(data.dot.w * 2, data.dot.h * 2), lensMaterial); lens.position.set(0, data.line, data.dot.z); g.add(lens); }
  return g;
}
// Its own small renderer: pictures for menus, and the turning weapon on the equipment screen.
let room;
function showroom() {
  if (room) return room; const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), s = new THREE.Scene(), u = uniforms(), mat = paint(u), pm = new THREE.PMREMGenerator(r); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.25;
  mat.envMap = pm.fromScene(new RoomEnvironment(), .04).texture; mat.envMapIntensity = 1.1; pm.dispose(); const sun = new THREE.DirectionalLight(0xfff1dc, 3.4), rim = new THREE.DirectionalLight(0x9fd0ff, 2.2); sun.position.set(-3, 4, 2); rim.position.set(2, 2, -3); s.add(sun, rim, new THREE.HemisphereLight(0xffffff, 0x8899a0, .9));
  return room = { r, s, mat, skins: new Skins(r, u), cam: new THREE.OrthographicCamera(-.6, .6, .24, -.24, .1, 10), pivot: new THREE.Group() };
}
function draw(id, saved, width, height, yaw, pitch, half) {
  const { r, s, mat, cam, pivot } = showroom(), w = weaponModel(id, saved, false, mat), box = new THREE.Box3().setFromObject(w), c = box.getCenter(new THREE.Vector3()), size = Math.max(.24, half ?? (box.max.z - box.min.z) * .54, (box.max.y - box.min.y) * .6 * width / height);
  r.setScissorTest(false); r.setPixelRatio(1); r.setViewport(0, 0, width, height); if (r.domElement.width !== width || r.domElement.height !== height) r.setSize(width, height, false); cam.left = -size; cam.right = size; cam.top = size * height / width; cam.bottom = -cam.top; cam.updateProjectionMatrix();
  w.position.copy(c).negate(); pivot.clear(); pivot.add(w); pivot.rotation.set(0, yaw, 0); cam.position.set(-3 * Math.cos(pitch), 3 * Math.sin(pitch), 0); cam.lookAt(0, 0, 0); s.add(pivot); r.render(s, cam);
}
const SPAN = { ziz: .3, m9: .3, ofek: .72, svd: .72, uzi: .5 }; // half of what the picture shows, in metres
// Drawing costs time, so nothing is drawn while somebody plays: the usual build of every weapon is a file (assets/weapons/pics/, made with `portrait`), and a build of his own is drawn once in the menus and kept in the browser.
const STORE = 'kav-maga-pictures', calm = async ms => { do await new Promise(r => setTimeout(r, ms)); while ((document.body.dataset.screen ?? 'game') === 'game'); }, buildKey = id => id + Object.values(picks(id, settings.builds[id])), usual = id => buildKey(id) === id + Object.values(picks(id));
const pictures = (() => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } })();
export function portrait(id, saved) { draw(id, saved, 480, 195, .16, .14, SPAN[id] ?? .62); return room.r.domElement.toDataURL('image/webp', .85); }
export const weaponThumbs = ids => Object.fromEntries(ids.map(id => [id, !usual(id) && pictures[buildKey(id)] || `${HOME}pics/${id}.webp`]));
async function drawOwn() {
  const ids = Object.keys(WEAPONS).filter(id => !usual(id)), keep = new Set(ids.map(buildKey)); for (const k in pictures) if (!keep.has(k)) delete pictures[k];
  for (const id of ids) if (!pictures[buildKey(id)]) { await calm(60); if (room.r.domElement.isConnected) return; pictures[buildKey(id)] = portrait(id, settings.builds[id]); } try { localStorage.setItem(STORE, JSON.stringify(pictures)); } catch { /* no room: they last until the page is closed */ }
}
// The equipment screen has a renderer of its own. It is prepared while the menu waits for the player, one small step at a time.
let set; export function openShowroom() {
  return set ??= (async () => {
    await calm(1500); const { r, s, mat, cam, skins: own } = showroom(); await calm(60);
    if (!plain) for (let i = 0; ; i++) try { await own.open(); break; } catch (e) { if (i > 2) { console.warn('weapon pictures', e); break; } await calm(3000); }
    await calm(60); const g = weaponModel(settings.primary, settings.builds[settings.primary], false, mat); try { await r.compileAsync(g, cam, s); } catch { /* it is built when it is drawn */ } await drawOwn();
  })();
}
// Pictures for the equipment screen: one upgrade in full colour on a dark weapon. Same scale for all options of a slot.
const pieces = {}, REAR = { shaham: -.14, ziz: .05, m9: .05, uzi: .12 }; let shade;
function piece(id, slot, key) {
  const name = id + slot + key; if (pieces[name]) return pieces[name]; const k = new Kit(); const data = maker(id)(k, picks(id, { [slot]: key })), want = slot === 'grip' ? (key === 'fore' ? 'fore' : 'stock') : slot;
  const on = [], off = []; for (const part in k.parts) for (const g of k.parts[part]) if (part === 'mag' && data.tube) g.dispose(); else if (g.tag === want) on.push(g); else off.push(g);
  const bare = !on.length; if (bare) on.push(...off.splice(0)); const box = new THREE.Box3(); for (const g of on) { g.computeBoundingBox(); if (key !== 'iron' || g.boundingBox.min.z > 0) box.union(g.boundingBox); } // iron sights: look at the rear one
  const geo = join(on), rest = join(off); [...on, ...off].forEach(g => g.dispose()); const c = box.getCenter(new THREE.Vector3()), d = box.getSize(new THREE.Vector3()); let half = Math.max(d.y, d.z) * .5 + .03;
  if (slot === 'sight' && bare) { half = .1; c.set(0, data.line - .02, REAR[id] ?? 0); } // its own sights are part of the body
  if (slot === 'barrel') { half = .17; c.set(0, data.bore, made(id, picks(id)).data.muzzle - .02); }    // same frame for all barrels, so the length shows
  return pieces[name] = { geo, rest, c, half: Math.max(half, .075) };
}
const MAKE_TUBE = id => made(id, picks(id)).data.tube;
const FROM = { sight: [0, .09, 0], barrel: [0, 0, -.13], mag: [0, -.13, .02], grip: [0, 0, .13] };
// One canvas over the whole page draws the weapon in `stage` and every picture in `tiles()` ([{ el, slot, key }]). Only parts on screen are drawn. Stops when it leaves the page.
export function weaponBench(stage, getId, tiles) {
  const { r, s, mat, cam, pivot } = showroom(), cv = r.domElement, still = matchMedia('(prefers-reduced-motion:reduce)').matches; shade ??= new THREE.MeshLambertMaterial({ color: 0x9db2b8 });
  let yaw = 0, pitch = .12, grab = null, before = performance.now(), clock = 0; cv.className = 'bench-view'; cv.removeAttribute('style');
  stage.onpointerdown = e => { grab = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); }; stage.onpointerup = stage.onpointercancel = () => { grab = null; }; stage.onpointermove = e => { if (!grab) return; yaw += (e.clientX - grab[0]) * .009; pitch = THREE.MathUtils.clamp(pitch + (e.clientY - grab[1]) * .006, -.7, .9); grab = [e.clientX, e.clientY]; };
  const view = (el, half, turn, tip) => {
    const b = el.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight || b.width < 4) return; const y = innerHeight - b.bottom, w = b.width / b.height; r.setViewport(b.left, y, b.width, b.height); r.setScissor(b.left, y, b.width, b.height);
    const h = w > 1 ? half / w : half, x = w > 1 ? half : half * w; cam.left = -x; cam.right = x; cam.top = h; cam.bottom = -h; cam.updateProjectionMatrix(); pivot.rotation.set(0, turn, 0); cam.position.set(-3 * Math.cos(tip), 3 * Math.sin(tip), 0); cam.lookAt(0, 0, 0); r.render(s, cam);
  };
  const loop = now => {
    if (!cv.isConnected) { r.setScissorTest(false); drawOwn(); return; } const dt = Math.min(.1, (now - before) / 1000); before = now; if (!still) clock += dt; if (!grab) { yaw *= Math.exp(-1.2 * dt); pitch += (.12 - pitch) * (1 - Math.exp(-1.2 * dt)); }
    const dpr = Math.min(devicePixelRatio, 1.5); if (cv.width !== Math.floor(innerWidth * dpr) || cv.height !== Math.floor(innerHeight * dpr)) { r.setPixelRatio(dpr); r.setSize(innerWidth, innerHeight, false); } r.setScissorTest(false); r.setViewport(0, 0, innerWidth, innerHeight); r.clear(); r.setScissorTest(true); s.add(pivot);
    const id = getId(); room.skins.near(id); const gun = weaponModel(id, settings.builds[id], false, mat), box = new THREE.Box3().setFromObject(gun), size = box.getSize(new THREE.Vector3()), b = stage.getBoundingClientRect(); gun.position.copy(box.getCenter(new THREE.Vector3())).negate(); pivot.clear(); pivot.add(gun); view(stage, Math.max(size.z * .54, size.y * .62 * b.width / b.height), yaw + Math.sin(clock * .7) * .3, pitch);
    const list = tiles(), half = {}; for (const t of list) half[t.slot] = Math.max(half[t.slot] ?? 0, piece(id, t.slot, t.key).half); // magazines share one scale, so a big one looks big
    list.forEach((t, i) => { // comes off the weapon, turns a little, and clicks back into place
      const p = piece(id, t.slot, t.key), u = (clock / 4 + i * .29) % 1, away = still ? 0 : THREE.MathUtils.smoothstep(u, .5, .66) * (1 - THREE.MathUtils.smoothstep(u, .84, .93)), from = t.slot === 'grip' && t.key === 'fore' ? [0, -.09, 0] : t.slot === 'mag' && MAKE_TUBE(id) ? FROM.barrel : FROM[t.slot], reach = away * p.half / .12 * .6;
      const on = new THREE.Mesh(p.geo, mat), off = new THREE.Mesh(p.rest, shade), size = t.slot === 'mag' ? half.mag : p.half; off.position.copy(p.c).negate(); on.position.copy(off.position).add(new THREE.Vector3(...from).multiplyScalar(reach)); pivot.clear(); pivot.add(on, off); view(t.el, size * 1.15, .35 + Math.sin(clock * .9 + i) * .28, .2);
    });
    requestAnimationFrame(loop);
  }; requestAnimationFrame(loop); return cv;
}
