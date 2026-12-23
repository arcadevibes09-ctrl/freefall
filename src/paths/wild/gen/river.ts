import { clamp, lerp } from '../../../core/math';
import { W } from '../config';
import type { TrailGen } from './trail';
import type { RiverSample } from './types';

export class RiverGen {
  private xs: number[] = [];
  private bedYs: number[] = [];
  private ws: number[] = [];
  private macroX = 0;

  constructor(
    private trail: TrailGen,
    private terrainAt: (x: number, z: number) => number,
    private phase: number,
  ) {}

  ensureToDist(maxD: number) {
    const need = Math.max(20, Math.ceil(maxD) + 60);
    if (this.xs.length >= need) return;
    this.trail.ensureToZ(-need - 20);

    if (!this.xs.length) {
      this.xs.push(11.5);
      this.bedYs.push(this.terrainAt(11.5, 0) - 0.42);
      this.ws.push(W.riverHW);
    }
    while (this.xs.length < need) {
      const k = this.xs.length, mid = this.trail.midXAtZ(-k);
      if (mid !== null) this.macroX += (mid - this.macroX) * 0.018;
      const rx = this.macroX + Math.cos(k * 0.024 + this.phase) * 9.5 + Math.sin(k * 0.011) * 4.5;
      const bankY = this.terrainAt(rx, -k);
      const prevBed = this.bedYs[k - 1];
      this.xs.push(rx);
      this.bedYs.push(clamp(Math.min(bankY - 0.42, prevBed - 0.05), bankY - 0.92, bankY - 0.36));
      this.ws.push(clamp(W.riverHW + Math.sin(k * 0.055 + this.phase) * 0.22, 0.9, 1.45));
    }
  }

  sampleAtZ(wz: number): RiverSample {
    const d = Math.max(0, -wz);
    this.ensureToDist(d + 4);
    const i = Math.floor(d), f = d - i;
    const dx = this.xs[i + 1] - this.xs[i], inv = 1 / Math.hypot(1, dx);
    return {
      x: lerp(this.xs[i], this.xs[i + 1], f),
      dx,
      bedY: lerp(this.bedYs[i], this.bedYs[i + 1], f),
      halfW: lerp(this.ws[i], this.ws[i + 1], f),
      grade: Math.max(0, (this.bedYs[i] - this.bedYs[i + 1]) * inv),
    };
  }

  evalAt(wx: number, wz: number) {
    if (wz > 6) return { dist: 99, halfW: W.riverHW, bedY: -999, grade: 0 };
    const s = this.sampleAtZ(wz);
    const inv = 1 / Math.hypot(1, s.dx);
    return { dist: Math.abs(wx - s.x) * inv, halfW: s.halfW, bedY: s.bedY, grade: s.grade };
  }
}
