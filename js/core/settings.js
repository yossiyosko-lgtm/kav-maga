import { emit } from './bus.js';
const KEY = 'kav-maga-settings';
const defaults = {
  sens: 1, fov: 80, volume: 0.6, voice: 0.9, quality: 'mid', sharp: 'auto', hudScale: 1, shake: 1, raw: true, enemyColor: 'red',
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
