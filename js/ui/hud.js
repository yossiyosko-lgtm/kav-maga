// In-match HUD. Reads only match.snapshot and bus events, never game internals.
import * as THREE from 'three';
import { el, clock, LETTER } from './dom.js';
import { on, emit } from '../core/bus.js';
import { settings } from '../core/settings.js';
import { STREAKS, WEAPONS } from '../core/weapons.js';
import { weaponThumbs } from '../game/models.js';

const root = document.getElementById('hud'), R = {};
const put = (n, v) => { if (n._v !== v) n.textContent = n._v = v; };
const ref = (k, cls, ...kids) => (R[k] = el('div', { className: cls }, ...kids));
let last = null, subs = [], timers = new Set();
const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

export function mount() {
  unmount(); root.hidden = false;
  R.map = el('canvas', { width: 220, height: 220, className: 'minimap' });
  R.flags = {};
  root.append(
    ref('hurt', 'hurt'), ref('scope', 'scope'), ref('tags', 'tags'), ref('world', 'world'), ref('dirs', 'dirs'),
    el('div', { className: 'cross' }, ...['t', 'b', 'l', 'r'].map(k => ref('c' + k, 'c-' + k))), ref('mark', 'mark', el('i'), el('i'), el('i'), el('i')),
    el('div', { className: 'tl' }, R.map, ref('feed', 'feed')),
    el('div', { className: 'top' }, ref('sa', 'score ally'), el('div', { className: 'mid' }, ref('time', 'time'), ref('mode', 'mode'), ref('ping', 'ping'), ref('flagrow', 'flagrow')), ref('sb', 'score foe')),
    ref('hint', 'hint'), ref('points', 'points'), ref('banner', 'banner'),
    el('div', { className: 'vitals' }, ref('hpn', 'hpn'), el('div', { className: 'bars' }, ref('armor', 'bar armor', el('i')), ref('hp', 'bar hp', el('i')))),
    el('div', { className: 'arms' }, el('div', { className: 'streaks' }, ...STREAKS.map(s => ref('st_' + s.id, 'streak', el('b', {}, s.key), el('span', {}, s.name), el('em')))),
      el('div', { className: 'ammo' }, ref('mag', 'mag'), el('div', {}, ref('reserve', 'reserve'), ref('wname', 'wname'))), ref('reload', 'reload', el('i'))),
    ref('death', 'death', ref('fell', 'fell'), ref('pick', 'pick'), ref('back', 'back')), ref('board', 'board'));
  root.append(el('p', { className: 'click' }, 'לחצו על המסך כדי לשלוט בעכבר')); R.names = new Map();
  R.cards = null;
  R.death.hidden = R.board.hidden = true;
  subs = [
    on('kill', kill), on('hit', e => { R.mark.className = 'mark' + (e.blocked ? ' blocked' : e.kill ? ' kill' : e.head ? ' head' : ''); void R.mark.offsetWidth; R.mark.classList.add('go'); }),
    on('points', e => { const n = el('div', {}, el('b', {}, '+' + e.amount), ' ' + e.text); R.points.prepend(n); later(() => n.remove(), 1500); }),
    on('ammo', e => { const n = el('div', { className: 'ammo-in' }, el('b', {}, '+' + e.amount), ' כדורים'); R.points.prepend(n); later(() => n.remove(), 1700); }),
    on('damage', damage), on('streak', e => banner(`${e.name} מוכן`, `לחצו ${e.key} להפעלה`)),
    on('start', () => banner(last?.modeName ?? '', last?.mode === 'dom' ? 'כבשו והחזיקו בנקודות' : 'חסלו את היריב')),
    on('capture', e => banner(e.team === last.me.team ? `נקודה ${LETTER[e.id]} בידינו` : `איבדנו את נקודה ${LETTER[e.id]}`, '', e.team === last.me.team ? 'ally' : 'foe')),
  ];
}
export function unmount() { subs.forEach(f => f()); subs = []; timers.forEach(clearTimeout); timers.clear(); root.replaceChildren(); root.hidden = true; last = null; }

const side = t => (t === last?.me.team ? 'ally' : 'foe');
function kill(e) {
  const n = el('div', { className: (e.by?.me || e.victim.me) ? 'mine' : '' }, e.by && el('span', { className: side(e.by.team) }, e.by.name), el('em', {}, e.by ? e.weapon + (e.head ? ' ◎' : '') : 'נפילה'), el('span', { className: side(e.victim.team) }, e.victim.name));
  R.feed.append(n); while (R.feed.children.length > 5) R.feed.firstChild.remove(); later(() => n.remove(), 6000);
}
function banner(a, b = '', cls = '') { const n = el('div', { className: cls }, el('strong', {}, a), b && el('span', {}, b)); R.banner.replaceChildren(n); later(() => n.remove(), 2600); }
function damage(e) {
  R.hurt.classList.remove('go'); void R.hurt.offsetWidth; R.hurt.classList.add('go');
  if (!e.from || !last) return;
  const { pos, yaw } = last.me, dx = e.from.x - pos.x, dz = e.from.z - pos.z;
  const n = el('i'); n.style.transform = `rotate(${Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), -dx * Math.sin(yaw) - dz * Math.cos(yaw))}rad)`;
  R.dirs.append(n); later(() => n.remove(), 900);
}
const proj = new THREE.Vector3();
export function render(s, world, showBoard) {
  last = s; const m = s.me, w = m.weapon, foe = m.team === 'a' ? 'b' : 'a';
  put(R.sa, String(Math.floor(s.scores[m.team]))); put(R.sb, String(Math.floor(s.scores[foe]))); put(R.time, clock(s.timeLeft)); put(R.mode, `${s.modeName} · עד ${s.limit}`);
  put(R.ping, s.ping ? `השהיה ${s.ping}` : ''); R.ping.classList.toggle('bad', s.ping > 220);
  put(R.hint, !m.alive || !m.hint || m.ads > .2 ? '' : m.hint === 'cover' ? 'עכבר ימני ליד פינה: הצצה. V: לעזוב את הקיר' : 'V: היצמדות לקיר');
  R.time.classList.toggle('low', s.timeLeft < 30);
  put(R.hpn, String(Math.ceil(m.hp))); R.hp.firstChild.style.width = m.hp + '%'; R.armor.firstChild.style.width = m.armor + '%'; R.armor.style.visibility = m.armor > 0 ? '' : 'hidden';
  R.hp.classList.toggle('low', m.hp < 35); R.hurt.style.setProperty('--low', m.alive ? Math.max(0, (50 - m.hp) / 50) : 0);
  put(R.mag, String(w.mag)); put(R.reserve, String(w.reserve)); put(R.wname, w.name); R.mag.classList.toggle('low', w.mag <= w.magSize * .25);
  R.reload.style.visibility = w.reload ? '' : 'hidden'; R.reload.firstChild.style.width = w.reload * 100 + '%';
  for (const st of STREAKS) { const n = R['st_' + st.id], ready = m.ready.includes(st.id); n.classList.toggle('ready', ready); put(n.lastChild, ready ? '' : `${Math.min(m.streak, st.kills)}/${st.kills}`); }
  // crosshair gap follows the real bullet spread
  const gap = 4 + m.spread / (world.camera.fov * Math.PI / 360) * innerHeight / 2, hide = !m.alive || m.sprint || m.ads > .6;
  R.ct.parentNode.style.opacity = hide ? 0 : 1;
  R.ct.style.transform = `translateY(${-gap}px)`; R.cb.style.transform = `translateY(${gap}px)`; R.cl.style.transform = `translateX(${-gap}px)`; R.cr.style.transform = `translateX(${gap}px)`;
  R.scope.hidden = !(w.optic && m.ads > .9); if (w.optic) R.scope.className = 'scope ' + w.optic;
  R.death.hidden = m.alive; root.classList.toggle('fallen', !m.alive);
  if (!m.alive) picker(m);
  if (s.phase === 'countdown') { const t = Math.max(1, Math.ceil(s.countdown)); if (R.banner._n !== t) { R.banner._n = t; banner(String(t), 'הקרב מתחיל'); } }
  flags(s, world); if (s.online) tags(s, world); minimap(s, world.minimap);
  R.board.hidden = !showBoard; if (showBoard && (!R.board._t || performance.now() - R.board._t > 250)) { R.board._t = performance.now(); R.board.replaceChildren(scoreboard(s)); }
}
// After dying: choose the weapon for the next life
function picker(m) {
  if (!R.cards) {
    const pics = weaponThumbs(Object.keys(WEAPONS)); R.cards = {};
    R.pick.replaceChildren(...m.choices.map((id, i) => (R.cards[id] = el('button', { type: 'button', tabIndex: -1, onclick: () => emit('choose', { id }) }, el('b', {}, i + 1), el('img', { src: pics[id], alt: '' }), el('strong', {}, WEAPONS[id].name), el('span', {}, WEAPONS[id].kind)))));
  }
  put(R.fell, m.killer ? `${m.killer} חיסל אותך עם ${m.killedWith}` : 'נפלת מהמפה');
  for (const id of m.choices) R.cards[id].classList.toggle('on', id === m.choice);
  put(R.back, `חזרה לקרב בעוד ${Math.max(1, Math.ceil(m.respawnIn))}` + (m.canDeploy ? '. רווח: חזרה עכשיו' : ''));
}
// Names above real players only, small and without a background. They fade near the crosshair so they never cover a target.
function tags(s, world) {
  const seen = new Set(), cx = innerWidth / 2, cy = innerHeight / 2;
  for (const p of s.players) {
    if (!p.tag || !s.me.alive) continue; proj.copy(p.pos); proj.y += 1.62 - p.low * .5; const d = proj.distanceTo(world.camera.position); proj.project(world.camera); if (proj.z > 1 || Math.abs(proj.x) > 1 || Math.abs(proj.y) > 1) continue;
    seen.add(p.id); let n = R.names.get(p.id); if (!n) { n = el('span'); R.names.set(p.id, n); R.tags.append(n); } put(n, p.name); const cls = side(p.team); if (n.className !== cls) n.className = cls; n.hidden = false;
    const x = (proj.x + 1) * cx, y = (1 - proj.y) * cy, near = Math.hypot(x - cx, y - cy); n.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    n.style.opacity = (near < 70 ? .3 : .9) * Math.max(.45, 1 - d / 90) * (s.me.ads > .5 ? .5 : 1);
  }
  for (const [id, n] of R.names) if (!seen.has(id)) n.hidden = true;
}
function flags(s, world) {
  for (const f of s.flags) {
    const n = (R.flags[f.id] ??= (() => { const mk = () => el('div', { className: 'flag' }, el('b', {}, LETTER[f.id])); const o = { hud: mk(), pin: mk() }; o.dist = el('small'); o.pin.append(o.dist); R.flagrow.append(o.hud); R.world.append(o.pin); return o; })());
    const cls = 'flag ' + (f.owner ? side(f.owner) : '') + (f.contested ? ' contested' : '');
    for (const x of [n.hud, n.pin]) { x.className = cls; x.style.setProperty('--p', f.progress); x.style.setProperty('--pc', f.by === s.me.team ? 'var(--ally)' : 'var(--foe)'); }
    proj.copy(f.pos); proj.y += 2.4; proj.project(world.camera); const behind = proj.z > 1;
    const x = Math.min(.95, Math.max(.05, behind ? (proj.x > 0 ? .05 : .95) : proj.x / 2 + .5)), y = behind ? .6 : Math.min(.8, Math.max(.17, .5 - proj.y / 2));
    n.pin.style.transform = `translate(${x * innerWidth}px,${y * innerHeight}px) translate(-50%,-50%)`; put(n.dist, Math.round(f.pos.distanceTo(s.me.pos)) + ' מ׳');
  }
}
const css = getComputedStyle(document.documentElement);
function minimap(s, mm) {
  const c = R.map.getContext('2d'), S = 220, k = 3.4, { pos, yaw } = s.me, ally = css.getPropertyValue('--ally'), foe = css.getPropertyValue('--foe');
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#152024'; c.fillRect(0, 0, S, S); c.translate(S / 2, S * .6); c.rotate(yaw);
  c.save(); c.scale(k, k); c.translate(-pos.x, -pos.z); c.globalAlpha = .62; c.drawImage(mm.image, mm.minX, mm.minZ, mm.image.width / mm.scale, mm.image.height / mm.scale); c.restore();
  const at = p => { let x = (p.x - pos.x) * k, y = (p.z - pos.z) * k; const d = Math.hypot(x, y), max = 84; if (d > max) { x *= max / d; y *= max / d; } return [x, y]; };
  for (const f of s.flags) { const [x, y] = at(f.pos); c.save(); c.translate(x, y); c.rotate(-yaw); c.fillStyle = f.owner ? (f.owner === s.me.team ? ally : foe) : '#eef3f1'; c.fillRect(-9, -9, 18, 18); c.fillStyle = '#10191c'; c.font = '700 15px Assistant'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(LETTER[f.id], 0, 1); c.restore(); }
  for (const p of s.drops) { const [x, y] = [(p.x - pos.x) * k, (p.z - pos.z) * k]; if (Math.hypot(x, y) > 84) continue; c.fillStyle = '#ffc24b'; c.fillRect(x - 2.5, y - 2.5, 5, 5); }
  for (const p of s.players) { if (p.me || !p.alive || !p.onMap) continue; const [x, y] = at(p.pos); c.fillStyle = p.team === s.me.team ? ally : foe; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
  c.rotate(-yaw); c.fillStyle = '#ffc24b'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6.5, 7); c.lineTo(0, 3.5); c.lineTo(-6.5, 7); c.fill();
}
export function scoreboard(s) {
  const table = team => el('table', { className: team === s.me.team ? 'ally' : 'foe' }, el('caption', {}, el('span', {}, team === s.me.team ? 'הקבוצה שלי' : 'היריבים'), el('b', {}, Math.floor(s.scores[team]))),
    el('thead', {}, el('tr', {}, ...['שם', 'ניקוד', 'חיסולים', 'מוות'].map(t => el('th', { scope: 'col' }, t)))),
    el('tbody', {}, ...s.players.filter(p => p.team === team).sort((a, b) => b.score - a.score).map(p => el('tr', { className: (p.me ? 'me' : '') + (p.alive ? '' : ' dead') }, el('td', {}, p.name, s.online && p.bot && el('small', {}, ' בוט')), el('td', {}, p.score), el('td', {}, p.kills), el('td', {}, p.deaths)))));
  return el('div', { className: 'tables' }, table(s.me.team), table(s.me.team === 'a' ? 'b' : 'a'));
}
