// English match announcer. Listens to bus events and match.snapshot, and plays assets/voice/announcer.mp3 one line at a time.
// Lines are built by art/build_voice.py.
import { on } from './bus.js';
import { settings } from './settings.js';
import { context } from './audio.js';

let voice = null, clips = {}, loading, queue = [], source = null, last = null, s = {};
export function load() { // needs the audio context, so call it after the first click
  const ctx = context(); if (!ctx) return; loading ??= (async () => {
    try { const get = async f => { const r = await fetch('assets/voice/announcer.' + f, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r; }; const index = await (await get('json')).json(); voice = await ctx.decodeAudioData(await (await get('mp3')).arrayBuffer()); clips = index; next(); }
    catch (e) { console.warn('announcer', e); loading = null; } // try again next match
  })();
}
// rank: higher goes first and may push out lower lines. ttl: seconds until the news is old.
export function say(name, rank = 1, ttl = 4) { if (settings.voice <= 0) return; queue = queue.filter(q => q.name !== name); queue.push({ name, rank, until: performance.now() + ttl * 1000 }); queue.sort((a, b) => b.rank - a.rank); if (queue.length > 3) queue.length = 3; next(); }
export const log = []; // the last lines spoken
function next() {
  const ctx = context(); if (source || !ctx || ctx.state !== 'running') return; const now = performance.now(); queue = queue.filter(q => q.until > now); const i = queue.findIndex(q => clips[q.name]); if (i < 0) return;
  const [{ name }] = queue.splice(i, 1), g = ctx.createGain(); g.gain.value = settings.voice; source = ctx.createBufferSource(); source.buffer = voice; source.connect(g).connect(ctx.destination); log.push(name); if (log.length > 40) log.shift();
  source.onended = () => { source = null; setTimeout(next, 180); }; source.start(0, clips[name][0], clips[name][1] + .07); // mp3 decoders shift the sound by up to 50 ms; there is 100 ms of silence between lines
}
export function stop() { queue = []; if (source) { source.onended = null; try { source.stop(); } catch { /* already over */ } source = null; } }
export function begin() { stop(); load(); s = { said: new Set(), leader: null, leadAt: -99, kills: 0, killAt: -99, owned: null }; last = null; say('ready', 2, 3); }
const first = (key, ...a) => { if (!s.said.has(key)) { s.said.add(key); say(...a); } };
export function update(snap) {
  last = snap; next(); if (snap.phase !== 'live') return; const mine = snap.scores[snap.me.team], theirs = snap.scores[snap.me.team === 'a' ? 'b' : 'a'], t = snap.timeLeft, near = snap.round ? 1 : snap.mode === 'dom' ? 12 : 5;
  const lead = mine - theirs > .99 ? 1 : theirs - mine > .99 ? -1 : 0;
  if (lead && lead !== s.leader && mine + theirs >= (snap.round ? 1 : 3) && t < 9999) { if (s.leadAt < 0 || s.leadAt - t > 14) { say(lead > 0 ? 'lead' : 'behind', 2); s.leadAt = t; s.leader = lead; } }
  if (snap.limit - mine <= near && mine > theirs) first('winning', 'winning', 4, 8); if (snap.limit - theirs <= near && theirs > mine) first('losing', 'losing', 4, 8);
  if (t <= 60 && t > 50) first('minute', 'minute', 5, 6); if (t <= 30 && t > 22) first('thirty', 'thirty', 5, 6);
}
on('fresh', () => { s.said?.delete('minute'); s.said?.delete('thirty'); s.leadAt = -99; say('ready', 2, 3); }); // the next round
on('start', () => last?.round || say(last?.mode === 'dom' ? 'dom' : 'tdm', 3, 6));
on('capture', e => {
  if (!last) return; const us = e.team === last.me.team, own = s.owned ??= {}, had = own[e.id]; own[e.id] = e.team; const all = ['a', 'b', 'c'].every(k => own[k] === e.team);
  if (all) say(us ? 'all' : 'none', 4, 6); else if (us) say('got_' + e.id, 3, 5); else if (had === last.me.team) say('lost_' + e.id, 3, 5);
});
on('kill', e => {
  if (e.victim.me) s.kills = 0; if (!e.by?.me || e.victim.me) return; const now = performance.now() / 1000; s.kills = now - s.killAt < 4.5 ? s.kills + 1 : 1; s.killAt = now;
  if (s.kills > 1) { queue = queue.filter(q => !['double', 'triple'].includes(q.name)); say(['double', 'triple', 'multi'][Math.min(s.kills, 4) - 2], 3, 2.5); }
});
on('streak', e => e.id && say(e.id, 2, 6)); on('used', e => say('use_' + e.id, 3, 3));
on('end', e => { const team = last?.me.team; stop(); say(!e.winner ? 'draw' : e.winner === team ? 'win' : 'loss', 9, 8); });
