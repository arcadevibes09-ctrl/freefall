import { fbm2, ridged2, type Rng } from '../../../core/rng';
import { clamp } from '../../../core/math';
import { W, WC } from '../config';

interface Band { dTop: number; dBot: number; extra: number; }

export class HeightBase {
  private bands: Band[] = [];
  offX = 41.7;
  offZ = 19.3;

  constructor(private rng: Rng, seed: number) {
    const s = Math.floor(seed) | 0;
    this.offX = ((Math.abs(s) * 13.73) % 900) + 100;
    this.offZ = ((Math.abs(s) * 29.17) % 900) + 100;
  }

  private ensureBands(d: number) {
    let cur = this.bands.length ? this.bands[this.bands.length - 1].dBot + this.rng.range(88, 140) : 118;
    while (cur < d + 120) {
      const len = this.rng.range(24, 42);
      this.bands.push({ dTop: cur, dBot: cur + len, extra: this.rng.range(0.65, 0.93) });
      cur += len + this.rng.range(88, 143);
    }
  }

  private extraDrop(d: number): number {
    if (d <= 0) return 0;
    this.ensureBands(d);
    let tot = 0; const r = 0.16;
    for (const b of this.bands) {
      if (d <= b.dTop) break;
      const L = b.dBot - b.dTop;
      if (d >= b.dBot) { tot += b.extra * L * (1 - r); continue; }
      const u = (d - b.dTop) / L;
      const a = u < r ? 0.5 * u - (r / (2 * Math.PI)) * Math.sin((Math.PI * u) / r)
        : u < 1 - r ? 0.5 * r + (u - r)
        : (1 - 1.5 * r) + r * (0.5 * ((u - (1 - r)) / r) + Math.sin((Math.PI * (u - (1 - r))) / r) / (2 * Math.PI));
      tot += b.extra * L * a;
    }
    return tot;
  }

  inBand(wz: number): boolean {
    const d = -wz;
    if (d < 0) return false;
    this.ensureBands(d);
    return this.bands.some(b => d >= b.dTop - 3 && d <= b.dBot - 2);
  }

  sample(wx: number, wz: number, micro = true): number {
    const x = wx + this.offX, z = wz + this.offZ, d = Math.max(0, -wz);
    const base = W.startY - d * WC.grade - this.extraDrop(d);
    const macro = (ridged2(x * 0.0056, z * 0.0048, 3) - 0.42) * 46 + (fbm2(x * 0.0042 + 11.3, z * 0.0042 - 7.1, 2) - 0.5) * 24;
    const med = (ridged2(x * 0.019 + 3.1, z * 0.016 - 5.4, 3) - 0.45) * 8.8;
    const mic = micro ? (fbm2(x * 0.075, z * 0.075, 2) - 0.5) * 1.1 : 0;
    return base + (macro + med + mic) * (0.28 + 0.72 * clamp((d - 4) / 22, 0, 1));
  }
}
