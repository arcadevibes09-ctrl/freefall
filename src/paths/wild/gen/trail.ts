import { clamp, lerp } from '../../../core/math';
import type { Rng } from '../../../core/rng';
import { W, WC } from '../config';
import type { HeightBase } from './height';
import type { NearPath, PathNode } from './types';

const BZ = 6;
interface Bucket { minX: number; maxX: number; idx: number[]; }

export class TrailGen {
  nodes: PathNode[] = [];
  private buckets = new Map<number, Bucket>();
  private mode: 'normal' | 'trav' | 'pin' = 'normal';
  private rem = 26;
  private tgtYaw = 0;
  private curveR = 0.14;
  private turnDeg = 0;
  private sign = 1;
  private pinRate = 0.25;
  private pinYaw = 0;
  private pinDeg = 170;

  constructor(private hb: HeightBase, private rng: Rng) {
    this.sign = rng.chance(0.5) ? -1 : 1;
  }

  private push(n: PathNode) {
    const idx = this.nodes.length;
    this.nodes.push(n);
    const bz = Math.floor(-n.z / BZ);
    let b = this.buckets.get(bz);
    if (!b) this.buckets.set(bz, b = { minX: n.x, maxX: n.x, idx: [] });
    else { if (n.x < b.minX) b.minX = n.x; if (n.x > b.maxX) b.maxX = n.x; }
    b.idx.push(idx);
  }

  ensureToZ(minZ: number) {
    if (!this.nodes.length) {
      this.push({ s: 0, x: 0, y: this.hb.sample(0, 0, false), z: 0, yaw: 0, dip: 0, turnDeg: 0, isSw: false, isApex: false });
    }
    let guard = 0;
    while (this.nodes[this.nodes.length - 1].z > minZ - 48 && guard++ < 4000) {
      const p = this.nodes[this.nodes.length - 1];
      const inB = this.hb.inBand(p.z);
      let yaw = p.yaw, isSw = false, isApex = false, td = this.turnDeg;

      if (this.mode === 'normal') {
        if (inB) {
          this.mode = 'trav'; this.sign = p.yaw >= 0 ? 1 : -1;
          const deg = this.rng.range(78, 86);
          this.tgtYaw = this.sign * (deg * Math.PI) / 180;
          this.rem = this.rng.range(18, 32); this.turnDeg = Math.round(deg * 2); isApex = true;
        } else {
          if (this.rem <= 0) {
            this.sign = -this.sign;
            const deg = this.rng.range(22, 54);
            this.tgtYaw = this.sign * (deg * Math.PI) / 180;
            this.rem = this.rng.range(30, 44); this.curveR = 0.16; this.turnDeg = Math.round(deg); isApex = true;
          }
          yaw = clamp(p.yaw + (this.tgtYaw - p.yaw) * this.curveR, -(58 * Math.PI) / 180, (58 * Math.PI) / 180);
          this.rem--; td = this.turnDeg;
        }
      }

      if (this.mode === 'trav') {
        isSw = true; yaw = p.yaw + (this.tgtYaw - p.yaw) * 0.24; this.rem--; td = this.turnDeg;
        if (this.rem <= 0) {
          if (inB) {
            this.mode = 'pin'; this.sign = -this.sign;
            const nextDeg = this.rng.range(76, 86);
            this.pinYaw = this.sign * (nextDeg * Math.PI) / 180;
            this.pinRate = (1 / this.rng.range(3.6, 4.6)) * this.sign;
            this.pinDeg = Math.round((Math.abs(this.pinYaw - yaw) * 180) / Math.PI);
            this.turnDeg = this.pinDeg; isApex = true;
          } else {
            this.mode = 'normal'; this.sign = -this.sign;
            const deg = this.rng.range(22, 44);
            this.tgtYaw = this.sign * (deg * Math.PI) / 180;
            this.rem = this.rng.range(30, 44); this.curveR = 0.14; this.turnDeg = Math.round(deg); isApex = true;
          }
        }
      } else if (this.mode === 'pin') {
        isSw = true; td = this.pinDeg; yaw = p.yaw + this.pinRate;
        if ((this.pinRate > 0 && yaw >= this.pinYaw) || (this.pinRate < 0 && yaw <= this.pinYaw)) {
          yaw = this.pinYaw;
          if (inB) { this.mode = 'trav'; this.tgtYaw = this.pinYaw; this.rem = this.rng.range(17, 32); }
          else {
            this.mode = 'normal';
            const deg = this.rng.range(22, 46);
            this.tgtYaw = this.sign * (deg * Math.PI) / 180;
            this.rem = this.rng.range(28, 42); this.curveR = 0.14; this.turnDeg = Math.round(deg);
          }
        }
      }

      const x = p.x - Math.sin(yaw), z = p.z - Math.cos(yaw);
      const rawY = this.hb.sample(x, z, false);
      const y = isSw
        ? clamp(clamp(p.y * 0.48 + rawY * 0.52, p.y - (this.mode === 'pin' ? 0.92 : 0.42), p.y - 0.06), rawY - 4.8, rawY + 3.2)
        : p.y * 0.28 + rawY * 0.72;
      this.push({ s: p.s + 1, x, y, z, yaw, dip: 0, turnDeg: td, isSw, isApex });
    }
  }

  sampleAtS(s: number): PathNode {
    const sc = Math.max(0, s);
    while (this.nodes.length <= Math.ceil(sc) + 4) {
      this.ensureToZ(this.nodes.length ? this.nodes[this.nodes.length - 1].z - 40 : -40);
    }
    const i = Math.floor(sc), f = sc - i, a = this.nodes[i], b = this.nodes[i + 1];
    return {
      s: sc, x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f),
      yaw: lerp(a.yaw, b.yaw, f), dip: lerp(a.dip, b.dip, f),
      turnDeg: a.turnDeg, isSw: a.isSw || b.isSw, isApex: a.isApex,
    };
  }

  nearest(wx: number, wz: number, hintS = -1): NearPath {
    this.ensureToZ(wz - 12);
    const bz0 = Math.floor(-wz / BZ), lim = hintS >= 0 ? 40 : 6;
    let bestD2 = 1e9, bestI = 0, bestT = 0;

    for (let bz = bz0 - 1; bz <= bz0 + 1; bz++) {
      const b = this.buckets.get(bz);
      if (!b || wx < b.minX - lim || wx > b.maxX + lim) continue;
      for (const i of b.idx) {
        if (i >= this.nodes.length - 1) continue;
        const a = this.nodes[i];
        if (hintS >= 0 && Math.abs(a.s - hintS) > 22) continue;
        const c = this.nodes[i + 1], abx = c.x - a.x, abz = c.z - a.z;
        const t = clamp(((wx - a.x) * abx + (wz - a.z) * abz) / (abx * abx + abz * abz || 1), 0, 1);
        const dx = wx - (a.x + abx * t), dz = wz - (a.z + abz * t), d2 = dx * dx + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; bestI = i; bestT = t; }
      }
    }
    if (bestD2 > 1e8 && hintS >= 0) return this.nearest(wx, wz, -1);
    if (bestD2 > 1e8) return { dist: 99, s: 0, x: wx, y: 0, z: wz, yaw: 0, dip: 0, turnDeg: 0, isSw: false };

    const a = this.nodes[bestI], b = this.nodes[bestI + 1];
    return {
      dist: Math.sqrt(bestD2), s: lerp(a.s, b.s, bestT),
      x: lerp(a.x, b.x, bestT), y: lerp(a.y, b.y, bestT), z: lerp(a.z, b.z, bestT),
      yaw: lerp(a.yaw, b.yaw, bestT), dip: lerp(a.dip, b.dip, bestT),
      turnDeg: a.turnDeg, isSw: a.isSw || b.isSw,
    };
  }

  inBox(x0: number, x1: number, z0: number, z1: number): PathNode[] {
    this.ensureToZ(Math.min(z0, z1) - 10);
    const b0 = Math.floor(-Math.max(z0, z1) / BZ) - 1, b1 = Math.floor(-Math.min(z0, z1) / BZ) + 1;
    const out: PathNode[] = [];
    for (let bz = b0; bz <= b1; bz++) {
      const b = this.buckets.get(bz);
      if (!b || b.maxX < x0 - 4 || b.minX > x1 + 4) continue;
      for (const i of b.idx) {
        const n = this.nodes[i];
        if (n.x >= x0 - 3 && n.x <= x1 + 3 && n.z >= z0 - 2 && n.z <= z1 + 2) out.push(n);
      }
    }
    return out;
  }

  isStraight(s: number): boolean {
    const buf = WC.turnBuf;
    if (s < buf + 6 || s + buf >= this.nodes.length) return false;
    const ctr = this.nodes[s];
    if (ctr.isSw) return false;
    for (let k = s - buf; k <= s + buf; k++) {
      const n = this.nodes[k];
      if (n.isSw || n.isApex || Math.abs(n.yaw - ctr.yaw) > 0.2) return false;
    }
    return (this.nodes[s - 1].y - this.nodes[s + 1].y) * 0.5 <= WC.cliffGrade - 0.15;
  }

  midXAtZ(wz: number): number | null {
    const b = this.buckets.get(Math.floor(-wz / BZ));
    return b ? (b.minX + b.maxX) * 0.5 : null;
  }

  pruneBehind(keepZ: number) {
    const limBz = Math.floor(-keepZ / BZ) - 2;
    for (const k of this.buckets.keys()) if (k < limBz) this.buckets.delete(k);
  }
}

export const trailBlend = (rawY: number, np: NearPath): number => {
  const hw = W.trailHW, bw = np.isSw ? 2.15 : 3.2;
  if (np.dist >= hw + bw) return rawY;
  const u = Math.min(1, np.dist / hw), fl = np.y - np.dip + u * u * 0.06;
  if (np.dist <= hw) return fl;
  const t = (np.dist - hw) / bw;
  return lerp(fl, rawY, t * t * (3 - 2 * t));
};
