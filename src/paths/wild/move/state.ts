import { clamp, lerp, wrap } from '../../../core/math';
import { Run } from '../../../core/run';
import { W, WC } from '../config';
import type { WildField } from '../gen/field';
import type { WildChunks } from '../chunks';
import { FallCtrl, type FallKind } from './fall';

export type MoveMode = 'trail' | 'carve' | 'air' | 'slide';

export class WildMove {
  x = 0; y = W.startY; z = 0;
  yaw = 0; tgtYaw = 0; yawVel = 0;
  speed = WC.startSpd; vy = 0; grade = 0.5;
  mode: MoveMode = 'trail';
  inSw = false; onCliff = false; inWater = false;
  slipR = 0; shake = 0; dist = 0;
  pathS = 0; turnDir: -1 | 0 | 1 = 0;
  slideT = 0; hitWater = false; justHit = false;

  readonly fall = new FallCtrl();

  private ramp = 0;
  private maxYaw = WC.maxYaw;
  private lockS = -1;
  private graceT = 0;
  private manualT = 0;
  private missed = false;
  private dodgeX = 0; private dodgeT = 0;
  private jumpBuf = 0; private slideGrace = 0; private pendSlide = false;
  private slipX = 0; private slipZ = 0;
  private stumbleT = 0;

  constructor(private run: Run, private field: WildField) { this.reset(); }

  setField(f: WildField) { this.field = f; this.reset(); }

  reset() {
    this.x = this.z = 0; this.y = this.field.sample(0, 0).y;
    const y0 = this.field.trail.sampleAtS(4).yaw; this.yaw = this.tgtYaw = y0; this.yawVel = this.vy = this.slipR = this.shake = this.dist = this.pathS = this.ramp = 0;
    this.grade = this.field.sample(0, 0).slope;
    this.speed = WC.startSpd * 0.85; this.mode = 'trail';
    this.inSw = this.onCliff = this.inWater = this.hitWater = this.justHit = this.missed = this.pendSlide = false;
    this.turnDir = 0; this.slideT = this.graceT = this.manualT = this.dodgeX = this.dodgeT = this.jumpBuf = this.slideGrace = this.stumbleT = 0;
    this.lockS = -1; this.slipX = this.slipZ = 0; this.maxYaw = WC.maxYaw;
    this.fall.reset();
  }

  private damage(kind: FallKind, reason: string, px = 0, pz = 0, waterY = 0) {
    if (this.fall.active || this.run.dead) return;
    const res = this.run.hit(reason);
    if (res === 'ignored') return;
    if (res === 'dead') {
      this.turnDir = 0;
      this.fall.start(kind, reason, this.yaw, this.grade, this.speed, this.slipR, this.slideT > 0, px, pz, waterY);
      return;
    }
    this.justHit = true; this.hitWater = kind === 'pit';
    this.stumbleT = 1.4; this.graceT = this.manualT = 0; this.missed = false; this.shake = 0.62;
    this.speed = Math.max(WC.minSpd, this.speed * 0.52); this.ramp *= 0.3;
    const np = this.field.trail.nearest(this.x, this.z, this.pathS);
    if (kind === 'cliff' || kind === 'pit') {
      const a = this.field.trail.sampleAtS(np.s + 2.2);
      if (a.isSw) this.maxYaw = Math.max(this.maxYaw, WC.swYaw);
      this.x = a.x; this.z = a.z; this.y = this.field.heightOnly(a.x, a.z) + (kind === 'pit' ? 0.35 : 0.05);
      this.yaw = this.tgtYaw = clamp(a.yaw, -this.maxYaw, this.maxYaw); this.yawVel = 0;
      this.mode = kind === 'pit' ? 'air' : 'trail'; this.lockS = Math.max(this.lockS, np.s + 10);
      this.dodgeX = this.dodgeT = 0; this.turnDir = 0;
      if (kind === 'pit') this.vy = 3.2;
    } else if (kind === 'trip') { this.vy = Math.max(this.vy, 3); this.mode = 'air'; this.y += 0.22; }
    else if (kind === 'overhang') { this.slideT = Math.max(this.slideT, 0.55); this.slideGrace = 0.45; this.mode = 'slide'; }
    else { this.x += (np.x - this.x) * 0.55; this.z += (np.z - this.z) * 0.55; this.mode = 'trail'; }
  }

  turn(dir: -1 | 1) {
    if (this.fall.active || this.run.dead) return;
    const sy = -dir, np = this.field.trail.nearest(this.x, this.z, this.pathS);
    if (this.turnDir !== 0 && dir === -this.turnDir && np.s >= this.lockS) { this.damage('cliff', 'WRONG TURN OFF TRAIL'); return; }

    if (np.dist < W.trailHW + 5.5) {
      let best = 0, bestS = np.s + 6, sw = np.isSw;
      for (let ds = 2; ds <= 16; ds += 2) {
        const a = this.field.trail.sampleAtS(np.s + ds);
        if (a.isSw) sw = true;
        const dl = wrap(a.yaw - np.yaw) * sy;
        if (dl > best) { best = dl; bestS = np.s + ds; }
      }
      if (this.turnDir === dir || best > 0.4) {
        if (sw) this.maxYaw = Math.max(this.maxYaw, WC.swYaw);
        if (this.mode === 'carve') this.mode = 'trail';
        this.manualT = this.graceT = 0; this.missed = false; this.lockS = Math.max(this.lockS, bestS + 2.5);
        this.dodgeX = this.dodgeT = 0; this.turnDir = 0; return;
      }
    }

    const side = (np.x - this.x) * Math.cos(this.yaw) + (np.z - this.z) * -Math.sin(this.yaw);
    if (this.mode === 'carve' && ((side > 0.08 && dir > 0) || (side < -0.08 && dir < 0))) {
      this.mode = 'trail'; this.manualT = this.graceT = 0; this.missed = false; return;
    }

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const { pit, dist } = this.field.hazards.nearestPit(this.x + fx * 5.5, this.z + fz * 5.5);
    if (pit && dist < pit.r + 1.8 && Math.abs(this.dodgeX) < 0.5) {
      this.dodgeX = clamp(this.dodgeX + dir * 1.25, -1.45, 1.45); this.dodgeT = 1.35; return;
    }

    this.mode = 'carve'; this.manualT = 2.0; this.missed = false; this.dodgeX = this.dodgeT = 0; this.turnDir = 0;
    this.tgtYaw = np.yaw + clamp(wrap(this.yaw - np.yaw) + sy * Math.max(WC.swipeStep, 0.95), -1.35, 1.35);
  }

  jump() {
    if (this.fall.active || this.run.dead) return;
    if (this.mode === 'air') { this.jumpBuf = 0.22; return; }
    if (this.onCliff) return;
    this.slideT = this.jumpBuf = this.dodgeX = this.dodgeT = 0; this.pendSlide = false;
    this.vy = Math.max(2.9, Math.sqrt(2 * WC.grav * WC.jumpH) - Math.max(0, this.grade) * this.speed * 0.6);
    this.mode = 'air'; this.y += 0.1;
  }

  slide() {
    if (this.fall.active || this.run.dead) return;
    this.dodgeX = this.dodgeT = 0;
    if (this.mode === 'air') { this.vy = Math.min(this.vy, -11); this.pendSlide = true; return; }
    this.slideT = WC.slideT; this.slideGrace = 0.3; this.mode = 'slide';
  }

  step(dt: number, chunks: WildChunks) {
    this.justHit = this.hitWater = false;
    if (dt <= 0) return;
    if (this.fall.active) { if (!this.fall.done) this.fall.step(dt, this, this.field); return; }

    this.run.tick(dt);
    if (this.manualT > 0) this.manualT = Math.max(0, this.manualT - dt);
    if (this.stumbleT > 0) this.stumbleT = Math.max(0, this.stumbleT - dt);
    if (this.jumpBuf > 0) this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    if (this.slideT > 0) { this.slideT = Math.max(0, this.slideT - dt); this.slideGrace = 0.3; if (!this.slideT && this.mode === 'slide') this.mode = 'trail'; }
    else if (this.slideGrace > 0) this.slideGrace = Math.max(0, this.slideGrace - dt);
    this.shake *= Math.exp(-dt / 0.22);

    if (this.dodgeT > 0) { this.dodgeT = Math.max(0, this.dodgeT - dt); if (!this.dodgeT) this.dodgeX = 0; }
    else this.dodgeX *= Math.exp(-dt * 4);

    const np = this.field.trail.nearest(this.x, this.z, this.pathS);
    this.pathS = np.s; this.inSw = np.isSw && np.dist < W.trailHW + 4;
    this.maxYaw += ((this.inSw ? WC.swYaw : WC.maxYaw) - this.maxYaw) * Math.min(1, dt * 5);

    const locked = this.mode !== 'carve';
    if (!locked && this.manualT <= 0 && !this.missed && np.dist < W.trailHW + 0.8 && Math.abs(wrap(np.yaw - this.yaw)) < 0.55) {
      this.mode = 'trail'; this.graceT = 0;
    }

    // Scan upcoming turn
    if (this.run.invuln <= 0 && this.manualT <= 0 && np.s >= this.lockS && np.dist <= W.trailHW + 4.5) {
      let maxD = 0, near = 99;
      for (let ds = 1; ds <= (np.isSw ? 14 : 16); ds++) {
        const d = wrap(this.field.trail.sampleAtS(np.s + ds).yaw - this.yaw);
        if (Math.abs(d) > Math.abs(maxD)) { maxD = d; near = ds; }
      }
      if (Math.abs(maxD) > (np.isSw ? 0.44 : 0.5)) {
        this.turnDir = maxD > 0 ? -1 : 1;
        const err = Math.abs(wrap(np.yaw - this.yaw));
        if ((near <= 6 && err > 0.28) || err > 0.45 || np.dist > W.trailHW + 0.4) { this.mode = 'carve'; this.missed = true; }
      } else this.turnDir = 0;
    } else this.turnDir = 0;

    if (locked && !(this.turnDir !== 0 && np.s >= this.lockS)) {
      const g = this.field.trail.sampleAtS(np.s + (this.inSw ? 5.2 : 6.8));
      this.tgtYaw = clamp(Math.atan2(-(g.x + Math.cos(g.yaw) * this.dodgeX - this.x), -(g.z - Math.sin(g.yaw) * this.dodgeX - this.z)), -this.maxYaw, this.maxYaw);
    }

    const prevY = this.yaw, rate = !locked && this.manualT > 0 ? 9.5 : this.inSw ? WC.swTurnRate : WC.turnRate;
    const ny = this.yaw + wrap(this.tgtYaw - this.yaw) * (1 - Math.exp(-rate * dt));
    this.yaw = locked ? clamp(ny, -this.maxYaw, this.maxYaw) : ny;
    this.yawVel += (wrap(this.yaw - prevY) / Math.max(dt, 0.001) - this.yawVel) * (1 - Math.exp(-dt / 0.14));

    const gr = this.field.sample(this.x, this.z);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.grade = -((-gr.nx / Math.max(0.22, gr.ny)) * fx + (-gr.nz / Math.max(0.22, gr.ny)) * fz);
    this.onCliff = this.inSw || gr.slope > WC.cliffSlope || this.grade > WC.cliffGrade;

    this.inWater = this.mode !== 'air' && gr.riverD < gr.riverW;
    if (this.inWater) {
      const rv = this.field.river.sampleAtZ(this.z), inv = 1 / Math.hypot(1, rv.dx), str = 1.5 + rv.grade * 1.25;
      this.slipX += (rv.dx * inv * str - this.slipX) * Math.min(1, dt * 6);
      this.slipZ += (-inv * str - this.slipZ) * Math.min(1, dt * 6);
      this.slipR += ((rv.dx >= 0 ? -0.09 : 0.09) - this.slipR) * Math.min(1, dt * 5);
    } else {
      const k = Math.exp(-6.5 * dt); this.slipX *= k; this.slipZ *= k; this.slipR *= k;
    }

    const prog = clamp(this.ramp / WC.rampDist, 0, 1);
    const tgtS = this.inSw ? lerp(WC.swMinSpd, WC.swMaxSpd, prog)
      : clamp(lerp(WC.startSpd, WC.maxSpd, prog) * (1 + clamp((this.grade - 0.65) * 0.24, -0.08, 0.1) - (Math.abs(this.yaw) / WC.maxYaw) * 0.1), WC.minSpd, WC.hardSpd);
    this.speed += (tgtS - this.speed) * Math.min(1, dt * (this.inSw ? 2.4 : 1.6));

    let dx = (fx * this.speed + (!locked && this.mode !== 'air' ? gr.nx * WC.slipPull : 0) + this.slipX) * dt;
    let dz = (fz * this.speed + this.slipZ) * dt;
    if (locked && this.mode !== 'air' && Math.abs(this.dodgeX) < 0.05 && np.dist < 5.5) {
      const rx = Math.cos(np.yaw), rz = -Math.sin(np.yaw);
      const corr = -((this.x - np.x) * rx + (this.z - np.z) * rz) * Math.min(0.45, 3.2 * dt);
      dx += rx * corr; dz += rz * corr;
    }

    this.x += dx; this.z += dz;
    const stepL = Math.hypot(dx, dz); this.dist += stepL; this.ramp = Math.min(WC.rampDist, this.ramp + stepL);

    const nGr = this.field.sample(this.x, this.z), nNp = this.field.trail.nearest(this.x, this.z, this.pathS);
    if (this.mode === 'air') {
      this.vy -= WC.grav * dt; this.y += this.vy * dt;
      if (this.y <= nGr.y) {
        this.y = nGr.y; this.vy = 0; this.mode = 'trail';
        if (this.pendSlide) { this.pendSlide = false; this.slide(); }
        else if (this.jumpBuf > 0 && !this.onCliff) this.jump();
      }
    } else {
      const edge = Math.max(nGr.perpTrail, nNp.dist);
      if (this.run.invuln <= 0 && ((!locked && edge > W.trailHW + 0.35) || edge > W.trailHW + 2.1 || (this.manualT > 0 && this.manualT < 1.35 && !locked))) {
        this.graceT += dt; this.shake = Math.max(this.shake, 0.3);
        if (this.graceT > 0.18 || (this.manualT > 0 && this.manualT < 1.35 && !locked)) {
          this.damage('cliff', this.missed ? 'MISSED TURN — FELL OFF CLIFF' : 'FELL OFF CLIFF', nGr.nx, nGr.nz); return;
        }
      } else this.graceT = Math.max(0, this.graceT - dt * 2.5);
      this.y = nGr.y;
    }

    // Water pit check
    const { pit, dist: pd } = this.field.hazards.nearestPit(this.x, this.z);
    if (pit && this.mode !== 'air' && pd < pit.r * 0.88) {
      if (pd < pit.r * 0.5 && this.y < pit.baseY - 0.18) { this.damage('pit', 'FELL INTO WATER PIT', 0, 0, pit.waterY); return; }
      const inv = 1 / Math.max(0.05, pd);
      this.x += (this.x - pit.x) * inv * 0.16; this.z += (this.z - pit.z) * inv * 0.16;
      this.speed = Math.max(WC.minSpd, this.speed * 0.94); this.shake = Math.max(this.shake, 0.22);
    }

    // Colliders driven from WILD_PROPS
    for (const c of chunks.queryNear(this.x, this.z)) {
      const rx = this.x - c.x, rz = this.z - c.z, d = Math.hypot(rx, rz);
      if (c.act === 'slide') {
        if (d <= c.r * 0.65 && this.slideT <= 0.01 && this.slideGrace <= 0.01 && !this.pendSlide && this.stumbleT <= 0) {
          this.damage('overhang', 'HIT LOW OVERHANG'); return;
        }
        continue;
      }
      const hd = c.act === 'jump' ? c.r * 0.78 + 0.16 : c.r + 0.22;
      if (d > hd || this.y > c.y + c.h - 0.08) continue;
      if (c.act === 'jump') {
        if (this.stumbleT > 0) continue;
        if (this.mode === 'air' && (this.y > c.y + c.h * 0.32 || this.vy > 1.2)) {
          this.vy = Math.max(this.vy, 2.4); this.y = Math.max(this.y, c.y + c.h * 0.65); this.stumbleT = 0.45; continue;
        }
        this.damage('trip', c.kind === 'landslide' ? 'CAUGHT IN LANDSLIDE' : 'TRIPPED ON FALLEN TREE'); return;
      }
      const inv = 1 / Math.max(0.01, d), px = rx * inv, pz = rz * inv;
      if (-(px * fx + pz * fz) > 0.88 && this.stumbleT <= 0) { this.damage('impact', 'HIT ' + c.kind.toUpperCase(), px, pz); return; }
      this.x += px * (hd - d + 0.16); this.z += pz * (hd - d + 0.16);
      this.yaw = clamp(this.yaw + (px >= 0 ? -0.2 : 0.2), -this.maxYaw, this.maxYaw);
      this.tgtYaw = this.yaw; this.speed = Math.max(WC.swMinSpd, this.speed * 0.86); this.shake = 0.32; this.stumbleT = 0.4;
    }
  }
}
