// Which weapon each role takes into a match. Chosen on the equipment screen, saved with the player's settings.
import { WEAPONS } from './weapons.js';
import { ROLES, assignRole } from './roles.js';
import { settings, set } from './settings.js';
export const roleIdOf = id => { const p = { guns: [{ id }] }; assignRole(p); return p.role; };
export const armsFor = role => Object.keys(WEAPONS).filter(id => WEAPONS[id].slot === 1 && roleIdOf(id) === role);
export const pistols = () => Object.keys(WEAPONS).filter(id => WEAPONS[id].slot === 2);
// One weapon for every role, in the order of ROLES. This is what a player chooses from between two lives.
// The match asks for it in every picture, so the list is made again only after a choice. Nobody may change it.
let list = null, first = '', rest = null;
export function kit() {
  if (list && first === settings.primary && rest === settings.kit) return list; first = settings.primary; rest = settings.kit;
  return list = Object.freeze(ROLES.map(r => { const all = armsFor(r), mine = roleIdOf(first) === r ? first : rest?.[r]; return all.includes(mine) ? mine : all[0]; }).filter(Boolean));
}
export function take(id) {
  if (WEAPONS[id].slot === 2) return set('secondary', id); const old = settings.primary; if (WEAPONS[old]) settings.kit = { ...settings.kit, [roleIdOf(old)]: old }; // what the last role held stays his
  set('kit', { ...settings.kit, [roleIdOf(id)]: id }); set('primary', id);
}
