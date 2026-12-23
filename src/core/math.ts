export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (c: number, tgt: number, tau: number, dt: number) =>
  c + (tgt - c) * (1 - Math.exp(-dt / Math.max(tau, 0.001)));
export const wrap = (a: number) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
export const dampAng = (c: number, tgt: number, tau: number, dt: number) =>
  wrap(c + wrap(tgt - c) * (1 - Math.exp(-dt / Math.max(tau, 0.001))));

export class Spring {
  x = 0;
  v = 0;
  constructor(public w: number, public z: number) {}
  step(tgt: number, dt: number) {
    const n = Math.max(1, Math.ceil(dt * 120));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.w * this.w * (tgt - this.x) - 2 * this.z * this.w * this.v) * h;
      this.x += this.v * h;
    }
  }
  reset(x = 0) { this.x = x; this.v = 0; }
}
