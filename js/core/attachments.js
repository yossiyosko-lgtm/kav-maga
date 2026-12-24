// Weapon upgrades, chosen outside the match and saved with the player's settings. Pure data and pure functions: the server must load the same file.
// Every upgrade gives something and takes something. `mul` multiplies weapon numbers, `set` replaces them.
import { WEAPONS } from './weapons.js';
const o = (name, pro, con, mul = {}, set = {}) => ({ name, pro, con, mul, set });
const stock = (name, text) => o(name, text, '');
const sight = {
  iron: stock('כוונת ברזל', 'מהירה ופשוטה'),
  dot: o('נקודה אדומה', 'דיוק טוב יותר בכיוון', 'כיוון איטי יותר', { adsSpread: .6, adsTime: 1.22 }),
  x3: o('טלסקופ ×3', 'הגדלה ודיוק לרחוק', 'איטי, ופיזור מהמותן', { adsSpread: .35, adsTime: 1.6, move: .96, spread: 1.2 }, { zoom: .4, optic: 'mid' }),
};
const barrel = {
  std: stock('קנה רגיל', 'מאוזן'),
  long: o('קנה ארוך', 'נזק לטווח רחוק יותר', 'תנועה וכיוון איטיים', { range: 1.35, move: .96, adsTime: 1.12 }),
  quiet: o('משתיק קול', 'הירי נשמע רק מקרוב', 'נזק חלש יותר מרחוק', { range: .72, noise: .3 }, { quiet: true }),
  choke: o('צ׳וק', 'פיזור צר יותר', 'רתיעה חזקה יותר', { spread: .7, adsSpread: .65, recoil: 1.3 }),
};
const mag = {
  std: stock('מחסנית רגילה', 'מאוזנת'),
  big: o('מחסנית גדולה', 'יותר כדורים', 'טעינה ותנועה איטיות', { mag: 1.4, reload: 1.25, move: .98 }),
  fast: o('מחסנית מהירה', 'טעינה מהירה', 'פחות כדורים', { mag: .8, reload: .72 }),
};
const grip = {
  std: stock('קת רגילה', 'מאוזנת'),
  fore: o('ידית קדמית', 'רתיעה חלשה יותר', 'כיוון איטי יותר', { recoil: .72, adsTime: 1.15 }),
  light: o('קת קלה', 'תנועה וכיוון מהירים', 'רתיעה חזקה יותר', { move: 1.05, adsTime: .82, recoil: 1.32 }),
};
// Shotguns are loaded shell by shell into a tube
const tubes = {
  std: stock('מאגר רגיל', 'מאוזן'), big: o('מאגר ארוך', 'שני פגזים נוספים', 'טעינה ותנועה איטיות', { mag: 1.34, reload: 1.2, move: .98 }), fast: o('מאגר מהיר', 'טעינה מהירה', 'פגז אחד פחות', { mag: .83, reload: .72 }),
};
const scopes = {
  x4: o('טלסקופ ×4', 'מאוזן', '', {}, { optic: 'full' }),
  x2: o('טלסקופ ×2', 'כיוון מהיר, שדה רחב', 'פחות הגדלה ודיוק', { adsTime: .68, adsSpread: 4 }, { zoom: .5, optic: 'mid' }),
  x6: o('טלסקופ ×6', 'הגדלה גדולה מאוד', 'כיוון ותנועה איטיים', { adsTime: 1.3, move: .95 }, { zoom: .18, optic: 'full' }),
};
const some = (from, ...ids) => Object.fromEntries(ids.map(id => [id, from[id]]));
export const SLOTS = { sight: 'כוונת', barrel: 'קנה', mag: 'מחסנית', grip: 'קת ואחיזה' };
// The first option in each slot is the default.
export const OPTIONS = {
  shaham: { sight, barrel: some(barrel, 'std', 'long', 'quiet'), mag, grip },
  tzira: { sight: some(sight, 'iron', 'dot'), barrel: some(barrel, 'std', 'long', 'quiet'), mag, grip },
  raam: { sight: some(sight, 'iron', 'dot'), barrel: some(barrel, 'std', 'long', 'choke'), mag: tubes, grip },
  ofek: { sight: scopes, barrel: some(barrel, 'std', 'long', 'quiet'), mag, grip: some(grip, 'std', 'light') },
  m16: { sight, barrel: some(barrel, 'std', 'long', 'quiet'), mag, grip },
  uzi: { sight: some(sight, 'iron', 'dot'), barrel: some(barrel, 'std', 'long', 'quiet'), mag, grip },
  m1014: { sight: some(sight, 'iron', 'dot'), barrel: some(barrel, 'std', 'long', 'choke'), mag: tubes, grip },
  svd: { sight: scopes, barrel: some(barrel, 'std', 'long', 'quiet'), mag, grip: some(grip, 'std', 'light') },
  m9: { sight: some(sight, 'iron', 'dot'), barrel: some(barrel, 'std', 'long', 'quiet'), mag },
  ziz: { sight: some(sight, 'iron', 'dot'), barrel: some(barrel, 'std', 'long', 'quiet'), mag },
};
// Saved choices, with anything unknown replaced by the default.
export const picks = (id, saved = {}) => Object.fromEntries(Object.entries(OPTIONS[id]).map(([slot, list]) => [slot, list[saved?.[slot]] ? saved[slot] : Object.keys(list)[0]]));
// The weapon's real numbers with its upgrades fitted.
export function build(id, saved) {
  const p = picks(id, saved), base = WEAPONS[id], w = { ...base, noise: 45, quiet: false, optic: null, picks: p };
  for (const [slot, key] of Object.entries(p)) { const a = OPTIONS[id][slot][key]; for (const k in a.mul) w[k] *= a.mul[k]; Object.assign(w, a.set); }
  w.manual = id === 'raam' || id === 'ofek'; w.size = base.mag; w.start = Math.round(base.reserve * .6); // manual: the player's hand moves the bolt or the pump after every shot. size: a standard magazine. A life starts with part of the spare bullets; the rest is picked up
  w.mag = Math.round(w.mag); if (OPTIONS[id].mag === tubes) w.shell = w.reload / base.mag; // one shell at a time
  return w;
}
