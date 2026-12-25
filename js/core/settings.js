import { emit } from './bus.js';
const KEY = 'kav-maga-settings';
export const hand = globalThis.matchMedia?.('(pointer:coarse)').matches && navigator.maxTouchPoints > 0; // a phone or a tablet
const defaults = {
  sens: 1, fov: 80, volume: 0.6, voice: 0.9, quality: hand ? 'low' : 'mid', sharp: 'auto', hudScale: 1, shake: 1, raw: true, touch: 'auto', touchSens: 1, touchSize: 1, touchLayout: {}, touchAim: 'tap', touchAimSens: 1.8, autoFire: false, enemyColor: 'red',
  name: 'שחקן', character: 'soldier', primary: 'shaham', secondary: 'ziz',
  kit: {}, // role: weapon id, see kit.js
  builds: {}, // weapon id: { slot: option }, see attachments.js
  mode: 'tdm', map: 'range', bots: 4, difficulty: 'normal',
};
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage blocked or corrupt */ }
export const settings = { ...defaults, ...saved };
export function set(key, value) {
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* still applies this session */ }
  emit('settings', { key, value });
}
