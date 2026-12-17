import * as THREE from 'three';
import { cfg } from '../config';
import { queryNearestPath, samplePathAtArc, queryNearestPit } from '../world/MountainField';
import { type ChunkManager } from '../world/ChunkManager';
import { type PlayerPhysics } from './Physics';

const NORMAL_OFFSETS = [-0.50, -0.25, 0, 0.25, 0.50];
const CLIFF_OFFSETS  = [-0.18, 0, 0.18];

export class AutoRider {
  private smoothYaw = 0;

  computeYaw(p: PlayerPhysics, chunks: ChunkManager): number {
    const cur = queryNearestPath(p.x, p.z, p.pathS);

    const lookArc = cur.isSwitchback ? 4.4 : Math.max(6.0, p.speed * 0.85);
    const goal = samplePathAtArc(cur.s + lookArc);

    const maxYaw = cur.isSwitchback ? cfg.switchbackCarveRad : cfg.maxCarveRad;
    const goalYaw = THREE.MathUtils.clamp(
      Math.atan2(-(goal.x - p.x), -(goal.z - p.z)),
      -maxYaw,
      maxYaw,
    );

    const offsets = cur.isSwitchback ? CLIFF_OFFSETS : NORMAL_OFFSETS;
    const near = chunks.queryNear(p.x, p.z);
    let bestYaw = goalYaw;
    let bestScore = -1e9;

    for (const off of offsets) {
      const candYaw = THREE.MathUtils.clamp(goalYaw + off, -maxYaw, maxYaw);
      const fx = -Math.sin(candYaw);
      const fz = -Math.cos(candYaw);
      let score = -Math.abs(off) * (cur.isSwitchback ? 40 : 18);

      for (let d = 2.5; d <= 12.5; d += 2.5) {
        const sx = p.x + fx * d;
        const sz = p.z + fz * d;

        // Strongly steer around dodgeable Water Pits onto the dry side of the path!
        const { pit, dist: pitD } = queryNearestPit(sx, sz);
        if (pit && pitD < pit.radius + 1.05) {
          score -= (pit.radius + 1.05 - pitD) * 210;
        }

        for (const c of near) {
          if (c.kind === 'log' || c.kind === 'landslide' || c.kind === 'slideLow') continue;
          const dist = Math.hypot(sx - c.x, sz - c.z);
          const safeR = c.radius + 1.35;
          if (dist < safeR) {
            score -= (safeR - dist) * (c.kind === 'crag' ? 160 : 95);
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestYaw = candYaw;
      }
    }

    this.smoothYaw += (bestYaw - this.smoothYaw) * (cur.isSwitchback ? 0.45 : 0.32);

    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);

    // 1. Crawl/Slide under low overhangs
    if (!p.inAir && p.slideT < 0.15) {
      const slideLead = Math.max(2.4, p.speed * 0.38);
      for (const c of near) {
        if (c.kind !== 'slideLow') continue;
        const dx = c.x - p.x;
        const dz = c.z - p.z;
        const ahead = dx * fx + dz * fz;
        const side = Math.abs(dx * -fz + dz * fx);
        if (ahead > 0.6 && ahead < slideLead && side < c.radius + 0.55) {
          p.slide();
          return this.smoothYaw;
        }
      }
    }

    // 2. Jump over fallen trees, landslides & dips (shallow linear river is smoothly slipped/crossed)
    if (!p.inAir && !p.onCliff && !cur.isSwitchback) {
      const hopLead = Math.max(1.5, p.speed * 0.22);

      const aheadNode = samplePathAtArc(cur.s + hopLead);
      if (aheadNode.dip > 0.42 && cur.dist < 2.0) {
        p.jump();
        return this.smoothYaw;
      }

      for (const c of near) {
        if (c.kind !== 'log' && c.kind !== 'landslide' && c.kind !== 'boulder') continue;
        const dx = c.x - p.x;
        const dz = c.z - p.z;
        const ahead = dx * fx + dz * fz;
        const side = Math.abs(dx * -fz + dz * fx);
        if (ahead > 0.6 && ahead < hopLead + 0.85 && side < c.radius + 0.45 && c.height < 0.78) {
          p.jump();
          break;
        }
      }
    }

    return this.smoothYaw;
  }
}
