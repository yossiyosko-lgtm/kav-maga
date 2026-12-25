// Playing with the fingers, on phones, tablets and iPads. A stick, buttons and dragging, drawn over the match.
// They press the same keys as the keyboard does (see press in js/main.js), so the match itself, the network and the bots never know the difference.
import { el } from './dom.js';
import { settings, set } from '../core/settings.js';

const coarse = matchMedia('(pointer:coarse)'), upright = matchMedia('(orientation:portrait) and (max-width:600px)');
export const canTouch = () => navigator.maxTouchPoints > 0;
// Is this player using his fingers? Decided by the main way of pointing: a laptop with a touch screen still plays with its mouse.
export const hands = () => settings.touch === 'on' || settings.touch !== 'off' && canTouch() && coarse.matches;
// A phone held upright has no room for two thumbs. The match waits and asks to turn it (css/touch.css shows #turn).
export const turned = () => upright.matches && hands();
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && canTouch();
export const installed = () => navigator.standalone || matchMedia('(display-mode:fullscreen),(display-mode:standalone)').matches;
export const canInstall = () => apple && hands() && !installed();
// The whole screen, lying down. Only works right after a touch. Safari on an iPhone cannot do it: there the game fills the screen when it is opened from the home screen.
export async function full() { if (!hands() || apple || installed()) return; try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch { /* the match also works in a window */ } }

const P = { // drawings of 24 x 24
  fire: '<path d="M12 2.5c-2.6 2.700-3.6 5.5-3.6 8.5v10.5h7.200V11c0-3-1-5.800-3.6-8.5zM8.400 17h7.200M8.400 11.5h7.200"/>',
  aim: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5v9M7.5 12h9"/>',
  jump: '<path d="M5 13l7-8 7 8M12 5v15"/>', sit: '<path d="M5 11l7 8 7-8M12 19V4"/>',
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M19.8 2.8v5h-5"/>', swap: '<path d="M4 8.5h14l-4-4.5M20 15.5H6l4 4.5"/>',
  frag: '<circle cx="11" cy="15" r="6.5"/><path d="M9 8.5V5h4v3.5M13 5h4l2 5"/>', smoke: '<path d="M7 18.5a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17 9.3a4.7 4.7 0 0 1 .3 9.2z"/>',
  kits: '<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z"/>', gift: '<path d="M12 3l2.700 5.800 6.300.8-4.600 4.300 1.200 6.300L12 17.100l-5.600 3.100 1.200-6.300L3 9.600l6.300-.8z"/>',
  left: '<path d="M16.500 20c0-7-2-10.500-9.500-11.500M11 4L6 8.400l4.500 5"/>', right: '<path d="M7.500 20c0-7 2-10.500 9.500-11.500M13 4l5 4.400-4.500 5"/>',
  wall: '<path d="M4 3v18M20 12H9M13 7.500L8.500 12l4.500 4.500"/>', pause: '<path d="M8 5v14M16 5v14"/>', board: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  strike: '<path d="M12 2v11M7.5 8.5L12 13l4.5-4.5M3 20l3-3 3 3 3-3 3 3 3-3 3 3"/>',
  follow: '<circle cx="8" cy="8" r="3"/><path d="M2.500 19c.5-4 2.500-6 5.500-6s5 2 5.500 6M17 6v8M13.500 10h7"/>', go: '<path d="M6 21V4M6 5h12l-3.500 4 3.500 4H6"/>', wave: '<path d="M7 13V7.500M10 12V5M13 12V5.500M16 13V8M7 12.500c-1-1.500-3-1-2.500.7C5.500 17 7.500 20.500 12 20.500c4 0 5.500-3 5.500-7.500"/>',
};
const icon = k => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = P[k]; return s; };

let api, pad, box, B = {}, up = false, seen = {}, stick = null, look = null, move = { x: 0, y: 0 }, gone = { x: 0, y: 0 }, lean = 0, firing = false, auto = false, pulse = 0, beat = 0, prey = null;
const held = new Set();
const hold = (code, on) => { if (on === held.has(code)) return; if (on) { held.add(code); api.keys.add(code); } else { held.delete(code); api.keys.delete(code); } };
const tap = code => { api.press(code); setTimeout(() => api.lift(code), 90); };
// How far the view turns: a slow finger is exact, a quick one turns farther. Near an enemy in sight it turns more slowly, because a thumb is less exact than a mouse.
// firm: the finger that holds the sight (settings.touchAim). It has a sensitivity of its own and is slowed only half as much, so it can follow a running enemy.
function drag(l, e, firm = false) {
  const dx = e.clientX - l.x, dy = e.clientY - l.y, ms = Math.max(1, e.timeStamp - l.t), v = Math.hypot(dx, dy) / ms, k = 2.5 * settings.touchSens / settings.sens * (1 + Math.min(1, v / 1.6) * .6) * (firm ? settings.touchAimSens * (1 + (prey?.slow ?? 1)) / 2 : prey?.slow ?? 1);
  l.x = e.clientX; l.y = e.clientY; l.t = e.timeStamp; gone.x += dx * k; gone.y += dy * k * .85;
}
// Where everything lies: how far its middle is from the side and the edge it belongs to, and how big it is, in units that grow with the screen.
// What the player moved, resized or put away himself (js/ui/arrange.js) is kept in settings.touchLayout and wins: { id: { r: right side, t: upper edge, x, y, k: times the usual size, off } }
const HOME = { stick: { r: false, t: false, x: 116, y: 106, s: 128 } }, ALWAYS = ['pause', 'board', 'wave', 'follow', 'go']; let draft = null, stickRight = false, stickSize = 1;
const unit = () => Math.max(.8, Math.min(1.25, Math.min(innerWidth, innerHeight) / 390)) * settings.touchSize, node = id => id === 'stick' ? pad.firstChild : B[id];
const rims = () => { const c = getComputedStyle(pad), n = k => parseFloat(c[k]) || 0; return { l: n('paddingLeft'), r: n('paddingRight'), t: n('paddingTop'), b: n('paddingBottom') / 2 }; }; // the notch and the rounded corners
const holding = () => settings.touchAim === 'hold', where = id => ({ k: 1, off: id === 'fire2' && !holding(), ...HOME[id], /* a thumb that holds the sight cannot also shoot, so then there is a second trigger for the other hand */ ...(draft ?? settings.touchLayout)[id] });
function place(id) {
  const p = where(id), n = node(id), u = unit(), e = rims(), s = HOME[id].s * p.k, fit = (v, room) => Math.max(s / 2, Math.min(room / u - s / 2, v)); // never outside, also on a smaller screen than the one it was arranged on
  n.style.setProperty('--x', fit(p.x, innerWidth - e.l - e.r).toFixed(1)); n.style.setProperty('--y', fit(p.y, innerHeight - e.t - e.b).toFixed(1)); n.style.setProperty('--s', s.toFixed(1)); for (const [c, on] of [['at-right', p.r], ['at-left', !p.r], ['at-top', p.t], ['at-foot', !p.t], ['is-off', p.off]]) n.classList.toggle(c, on);
  if (id === 'stick') { stickRight = p.r; stickSize = p.k; B.giveup.classList.toggle('at-left', p.r); B.giveup.classList.toggle('at-right', !p.r); }
}
// For js/ui/arrange.js
export const layout = {
  ids: () => Object.keys(HOME), where, name: id => id === 'stick' ? 'מקל התנועה' : B[id].ariaLabel, needed: id => id === 'pause' || id === 'stick', node,
  open() { letGo(); draft = structuredClone(settings.touchLayout); pad.hidden = box.hidden = false; for (const n of [pad, box]) { n.classList.add('edit'); for (const c of ['is-dead', 'is-hurt', 'is-board']) flag(n, c, false); } for (const id in HOME) { node(id).hidden = false; place(id); } }, // also after a death, when the match had put most of them away
  change(id, o) { draft[id] = { ...draft[id], ...o }; place(id); },
  // the middle goes to this point of the screen, and from then on it belongs to the side and the edge that are nearer
  move(id, px, py) { const u = unit(), e = rims(), r = px > innerWidth / 2, t = py < innerHeight / 2, round = v => Math.round(v * 10) / 10; layout.change(id, { r, t, x: round((r ? innerWidth - e.r - px : px - e.l) / u), y: round((t ? py - e.t : innerHeight - e.b - py) / u) }); },
  // whose circle is under the finger. Small ones are easier to catch than they look
  at(px, py) { let best = null, near = 1.15; for (const id in HOME) { const b = node(id).getBoundingClientRect(), d = Math.hypot(px - b.x - b.width / 2, py - b.y - b.height / 2) / Math.max(22, b.width / 2) * (id === 'stick' ? 1.1 : 1); if (d < near) { near = d; best = id; } } return best; },
  // buttons that lie on this one: a finger in the middle would press the wrong thing
  under(id) { const mid = n => { const b = n.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, b.width / 2]; }, a = mid(node(id)); return where(id).off || id === 'stick' ? [] : Object.keys(HOME).filter(k => { if (k === id || k === 'stick' || where(k).off) return false; const b = mid(node(k)); return Math.hypot(a[0] - b[0], a[1] - b[1]) < a[2] + b[2] - 5; }); },
  flip() { for (const id in HOME) if (!ALWAYS.includes(id)) layout.change(id, { r: !where(id).r }); }, reset() { draft = {}; for (const id in HOME) place(id); },
  close(keep) { if (!draft) return; const d = draft; draft = null; if (keep) set('touchLayout', d); for (const n of [pad, box]) { n.classList.remove('edit'); n.hidden = true; } up = false; for (const id in HOME) place(id); },
};
// One button. o: down, up, look (dragging from here also turns the view), fixed: not for the player to move
function button(id, label, x, y, size, o = {}, side = 'right') {
  const b = B[id] = el('button', { type: 'button', tabIndex: -1, className: 't-' + id, ariaLabel: label }); if (P[o.icon ?? id]) b.append(icon(o.icon ?? id)); else b.append(el('span', {}, label)); if (o.text) b.append(el('span', {}, o.text)); if (o.count) b.append(b.count = el('b'));
  if (o.fixed) { b.style.setProperty('--x', x); b.style.setProperty('--y', y); b.style.setProperty('--s', size); b.classList.add(side === 'wide' ? 'wide' : 'at-' + side, 'at-foot'); } else HOME[id] = { r: side !== 'left', t: side === 'top', x, y, s: size }; if (ALWAYS.includes(id)) b.classList.add('always'); b.l = null; // the finger that holds it
  b.addEventListener('pointerdown', e => { e.preventDefault(); if (b.l) return; try { b.setPointerCapture(e.pointerId); } catch { /* not a real finger */ } b.l = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, from: [e.clientX, e.clientY] }; b.classList.add('on'); o.down?.(); });
  b.addEventListener('pointermove', e => { if (!b.l || e.pointerId !== b.l.id || !o.look) return; const firm = !!o.firm?.(); drag(b.l, e, firm); if (firm) b.style.translate = `${e.clientX - b.l.from[0]}px ${e.clientY - b.l.from[1]}px`; }); // that button goes along with the finger
  const end = e => { if (!b.l || e.pointerId !== b.l.id) return; free(b); o.up?.(); }; for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, end); return b;
}
const free = b => { b.l = null; b.classList.remove('on'); b.style.translate = ''; };
const key = code => ({ down: () => api.press(code), up: () => api.lift(code) });
export function init(a) {
  api = a; pad = el('div', { id: 'pad' }, el('div', { className: 'ring' }, el('i'))); const { input } = api, trigger = { look: true, icon: 'fire', down: () => { firing = true; pulse = 0; input.fire = true; api.taps.add('Fire'); }, up: () => { if (B.fire.l || B.fire2.l) return; firing = false; input.fire = false; } };
  box = el('div', { id: 'buttons' },
    button('fire', 'ירי', 122, 112, 84, trigger), button('fire2', 'ירי ליד השנייה', 178, 292, 60, trigger, 'left'),
    button('aim', 'כוונת', 46, 190, 62, { look: true, down: () => { if (seen.arm) { input.aim = true; setTimeout(() => { input.aim = false; }, 120); } else input.aim = holding() || !input.aim; }, up: () => { if (holding()) input.aim = false; }, firm: holding }),
    button('jump', 'קפיצה', 42, 112, 56, { ...key('Space'), look: true }), button('sit', 'ישיבה', 58, 42, 52, key('KeyC')), button('reload', 'טעינה', 124, 38, 48, key('KeyR')), button('swap', 'החלפת נשק', 184, 38, 48, { down: () => tap(seen.slot ? 'Digit1' : 'Digit2') }),
    button('frag', 'רימון רסס', 194, 158, 48, { ...grenade('KeyG'), count: true }), button('smoke', 'רימון עשן', 208, 98, 48, { ...grenade('KeyT'), count: true }), button('kits', 'חבישה', 144, 192, 50, { ...key('KeyH'), count: true }), button('gift', 'יכולת התפקיד', 104, 238, 54, key('KeyB')),
    button('left', 'הצצה שמאלה', 34, 216, 44, { down: () => bend(-1) }, 'left'), button('right', 'הצצה ימינה', 88, 226, 44, { down: () => bend(1) }, 'left'), button('wall', 'היצמדות לקיר', 146, 212, 50, key('KeyV'), 'left'),
    button('follow', 'לוחמים אחריי', 172, 28, 40, key('KeyZ'), 'top'), button('go', 'שליחת הלוחמים לשם', 124, 28, 40, key('KeyX'), 'top'),
    button('save', 'הצלה', 246, 214, 78, { ...key('KeyF'), icon: 'kits', text: 'להציל' }), button('strike', 'הפגזה', 46, 254, 54, { ...key('Digit5'), text: 'הפגזה' }),
    button('giveup', 'ויתור', 122, 60, 74, { ...key('Space'), fixed: true }), button('deploy', 'חזרה עכשיו', 0, 0, 0, { down: () => tap('Space'), fixed: true }, 'wide'),
    button('pause', 'תפריט', 28, 28, 40, { up: () => api.pause() }, 'top'), button('board', 'טבלת ניקוד', 76, 28, 40, { down: () => api.keys.has('Tab') ? api.keys.delete('Tab') : api.keys.add('Tab') }, 'top'), button('wave', 'נפנוף לשלום', 220, 28, 40, { down: () => tap('KeyY') }, 'top'));
  const turn = el('div', { id: 'turn' }, el('p', {}, 'סובבו את המכשיר לרוחב'), el('small', {}, 'אם המסך לא מסתובב, בטלו את נעילת הסיבוב של המכשיר.'), el('button', { type: 'button', onclick: () => api.pause() }, 'תפריט'));
  const hud = document.getElementById('hud'); hud.before(pad); hud.after(box, turn); pad.hidden = box.hidden = turn.hidden = true;
  // The part around the stick moves, all the rest turns the view. Each finger is followed for itself.
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch { /* not a real finger */ } if (!seen.alive) api.taps.add('Fire'); // in a round: over the shoulder of the next friend. The finger is followed all the same: it is still there when the player is back
    if (!stick && (stickRight ? innerWidth - e.clientX : e.clientX) < innerWidth * .4 && e.clientY > innerHeight * .28) { stick = { id: e.pointerId, x: e.clientX, y: e.clientY }; ring(); push(e); } else if (!look) look = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
  });
  pad.addEventListener('pointermove', e => { if (e.pointerId === stick?.id) push(e); else if (e.pointerId === look?.id) drag(look, e); });
  const end = e => { if (e.pointerId === stick?.id) { stick = null; move.x = move.y = 0; ring(); } if (e.pointerId === look?.id) look = null; }; for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(k, end);
  for (const n of [pad, box]) { n.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); n.addEventListener('contextmenu', e => e.preventDefault()); } // no invented mouse, no zoom, no magnifying glass
  addEventListener('popstate', () => { if (up) api.pause(); }); // the back button of Android opens the menu instead of leaving the match
  addEventListener('resize', scale); coarse.addEventListener('change', () => { if (!hands()) letGo(); }); scale();
}
const grenade = code => ({ look: true, down: () => { api.input.aim = false; api.press(code); }, up: () => api.lift(code) });
const bend = to => { lean = lean === to ? 0 : to; };
export function scale() { document.documentElement.style.setProperty('--touch', String(unit())); for (const id in HOME) place(id); }
const reach = () => 52 * unit() * stickSize;
function push(e) {
  const R = reach(); let x = e.clientX - stick.x, y = e.clientY - stick.y, d = Math.hypot(x, y); if (d > R * 1.5) { const over = (d - R * 1.5) / d; stick.x += x * over; stick.y += y * over; x -= x * over; y -= y * over; d = R * 1.5; ring(); } // the stick comes along with a thumb that went far
  move.x = x / R; move.y = y / R; const k = Math.min(1, R / Math.max(d, 1)); pad.firstChild.firstChild.style.transform = `translate(${(x * k).toFixed(1)}px,${(y * k).toFixed(1)}px)`;
}
function ring() { const r = pad.firstChild; r.classList.toggle('on', !!stick); if (stick) { r.style.left = stick.x + 'px'; r.style.top = stick.y + 'px'; } else { r.style.left = r.style.top = r.firstChild.style.transform = ''; } }
// Everything released: a menu, a phone call, death
export function letGo() {
  if (!api) return; for (const c of [...held]) hold(c, false); for (const b of Object.values(B)) if (b.l) free(b); if (firing || auto) api.input.fire = false; if (up) api.input.aim = false;
  stick = look = null; firing = auto = false; lean = 0; move.x = move.y = gone.x = gone.y = 0; prey = null; if (pad) ring(); }
// The enemy nearest to the middle of the view, if he can really be seen: not through walls or smoke
function find(match) {
  const m = match.me, eye = match.eye(m), c = Math.cos(m.pitch), fx = -Math.sin(m.yaw) * c, fy = Math.sin(m.pitch), fz = -Math.cos(m.yaw) * c; let best = null, near = .2;
  for (const p of match.players) { if (p.team === m.team || !p.alive || p.down > 0) continue; const at = p.cap.start, x = at.x - eye.x, y = at.y + .55 - eye.y, z = at.z - eye.z, d = Math.hypot(x, y, z); if (d > 90) continue; const a = Math.acos(Math.min(1, (x * fx + y * fy + z * fz) / d)); if (a < near) { near = a; best = p; best.away = d; } }
  if (!best) return null; const size = Math.atan(.5 / best.away), rim = size * 1.6 + .035; if (near > rim) return null; const at = best.cap.start.clone(); at.y += .55; if (!match.seen(eye, at)) { at.y += .5; if (!match.seen(eye, at)) return null; }
  return { on: near < size * .75, d: best.away, slow: .5 + .5 * Math.max(0, Math.min(1, (near - size) / (rim - size))) };
}
const flag = (n, cls, on) => { if (n['_' + cls] !== on) n.classList.toggle(cls, n['_' + cls] = on); }, seeIf = (id, on) => { if (B[id].hidden === on) B[id].hidden = !on; }, count = (id, v) => { const n = B[id]; if (n._v !== v) { n._v = v; n.count.textContent = v; n.classList.toggle('none', !v); } };
// Before every step of the match. dt: seconds since the last one
export function update(match, dt, paused, sitting, mate) {
  if (draft) { if (document.body.dataset.screen === 'arrange') return; layout.close(false); }
  const fight = !!match && match.phase !== 'ended' && hands(), on = fight && !paused; if (document.body.classList.contains('touch') !== fight) document.body.classList.toggle('touch', fight); if (on !== up) { up = on; pad.hidden = box.hidden = box.nextSibling.hidden = !on; if (!on) letGo(); else if (!history.state?.match) history.pushState({ match: 1 }, ''); } if (!on) return;
  const m = match.me, { input } = api, s = seen, hurt = m.down > 0, g = m.guns[m.slot]; if (turned()) { letGo(); input.dx = input.dy = 0; return; }
  s.alive = m.alive; s.slot = m.slot; s.arm = !!m.arm; if (!m.alive || hurt) { input.aim = false; lean = 0; if (!m.alive && firing) { firing = false; input.fire = false; } }
  else if (B.aim.l && holding()) { if (!s.arm && !B.frag.l && !B.smoke.l) input.aim = true; const { x, from } = B.aim.l, far = x - from[0]; if (Math.abs(far) > 18 && (far > 0 ? x > innerWidth - 26 : x < 26)) gone.x += Math.sign(far) * 420 * settings.touchAimSens / settings.sens * dt; } // the finger reached the end of the screen: the view goes on turning
  // the stick: eight directions, and running when it is pushed all the way forward
  const d = Math.hypot(move.x, move.y), x = move.x / (d || 1), y = move.y / (d || 1), go = d > .22, run = d > .92 && y < -.72; hold('KeyW', go && y < -.38); hold('KeyS', go && y > .38); hold('KeyA', go && x < -.38); hold('KeyD', go && x > .38);
  hold('ShiftLeft', run && !input.aim || input.aim && !go && g?.w.optic === 'full'); if (run && !input.aim) lean = 0; hold('KeyQ', lean < 0); hold('KeyE', lean > 0); // a long telescope is held still by itself while one stands
  input.dx += gone.x; input.dy += gone.y; gone.x = gone.y = 0; if (beat++ % 3 === 0) prey = m.alive && !hurt && match.phase === 'live' ? find(match) : null;
  // Weapons that fire once for each press go on while the button is held, a little slower than quick fingers
  if (settings.autoFire && g && !hurt && m.alive) { const want = !!prey?.on && prey.d < g.w.range * 1.3 && !m.arm && !m.heal; if (want !== auto) { auto = want; if (!firing) { input.fire = want; pulse = 0; if (want) api.taps.add('Fire'); } } } else auto = false;
  if ((firing || auto) && g && !g.w.auto && (pulse += dt) > .19) { pulse = 0; api.taps.add('Fire'); }
  const st = match.snapshot.me; flag(box, 'is-dead', !m.alive); flag(pad, 'is-dead', !m.alive); flag(box, 'is-hurt', hurt); flag(B.aim, 'set', input.aim); flag(B.sit, 'set', sitting); flag(B.left, 'set', lean < 0); flag(B.right, 'set', lean > 0); const board = api.keys.has('Tab'); flag(B.board, 'set', board); flag(box, 'is-board', board); flag(B.wall, 'set', st.hint === 'cover');
  count('frag', m.frag); count('smoke', m.smoke); count('kits', m.kits); const full = m.charge >= 1; flag(B.gift, 'ready', full); const part = full ? 1 : Math.round((m.charge ?? 0) * 40) / 40; if (B.gift._p !== part) B.gift.style.setProperty('--p', B.gift._p = part);
  seeIf('save', !!mate || m.saving != null); seeIf('wall', !!st.hint); seeIf('strike', !!st.ready?.includes('strike')); seeIf('deploy', !!st.canDeploy); seeIf('giveup', hurt); seeIf('wave', !!match.net); const mates = !match.mode.rounds || match.players.length > 2; seeIf('follow', mates); seeIf('go', mates); if (s.kind !== match.squad.kind) { s.kind = match.squad.kind; B.follow.classList.toggle('set', s.kind === 'follow'); }
}
