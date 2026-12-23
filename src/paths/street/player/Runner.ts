import * as THREE from 'three';
import { cfg } from '../config';
import { Level } from '../world/Level';
import type { SurfaceMat, Zone } from '../world/Builder';

const wrapAngle = (a: number) =>
  ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
const smooth01 = (v: number) => {
  const t = THREE.MathUtils.clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};

const OPEN_ZONES = new Set<Zone>(['leap', 'fire', 'bridge', 'construction', 'cloudwall', 'canal']);

export interface UpcomingTurn {
  dir: -1 | 1;
  dist: number;
  idx: number;
}

interface CornerInfo {
  startIdx: number;
  endIdx: number;
  dir: -1 | 1;
  entryHeading: number;
  exitHeading: number;
  state: 'pending' | 'confirmed' | 'missed';
}

type FailMode = 'none' | 'turn' | 'wrongTurn' | 'jump';

export class Runner {
  i = 0;
  u = 0;
  speed = cfg.speed;
  distance = 0;
  pos = new THREE.Vector3();
  groundY = 0;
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

  // Full manual movement state
  manualMode = false;
  manualAir = false;
  manualJumpY = 0;
  manualJumpVy = 0;
  manualLaunched = false;
  manualLandStrength = 0;
  slideT = 0;
  slideAmt = 0;
  slideSide = 1;
  turnBank = 0;
  isFailing = false;
  offCourseEvent: { reason: string; isFall: boolean } | null = null;

  private pathPos = new THREE.Vector3();
  private pathHeading = 0;
  private baseSpeed = cfg.speed;
  private py = 0;
  private pAir = false;
  private started = false;

  private pendingSlide = false;
  private jumpBufferT = 0;
  private jumpAllowT = 0; private steerT = 0; private coyoteJumpT = 0;

  // Pre-scanned corner registry (exact arcTurn start/end indices, zero pre-turning)
  private corners: CornerInfo[] = [];
  private scannedTo = 0;

  // Committed straightaway steering (no auto-snap-back unless player swipes back)
  private lateralOffset = 0;
  private steerDir: -1 | 0 | 1 = 0;
  private steerYaw = 0;
  private targetSteerYaw = 0;

  // Active off-edge / missed-turn / missed-jump failure physics
  private failMode: FailMode = 'none';
  private failT = 0;
  private failPos = new THREE.Vector3();
  private failHeading = 0;
  private failVy = 0;
  private failedCorner: CornerInfo | null = null;
  private failedJumpEndIdx = -1;

  constructor(private lv: Level) {
    this.pathPos.copy(lv.pts[0].p);
    this.pos.copy(this.pathPos);
    this.groundY = this.pathPos.y;
    this.py = this.pos.y;
    this.gaze.copy(lv.pts[0].p);
    this.scanCorners();
    const h0 = this.segHeading(0) ?? 0;
    this.pathHeading = h0;
    this.heading = h0;
  }

  private segHeading(idx: number): number | null {
    const P = this.lv.pts;
    if (idx < 0 || idx >= P.length - 1) return null;
    const dx = P[idx + 1].p.x - P[idx].p.x;
    const dz = P[idx + 1].p.z - P[idx].p.z;
    if (Math.hypot(dx, dz) < 0.04) return null;
    return Math.atan2(dx, -dz);
  }

  private scanCorners(): void {
    const P = this.lv.pts;
    if (P.length < 4) return;
    let k = Math.max(1, this.scannedTo);
    let prevH = this.segHeading(k - 1);

    while (k < P.length - 2) {
      const h = this.segHeading(k);
      if (h === null) { k++; continue; }
      if (prevH === null) { prevH = h; k++; continue; }

      const d0 = wrapAngle(h - prevH);
      if (Math.abs(d0) > 0.055) {
        const startIdx = k;
        const entryHeading = prevH;
        let total = d0;
        let lastH = h;
        let endIdx = k + 1;
        let m = k + 1;

        while (m < P.length - 2) {
          const hm = this.segHeading(m);
          if (hm === null) { m++; continue; }
          const dm = wrapAngle(hm - lastH);
          const sameSign = dm === 0 || (dm * total > 0);
          if (Math.abs(dm) > 0.04 && sameSign) {
            total += dm;
            lastH = hm;
            endIdx = m + 1;
            m++;
            if (Math.abs(total) >= 1.48) {
              const nh = this.segHeading(m);
              if (nh !== null && Math.abs(wrapAngle(nh - lastH)) < 0.04) break;
            }
          } else {
            break;
          }
        }

        if (Math.abs(total) > 0.95) {
          const dir: -1 | 1 = total > 0 ? 1 : -1;
          const exitHeading = wrapAngle(entryHeading + dir * (Math.PI / 2));
          this.corners.push({
            startIdx,
            endIdx: Math.min(endIdx, P.length - 1),
            dir,
            entryHeading,
            exitHeading,
            state: 'pending',
          });
          k = Math.max(endIdx, k + 1);
          prevH = this.segHeading(k - 1) ?? exitHeading;
          continue;
        }
      }

      prevH = h;
      k++;
    }
    this.scannedTo = Math.max(this.scannedTo, k);
  }

  private distToIndex(targetIdx: number): number {
    const P = this.lv.pts;
    if (targetIdx <= this.i) return 0;
    let d = -this.u;
    const lim = Math.min(targetIdx, P.length - 1);
    for (let k = this.i; k < lim; k++) {
      d += P[k].p.distanceTo(P[k + 1].p);
    }
    return Math.max(0, d);
  }

  private nextPendingCorner(): CornerInfo | null {
    for (let c = 0; c < this.corners.length; c++) {
      const cn = this.corners[c];
      if (cn.state === 'pending' && cn.endIdx > this.i) return cn;
    }
    return null;
  }

  findUpcomingTurn(maxDist = 11.5): UpcomingTurn | null {
    const cn = this.nextPendingCorner();
    if (!cn) return null;
    const dist = this.distToIndex(cn.startIdx);
    if (dist > maxDist) return null;
    return { dir: cn.dir, dist, idx: cn.startIdx };
  }

  triggerJump(): void {
    this.jumpAllowT = 1.15;
    if (this.failMode === 'jump' && this.failT < 0.24) {
      this.failMode = 'none'; this.isFailing = false; this.failT = 0;
      this.launched = true; this.manualAir = false; this.jumpAllowT = 0;
      return;
    }
    if (this.failMode !== 'none') return;
    if (this.air || this.manualAir) {
      this.jumpBufferT = 0.28;
      return;
    }
    this.execManualJump();
  }

  private execManualJump(): void {
    this.slideT = 0;
    this.slideAmt = 0;
    this.pendingSlide = false;
    this.jumpBufferT = 0;
    this.manualAir = true;
    this.manualJumpVy = 7.4;
    this.manualJumpY = 0.04;
    this.manualLaunched = true;
  }

  triggerSlide(): void {
    if (this.failMode !== 'none') return;
    if (this.manualAir) {
      this.manualJumpVy = Math.min(this.manualJumpVy, -13.5);
      this.pendingSlide = true;
      return;
    }
    if (this.air) {
      this.pendingSlide = true;
      return;
    }
    this.slideT = 0.72;
    this.slideSide = -this.slideSide;
  }

  triggerTurn(dir: -1 | 1): void {
    if (this.failMode === 'jump' || this.failMode === 'wrongTurn') return;

    // 1. Split-second save if the player just missed a corner and swipes the right way immediately
    if (this.failMode === 'turn' && this.failedCorner && this.failT < 0.32 && dir === this.failedCorner.dir) {
      this.failedCorner.state = 'confirmed';
      this.failedCorner = null;
      this.failMode = 'none';
      this.isFailing = false;
      this.failT = 0;
      this.steerDir = 0;
      this.targetSteerYaw = 0;
      this.lateralOffset *= 0.25;
      this.turnBank = dir * 0.16;
      return;
    }
    if (this.failMode !== 'none') return;

    // 2. Approaching a real 90-degree corner
    const cn = this.nextPendingCorner();
    if (cn) {
      const dist = this.distToIndex(cn.startIdx);
      if (dist <= 13.5) {
        if (dir === cn.dir) {
          cn.state = 'confirmed';
          if (this.lv.pts[cn.startIdx]?.zone === 'fire') {
            const nxt = this.corners.find(x => x.state === 'pending' && x.startIdx > cn.endIdx && x.dir === cn.dir);
            if (nxt && this.lv.pts[nxt.startIdx]?.zone === 'fire') {
              let gap = 0;
              for (let k = cn.endIdx; k < nxt.startIdx && k < this.lv.pts.length - 1; k++) gap += this.lv.pts[k].p.distanceTo(this.lv.pts[k + 1].p);
              if (gap < 5.5) nxt.state = 'confirmed';
            }
          }
          this.steerDir = 0;
          this.targetSteerYaw = 0;
          this.turnBank = dir * 0.14;
          return;
        }
        // Swiped the WRONG direction at a corner -> veer off immediately
        cn.state = 'missed';
        this.failedCorner = cn;
        this.failMode = 'wrongTurn';
        this.isFailing = true;
        this.failT = 0;
        this.failPos.copy(this.pos);
        this.failHeading = wrapAngle(cn.entryHeading + dir * 0.85);
        this.failVy = 0;
        this.turnBank = dir * 0.20;
        return;
      }
    }

    // 3. On a straightaway: if currently veering off to one side, swipe opposite to straighten back onto the path
    if (this.steerDir === -dir || (this.lateralOffset > 0.18 && dir < 0) || (this.lateralOffset < -0.18 && dir > 0)) {
      this.steerDir = 0;
      this.targetSteerYaw = 0;
      this.turnBank = dir * 0.08;
      return;
    }

    // 4. Straightaway manual steer: stays committed in this direction until you swipe back or run off the edge
    this.steerDir = dir;
    this.steerT = 0.34;
    this.targetSteerYaw = dir * 0.26;
    this.turnBank = dir * 0.10;
  }

  hasJumpAllowance(): boolean {
    return this.manualAir || this.jumpAllowT > 0;
  }

  consumeJumpAllowance(): void {
    this.jumpAllowT = 0;
  }

  recoverAfterHit(): void {
    const P = this.lv.pts;
    let targetIdx = this.i;

    if (this.failedCorner) {
      this.failedCorner.state = 'confirmed';
      targetIdx = Math.min(this.failedCorner.endIdx, P.length - 1);
      this.failedCorner = null;
    } else if (this.failedJumpEndIdx > this.i) {
      targetIdx = Math.min(this.failedJumpEndIdx, P.length - 1);
      this.failedJumpEndIdx = -1;
    }

    this.i = targetIdx;
    this.u = 0;
    this.pathPos.copy(P[this.i].p);
    this.groundY = this.pathPos.y;
    this.pos.copy(this.pathPos);
    this.py = this.pos.y;

    const h = this.segHeading(this.i) ?? this.pathHeading;
    this.pathHeading = h;
    this.heading = h;

    this.air = false;
    this.pAir = false;
    this.manualAir = false;
    this.manualJumpY = 0;
    this.manualJumpVy = 0;
    this.lateralOffset = 0;
    this.steerDir = 0;
    this.steerYaw = 0;
    this.targetSteerYaw = 0;
    this.failMode = 'none';
    this.isFailing = false;
    this.failT = 0;
    this.offCourseEvent = null;

    // Clear any stale corner right at the recovery spot
    for (const cn of this.corners) {
      if (cn.state === 'pending' && cn.startIdx <= this.i + 1) cn.state = 'confirmed';
    }
  }

  private isCornerOverlap(fromIdx: number, rangeM = 8.0): boolean {
    const P = this.lv.pts;
    for (let c = 0; c < this.corners.length; c++) {
      const cn = this.corners[c];
      if (fromIdx >= cn.startIdx && fromIdx <= cn.endIdx) return true;
      const a = fromIdx < cn.startIdx ? fromIdx : cn.endIdx;
      const b = fromIdx < cn.startIdx ? cn.startIdx : fromIdx;
      if (b - a > 36) continue;
      let d = 0;
      for (let k = a; k < b && k < P.length - 1; k++) {
        d += P[k].p.distanceTo(P[k + 1].p);
        if (d > rangeM) break;
      }
      if (d <= rangeM) return true;
    }
    return false;
  }

  private findJumpEnd(fromIdx: number): number {
    const P = this.lv.pts;
    let k = fromIdx;
    while (k < P.length - 1 && P[k].air) k++;
    return Math.min(k, P.length - 1);
  }

  update(dt: number): void {
    this.manualLaunched = false;
    this.manualLandStrength = 0;
    this.landStrength = 0;
    this.launched = false;

    if (dt <= 0) return;
    const lv = this.lv;
    const P = lv.pts;
    lv.update(this.i);
    this.scanCorners();

    // ---- Active failure physics (running straight off a missed turn, wrong turn, or missed jump) ----
    if (this.manualMode && this.failMode !== 'none') {
      this.isFailing = true;
      this.failT += dt;

      const stepSpeed = Math.max(2.6, this.speed);
      this.failPos.x += Math.sin(this.failHeading) * stepSpeed * dt;
      this.failPos.z += -Math.cos(this.failHeading) * stepSpeed * dt;

      const dropGravity = this.failMode === 'jump' || (OPEN_ZONES.has(this.zone) && this.failT > 0.08);
      if (dropGravity) {
        this.failVy -= 18.5 * dt;
        this.failPos.y += this.failVy * dt;
      }

      this.heading = this.failHeading;
      this.groundY = this.failPos.y;
      this.pos.copy(this.failPos);
      this.vy = (this.pos.y - this.py) / dt;
      this.py = this.pos.y;
      this.gaze.set(
        this.pos.x + Math.sin(this.heading) * cfg.gazeAhead,
        this.pos.y - (dropGravity ? 2.2 : 0),
        this.pos.z - Math.cos(this.heading) * cfg.gazeAhead,
      );

      const dur = this.failMode === 'wrongTurn' ? 0.30 : this.failMode === 'jump' ? 0.36 : 0.40;
      if (this.failT >= dur && !this.offCourseEvent) {
        const reason =
          this.failMode === 'wrongTurn' ? 'turned the wrong way'
            : this.failMode === 'jump' ? 'missed the rooftop leap'
            : 'missed the turn';
        this.offCourseEvent = { reason, isFall: true };
      }
      return;
    }

    this.isFailing = false;

    const progress = THREE.MathUtils.clamp(this.distance / cfg.rampDist, 0, 1);
    this.baseSpeed = THREE.MathUtils.lerp(cfg.speed, cfg.maxSpeed, progress);

    const segSp = P[this.i]?.sp ?? 1;
    const slideBoost = this.slideT > 0 ? 1.12 : 1.0;
    const targetSpeed = Math.min(cfg.maxSpeed * 1.35, this.baseSpeed * segSp * slideBoost);
    const tau = P[this.i]?.air ? 0.14 : 0.24;
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-dt / tau));

    let s = this.speed * dt;
    this.distance += s;

    const pendingBeforeStep = this.manualMode ? this.nextPendingCorner() : null;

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

    // ---- Check if player ran past an unconfirmed 90-degree corner without turning ----
    if (this.manualMode && pendingBeforeStep && this.i >= pendingBeforeStep.startIdx) {
      pendingBeforeStep.state = 'missed';
      this.failedCorner = pendingBeforeStep;
      this.failMode = 'turn';
      this.isFailing = true;
      this.failT = 0;
      this.failPos.copy(this.pos);
      this.failHeading = pendingBeforeStep.entryHeading;
      this.failVy = 0;
      return;
    }

    if (this.i < P.length - 1) {
      const A = P[this.i].p, B = P[this.i + 1].p;
      this.pathPos.lerpVectors(A, B, this.u / (A.distanceTo(B) || 1));
    } else {
      this.pathPos.copy(P[this.i].p);
    }

    const cur = P[this.i];

    // ---- Check if player entered a gap/barrier/window leap WITHOUT swiping up ----
    if (this.manualMode && this.started && !this.pAir && cur.air) {
      if (this.hasJumpAllowance() || cur.zone === 'fire' || this.isCornerOverlap(this.i, 8.0)) {
        this.consumeJumpAllowance();
        this.launched = true;
      } else {
        this.failedJumpEndIdx = this.findJumpEnd(this.i);
        this.failMode = 'jump';
        this.isFailing = true;
        this.failT = 0;
        this.failPos.copy(this.pos);
        this.failHeading = this.heading;
        this.failVy = -1.2;
        return;
      }
    } else if (this.started && !this.pAir && cur.air) {
      this.launched = true;
    }

    this.air = cur.air;
    this.airTime = this.air ? this.airTime + dt : 0;
    this.stairs = cur.st;
    this.zone = cur.zone;
    this.surface = cur.mat;
    this.danger += (cur.danger - this.danger) * Math.min(1, 6 * dt);
    this.leapTarget = cur.leapTarget;

    if (this.started && this.pAir && !this.air) {
      this.landStrength = THREE.MathUtils.clamp(-this.vy / 5.0, 0.35, 1.4);
      if (this.pendingSlide) {
        this.pendingSlide = false;
        this.slideT = 0.72;
        this.slideSide = -this.slideSide;
      }
    }
    this.started = true;
    this.pAir = this.air;

    // ---- Manual ground jump physics (works anywhere on streets, stairs & rooftops) ----
    if (this.jumpBufferT > 0) this.jumpBufferT = Math.max(0, this.jumpBufferT - dt);
    if (this.jumpAllowT > 0) this.jumpAllowT = Math.max(0, this.jumpAllowT - dt);
    if (this.steerT > 0) { this.steerT = Math.max(0, this.steerT - dt); if (this.steerT === 0) { this.steerDir = 0; this.targetSteerYaw = 0; } }
    if (this.air) {
      this.manualJumpY *= Math.exp(-dt * 4.2);
      this.manualAir = false;
      this.manualJumpVy = 0;
    } else if (this.manualAir) {
      this.manualJumpVy -= 18.5 * dt;
      this.manualJumpY += this.manualJumpVy * dt;
      if (this.manualJumpY <= 0) {
        this.manualJumpY = 0;
        this.manualLandStrength = THREE.MathUtils.clamp(-this.manualJumpVy / 7.2, 0.35, 1.15);
        this.manualJumpVy = 0;
        this.manualAir = false;
        if (this.pendingSlide) {
          this.pendingSlide = false;
          this.slideT = 0.72;
          this.slideSide = -this.slideSide;
        } else if (this.jumpBufferT > 0) {
          this.execManualJump();
        }
      }
    }

    // ---- Manual slide timer ----
    if (this.slideT > 0) {
      this.slideT = Math.max(0, this.slideT - dt);
      const u = 1 - this.slideT / 0.72;
      this.slideAmt = smooth01(u / 0.14) * (1 - smooth01((u - 0.72) / 0.28));
    } else {
      this.slideAmt = 0;
    }

    // ---- Clamp spline lookAhead BEFORE any unconfirmed corner so camera NEVER auto-turns ----
    const nextPending = this.manualMode ? this.nextPendingCorner() : null;
    const upcomingAny = this.corners.find(c => c.endIdx > this.i && c.startIdx > this.i && this.distToIndex(c.startIdx) > 4.2);
    const maxLookIdx = nextPending ? nextPending.startIdx : upcomingAny ? upcomingAny.startIdx : (P.length - 1);

    let acc = 0, j = this.i;
    while (j < maxLookIdx && acc < cfg.lookAhead) {
      acc += P[j].p.distanceTo(P[j + 1].p);
      j++;
    }
    if (nextPending && this.i < nextPending.startIdx && this.distToIndex(nextPending.startIdx) < cfg.lookAhead + 1.5) {
      this.pathHeading = nextPending.entryHeading;
    } else {
      const dx = P[j].p.x - this.pathPos.x;
      const dz = P[j].p.z - this.pathPos.z;
      if (Math.hypot(dx, dz) > 0.2) this.pathHeading = Math.atan2(dx, -dz);
    }

    // ---- Committed straightaway manual steering (no snap-back unless player swipes opposite) ----
    this.turnBank *= Math.exp(-dt * 7.5);
    if (this.manualMode) {
      if (this.steerDir !== 0) {
        const latSpeed = Math.max(2.6, this.speed * 0.92);
        this.lateralOffset += this.steerDir * latSpeed * dt;
        const limit = this.zone === 'parking' || this.zone === 'atrium' ? 2.4 : 1.25;
        if (Math.abs(this.lateralOffset) >= limit) {
          this.offCourseEvent = {
            reason: OPEN_ZONES.has(this.zone) ? 'veered off the rooftop' : 'slammed into the wall',
            isFall: OPEN_ZONES.has(this.zone),
          };
        }
      } else {
        this.lateralOffset *= Math.exp(-dt * 5.2);
        this.targetSteerYaw = 0;
      }
      this.steerYaw += (this.targetSteerYaw - this.steerYaw) * Math.min(1, dt * 11);
      this.heading = wrapAngle(this.pathHeading + this.steerYaw);
    } else {
      this.heading = this.pathHeading;
    }

    const rx = Math.cos(this.pathHeading);
    const rz = Math.sin(this.pathHeading);
    this.groundY = this.pathPos.y;
    this.pos.set(
      this.pathPos.x + rx * this.lateralOffset,
      this.groundY + this.manualJumpY,
      this.pathPos.z + rz * this.lateralOffset,
    );

    this.vy = (this.pos.y - this.py) / dt;
    this.py = this.pos.y;

    // ---- Gaze target (never peeks around an unconfirmed corner!) ----
    if (Math.abs(this.steerYaw) > 0.10 || (nextPending && this.distToIndex(nextPending.startIdx) < cfg.gazeAhead + 1.5)) {
      this.gaze.set(
        this.pos.x + Math.sin(this.heading) * cfg.gazeAhead,
        this.groundY,
        this.pos.z - Math.cos(this.heading) * cfg.gazeAhead,
      );
    } else {
      let ga = 0, k = this.i;
      while (k < maxLookIdx && ga < cfg.gazeAhead) {
        ga += P[k].p.distanceTo(P[k + 1].p);
        k++;
      }
      this.gaze.copy(P[k].p);
    }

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
