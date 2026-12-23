import { Rng } from '../../../core/rng';
import { clamp, lerp } from '../../../core/math';
import { W } from '../config';
import { HeightBase } from './height';
import { TrailGen, trailBlend } from './trail';
import { RiverGen } from './river';
import { HazardGen } from './hazards';
import type { MtnSample } from './types';

export class WildField {
  readonly trail: TrailGen;
  readonly river: RiverGen;
  readonly hazards: HazardGen;
  private hb: HeightBase;

  constructor(seed = 1337) {
    const s = Math.floor(seed) | 0;
    const pRng = new Rng(s ^ 0x51a7);
    const hRng = new Rng((s * 3) ^ 0x9e37);
    this.hb = new HeightBase(pRng, s);
    this.trail = new TrailGen(this.hb, pRng);
    this.river = new RiverGen(
      this.trail,
      (x, z) => z > 4 ? this.hb.sample(x, z, true) : trailBlend(this.hb.sample(x, z, true), this.trail.nearest(x, z)),
      pRng.range(0.4, 4.9),
    );
    this.hazards = new HazardGen(this.trail, this.river, hRng);
    this.ensureToZ(-280);
  }

  ensureToZ(minZ: number) {
    this.trail.ensureToZ(minZ);
    this.river.ensureToDist(Math.max(40, -minZ + 60));
    if (this.trail.nodes.length > 25) {
      this.hazards.ensureToS(this.trail.nodes[this.trail.nodes.length - 1].s - 18);
    }
  }

  pruneBehind(z: number) {
    this.trail.pruneBehind(z);
    this.hazards.pruneBehind(z);
  }

  heightOnly(wx: number, wz: number): number {
    const raw = this.hb.sample(wx, wz, true);
    if (wz > 4) return raw;
    let h = trailBlend(raw, this.trail.nearest(wx, wz));
    const rv = this.river.evalAt(wx, wz), eW = rv.halfW + 2.4;
    if (rv.dist < eW) h -= Math.pow(Math.cos((rv.dist / eW) * Math.PI * 0.5), 1.65) * 0.42;

    const { pit, dist } = this.hazards.nearestPit(wx, wz);
    if (pit && dist < pit.r + 3.4) {
      const ro = pit.r + 0.65;
      if (dist <= pit.r) return pit.baseY - 1.25 * (1 - (dist / pit.r) ** 2);
      if (dist <= ro) return pit.baseY;
      const t = (dist - ro) / (pit.r + 3.4 - ro);
      return lerp(pit.baseY, h, t * t * (3 - 2 * t));
    }
    return h;
  }

  sample(wx: number, wz: number): MtnSample {
    const e = 0.7;
    const y = this.heightOnly(wx, wz);
    const yL = this.heightOnly(wx - e, wz), yR = this.heightOnly(wx + e, wz);
    const yB = this.heightOnly(wx, wz + e), yF = this.heightOnly(wx, wz - e);
    const dhx = (yR - yL) / (2 * e), dhz = (yB - yF) / (2 * e);
    const inv = 1 / Math.hypot(dhx, 1, dhz);
    const np = wz <= 4 ? this.trail.nearest(wx, wz) : null;
    const rv = this.river.evalAt(wx, wz);
    const { pit, dist: pd } = this.hazards.nearestPit(wx, wz);
    return {
      y, nx: -dhx * inv, ny: inv, nz: -dhz * inv,
      slope: Math.hypot(dhx, dhz),
      ridge: clamp(0.5 + (y - (yL + yR + yB + yF) * 0.25) * 1.5, 0, 1),
      perpTrail: np ? np.dist : 99, dip: np ? np.dip : 0,
      riverD: rv.dist, riverW: rv.halfW, riverG: rv.grade,
      pitD: pit && pd < pit.r + 0.85 ? clamp(1 - pd / (pit.r + 0.85), 0, 1) : 0,
      inSw: np ? np.isSw && np.dist < W.trailHW + 2.8 : false,
    };
  }
}
