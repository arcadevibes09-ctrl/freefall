import * as THREE from 'three';
import { cfg, WORLD } from '../config';
import {
  sampleMountain,
  queryNearestPath,
  samplePathAtArc,
  sampleRiverAtZ,
  queryNearestPit,
} from '../world/MountainField';
import { type ChunkManager } from '../world/ChunkManager';

export type DeathKind = 'none' | 'cliff' | 'pit' | 'trip' | 'overhang' | 'impact';

export interface DeathCameraView {
  active: boolean;
  kind: DeathKind;
  eyeH: number;
  pitch: number;
  yaw: number;
  roll: number;
  submergedAmt: number;
  fadeAmt: number;
}

const MAX_LIVES = 3;
const wrapAngle = (a: number) =>
  ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;

export class PlayerPhysics {
  x = 0;
  y = 820;
  z = 0;
  yaw = 0;
  targetYaw = 0;
  yawVel = 0;
  speed = cfg.startSpeed;
  vy = 0;
  grade = 0.5;
  inAir = false;
  onCliff = false;
  inSwitchback = false;
  inWater = false;
  slipRoll = 0;
  pathS = 0;
  turnDeg = 0;
  slideT = 0;
  pendingSlide = false;
  bounceShake = 0;
  distance = 0;
  slope = cfg.mountainGrade;
  offTrail = false;

  // 3-heart survival & speed-drop recovery state
  lives = MAX_LIVES;
  readonly maxLives = MAX_LIVES;
  justHit = false;
  lastHitWater = false;
  private rampDistProgress = 0;
  private invulnT = 0;

  dying = false;
  dead = false;
  deadReason = '';
  deathKind: DeathKind = 'none';
  deathT = 0;

  upcomingTurnDir: -1 | 0 | 1 = 0;
  upcomingTurnDeg = 0;

  private jumpBufferT = 0;
  private slideGraceT = 0;
  private stumbleGraceT = 0;
  private cliffGraceT = 0;
  private manualSteerLockT = 0;
  private missedTurnT = 0;

  private currentMaxYaw = cfg.maxCarveRad;
  private pathLocked = true;
  private confirmedUntilS = -1;
  private dodgeOffset = 0;
  private dodgeTimer = 0;
  private recenterBoostT = 0;
  private slipDriftX = 0;
  private slipDriftZ = 0;

  private deathVx = 0;
  private deathVy = 0;
  private deathVz = 0;
  private deathEyeH = cfg.eye;
  private deathPitch = -0.35;
  private deathYaw = 0;
  private deathRoll = 0;
  private deathPitchVel = 0;
  private deathRollVel = 0;
  private deathYawVel = 0;
  private deathBounces = 0;
  private pitWaterY = 0;

  reset() {
    this.x = 0;
    this.z = 0;
    const s = sampleMountain(0, 0);
    this.y = s.y;
    this.yaw = 0;
    this.targetYaw = 0;
    this.yawVel = 0;
    this.speed = cfg.startSpeed * 0.85;
    this.vy = 0;
    this.grade = s.slope;
    this.inAir = false;
    this.onCliff = false;
    this.inSwitchback = false;
    this.inWater = false;
    this.slipRoll = 0;
    this.pathS = 0;
    this.turnDeg = 0;
    this.slideT = 0;
    this.pendingSlide = false;
    this.jumpBufferT = 0;
    this.slideGraceT = 0;
    this.stumbleGraceT = 0;
    this.cliffGraceT = 0;
    this.manualSteerLockT = 0;
    this.missedTurnT = 0;
    this.bounceShake = 0;
    this.distance = 0;
    this.slope = s.slope;
    this.offTrail = false;

    this.lives = MAX_LIVES;
    this.justHit = false;
    this.lastHitWater = false;
    this.rampDistProgress = 0;
    this.invulnT = 0;

    this.dying = false;
    this.dead = false;
    this.deadReason = '';
    this.deathKind = 'none';
    this.deathT = 0;

    this.upcomingTurnDir = 0;
    this.upcomingTurnDeg = 0;
    this.currentMaxYaw = cfg.maxCarveRad;
    this.pathLocked = true;
    this.confirmedUntilS = -1;
    this.dodgeOffset = 0;
    this.dodgeTimer = 0;
    this.recenterBoostT = 0;
    this.slipDriftX = 0;
    this.slipDriftZ = 0;
    this.deathEyeH = cfg.eye;
  }

  getDeathView(): DeathCameraView {
    if (!this.dying && !this.dead) {
      return { active: false, kind: 'none', eyeH: cfg.eye, pitch: 0, yaw: 0, roll: 0, submergedAmt: 0, fadeAmt: 0 };
    }
    const submergedAmt = this.deathKind === 'pit'
      ? THREE.MathUtils.clamp((this.pitWaterY - (this.y + this.deathEyeH)) * 1.4, 0, 1)
      : 0;
    const fadeAmt = THREE.MathUtils.clamp((this.deathT - 0.85) / 0.85, 0, 0.58);
    return {
      active: true,
      kind: this.deathKind,
      eyeH: this.deathEyeH,
      pitch: this.deathPitch,
      yaw: this.deathYaw,
      roll: this.deathRoll,
      submergedAmt,
      fadeAmt,
    };
  }

  private handleHazardHit(kind: DeathKind, reason: string, pushX = 0, pushZ = 0, waterY = 0) {
    if (this.dying || this.dead || this.invulnT > 0) return;

    this.lives--;
    if (this.lives <= 0) {
      this.lives = 0;
      this.triggerDeath(kind, reason, pushX, pushZ, waterY);
      return;
    }

    this.justHit = true;
    this.lastHitWater = kind === 'pit';
    this.invulnT = 1.85;
    this.stumbleGraceT = 1.4;
    this.cliffGraceT = 0;
    this.manualSteerLockT = 0;
    this.missedTurnT = 0;
    this.bounceShake = 0.62;

    this.speed = Math.max(cfg.minSpeed, this.speed * 0.52);
    this.rampDistProgress = Math.max(0, this.rampDistProgress * 0.30);

    const np = queryNearestPath(this.x, this.z, this.pathS);
    if (kind === 'cliff' || kind === 'pit') {
      const ahead = samplePathAtArc(np.s + 2.2);
      if (ahead.isSwitchback) {
        this.currentMaxYaw = Math.max(this.currentMaxYaw, cfg.switchbackCarveRad);
      }
      this.x = ahead.x;
      this.z = ahead.z;
      this.y = sampleMountain(this.x, this.z).y + (kind === 'pit' ? 0.35 : 0.05);
      this.targetYaw = THREE.MathUtils.clamp(ahead.yaw, -this.currentMaxYaw, this.currentMaxYaw);
      this.yaw = this.targetYaw;
      this.yawVel = 0;
      this.pathLocked = true;
      this.confirmedUntilS = Math.max(this.confirmedUntilS, np.s + 10);
      this.recenterBoostT = 1.6;
      this.dodgeOffset = 0;
      this.dodgeTimer = 0;
      this.upcomingTurnDir = 0;
      if (kind === 'pit') {
        this.vy = 3.2;
        this.inAir = true;
      }
    } else if (kind === 'trip') {
      this.vy = Math.max(this.vy, 3.0);
      this.inAir = true;
      this.y += 0.22;
    } else if (kind === 'overhang') {
      this.slideT = Math.max(this.slideT, 0.55);
      this.slideGraceT = 0.45;
    } else {
      this.x += (np.x - this.x) * 0.55;
      this.z += (np.z - this.z) * 0.55;
      this.pathLocked = true;
      this.recenterBoostT = 1.4;
    }
  }

  private triggerDeath(kind: DeathKind, reason: string, pushX = 0, pushZ = 0, waterY = 0) {
    if (this.dying || this.dead) return;
    this.dying = true;
    this.deathKind = kind;
    this.deadReason = reason;
    this.deathT = 0;
    this.deathBounces = 0;
    this.pitWaterY = waterY;
    this.upcomingTurnDir = 0;

    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const sideSign = Math.random() < 0.5 ? -1 : 1;

    this.deathEyeH = this.slideT > 0 ? cfg.eye - cfg.tuckDrop : cfg.eye;
    this.deathYaw = this.yaw;
    this.deathPitch = -Math.atan(Math.max(0.24, this.grade)) * 0.72;
    this.deathRoll = this.slipRoll;

    if (kind === 'cliff') {
      this.deathVx = fx * this.speed * 0.85 + pushX * 2.5;
      this.deathVz = fz * this.speed * 0.85 + pushZ * 2.5;
      this.deathVy = -1.2;
      this.deathPitchVel = -2.4;
      this.deathRollVel = sideSign * 2.8;
      this.deathYawVel = sideSign * 1.1;
    } else if (kind === 'pit') {
      this.deathVx = fx * this.speed * 0.25;
      this.deathVz = fz * this.speed * 0.25;
      this.deathVy = -3.2;
      this.deathPitchVel = -1.6;
      this.deathRollVel = sideSign * 1.4;
      this.deathYawVel = sideSign * 0.5;
    } else if (kind === 'trip') {
      this.deathVx = fx * this.speed * 0.78;
      this.deathVz = fz * this.speed * 0.78;
      this.deathVy = 1.6;
      this.deathPitchVel = -4.2;
      this.deathRollVel = sideSign * 2.6;
      this.deathYawVel = sideSign * 0.7;
    } else if (kind === 'overhang') {
      this.deathVx = -fx * 2.6;
      this.deathVz = -fz * 2.6;
      this.deathVy = 0.6;
      this.deathPitchVel = 3.9;
      this.deathRollVel = sideSign * 2.1;
      this.deathYawVel = sideSign * 0.6;
    } else {
      this.deathVx = pushX * 3.2 - fx * 1.4;
      this.deathVz = pushZ * 3.2 - fz * 1.4;
      this.deathVy = 1.1;
      this.deathPitchVel = 1.8;
      this.deathRollVel = sideSign * 3.2;
      this.deathYawVel = sideSign * 1.4;
    }
  }

  private stepDeath(dt: number) {
    this.deathT += dt;

    if (this.deathKind === 'pit') {
      const inPool = (this.y + this.deathEyeH) < this.pitWaterY;
      const grav = inPool ? 3.8 : 22.0;
      this.deathVy -= grav * dt;
      if (inPool) {
        this.deathVx *= Math.exp(-4.5 * dt);
        this.deathVz *= Math.exp(-4.5 * dt);
        this.deathVy *= Math.exp(-3.6 * dt);
        this.deathPitchVel *= Math.exp(-3.5 * dt);
        this.deathRollVel *= Math.exp(-3.5 * dt);
      }
      this.x += this.deathVx * dt;
      this.z += this.deathVz * dt;
      this.y += this.deathVy * dt;

      const floorY = sampleMountain(this.x, this.z).y;
      if (this.y < floorY) {
        this.y = floorY;
        this.deathVy = 0;
      }
      this.deathEyeH += (0.36 - this.deathEyeH) * Math.min(1, dt * 3.2);
      this.deathPitch = THREE.MathUtils.clamp(this.deathPitch + this.deathPitchVel * dt, -1.2, 0.9);
      this.deathRoll = THREE.MathUtils.clamp(this.deathRoll + this.deathRollVel * dt, -1.3, 1.3);
      this.deathYaw += this.deathYawVel * dt;

      if (this.deathT > 1.35) this.dead = true;
      return;
    }

    this.deathVy -= cfg.gravity * 0.92 * dt;
    this.x += this.deathVx * dt;
    this.z += this.deathVz * dt;
    this.y += this.deathVy * dt;

    const g = sampleMountain(this.x, this.z);
    if (this.y <= g.y) {
      this.y = g.y;
      if (this.deathVy < -3.2 && this.deathBounces < 2) {
        this.deathVy = -this.deathVy * 0.28;
        this.deathVx *= 0.56;
        this.deathVz *= 0.56;
        this.deathPitchVel *= 0.45;
        this.deathRollVel *= 0.55;
        this.deathBounces++;
      } else {
        this.deathVy = 0;
        this.deathVx *= Math.exp(-4.8 * dt);
        this.deathVz *= Math.exp(-4.8 * dt);
        this.deathPitchVel *= Math.exp(-6.0 * dt);
        this.deathRollVel *= Math.exp(-6.0 * dt);
        this.deathYawVel *= Math.exp(-6.0 * dt);
      }
    }

    const dropRate = this.deathKind === 'cliff' ? 2.2 : 5.2;
    this.deathEyeH += (0.25 - this.deathEyeH) * Math.min(1, dt * dropRate);

    this.deathPitch = THREE.MathUtils.clamp(this.deathPitch + this.deathPitchVel * dt, -1.35, 1.05);
    this.deathRoll = THREE.MathUtils.clamp(this.deathRoll + this.deathRollVel * dt, -1.48, 1.48);
    this.deathYaw += this.deathYawVel * dt;

    const spd = Math.hypot(this.deathVx, this.deathVz);
    if (this.deathT > 1.55 || (this.deathT > 0.95 && spd < 0.45 && this.deathVy === 0)) {
      this.dead = true;
    }
  }

  turn(dir: -1 | 1) {
    if (this.dead || this.dying) return;
    const signYaw = -dir;
    const np = queryNearestPath(this.x, this.z, this.pathS);

    // Wrong swipe directly opposite an upcoming sharp turn -> lose a heart / die on 3rd
    if (this.upcomingTurnDir !== 0 && dir === -this.upcomingTurnDir && np.s >= this.confirmedUntilS) {
      this.handleHazardHit('cliff', 'WRONG TURN OFF TRAIL');
      return;
    }

    // 1. Valid turn ahead: keep helpful auto-correct & smooth trail centering
    if (np.dist < WORLD.trailHalfWidth + 5.5) {
      let bestDelta = 0;
      let bestS = np.s + 6;
      let hasSwitchback = np.isSwitchback;

      for (let ds = 2; ds <= 16; ds += 2) {
        const ahead = samplePathAtArc(np.s + ds);
        if (ahead.isSwitchback) hasSwitchback = true;
        // Compare against the path's own heading so straight cliffs don't swallow bad swipes
        const delta = wrapAngle(ahead.yaw - np.yaw) * signYaw;
        if (delta > bestDelta) {
          bestDelta = delta;
          bestS = np.s + ds;
        }
      }

      if (this.upcomingTurnDir === dir || bestDelta > 0.40) {
        if (hasSwitchback) {
          this.currentMaxYaw = Math.max(this.currentMaxYaw, cfg.switchbackCarveRad);
        }
        this.pathLocked = true;
        this.manualSteerLockT = 0;
        this.missedTurnT = 0;
        this.cliffGraceT = 0;
        this.confirmedUntilS = Math.max(this.confirmedUntilS, bestS + 2.5);
        this.dodgeOffset = 0;
        this.dodgeTimer = 0;
        this.recenterBoostT = 1.6;
        this.upcomingTurnDir = 0;
        return;
      }
    }

    // 2. If currently off-trail: swiping back toward the trail auto-corrects you onto it;
    //    swiping further out pushes you over the cliffside
    if (!this.pathLocked || np.dist > WORLD.trailHalfWidth + 1.0) {
      const toPathX = np.x - this.x;
      const toPathZ = np.z - this.z;
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      const pathSide = toPathX * rx + toPathZ * rz;
      const yawErr = wrapAngle(np.yaw - this.yaw);

      if (
        (pathSide > 0.08 && dir > 0) ||
        (pathSide < -0.08 && dir < 0) ||
        (Math.abs(pathSide) <= 0.08 && yawErr * signYaw > 0.12)
      ) {
        this.pathLocked = true;
        this.manualSteerLockT = 0;
        this.missedTurnT = 0;
        this.cliffGraceT = 0;
        this.recenterBoostT = 1.6;
        this.dodgeOffset = 0;
        this.dodgeTimer = 0;
        return;
      }

      this.pathLocked = false;
      this.manualSteerLockT = 2.0;
      this.recenterBoostT = 0;
      this.targetYaw = np.yaw + THREE.MathUtils.clamp(
        wrapAngle(this.yaw - np.yaw) + signYaw * Math.max(cfg.swipeTurnStep, 0.95),
        -1.35,
        1.35,
      );
      return;
    }

    // 3. On a straightaway: only allow lateral dodge when a water pit is directly blocking ahead
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const { pit: pitAhead, dist: pitAheadDist } = queryNearestPit(this.x + fx * 5.5, this.z + fz * 5.5);
    if (pitAhead && pitAheadDist < pitAhead.radius + 1.8 && Math.abs(this.dodgeOffset) < 0.5) {
      this.dodgeOffset = THREE.MathUtils.clamp(this.dodgeOffset + dir * 1.25, -1.45, 1.45);
      this.dodgeTimer = 1.35;
      return;
    }

    // 4. Swiping left/right on a straight section with NO turn & NO pit -> turn OFF auto-correct and steer off the cliff
    this.pathLocked = false;
    this.manualSteerLockT = 2.0;
    this.recenterBoostT = 0;
    this.missedTurnT = 0;
    this.dodgeOffset = 0;
    this.dodgeTimer = 0;
    this.upcomingTurnDir = 0;
    this.targetYaw = np.yaw + THREE.MathUtils.clamp(
      wrapAngle(this.yaw - np.yaw) + signYaw * Math.max(cfg.swipeTurnStep, 0.95),
      -1.35,
      1.35,
    );
  }

  jump() {
    if (this.dead || this.dying) return;
    if (this.inAir) {
      this.jumpBufferT = 0.22;
      return;
    }
    if (this.onCliff) return;
    this.execJump();
  }

  private execJump() {
    this.slideT = 0;
    this.pendingSlide = false;
    this.jumpBufferT = 0;
    this.dodgeOffset = 0;
    this.dodgeTimer = 0;
    this.recenterBoostT = 1.25;

    const vRel = Math.sqrt(2 * cfg.gravity * cfg.jumpClearance);
    this.vy = Math.max(2.9, vRel - Math.max(0, this.grade) * this.speed * 0.60);
    this.inAir = true;
    this.y += 0.10;
  }

  slide() {
    if (this.dead || this.dying) return;
    this.dodgeOffset = 0;
    this.dodgeTimer = 0;
    this.recenterBoostT = 1.15;

    if (this.inAir) {
      this.vy = Math.min(this.vy, -11.0);
      this.pendingSlide = true;
      return;
    }
    this.slideT = cfg.slideTime;
    this.slideGraceT = 0.30;
  }

  private scanUpcomingTurn(np: ReturnType<typeof queryNearestPath>) {
    if (
      this.invulnT > 0 ||
      this.manualSteerLockT > 0 ||
      np.s < this.confirmedUntilS ||
      np.dist > WORLD.trailHalfWidth + 4.5
    ) {
      this.upcomingTurnDir = 0;
      this.upcomingTurnDeg = 0;
      return;
    }

    const lookMax = np.isSwitchback ? 14 : 16;
    let maxSignedDelta = 0;
    let nearApexDist = 99;

    for (let ds = 1; ds <= lookMax; ds += 1) {
      const ahead = samplePathAtArc(np.s + ds);
      const dYaw = wrapAngle(ahead.yaw - this.yaw);
      if (Math.abs(dYaw) > Math.abs(maxSignedDelta)) {
        maxSignedDelta = dYaw;
        nearApexDist = ds;
      }
    }

    const threshold = np.isSwitchback ? 0.44 : 0.50;
    if (Math.abs(maxSignedDelta) > threshold) {
      this.upcomingTurnDir = maxSignedDelta > 0 ? -1 : 1;
      this.upcomingTurnDeg = Math.round((Math.abs(maxSignedDelta) * 180) / Math.PI);

      // Once the bend actually reaches the player without a swipe, release auto-correct & begin missed-turn fall
      const angleFromPath = Math.abs(wrapAngle(np.yaw - this.yaw));
      if (
        (nearApexDist <= 6 && angleFromPath > 0.28) ||
        angleFromPath > 0.45 ||
        np.dist > WORLD.trailHalfWidth + 0.40
      ) {
        this.pathLocked = false;
        if (this.missedTurnT === 0) this.missedTurnT = 0.01;
        this.recenterBoostT = 0;
      }
    } else {
      this.upcomingTurnDir = 0;
      this.upcomingTurnDeg = 0;
    }
  }

  step(dt: number, chunks: ChunkManager, _autoYaw: number | null = null) {
    this.justHit = false;
    this.lastHitWater = false;

    if (dt <= 0) return;
    if (this.dying) {
      if (!this.dead) this.stepDeath(dt);
      return;
    }
    if (this.dead) return;

    if (this.invulnT > 0) this.invulnT = Math.max(0, this.invulnT - dt);
    if (this.manualSteerLockT > 0) this.manualSteerLockT = Math.max(0, this.manualSteerLockT - dt);
    if (this.missedTurnT > 0) this.missedTurnT += dt;

    const np = queryNearestPath(this.x, this.z, this.pathS);
    this.pathS = np.s;
    this.turnDeg = np.turnDeg;
    this.inSwitchback = np.isSwitchback && np.dist < WORLD.trailHalfWidth + 4.0;

    const wantMaxYaw = this.inSwitchback ? cfg.switchbackCarveRad : cfg.maxCarveRad;
    this.currentMaxYaw += (wantMaxYaw - this.currentMaxYaw) * Math.min(1, dt * 5.0);

    if (this.recenterBoostT > 0) this.recenterBoostT = Math.max(0, this.recenterBoostT - dt);
    if (this.stumbleGraceT > 0) this.stumbleGraceT = Math.max(0, this.stumbleGraceT - dt);

    if (this.dodgeTimer > 0) {
      this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
      if (this.dodgeTimer === 0) this.dodgeOffset = 0;
    } else {
      this.dodgeOffset *= Math.exp(-dt * 4.0);
    }

    // Small automatic recovery only when NOT manually steering into a cliff or missing a turn
    if (
      this.manualSteerLockT <= 0 &&
      this.missedTurnT <= 0 &&
      !this.pathLocked &&
      np.dist < WORLD.trailHalfWidth + 0.8 &&
      Math.abs(wrapAngle(np.yaw - this.yaw)) < 0.55
    ) {
      this.pathLocked = true;
      this.cliffGraceT = 0;
      this.recenterBoostT = 1.0;
    }

    this.scanUpcomingTurn(np);

    const waitingOnSharpTurn = this.upcomingTurnDir !== 0 && np.s >= this.confirmedUntilS;
    if (this.pathLocked && !waitingOnSharpTurn) {
      const lookArc = this.inSwitchback ? 5.2 : 6.8;
      const goal = samplePathAtArc(np.s + lookArc);
      const gx = goal.x + Math.cos(goal.yaw) * this.dodgeOffset;
      const gz = goal.z - Math.sin(goal.yaw) * this.dodgeOffset;
      const followYaw = Math.atan2(-(gx - this.x), -(gz - this.z));
      this.targetYaw = THREE.MathUtils.clamp(followYaw, -this.currentMaxYaw, this.currentMaxYaw);
    } else if (this.pathLocked) {
      this.targetYaw = THREE.MathUtils.clamp(this.targetYaw, -this.currentMaxYaw, this.currentMaxYaw);
    }

    const prevYaw = this.yaw;
    const rate = (!this.pathLocked && this.manualSteerLockT > 0)
      ? Math.max(cfg.turnSpeed, 9.5)
      : (this.inSwitchback ? cfg.switchbackTurnSpeed : cfg.turnSpeed);
    const dYaw = wrapAngle(this.targetYaw - this.yaw);
    if (this.pathLocked) {
      this.yaw = THREE.MathUtils.clamp(
        this.yaw + dYaw * (1 - Math.exp(-rate * dt)),
        -this.currentMaxYaw,
        this.currentMaxYaw,
      );
    } else {
      this.yaw = this.yaw + dYaw * (1 - Math.exp(-rate * dt));
    }
    const instYawVel = wrapAngle(this.yaw - prevYaw) / Math.max(dt, 0.001);
    this.yawVel += (instYawVel - this.yawVel) * (1 - Math.exp(-dt / 0.14));

    if (this.slideT > 0) {
      this.slideT = Math.max(0, this.slideT - dt);
      this.slideGraceT = 0.30;
    } else if (this.slideGraceT > 0) {
      this.slideGraceT = Math.max(0, this.slideGraceT - dt);
    }
    if (this.jumpBufferT > 0) this.jumpBufferT = Math.max(0, this.jumpBufferT - dt);
    this.bounceShake *= Math.exp(-dt / 0.22);

    const ground = sampleMountain(this.x, this.z);
    this.slope = ground.slope;
    this.offTrail = Math.max(ground.perpTrail, np.dist) > WORLD.trailHalfWidth + 0.80;

    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);

    const dhdx = -ground.nx / Math.max(0.22, ground.ny);
    const dhdz = -ground.nz / Math.max(0.22, ground.ny);
    this.grade = -(dhdx * fx + dhdz * fz);

    this.onCliff = this.inSwitchback || this.slope > cfg.cliffLockSlope || this.grade > cfg.cliffLockGrade;

    const onWetStream = !this.inAir && ground.riverDist < ground.riverHalfW;
    this.inWater = onWetStream;
    if (onWetStream) {
      const rv = sampleRiverAtZ(this.z);
      const invLen = 1 / Math.hypot(1, rv.dx);
      const slipStrength = 1.5 + rv.grade * 1.25;
      this.slipDriftX += (rv.dx * invLen * slipStrength - this.slipDriftX) * Math.min(1, dt * 6.0);
      this.slipDriftZ += (-invLen * slipStrength - this.slipDriftZ) * Math.min(1, dt * 6.0);
      const slipDir = rv.dx >= 0 ? -1 : 1;
      this.slipRoll += (slipDir * 0.09 - this.slipRoll) * Math.min(1, dt * 5.0);
    } else {
      this.slipDriftX *= Math.exp(-6.5 * dt);
      this.slipDriftZ *= Math.exp(-6.5 * dt);
      this.slipRoll *= Math.exp(-6.0 * dt);
    }

    const prog = THREE.MathUtils.clamp(this.rampDistProgress / cfg.rampDist, 0, 1);
    if (this.inSwitchback) {
      const targetWalk = THREE.MathUtils.lerp(cfg.switchbackMinSpeed, cfg.switchbackMaxSpeed, prog);
      this.speed += (targetWalk - this.speed) * Math.min(1, dt * 2.4);
    } else {
      const cruise = THREE.MathUtils.lerp(cfg.startSpeed, cfg.maxTargetSpeed, prog);
      const gradeMod = THREE.MathUtils.clamp((this.grade - 0.65) * 0.24, -0.08, 0.10);
      const carveSlow = (Math.abs(this.yaw) / cfg.maxCarveRad) * 0.10;
      const targetSpeed = THREE.MathUtils.clamp(
        cruise * (1 + gradeMod - carveSlow - (this.offTrail ? 0.08 : 0)),
        cfg.minSpeed,
        cfg.maxSpeed,
      );
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 1.6);
    }

    const sidePullX = (!this.inAir && !this.inSwitchback && !this.pathLocked) ? ground.nx * cfg.sideSlipPull : 0;

    let dx = (fx * this.speed + sidePullX + this.slipDriftX) * dt;
    let dz = (fz * this.speed + this.slipDriftZ) * dt;

    // Keep helpful lateral auto-correct when locked on a valid path/turn
    if (
      this.pathLocked &&
      this.manualSteerLockT <= 0 &&
      this.missedTurnT <= 0 &&
      !this.inAir &&
      Math.abs(this.dodgeOffset) < 0.05 &&
      np.dist < 5.5
    ) {
      const rx = Math.cos(np.yaw);
      const rz = -Math.sin(np.yaw);
      const latErr = (this.x - np.x) * rx + (this.z - np.z) * rz;
      const pull = (this.recenterBoostT > 0 ? 5.2 : 2.8) * dt;
      const corr = -latErr * Math.min(0.45, pull);
      dx += rx * corr;
      dz += rz * corr;
    }

    this.x += dx;
    this.z += dz;
    const stepLen = Math.hypot(dx, dz);
    this.distance += stepLen;
    this.rampDistProgress = Math.min(cfg.rampDist, this.rampDistProgress + stepLen);

    const nextGround = sampleMountain(this.x, this.z);
    const nextNp = queryNearestPath(this.x, this.z, this.pathS);

    if (this.inAir) {
      this.vy -= cfg.gravity * dt;
      this.y += this.vy * dt;
      if (this.y <= nextGround.y) {
        this.y = nextGround.y;
        this.vy = 0;
        this.inAir = false;
        if (this.pendingSlide) {
          this.slideT = cfg.slideTime;
          this.slideGraceT = 0.30;
          this.pendingSlide = false;
        } else if (this.jumpBufferT > 0 && !this.onCliff) {
          this.execJump();
        }
      }
    } else {
      const edgeDist = Math.max(nextGround.perpTrail, nextNp.dist);
      const offAfterBadSteer = this.manualSteerLockT > 0 && edgeDist > WORLD.trailHalfWidth + 0.25;
      const offAfterMissedTurn = this.missedTurnT > 0 && edgeDist > WORLD.trailHalfWidth + 0.35;
      const farOffTrail = (!this.pathLocked && edgeDist > WORLD.trailHalfWidth + 0.45) || edgeDist > WORLD.trailHalfWidth + 2.1;
      const manualCliffTimeout = this.manualSteerLockT > 0 && !this.pathLocked && this.manualSteerLockT < 1.35;
      const missedTurnTimeout = this.missedTurnT > 0.60;

      if ((offAfterBadSteer || offAfterMissedTurn || farOffTrail || manualCliffTimeout || missedTurnTimeout) && this.invulnT <= 0) {
        this.cliffGraceT += dt;
        this.bounceShake = Math.max(this.bounceShake, 0.30);
        if (this.cliffGraceT > 0.18 || manualCliffTimeout || missedTurnTimeout) {
          const msg = this.missedTurnT > 0 ? 'MISSED TURN — FELL OFF CLIFF' : 'FELL OFF CLIFF';
          this.handleHazardHit('cliff', msg, nextGround.nx, nextGround.nz);
          return;
        }
      } else {
        this.cliffGraceT = Math.max(0, this.cliffGraceT - dt * 2.5);
      }
      this.y = nextGround.y;
    }

    const { pit, dist: pitDist } = queryNearestPit(this.x, this.z);
    if (pit && !this.inAir && pitDist < pit.radius * 0.88) {
      if (pitDist < pit.radius * 0.50 && this.y < pit.baseY - 0.18) {
        this.handleHazardHit('pit', 'FELL INTO WATER PIT', 0, 0, pit.waterY);
        return;
      } else if (pitDist >= pit.radius * 0.50) {
        const inv = 1 / Math.max(0.05, pitDist);
        this.x += (this.x - pit.x) * inv * 0.16;
        this.z += (this.z - pit.z) * inv * 0.16;
        this.speed = Math.max(cfg.minSpeed, this.speed * 0.94);
        this.bounceShake = Math.max(this.bounceShake, 0.22);
      }
    }

    const near = chunks.queryNear(this.x, this.z);
    for (const c of near) {
      const rx = this.x - c.x;
      const rz = this.z - c.z;
      const dist = Math.hypot(rx, rz);

      if (c.kind === 'slideLow') {
        if (dist > c.radius * 0.65) continue;
        if (this.slideT > 0.01 || this.slideGraceT > 0.01 || this.pendingSlide) continue;
        if (this.stumbleGraceT <= 0 && this.invulnT <= 0) {
          this.handleHazardHit('overhang', 'HIT LOW OVERHANG');
          return;
        }
        continue;
      }

      const hitDist = (c.kind === 'log' || c.kind === 'landslide')
        ? c.radius * 0.78 + 0.16
        : c.radius + 0.22;
      if (dist > hitDist) continue;

      if (this.y > c.y + c.height - 0.08) continue;

      if (c.kind === 'landslide' || c.kind === 'log') {
        if (this.stumbleGraceT > 0 || this.invulnT > 0) continue;
        if (this.inAir && (this.y > c.y + c.height * 0.32 || this.vy > 1.2)) {
          this.vy = Math.max(this.vy, 2.4);
          this.y = Math.max(this.y, c.y + c.height * 0.65);
          this.speed = Math.max(cfg.minSpeed, this.speed * 0.86);
          this.bounceShake = 0.28;
          this.stumbleGraceT = 0.45;
          continue;
        }
        this.handleHazardHit('trip', c.kind === 'landslide' ? 'CAUGHT IN LANDSLIDE' : 'TRIPPED ON FALLEN TREE');
        return;
      }

      const invD = 1 / Math.max(0.01, dist);
      const pushX = rx * invD;
      const pushZ = rz * invD;
      const headOn = -(pushX * fx + pushZ * fz);

      if (headOn > 0.88 && this.stumbleGraceT <= 0 && this.invulnT <= 0) {
        const msg = c.kind === 'crag' ? 'SLAMMED INTO CLIFF CRAG'
          : c.kind === 'tree' ? 'HIT ALPINE SPRUCE' : 'HIT BOULDER';
        this.handleHazardHit('impact', msg, pushX, pushZ);
        return;
      }

      const overlap = hitDist - dist + 0.16;
      this.x += pushX * overlap;
      this.z += pushZ * overlap;
      const bounceDir = pushX >= 0 ? -1 : 1;
      this.yaw = THREE.MathUtils.clamp(this.yaw + bounceDir * 0.20, -this.currentMaxYaw, this.currentMaxYaw);
      this.targetYaw = this.yaw;
      this.speed = Math.max(cfg.switchbackMinSpeed, this.speed * 0.86);
      this.bounceShake = 0.32;
      this.stumbleGraceT = 0.40;
    }
  }
}
