// The large map: a quarter of a town, 124 x 83 metres. A main street with a square in its middle, eight houses to walk through, and yards behind them.
// One half is written here and laid down twice, the second time turned around the middle, so both teams get the same ground. Colours, cars and furniture change between the halves.
// Along the street: x. Team a comes from -x, team b from +x. This half is the side of +z. Houses are written from their own corner, with the street at z = 0.
import * as THREE from 'three';
import { Bricks } from './bricks.js';
import { props, paint, paintSheet, C } from './props.js';
import { mapMaterial, depthOnly } from './surface.js';
import { lit } from './light.js';

const F = 3.2, door = (a, w = 1.6, h = 2.3) => [a, a + w, 0, h], win = (a, c, lo = .95, hi = 2.25, kind) => [a, c, lo, hi, kind], Q = Math.PI / 2;
const dice = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// The pieces alone, without a graphics card (the tools of the server use this too)
export function layTown() {
  const b = new Bricks(32), rnd = dice(41), P = props(b, rnd), at = (x, z, turn, make, y = 0) => b.in(x, y, z, turn, make), R = (a, c) => a + rnd() * (c - a);
  const spawns = { a: [], b: [] }, flags = {}, goals = []; // goals: a place on every floor and in every yard, for checking the ways
  // Outer walls of one storey. holes: { f: front, k: back, l: left, r: right }
  const shell = (look, tint, W, D, y, h, holes, inner, o = {}) => { const side = s => ({ tint, edge: false, inner: inner && { side: s, tint: inner }, ...o }); b.wall(look, 'x', 0, -.15, W + .15, y, h, holes.f, side(1)); b.wall(look, 'x', D, -.15, W + .15, y, h, holes.k, side(-1)); b.wall(look, 'z', 0, .15, D - .15, y, h, holes.l, side(1)); b.wall(look, 'z', W, .15, D - .15, y, h, holes.r, side(-1)); };
  const room = (axis, x, from, to, y, h, holes, tint) => b.wall('stucco', axis, x, from, to, y, h, holes, { thick: .15, tint, edge: false });
  const roof = (W, D, y, rim = .55, tint = [1.1, 1.08, 1, 1]) => { b.span('ceiling', -.15, W + .15, -.15, D + .15, y, y + .04, { ghost: true, edge: false, tint: [1.6, 1.62, 1.66, 1] }); b.span('concrete', -.35, W + .35, -.35, D + .35, y + .04, y + .24, { edge: false, tint }); const o = { edge: false, tint }; b.span('concrete', -.35, W + .35, -.35, -.17, y + .24, y + .24 + rim, o); b.span('concrete', -.35, W + .35, D + .17, D + .35, y + .24, y + .24 + rim, o); b.span('concrete', -.35, -.17, -.17, D + .17, y + .24, y + .24 + rim, o); b.span('concrete', W + .17, W + .35, -.17, D + .17, y + .24, y + .24 + rim, o); };
  const chairs = (list, c) => { for (const [x, z, t] of list) at(x, z, t, () => P.chair(c)); };
  const art = (i, x, y, z, turn, s = 1) => P.label('art' + i, x, y, z, .56 * s, .84 * s, turn);

  // Three rooms below, a stair in the hall, two rooms and a balcony above. 16 x 10
  const flats = k => {
    const W = 16, D = 10, h = F - .2, H = 2.9, out = paint('stucco', k ? C.pink : C.cream), in1 = paint('stucco', k ? C.sky : C.white), in2 = paint('stucco', k ? C.cream : C.green), slab = { edge: false };
    b.span('tile', -.15, W + .15, -.15, D + .15, -.3, 0, slab); b.span('concrete', 6.6, 9, -.95, -.15, -.3, 0, slab);
    shell('stucco', out, W, D, 0, h, { f: [win(1.5, 4.5), door(6.9), win(11, 14.4)], k: [win(3.4, 5.2), door(6.45)], l: [win(1.6, 3.6), door(7.4)], r: [win(2.4, 4.8), door(6.8)] }, in1);
    room('z', 6.2, .15, D - .15, 0, h, [door(6.2)], in2); room('z', 9.4, .15, D - .15, 0, h, [door(.7)], in2);
    b.stairs('z', 1, 2.6, 7.92, 9.32, F, 0, { tint: [1.2, 1.15, 1.05, .8], guard: 0 }); b.slab(-.15, W + .15, -.15, D + .15, F, [7.9, 9.34, 2.6, 7.4], { top: 'floor' }); b.rail(7.9, 2.6, 7.9, 7.4, F); b.rail(7.9, 2.6, 9.3, 2.6, F);
    shell('stucco', out, W, D, F, H, { f: [win(1.4, 4.6), win(6.9, 8.5), door(11.8, 1.8)], k: [win(2, 4.4), win(7, 8.6), win(11, 14)], l: [win(3.6, 6)], r: [win(4, 7)] }, in1); room('z', 6.2, .15, D - .15, F, H, [door(4)], in2); room('z', 9.4, .15, D - .15, F, H, [door(7.9)], in2);
    b.span('concrete', 10.6, 15.2, -1.65, -.15, F - .2, F, slab); b.rail(10.65, -1.6, 15.15, -1.6, F); b.rail(10.65, -1.6, 10.65, -.15, F); b.rail(15.15, -1.6, 15.15, -.15, F); roof(W, D, F + H);
    // living room and kitchen
    b.room = 'flats' + k;
    at(1.05, 4.7, Q, () => P.sofa(2.3, k ? C.red : C.olive)); at(3, 4.7, Q, () => P.rug(2.8, 1.8)); at(3, 4.7, Q, () => P.table(1.1, .6, .42)); at(5.75, 4.2, -Q, () => P.tv()); at(3.2, 9.55, Math.PI, () => P.rack(1.2, 2, 'books', .34, false, C.brown)); at(.6, 1, 0, () => P.lamp()); at(5.6, .7, 0, () => P.plant(1.2)); art(k ? 0 : 2, 6.1, 1.6, 1.9, -Q, 1.1);
    at(12.5, 9.5, Math.PI, () => P.kitchen(3)); at(10.25, 9.45, Math.PI, () => P.fridge()); at(12.7, 4.6, 0, () => P.table(1.7, .95)); chairs([[12.2, 3.8, 0], [13.2, 3.8, .2], [12.2, 5.4, Math.PI], [13.3, 5.5, 2.8]]); art(1, 9.49, 1.6, 5.4, Q); P.label('clock', 9.49, 2.1, 7.4, .34, .34, Q); at(6.75, 9.3, 0, () => P.plant(1.4, C.blue)); P.flat('stain', 11, 2, 1.6, 1.6, .4); at(14.9, 1, .3, () => P.boxes(3));
    // above
    b.in(0, F, 0, 0, () => {
      at(1.25, 2.2, Q, () => P.bed(1.6, k ? C.yellow : C.blue)); at(3.6, 5.2, 0, () => P.rug(2.4, 1.5)); at(.5, 8, Q, () => P.closet(2, 2.1)); at(5.2, 9.35, Math.PI, () => P.desk(1.3)); at(5.1, 8.5, .3, () => P.seat()); art(3, 6.1, 1.55, 2.6, -Q, 1.1); at(3, .3, 0, () => P.shade(3.4, 1.5), .85); at(.5, 6.6, 0, () => P.lamp());
      at(12.4, 8.1, Math.PI, () => P.sofa(2.4, k ? C.navy : C.brown)); at(12.4, 5.8, 0, () => P.rug(2.8, 1.8)); at(12.4, 6, 0, () => P.table(1.1, .6, .42)); at(15.5, 2.4, -Q, () => P.rack(2.2, 2, 'books', .34, false, C.brown)); at(9.85, 3.4, Q, () => P.closet(1.5, 1)); art(0, 9.49, 1.7, 5.6, Q, 1.1); at(15.2, 9.2, 0, () => P.plant(1.5)); at(10, 1, 0, () => P.boxes(2)); at(11.1, -1.2, 0, () => P.plant(.9)); at(14.6, -.9, -2.4, () => P.chair(C.white));
    });
    b.room = ''; at(2.4, 5.4, 0, () => P.heater(), F + H + .24); at(5, 5.4, 0, () => P.heater(), F + H + .24); at(11, 7, 0, () => P.tank(), F + H + .24); at(14, 3, 0, () => P.mast(3), F + H + .24); for (const [x, y] of [[5.9, 2.4], [9.8, 5.6]]) at(x, D + .32, 0, () => P.ac(), y); at(7.7, -.17, Math.PI, () => P.awning(2.2, k ? C.teal : C.green, .8), 2.9);
  };

  // Two shops below, a workroom above, stairs inside and outside, a ledge over the square. 18 x 10
  const shops = k => {
    const W = 18, D = 10, h = F - .2, H = 2.9, out = paint('stucco', k ? C.sky : C.sand), in1 = paint('stucco', C.white), in2 = paint('stucco', k ? C.sand : C.blue), wide = 'open';
    b.span('tile', -.15, W + .15, -.15, D + .15, -.3, 0, { edge: false }); shell(k ? 'stucco' : 'brick', k ? out : undefined, W, D, 0, h, { f: [door(1.2), win(3.4, 8, .5, 2.4, wide), win(10, 14, .5, 2.4, wide), door(14.8)], k: [door(1), door(9.9)], l: [win(3, 5)], r: [door(2.6), win(5.4, 8.4, .5, 2.4, wide)] }, in1);
    room('z', 9, .15, D - .15, 0, h, [door(5.4)], in2); b.stairs('x', -1, 7.9, 8.4, 9.84, F, 0, { tint: [1.2, 1.15, 1.05, .8], guard: 0 }); b.slab(-.15, W + .15, -.15, D + .15, F, [3.1, 7.92, 8.36, 9.86]); b.rail(3.1, 8.36, 7.92, 8.36, F); b.rail(7.92, 8.36, 7.92, 9.86, F);
    shell('stucco', out, W, D, F, H, { f: [win(1.6, 4.6), win(6.6, 10.4), win(12.6, 16.2)], k: [door(9.9), win(13, 16)], l: [win(3, 6.4)], r: [door(4)] }, in1); room('x', 5.8, .15, 5.6, F, H, [door(2.2)], in2); room('z', 5.6, 2.2, 5.88, F, H, [], in2);
    // ledge over the square, with a wall one can jump over
    b.span('concrete', W + .15, W + 1.75, 2.6, 7, F - .2, F, { edge: false }); const low = { tint: out, edge: false, thick: .15 }; b.wall('stucco', 'z', W + 1.68, 2.6, 7, F, .95, [], low); b.wall('stucco', 'x', 2.67, W + .15, W + 1.6, F, .95, [], low); b.wall('stucco', 'x', 6.93, W + .15, W + 1.6, F, .95, [], low);
    // outside stairs
    b.stairs('x', -1, 16.7, D + .15, D + 1.7, F + .14, -.14, { guard: 1 }); b.span('concrete', 9.6, 11.9, D + .15, D + 1.7, F - .2, F, { edge: false }); b.rail(9.62, D + 1.65, 11.9, D + 1.65, F); b.rail(9.62, D + .15, 9.62, D + 1.65, F); roof(W, D, F + H);
    // grocery
    b.room = 'shops' + k;
    for (const x of [4.1, 6.4]) at(x, 4, Q, () => P.rack(3.4, 1.7, 'goods', .75, true, k ? C.brown : C.steel)); at(.75, 5.9, Q, () => P.counter(1.7, k ? C.sand : C.brown)); at(.78, 5.6, Q, () => P.till(), 1.05); at(8.5, 1.4, -Q, () => P.fridge()); at(8.5, 2.2, -Q, () => P.fridge()); at(8.55, 3.9, -Q, () => P.rack(2, 2, 'goods', .4)); at(.45, 1.7, Q, () => P.boxes(2)); P.flat('stain', 3, 7, 1.8, 1.6, 1);
    // cafe
    at(13.6, 7.6, Math.PI, () => P.counter(3.6, k ? C.navy : C.brown)); at(14.7, 7.6, Math.PI, () => P.till(), 1.05); at(14, 9.62, Math.PI, () => P.rack(2.6, 2, 'goods', .36, false, C.brown)); at(12.1, 9.45, Math.PI, () => P.fridge(C.steel)); for (const [x, z] of [[11, 2.4], [13.3, 4.3], [16.6, 6.6]]) { at(x, z, 0, () => P.roundtable()); chairs([[x - .65, z + .1, Q], [x + .62, z - .15, -Q - .2]], k ? C.sky : C.brown); } P.label('art3', 9.1, 1.6, 2.2, .7, 1.05, Q); P.label('art1', 9.1, 1.6, 3.8, .7, 1.05, Q); P.label('clock', 13.5, 2.45, 9.82, .4, .4, Math.PI);
    // workroom
    b.in(0, F, 0, 0, () => {
      for (const [x, z, t] of [[8, 1, 0], [11.6, 1, 0], [15, 1, 0], [13.4, 5, Q], [2.6, 1, 0]]) { at(x, z, t + Math.PI, () => P.desk(1.5)); at(x + (t ? -.95 : .1), z + (t ? .1 : .95), R(-1, 1), () => P.seat(rnd() < .5 ? C.dark : C.navy)); }
      at(6.1, 3.3, Q, () => P.rack(2.2, 2, 'books', .34)); at(17.6, 1.7, -Q, () => P.rack(1.2, 2, 'books', .34)); at(17.4, 8.6, -Q, () => P.sofa(1.6, C.navy)); at(.5, 3.2, Q, () => P.closet(1.6, 1.1)); at(2, 7.4, .2, () => P.boxes(3)); at(14.6, 9.4, Math.PI, () => P.table(1.8, .7)); at(12.4, 9.4, 0, () => P.plant(1.5)); art(k ? 2 : 0, 5.5, 1.6, 3, -Q); at(3, .3, 0, () => P.shade(3.2, 1.5), .85);
    });
    b.room = ''; P.label('tag' + k, 5.4, 1.4, D + .17, 3.4, .85); at(5.6, -.2, Math.PI, () => { P.sign(k ? 'sign2' : 'sign0', 4.4, .74, 2.5); }); at(12.4, -.2, Math.PI, () => { P.sign(k ? 'sign3' : 'sign1', 4.4, .74, 2.5); }); at(5.7, -.17, Math.PI, () => P.awning(4.8, k ? C.orange : C.green), 3.5 - .72); at(12, -.17, Math.PI, () => P.awning(4.2, k ? C.blue : C.red), 3.5 - .72);
    at(3, 4, 0, () => P.heater(), F + H + .24); at(8, 6, 0, () => P.tank(), F + H + .24); at(14, 5, .4, () => P.dish(), F + H + .24); at(12, 3, 0, () => P.heater(), F + H + .24); at(6.4, D + .32, 0, () => P.ac(), 4.3); at(3, -.32, Math.PI, () => P.ac(), 3.75);
  };

  // A high hall with a gallery along its back. 20 x 14
  const garage = k => {
    const W = 20, D = 14, h = F, top = 2.6, wall = k ? 'brick' : 'concrete', out = k ? undefined : [1.15, 1.12, 1.05, 1], in1 = paint('stucco', C.cream), G = 9.4, sheet = { tint: paint('sheet', k ? [.12, .16, .17] : [.20, .19, .16]), edge: false };
    b.span('concrete', -.15, W + .15, -.15, D + .15, -.3, 0, { edge: false, tint: [.72, .72, .74, .75] }); shell(wall, out, W, D, 0, h, { f: [win(2, 5), [7.5, 12.5, 0, 2.95], win(15, 18)], k: [door(3), door(15.6)], l: [door(5.2, 2)], r: [win(2, 5), door(6.6, 2)] }, in1);
    shell('sheet', sheet.tint, W, D, F, top, { f: [win(1.5, 6, .7, 1.7), win(7.75, 12.25, .7, 1.7), win(14, 18.5, .7, 1.7)], k: [door(3, 1.6, 2.2), win(9, 13, .8, 1.7), win(15, 18.6, .8, 1.7)], l: [win(2, 7, .7, 1.7)], r: [win(2, 7, .7, 1.7)] }, null, { frame: [1.2, 1.2, 1.2, 1] });
    // gallery and the way up
    b.span('trim', .15, W - .15, G, D - .15, F - .18, F, { edge: false, tint: [2, 2, 2, 1] }); b.stairs('z', 1, G - 4.8, W - 1.75, W - .16, F, 0, { look: 'trim', tint: [2, 2, 2.1, 1], guard: 0 }); b.rail(.15, G, W - 1.75, G, F); for (const x of [.6, 5, 9.5, 14]) b.box('trim', x, 0, G + .15, .16, F - .18, .16, { tint: paint('trim', C.yellow) });
    b.stairs('x', -1, 10.2, D + .15, D + 1.7, F + .14, -.14, { guard: 1 }); b.span('concrete', 2.6, 5.4, D + .15, D + 1.7, F - .2, F, { edge: false }); b.rail(2.62, D + 1.65, 5.4, D + 1.65, F); b.rail(2.62, D + .15, 2.62, D + 1.65, F);
    // roof of sheets with openings for the light
    { const y = F + top, o = { tint: sheet.tint, edge: false }, holes = [[3, 7], [13, 17]]; b.span('sheet', -.4, W + .4, -.4, 3.2, y, y + .12, o); b.span('sheet', -.4, W + .4, 6.8, D + .4, y, y + .12, o); let x = -.4; for (const [a, c] of holes) { b.span('sheet', x, a, 3.2, 6.8, y, y + .12, o); x = c; } b.span('sheet', x, W + .4, 3.2, 6.8, y, y + .12, o); for (const [a, c] of holes) for (let i = 1; i < 4; i++) b.box('trim', a + (c - a) * i / 4, y, 5, .05, .06, 3.6, { ghost: true, edge: false }); for (let i = 0; i < 5; i++) { const q = 2 + i * 4; b.span('trim', q - .06, q + .06, .15, D - .15, y - .22, y, { ghost: true, edge: false, tint: [1.6, 1.6, 1.6, 1] }); } }
    b.room = 'garage' + k; at(4.4, 4.6, Q, () => { P.lift(); b.in(0, 1.36, 0, 0, () => P.car(k ? C.navy : C.sand)); }); at(16, 4.2, Q + .12, () => P.car(k ? C.teal : C.orange)); at(.65, 9, Q, () => P.bench2(2)); at(1, 1.1, 0, () => P.tyres(4)); at(1.8, 1.1, 0, () => P.tyres(2)); at(.7, 2.2, 0, () => P.drum(C.red)); at(7.4, 8.4, 0, () => P.crates(3)); at(13, 7.7, .2, () => P.pallet(5)); at(13, 7.7, .1, () => P.boxes(2), .725); at(13.8, 1.1, 0, () => P.drum(C.blue)); at(14.45, 1, 0, () => P.drum(k ? C.orange : C.yellow)); P.flat('stain', 4.4, 4.8, 2.2, 2.2, .4); P.flat('stain', 10, 4, 2.6, 2.6, 2); P.flat('stain', 15.6, 6.2, 1.6, 1.6, 1);
    at(1.6, 13.5, Math.PI, () => P.rack(2, 2.2, 'goods', .5)); at(7.4, 13.5, Math.PI, () => P.rack(3.4, 2.2, 'goods', .5)); at(11, 12.6, Math.PI, () => P.desk(1.5)); at(11, 11.6, .3, () => P.seat()); at(9.8, 13.4, 0, () => P.closet(.9, 1.9), 0); at(5.5, 11.4, Q, () => P.rack(2.2, 1.9, 'goods', .6, true)); at(14.2, 12.6, .1, () => P.crates(1)); at(18.6, 12.9, 0, () => P.pallet(6));
    b.in(0, F, 0, 0, () => { at(7.4, 12.6, 0, () => P.crates(2)); at(12, 10.6, .1, () => P.crates(1)); at(1, 11, Q, () => P.boxes(3)); at(15.4, 13.4, Math.PI, () => P.rack(3, 2, 'goods', .5)); at(17.2, 10.4, 0, () => P.drum(C.red)); at(11, 13.3, .4, () => P.tyres(3)); });
    b.room = ''; at(10, -.2, Math.PI, () => P.sign(k ? 'sign5' : 'sign4', 5, .92, 3.05)); P.label('tag' + (1 - k), 17, 1.45, D + .17, 2.6, .65); at(13.8, -.55, .2, () => P.cone()); at(6.4, -.6, 0, () => P.cone()); at(1, -.55, 0, () => P.tyres(3));
  };

  // One storey and a roof to stand on. 10 x 9
  const house = k => {
    const W = 10, D = 9, H = F - .2, out = paint('stucco', k ? C.white : C.pink), in1 = paint('stucco', k ? C.green : C.cream), low = { tint: out, edge: false };
    b.span('tile', -.15, W + .15, -.15, D + .15, -.3, 0, { edge: false }); shell('stucco', out, W, D, 0, H, { f: [door(2.2), win(5.4, 8.6)], k: [door(6.9), win(2, 4.6)], l: [door(6.6)], r: [win(2, 4), door(5.4)] }, in1); room('z', 5.9, .15, D - .15, 0, H, [door(4.6)], in1);
    b.span('ceiling', -.15, W + .15, -.15, D + .15, H, H + .04, { ghost: true, edge: false, tint: [1.6, 1.62, 1.66, 1] }); b.span('tile', -.3, W + .3, -.3, D + .3, H + .04, F, { edge: false }); b.wall('stucco', 'x', -.18, -.3, W + .3, F, .95, [], low); b.wall('stucco', 'x', D + .18, -.3, W + .3, F, .95, [], low); b.wall('stucco', 'z', W + .18, -.03, D + .03, F, .95, [], low); b.wall('stucco', 'z', -.18, -.03, D + .03, F, .95, [[6.3, 8.1, 0, .95, 'bare']], low);
    b.stairs('z', 1, 1.5, -1.85, -.32, F + .14, -.14, { guard: 0 }); b.span('concrete', -1.85, -.3, 6.3, 8.2, F - .2, F, { edge: false }); b.rail(-1.8, 6.3, -1.8, 8.2, F); b.rail(-1.8, 8.17, -.3, 8.17, F);
    b.room = 'house' + k; at(.95, 3.2, Q, () => P.sofa(2, k ? C.teal : C.red)); at(2.6, 3.4, Q, () => P.rug(2.2, 1.5)); at(2.7, 3.4, Q, () => P.table(1, .6, .42)); at(5.45, 2.4, -Q, () => P.tv()); at(3.6, 8.55, Math.PI, () => P.closet(1.4, 1)); at(5.3, 8.3, 0, () => P.plant(1.4)); art(k ? 3 : 2, .16, 1.6, 5.4, Q); at(5, .6, 0, () => P.lamp());
    at(8.2, 3.2, 0, () => P.table(1.2, .8)); chairs([[7.8, 2.5, 0], [8.7, 3.9, Math.PI]]); at(9.5, 7.9, -Q, () => P.fridge()); at(6.35, 2.1, Q, () => P.kitchen(2.4)); art(1, 5.99, 1.65, 7.2, Q);
    b.room = ''; b.in(0, F, 0, 0, () => { const t = { tint: paint('floor', [.3, .2, .12]), edge: false }; for (const x of [4.4, 9.4]) for (const z of [.4, 4.6]) b.box('floor', x, 0, z, .12, 2.4, .12, t); for (const z of [.4, 4.6]) b.box('floor', 6.9, 2.4, z, 5.4, .14, .1, { ...t, ghost: true }); for (let i = 0; i < 9; i++) b.box('cloth', 4.6 + i * .58, 2.54, 2.5, .34, .02, 4.6, { ghost: true, edge: false, tint: paint('cloth', C.cream) }); at(7, 2.7, 0, () => P.table(1.5, .9)); chairs([[6.6, 1.9, 0], [7.5, 3.5, Math.PI]], C.white); at(1.6, .75, 0, () => P.bags(2.4, 5)); at(8.4, 7.6, .4, () => P.heater()); at(5, 7.9, 0, () => P.plant(1.1)); at(1.2, 4, 0, () => P.crates(1)); });
    P.label('sign6', 9, 2.35, -.17, 1.3, .26, Math.PI); at(-.3, 4, -Q, () => P.ac(), 2.1);
  };

  // What closes the map: fronts of houses nobody enters. w wide, n storeys
  const front = (w, n, c, shop) => {
    const h = n * 3 + .9, t = { tint: paint('stucco', c), edge: false }, dark = { ghost: true, edge: false, tint: paint('trim', [.02, .025, .03], .13) }, light = { ghost: true, edge: false, tint: [2.4, 2.3, 2.1, 1] }, m = Math.max(2, Math.round(w / 2.7)), s = w / m; b.box(shop === 'brick' ? 'brick' : 'stucco', 0, 0, -2, w, h, 4, shop === 'brick' ? { edge: false } : t); b.box('concrete', 0, h, -2, w + .25, .22, 4.25, { ghost: true, edge: false, tint: [1.15, 1.12, 1.05, 1] }); b.box('concrete', 0, 0, .03, w, .55, .06, { ghost: true, edge: false, tint: [.8, .8, .8, 1] });
    for (let f = 0; f < n; f++) for (let i = 0; i < m; i++) {
      const x = -w / 2 + s * (i + .5), y = f * 3 + 1.15; if (f === 0 && (i === (m >> 1))) { b.box('floor', x, 0, .03, 1.15, 2.25, .08, { ghost: true, edge: false, tint: paint('floor', k3(c)) }); b.box('concrete', x, 0, .25, 1.7, .14, .6, { edge: false }); b.box('concrete', x, 2.45, .3, 1.8, .1, .7, { ghost: true, edge: false }); continue; }
      const big = f > 0 && rnd() < .3; b.box('trim', x, y - .05, .01, 1.36, 1.42, .06, light); b.box('trim', x, y, .02, 1.22, 1.3, .06, dark); b.box('trim', x, y, .04, .05, 1.3, .06, light); if (rnd() < .5) { const u = rnd() < .4 ? 1.3 : R(.25, .9); b.box('sheet', x, y + 1.3 - u, .04, 1.24, u, .05, { ghost: true, edge: false, tint: paint('sheet', [.36, .35, .31]) }); } b.box('concrete', x, y - .12, .08, 1.5, .07, .2, { ghost: true, edge: false });
      if (big) { b.box('concrete', x, y - 1.05, .5, 1.9, .14, 1, { ghost: true, edge: false }); b.box(rnd() < .5 ? 'stucco' : 'trim', x, y - .92, .97, 1.9, .85, .05, { ghost: true, edge: false, tint: rnd() < .5 ? t.tint : [1.4, 1.4, 1.4, 1] }); } else if (rnd() < .16) at(x + .2, .18, 0, () => P.ac(), y - .75);
    }
    for (let i = 0; i < w / 4; i++) at(R(-w / 2 + 1, w / 2 - 1), R(-2.6, -1), 0, () => { const q = rnd(); if (q < .45) P.heater(); else if (q < .65) P.tank(); else if (q < .85) P.mast(); else P.dish(); }, h + .22); b.box('trim', w / 2 - .25, 0, .06, .09, h, .09, { ghost: true, edge: false, tint: [2.6, 2.5, 2.3, 1] });
  }, k3 = c => c.map(v => v * .4);

  // --- the ground they share ---
  b.ground('asphalt', -62, 62, -5, 5, 0);
  for (let x = -54; x < 55; x += 4) if (Math.abs(x) > 6) b.box('paint', x, 0, 0, 1.7, .012, .13, { ghost: true, edge: false, tint: paint('paint', C.white, 1.8) });
  P.monument(); flags.b = [0, .03, 3.9];

  const half = k => {
    const pick = (a, c) => k ? c : a, S = .14, open = [1.12, 1.08, 1, 1];
    b.ground('earth', -62, 62, 5, 41.6, 0); b.ground('concrete', -56, 56, 5.08, 8.6, S, { tint: open }); b.ground('concrete', -11.8, 13.8, 8.6, 22, S, { tint: [1.3, 1.18, .98, 1] }); b.ground('asphalt', 34.3, 39.4, 8.6, 41.6, .03); b.ground('asphalt', -33.7, -30.3, 8.6, 22.5, .03); b.ground('asphalt', -30, -12.6, 22.5, 41.6, .03); b.ground('ground', -62, -30.3, 22.6, 26.4, .02); b.ground('ground', -12, 34, 22.6, 26, .02); b.ground('asphalt', -62, -56, 5, 41.6, .03); b.ground('asphalt', 56, 62, 5, 41.6, .03); b.ground('asphalt', 14.8, 33.6, 27, 41.6, .035);
    P.kerb(-56, 56, 5, S, pick([C.white, C.blue], [C.white, C.red])); for (const x of [-56, 56]) b.box('concrete', x, -.1, 6.8, .16, S + .115, 3.6, { ghost: true, edge: false, tint: [1.25, 1.25, 1.2, 1] });
    at(-50, 8.6, 0, () => flats(k), S); at(-30, 8.6, 0, () => shops(k), S); at(14, 8.6, 0, () => garage(k), S); at(41.5, 8.6, 0, () => house(k), S); (k ? 'a' : 'c') in flags || (flags[k ? 'a' : 'c'] = k ? [-24, S + .03, -15.4] : [24, S + .03, 15.4]);
    for (let i = 0; i < 6; i++) if (!k) { spawns.a.push([-59, .05, -15 + i * 6]); spawns.b.push([59, .05, 15 - i * 6]); }

    const goal = (name, x, y, z) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(b.m); goals.push({ name: `${name} ${k + 1}`, pos: v.toArray() }); };
    for (const [name, x, list] of [['flats', -50, [['hall', 7.1, 0, 1.4], ['living', 3.6, 0, 7.6], ['kitchen', 11.6, 0, 7.2], ['bedroom', 3.2, F, 4.2], ['upper living', 13.6, F, 3.6], ['balcony', 13, F, -.9]]], ['shops', -30, [['grocery', 2.4, 0, 7.3], ['cafe', 14.8, 0, 5.6], ['office', 9.4, F, 7.2], ['back room', 2.6, F, 4.4], ['ledge', 18.8, F, 4.8]]], ['garage', 14, [['floor', 10, 0, 5.4], ['store', 3.6, 0, 11.6], ['gallery', 9.6, F, 11.4]]], ['house', 41.5, [['living', 4.2, 0, 6.2], ['kitchen', 7.6, 0, 5.8], ['roof', 3.2, F, 6.2]]]]) for (const [n, a, y, z] of list) goal(`${name}: ${n}`, x + a, S + y, 8.6 + z);
    for (const [n, x, z] of [['square', 6.2, 14.6], ['yard', -41, 29], ['parking', -21.6, 30], ['playground', 2, 27.4], ['storage', 25.4, 31], ['garden', 46, 27.6], ['corner', -58.6, 38], ['far corner', 58.6, 38]]) goal(n, x, .05, z);
    // main street
    at(-43.5, 2.5, .13, () => P.bus(pick(C.green, C.blue))); at(-52.4, 2.6, Q, () => P.bags(3.4, 6)); at(-52.6, -.4, .15, () => P.barrier(2, C.orange)); at(-24.4, 3.0, .35, () => P.barrier(2.2)); at(-24.9, .7, -.1, () => P.barrier(2.2)); at(-21, 2.7, .1, () => P.car(pick(C.steel, C.olive), { burnt: true })); at(-11.5, 3.2, -.5, () => P.van(pick(C.white, C.sand), pick('sign2', 'sign0'))); at(13.5, 4, Q + .5, () => P.bags(3, 5)); at(20, 3.4, Math.PI + .06, () => P.car(pick(C.red, C.white))); at(32, 1.9, -.35, () => P.truck(pick(C.olive, C.sand))); at(39, 3.9, .05, () => P.car(pick(C.navy, C.yellow))); at(48, 3.4, .2, () => P.barrier(2, C.red)); at(51.6, 1.6, -.1, () => P.barrier(2));
    at(-7.4, 3.6, .3, () => P.cone()); at(26, 2, 0, () => P.cone()); at(27.5, 4.2, 0, () => P.cone()); P.flat('lid', -30, 2, .8, .8, 0, .014); P.flat('lid', 9, 3.4, .8, .8, 0, .014); for (const [x, z, s] of [[-36, 1, 2], [-17, 1.6, 1.7], [6, 4.2, 1.5], [28, 3.8, 2.2], [45, 1.4, 1.8]]) P.flat('stain', x, z, s, s, x, .014); for (const x of [-48, -28, -9, 16, 37, 54]) P.flat('paper', x, R(2.5, 4.5), 1.4, .7, x, .016);
    b.in(0, S, 0, 0, () => {
      for (const x of [-54, -39.5, -20, 11, 25, 40]) at(x, 5.55, Math.PI, () => P.lamppost()); for (const [x, h] of [[-47, 6.2], [-32, 6.8], [-15, 5.8], [16.5, 6.6], [30.5, 6], [47, 6.4]]) at(x, 5.75, x, () => P.palm(h)); for (const x of [-36.5, 13.6, 44]) at(x, 5.75, 0, () => P.bench()); for (const x of [-35.2, -13.4, 37.6]) at(x, 5.7, 0, () => P.bin()); at(-28.6, 7.7, Q, () => P.dumpster(C.green)); at(35.5, 7.5, 0, () => P.trash()); at(-51.6, 7.3, 0, () => P.dumpster(C.steel)); at(-17.6, 7.6, 0, () => P.planter(1.6)); at(-22, 7.7, 0, () => P.boxes(2)); at(38, 6.6, 0, () => P.crates(1)); at(-3.2, 6.6, .06, () => P.bags(3, 5));
      // the square
      at(-8.4, 13.2, Math.PI, () => P.stall(pick(C.red, C.blue))); at(-4.2, 13.2, Math.PI, () => P.stall(pick(C.green, C.orange))); at(8.6, 17.6, Math.PI + .1, () => P.stall(pick(C.yellow, C.teal))); at(3.6, 12.4, 0, () => P.tree(6.4, 2.3)); at(3.6, 13.6, 0, () => P.bench()); at(3.6, 11.2, Math.PI, () => P.bench()); at(-8.6, 18.6, 0, () => P.tree(5.8, 2)); at(10.6, 11.4, .5, () => P.umbrella(pick(C.red, C.green))); at(10.6, 11.9, 0, () => P.roundtable()); chairs([[9.8, 11.9, Q], [11.3, 12.3, -2.2]], C.white); at(-9.3, 9.6, 0, () => P.umbrella(pick(C.cream, C.blue))); at(-9.3, 10.1, 0, () => P.roundtable()); chairs([[-10.1, 10, Q], [-8.5, 10.4, -Q]], C.white);
      at(-2.6, 17.6, 0, () => P.crates(2)); at(.8, 18.8, .4, () => P.pallet(3)); at(9.6, 14.6, 0, () => P.planter(2.4, true)); at(-.4, 9.4, 0, () => P.planter(2.2)); P.flat('paper', -6, 15, 1.6, .8, .5); P.flat('paper', 5.8, 16, 1.4, .7, 2.2); P.flat('stain', 6.6, 9.6, 1.6, 1.6);
      for (const [a, c] of [[-11.8, -5.6], [-2.6, 4.6], [7.6, 13.8]]) { b.span('concrete', a, c, 21.7, 22, 0, .95, { tint: open }); b.span('concrete', a - .06, c + .06, 21.64, 22.06, .95, 1.03, { tint: [1.4, 1.35, 1.2, 1] }); }
    });
    // lanes between the houses
    at(-32, 15.4, .2, () => P.crates(2)); at(-32.9, 11.4, 0, () => P.trash()); at(-31.1, 20.4, 0, () => P.drum(C.steel)); at(37.6, 14.2, Q + .05, () => P.car(pick(C.sky, C.green))); at(35.2, 20, 0, () => P.dumpster(C.green)); at(38.6, 20.2, .1, () => P.pallet(4)); at(-53.4, 13, .05, () => P.box(pick('rust', 'teal'))); at(-53, 19.4, 0, () => P.tree(5.6, 1.9)); at(-51.3, 10.4, 0, () => P.trash());
    at(56.6, 10.4, 1.2, () => P.van(pick(C.sand, C.white), 'sign3')); at(54, 17.2, Q, () => P.hedge(5, 1.2)); at(56.5, 20, 0, () => P.tree(6, 2.1)); at(53.6, 24.5, 0, () => P.bush(.7)); at(-56.6, 24.4, .2, () => P.barrier(2.2)); at(56.2, 28.5, Q, () => P.bags(3, 5));

    // yard behind the flats
    at(-31.1, 24.3, Q, () => P.fence(3.6, 1.9)); at(-31.1, 32.6, Q, () => P.fence(7.6, 1.9)); at(-31.1, 40, Q, () => P.fence(3.2, 1.9)); at(-45, 27, 0, () => P.boards(9, 1.6)); at(-35.5, 27, 0, () => P.boards(4.4, 1.6)); at(-51.4, 33.5, Q, () => P.boards(9, 1.6)); at(-44, 30.6, .1, () => P.laundry(5)); at(-36.2, 38.6, Math.PI, () => P.shed(2.6, 2.2)); at(-47.6, 37.4, 0, () => P.beds(3.2)); at(-47.6, 39.3, 0, () => P.beds(3.2)); at(-39.6, 34, 0, () => P.tree(6.2, 2.3)); at(-39.6, 35.4, 0, () => P.bench()); at(-34, 31.4, .5, () => P.roundtable()); chairs([[-34.7, 31.6, Q], [-33.3, 31.3, -Q]], C.white); at(-50, 28.8, 0, () => P.bush(.8)); at(-41.8, 39.6, .3, () => P.crates(2)); at(-55, 33, 0, () => P.palm(6.4)); at(-54.4, 38.6, .1, () => P.box(pick('teal', 'rust'), true)); at(-43, 20.6, 0, () => P.bush(.6)); at(-36.4, 20.4, 0, () => P.boxes(2)); at(-47.4, 20.8, 0, () => P.hedge(4, 1.1));
    // parking
    for (let i = 0; i < 6; i++) b.box('paint', -28.6 + i * 2.9, .02, 38.4, .1, .024, 5, { ghost: true, edge: false, tint: paint('paint', C.white, 1.8) }); at(-27.1, 38.6, Q, () => P.car(pick(C.white, C.red))); at(-24.2, 38.4, -Q, () => P.car(pick(C.teal, C.steel))); at(-18.4, 38.7, Q, () => P.van(pick(C.blue, C.white), 'sign2')); at(-15.4, 31.5, .4, () => P.car(pick(C.yellow, C.navy))); at(-25, 29.6, .1, () => P.crates(3)); at(-28.8, 33.6, 0, () => P.dumpster(C.green)); at(-20, 32.4, 1.1, () => P.barrier(2.2, pick(C.orange, C.yellow))); at(-20.8, 26.6, Q, () => P.bags(3, 5)); at(-13.4, 24.6, 0, () => P.lamppost()); at(-28.7, 24.8, Math.PI, () => P.lamppost()); P.flat('stain', -21.4, 36, 2, 2, 0, .044); P.flat('stain', -25, 33, 1.6, 1.6, 1, .044); P.flat('paper', -17, 28.6, 1.6, .8, 1, .044);
    // playground
    at(-12, 31.6, Q, () => P.fence(5.6, 1.4)); at(-12, 39.4, Q, () => P.fence(4.4, 1.4)); at(14.2, 28.4, Q, () => P.fence(4, 1.9)); at(14.2, 37.4, Q, () => P.fence(8, 1.9)); at(-6, 35.5, .5, () => P.slide()); at(3.4, 36.4, .1, () => P.swing()); at(9.6, 38.6, 0, () => P.tree(6.6, 2.4)); at(-9.4, 28.8, 0, () => P.tree(5.6, 1.9)); at(6.4, 29.4, Math.PI, () => P.bench()); at(-3, 29, Math.PI, () => P.bench()); for (const [x, z, w, d] of [[2, 32.4, 3.4, .2], [2, 29.8, .1, .1]]) b.box('floor', x, 0, z, w, .3, d, { edge: false }); at(9.8, 32.2, .1, () => P.tyres(3)); at(10.6, 33.4, 0, () => P.tyres(2)); at(11.8, 29, .2, () => P.crates(1)); at(-8, 39.6, 0, () => P.hedge(5, 1.2)); at(4, 40.6, 0, () => P.hedge(4, 1.2)); at(12.2, 24.4, .9, () => P.barrier(2.2)); at(-.6, 25.4, 0, () => P.bush(.7)); at(0, 38.8, .3, () => P.bags(3, 5));
    // storage yard
    at(18, 34.6, .04, () => P.box(pick('teal', 'rust'))); at(18.1, 34.8, .02, () => P.box(pick('rust', 'teal')), 2.63); at(21.4, 38, Q, () => P.box(pick('rust', 'teal'), false, C.olive)); at(27.4, 33.4, .02, () => P.box(pick('rust', 'teal'), true)); at(31.8, 37.6, Q + .08, () => P.truck(pick(C.navy, C.olive))); at(22.6, 31.6, .15, () => P.crates(4)); at(31.6, 29.4, .1, () => P.pallet(5)); at(31.6, 29.4, .2, () => P.boxes(2), .725); at(24.4, 28.4, 0, () => P.drum(C.blue)); at(25, 28.9, 0, () => P.drum(C.red)); at(24.3, 29.1, 0, () => P.drum(C.blue)); at(29.6, 25, .3, () => P.pump()); at(33.2, 24.8, 0, () => P.trash()); at(17.4, 28.6, 1.2, () => P.barrier(2.2, C.orange)); P.flat('stain', 24, 35, 2.4, 2.4, 0, .05); P.flat('stain', 29.6, 26.6, 1.8, 1.8, 0, .036); at(34, 30.4, Q, () => P.fence(6, 2)); at(34, 38.8, Q, () => P.fence(5.6, 2));
    // garden of the small house
    at(40, 26, Q, () => P.hedge(4.4, 1.25)); at(40, 35.4, Q, () => P.hedge(7, 1.25)); at(46.6, 22.4, 0, () => P.boards(6, 1.5)); at(44.2, 34.4, 0, () => P.tree(6, 2.2)); at(50.4, 38.4, 0, () => P.tree(5.4, 1.9)); at(47.6, 29.6, 0, () => P.beds(3)); at(47.6, 31.4, 0, () => P.beds(3)); at(52.6, 31, 0, () => P.palm(6.2)); at(43.4, 39.2, .1, () => P.shed(2.4, 2, C.olive)); at(53.4, 37, Q, () => P.boards(6, 1.5)); at(43.6, 27.4, .4, () => P.umbrella(pick(C.cream, C.red))); at(43.6, 27.9, 0, () => P.roundtable()); chairs([[42.8, 28, Q], [44.3, 28.3, -2]], C.white); at(49.6, 26, .2, () => P.planter(2.2, true)); at(47.6, 36.4, .4, () => P.crates(2)); at(37.6, 30.6, .12, () => P.barrier(2.2, C.white)); at(36, 36.4, Q + .1, () => P.car(pick(C.brown, C.sand)));
    // weeds and litter
    for (let i = 0; i < 150; i++) { const x = R(-55, 55), z = R(22, 41.2); if ((x > -30.4 && x < -12) || (x > 14 && x < 40)) continue; at(x, z, 0, () => P.tuft(R(.35, .75))); } for (const [x, z] of [[-33.5, 21], [-30.5, 9.4], [34.5, 9.2], [39.2, 21.6], [-50.5, 22], [51.9, 9]]) at(x, z, 0, () => P.tuft(.6)); at(-34, 23.4, 0, () => P.rubble(1.2, .4)); at(39, 24.6, 0, () => P.rubble(1, .4));
    // wires over the street
    at(-32, 9.4, 0, () => P.pole()); at(35, 9.4, 0, () => P.pole()); at(12.8, 9.2, 0, () => P.pole()); for (const e of [-.6, .6]) { P.wire([-32 + e, 7.2, 9.4], [-35 + e, 7.2, -9.4], .7); P.wire([12.8, 7.2, 9.2 + e * .4], [35, 7.2, 9.4 + e * .4], .9); }

    // --- the edge ---
    { const tones = [C.cream, C.white, C.pink, C.sand, C.sky, C.blue], w = [12, 9, 14, 10, 12, 11, 13, 10, 12, 11, 14]; let x = -62; for (let i = 0; x < 61; i++) { const l = Math.min(w[(i + k * 4) % w.length], 62 - x); at(x + l / 2, 41.6, Math.PI, () => front(l - .02, 2 + ((i * 7 + k * 3) % 3), tones[(i * 5 + k * 2) % 6], (i + k) % 4 === 2 ? 'brick' : '')); x += l; } }
    for (const s of [-1, 1]) { let z = 5; for (let i = 0; z < 41; i++) { const l = Math.min([11, 13, 12.6][i % 3], 41.6 - z); at(s * 62, z + l / 2, -s * Q, () => front(l - .02, 2 + ((i + k + (s > 0 ? 1 : 0)) % 3), [C.sand, C.cream, C.sky, C.pink][(i * 3 + k + (s > 0 ? 2 : 0)) % 4], (i + k) % 3 === 1 ? 'brick' : '')); z += l; } }
    for (let i = 0; i < 7; i++) at(-61.6, -4.5 + i * 1.5, 0, () => P.twall()); P.label('tag' + k, -61.44, 1.9, -1, 5.4, 1.35, Q); P.label('sign7', -61.44, 2.8, 3.4, 1.8, .34, Q); at(-68, 0, Q, () => front(14, 3, pick(C.cream, C.pink), ''));
  };
  half(0); b.in(0, 0, 0, Math.PI, () => half(1));
  const out = b.done(), v = a => new THREE.Vector3(...a); out.solid.thin = true; /* a body inside a wall counts as blocked, so no way leads through one */ return { ...out, marks: { a: spawns.a.map(v), b: spawns.b.map(v), flags: { a: v(flags.a), b: v(flags.b), c: v(flags.c) } }, goals };
}

// Everything the world needs, ready to be shown. Call after the walls are painted (paintSurfaces with all looks).
export function buildTown(laid = layTown()) {
  const { walls, rooms, small, cards, veil, solid, marks } = laid, root = new THREE.Group(), full = mapMaterial(false, true), lite = mapMaterial(true, true), meshes = []; root.name = 'town';
  for (const g of walls) { const m = new THREE.Mesh(g, full), h = new THREE.BufferGeometry(); h.setAttribute('position', g.attributes.position); h.setIndex(g.index); h.setDrawRange(0, g.userData.wide); h.boundingSphere = g.boundingSphere; const d = new THREE.Mesh(h, depthOnly); /* only large faces hide enough to be worth drawing first */ m.name = 'map'; m.renderOrder = 1; d.name = 'depth'; d.renderOrder = -2; root.add(m, d); meshes.push(m); }
  const bits = small.map(g => { const m = new THREE.Mesh(g, full); m.name = 'bits'; m.renderOrder = 1; root.add(m); meshes.push(m); return m; });
  const inside = rooms.map(g => { const m = new THREE.Mesh(g, full); m.name = 'room'; m.renderOrder = 1; root.add(m); meshes.push(m); return m; });
  // The flat pictures. Leaves are lit by the direction they were given, from both sides, and keep their density when they are far.
  const map = paintSheet(dice(9)), plain = m => { m.onBeforeCompile = f => { f.fragmentShader = f.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;').replace('#include <alphatest_fragment>', m.transparent ? '' : '{ vec2 px = fwidth(vMapUv) * vec2(2048., 1024.); diffuseColor.a *= 1. + max(0., log2(max(px.x, px.y))) * .17; } if (diffuseColor.a < .42) discard;'); }; return lit(m, 'scene', { key: m.transparent ? 'veil' : 'card' }); };
  const flat = new THREE.Mesh(cards, plain(new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: .42, side: THREE.DoubleSide }))); flat.name = 'cards'; flat.renderOrder = 1; flat.userData.dark = new THREE.MeshBasicMaterial({ map, alphaTest: .42, side: THREE.DoubleSide, colorWrite: false }); root.add(flat);
  const thin = new THREE.Mesh(veil, plain(new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }))); thin.name = 'veil'; thin.renderOrder = 2; thin.userData.glass = true; root.add(thin);
  // Small pieces, and the furniture of a house, are drawn only near the eye
  const aim = (eye, far) => { for (const m of bits) { const { center, radius } = m.geometry.boundingSphere; m.visible = center.distanceTo(eye) < far + radius; } for (const m of inside) { const { center, radius } = m.geometry.boundingSphere; m.visible = center.distanceTo(eye) < far * .9 + radius; } };
  root.userData.looks = { mesh: meshes[0], meshes, full, lite, aim, more: [flat.material, thin.material, flat.userData.dark, map] }; return { root, solid, marks, bounds: new THREE.Box3(new THREE.Vector3(-66, -.4, -45.8), new THREE.Vector3(66, 15.8, 45.8)) };
}
