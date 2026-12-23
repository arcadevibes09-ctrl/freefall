import * as THREE from 'three';
import { cfg } from '../config';
import type { Runner } from './Runner';
import type { ZonePreset } from '../world/Atmosphere';

const clamp = THREE.MathUtils.clamp;
const wrap = (x: number) =>
  ((x + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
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

export class CameraRig {
  phase = 0;
  vignette = 0.28;
  onStep?: () => void;

  private ground = new Spring(15, 1);
  private dip = new Spring(14, 0.45);
  private jumpS = new Spring(28, 0.74);
  private slideS = new Spring(26, 0.80);
  private pitchS = new Spring(9, 1);
  private kickS = new Spring(16, 0.5);
  private rollS = new Spring(10, 0.72);

  private yaw = 0;
  private yawV = 0;
  private yawRate = 0;
  private fov = cfg.fov;
  private fovKick = 0;
  private gait = 0;
  private lastIdx = 0;
  private wobbleSide = 1;
  private ready = false;
  private t = 0;

  update(dt: number, r: Runner, cam: THREE.PerspectiveCamera, preset: ZonePreset): void {
    dt = Math.min(dt, 1 / 30);
    this.t += dt;
    const eyeY = r.groundY + cfg.eye;
    const inAir = r.air || r.manualAir;
    const sliding = r.slideAmt > 0.08;

    if (!this.ready) {
      this.ground.x = eyeY;
      this.yaw = r.heading;
      this.fov = preset.fov;
      this.vignette = preset.vignette;
      this.lastIdx = Math.floor(this.phase / Math.PI);
      this.ready = true;
    }
    if (Math.abs(eyeY - this.ground.x) > 3.5) { this.ground.x = eyeY; this.ground.v = 0; }

    const stairMul = r.stairs ? 1.35 : 1;
    const gaitT = inAir || sliding ? 0.08 : clamp(r.speed / 2.6, 0, 1.25);
    this.gait = damp(this.gait, gaitT, inAir || sliding ? 0.12 : 0.25, dt);
    const gait = this.gait;

    const stepLen = r.stairs ? 0.62 + 0.06 * r.speed : 0.78 + 0.1 * r.speed;
    if (!inAir && !sliding) this.phase += (r.speed * dt / stepLen) * Math.PI;
    const idx = Math.floor(this.phase / Math.PI);
    if (idx !== this.lastIdx) {
      this.lastIdx = idx;
      if (!inAir && !sliding) {
        const hard = r.stairs && r.vy < -0.6 ? 1.15 : 1;
        this.dip.v -= cfg.strike * gait * hard * cfg.bob;
        this.onStep?.();
      }
    }

    if (r.launched || r.manualLaunched) {
      this.dip.v += cfg.push;
      this.kickS.v += cfg.launchNod;
      this.fovKick += 2.2;
    }
    const landHit = Math.max(r.landStrength, r.manualLandStrength);
    if (landHit > 0) {
      this.dip.v -= cfg.landDip * landHit;
      this.kickS.v -= cfg.landNod * landHit;
      this.rollS.v += cfg.landRoll * landHit * this.wobbleSide;
      this.wobbleSide = -this.wobbleSide;
      this.fovKick -= 2.0 * landHit;
    }

    const gz = r.air ? 0.9 : 1;
    this.ground.w = (r.air || r.isFailing) ? 24 : r.stairs ? 20 : 15;
    this.ground.z = gz;
    const ff = r.air ? r.vy * (2 * gz / this.ground.w) : 0;
    this.ground.step(eyeY + ff, dt);
    this.jumpS.step(r.manualJumpY, dt);
    this.slideS.step(r.slideAmt * 0.82, dt);

    const crouchA = !inAir && !sliding ? smooth01(1 - r.airAhead / cfg.anticipate) : 0;
    this.dip.step(-cfg.crouchDepth * crouchA, dt);

    const th = this.phase;
    const s = Math.sin(th);
    const stepWave = (Math.sqrt(s * s + 0.03) - 0.173 - 0.52) * 2;
    const bob = cfg.bobAmp * cfg.bob * gait * stairMul * stepWave;
    const sway = cfg.swayAmp * cfg.sway * gait * s;
    const breathe = Math.sin(this.t * 1.7) * 0.0015;

    const gdx = r.gaze.x - r.pos.x;
    const gdz = r.gaze.z - r.pos.z;
    const gdh = Math.hypot(gdx, gdz);
    let yawTarget = r.heading;
    if (gdh > 0.5) {
      const gazeYaw = Math.atan2(gdx, -gdz);
      yawTarget += wrap(gazeYaw - r.heading) * cfg.gazeLead;
    }
    const wy = 1.8 / cfg.lookLag;
    {
      const n = Math.max(1, Math.ceil(dt * 120));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        const err = wrap(yawTarget - this.yaw);
        this.yawV += (wy * wy * err - 2 * wy * this.yawV) * h;
        this.yaw += this.yawV * h;
      }
    }
    this.yawRate = damp(this.yawRate, this.yawV, 0.14, dt);

    let pt = -0.035;
    const ga = Math.atan2(r.gaze.y + cfg.gazeHeight - eyeY, Math.max(2, gdh));
    pt = THREE.MathUtils.lerp(pt, ga, cfg.gazeFollow);
    if (r.air) {
      if (r.leapTarget) {
        const dx = r.leapTarget.x - r.pos.x;
        const dz = r.leapTarget.z - r.pos.z;
        const toLand = Math.atan2(r.leapTarget.y + 0.5 - eyeY, Math.max(1, Math.hypot(dx, dz)));
        pt = THREE.MathUtils.lerp(pt, toLand * 0.75 - 0.03, smooth01(r.airTime / 0.35));
      } else {
        pt = clamp(r.vy * 0.028 - 0.06, -0.3, 0.2);
      }
    } else if (r.manualAir) {
      pt += clamp(r.manualJumpVy * 0.018, -0.10, 0.14);
    }
    pt += crouchA * 0.04 + r.slideAmt * 0.11;
    pt = clamp(pt, -0.38, 0.32);
    this.pitchS.step(pt, dt);
    this.kickS.step(0, dt);

    const slideRoll = r.slideAmt * 0.095 * r.slideSide;
    const rollTarget =
      -clamp(this.yawRate * cfg.lean, -0.09, 0.09) -
      s * cfg.rollAmp * cfg.sway * gait +
      slideRoll -
      r.turnBank;
    this.rollS.step(rollTarget, dt);

    const nz = (a: number, b: number) => Math.sin(this.t * a) + 0.55 * Math.sin(this.t * b + 1.7);
    const calm = cfg.drift * (0.55 + 0.45 * gait + (inAir ? 0.5 : 0));
    const yawDrift = 0.0042 * nz(0.7, 1.9) * calm;
    const pitchDrift = 0.0035 * nz(0.9, 2.3) * calm;
    const nod = cfg.nodAmp * gait * stairMul * stepWave;

    const rx = Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    cam.position.set(
      r.pos.x + rx * sway,
      this.ground.x + this.dip.x + this.jumpS.x - this.slideS.x + bob + breathe,
      r.pos.z + rz * sway,
    );
    cam.rotation.set(
      this.pitchS.x + this.kickS.x + nod + pitchDrift,
      -this.yaw + yawDrift,
      this.rollS.x,
      'YXZ',
    );

    const speedFov = clamp((r.speed - cfg.speed) * 1.6, -1.5, 3);
    const wantFov = preset.fov + speedFov + (inAir ? 4.2 : 0) + r.slideAmt * 2.5 + r.danger * 2.5;
    this.fov += (wantFov - this.fov) * (1 - Math.exp(-dt / 0.28));
    this.fovKick = damp(this.fovKick, 0, 0.22, dt);
    const f = this.fov + this.fovKick;
    if (Math.abs(cam.fov - f) > 0.03) {
      cam.fov = f;
      cam.updateProjectionMatrix();
    }

    const wantVig = preset.vignette + r.danger * 0.1 + (inAir ? 0.03 : 0) + r.slideAmt * 0.04;
    this.vignette += (wantVig - this.vignette) * (1 - Math.exp(-dt / 0.28));
  }
}
