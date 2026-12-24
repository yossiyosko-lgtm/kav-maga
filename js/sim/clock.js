export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ state >>> 15, state | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const presses = ['Space','Fire','WheelUp','WheelDown','KeyF','KeyB','KeyZ','KeyX'];
const held = ['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','KeyC','ShiftLeft','Space','KeyF'];
export const STEP = 1 / 60;
export class Clock {
  left = 0;
  hits = new Set();
  keys = new Set();
  advance(dt, input, tick) {
    this.left += dt;
    // main clears short taps after drawing. Buffered actions remain owned by want/used.
    if (this.left + 1e-10 < STEP) {
      for (const k of presses) if (input.hit(k)) this.hits.add(k);
      for (const k of held) if (input.down(k)) this.keys.add(k);
      return;
    }
    while (this.left + 1e-10 >= STEP) {
      this.left -= STEP;
      if (this.keys.size || this.hits.size) {
        const frame = Object.create(input);
        frame.down = k => this.keys.has(k) || input.down(k);
        frame.hit = k => this.hits.delete(k) || input.hit(k);
        tick(STEP, frame);
        input.dx = frame.dx; input.dy = frame.dy;
        this.hits.clear(); this.keys.clear();
      } else tick(STEP, input);
    }
  }
}
