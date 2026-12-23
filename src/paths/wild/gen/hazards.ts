import { clamp, lerp } from '../../../core/math';
import type { Rng } from '../../../core/rng';
import { WILD_PROPS } from '../../../props/wild';
import { W, WC } from '../config';
import type { TrailGen } from './trail';
import type { RiverGen } from './river';
import type { Hazard, HazardKind, WaterPit } from './types';

const BZ = 6;

export class HazardGen {
  private list: Hazard[] = [];
  private buckets = new Map<number, number[]>();
  private pits: WaterPit[] = [];
  private pitBuckets = new Map<number, number[]>();
  private cursorS = 32;
  private last: HazardKind | null = null;

  constructor(private trail: TrailGen, private river: RiverGen, private rng: Rng) {}

  private addH(h: Hazard) {
    const id = this.list.length;
    this.list.push(h);
    const bz = Math.floor(-h.z / BZ);
    const arr = this.buckets.get(bz) ?? [];
    arr.push(id); this.buckets.set(bz, arr);
  }

  private addPit(p: WaterPit) {
    const id = this.pits.length;
    this.pits.push(p);
    for (let bz = Math.floor(-(p.z + p.r + 4) / BZ); bz <= Math.floor(-(p.z - p.r - 4) / BZ); bz++) {
      const arr = this.pitBuckets.get(bz) ?? [];
      arr.push(id); this.pitBuckets.set(bz, arr);
    }
  }

  ensureToS(maxS: number) {
    const lim = Math.min(Math.floor(maxS), this.trail.nodes.length - WC.turnBuf - 3);
    while (this.cursorS < lim) {
      const s = Math.floor(this.cursorS);
      if (!this.trail.isStraight(s)) { this.cursorS += 2; continue; }
      const n = this.trail.nodes[s], rv = this.river.evalAt(n.x, n.z);
      if (rv.dist < rv.halfW + 4.8) { this.cursorS += 4; continue; }

      const prog = clamp(s / WC.rampDist, 0, 1);
      const pool: HazardKind[] = s < 70 ? ['log', 'landslide']
        : s < 125 ? ['log', 'landslide', 'arch', 'hangTree']
        : ['log', 'landslide', 'arch', 'hangTree', 'pit'];
      const choices = pool.length > 1 ? pool.filter(k => k !== this.last) : pool;
      let kind = this.rng.pick(choices);
      const grade = Math.max(0, (this.trail.nodes[s - 1].y - this.trail.nodes[s + 1].y) * 0.5);

      if (kind === 'pit') {
        const side: -1 | 1 = this.rng.chance(0.5) ? -1 : 1;
        const px = n.x + Math.cos(n.yaw) * side * 0.95;
        const pz = n.z - Math.sin(n.yaw) * side * 0.95;
        const r = W.pitR + this.rng.range(-0.07, 0.07);
        const rvp = this.river.evalAt(px, pz);
        if (rvp.dist < rvp.halfW + r + 5.5) kind = this.last === 'log' ? 'arch' : 'log';
        else {
          const baseY = n.y - 0.04;
          this.addPit({ id: this.pits.length, s, x: px, z: pz, baseY, waterY: baseY - 0.22, r, side });
          this.addH({ id: this.list.length, kind: 'pit', s, x: px, z: pz, yaw: n.yaw, grade, side, r });
          this.last = 'pit';
          this.cursorS = s + lerp(WC.gapEasy, WC.gapHard, prog) + this.rng.range(0, 9);
          continue;
        }
      }

      this.addH({ id: this.list.length, kind, s, x: n.x, z: n.z, yaw: n.yaw, grade, side: 0, r: WILD_PROPS[kind].r });
      this.last = kind;
      this.cursorS = s + lerp(WC.gapEasy, WC.gapHard, prog) + this.rng.range(0, 9);
    }
  }

  inBox(x0: number, x1: number, z0: number, z1: number): Hazard[] {
    const out: Hazard[] = [];
    for (let bz = Math.floor(-Math.max(z0, z1) / BZ) - 1; bz <= Math.floor(-Math.min(z0, z1) / BZ) + 1; bz++) {
      const arr = this.buckets.get(bz);
      if (!arr) continue;
      for (const id of arr) {
        const h = this.list[id];
        if (h.x >= x0 && h.x < x1 && h.z >= z0 && h.z < z1) out.push(h);
      }
    }
    return out;
  }

  pitsInBox(x0: number, x1: number, z0: number, z1: number): WaterPit[] {
    const seen = new Set<number>(), out: WaterPit[] = [];
    for (let bz = Math.floor(-Math.max(z0, z1) / BZ) - 1; bz <= Math.floor(-Math.min(z0, z1) / BZ) + 1; bz++) {
      const arr = this.pitBuckets.get(bz);
      if (!arr) continue;
      for (const id of arr) {
        if (seen.has(id)) continue; seen.add(id);
        const p = this.pits[id];
        if (p.x >= x0 && p.x < x1 && p.z >= z0 && p.z < z1) out.push(p);
      }
    }
    return out;
  }

  nearestPit(wx: number, wz: number): { pit: WaterPit | null; dist: number } {
    if (wz > 6) return { pit: null, dist: 99 };
    const bz = Math.floor(-wz / BZ);
    let best: WaterPit | null = null, bestD = 99;
    for (let b = bz - 1; b <= bz + 1; b++) {
      const arr = this.pitBuckets.get(b);
      if (!arr) continue;
      for (const id of arr) {
        const p = this.pits[id], d = Math.hypot(wx - p.x, wz - p.z);
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    return { pit: best, dist: bestD };
  }

  pruneBehind(keepZ: number) {
    const limBz = Math.floor(-keepZ / BZ) - 2;
    for (const k of this.buckets.keys()) if (k < limBz) this.buckets.delete(k);
    for (const k of this.pitBuckets.keys()) if (k < limBz) this.pitBuckets.delete(k);
  }
}
