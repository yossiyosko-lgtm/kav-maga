// In-match HUD. Reads only match.snapshot and bus events, never game internals.
import * as THREE from 'three';
import { el, clock, LETTER } from './dom.js';
import { on, emit } from '../core/bus.js';
import { settings } from '../core/settings.js';
import { STREAKS as ALL, WEAPONS } from '../core/weapons.js';
import { weaponThumbs } from '../game/models.js';
import { assignRole } from '../core/roles.js';
import { hands } from './touch.js';

const root = document.getElementById('hud'), R = {}, KIT = [['kits', 'H', 'חבישה'], ['frag', 'G', 'רימון רסס'], ['smoke', 'T', 'רימון עשן']];
// The four roles. The first weapon decides which one a player has (js/core/roles.js).
export const ROLE = { medic: { name: 'חובש', gift: 'ריפוי לחברים', brief: 'מציל פצועים ומרפא חברים קרובים' }, assault: { name: 'מסתער', gift: 'ארגז תחמושת', brief: 'מניח ארגז תחמושת לקבוצה' }, breacher: { name: 'פורץ', gift: 'מיגון לחברים', brief: 'נותן מיגון לחברים קרובים' }, sniper: { name: 'צלף', gift: 'סריקת אויבים', brief: 'מסמן אויבים קרובים על המפה' } };
export const roleOf = id => { const p = { guns: [{ id }] }; assignRole(p); return ROLE[p.role]; };
const STREAKS = ALL.filter(s => s.id === 'strike'); // a scan and armour now come from the roles
const DOWN = 10, REACH = 2; // seconds on the ground, and how close a medic must be
// The browser works through everything that is written to the page, also when nothing changed. So: only changes, and no finer than the eye can see.
const put = (n, v) => { if (n._v !== v) n.textContent = n._v = v; };
const sty = (n, k, v) => { const was = n._s ??= {}; if (was[k] === v) return; was[k] = v; if (k[0] === '-') n.style.setProperty(k, v); else n.style[k] = v; };
const pct = x => Math.round(x * 200) / 2 + '%', px = x => Math.round(x * 2) / 2 + 'px';
const ref = (k, cls, ...kids) => (R[k] = el('div', { className: cls }, ...kids));
let last = null, subs = [], timers = new Set();
const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

export const near = { mate: null }; // a wounded friend whom this player can save right now
let fingers = false; const say = (keys, touch) => fingers ? touch : keys; // on a phone nobody has a letter to press
export function mount() {
  unmount(); root.hidden = false; shown = null; fingers = hands();
  R.map = el('canvas', { width: 220, height: 220, className: 'minimap' });
  R.flags = {};
  root.append(
    ref('hurt', 'hurt'), ref('scope', 'scope'), ref('tags', 'tags'), ref('world', 'world'), ref('dirs', 'dirs'),
    el('div', { className: 'cross' }, ...['t', 'b', 'l', 'r'].map(k => ref('c' + k, 'c-' + k))), ref('mark', 'mark', el('i'), el('i'), el('i'), el('i')),
    el('div', { className: 'tl' }, R.map, ref('feed', 'feed')),
    el('div', { className: 'top' }, ref('sa', 'score ally'), el('div', { className: 'mid' }, ref('time', 'time'), ref('mode', 'mode'), ref('ping', 'ping'), ref('flagrow', 'flagrow'), ref('left', 'left')), ref('sb', 'score foe')),
    ref('fallen', 'wound', el('strong', {}, 'נפצעת'), el('b'), el('div', {}, el('i')), el('p'), el('small', {}, say('WASD: זחילה. רווח לחוץ: ויתור', 'אפשר לזחול למחסה. לוויתור: להחזיק')), ref('next', 'next')), ref('hint', 'hint'), ref('doing', 'doing', el('span'), el('div', {}, el('i'))), ref('points', 'points'), ref('banner', 'banner'),
    el('div', { className: 'vitals' }, ref('squad', 'squad'), el('div', { className: 'kit' }, ...KIT.map(([k, key, name]) => ref('k_' + k, 'item', el('b', {}, key), el('span', {}, name), el('em'))), ref('gift', 'item gift', el('b', {}, 'B'), el('span'), el('em'))),
      el('div', { className: 'body' }, ref('hpn', 'hpn'), el('div', { className: 'bars' }, ref('armor', 'bar armor', el('i')), ref('hp', 'bar hp', el('i'))))),
    el('div', { className: 'arms' }, el('div', { className: 'streaks' }, ...STREAKS.map(s => ref('st_' + s.id, 'streak', el('b', {}, s.key), el('span', {}, s.name), el('em')))),
      el('div', { className: 'ammo' }, ref('mag', 'mag'), el('div', {}, ref('reserve', 'reserve'), ref('wname', 'wname'))), ref('reload', 'reload', el('i'))),
    ref('death', 'death', ref('fell', 'fell'), ref('pick', 'pick'), ref('back', 'back')), ref('board', 'board'));
  root.append(el('p', { className: 'click' }, 'לחצו על המסך כדי לשלוט בעכבר')); R.names = new Map(); R.calls = new Map();
  R.cards = null;
  R.death.hidden = R.board.hidden = R.fallen.hidden = true;
  subs = [
    on('kill', kill), on('hit', e => { R.mark.className = 'mark' + (e.blocked ? ' blocked' : e.kill ? ' kill' : e.head ? ' head' : ''); void R.mark.offsetWidth; R.mark.classList.add('go'); }),
    on('points', e => { const n = el('div', {}, el('b', {}, '+' + e.amount), ' ' + e.text); R.points.prepend(n); later(() => n.remove(), 1500); }),
    on('ammo', e => { const n = el('div', { className: 'ammo-in' }, el('b', {}, '+' + e.amount), e.amount ? ' כדורים' : ''); if (e.kit) n.append(el('b', {}, e.amount ? '  +1' : '+1'), ' תחבושת'); if (!e.amount) n.firstChild.remove(); if (!n.textContent) n.append('רימון רסס'); R.points.prepend(n); later(() => n.remove(), 1700); }),
    on('down', down), on('ability', p => { const o = ROLE[p.role]; if (last && o && p.team === last.me.team) toast(p.id === mine()?.id ? o.gift : `${p.name}: ${o.gift}`); }),
    on('damage', damage), on('streak', e => banner(`${e.name} מוכן`, say(`לחצו ${e.key} להפעלה`, 'הכפתור הצהוב בצד ימין'))),
    on('start', () => banner(last?.round ? `סבב ${last.round.n}` : last?.modeName ?? '', last?.round ? 'מי שנופל מחכה לסבב הבא' : last?.mode === 'dom' ? 'כבשו והחזיקו בנקודות' : 'חסלו את היריב')),
    on('round', e => { if (!last) return; const us = e.winner === last.me.team; banner(!e.winner ? 'הסבב בתיקו' : us ? 'הסבב שלנו' : 'הסבב שלהם', '', !e.winner ? '' : us ? 'ally' : 'foe'); }), on('fresh', () => { R.banner._n = 0; }), on('point', () => last && banner('הנקודה נפתחה', 'מי שכובש אותה לוקח את הסבב')),
    on('squad', e => { const n = e.n, men = n === 1 ? 'לוחם אחד' : `${n} לוחמים`; toast(e.kind === 'free' ? 'הלוחמים משוחררים' : !n ? 'אין לוחם פנוי בקרבת מקום' : e.kind === 'follow' ? `${men} באים אחריך` : `${men} בדרך לנקודה`); }),
    on('capture', e => last && banner(e.team === last.me.team ? `נקודה ${LETTER[e.id]} בידינו` : `איבדנו את נקודה ${LETTER[e.id]}`, '', e.team === last.me.team ? 'ally' : 'foe')),
  ];
}
export function unmount() { subs.forEach(f => f()); subs = []; timers.forEach(clearTimeout); timers.clear(); root.replaceChildren(); root.hidden = true; last = null; }

const side = t => (t === last?.me.team ? 'ally' : 'foe');
function kill(e) {
  const n = el('div', { className: (e.by?.me || e.victim.me) ? 'mine' : '' }, e.by && el('span', { className: side(e.by.team) }, e.by.name), el('em', {}, e.by ? e.weapon + (e.head ? ' ◎' : '') : e.weapon || 'נפילה'), el('span', { className: side(e.victim.team) }, e.victim.name));
  R.feed.append(n); while (R.feed.children.length > 5) R.feed.firstChild.remove(); later(() => n.remove(), 6000);
}
// Somebody was knocked down, and can still be saved
function down(p) {
  const by = p.downedBy?.by; if (!last) return; const me = mine()?.id, n = el('div', { className: 'hurtline' + (p.id === me || by?.id === me ? ' mine' : '') }, by && el('span', { className: side(by.team) }, by.name), el('em', {}, 'פצע את'), el('span', { className: side(p.team) }, p.name));
  R.feed.append(n); while (R.feed.children.length > 5) R.feed.firstChild.remove(); later(() => n.remove(), 5000); if (by && by.id === me && p.id !== me) toast('נפל. עוד אפשר להציל אותו');
}
const mine = () => last?.players.find(p => p.me);
function banner(a, b = '', cls = '') { const n = el('div', { className: cls }, el('strong', {}, a), b && el('span', {}, b)); R.banner.replaceChildren(n); later(() => n.remove(), 2600); }
function toast(text) { const n = el('div', { className: 'order' }, text); R.points.prepend(n); later(() => n.remove(), 1900); }
function damage(e) {
  R.hurt.classList.remove('go'); void R.hurt.offsetWidth; R.hurt.classList.add('go');
  if (!e.from || !last) return;
  const { pos, yaw } = last.me, dx = e.from.x - pos.x, dz = e.from.z - pos.z;
  const n = el('i'); n.style.transform = `rotate(${Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), -dx * Math.sin(yaw) - dz * Math.cos(yaw))}rad)`;
  R.dirs.append(n); later(() => n.remove(), 900);
}
const proj = new THREE.Vector3(); let beat = 0, shown = null;
export function render(s, world, showBoard) {
  last = s; const m = s.me, w = m.weapon, foe = m.team === 'a' ? 'b' : 'a'; beat++; quick(s, world, w, m); if (beat % (1 + (world.thrift ?? 0)) === 0 || m.alive !== shown || showBoard === R.board.hidden) { shown = m.alive; rest(s, world, m, w, foe, showBoard); } if (beat % (2 + (world.thrift ?? 0)) === 0) minimap(s, world.minimap);
}
// Numbers and bars: every frame on a fast computer, every second or third on a slow one
function rest(s, world, m, w, foe, showBoard) {
  put(R.sa, String(Math.floor(s.scores[m.team]))); put(R.sb, String(Math.floor(s.scores[foe]))); put(R.time, clock(s.timeLeft)); put(R.mode, s.round ? `סבב ${s.round.n} · מנצחים ב־${s.limit}` : `${s.modeName} · עד ${s.limit}`);
  if (s.round) { const k = `${s.round.left[m.team]}/${s.round.left[foe]}`; if (R.left._v !== k) { R.left._v = k; const pips = (t, cls) => el('span', { className: cls }, ...s.players.filter(p => p.team === t).sort((a, b) => b.alive - a.alive).map(p => el('i', { className: p.alive ? '' : 'out' }))); R.left.replaceChildren(pips(m.team, 'ally'), pips(foe, 'foe')); } }
  put(R.ping, s.ping ? `השהיה ${s.ping}` : ''); R.ping.classList.toggle('bad', s.ping > 220);
  const hurt = m.alive && m.down > 0, own = s.players.find(p => p.me); R.fallen.hidden = !hurt; root.classList.toggle('wounded', hurt); if (hurt) wound(s, own, m);
  const mate = m.alive && !hurt && m.role === 'medic' && m.saving == null ? s.players.find(p => p.team === m.team && p.down > 0 && p.pos.distanceTo(m.pos) < REACH) : null; near.mate = mate;
  put(R.hint, hurt ? '' : mate ? say(`F לחוץ: להציל את ${mate.name}`, `החזיקו ״להציל״: ${mate.name}`) : m.arm ? say('משחררים וזורקים. עכבר ימני: ביטול', 'משחררים וזורקים. כפתור הכוונת: ביטול') : m.alive && !m.heal && m.kits && m.hp < m.hpMax * .5 ? say('H: חבישה', 'צריך לחבוש') : !m.alive || !m.hint || m.ads > .2 ? '' : m.hint === 'cover' ? say('עכבר ימני ליד פינה: הצצה. V: לעזוב את הקיר', 'כיוון ליד פינה: הצצה') : say('V: היצמדות לקיר', ''));
  R.time.classList.toggle('low', s.timeLeft < 30);
  put(R.hpn, String(Math.ceil(m.hp))); sty(R.hp.firstChild, 'width', pct(m.hp / m.hpMax)); sty(R.hp, '--n', String(m.parts)); sty(R.armor.firstChild, 'width', pct(m.armor / 100)); sty(R.armor, 'visibility', m.armor > 0 ? '' : 'hidden');
  R.hp.classList.toggle('low', m.hp < m.hpMax * .34); sty(R.hurt, '--low', String(hurt ? .85 : m.alive ? Math.round(Math.max(0, 1 - m.hp / (m.hpMax * .4)) * 50) / 50 : 0));
  for (const [k] of KIT) { const n = R['k_' + k]; n.classList.toggle('none', !m[k]); n.classList.toggle('on', k === 'kits' ? m.heal > 0 : m.arm === k); put(n.lastChild, String(m[k])); }
  put(R.squad, s.squad.n ? (s.squad.kind === 'go' ? `${s.squad.n} בעמדה. Z: אליי` : `${s.squad.n} איתך. Z: שחרור`) : 'Z: לוחמים אחריי. X: שליחה לנקודה'); R.squad.classList.toggle('on', s.squad.n > 0);
  const o = ROLE[m.role]; R.gift.hidden = !o; if (o) { const full = m.charge >= 1; put(R.gift.children[1], o.gift); put(R.gift.lastChild, full ? 'מוכן' : Math.floor((m.charge ?? 0) * 100) + '%'); R.gift.classList.toggle('ready', full); sty(R.gift, '--p', String(Math.round((m.charge ?? 0) * 50) / 50)); }
  const helped = m.saving != null && s.players.find(p => p.n === m.saving), busy = helped || m.heal; R.doing.hidden = !busy; if (busy) { put(R.doing.firstChild, helped ? `מצילים את ${helped.name}` : 'חובשים'); sty(R.doing.lastChild.firstChild, 'width', pct(helped ? m.saveProgress : m.heal)); }
  put(R.mag, String(w.mag)); put(R.reserve, String(w.reserve)); put(R.wname, o ? `${w.name} · ${o.name}` : w.name); R.mag.classList.toggle('low', w.mag <= w.magSize * .25);
  sty(R.reload, 'visibility', w.reload ? '' : 'hidden'); sty(R.reload.firstChild, 'width', pct(w.reload));
  for (const st of STREAKS) { const n = R['st_' + st.id], ready = m.ready.includes(st.id); n.classList.toggle('ready', ready); put(n.lastChild, ready ? '' : `${Math.min(m.streak, st.kills)}/${st.kills}`); }
  R.death.hidden = m.alive; root.classList.toggle('fallen', !m.alive);
  if (!m.alive) picker(m, s.round);
  if (s.phase === 'countdown') { const t = Math.max(1, Math.ceil(s.countdown)); if (R.banner._n !== t) { R.banner._n = t; banner(String(t), s.round ? `סבב ${s.round.n} מתחיל` : 'הקרב מתחיל'); } }
  R.board.hidden = !showBoard; if (showBoard && (!R.board._t || performance.now() - R.board._t > 250)) { R.board._t = performance.now(); R.board.replaceChildren(scoreboard(s)); }
}
// What must follow the eye without delay
function quick(s, world, w, m) {
  // crosshair gap follows the real bullet spread
  const gap = 4 + m.spread / (world.camera.fov * Math.PI / 360) * innerHeight / 2, hide = !m.alive || m.down > 0 || m.saving != null || m.sprint || m.ads > .6;
  sty(R.ct.parentNode, 'opacity', hide ? '0' : '1');
  if (!hide) { const p = px(gap), n = px(-gap); sty(R.ct, 'transform', `translateY(${n})`); sty(R.cb, 'transform', `translateY(${p})`); sty(R.cl, 'transform', `translateX(${n})`); sty(R.cr, 'transform', `translateX(${p})`); }
  R.scope.hidden = !(w.optic && m.ads > .9); if (w.optic && R.scope.className !== 'scope ' + w.optic) R.scope.className = 'scope ' + w.optic;
  flags(s, world); tags(s, world); calls(s, world);
}
// On the ground: how much time is left, and who can come. While somebody works on him the bar fills up instead of running out.
function wound(s, own, m) {
  const helper = s.players.find(p => p.saving === own.n && p.alive), bar = R.fallen.children[2].firstChild; R.fallen.classList.toggle('helped', !!helper); put(R.fallen.children[1], String(Math.ceil(m.down))); sty(bar, 'width', pct(helper ? helper.saveProgress : m.down / DOWN));
  let near = null, far = 1e9; if (!helper) for (const p of s.players) if (p.team === m.team && !p.me && p.alive && !(p.down > 0) && p.role === 'medic') { const d = p.pos.distanceTo(m.pos); if (d < far) { far = d; near = p; } }
  if (!R.next.firstChild) R.next.append('בחיים הבאים:', ...m.choices.map((id, i) => el('span', { onclick: () => emit('choose', { id }) }, el('b', {}, i + 1), WEAPONS[id].name))); m.choices.forEach((id, i) => R.next.children[i].classList.toggle('on', id === m.choice)); // whoever lay there long returns at once, so the weapon is chosen here
  put(R.fallen.children[3], helper ? `${helper.name} מציל אותך` : near ? `${near.name}, חובש, ${Math.round(far)} מ׳ ממך` : 'אין חובש פנוי בקבוצה');
}
// Wounded friends: a sign above them. A medic sees it also at the edge of the screen and with the distance.
const calling = new Set();
function calls(s, world) {
  calling.clear(); const medic = s.me.role === 'medic' && s.me.alive && !(s.me.down > 0);
  if (s.me.alive) for (const p of s.players) {
    if (p.me || p.team !== s.me.team || !p.alive || !(p.down > 0)) continue; proj.copy(p.pos); proj.y += .75; const d = proj.distanceTo(world.camera.position); proj.project(world.camera); const behind = proj.z > 1, out = behind || Math.abs(proj.x) > .95 || Math.abs(proj.y) > .85; if (out && !medic || !medic && d > 45) continue;
    calling.add(p.id); let n = R.calls.get(p.id); if (!n) { n = el('div', { className: 'call' }, el('i'), el('span')); R.calls.set(p.id, n); R.world.append(n); } n.hidden = false; const x = Math.min(.95, Math.max(.05, behind ? (proj.x > 0 ? .05 : .95) : proj.x / 2 + .5)), y = behind ? .62 : Math.min(.8, Math.max(.15, .5 - proj.y / 2));
    n.classList.toggle('medic', medic); n.classList.toggle('taken', s.players.some(q => q.saving === p.n)); put(n.lastChild, medic ? `${p.name} · ${Math.round(p.pos.distanceTo(s.me.pos))} מ׳` : p.name); sty(n, '--p', String(Math.round(p.down / DOWN * 40) / 40)); sty(n, 'transform', `translate(${(x * innerWidth).toFixed(1)}px,${(y * innerHeight).toFixed(1)}px) translate(-50%,-100%)`);
  }
  for (const [id, n] of R.calls) if (!calling.has(id)) n.hidden = true;
}
// After dying: choose the weapon for the next life
function picker(m, round) {
  if (!R.cards || m.choices.some(id => !R.cards[id])) {
    const pics = weaponThumbs(m.choices); R.cards = {};
    R.pick.replaceChildren(...m.choices.map((id, i) => (R.cards[id] = el('button', { type: 'button', tabIndex: -1, onclick: () => emit('choose', { id }) }, el('b', {}, i + 1), el('img', { src: pics[id], alt: '' }), el('strong', {}, WEAPONS[id].name), el('span', {}, `${roleOf(id).name} · ${roleOf(id).gift}`)))));
  }
  put(R.fell, m.killer ? `${m.killer} חיסל אותך עם ${m.killedWith}` : m.killedWith ? 'נפלת מהרימון שלך' : m.killedWith === '' ? 'נפלת מהמפה' : 'הצטרפת באמצע סבב');
  for (const id of m.choices) R.cards[id].classList.toggle('on', id === m.choice);
  if (round) return put(R.back, round.over ? 'הסבב הבא מתחיל מיד' : 'חוזרים בסבב הבא.' + (m.watching ? ` עוקבים אחרי ${m.watching}. ` + say('רווח: שחקן אחר', 'נגיעה במסך: שחקן אחר') : ''));
  put(R.back, `חזרה לקרב בעוד ${Math.max(1, Math.ceil(m.respawnIn))}` + (m.canDeploy ? say('. רווח: חזרה עכשיו', '') : ''));
}
// Names above real players only, small and without a background. They fade near the crosshair so they never cover a target.
const seen = new Set();
function tags(s, world) {
  seen.clear(); const cx = innerWidth / 2, cy = innerHeight / 2;
  for (const p of s.players) {
    if (!(p.tag || p.squad) || !s.me.alive || p.down > 0 && p.team === s.me.team) continue; proj.copy(p.pos); proj.y += p.down > 0 ? .75 : 1.62 - p.low * .5; const d = proj.distanceTo(world.camera.position); proj.project(world.camera); if (proj.z > 1 || Math.abs(proj.x) > 1 || Math.abs(proj.y) > 1) continue;
    seen.add(p.id); let n = R.names.get(p.id); if (!n) { n = el('span'); R.names.set(p.id, n); R.tags.append(n); } put(n, p.squad ? '▼' : p.name); const cls = side(p.team) + (p.squad ? ' man' : ''); if (n.className !== cls) n.className = cls; n.hidden = false;
    const x = (proj.x + 1) * cx, y = (1 - proj.y) * cy, near = Math.hypot(x - cx, y - cy); sty(n, 'transform', `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`);
    sty(n, 'opacity', ((near < 70 ? .3 : .9) * Math.max(.45, 1 - d / 90) * (s.me.ads > .5 ? .5 : 1)).toFixed(2));
  }
  for (const [id, n] of R.names) if (!seen.has(id)) n.hidden = true;
}
function flags(s, world) {
  for (const id in R.flags) { const gone = !s.flags.some(f => f.id === id); R.flags[id].hud.hidden = R.flags[id].pin.hidden = gone; }
  for (const f of s.flags) {
    const n = (R.flags[f.id] ??= (() => { const mk = () => el('div', { className: 'flag' }, el('b', {}, LETTER[f.id])); const o = { hud: mk(), pin: mk() }; o.dist = el('small'); o.pin.append(o.dist); R.flagrow.append(o.hud); R.world.append(o.pin); return o; })());
    const cls = 'flag ' + (f.owner ? side(f.owner) : '') + (f.contested ? ' contested' : '');
    for (const x of [n.hud, n.pin]) { if (x.className !== cls) x.className = cls; sty(x, '--p', String(Math.round(f.progress * 100) / 100)); sty(x, '--pc', f.by === s.me.team ? 'var(--ally)' : 'var(--foe)'); }
    proj.copy(f.pos); proj.y += 2.4; proj.project(world.camera); const behind = proj.z > 1;
    const x = Math.min(.95, Math.max(.05, behind ? (proj.x > 0 ? .05 : .95) : proj.x / 2 + .5)), y = behind ? .6 : Math.min(.8, Math.max(.17, .5 - proj.y / 2));
    sty(n.pin, 'transform', `translate(${(x * innerWidth).toFixed(1)}px,${(y * innerHeight).toFixed(1)}px) translate(-50%,-50%)`); put(n.dist, Math.round(f.pos.distanceTo(s.me.pos)) + ' מ׳');
  }
}
const css = getComputedStyle(document.documentElement), tint = {}; let asked = null; // asking the browser for a colour is slow: only when the setting changed
function minimap(s, mm) {
  if (asked !== document.documentElement.dataset.enemy) { asked = document.documentElement.dataset.enemy; tint.ally = css.getPropertyValue('--ally'); tint.foe = css.getPropertyValue('--foe'); }
  const c = R.map.getContext('2d'), S = 220, k = 3.4, { pos, yaw } = s.me, { ally, foe } = tint;
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#152024'; c.fillRect(0, 0, S, S); c.translate(S / 2, S * .6); c.rotate(yaw);
  c.save(); c.scale(k, k); c.translate(-pos.x, -pos.z); c.globalAlpha = .62; c.drawImage(mm.image, mm.minX, mm.minZ, mm.image.width / mm.scale, mm.image.height / mm.scale); c.restore();
  const at = p => { let x = (p.x - pos.x) * k, y = (p.z - pos.z) * k; const d = Math.hypot(x, y), max = 84; if (d > max) { x *= max / d; y *= max / d; } return [x, y]; };
  for (const f of s.flags) { const [x, y] = at(f.pos); c.save(); c.translate(x, y); c.rotate(-yaw); c.fillStyle = f.owner ? (f.owner === s.me.team ? ally : foe) : '#eef3f1'; c.fillRect(-9, -9, 18, 18); c.fillStyle = '#10191c'; c.font = '700 15px Assistant'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(LETTER[f.id], 0, 1); c.restore(); }
  for (const p of s.drops) { const [x, y] = [(p.x - pos.x) * k, (p.z - pos.z) * k]; if (Math.hypot(x, y) > 84) continue; c.fillStyle = '#ffc24b'; c.fillRect(x - 2.5, y - 2.5, 5, 5); }
  for (const p of s.supplies ?? []) { const [x, y] = at(p); c.strokeStyle = ally; c.lineWidth = 2; c.strokeRect(x - 4, y - 4, 8, 8); }
  for (const p of s.players) { if (p.me || !p.alive || !p.onMap) continue; const [x, y] = at(p.pos); if (p.down > 0 && p.team === s.me.team) { c.strokeStyle = '#ffc24b'; c.lineWidth = 2.5; c.beginPath(); c.arc(x, y, 6 + (beat % 60) / 20, 0, 7); c.stroke(); continue; } c.fillStyle = p.team === s.me.team ? ally : foe; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
  c.rotate(-yaw); c.fillStyle = '#ffc24b'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6.5, 7); c.lineTo(0, 3.5); c.lineTo(-6.5, 7); c.fill();
}
export function scoreboard(s) {
  const table = team => el('table', { className: team === s.me.team ? 'ally' : 'foe' }, el('caption', {}, el('span', {}, team === s.me.team ? 'הקבוצה שלי' : 'היריבים'), el('b', {}, Math.floor(s.scores[team]))),
    el('thead', {}, el('tr', {}, ...['שם', 'תפקיד', 'ניקוד', 'חיסולים', 'מוות'].map(t => el('th', { scope: 'col' }, t)))),
    el('tbody', {}, ...s.players.filter(p => p.team === team).sort((a, b) => b.score - a.score).map(p => el('tr', { className: (p.me ? 'me' : '') + (p.alive ? '' : ' dead') }, el('td', {}, p.name, s.online && p.bot && el('small', {}, ' בוט')), el('td', {}, p.alive && p.down > 0 ? 'פצוע' : ROLE[p.role]?.name ?? ''), el('td', {}, p.score), el('td', {}, p.kills), el('td', {}, p.deaths)))));
  return el('div', { className: 'tables' }, table(s.me.team), table(s.me.team === 'a' ? 'b' : 'a'));
}
