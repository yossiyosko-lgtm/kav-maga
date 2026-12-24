// What the built-in map is made of. The screen card paints all the pictures once while the game loads (nothing to download): colour, roughness, relief and
// hollows for ten materials, kept in two layered textures. So the whole map is one mesh with one material: one draw call, plus one that only lays down depth.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U, SUN, SKY, grime } from './light.js';
import { settings } from '../core/settings.js';

// layer order, and metres that one picture covers
// The last eight are painted only for the town (town.js), which also colours every piece by itself (tint).
export const LAYERS = ['ground', 'concrete', 'plaster', 'brick', 'floor', 'trim', 'teal', 'rust', 'ceiling', 'crate', 'grain', 'asphalt', 'earth', 'cloth', 'leaf', 'tile', 'stucco', 'paint', 'sheet'];
export const METRES = { ground: 6, concrete: 4, plaster: 5, brick: 2, floor: 3, trim: 2, teal: 2, rust: 2, ceiling: 4, crate: 1.2, grain: .45, asphalt: 6, earth: 5, cloth: .8, leaf: 1.4, tile: 1.6, stucco: 5, paint: 2, sheet: 2 };
const GRAIN = LAYERS.indexOf('grain');

// --- painting ---
// p runs 0..1 over the picture and everything repeats without a seam. A painter fills c (colour, linear), r (roughness) and h (height in metres).
const TOOLS = /* glsl */`
precision highp float; precision highp int; uniform highp sampler2D rnd; varying vec2 vUv; 
vec4 R4(ivec2 c, ivec2 n, int s) { c = ((c % n) + n) % n; return texelFetch(rnd, (c + ivec2(s * 37, s * 59)) & 255, 0); }
vec4 vn(vec2 p, ivec2 n, int s) { p *= vec2(n); vec2 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6. - 15.) + 10.); ivec2 c = ivec2(i); return mix(mix(R4(c, n, s), R4(c + ivec2(1, 0), n, s), f.x), mix(R4(c + ivec2(0, 1), n, s), R4(c + ivec2(1, 1), n, s), f.x), f.y); }
vec4 fbm(vec2 p, ivec2 n, int oct, int s) { vec4 a = vec4(0.); float w = .5, t = 0.; for (int i = 0; i < oct; i++) { a += w * vn(p, n, s + i); t += w; w *= .55; n *= 2; } return (a / t - .5) * 1.5 + .5; }
vec3 cells(vec2 p, ivec2 n, int s) { p *= vec2(n); ivec2 c = ivec2(floor(p)); vec2 f = fract(p); float a = 9., b = 9., id = 0.; for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec4 r = R4(c + ivec2(i, j), n, s); vec2 q = vec2(i, j) + r.xy - f; float d = dot(q, q); if (d < a) { b = a; a = d; id = r.z; } else if (d < b) b = d; } return vec3(sqrt(a), sqrt(b), id); }
float line(float d, float w) { return smoothstep(w, w * .25, d); }
// thin cracks that wander, only where the mask allows
float cracks(vec2 p, ivec2 n, float w, int s) { vec2 q = p + (fbm(p, ivec2(9), 6, s).xy - .5) * .11; vec3 c = cells(q, n, s + 9); return line(c.y - c.x, w); }
#define sat(x) clamp(x, 0., 1.)
`;
const METAL = paint => /* glsl */`
  float x = fract(p.x * 10.), pr = smoothstep(.06, .2, x) - smoothstep(.56, .7, x); vec4 a = fbm(p, ivec2(3), 7, 1), b = fbm(p, ivec2(24), 5, 11), v = fbm(p, ivec2(40, 3), 5, 21), g = vn(p, ivec2(420), 31);
  h = pr * .034 + (a.x - .5) * .012 + (b.x - .5) * .0014; float foot = sat(1. - abs(x - .13) * 9.) + sat(1. - abs(x - .63) * 9.);
  float chip = smoothstep(.70, .735, b.y * .55 + a.y * .35 + foot * .05 + g.x * .1), edge = smoothstep(.655, .70, b.y * .55 + a.y * .35 + foot * .05 + g.x * .1) - chip, run = smoothstep(.56, .86, v.x) * smoothstep(.42, .72, a.z);
  c = ${paint}; c *= .78 + a.w * .30 + (b.z - .5) * .22; c = mix(c, vec3(dot(c, vec3(.33))) * 1.25 + .02, smoothstep(.45, .85, a.x) * .42); // faded by the sun
  vec3 iron = mix(vec3(.105, .040, .018), vec3(.235, .095, .036), b.w) * (.75 + g.y * .5); c = mix(c, iron * 1.05, run * .62); c = mix(c, c * 1.5 + .03, edge * .7); c = mix(c, iron, chip); c *= 1. - (1. - pr) * .20;
  r = mix(.40 + a.w * .16 + b.z * .10, .88, max(chip, run * .7)); h -= chip * .0012;`;
const PAINT = {
  ground: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 8, 1), b = fbm(p, ivec2(26), 6, 12), g = vn(p, ivec2(420), 30), g2 = vn(p, ivec2(860), 33); vec2 u = fract(p * 2.); float e = min(min(u.x, 1. - u.x), min(u.y, 1. - u.y)) * 3. + (b.y - .5) * .012 - smoothstep(.62, .85, b.w) * .009; vec2 slab = floor(p * 2.);
    float joint = line(e, .011), lip = smoothstep(.06, 0., e), worn = smoothstep(.52, .74, a.y * .7 + b.x * .3); vec3 st = cells(p, ivec2(210), 40); float stone = smoothstep(.46, .30, st.x) * worn;
    float cr = cracks(p, ivec2(4), .030, 50) * smoothstep(.50, .62, a.z), fine = cracks(p + .37, ivec2(13), .05, 70) * smoothstep(.60, .74, a.w); float grit = (g.x - .5) + (g2.y - .5) * .8;
    h = (a.x - .5) * .010 + (b.x - .5) * .0034 + grit * .0013 + stone * .0022 - worn * .0022 - joint * .012 - lip * .0022 - cr * .006 - fine * .0022;
    float tone = .74 + (a.x - .5) * .62 + (b.z - .5) * .30 + (R4(ivec2(slab), ivec2(2), 5).x - .5) * .16; c = mix(vec3(.235, .212, .176), vec3(.345, .312, .258), sat(tone)); c *= 1. + grit * .30; c = mix(c, mix(vec3(.16, .15, .135), vec3(.42, .37, .30), st.z), stone * .62);
    float dust = smoothstep(.55, .8, a.w) * (1. - worn); c = mix(c, vec3(.44, .37, .275), dust * .45); float oil = smoothstep(.70, .82, fbm(p + .5, ivec2(5), 6, 90).x); c *= 1. - oil * .42; c *= 1. - joint * .68 - lip * .16 - cr * .62 - fine * .34;
    r = .86 - oil * .34 + dust * .1 - (1. - worn) * .10 + (b.w - .5) * .12;`,
  concrete: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 8, 1), b = fbm(p, ivec2(22), 6, 12), g = vn(p, ivec2(500), 30), v = fbm(p, ivec2(26, 2), 5, 41); vec2 u = fract(p * vec2(2., 2.)); vec2 pan = floor(p * 2.); float e = min(min(u.x, 1. - u.x), min(u.y, 1. - u.y)) * 2.;
    float joint = line(e + (b.y - .5) * .004, .0085); vec2 q = abs(fract(p * vec2(4., 4.)) - .5) - vec2(0.); float d = length(q) * 1. + (b.x - .5) * .006, tie = smoothstep(.034, .027, d), ring = smoothstep(.052, .036, d) - tie;
    vec3 k = cells(p, ivec2(70), 60); float pit = smoothstep(.20, .09, k.x + (1. - k.z) * .16) * smoothstep(.35, .6, a.y); float board = (vn(vec2(p.x, p.y), ivec2(3, 56), 71).x - .5); float cr = cracks(p, ivec2(3), .020, 50) * smoothstep(.56, .66, a.z);
    float sp = smoothstep(.735, .75, a.w * .6 + b.w * .4); h = (a.x - .5) * .006 + (b.x - .5) * .0020 + (g.x - .5) * .0009 + board * .0007 - joint * .006 - tie * .020 + ring * .0012 - pit * .0042 - cr * .004 - sp * .006 * (1. + g.y);
    float tone = .5 + (a.x - .5) * .75 + (b.z - .5) * .30 + (R4(ivec2(pan), ivec2(2), 7).x - .5) * .34 + board * .16; c = mix(vec3(.225, .218, .198), vec3(.372, .358, .322), sat(tone)); c *= .92 + g.y * .16; c = mix(c, vec3(.40, .37, .315) * (.8 + g.z * .4), sp * .7);
    float leak = smoothstep(.55, .84, v.x) * smoothstep(.36, .64, a.y); c *= 1. - leak * .40; c = mix(c, vec3(.46, .45, .42), smoothstep(.62, .9, v.y) * smoothstep(.5, .7, a.x) * .28); c *= 1. - joint * .5 - tie * .62 - pit * .44 - cr * .5; r = .80 + (b.w - .5) * .16 - leak * .14 + pit * .1;`,
  plaster: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 8, 1), b = fbm(p, ivec2(30), 6, 12), g = vn(p, ivec2(330), 30), g2 = vn(p, ivec2(700), 34), v = fbm(p, ivec2(34, 2), 5, 41); float f = a.y * .62 + b.y * .38, off = smoothstep(.672, .679, f), rim = smoothstep(.642, .672, f) - off; float deep = off * smoothstep(.716, .722, f);
    float cr = cracks(p, ivec2(4), .017, 50) * smoothstep(.47, .60, a.z) * (1. - off); float peel = (g.x - .5) * .6 + (g2.y - .5) * .4; h = (a.x - .5) * .008 + (b.x - .5) * .0022 + peel * .0030 * (1. - off * .4) - off * .0062 - deep * .006 + rim * .0008 - cr * .0036;
    c = mix(vec3(.395, .275, .130), vec3(.530, .385, .195), sat(.5 + (a.x - .5) * .9 + (b.z - .5) * .4)); c = mix(c, vec3(dot(c, vec3(.35))) * vec3(1.12, 1.03, .90), smoothstep(.42, .80, a.w) * .38); c *= .92 + peel * .24; float wash = smoothstep(.56, .86, v.x) * smoothstep(.38, .66, a.z); c *= mix(vec3(1.), vec3(.62, .60, .56), wash * .72);
    vec3 under = mix(vec3(.255, .238, .212), vec3(.365, .342, .302), b.w) * (.84 + g.y * .32); c = mix(c, under, off); c = mix(c, mix(vec3(.24, .105, .062), vec3(.33, .16, .10), g.z), deep * .85); c = mix(c, c * 1.22 + .03, rim * .6); c *= 1. - cr * .55; r = .88 + (b.w - .5) * .12;`,
  brick: /* glsl */`
    vec2 n = vec2(8., 26.), w = p + (fbm(p, ivec2(10), 5, 80).xy - .5) * .0036; float row = floor(w.y * n.y); vec2 q = vec2(w.x * n.x + mod(row, 2.) * .5, w.y * n.y); ivec2 id = ivec2(int(mod(floor(q.x), n.x)), int(row)); vec2 f = fract(q); vec4 k = R4(id, ivec2(8, 26), 3), k2 = R4(id, ivec2(8, 26), 4);
    vec4 a = fbm(p, ivec2(2), 7, 1), b = fbm(p, ivec2(36), 5, 12), g = vn(p, ivec2(300), 30); vec2 m = min(f, 1. - f) * vec2(.25, .0769); float e = min(m.x, m.y) + (b.x - .5) * .0050 - smoothstep(.70, .8, b.y) * .008; float body = smoothstep(.0044, .0078, e), round = smoothstep(.003, .016, e);
    h = body * (.0052 + (k.y - .5) * .0036) + round * .0024 + (b.z - .5) * .0026 * body + (g.x - .5) * .0010 - smoothstep(.74, .80, b.w) * body * .0030; vec3 red = mix(vec3(.250, .083, .045), vec3(.375, .155, .085), k.x); red = mix(red, vec3(.145, .070, .055), step(.83, k2.x) * .75); red = mix(red, vec3(.44, .245, .150), step(.88, k2.y) * .6);
    red *= .80 + b.x * .42 + (g.y - .5) * .16; vec3 mortar = mix(vec3(.285, .262, .228), vec3(.40, .372, .325), b.w) * (.86 + g.z * .28); c = mix(mortar, red, body); float white = smoothstep(.62, .82, a.x * .7 + b.z * .3); c = mix(c, vec3(.50, .465, .42), white * .30); c *= .82 + a.y * .34; r = mix(.95, .84 - k.z * .10, body);`,
  floor: /* glsl */`
    float n = 20., row = floor(p.y * n); vec4 k = R4(ivec2(0, int(row)), ivec2(4, 20), 3); float u = fract(p.x * 2. + k.x), seg = floor(p.x * 2. + k.x); vec4 z = R4(ivec2(int(mod(seg, 2.)), int(row)), ivec2(2, 20), 5); vec2 q = vec2(p.x, p.y); float f = fract(p.y * n);
    vec4 a = fbm(p, ivec2(3), 7, 1), gr = fbm(p + vec2(z.x, 0.), ivec2(5, 160), 5, 20), fi = vn(p, ivec2(26, 900), 40), b = fbm(p, ivec2(30), 5, 60); float e = min(min(f, 1. - f) * .15, min(u, 1. - u) * 1.5), gap = line(e, .0042); float knot = smoothstep(.07, .02, length((fract(p * vec2(4., 20.) + z.xy) - .5) * vec2(.75, .15)) * step(.80, z.z) + step(z.z, .80));
    h = (gr.x - .5) * .0016 + (fi.x - .5) * .0009 + (z.y - .5) * .0022 + smoothstep(0., .012, e) * .0018 - gap * .008; c = mix(vec3(.145, .090, .050), vec3(.300, .205, .125), sat(.5 + (gr.x - .5) * .9 + (z.w - .5) * .7)); c *= .86 + fi.y * .28; c = mix(c, vec3(.07, .04, .022), knot * .7); c = mix(c, vec3(.31, .275, .225), smoothstep(.45, .8, a.x) * .45); c *= 1. - gap * .78 - smoothstep(.66, .8, a.y) * .32; r = .70 + (a.x - .5) * .3 + (b.x - .5) * .1;`,
  trim: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 7, 1), b = fbm(p, ivec2(28), 5, 12), g = vn(p, ivec2(380), 30); float chip = smoothstep(.71, .74, b.y * .6 + a.y * .4); h = (a.x - .5) * .004 + (b.x - .5) * .0016 + (g.x - .5) * .0008 - chip * .0012; c = mix(vec3(.060, .064, .062), vec3(.118, .122, .114), sat(.5 + (a.x - .5) + (b.z - .5) * .4)); c = mix(c, vec3(.22, .205, .18), smoothstep(.55, .85, a.w) * .42); c = mix(c, vec3(.17, .085, .045) * (.7 + g.y * .6), chip * .8); c *= .9 + g.z * .2; r = .66 + (b.w - .5) * .22 + chip * .2;`,
  teal: METAL('vec3(.034, .150, .142)'), rust: METAL('vec3(.330, .082, .030)'),
  ceiling: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 7, 1), b = fbm(p, ivec2(24), 5, 12), g = vn(p, ivec2(400), 30); vec2 u = fract(p * vec2(4., 1.)); float e = min(min(u.x, 1. - u.x) * 1., min(u.y, 1. - u.y) * 4.), seam = line(e, .008); float damp1 = smoothstep(.62, .66, a.y) , halo = smoothstep(.58, .62, a.y) - damp1; h = (a.x - .5) * .004 + (b.x - .5) * .0016 + (g.x - .5) * .0009 - seam * .003; c = mix(vec3(.43, .415, .375), vec3(.58, .565, .52), sat(.5 + (a.x - .5) * .9 + (b.z - .5) * .4)); c = mix(c, vec3(.36, .29, .20), damp1 * .30 + halo * .34); c *= 1. - seam * .4; r = .92;`,
  crate: /* glsl */`
    float n = 7., row = floor(p.y * n), f = fract(p.y * n); vec4 k = R4(ivec2(0, int(row)), ivec2(4, 7), 3); vec2 d = min(p, 1. - p); float fr = min(d.x, d.y), frame = step(fr, .105); float dg = abs(p.x - p.y) * .7071, brace = (1. - frame) * step(dg, .062); float onX = step(d.x, d.y); vec2 g0 = frame > .5 && onX > .5 ? p.yx : p; if (brace > .5) g0 = vec2(p.x + p.y, p.y - p.x) * .7071;
    vec4 a = fbm(p, ivec2(3), 7, 1), gr = fbm(g0 + k.xy * step(frame + brace, .5), ivec2(4, 60), 5, 20), fi = vn(g0, ivec2(12, 420), 40); float gap = (1. - frame) * (1. - brace) * line(min(f, 1. - f) * .17, .0055), seam = max(line(abs(fr - .105) * 1.2, .006), line(abs(dg - .062) * 1.2, .006) * (1. - frame)); float mitre = frame * line(abs(d.x - d.y) * .85, .004);
    vec2 na = abs(fract(p * vec2(4., 7.)) - .5) / vec2(4., 7.) * 1.2; float nail = smoothstep(.0085, .006, length(p.x < .5 ? vec2(p.x - .052, (f - .5) / n) * 1.2 : vec2(p.x - .948, (f - .5) / n) * 1.2)); h = frame * .016 + brace * .014 + (gr.x - .5) * .0020 + (fi.x - .5) * .0010 + (k.y - .5) * .002 - gap * .010 - seam * .004 - mitre * .004 - nail * .0015;
    c = mix(vec3(.225, .135, .066), vec3(.420, .285, .155), sat(.5 + (gr.x - .5) * .9 + (k.w - .5) * .55 * (1. - frame))); c *= .84 + fi.y * .30; c = mix(c, vec3(dot(c, vec3(.36))) * vec3(1.06, 1., .92), .22 + smoothstep(.45, .8, a.x) * .34); c *= 1. - gap * .8 - seam * .58 - mitre * .5 - smoothstep(.64, .8, a.y) * .28; c = mix(c, vec3(.10, .095, .09), nail * .85); r = .78 + (gr.y - .5) * .2 - nail * .35;`,
  // seen only from close by, over all the others
  grain: /* glsl */`vec4 a = fbm(p, ivec2(12), 6, 1), g = vn(p, ivec2(170), 30); vec3 k = cells(p, ivec2(46), 40); h = (a.x - .5) * .0016 + (g.x - .5) * .0005 - smoothstep(.26, .1, k.x) * .0006; c = vec3(sat(.5 + (a.y - .5) * .9 + (g.y - .5) * .5 - smoothstep(.26, .1, k.x) * .28)); r = .5;`,
  asphalt: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 8, 1), b = fbm(p, ivec2(24), 6, 12), g = vn(p, ivec2(620), 30); vec3 st = cells(p, ivec2(300), 40); float stone = smoothstep(.42, .22, st.x), cr = cracks(p, ivec2(3), .026, 50) * smoothstep(.46, .60, a.z), fine = cracks(p + .31, ivec2(9), .06, 70) * smoothstep(.58, .72, a.w), mend = smoothstep(.655, .665, a.y), lip = smoothstep(.640, .655, a.y) - mend;
    h = (a.x - .5) * .008 + stone * .0022 * (1. - mend * .6) + (g.x - .5) * .0008 - cr * .008 - fine * .003 + mend * .002; float tone = .45 + (a.x - .5) * .7 + (b.z - .5) * .4; c = mix(vec3(.098, .097, .095), vec3(.165, .160, .150), sat(tone)); c = mix(c, vec3(.27, .26, .24) * (.6 + st.z * .7), stone * .42); c = mix(c, c * .66, mend + lip * .5);
    float dust = smoothstep(.45, .85, b.w * .5 + a.w * .5); c = mix(c, vec3(.30, .265, .21), dust * .26); c *= 1. - cr * .6 - fine * .35; float oil = smoothstep(.74, .86, fbm(p + .5, ivec2(6), 6, 90).x); c *= 1. - oil * .4; r = .88 - oil * .30 + dust * .08;`,
  earth: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 8, 1), b = fbm(p, ivec2(20), 6, 12), g = vn(p, ivec2(300, 300), 30); vec3 st = cells(p, ivec2(70), 40); float grass = smoothstep(.44, .60, a.y * .65 + b.x * .35), stone = smoothstep(.30, .16, st.x) * step(.86, st.z) * (1. - grass);
    h = (a.x - .5) * .030 + (b.x - .5) * .010 + stone * .008 + (g.x - .5) * .002; c = mix(vec3(.175, .125, .080), vec3(.330, .255, .170), sat(.5 + (a.x - .5) + (b.z - .5) * .6)); c *= .84 + g.y * .32; c = mix(c, vec3(.30, .27, .23) * (.7 + st.z * .4), stone * .7); c = mix(c, vec3(.085, .090, .040), grass * .75);
    vec3 dry = vec3(.330, .285, .140); float best = -1.; for (int l = 0; l < 4; l++) { ivec2 n = ivec2(30 + l * 5); vec2 q = p * vec2(n), f = fract(q); ivec2 ci = ivec2(floor(q)); for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec4 k = R4(ci + ivec2(i, j), n, 40 + l * 7); vec2 d = f - vec2(i, j) - k.xy; float an = k.z * 6.283, t = cos(an) * d.x + sin(an) * d.y, w = -sin(an) * d.x + cos(an) * d.y + t * t * (k.w - .5) * .7, s = .085 * (1. - t * t / .42) - abs(w), top = k.w + float(l) * .3; if (s > 0. && top > best && k.w < grass * 1.25) { best = top; c = mix(mix(vec3(.080, .108, .034), vec3(.210, .235, .088), fract(k.w * 7.)), dry, step(.62, fract(k.w * 13. + a.w))) * (.72 + s * 5.); h += .006 + float(l) * .002; } } } r = .96;`,
  cloth: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 6, 1), b = fbm(p, ivec2(14), 5, 12); vec2 w = p * 96.; float over = mod(floor(w.x) + floor(w.y), 2.), t = over > .5 ? abs(fract(w.x) - .5) : abs(fract(w.y) - .5), thread = 1. - t * 1.6; h = thread * .0011 + (a.x - .5) * .014 + (b.x - .5) * .003; c = vec3(.40, .385, .355) * (.62 + thread * .44) * (.86 + (a.y - .5) * .7 + (b.z - .5) * .35); c = mix(c, vec3(.23, .20, .165), smoothstep(.62, .84, a.w) * .4); r = .96;`,
  leaf: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 6, 1); c = vec3(.020, .030, .010); h = 0.; float best = -1.; for (int l = 0; l < 4; l++) { ivec2 n = ivec2(9 + l * 2); vec2 q = p * vec2(n), f = fract(q); ivec2 ci = ivec2(floor(q)); for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec4 k = R4(ci + ivec2(i, j), n, 40 + l * 7); vec2 d = f - vec2(i, j) - k.xy; float an = k.z * 6.283, t = cos(an) * d.x + sin(an) * d.y, w = -sin(an) * d.x + cos(an) * d.y, s = .30 * (1. - t * t / .62) - abs(w), top = k.w * .5 + float(l); if (s > 0. && abs(t) < .78 && top > best) { best = top; float vein = line(abs(w), .035); c = mix(vec3(.055, .088, .024), vec3(.165, .200, .062), fract(k.w * 9.)) * (.62 + s * 1.5) * (.42 + float(l) * .19) * (1. + vein * .22); h = float(l) * .008 + s * .02; } } } c *= .8 + a.x * .4; r = .70;`,
  tile: /* glsl */`
    vec2 n = vec2(8.), q = p * n, f = fract(q); ivec2 id = ivec2(floor(q)); vec4 k = R4(id, ivec2(8), 3), a = fbm(p, ivec2(3), 7, 1), b = fbm(p, ivec2(30), 5, 12); vec2 m = min(f, 1. - f); float e = min(m.x, m.y) * .2, body = smoothstep(.0035, .0065, e), dark1 = mod(float(id.x + id.y), 2.); h = body * .0030 + (k.x - .5) * .0008 + (a.x - .5) * .002; c = mix(vec3(.56, .53, .47), vec3(.36, .315, .26), dark1) * (.88 + k.y * .2 + (b.z - .5) * .2); c = mix(vec3(.17, .155, .135), c, body); c = mix(c, vec3(.23, .20, .16), smoothstep(.55, .85, a.w) * .45); r = mix(.92, .42 + (b.x - .5) * .3 + a.y * .18, body);`,
  // Three quiet, colourless ones: a wall, enamel and ribbed sheet, which take any tint well
  stucco: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 8, 1), b = fbm(p, ivec2(30), 6, 12), g = vn(p, ivec2(330), 30), g2 = vn(p, ivec2(700), 34), v = fbm(p, ivec2(34, 2), 5, 41); float f = a.y * .62 + b.y * .38, off = smoothstep(.735, .742, f), rim = smoothstep(.705, .735, f) - off, cr = cracks(p, ivec2(3), .014, 50) * smoothstep(.50, .64, a.z) * (1. - off), peel = (g.x - .5) * .6 + (g2.y - .5) * .4; h = (a.x - .5) * .008 + (b.x - .5) * .0020 + peel * .0026 - off * .0055 + rim * .0008 - cr * .0034;
    c = mix(vec3(.500, .478, .435), vec3(.610, .585, .540), sat(.5 + (a.x - .5) * .9 + (b.z - .5) * .4)); c *= .94 + peel * .20; float wash = smoothstep(.56, .86, v.x) * smoothstep(.38, .66, a.z); c *= mix(vec3(1.), vec3(.68, .65, .60), wash * .62); c = mix(c, vec3(.330, .315, .285) * (.84 + g.y * .32), off); c = mix(c, c * 1.15 + .02, rim * .6); c *= 1. - cr * .5; r = .90 + (b.w - .5) * .10;`,
  paint: /* glsl */`
    vec4 a = fbm(p, ivec2(3), 6, 1), b = fbm(p, ivec2(24), 5, 12), g = vn(p, ivec2(420), 30), s1 = vn(p + (a.xy - .5) * .1, ivec2(300, 5), 44); float chip = smoothstep(.775, .79, b.y * .6 + a.y * .4), scratch = smoothstep(.86, .93, s1.x) * smoothstep(.55, .7, a.z), dust = smoothstep(.40, .85, a.w); h = (g.x - .5) * .0002 - chip * .0006; c = vec3(.50, .495, .48) * (.93 + (a.x - .5) * .22 + (b.z - .5) * .10); c = mix(c, vec3(.40, .36, .30), dust * .26); c = mix(c, c * 1.3 + .04, scratch * .35); c = mix(c, vec3(.15, .10, .075) * (.7 + g.y * .6), chip * .85); r = .46 + dust * .26 + chip * .4 + (b.w - .5) * .10;`,
  sheet: METAL('vec3(.31, .31, .30)'),
};
let done = null, busy = null, count = 0; const stale = [];
// all: the town's own looks too. They are painted when somebody asks for them, so the small map does not wait for them.
export const paintSurfaces = (renderer, all = false) => { const n = all ? LAYERS.length : GRAIN + 1; if (busy && count >= n) return busy; count = n; const was = done; return busy = paintAll(renderer, LAYERS.slice(0, n)).then(() => { if (was) stale.push(was.color, was.relief); }); };
// The first pictures, once no map shows them any more
export const dropStale = () => { for (const t of stale.splice(0)) t.renderTarget?.dispose(); };
async function paintAll(renderer, LAYERS) {
  const S = settings.quality === 'low' ? 512 : 1024, sharp = { low: 2, mid: 4, high: 8 }[settings.quality], gl = renderer.getContext(), pack = renderer.extensions.has('EXT_color_buffer_float'), deep = pack || renderer.extensions.has('EXT_color_buffer_half_float'); // pack: colour, roughness and height share one picture. With two pictures Windows prepares every painter again when it draws, one after the other: four seconds more on the first visit
  const seedy = new Uint8Array(256 * 256 * 4); let s = 9; for (let i = 0; i < seedy.length; i++) { s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013904223 | 0; seedy[i] = (s >>> 11) & 255; } const rnd = new THREE.DataTexture(seedy, 256, 256); rnd.needsUpdate = true;
  const layered = o => { const t = new THREE.WebGLArrayRenderTarget(S, S, LAYERS.length, { depthBuffer: false }); Object.assign(t.texture, { generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, ...o }); return t; };
  const color = layered({ colorSpace: THREE.SRGBColorSpace, anisotropy: sharp }), relief = layered({ anisotropy: sharp / 2 }), type = deep ? THREE.HalfFloatType : THREE.UnsignedByteType, even = pack ? THREE.NearestFilter : THREE.LinearFilter, rough = new THREE.WebGLRenderTarget(S, S, { count: pack ? 1 : 2, type: pack ? THREE.FloatType : type, depthBuffer: false, minFilter: even, magFilter: even, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const vertexShader = 'varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', plain = { vertexShader, depthTest: false, depthWrite: false }, quad = new FullScreenQuad();
  // hollows are darker: the height against the average height around it
  const uniforms = { a: { value: rough.textures[0] }, b: { value: rough.textures[pack ? 0 : 1] }, size: { value: 1 }, px: { value: 1 / S } }, fragmentShader = `precision highp float; varying vec2 vUv; uniform sampler2D a, b; uniform float size, px;
    #define H(x, y) texture2D(b, vUv + vec2(x, y) * px).${pack ? 'a' : 'r'}
    vec4 raw() { vec4 c = texture2D(a, vUv); ${pack ? 'c = vec4(c.rg, floor(c.b) / 4095., fract(c.b) / .99);' : ''} return c; }
    void main() { float h = H(0., 0.), m = 0., f = 0.; for (int i = 0; i < 12; i++) { float t = float(i) * .5236, q = i % 2 == 0 ? 3. : 7.; m += H(cos(t) * q, sin(t) * q); } m /= 12.; for (int i = 0; i < 6; i++) { float t = float(i) * 1.0472 + .4; f += H(cos(t) * 18., sin(t) * 18.); } f /= 6.; float hollow = clamp(1. + (h - m) * 95. + (h - f) * 22., .35, 1.15);
      #ifdef RELIEF
        vec2 g = vec2(H(1., 0.) - H(-1., 0.), H(0., 1.) - H(0., -1.)) / (2. * px * size); vec3 n = normalize(vec3(-g, 1.)); gl_FragColor = vec4(n.xy * .5 + .5, clamp(hollow * .75, 0., 1.), raw().r);
      #else
        vec4 c = raw(); gl_FragColor = vec4(c.rgb * mix(1., hollow, .75), clamp(c.a, .05, 1.));
      #endif
    }`, both = new THREE.ShaderMaterial({ ...plain, uniforms, fragmentShader }), second = new THREE.ShaderMaterial({ ...plain, uniforms, fragmentShader, defines: { RELIEF: 1 } });
  const jobs = LAYERS.map(name => new THREE.ShaderMaterial({ ...plain, uniforms: { rnd: { value: rnd } }, fragmentShader: (pack ? '' : 'layout(location = 1) out highp vec4 oH;\n') + TOOLS + `void main() { vec2 p = vUv; vec3 c = vec3(.5); float r = .8, h = 0.; ${PAINT[name]} ${pack ? 'c = clamp(c, 0., 1.); gl_FragColor = vec4(c.rg, floor(c.b * 4095.) + clamp(r, 0., 1.) * .99, h);' : 'gl_FragColor = vec4(max(c, 0.), r); oH = vec4(h, 0., 0., 1.);'} }` }));
  // All the painters are prepared side by side by the graphics driver, many times faster than one after the other, and the page stays alive meanwhile
  const scene = new THREE.Scene(), sheet = new THREE.PlaneGeometry(2, 2), cam = new THREE.Camera(); for (const m of [...jobs, both, second]) scene.add(new THREE.Mesh(sheet, m)); renderer.setRenderTarget(rough); const ready = renderer.compileAsync(scene, cam); renderer.setRenderTarget(null); await ready;
  for (let i = 0; i < LAYERS.length; i++) {
    const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(rough); quad.material = jobs[i]; quad.render(renderer); uniforms.size.value = METRES[LAYERS[i]]; quad.material = both; renderer.setRenderTarget(color, i); quad.render(renderer); quad.material = second; renderer.setRenderTarget(relief, i); quad.render(renderer);
    renderer.setRenderTarget(null); renderer.autoClear = auto; gl.flush(); await new Promise(r => setTimeout(r, 0));
  }
  for (const t of [color, relief]) { renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(t.texture).__webglTexture); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); } renderer.state.unbindTexture();
  for (const o of [rough, rnd, both, second, quad, sheet, ...jobs]) o.dispose(); done = { color: color.texture, relief: relief.texture }; color.texture.renderTarget = color; relief.texture.renderTarget = relief;
}

// --- the material of the map ---
const VERTEX = /* glsl */`
invariant gl_Position; attribute vec4 rim; attribute float look; varying vec3 vWorld;
#ifdef TINT
attribute vec4 tint; varying vec4 vTint; // here rim comes in steps of 5 mm
#endif
 varying vec2 vTex; varying vec4 vRim; varying vec3 vFace; varying float vLook;
void main() { vTex = uv; vRim = rim; vLook = look; vFace = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#ifdef TINT
  vTint = tint * tint * 4.; vRim = rim * .005;
#endif
#ifdef USE_FOG
  vFogDepth = -mvPosition.z;
#endif
}`;
const FRAGMENT = /* glsl */`
precision highp sampler2DArray; uniform sampler2DArray uColor, uRelief; uniform sampler2D uGrime; uniform float uMetres[${LAYERS.length}]; varying vec3 vWorld; varying vec2 vTex; varying vec4 vRim; varying vec3 vFace; varying float vLook;
#ifdef TINT
varying vec4 vTint;
#endif
#include <common>
#include <fog_pars_fragment>
${SKY}${SUN}
void main() {
  #ifdef LITE
  vec4 A = texture(uColor, vec3(vTex, vLook), uClear), B = vec4(.5, .5, .72, .5);
#else
  vec4 A = texture(uColor, vec3(vTex, vLook), uClear), B = texture(uRelief, vec3(vTex, vLook), uClear);
#endif
#ifdef TINT
  A = vec4(A.rgb * vTint.rgb, clamp(A.a * vTint.a, .06, 1.));
#endif
  vec3 c = A.rgb, to = cameraPosition - vWorld; float rough = A.a, dist = length(to), side = 1. - step(.7, abs(vFace.y)); vec3 v = to / dist; vec2 slope = B.xy * 2. - 1.; float hollow = B.z;
#ifndef LITE
  // fine grain, only close to the eye
  if (dist < 5.) { float k = min(1., 1.6 - dist * .32); vec4 g = textureLod(uRelief, vec3(vTex * uMetres[int(vLook + .5)] * ${(1 / METRES.grain).toFixed(3)}, ${GRAIN.toFixed(1)}), max(0., log2(dist * 1.6))); slope += (g.xy * 2. - 1.) * k * .8; c *= 1. + (g.a - .5) * k * .55; }
#endif
  // large stains break the repeating picture, dirt gathers at the foot of walls, rain runs down from their tops
  vec4 g1 = texture2D(uGrime, mix(vWorld.xz * .043, vec2(vWorld.x + vWorld.z, vWorld.y * .3) * .13, side)); c *= mix(.70, 1.24, g1.r); c = mix(c, vec3(dot(c, vec3(.34))) * vec3(1.05, 1., .92), smoothstep(.45, .8, g1.g) * .22);
  float low = side * smoothstep(.55 + g1.g * .7, 0., mod(vWorld.y + 40., 40.)); c = mix(c, c * vec3(.52, .47, .40) + vec3(.018, .014, .009), low * .72); c *= 1. - side * .34 * smoothstep(.52, .8, g1.b); rough = mix(rough, .95, low * .6);
  // rubbed edges of single objects
  vec2 rimAt = min(vRim.xy, vRim.zw - vRim.xy), px = fwidth(vRim.xy) + 1e-5; vec2 near = clamp((.022 + (g1.g - .5) * .03 - rimAt) / max(vec2(.022), px * 1.5), 0., 1.) * min(vec2(1.), .03 / px); float edge = max(near.x, near.y); c = mix(c, c * 1.5 + .035, edge * .55); slope += near * sign(vRim.xy * 2. - vRim.zw) * .55;
  vec3 along = abs(vFace.y) > .7 ? vec3(1., 0., 0.) : vec3(vFace.z, 0., -vFace.x), up = cross(vFace, along), n = normalize(along * slope.x + up * slope.y + vFace * sqrt(max(.05, 1. - dot(slope, slope))));
  float air = airAt(vWorld, vFace, .56), nl = dot(n, uSunDir), nv = max(dot(n, v), .02); vec3 light = skyLight(n) * air * min(1., hollow * 1.34), shine = vec3(0.);
  if (dot(vFace, uSunDir) > .001 && nl > 0.) {
    float s = sunAt(vWorld, vFace); if (s > .004) { vec3 sun = uSunColor * s * nl; light += sun;
#ifndef LITE
      vec3 half1 = normalize(uSunDir + v); float a = rough * rough, a2 = a * a, nh = max(dot(n, half1), 0.), d = nh * nh * (a2 - 1.) + 1., f = 1. - max(dot(v, half1), 0.); f *= f * f * f * f; shine += sun * (.04 + .96 * f) * a2 / (d * d * (nl + nv) * 2. * PI + 1e-4);
#endif
    }
  }
  light += flashAt(vWorld, n); float smooth1 = 1. - rough, e = 1. - nv; e *= e; e *= e * (1. - nv); shine += skyLight(reflect(-v, n)) * .5 * air * hollow * (.04 + (max(smooth1, .04) - .04 + smooth1 * .25) * e);
  gl_FragColor = vec4(c * light * RECIPROCAL_PI + shine, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
// Call only after paintSurfaces is done
// lite: the same colours without relief and highlights, for weak graphics cards
export function mapMaterial(lite = false, tint = false) {
  const { color, relief } = done; U.uGrime.value ??= grime(); return new THREE.ShaderMaterial({ fog: true, defines: { ...(lite && { LITE: 1 }), ...(tint && { TINT: 1 }) }, vertexShader: VERTEX.replace('void main() {', '#include <fog_pars_vertex>\nvoid main() {'), fragmentShader: FRAGMENT, uniforms: { ...U, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 100 }, fogDensity: { value: 0 }, uColor: { value: color }, uRelief: { value: relief }, uMetres: { value: LAYERS.map(n => METRES[n]) } } });
}
// Only the depth of the map, drawn before everything else, so no pixel of a hidden wall is ever worked out. The same sum as above, to the last bit.
export const depthOnly = new THREE.ShaderMaterial({ colorWrite: false, vertexShader: 'invariant gl_Position; void main() { vec4 w = modelMatrix * vec4(position, 1.); vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; }', fragmentShader: 'void main() { gl_FragColor = vec4(1.); }' });
