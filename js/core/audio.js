// Placeholder synthesized sound. Replace play() with real samples and keep the names.
import { settings } from './settings.js';
let ctx, noise;
export function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
export const context = () => ctx;
function burst(freq, dur, vol) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
  s.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(120, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(ctx.destination); s.start(t); s.stop(t + dur);
}
function tone(freq, dur, vol, type = 'square') {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur);
}
export function play(name, gain = 1) {
  const v = settings.volume * gain;
  if (!ctx || v < 0.01) return;
  ({
    shot: () => burst(3800, 0.17, 0.5 * v), heavy: () => burst(2200, 0.42, 0.8 * v),
    hit: () => { tone(1500, 0.035, 0.11 * v); burst(1500, 0.05, 0.22 * v); }, headshot: () => { tone(2300, 0.09, 0.13 * v, 'triangle'); burst(3500, 0.04, 0.25 * v); },
    step: () => burst(420, 0.07, 0.35 * v), slide: () => burst(900, 0.5, 0.3 * v), swap: () => burst(2400, 0.05, 0.2 * v), whiz: () => burst(6000, 0.09, 0.16 * v), kill: () => { tone(900, 0.07, 0.15 * v); setTimeout(() => tone(1350, 0.12, 0.15 * v), 60); },
    hurt: () => tone(110, 0.14, 0.3 * v, 'sine'), empty: () => tone(420, 0.03, 0.1 * v),
    reload: () => { burst(1800, 0.05, 0.25 * v); setTimeout(() => burst(2600, 0.05, 0.25 * v), 260); },
    ready: () => tone(640, 0.2, 0.12 * v, 'triangle'),
  })[name]?.();
}
