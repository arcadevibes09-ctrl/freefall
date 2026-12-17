// Vision blur, in pixels (applied to the canvas with CSS blur by Game).
// Three things add up:
//   1. SPEED   - the faster you run, the blurrier it gets (smoothly)
//   2. GHOST   - the second you see a ghost your vision smears (fast in, slow out)
//   3. RUSH    - at very high speed the picture blurs for ~1 s every now and then
import { cfg } from '../config';

export const VISION = {
  speedFrom: 4.2,      // steps/s where speed blur starts
  speedTo: 8.5,        // steps/s where it is at full strength
  speedMax: 2.4,       // px of blur at full speed
  ghostMax: 0.65,       // px while a ghost is fully seen
  ghostKick: 0.95,      // extra px thrown in the instant a ghost appears
  rushFrom: 0.55,      // 0..1 speed level where rush episodes begin
  rushEvery: [6, 14] as [number, number],   // seconds between episodes (shorter at top speed)
  rushLen: [0.8, 1.4] as [number, number],  // how long one episode lasts
  rushMax: 4.6,        // px at the peak of an episode
  cap: 1.5,               // never blur more than this
};

const smooth = (a: number, b: number, x: number) => {
  const v = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return v * v * (3 - 2 * v);
};

export class VisionFX {
  private ghost = 0;
  private kick = 0;
  speed01 = 0;

  ghostAppeared() { this.kick = 1; }
  reset() { this.ghost = 0; this.kick = 0; }

  update(dt: number, speed: number, fear: number, _stress: number): number {
    this.speed01 = Math.min(1, Math.max(0, (speed - 4.2) / 4.3));

    const gT = Math.min(1, fear) * VISION.ghostMax;
    const k = gT > this.ghost ? 0.12 : 0.75;
    this.ghost += (gT - this.ghost) * (1 - Math.exp(-dt / k));
    this.kick *= Math.exp(-dt / 0.45);

    const total = cfg.blur + this.ghost + this.kick * VISION.ghostKick;
    return Math.min(VISION.cap, total);
  }
}
