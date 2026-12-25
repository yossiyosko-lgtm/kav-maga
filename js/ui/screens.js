import { el } from './dom.js';
import { scoreboard, roleOf } from './hud.js';
import { settings, set } from '../core/settings.js';
import { WEAPONS } from '../core/weapons.js';
import { MODES } from '../core/rules.js';
import { SLOTS, OPTIONS, picks, build } from '../core/attachments.js';
import { kit, take, armsFor, pistols, roleIdOf } from '../core/kit.js';
import { weaponBench } from '../game/models.js';
import { CAST, isCast } from '../game/cast.js';
import { on } from '../core/bus.js';
import { hands, canTouch, canInstall } from './touch.js';
import { arrange } from './arrange.js';

const ui = document.getElementById('ui'); let api, bench;
export const init = a => { api = a; };
const btn = (text, onclick, cls = '') => el('button', { className: cls, onclick, type: 'button' }, text);
function show(name, ...kids) { document.body.dataset.screen = name; ui.replaceChildren(...kids.filter(Boolean)); ui.querySelector('[data-first],button')?.focus({ preventScroll: true }); }
export const hide = () => show('game');
const page = (name, title, ...kids) => // leaving the room's screen leaves the room
  show(name, el('section', { className: 'page' }, el('header', {}, el('h1', {}, title), btn('חזרה', name === 'lobby' ? api.quit : menu, 'quiet')), ...kids));
const choices = (label, key, opts, after) => el('fieldset', {}, el('legend', {}, label), el('div', { className: 'choices' }, ...opts.map(([v, t]) => el('button', { type: 'button', ariaPressed: String(settings[key] === v), onclick: e => { set(key, v); for (const b of e.currentTarget.parentNode.children) b.ariaPressed = String(b === e.currentTarget); after?.(); } }, t))));
const slider = (label, key, min, max, step, fmt) => { const out = el('output', {}, fmt(settings[key])); return el('label', { className: 'slider' }, el('span', {}, label), el('input', { type: 'range', min, max, step, value: settings[key], oninput: e => { set(key, +e.target.value); out.textContent = fmt(settings[key]); } }), out); };

export function menu() {
  const gun = k => WEAPONS[settings[k]].name;
  show('menu', el('nav', { className: 'menu' }, el('h1', { className: 'logo' }, 'קו מגע'),
    el('div', { className: 'links' }, btn('משחק ברשת', lobby), btn('מול בוטים', setup), btn('ציוד ושדרוגים', loadout), btn('דמויות', () => people()), btn('מפות', maps), btn('הגדרות', options))),
    el('p', { className: 'equipped' }, `${settings.name} יוצא עם ${gun('primary')} ו${gun('secondary')}. דמות: ${(CAST[settings.character] ?? CAST.soldier).name}. מפה: ${api.mapName()}`),
    canInstall() && el('p', { className: 'tip' }, 'למסך מלא: כפתור השיתוף של Safari, ואז ״הוספה למסך הבית״.'));
}
// Online room: everyone who enters is in the same room. The first one in chooses the settings and when to start.
export function lobby() {
  const { room } = api;
  if (settings.name === 'שחקן' && room.state === 'off') return askName();
  page('lobby', 'משחק ברשת', el('div', { className: 'lobby' })); if (room.state === 'off') api.goOnline(); drawLobby();
}
function askName() {
  const go = e => { e.preventDefault(); const n = field.value.trim(); if (!n) return field.focus(); set('name', n); lobby(); }, field = el('input', { type: 'text', maxLength: 14, id: 'name', autocomplete: 'nickname' });
  page('name', 'משחק ברשת', el('form', { className: 'lobby', onsubmit: go }, el('label', { htmlFor: 'name' }, 'איך יקראו לך? השם יופיע לשחקנים האחרים.'), field, el('button', { type: 'submit', className: 'go' }, 'כניסה'))); field.focus();
}
const pickOpt = (label, key, opts) => el('fieldset', {}, el('legend', {}, label), el('div', { className: 'choices' }, ...opts.map(([v, t]) => el('button', { type: 'button', ariaPressed: String(api.room.opts[key] === v), onclick: () => api.setOpt(key, v) }, t))));
const LEVELS = [['easy', 'קלה'], ['normal', 'רגילה'], ['hard', 'קשה']];
function drawLobby() {
  const box = ui.querySelector('div.lobby'), { room } = api; if (!box) return; const { opts, people } = room, note = room.note && el('p', { className: 'note' + (room.state === 'error' ? ' bad' : ''), role: 'status' }, room.note);
  if (room.state === 'error') return box.replaceChildren(note, btn('ניסיון נוסף', api.goOnline, 'go')); if (room.state !== 'lobby') return box.replaceChildren(note || el('p', { className: 'note', role: 'status' }, 'מתחברים…'));
  const bots = Math.max(0, opts.size * 2 - people.length), focus = document.activeElement?.closest?.('.lobby') && document.activeElement.textContent;
  const list = el('ul', { className: 'people' }, ...people.map((p, i) => el('li', {}, el('strong', {}, p.name), i === 0 && el('span', {}, 'מארח'), p.id === room.id && el('span', {}, 'אני'))));
  const fill = el('p', {}, bots ? `${people.length === 1 ? 'שחקן אחד' : people.length + ' שחקנים'} בחדר. בוטים ישלימו את ${bots} המקומות הפנויים.` : `${people.length} שחקנים בחדר. אין מקום לבוטים.`);
  box.replaceChildren(...[note, list, fill, ...(room.host ? [pickOpt('מצב משחק', 'mode', Object.entries(MODES).map(([k, m]) => [k, m.name])), pickOpt('גודל קבוצה', 'size', [2, 4, 6].map(n => [n, `${n} נגד ${n}`])), pickOpt('רמת הבוטים', 'difficulty', LEVELS), btn('התחל משחק', api.startOnline, 'go')]
    : [el('p', { className: 'waiting' }, room.live ? 'המשחק כבר רץ, נכנסים…' : `ממתינים להתחלה. ההחלטה מתי להתחיל אצל ${people[0]?.name ?? 'המארח'}.`), el('p', { className: 'note' }, `${MODES[opts.mode].name}, ${opts.size} נגד ${opts.size}, בוטים ברמה ${LEVELS.find(l => l[0] === opts.difficulty)?.[1] ?? ''}`)]), el('div', { className: 'row' }, btn('ציוד ושדרוגים', () => loadout(lobby), 'quiet'), btn('דמויות', () => people(lobby), 'quiet'))].filter(Boolean));
  if (focus) [...box.querySelectorAll('button')].find(b => b.textContent === focus)?.focus({ preventScroll: true });
}
on('room', drawLobby);
function setup() {
  const brief = el('p', { className: 'brief' }), upd = () => { brief.textContent = MODES[settings.mode].brief; }; upd();
  page('setup', 'לקרב', choices('מצב משחק', 'mode', Object.entries(MODES).map(([k, m]) => [k, m.name]), upd), brief,
    choices('גודל קבוצה', 'bots', [2, 4, 6].map(n => [n, `${n} נגד ${n}`])), choices('רמת הבוטים', 'difficulty', [['easy', 'קלה'], ['normal', 'רגילה'], ['hard', 'קשה']]),
    el('p', { className: 'note' }, `מפה: ${api.mapName()}. המשחק הזה רץ על ${hands() ? 'המכשיר' : 'המחשב'} הזה בלבד. לשחק עם אחרים: משחק ברשת.`), btn('התחל קרב', api.start, 'go'));
}
// Weapons and their upgrades. Everything is saved right away and stays between matches.
const STATS = [['נזק', w => w.dmg * w.pellets, 1, v => Math.round(v), 140], ['קצב אש', w => w.rpm, 1, v => Math.round(v), 900], ['טווח', w => w.range, 1, v => Math.round(v) + ' מ׳', 245], ['דיוק בכיוון', w => 1 / (w.adsSpread + .004), 1, null, 236], ['יציבות', w => 1 / w.recoil, 1, null, 155],
  ['מהירות כיוון', w => w.adsTime, -1, v => v.toFixed(2) + ' ש׳', .1], ['טעינה', w => w.reload, -1, v => v.toFixed(1) + ' ש׳', .9], ['מחסנית', w => w.mag, 1, v => v, 48], ['ניידות', w => w.move, 1, v => Math.round(v * 100) + '%', 1.15], ['שקט', w => 1 / w.noise, 1, null, 1 / 13]];
function loadout(back) {
  back = typeof back === 'function' ? back : menu;
  bench ??= settings.primary; if (WEAPONS[bench].slot === 1) bench = settings.primary; let tiles = []; const guns = el('div', { className: 'choices guns' }), stats = el('div', { className: 'stats' }), about = el('p', { className: 'about' }), sides = [el('div', { className: 'slots' }), el('div', { className: 'slots' })], stage = el('div', { className: 'stage' });
  const arms = el('div', { className: 'choices pair' }), pickGun = id => { bench = id; take(id); draw(); };
  const fit = (slot, key) => { set('builds', { ...settings.builds, [bench]: { ...picks(bench, settings.builds[bench]), [slot]: key } }); draw(); tiles.find(t => t.slot === slot && t.key === key)?.el.parentNode.focus({ preventScroll: true }); };
  const row = ([name, get, good, show, full], w, base) => { const v = get(w), b = get(base), change = Math.round((v / b - 1) * 100), better = change * good > 0, len = x => Math.min(1, good > 0 ? x / full : full / x) * 100;
    return el('div', { className: 'stat' }, el('span', {}, name), el('div', { className: 'track' }, el('i', { style: `width:${len(v)}%` }), change !== 0 && el('u', { className: better ? 'up' : 'down', style: `right:${Math.min(len(v), len(b))}%;width:${Math.abs(len(v) - len(b))}%` })), el('span', { className: 'val' }, show ? show(v) : ''), el('b', { className: change ? (better ? 'up' : 'down') : '' }, change ? `${change > 0 ? '+' : '−'}${Math.abs(change)}%` : '')); };
  const draw = () => {
    const base = WEAPONS[bench], now = picks(bench, settings.builds[bench]), w = build(bench, now), stock = build(bench);
    const tab = (name, id) => el('button', { type: 'button', ariaPressed: String(id === bench), onclick: () => pickGun(id) }, el('strong', {}, name), el('small', {}, WEAPONS[id].name)); // roles first, each with the weapon it takes, then the sidearm
    guns.replaceChildren(...kit().map(id => tab(roleOf(id).name, id)), tab('אקדח', WEAPONS[settings.secondary] ? settings.secondary : pistols()[0]));
    const same = base.slot === 1 ? armsFor(roleIdOf(bench)) : pistols(); arms.hidden = same.length < 2; arms.replaceChildren(...same.map(id => el('button', { type: 'button', ariaPressed: String(id === bench), onclick: () => pickGun(id) }, el('strong', {}, WEAPONS[id].name), el('small', {}, WEAPONS[id].kind))));
    about.textContent = `${base.name}, ${base.kind}. ${base.slot === 1 ? `${roleOf(bench).name}: ${roleOf(bench).brief}. ` : ''}${w.mag} כדורים במחסנית ועוד ${w.start} בתיק.`;
    stats.replaceChildren(...STATS.map(d => row(d, w, stock)));
    tiles = []; const sets = Object.entries(OPTIONS[bench]).map(([slot, list]) => el('fieldset', {}, el('legend', {}, SLOTS[slot]), el('div', { className: 'mods' }, ...Object.entries(list).map(([key, a]) => {
      const pic = el('span', { className: 'pic' }); tiles.push({ el: pic, slot, key });
      return el('button', { type: 'button', ariaPressed: String(now[slot] === key), onclick: () => fit(slot, key) }, pic, el('strong', {}, a.name), a.con ? [el('small', { className: 'pro' }, a.pro), el('small', { className: 'con' }, a.con)] : el('small', {}, a.pro)); }))));
    sides[0].replaceChildren(...sets.slice(0, 2)); sides[1].replaceChildren(...sets.slice(2));
  };
  draw(); const reset = btn('הסרת כל השדרוגים מהנשק', () => { const { [bench]: _, ...rest } = settings.builds; set('builds', rest); draw(); }, 'quiet');
  show('loadout', el('section', { className: 'armory' }, el('header', {}, el('h1', {}, 'ציוד ושדרוגים'), guns, btn('חזרה', back, 'quiet')), el('div', { className: 'bench' }, sides[0], el('div', { className: 'show' }, arms, stage, about, stats, reset), sides[1]), weaponBench(stage, () => bench, () => tiles)));
}
// Characters. Whoever is picked stands on the map beside the panel and shows his movements (Stand in js/game/cast.js draws him).
const CLIPS = [['Idle', 'עמידה'], ['Walk', 'הליכה'], ['Run', 'ריצה'], ['Talk', 'דיבור'], ['Wave', 'נפנוף'], ['Aim', 'כיוון נשק']];
function people(back = menu) {
  const { show: on } = api, state = el('p', { className: 'note', role: 'status' }), list = el('div', { className: 'choices cast' }), moves = el('div', { className: 'choices' }), own = () => isCast(on.id); let drag = null;
  const clip = c => { on.clip = c; on.from++; draw(); };
  const draw = () => {
    list.replaceChildren(...Object.entries(CAST).map(([id, c]) => el('button', { type: 'button', ariaPressed: String(id === on.id), onclick: () => { on.id = id; set('character', id); on.clip = 'Idle'; draw(); if (isCast(id)) wait(); list.querySelector('[aria-pressed=true]').focus({ preventScroll: true }); } }, el('strong', {}, c.name), el('small', {}, c.about))));
    moves.replaceChildren(...CLIPS.filter(([c]) => own() || c === 'Idle' || c === 'Aim').map(([c, t]) => el('button', { type: 'button', ariaPressed: String(c === on.clip), onclick: () => { clip(c); [...moves.children].find(b => b.textContent === t)?.focus({ preventScroll: true }); } }, t)));
  };
  const wait = async () => { state.textContent = 'טוען את הדמות…'; await api.gather(); state.textContent = on.missing && own() ? 'הדמות לא נטענה. בדקו את החיבור לאינטרנט ובחרו אותה שוב. עד אז תופיעו כלוחם רגיל.' : ''; };
  on.id = isCast(settings.character) ? settings.character : 'soldier'; on.clip = 'Idle'; draw();
  show('cast', el('div', { className: 'turn', onpointerdown: e => { drag = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }, onpointerup: () => { drag = null; }, onpointercancel: () => { drag = null; }, onpointermove: e => { if (drag === null) return; api.turn((e.clientX - drag) * .009); drag = e.clientX; } }),
    el('section', { className: 'page' }, el('header', {}, el('h1', {}, 'דמויות'), btn('חזרה', () => back(), 'quiet')), list, el('fieldset', {}, el('legend', {}, 'תנועות'), moves), state, el('p', { className: 'note' }, 'הבחירה נשמרת, וכך יראו אתכם השחקנים האחרים ברשת. גוררים את הדמות כדי לסובב אותה.')));
  if (own()) wait();
}
function maps() {
  const msg = el('div', { className: 'note', role: 'status' }), scale = el('input', { type: 'number', value: 1, min: .001, step: 'any', id: 'scale' }), list = el('div', { className: 'choices' }), some = (a, n = 6) => a.slice(0, n).join(', ') + (a.length > n ? ` ועוד ${a.length - n}` : '');
  const draw = () => list.replaceChildren(...api.maps().map(m => el('button', { type: 'button', ariaPressed: String(m.name === api.mapName()), onclick: () => run(m) }, m.name)));
  const tell = (bad, ...lines) => { msg.className = 'note' + (bad ? ' bad' : ''); msg.replaceChildren(...lines.filter(Boolean).map(t => el('p', {}, t))); };
  const run = async def => { tell(false, 'טוען מפה…'); try { const i = await api.loadMap(def), r = i.report; draw(); if (r) scale.value = r.scale; again.hidden = !r;
    tell(false, `המפה נטענה: ${Math.round(i.size[0])} על ${Math.round(i.size[2])} מטר, גובה ${Math.round(i.size[1])}, ${i.tris.toLocaleString('he')} משולשים.`, r && (r.marked ? 'נמצאו נקודות לידה מסומנות.' : 'אין במפה נקודות לידה מסומנות, אז נבחר אזור הקרב שיש בו הכי הרבה מחסות.'), r && 'המפה נשמרה בדפדפן הזה ותהיה כאן גם בפעם הבאה.', ...(r?.warn ?? []), r?.missing.length && `תמונות שלא נמצאו: ${some(r.missing)}.`); }
    catch (e) { console.error(e); tell(true, `המפה לא נטענה: ${e.message}.`); } };
  let files, name; const load = () => run({ id: 'mine', name, files, scale: touched ? +scale.value || 0 : 0 }); let touched = false; scale.oninput = () => { touched = true; };
  const again = btn('טען שוב בקנה המידה הזה', () => files && load(), 'quiet'); again.hidden = true;
  const take = async get => { tell(false, 'קורא את הקבצים…'); try { files = await get(await import('../game/mapfiles.js')); const l = files.list, top = l.filter(f => /\.(gltf|glb|fbx|obj|dae)$/i.test(f.path)).sort((a, b) => b.size - a.size)[0].path.split('/'); name = (top.length > 1 && /^(scene|model|untitled|source)\./i.test(top.at(-1)) ? top[0] : top.at(-1).replace(/\.[^.]+$/, '')).slice(0, 40); touched = false; await load(); } catch (e) { console.error(e); tell(true, e.message + '.'); } };
  const pick = (text, o) => el('label', { className: 'pick' }, text, el('input', { type: 'file', ...o, onchange: e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) take(m => m.fromList(l)); } }));
  const drop = el('div', { className: 'drop', ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: e => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('over'); }, ondrop: e => { e.preventDefault(); drop.classList.remove('over'); const got = { items: [...e.dataTransfer.items].map(i => { const x = i.webkitGetAsEntry?.(); return { webkitGetAsEntry: () => x }; }), files: [...e.dataTransfer.files] }; take(m => m.fromDrop(got)); } },
    el('strong', {}, hands() ? 'מפה משלכם' : 'גררו לכאן את המפה'), el('span', {}, (hands() ? 'קובץ ZIP' : 'תיקייה שלמה, קובץ ZIP') + ' או כמה קבצים יחד: glTF, GLB, FBX, OBJ, DAE'), el('div', { className: 'row' }, !hands() && pick('בחירת תיקייה', { webkitdirectory: true }), pick('בחירת קבצים', { multiple: true, accept: '.zip,.glb,.gltf,.bin,.fbx,.obj,.mtl,.dae,image/*,.tga,.dds,.ktx2,.tif' })));
  draw(); page('maps', 'מפות', list, drop, el('div', { className: 'scale' }, el('label', { htmlFor: 'scale' }, 'קנה מידה (פי כמה להגדיל. 0.01 כשהמפה נבנתה בסנטימטרים)'), scale, again), msg);
}
// The same for fingers
const FINGERS = [['צד שמאל', 'גוררים כדי לזוז. דחיפה עד הסוף קדימה: ריצה'], ['צד ימין', 'גוררים כדי להסתכל. גם מכפתורי הירי והכיוון'], ['ירי', 'לחיצה, או החזקה לירי רצוף'], ['כוונת', 'נגיעה מכוונת, ונגיעה נוספת מחזירה. בהגדרות אפשר לבחור כוונת רק כשהאצבע על הכפתור: אז הכפתור זז עם האצבע והמבט פונה אחריו, ומופיע כפתור ירי גם ליד השנייה'], ['חץ למטה', 'ישיבה, ונגיעה נוספת כדי לקום. בריצה: גלישה'], ['חץ למעלה', 'קפיצה וטיפוס על מכשולים'], ['רימון, עשן', 'מחזיקים, גוררים כדי לכוון, ומשחררים כדי לזרוק'], ['כוונת עם רימון ביד', 'ביטול הזריקה'], ['צלב', 'חבישה: ממלאת את כל החיים'], ['כוכב', 'היכולת של התפקיד, כשהיא מלאה'], ['חצים מעוגלים', 'הצצה בנטייה לצדדים'], ['להציל', 'מופיע לחובש ליד חבר פצוע. מחזיקים עד הסוף'], ['לוחם עם פלוס', 'לוחמים קרובים באים אחריי, ושוב: משוחררים'], ['דגל', 'שליחת הלוחמים למקום שמכוונים אליו'], ['שלושה קווים', 'טבלת ניקוד']];
function controls() {
  if (hands()) return el('dl', { className: 'keys' }, ...FINGERS.flatMap(([k, t]) => [el('dt', {}, k), el('dd', {}, t)]));
  return el('dl', { className: 'keys' }, ...[['WASD', 'תנועה'], ['Shift', 'ריצה'], ['C', 'ישיבה, ולחיצה נוספת כדי לקום. בריצה: גלישה, ובסופה קמים'], ['Q / E', 'הצצה בנטייה לצדדים'], ['V', 'היצמדות לקיר'], ['עכבר ימני ליד פינה', 'צמודים לקיר: יציאה בנטייה'], ['Shift בזמן כיוון', 'עצירת נשימה לייצוב'], ['רווח', 'קפיצה וטיפוס על מכשולים'], ['עכבר שמאלי', 'ירי'], ['עכבר ימני', 'כיוון'], ['R', 'טעינה'], ['H', 'חבישה: ממלאת את כל החיים'], ['G', 'רימון רסס. החזקה מראה לאן הוא יעוף'], ['T', 'רימון עשן, מסתיר גם מבוטים'], ['עכבר ימני עם רימון ביד', 'ביטול הזריקה'], ['Z', 'לוחמים קרובים באים אחריי, ושוב: משוחררים'], ['X', 'שליחת הלוחמים למקום שמכוונים אליו'], ['1 / 2', 'החלפת נשק'], ['F לחוץ', 'חובש: הצלת חבר פצוע לידך'], ['F', 'בחינת הנשק'], ['B', 'היכולת של התפקיד, כשהיא מוכנה'], ['פצועים', 'WASD: זחילה. רווח לחוץ: ויתור'], ['Y', 'נפנוף לשלום, בדמות של אריה'], ['מעבר מעל תיק תחמושת', 'איסוף כדורים'], ['1 עד 4 אחרי מוות', 'בחירת נשק לחזרה'], ['5', 'הפגזה, אחרי 7 חיסולים ברצף'], ['Tab', 'טבלת ניקוד'], ['Esc', 'הפסקה']].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
}
const optionBody = back => [el('label', { className: 'slider' }, el('span', {}, 'שם שחקן'), el('input', { type: 'text', maxLength: 14, value: settings.name, onchange: e => set('name', e.target.value.trim() || 'שחקן') })),
  hands() ? slider('רגישות מגע', 'touchSens', .3, 2.5, .05, v => v.toFixed(2)) : slider('רגישות עכבר', 'sens', .2, 3, .05, v => v.toFixed(2)), hands() && slider('גודל הכפתורים', 'touchSize', .75, 1.3, .05, v => Math.round(v * 100) + '%'), hands() && el('div', { className: 'row' }, btn('סידור הכפתורים', () => arrange(show, back), 'quiet')), hands() && choices('כפתור הכוונת', 'touchAim', [['tap', 'נגיעה מכוונת, נגיעה מחזירה'], ['hold', 'רק כשהאצבע עליו']]), hands() && slider('רגישות בגרירת הכוונת', 'touchAimSens', .5, 4, .1, v => v.toFixed(1)), hands() && choices('ירי אוטומטי כשהכוונת על אויב', 'autoFire', [[false, 'כבוי'], [true, 'פועל']]), slider('שדה ראייה', 'fov', 60, 110, 1, v => v + '°'), slider('עוצמת קול', 'volume', 0, 1, .05, v => Math.round(v * 100) + '%'), slider('קריין', 'voice', 0, 1, .05, v => v ? Math.round(v * 100) + '%' : 'כבוי'), slider('גודל תצוגת קרב', 'hudScale', .75, 1.3, .05, v => Math.round(v * 100) + '%'),
  choices('איכות גרפיקה', 'quality', [['low', 'נמוכה'], ['mid', 'בינונית'], ['high', 'גבוהה']]), choices('חדות התמונה', 'sharp', [['auto', hands() ? 'לפי המכשיר' : 'לפי המחשב'], ['full', 'מלאה'], ['light', 'חסכונית']]), !hands() && choices('תנועת עכבר', 'raw', [[true, 'ישירה מהעכבר'], [false, 'לפי Windows']]), canTouch() && choices('כפתורים על המסך', 'touch', [['auto', 'לבד, בטלפון ובטאבלט'], ['on', 'תמיד'], ['off', 'אף פעם']]), choices('תנודת מצלמה', 'shake', [[1, 'מלאה'], [.5, 'עדינה'], [0, 'כבויה']]), choices('צבע אויב', 'enemyColor', [['red', 'אדום'], ['yellow', 'צהוב'], ['magenta', 'מג׳נטה']]), el('h2', {}, hands() ? 'כפתורים' : 'מקשים'), controls()].filter(Boolean);
const out = (text, href) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
function options() { page('options', 'הגדרות', ...optionBody(options), el('p', { className: 'note' }, 'דגמי הנשקים: ', out('Gintoki1234', 'https://gintoki1234.itch.io'), ' (', out('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/deed.he'), ', עם התאמות למשחק), MistyStormRain ו־Mateusz Sadek מ־Poly Haven (CC0). ', out('הרשימה המלאה', 'https://github.com/yossiyosko-lgtm/kav-maga/blob/main/assets/weapons/CREDITS.md'))); }
export function pause() { show('pause', el('section', { className: 'page' }, el('header', {}, el('h1', {}, api.room.match ? 'תפריט' : 'הפסקה')), api.room.match && el('p', {}, 'המשחק ברשת ממשיך לרוץ בזמן שהתפריט פתוח.'), el('div', { className: 'row' }, btn('המשך', api.resume, 'go'), btn('צא מהקרב', api.quit, 'quiet')), ...optionBody(pause))); }
export function end(s, winner) { show('end', el('section', { className: 'result ' + (winner ? (winner === s.me.team ? 'ally' : 'foe') : '') }, el('h1', {}, !winner ? 'תיקו' : winner === s.me.team ? 'ניצחון' : 'הפסד'), scoreboard(s), el('div', { className: 'row' }, s.online ? btn('חזרה לחדר', api.toLobby, 'go') : btn('קרב נוסף', api.start, 'go'), btn('לתפריט', api.quit, 'quiet')))); }
