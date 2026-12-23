import { World } from './game/world.js';
import { loadSoldier } from './game/soldier.js';
import { Match } from './game/match.js';
import * as hud from './ui/hud.js';
import * as screens from './ui/screens.js';
import { on } from './core/bus.js';
import { settings, set } from './core/settings.js';
import { unlock } from './core/audio.js';
import * as announcer from './core/announcer.js';
import { weaponThumbs } from './game/models.js';
import { WEAPONS } from './core/weapons.js';
import { warm } from './game/warm.js';
import { paintSurfaces } from './game/surface.js';
import * as online from './net/room.js';
const { room } = online;

const canvas = document.getElementById('view'), loading = document.getElementById('loading'), ltext = document.getElementById('loading-text');
const BUILTIN = { id: 'range', name: 'מתחם הניסוי', builtin: true };
let world, match = null, paused = false, locks = true, maps = [BUILTIN], current = BUILTIN;

// keys: held now. fresh: pressed since the last frame, so even the shortest tap counts. A press that comes a moment too early (reload in the middle of a weapon change) waits in taps
// until the match can carry it out: hit(k) takes it, want(k, ms) asks without taking, used(k) takes.
const KEEP = 500; class Taps extends Map { add(k) { this.set(k, performance.now()); } fade() { const old = performance.now() - KEEP; for (const [k, t] of this) if (t < old || !WAITING.has(k)) this.delete(k); } }
const WAITING = new Set(['KeyR', 'KeyH', 'KeyG', 'KeyT', 'KeyV', 'KeyC', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']), keys = new Set(), taps = new Taps(), fresh = new Set();
const input = { dx: 0, dy: 0, fire: false, aim: false, down: k => keys.has(k) || fresh.has(k), hit: k => taps.delete(k), want: (k, ms = KEEP) => performance.now() - (taps.get(k) ?? -1e9) < ms, used: k => { taps.delete(k); } };
const playing = () => match && !paused && match.phase !== 'ended';
const release = () => { keys.clear(); taps.clear(); fresh.clear(); input.fire = input.aim = false; input.dx = input.dy = 0; };
addEventListener('keydown', e => { if (!playing()) return; if (e.code === 'Escape') return pause(); if (e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); if (!e.repeat) { taps.add(e.code); fresh.add(e.code); } keys.add(e.code); });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { if (playing()) pause(); });
addEventListener('mousemove', e => { if (playing()) { // also without pointer lock: some embedded browsers refuse it
   input.dx += e.movementX; input.dy += e.movementY; } });
canvas.addEventListener('mousedown', e => { if (!playing()) return; if (!document.pointerLockElement) lock(true); if (e.button === 0) { input.fire = true; taps.add('Fire'); } if (e.button === 2) input.aim = true; });
addEventListener('mouseup', e => { if (e.button === 0) input.fire = false; if (e.button === 2) input.aim = false; });
addEventListener('wheel', e => { if (playing() && !match.snapshot.me.alive) taps.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); }, { passive: true });
addEventListener('contextmenu', e => { if (match) e.preventDefault(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && playing()) pause(); });
// The mouse straight from the hand, without the speeding up that Windows adds, where the browser allows it
const grab = async () => { if (settings.raw) try { return await canvas.requestPointerLock({ unadjustedMovement: true }); } catch (e) { if (e.name !== 'NotSupportedError') throw e; } return canvas.requestPointerLock(); };
async function lock(clicked) { try { await grab(); } catch { if (clicked) locks = false; /* browser enforces a short delay after Esc: clicking the view retries */ } }

function start(opts) { unlock(); weaponThumbs(Object.keys(WEAPONS)); // pictures of the current upgrades, ready before the first death
  match?.dispose(); release(); match = new Match(world, opts); if (opts?.net) room.match = match; paused = false; announcer.begin(); hud.mount(); screens.hide(); document.activeElement?.blur(); lock(); }
function pause() { if (paused) return; paused = true; release(); document.exitPointerLock(); screens.pause(); }
function resume() { paused = false; release(); screens.hide(); document.activeElement?.blur(); lock(); }
function clear() { announcer.stop(); match?.dispose(); match = null; paused = false; hud.unmount(); }
function quit() { online.leave(); clear(); screens.menu(); }
// --- online: js/net/room.js calls begin when the host starts, and over when the host vanished
room.begin = start; room.over = () => { if (!match || match.phase === 'ended') return; clear(); release(); document.exitPointerLock(); screens.lobby(); };
async function goOnline() { unlock(); if (current !== BUILTIN) await loadMap(BUILTIN, false); online.join(); } // everybody must stand on the same map
function toLobby() { clear(); screens.lobby(); }
async function loadMap(def, keep = true) {
  loading.hidden = false; ltext.textContent = `טוען את ${def.name}…`; await new Promise(r => setTimeout(r, 40)); // let the overlay paint: building collision blocks
  const url = def.file ? URL.createObjectURL(def.file) : def.url;
  try { const info = await world.load({ ...def, url }); current = def; if (!def.file && keep) set('map', def.id); return info; }
  finally { if (def.file) URL.revokeObjectURL(url); loading.hidden = true; }
}
on('end', e => { hud.unmount(); release(); document.exitPointerLock(); screens.end(match.snapshot, e.winner); if (match.net) online.finished(); });
function applySettings() {
  document.documentElement.style.setProperty('--hud', settings.hudScale); document.documentElement.dataset.enemy = settings.enemyColor;
  world.resize(); if (!match) { world.camera.fov = settings.fov; world.camera.updateProjectionMatrix(); }
}
screens.init({ start: () => start(), resume, quit, goOnline, toLobby, room, startOnline: online.start, setOpt: online.setOpt, loadMap, maps: () => maps, mapName: () => current.name });

let prev = performance.now(), drawn = prev;
function step(now, draw = true) {
  const began = performance.now(); let left = Math.max(0, Math.min(match?.net ? .4 : .25, (now - prev) / 1000)); prev = now;
  if (match) { do { const dt = Math.min(.05, left); left -= dt; if (!paused || match.net) match.update(dt, input); } while (left > .001 && match); taps.fade(); fresh.clear(); // slow frames are made up in small steps, so the game never runs in slow motion, and an online match never waits for a menu
    document.body.classList.toggle('loose', !!match?.net && !paused && locks && !document.pointerLockElement);
    if (match && match.phase !== 'ended') { const s = match.snapshot; if (!paused || match.net) announcer.update(s); hud.render(s, world, keys.has('Tab')); } }
  else if (document.body.dataset.screen === 'loadout') return; // that screen covers the map with its own fixed background
  else world.flyover(now / 1000);
  if (draw) { if (match && !paused) world.adapt(now - drawn, performance.now() - began); drawn = now; world.render(); }
}
// Browsers stop drawing a tab in the background. The others still need this player (above all when he is the host), so a worker keeps the time.
const beat = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000 / 30)'], { type: 'text/javascript' })));
beat.onmessage = () => { if (room.state === 'off') return; if (match?.net && match.phase !== 'ended' && performance.now() - prev > 45) step(performance.now(), false); online.tick(); };
try {
  world = new World(canvas); applySettings(); on('settings', e => { if (!['primary', 'secondary', 'mode', 'bots', 'difficulty', 'name', 'map', 'sens', 'volume', 'voice', 'builds', 'shake'].includes(e.key)) applySettings(); });
  on('choose', e => match?.choose(e.id));
  try { maps = [BUILTIN, ...await (await fetch('maps/maps.json')).json()]; } catch (e) { console.warn('maps.json', e); }
  const wanted = maps.find(m => m.id === settings.map) ?? BUILTIN; if (wanted === BUILTIN) paintSurfaces(world.renderer).catch(() => {}); // the walls are painted while the soldiers are still on their way
  ltext.textContent = 'טוען את הלוחמים…'; await loadSoldier(e => { if (e.loaded) ltext.textContent = `טוען את הלוחמים… ${(e.loaded / 1048576).toFixed(1)} מגה`; }); weaponThumbs(Object.keys(WEAPONS));
  try { await loadMap(wanted); } catch (e) { console.error(e); await loadMap(BUILTIN); }
  loading.hidden = false; ltext.textContent = 'מחמם את המנוע…'; await warm(world, hud); loading.hidden = true;
  screens.menu(); prev = performance.now(); world.renderer.setAnimationLoop(t => step(t));
  window.__game = { room, get match() { return match; }, world, input, keys, taps, step };
} catch (e) { console.error(e); loading.hidden = false; ltext.textContent = 'המשחק לא עלה. צריך דפדפן עם WebGL וחיבור לאינטרנט.'; }
