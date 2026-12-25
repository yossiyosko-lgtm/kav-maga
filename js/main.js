import { World } from './game/world.js';
import { loadSoldier } from './game/soldier.js';
import { Match } from './game/match.js';
import * as hud from './ui/hud.js';
import * as screens from './ui/screens.js';
import { on } from './core/bus.js';
import { settings, set } from './core/settings.js';
import { unlock, play } from './core/audio.js';
import * as announcer from './core/announcer.js';
import { weaponModel, loadWeapons, openShowroom } from './game/models.js';
import { askSteel } from './game/steel.js';
import { WEAPONS } from './core/weapons.js';
import { warm } from './game/warm.js';
import { paintSurfaces } from './game/surface.js';
import * as online from './net/room.js';
import { saved } from './game/maplib.js';
import * as cast from './game/cast.js';
import * as touch from './ui/touch.js';
const { room } = online;

const canvas = document.getElementById('view'), loading = document.getElementById('loading'), ltext = document.getElementById('loading-text'), bar = document.getElementById('loading-bar');
const BUILTIN = { id: 'range', name: 'מתחם הניסוי', builtin: true }, TOWN = { id: 'town', name: 'הרובע', builtin: true, town: true };
let world, match = null, paused = false, locks = true, maps = [BUILTIN, TOWN], current = BUILTIN, shared = BUILTIN, stand = null; // shared: the map of the online room, the one marked online in maps/maps.json

// keys: held now. fresh: pressed since the last frame, so even the shortest tap counts. A press that comes a moment too early (reload in the middle of a weapon change) waits in taps
// until the match can carry it out: hit(k) takes it, want(k, ms) asks without taking, used(k) takes.
const KEEP = 500; class Taps extends Map { add(k) { this.set(k, performance.now()); } fade() { const old = performance.now() - KEEP; for (const [k, t] of this) if (t < old || !WAITING.has(k)) this.delete(k); } }
const WAITING = new Set(['KeyR', 'KeyH', 'KeyG', 'KeyT', 'KeyV', 'KeyC', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']), keys = new Set(), taps = new Taps(), fresh = new Set();
let sitting = false; // C is not held: one press sits down, the next stands up. A slide uses its press up, so one stands afterwards (see seat)
const input = { dx: 0, dy: 0, fire: false, aim: false, down: k => k === 'KeyC' ? sitting : keys.has(k) || fresh.has(k), hit: k => taps.delete(k), want: (k, ms = KEEP) => performance.now() - (taps.get(k) ?? -1e9) < ms, used: k => { taps.delete(k); } };
const playing = () => match && !paused && match.phase !== 'ended';
const release = () => { touch.letGo(); keys.clear(); taps.clear(); fresh.clear(); input.fire = input.aim = false; input.dx = input.dy = 0; };
const press = code => { taps.add(code); fresh.add(code); keys.add(code); if (code === 'KeyC' && !(sitting = !sitting)) taps.delete('KeyC'); /* standing up is not a slide */ }, lift = code => keys.delete(code); // also for the buttons of js/ui/touch.js
addEventListener('keydown', e => { if (!playing()) return; if (e.code === 'Escape') return pause(); if (e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); if (!e.repeat) press(e.code); });
addEventListener('keyup', e => lift(e.code));
addEventListener('blur', () => { if (playing()) pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && playing()) pause(); }); // a phone call or another app
addEventListener('mousemove', e => { if (playing() && (document.pointerLockElement || !touch.hands())) { // also without pointer lock: some embedded browsers refuse it
   input.dx += e.movementX; input.dy += e.movementY; } });
canvas.addEventListener('mousedown', e => { if (!playing()) return; if (!document.pointerLockElement) lock(true); if (e.button === 0) { input.fire = true; taps.add('Fire'); } if (e.button === 2) input.aim = true; });
addEventListener('mouseup', e => { if (e.button === 0) input.fire = false; if (e.button === 2) input.aim = false; });
addEventListener('wheel', e => { if (playing() && !match.snapshot.me.alive) taps.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); }, { passive: true });
addEventListener('contextmenu', e => { if (match) e.preventDefault(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && playing()) pause(); });
// The mouse straight from the hand, without the speeding up that Windows adds, where the browser allows it
const grab = async () => { if (settings.raw) try { return await canvas.requestPointerLock({ unadjustedMovement: true }); } catch (e) { if (e.name !== 'NotSupportedError') throw e; } return canvas.requestPointerLock(); };
async function lock(clicked) { if (touch.hands()) return touch.full(); try { await grab(); } catch { if (clicked) locks = false; /* browser enforces a short delay after Esc: clicking the view retries */ } }

function start(opts) { unlock();
  leaveStand(); match?.dispose(); release(); match = new Match(world, opts); if (opts?.net) room.match = match; cast.dress(match); paused = false; announcer.begin(); hud.mount(); screens.hide(); document.activeElement?.blur(); lock(); }
// The character screen: who stands there and what he does. js/ui/screens.js changes it, step() draws it.
const show = { id: settings.character, clip: 'Idle', from: 0, missing: false, gun: () => weaponModel(settings.primary, settings.builds[settings.primary], true) };
function leaveStand() { stand?.dispose(); stand = null; }
function greet() { if (match.me.alive && match.vm.greet() && match.net) online.wave(); }
room.act = id => match && cast.act(match, id, 'Wave'); on('squad', () => match && cast.answer(match));
const unlockMouse = () => document.exitPointerLock?.(); // not known on phones
function pause() { if (paused) return; paused = true; release(); unlockMouse(); screens.pause(); }
function resume() { unlock(); paused = false; release(); screens.hide(); document.activeElement?.blur(); lock(); }
function clear() { announcer.stop(); match?.dispose(); match = null; paused = false; hud.unmount(); }
function quit() { online.leave(); clear(); screens.menu(); }
// --- online: js/net/room.js calls begin when the host starts, and over when the host vanished
room.begin = start; room.over = () => { if (!match || match.phase === 'ended') return; clear(); release(); unlockMouse(); screens.lobby(); };
async function goOnline() { unlock(); touch.full(); if (current !== shared) try { await loadMap(shared, false); } catch (e) { console.error(e); return online.fail(e.message); } online.join(shared === BUILTIN ? '' : `${shared.id}-${world.map.userData.pack.json.stamp}`); } // everybody must stand on the same map, so each map (and each version of it) has a room of its own
function toLobby() { clear(); screens.lobby(); }
async function loadMap(def, keep = true) {
  loading.hidden = false; ltext.textContent = `טוען את ${def.name}…`; await new Promise(r => setTimeout(r, 40)); // let the overlay paint: building collision blocks
  try {
    const info = await world.load(def, (t, f) => { ltext.textContent = t; bar.hidden = false; bar.value = f; }); current = def;
    if (def.files && await info.keep?.()) { current = { id: 'mine', name: def.name, saved: true }; maps = [...maps.filter(m => m.id !== 'mine'), current]; } if (keep && !current.files) set('map', current.id); await new Promise(r => setTimeout(r)); return info;
  } finally { loading.hidden = bar.hidden = true; }
}
on('end', e => { hud.unmount(); release(); unlockMouse(); screens.end(match.snapshot, e.winner); if (match.net) online.finished(); });
function applySettings() {
  document.documentElement.style.setProperty('--hud', settings.hudScale); document.documentElement.dataset.enemy = settings.enemyColor;
  world.resize(); if (!match) { world.camera.fov = settings.fov; world.camera.updateProjectionMatrix(); }
}
touch.init({ keys, taps, input, press, lift, pause });
screens.init({ start: () => start(), resume, quit, goOnline, toLobby, room, startOnline: online.start, setOpt: online.setOpt, loadMap, show, turn: a => { if (stand) stand.yaw += a; }, gather: () => cast.gather(world), maps: () => maps, mapName: () => current.name });

let prev = performance.now(), drawn = prev;
// Stand up when a slide begins, and in every new life
const seat = { life: 0, slid: false, check(m) { const slid = m.slide > 0; if (!m.alive || m.life !== this.life || slid && !this.slid) sitting = false; this.life = m.life; this.slid = slid; } };
// While the player lies wounded: his heart, faster as the time runs out, and the choice of a weapon for the next life
let pulse = 0;
function wounded(m, dt) {
  if ((pulse -= dt) <= 0) { play('heartbeat', .9); pulse = .5 + m.me.down * .05; }
  m.snapshot.me.choices.forEach((id, i) => { if (input.hit('Digit' + (i + 1))) m.choose(id); });
}
on('revive', p => { if (match) play('revive', 1, p === match.me ? {} : { source: p.cap.start, listener: world.camera }); });
function step(now, draw = true) {
  const began = performance.now(), wait = paused || touch.turned(), dtAll = Math.max(0, Math.min(match?.net ? .4 : .25, (now - prev) / 1000)); prev = now;
  touch.update(match, dtAll, paused, sitting, hud.near.mate); if (match) { cast.dress(match); if (!paused && input.hit('KeyY')) greet(); if (match.me.down > 0) wounded(match, dtAll); if (!wait || match.net) match.update(dtAll, input, me => seat.check(me)); if (match && (!wait || match.net)) cast.enliven(match, dtAll); taps.fade(); fresh.clear(); // the match makes up slow frames in small steps (sim/clock.js), so the game never runs in slow motion, and an online match never waits for a menu
    document.body.classList.toggle('loose', !!match?.net && !paused && locks && !touch.hands() && !document.pointerLockElement);
    if (match && match.phase !== 'ended') { const s = match.snapshot; if (!paused || match.net) announcer.update(s); hud.render(s, world, keys.has('Tab')); } }
  else if (document.body.dataset.screen === 'loadout') return; // that screen covers the map with its own fixed background
  else if (document.body.dataset.screen === 'cast') (stand ??= new cast.Stand(world, show)).update(dtAll);
  else { if (stand) leaveStand(); world.flyover(now / 1000); }
  if (match && !wait && !match.clock.ran && world.shown) return; // a screen of 90 or 120 pictures a second: no step since the last picture, so it would be the same one again
  if (draw) { if (match && !paused) world.adapt(now - drawn, performance.now() - began); drawn = now; world.render(); if (match) match.clock.ran = 0; } // counted from the last picture, because the worker below makes steps without drawing them
}
// Browsers stop drawing a tab in the background. The others still need this player (above all when he is the host), so a worker keeps the time.
const beat = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000 / 30)'], { type: 'text/javascript' })));
beat.onmessage = () => { if (room.state === 'off') return; if (match?.net && match.phase !== 'ended' && performance.now() - prev > 45) step(performance.now(), false); online.tick(); };
try {
  const listed = fetch('maps/maps.json', { cache: 'no-cache' }).then(r => r.json()); listed.catch(() => {}); askSteel(); // on their way while the sky is painted
  world = new World(canvas); const arms = loadWeapons(world.renderer); applySettings(); on('settings', e => { if (!['primary', 'secondary', 'mode', 'bots', 'difficulty', 'name', 'map', 'sens', 'volume', 'voice', 'builds', 'shake', 'character', 'touch', 'touchSens', 'touchSize', 'touchLayout', 'touchAim', 'touchAimSens', 'autoFire'].includes(e.key)) applySettings(); if (e.key === 'quality') cast.gather(world); if (e.key === 'touchSize' || e.key === 'touchAim') touch.scale(); });
  on('choose', e => match?.choose(e.id));
  try { maps = [BUILTIN, TOWN, ...await listed]; } catch (e) { console.warn('maps.json', e); }
  shared = maps.find(m => m.online && m.pack) ?? BUILTIN; const mine = await saved(); if (mine) maps.push(mine);
  const asked = new URLSearchParams(location.search).get('map') ?? settings.map, wanted = maps.find(m => m.id === asked) ?? BUILTIN; if (wanted.builtin) paintSurfaces(world.renderer, !!wanted.town).catch(() => {}); // the walls are painted while the soldiers are still on their way
  ltext.textContent = 'טוען את הלוחמים…'; await loadSoldier(e => { if (e.loaded) ltext.textContent = `טוען את הלוחמים… ${(e.loaded / 1048576).toFixed(1)} מגה`; }); const others = cast.gather(world); ltext.textContent = 'טוען את הנשקים…'; await arms;
  try { await loadMap(wanted); } catch (e) { console.error(e); await loadMap(BUILTIN, false); }
  loading.hidden = false; ltext.textContent = 'מחמם את המנוע…'; await Promise.race([others, new Promise(r => setTimeout(r, 3000))]); /* on a slow line the extra character arrives later, by himself */ await warm(world, hud); loading.hidden = true;
  screens.menu(); prev = performance.now(); world.renderer.setAnimationLoop(t => step(t)); openShowroom();
  window.__game = { room, get match() { return match; }, world, input, keys, taps, step };
} catch (e) { console.error(e); loading.hidden = false; ltext.textContent = 'המשחק לא עלה. צריך דפדפן עם WebGL וחיבור לאינטרנט.'; }
