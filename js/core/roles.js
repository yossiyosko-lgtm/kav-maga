export const ROLES = Object.freeze(['medic', 'assault', 'breacher', 'sniper']);
export const canAct = p => p.alive && !(p.down > 0);
const byWeapon = {m16:'assault',uzi:'medic',m1014:'breacher',svd:'sniper',tzira:'medic',shaham:'assault',raam:'breacher',ofek:'sniper'};
export function squadWeapon(players,team) {
  const taken = new Set(players.filter(q => q.team === team).map(q => byWeapon[
    q.bot ? (q.guns?.[0]?.id ?? q.load?.[0]?.[0]) : q.load?.[0]?.[0]]));
  return ['tzira','shaham','raam','ofek'].find(id => !taken.has(byWeapon[id])) ?? 'shaham';
}
export function assignRole(p) {
  p.role = byWeapon[p.guns[0]?.id] ?? 'assault';
  p.charge ??= 0;
}
export function resetRescue(p) {
  p.downedBy = null;
  p.down = 0;
  p.giveUp = 0;
  p.releaseSpace = true;
  p.saving = null;
  p.saveProgress = 0;
}