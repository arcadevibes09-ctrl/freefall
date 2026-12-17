import * as THREE from 'three';
import { cfg, STAIR } from '../config';
import { Rng } from '../core/rng';

export interface Pose { x: number; z: number; yaw: number; floor: number }

const clamp = THREE.MathUtils.clamp;
const wrap = (a: number) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
const damp = (cur: number, target: number, tau: number, dt: number) =>
  cur + (target - cur) * (1 - Math.exp(-dt / tau));
const smooth01 = (a: number) => { a = clamp(a, 0, 1); return a * a * (3 - 2 * a); };

class Spring {
  x = 0;
  v = 0;
  constructor(public w: number, public z: number) {}
  step(target: number, dt: number): void {
    const n = Math.max(1, Math.ceil(dt * 120));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.w * this.w * (target - this.x) - 2 * this.z * this.w * this.v) * h;
      this.x += this.v * h;
    }
  }
}

/**
 * Refined, unobtrusive spring-driven first-person runner camera:
 * - Smooth, subtle stride cadence & critically-damped stair glide (never jittery).
 * - Low-fatigue, fluid turns (gentle yaw spring, subtle banking, minimal lateral drift).
 * - Expressive jump arc (knee anticipation -> clean launch -> weightless glide -> soft spring landing).
 * - Deep, snappy slide with hard anti-clip clearance under the pendulum axe.
 */
export class CameraRig {
  vignette = cfg.vignette;

  private ground = new Spring(14, 0.96);
  private dip = new Spring(14, 0.56);
  private liftS = new Spring(24, 0.68);
  private duckS = new Spring(26, 0.80);
  private kickS = new Spring(15, 0.58);
  private rollS = new Spring(9, 0.78);
  private latS = new Spring(9, 0.86);

  private camYaw = 0;
  private camYawV = 0;
  private yawRate = 0;

  private time = 0;
  private phase = 0;
  private lastStep = 0;
  private gait = 0;
  private fov = cfg.fov;
  private fovKick = 0;
  private wobbleSide = 1;
  private slideSide = 1;
  private impactShake = 0;
  private ready = false;
  private rng = new Rng(1234);
  private glanceT = 5.5;
  private glanceHold = 0;
  private glanceYaw = 0;
  private glancePitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private smoothPitch = cfg.pitch;

  fx = { lift: 0, duck: 0, up: 0, shake: 0, flat: 0, turn: 0, turnLead: 0, danger: 0, jumpU: -1 };

  launch(): void {
    this.dip.v += 1.65;
    this.kickS.v += 0.95;
    this.rollS.v += 0.14 * this.wobbleSide;
    this.fovKick += 2.0;
  }

  land(strength = 1): void {
    const s = clamp(strength, 0.45, 1.35);
    this.dip.v -= 2.45 * s;
    this.kickS.v -= 1.35 * s;
    this.rollS.v += 0.26 * s * this.wobbleSide;
    this.wobbleSide = -this.wobbleSide;
    this.fovKick -= 1.5 * s;
    this.impactShake = Math.min(1, 0.28 * s);
  }

  slideStart(): void {
    this.slideSide = -this.slideSide;
    this.dip.v -= 1.35;
    this.kickS.v += 0.72;
    this.rollS.v += 0.36 * this.slideSide;
    this.fovKick += 1.8;
  }

  slideEnd(): void {
    this.dip.v += 1.15;
    this.kickS.v -= 0.52;
    this.rollS.v -= 0.18 * this.slideSide;
  }

  shiftY(dy: number): void {
    this.ground.x += dy;
  }

  shiftYaw(dYaw: number): void {
    this.camYaw = wrap(this.camYaw + dYaw);
  }

  snap(): void {
    this.ready = false;
    this.dip.x = this.dip.v = 0;
    this.liftS.x = this.liftS.v = 0;
    this.duckS.x = this.duckS.v = 0;
    this.kickS.x = this.kickS.v = 0;
    this.rollS.x = this.rollS.v = 0;
    this.latS.x = this.latS.v = 0;
    this.camYaw = 0;
    this.camYawV = 0;
    this.yawRate = 0;
    this.impactShake = 0;
  }

  update(
    dt: number,
    t: number,
    speed: number,
    cam: THREE.PerspectiveCamera,
    pose: Pose,
    airAhead = Infinity,
    maxEyeY = Infinity,
  ): void {
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    const fx = this.fx;
    const eyeY = pose.floor + cfg.eye;
    const inAir = fx.lift > 0.04;
    const sliding = fx.duck > 0.08;

    if (!this.ready) {
      this.ground.x = eyeY;
      this.ground.v = 0;
      this.camYaw = pose.yaw;
      this.camYawV = 0;
      this.fov = cfg.fov;
      this.smoothPitch = cfg.pitch;
      this.lastStep = Math.floor(t);
      this.ready = true;
    }

    const speed01 = clamp(speed / 6.5, 0, 1.25);
    const gaitT = inAir ? 0.06 : sliding ? 0.08 : clamp(speed / 3.6, 0, 1.15);
    this.gait = damp(this.gait, gaitT, inAir || sliding ? 0.12 : 0.26, dt);
    const gait = this.gait;

    if (dt > 0) {
      if (!inAir && !sliding) {
        this.phase += (speed * dt * STAIR.depth / (0.68 + 0.04 * speed)) * Math.PI;
      }
      const idx = Math.floor(this.phase / Math.PI);
      if (idx !== this.lastStep) {
        this.lastStep = idx;
        if (!inAir && !sliding && speed > 0.4) {
          this.dip.v -= cfg.impact * (0.48 + 0.40 * speed01) * cfg.bobAmp * (1 - fx.flat * 0.45);
        }
      }

      // Smooth critically-damped yaw spring for effortless, low-fatigue turns
      const wy = 12.5;
      const zy = 0.98;
      const nSub = Math.max(1, Math.ceil(dt * 120));
      const h = dt / nSub;
      for (let i = 0; i < nSub; i++) {
        const err = wrap(pose.yaw - this.camYaw);
        this.camYawV += (wy * wy * err - 2 * zy * wy * this.camYawV) * h;
        this.camYaw = wrap(this.camYaw + this.camYawV * h);
      }
      this.yawRate = damp(this.yawRate, this.camYawV, 0.14, dt);

      this.ground.w = inAir ? 22 : cfg.stepSpring;
      this.ground.z = inAir ? 0.92 : 0.98;
      this.ground.step(eyeY, dt);
      this.liftS.step(fx.lift, dt);
      this.duckS.step(fx.duck * cfg.duckDrop, dt);

      const crouchA = !inAir && !sliding ? smooth01(1 - airAhead / 2.2) : 0;
      this.dip.step(-0.055 * crouchA, dt);
      this.kickS.step(0, dt);

      const latTarget = clamp(this.yawRate * 0.011, -0.024, 0.024) + (sliding ? this.slideSide * 0.035 * fx.duck : 0);
      this.latS.step(latTarget, dt);

      this.impactShake *= Math.exp(-dt / 0.12);
    }

    const s = Math.sin(this.phase);
    const stepWave = (Math.sqrt(s * s + 0.05) - 0.224 - 0.48) * 1.85;
    const bob = 0.016 * cfg.bobAmp * gait * stepWave;
    const sway = 0.014 * cfg.swayAmp * gait * s;
    const breathe = Math.sin(this.time * 1.4) * 0.0014;

    const busyLook = Math.abs(this.yawRate) > 0.10 || Math.abs(fx.turnLead) > 0.008 || sliding;
    this.glanceT -= dt;
    if (cfg.glance && !busyLook && this.glanceT <= 0) {
      this.glanceYaw = this.rng.range(-0.055, 0.055);
      this.glancePitch = this.rng.range(-0.014, 0.014);
      this.glanceHold = this.rng.range(0.35, 0.70);
      this.glanceT = this.rng.range(6.0, 12.0);
    }
    if (busyLook || this.glanceHold > 0) {
      this.glanceHold -= dt;
      if (busyLook || this.glanceHold <= 0) { this.glanceYaw = 0; this.glancePitch = 0; }
    }

    const driftYaw = (Math.sin(this.time * 0.43) + 0.45 * Math.sin(this.time * 1.13 + 1.4)) * 0.0045 * cfg.wanderAmp;
    const driftPitch = (Math.sin(this.time * 0.67) + 0.45 * Math.sin(this.time * 1.57 + 0.8)) * 0.0028 * cfg.wanderAmp;
    this.lookYaw = damp(this.lookYaw, this.glanceYaw + driftYaw + fx.turnLead, cfg.lookLag, dt);
    this.lookPitch = damp(this.lookPitch, this.glancePitch + driftPitch, cfg.lookLag, dt);

    // Subtle, comfortable banking that stays natural even over 100+ turns
    const bankAngle = clamp(this.yawRate * 0.008, -0.022, 0.022);
    const slideRoll = sliding ? this.slideSide * 0.085 * fx.duck : 0;
    const rollTarget = bankAngle + fx.turnLead * 0.10 + slideRoll - s * 0.006 * cfg.rollAmp * gait;
    this.rollS.step(rollTarget, dt);

    const scrape = sliding ? 0.0028 * fx.duck : 0;
    const sh = Math.max(fx.shake, this.impactShake * 0.35);
    const shakeX = (sh ? Math.sin(this.time * 67) * 0.018 * sh : 0) + Math.sin(this.time * 53) * scrape;
    const shakeY = (sh ? Math.sin(this.time * 79 + 1.2) * 0.014 * sh : 0) + Math.cos(this.time * 61) * scrape;

    const hx = -Math.sin(this.camYaw), hz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    const side = sway + this.latS.x + shakeX;

    let camY = this.ground.x + this.dip.x + this.liftS.x - this.duckS.x + bob + breathe + shakeY;
    // Hard anti-clip clearance under any nearby pendulum axe (never dips into the floor!)
    if (sliding && maxEyeY < Infinity) {
      const floorSafe = this.ground.x - cfg.duckDrop - 0.12;
      camY = Math.max(floorSafe, Math.min(camY, maxEyeY));
    }

    cam.position.set(
      pose.x + hx * cfg.headForward + rx * side,
      camY,
      pose.z + hz * cfg.headForward + rz * side,
    );

    // Gentle pitch transition between descending stairs & landings
    const targetBasePitch = cfg.pitch * (1 - 0.22 * fx.flat);
    this.smoothPitch = damp(this.smoothPitch, targetBasePitch, 0.36, dt);

    const nod = 0.0038 * gait * stepWave;
    const airPitch = fx.jumpU >= 0
      ? Math.sin(fx.jumpU * Math.PI * 2) * 0.055 + Math.sin(fx.jumpU * Math.PI) * 0.035
      : 0;
    // Slight chin-up during slide so you watch the swinging axe pass cleanly above your eyes!
    const slidePitch = fx.duck * 0.14;

    cam.rotation.set(
      this.smoothPitch + this.lookPitch + this.kickS.x * 0.052 + nod + fx.up * cfg.lookUp + airPitch + slidePitch,
      this.camYaw + this.lookYaw,
      this.rollS.x + (sh ? Math.sin(this.time * 58) * 0.025 * sh : 0),
      'YXZ',
    );

    const portraitBoost = cam.aspect < 0.8 ? 14 : 0;
    const wantFov =
      cfg.fov + portraitBoost +
      cfg.fovKick * speed01 +
      (inAir ? 3.8 : 0) +
      fx.duck * 2.4 +
      fx.danger * 1.8;
    this.fov = damp(this.fov, wantFov, 0.24, dt);
    this.fovKick = damp(this.fovKick, 0, 0.20, dt);
    const finalFov = this.fov + this.fovKick;
    if (Math.abs(cam.fov - finalFov) > 0.02) {
      cam.fov = finalFov;
      cam.updateProjectionMatrix();
    }

    const wantVig = cfg.vignette + fx.danger * 0.12 + (inAir ? 0.03 : 0) + fx.duck * 0.04;
    this.vignette = damp(this.vignette, wantVig, 0.24, dt);
  }
}
