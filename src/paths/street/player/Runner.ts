import * as THREE from 'three';
import { cfg } from '../config';
import { Level } from '../world/Level';
import type { SurfaceMat, Zone } from '../world/Builder';

/**
 * Smooth kinetic auto-runner with slow distance-based acceleration capped at `cfg.maxSpeed`.
 */
export class Runner {
  i = 0;
  u = 0;
  speed = cfg.speed;
  distance = 0;
  pos = new THREE.Vector3();
  heading = 0;
  vy = 0;
  air = false;
  airTime = 0;
  stairs = false;
  zone: Zone = 'street';
  surface: SurfaceMat = 'asphalt';
  danger = 0;
  leapTarget: THREE.Vector3 | null = null;
  landStrength = 0;
  launched = false;
  gaze = new THREE.Vector3();
  airAhead = Infinity;

  private baseSpeed = cfg.speed;
  private py = 0;
  private pAir = false;
  private started = false;

  constructor(private lv: Level) {
    this.pos.copy(lv.pts[0].p);
    this.py = this.pos.y;
    this.gaze.copy(lv.pts[0].p);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const lv = this.lv;
    const P = lv.pts;
    lv.update(this.i);

    // Slow, linear-smooth speed climb capped strictly at cfg.maxSpeed
    const progress = THREE.MathUtils.clamp(this.distance / cfg.rampDist, 0, 1);
    this.baseSpeed = THREE.MathUtils.lerp(cfg.speed, cfg.maxSpeed, progress);

    const segSp = P[this.i]?.sp ?? 1;
    const targetSpeed = Math.min(cfg.maxSpeed * 1.35, this.baseSpeed * segSp);
    const tau = P[this.i]?.air ? 0.14 : 0.24;
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-dt / tau));

    let s = this.speed * dt;
    this.distance += s;

    while (s > 0 && this.i < P.length - 1) {
      const L = P[this.i].p.distanceTo(P[this.i + 1].p);
      if (L < 1e-4) { this.i++; continue; }
      if (this.u + s < L) {
        this.u += s;
        s = 0;
      } else {
        s -= L - this.u;
        this.u = 0;
        this.i++;
      }
    }

    if (this.i < P.length - 1) {
      const A = P[this.i].p, B = P[this.i + 1].p;
      this.pos.lerpVectors(A, B, this.u / (A.distanceTo(B) || 1));
    } else {
      this.pos.copy(P[this.i].p);
    }

    const cur = P[this.i];
    this.air = cur.air;
    this.airTime = this.air ? this.airTime + dt : 0;
    this.stairs = cur.st;
    this.zone = cur.zone;
    this.surface = cur.mat;
    this.danger += (cur.danger - this.danger) * Math.min(1, 6 * dt);
    this.leapTarget = cur.leapTarget;

    this.vy = (this.pos.y - this.py) / dt;
    this.py = this.pos.y;
    this.landStrength = 0;
    this.launched = false;

    if (this.started) {
      if (this.pAir && !this.air) {
        this.landStrength = THREE.MathUtils.clamp(-this.vy / 5.0, 0.35, 1.4);
      }
      if (!this.pAir && this.air) {
        this.launched = true;
      }
    }
    this.started = true;
    this.pAir = this.air;

    let acc = 0, j = this.i;
    while (j < P.length - 1 && acc < cfg.lookAhead) {
      acc += P[j].p.distanceTo(P[j + 1].p);
      j++;
    }
    const dx = P[j].p.x - this.pos.x;
    const dz = P[j].p.z - this.pos.z;
    if (Math.hypot(dx, dz) > 0.2) this.heading = Math.atan2(dx, -dz);

    let ga = 0, k = this.i;
    while (k < P.length - 1 && ga < cfg.gazeAhead) {
      ga += P[k].p.distanceTo(P[k + 1].p);
      k++;
    }
    this.gaze.copy(P[k].p);

    this.airAhead = Infinity;
    if (!this.air && this.i < P.length - 1) {
      let d = P[this.i].p.distanceTo(P[this.i + 1].p) - this.u;
      for (let m = this.i + 1; m < P.length && d < cfg.anticipate; m++) {
        if (P[m].air) { this.airAhead = Math.max(0, d); break; }
        if (m < P.length - 1) d += P[m].p.distanceTo(P[m + 1].p);
      }
    }
  }
}
