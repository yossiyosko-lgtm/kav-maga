// The weapons that come from files: shapes and pictures made by others and given away (assets/weapons/CREDITS.md), prepared by art/weapons/build.mjs and paint.py. Same rules as in models.js, which passes its tools:
// k = Kit, p = the chosen upgrades. What the files do not have (sights, silencers, longer barrels, light stocks, front grips) is still built in code and sits on the same places.
// The hands of the calculated soldiers (js/sim/grips.js) and the lengths (js/sim/reach.js) must hold the same numbers. A weapon whose file did not arrive is built in code as before.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { LAYERS, HOME, WEARS } from './skins.js';
const both = [-1, 1], open = {};
export const arrived = id => !!open[id];

const ids = [...LAYERS.filter(l => l !== 'extra'), ...Object.keys(WEARS)], coming = {};
// Asks for the files before anybody needs them, while the map is being built
export function askSteel() { for (const id of ids) (coming[id] ??= fetch(HOME + id + '.bin')).catch(() => {}); for (const n of ['all.webp', 'all-r.webp']) fetch(HOME + n).then(r => r.blob()).catch(() => {}); }
export async function loadSteel(tell) {
  askSteel(); await MeshoptDecoder.ready; let done = 0;
  await Promise.all(ids.map(async id => { try { const file = coming[id]; delete coming[id]; const r = await file; if (!r.ok) throw new Error(r.status); open[id] = read(new Uint8Array(await r.arrayBuffer())); } catch (e) { console.warn('weapon file', id, e); } tell?.(++done / ids.length); })); return ids.every(arrived);
}
function read(b) {
  const n = new DataView(b.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))); if (!h.parts?.body) throw new Error('not a weapon'); let at = 4 + n; const blocks = h.blocks.map(s => { const r = b.subarray(at, at + s); at += s; return r; });
  const raw = new Uint8Array(h.count * 16), u = new Uint16Array(raw.buffer), s = new Int8Array(raw.buffer), pos = new Float32Array(h.count * 3), nor = new Float32Array(h.count * 3), col = new Float32Array(h.count * 3); MeshoptDecoder.decodeGltfBuffer(raw, h.count, 16, blocks[0], 'ATTRIBUTES');
  for (let i = 0; i < h.count; i++) { for (let c = 0; c < 3; c++) { pos[i * 3 + c] = h.lo[c] + u[i * 8 + c] * h.size; nor[i * 3 + c] = s[i * 16 + 8 + c] / 127; } col[i * 3] = u[i * 8 + 6] / 65535; col[i * 3 + 1] = u[i * 8 + 7] / 65535; col[i * 3 + 2] = s[i * 16 + 11]; }
  const parts = {}; for (const k in h.parts) { const [block, count] = h.parts[k], ix = new Uint32Array(count); MeshoptDecoder.decodeGltfBuffer(new Uint8Array(ix.buffer), count, 4, blocks[block], 'TRIANGLES'); parts[k] = ix; } return { pos, nor, col, parts };
}
// One part as a shape of its own. change(place): moves a corner.
export function shape(id, part, change) {
  const o = open[id], ix = o.parts[part], to = new Map(), index = new Uint32Array(ix.length); for (let i = 0; i < ix.length; i++) { let v = to.get(ix[i]); if (v === undefined) to.set(ix[i], v = to.size); index[i] = v; }
  const n = to.size, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), surf = new Float32Array(n * 2), v = [0, 0, 0]; for (const [a, b] of to) { for (let c = 0; c < 3; c++) { v[c] = o.pos[a * 3 + c]; nor[b * 3 + c] = o.nor[a * 3 + c]; col[b * 3 + c] = o.col[a * 3 + c]; } change?.(v); pos.set(v, b * 3); surf[b * 2] = -1; }
  const g = new THREE.BufferGeometry(); for (const [name, a, w] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['surf', surf, 2]]) g.setAttribute(name, new THREE.BufferAttribute(a, w)); g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
}
// A longer or shorter magazine: everything below `top` is stretched, and moves along the curve of the magazine
const stretch = (top, k, slant) => k === 1 ? undefined : v => { if (v[1] < top) { v[2] += (v[1] - top) * (k - 1) * slant; v[1] = top + (v[1] - top) * k; } };
const LONG = { std: 1, big: 1.32, fast: .76 };

export const steel = ({ reflex, scope, muzzle }) => {
  // A light stock for a weapon whose own is taken off: two tubes and a plate
  const wire = (k, z0, z1, y, drop, x = .011) => { for (const s of both) k.rod('body', 'steel', .0052, z0, z1, y, s * x).rod('body', 'steel', .0052, z0 + .02, z1, y - drop * .72, s * x); k.box('body', 'steel', x * 2 + .008, drop * .72, .008, 0, y - drop * .36, z0 + .024).cut('body', 'black', [[z1 - .006, y + .02], [z1 + .008, y + .02], [z1 + .012, y - drop], [z1 - .002, y - drop - .004]], .03); };
  const front = (k, z, y, h = .07) => k.as('fore', () => k.cut('body', 'black', [[z - .021, y], [z + .021, y], [z + .016, y - h], [z + .01, y - h - .008], [z - .01, y - h - .008], [z - .016, y - h]], .03).box('body', 'black', .026, .008, .054, 0, y - .002, z));
  // A ring at the eye and a blade at the muzzle, for the shotguns: over their own small bead one would look into the back of the hand
  const ghost = (k, rear, front, top, bead, line) => { k.box('body', 'black', .02, line - .009 - top, .022, 0, (line - .009 + top) / 2, rear).ring('body', 'black', .0092, .0066, rear - .002, rear + .002, line); for (const s of both) k.box('body', 'black', .0026, .014, .016, s * .0105, line - .004, rear); k.box('body', 'black', .009, .006, .02, 0, bead + .003, front).box('body', 'steel', .003, line - bead - .002, .006, 0, (line + bead) / 2, front).box('body', 'white', .0028, .0034, .0066, 0, line - .002, front); return { line }; };
  // body, bolt and magazine as they come. A weapon in other hands (k.far) has one simple shape.
  const base = (k, id, { mag } = {}) => { if (k.far) { k.put('body', shape(id, 'far')); if (open[id].parts.farmag) k.put('mag', shape(id, 'farmag', mag)); return; } k.put('body', shape(id, 'body')); if (open[id].parts.bolt) k.put('bolt', shape(id, 'bolt')); if (open[id].parts.mag) k.put('mag', shape(id, 'mag', mag), 'mag'); };
  const more = (k, id, part, tag, to = 'body') => { if (!k.far && open[id].parts[part]) k.put(to, shape(id, part), tag); };
  return {
    shaham(k, p) {
      base(k, 'shaham', { mag: stretch(-.03, LONG[p.mag], -.42) }); if (p.grip === 'light' && !k.far) k.as('stock', () => wire(k, .14, .385, -.002, .1)); else more(k, 'shaham', 'stock', 'stock'); if (p.grip === 'fore') front(k, -.225, -.012);
      const s = k.as('sight', () => { if (p.sight === 'iron') return { line: .056 }; k.rail(-.085, .105, .046); return p.sight === 'dot' ? reflex(k, .056, .03) : scope(k, .056, -.12, .14, .024, 1.1); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0085, -.47, .012, false)), bore: .012, port: [.03, .022, -.03], slide: .06, grip: [0, -.085, .12], fore: [0, p.grip === 'fore' ? -.046 : -.016, p.grip === 'fore' ? -.225 : -.21], magAt: [0, -.15, -.095], charge: [.034, .022, -.07], butt: .4 };
    },
    tzira(k, p) {
      base(k, 'tzira', { mag: stretch(-.07, LONG[p.mag], -.25) }); if (p.grip === 'light' && !k.far) k.as('stock', () => wire(k, .1, .365, .0, .09)); else more(k, 'tzira', 'stock', 'stock'); if (p.grip === 'fore') front(k, -.2, -.03);
      const s = k.as('sight', () => { if (p.sight === 'iron') { more(k, 'tzira', 'sight', 'sight'); return { line: .0395 }; } k.rail(-.06, .08, .026); return reflex(k, .036, .03); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0079, -.321, -.011, false)), bore: -.011, port: [.026, .01, -.04], slide: .05, grip: [0, -.115, .072], fore: [0, p.grip === 'fore' ? -.064 : -.034, -.2], magAt: [0, -.18, -.11], charge: [-.03, .015, -.19], butt: .38 };
    },
    raam(k, p) {
      base(k, 'raam'); if (p.grip === 'light' && !k.far) k.as('stock', () => k.cut('body', 'poly', [[.05, .012], [.09, .004], [.14, -.02], [.2, -.05], [.225, -.14], [.18, -.15], [.155, -.08], [.05, -.036]], .034)); else more(k, 'raam', 'stock', 'stock');
      const tube = { std: -.478, big: -.58, fast: -.478 }[p.mag]; k.as('mag', () => { k.rod('body', 'steel', .0118, tube, -.45, -.025).rod('body', 'black', .0126, tube - .006, tube, -.025); if (p.mag === 'fast') for (let i = 0; i < 4; i++) k.rod('body', 'red', .0085, -.05, .005, .014 - i * .017, -.024).rod('body', 'brass', .0088, -.01, .006, .014 - i * .017, -.024); });
      k.rod('mag', 'red', .0098, -.045, .01, -.055).rod('mag', 'brass', .0102, .008, .022, -.055); if (p.grip === 'fore') k.as('fore', () => k.cut('bolt', 'black', [[-.29, -.044], [-.25, -.044], [-.255, -.115], [-.263, -.122], [-.277, -.122], [-.285, -.115]], .028));
      const s = k.as('sight', () => { if (p.sight !== 'dot') return ghost(k, .0, -.64, .024, .02, .05); k.rail(-.1, .04, .025); return reflex(k, .035, .0); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0121, -.665, .02, false)), bore: .02, port: [.03, .008, -.06], slide: .1, pump: true, tube: true, grip: [0, -.056, .124], fore: [0, p.grip === 'fore' ? -.08 : -.048, -.27], magAt: [0, -.075, -.02], charge: [0, -.048, -.27], butt: .385 };
    },
    m1014(k, p) {
      base(k, 'm1014'); if (p.grip === 'light' && !k.far) k.as('stock', () => { k.cut('body', 'poly', [[.07, .016], [.12, .008], [.15, -.02], [.18, -.12], [.14, -.13], [.115, -.06], [.07, -.04]], .034); wire(k, .12, .4, -.0, .1); }); else more(k, 'm1014', 'stock', 'stock');
      k.as('mag', () => { const tube = { std: -.62, big: -.67, fast: -.62 }[p.mag]; k.rod('body', 'black', .0102, tube, -.6, -.0125); if (p.mag === 'fast') for (let i = 0; i < 4; i++) k.rod('body', 'red', .0085, -.045, .01, .018 - i * .0175, -.031).rod('body', 'brass', .0088, -.005, .011, .018 - i * .0175, -.031); });
      k.rod('mag', 'red', .0098, -.045, .008, -.056).rod('mag', 'brass', .0102, .006, .02, -.056); if (p.grip === 'fore') front(k, -.29, -.032);
      const s = k.as('sight', () => { if (p.sight !== 'dot') return ghost(k, .02, -.585, .033, .029, .058); k.rail(-.1, .05, .033); return reflex(k, .043, .0); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0105, -.605, .02, false)), bore: .02, port: [.03, .014, -.06], slide: .06, tube: true, grip: [0, -.056, .132], fore: [0, p.grip === 'fore' ? -.066 : -.034, -.29], magAt: [0, -.08, -.03], charge: [.018, .02, -.06], butt: .39 };
    },
    ofek(k, p) {
      base(k, 'ofek', { mag: stretch(-.02, { std: 1, big: 1.6, fast: 1 }[p.mag], 0) }); if (p.mag === 'fast') k.box('mag', 'tan', .024, .016, .04, 0, -.062, .016); more(k, 'ofek', 'stock', 'stock'); k.as('stock', () => { if (p.grip === 'light') k.box('body', 'black', .03, .004, .09, 0, -.02, .36); });
      const s = k.as('sight', () => { k.rail(-.13, .02, .04).box('body', 'steel', .006, .03, .1, -.02, .03, -.05); return p.sight === 'x2' ? scope(k, .05, -.1, .09, .023, 1.05) : p.sight === 'x6' ? scope(k, .05, -.26, .12, .031, 1.3) : scope(k, .05, -.19, .11, .027, 1.2); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0071, -.781, .029, false)), bore: .029, port: [.03, .036, .0], slide: .08, turnBolt: true, grip: [0, -.05, .166], fore: [0, -.006, -.22], magAt: [0, -.066, .016], charge: [.038, .004, .04], butt: .45 };
    },
    svd(k, p) {
      base(k, 'svd', { mag: stretch(-.03, { std: 1, big: 1.5, fast: .8 }[p.mag], -.3) }); if (p.mag === 'fast') k.box('mag', 'tan', .03, .012, .05, 0, -.088, -.075, .2);
      if (p.grip === 'light' && !k.far) k.as('stock', () => wire(k, .14, .42, -.002, .11)); else { more(k, 'svd', 'stock', 'stock'); k.as('stock', () => { k.cut('body', 'black', [[.411, -.004], [.43, -.006], [.435, -.13], [.43, -.137], [.412, -.138]], .034); k.cut('body', 'leath', [[.21, .0], [.22, .008], [.33, .004], [.338, -.004], [.33, -.026], [.216, -.024]], .0365); }); }
      const s = k.as('sight', () => { k.box('body', 'steel', .008, .03, .1, -.0195, .036, .03).box('body', 'steel', .026, .006, .1, -.008, .053, .03); return p.sight === 'x2' ? scope(k, .056, -.02, .15, .018, 1.05) : p.sight === 'x6' ? scope(k, .056, -.14, .17, .024, 1.3) : scope(k, .056, -.09, .16, .0205, 1.2); });
      return { ...s, muzzle: k.as('barrel', () => { if (p.barrel === 'quiet') return muzzle(k, 'quiet', .0085, -.696, .012, false); const z = muzzle(k, p.barrel, .0085, -.696, .012, false); k.rod('body', 'steel', .0112, z - .066, z + .004, .012, 0, .0125); for (const a of [-.044, -.026]) for (const x of both) k.box('body', 'black', .004, .005, .014, x * .0105, .012, z + a); return z - .066; }), bore: .012, port: [.03, .022, -.03], slide: .06, grip: [0, -.085, .12], fore: [0, -.016, -.3], magAt: [0, -.108, -.058], charge: [.034, .022, -.07], butt: .435 };
    },
    ziz(k, p) {
      base(k, 'ziz', { mag: v => { if (p.mag === 'big' && v[1] < -.08) { v[1] -= .035; v[2] += .011; } } }); if (p.mag === 'fast') k.box('mag', 'tan', .026, .01, .05, 0, -.096, .042, .1);
      const s = k.as('sight', () => p.sight === 'dot' ? reflex(k, .032, .04, 'bolt', .72) : { line: .034 });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0068, -.105, .02, false)), bore: .02, port: [.018, .03, -.02], slide: .038, grip: [0, -.045, .04], fore: [.02, -.06, .035], magAt: [0, -.096, .046], charge: [0, .034, .045], butt: .5, pistol: true };
    },
    m16(k, p) {
      base(k, 'm16', { mag: stretch(-.075, LONG[p.mag], .16) }); if (p.grip === 'light' && !k.far) k.as('stock', () => { k.rod('body', 'black', .0145, .166, .34, .004, 0, .0145, 18); wire(k, .28, .385, .004, .1, .009); }); else more(k, 'm16', 'stock', 'stock'); if (p.grip === 'fore') front(k, -.25, -.02);
      const s = k.as('sight', () => { if (p.sight === 'iron') { more(k, 'm16', 'sight', 'sight'); return { line: .071 }; } return p.sight === 'dot' ? reflex(k, .035, .04) : scope(k, .035, -.1, .15, .024, 1.1); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0095, -.598, .008, false)), bore: .008, port: [.028, .01, -.03], slide: .058, grip: [0, -.095, .1], fore: [0, p.grip === 'fore' ? -.058 : -.022, -.25], magAt: [0, -.14, -.045], charge: [-.02, -.01, .0], release: true, butt: .4 };
    },
    uzi(k, p) {
      base(k, 'uzi', { mag: stretch(-.13, { std: 1, big: 1.5, fast: .8 }[p.mag], 0) }); more(k, 'uzi', p.grip === 'light' ? 'stockin' : 'stock', 'stock'); if (p.grip === 'fore') front(k, -.105, -.034);
      const s = k.as('sight', () => { if (p.sight !== 'dot') return { line: .043, eye: -.27 }; k.rail(-.03, .08, .018); return reflex(k, .028, .03); });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0077, -.229, -.011, false)), bore: -.011, port: [.03, .0, -.02], slide: .066, handle: true, grip: [0, -.09, .06], fore: [0, p.grip === 'fore' ? -.07 : -.036, -.105], magAt: [0, -.19, .055], charge: [-.004, .032, -.06], butt: p.grip === 'light' ? .3 : .41 };
    },
    m9(k, p) {
      base(k, 'm9', { mag: v => { if (p.mag === 'big' && v[1] < -.09) { v[1] -= .034; v[2] += .006; } } }); if (p.mag === 'fast') k.box('mag', 'tan', .02, .01, .045, 0, -.106, .066, .1);
      const s = k.as('sight', () => p.sight === 'dot' ? reflex(k, .028, .05, 'bolt', .72) : { line: .029 });
      return { ...s, muzzle: k.as('barrel', () => muzzle(k, p.barrel, .0068, -.128, .012, false)), bore: .012, port: [.018, .025, -.02], slide: .035, grip: [0, -.055, .05], fore: [.02, -.07, .044], magAt: [0, -.102, .056], charge: [0, .028, .06], butt: .5, pistol: true };
    },
  };
};
