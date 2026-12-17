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

/** Damped spring, sub-stepped so it is stable and frame-rate independent. */
class Spring {
  x = 0;
  v = 0;
  w: number;
  z: number;
  constructor(w: number, z: number) { this.w = w; this.z = z; }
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
 * First-person "eyes" camera.
 *
 * What it models (all driven by the runner's real state):
 *  - Footsteps: phase advances with DISTANCE travelled (no foot-skating when speed changes).
 *    Head rises mid-stance, drops with a sharp footstrike, sways side to side once per stride.
 *  - Head stabilisation: translation is big, rotation is tiny (like a real head).
 *  - Gaze: pitch follows the slope of the path ahead (down on stairs, up on ramps),
 *    yaw leads into turns, and the body leans (roll) into corners.
 *  - Jump: knees bend before takeoff -> push-off + look-up -> floating, eyes on the landing spot
 *    -> hard landing compression + head nod + small wobble.
 *  - Idle eye drift so it never feels like a rail camera.
 */
export class CameraRig {
  phase = 0;
  vignette = 0.28;
  onStep?: () => void;

  private ground = new Spring(15, 1);     // follows floor height (smooths stairs)
  private dip = new Spring(14, 0.45);     // body compression: footstrikes, crouch, landing
  private pitchS = new Spring(9, 1);      // where the eyes aim vertically
  private kickS = new Spring(16, 0.5);    // short nods (land / takeoff)
  private rollS = new Spring(9, 0.7);     // lean + sway roll + landing wobble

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
    const eyeY = r.pos.y + cfg.eye;

    if (!this.ready) {
      this.ground.x = eyeY;
      this.yaw = r.heading;
      this.fov = preset.fov;
      this.vignette = preset.vignette;
      this.lastIdx = Math.floor(this.phase / Math.PI);
      this.ready = true;
    }
    if (Math.abs(eyeY - this.ground.x) > 3.5) { this.ground.x = eyeY; this.ground.v = 0; }

    // ---------- gait amplitude (smooth, no pops when entering/leaving air) ----------
    const stairMul = r.stairs ? 1.35 : 1;
    const gaitT = r.air ? 0.1 : clamp(r.speed / 2.6, 0, 1.25);
    this.gait = damp(this.gait, gaitT, r.air ? 0.12 : 0.25, dt);
    const gait = this.gait;

    // ---------- footsteps: phase follows distance, not time ----------
    const stepLen = r.stairs ? 0.62 + 0.06 * r.speed : 0.78 + 0.1 * r.speed;
    if (!r.air) this.phase += (r.speed * dt / stepLen) * Math.PI;
    const idx = Math.floor(this.phase / Math.PI);
    if (idx !== this.lastIdx) {
      this.lastIdx = idx;
      if (!r.air) {
        const hard = r.stairs && r.vy < -0.6 ? 1.5 : 1;
        this.dip.v -= cfg.strike * gait * hard * cfg.bob;
        this.onStep?.();
      }
    }

    // ---------- jump events ----------
    if (r.launched) {
      this.dip.v += cfg.push;
      this.kickS.v += cfg.launchNod;
      this.fovKick += 1.8;
    }
    if (r.landStrength > 0) {
      const ls = r.landStrength;
      this.dip.v -= cfg.landDip * ls;
      this.kickS.v -= cfg.landNod * ls;
      this.rollS.v += cfg.landRoll * ls * this.wobbleSide;
      this.wobbleSide = -this.wobbleSide;
      this.fovKick -= 2.0 * ls;
    }

    // ---------- vertical: floor follow + body compression ----------
    const gz = r.air ? 0.9 : 1;
    this.ground.w = r.air ? 24 : r.stairs ? 20 : 15;
    this.ground.z = gz;
    // in the air the path is an arc: feed-forward velocity so the head doesn't lag the body
    const ff = r.air ? r.vy * (2 * gz / this.ground.w) : 0;
    this.ground.step(eyeY + ff, dt);

    // knees bend as takeoff approaches
    const crouchA = smooth01(1 - r.airAhead / cfg.anticipate);
    this.dip.step(-cfg.crouchDepth * crouchA, dt);

    // ---------- head bob / sway (stabilised: translation >> rotation) ----------
    const th = this.phase;
    const s = Math.sin(th);
    const stepWave = (Math.sqrt(s * s + 0.03) - 0.173 - 0.52) * 2;      // sharp footstrike, soft peak
    const bob = cfg.bobAmp * cfg.bob * gait * stairMul * stepWave;
    const sway = cfg.swayAmp * cfg.sway * gait * s;
    const breathe = Math.sin(this.t * 1.7) * 0.0015;

    // ---------- yaw: eyes lead the turn ----------
    const gdx = r.gaze.x - r.pos.x;
    const gdz = r.gaze.z - r.pos.z;
    const gdh = Math.hypot(gdx, gdz);
    let yawTarget = r.heading;
    if (gdh > 0.5) {
      const gazeYaw = Math.atan2(gdx, -gdz);
      yawTarget += wrap(gazeYaw - r.heading) * cfg.gazeLead;
    }
    const wy = 1.7 / cfg.lookLag;
    {
      const n = Math.max(1, Math.ceil(dt * 120));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        const err = wrap(yawTarget - this.yaw);
        this.yawV += (wy * wy * err - 2 * wy * this.yawV) * h;
        this.yaw += this.yawV * h;
      }
    }
    this.yawRate = damp(this.yawRate, this.yawV, 0.15, dt);

    // ---------- pitch: look where the path goes ----------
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
    }
    // a little "looking up" while the knees load for a jump
    pt += crouchA * 0.04;
    pt = clamp(pt, -0.38, 0.3);
    this.pitchS.step(pt, dt);
    this.kickS.step(0, dt);

    // ---------- roll: lean into corners + tiny stride roll ----------
    const rollTarget =
      -clamp(this.yawRate * cfg.lean, -0.075, 0.075) -
      s * cfg.rollAmp * cfg.sway * gait;
    this.rollS.step(rollTarget, dt);

    // ---------- idle eye drift ----------
    const nz = (a: number, b: number) => Math.sin(this.t * a) + 0.55 * Math.sin(this.t * b + 1.7);
    const calm = cfg.drift * (0.55 + 0.45 * gait + (r.air ? 0.5 : 0));
    const yawDrift = 0.0042 * nz(0.7, 1.9) * calm;
    const pitchDrift = 0.0035 * nz(0.9, 2.3) * calm;
    const nod = cfg.nodAmp * gait * stairMul * stepWave;

    // ---------- apply ----------
    const rx = Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    cam.position.set(
      r.pos.x + rx * sway,
      this.ground.x + this.dip.x + bob + breathe,
      r.pos.z + rz * sway,
    );
    cam.rotation.set(
      this.pitchS.x + this.kickS.x + nod + pitchDrift,
      -this.yaw + yawDrift,
      this.rollS.x,
      'YXZ',
    );

    // ---------- fov + vignette ----------
    const speedFov = clamp((r.speed - cfg.speed) * 1.6, -1.5, 3);
    const wantFov = preset.fov + speedFov + (r.air ? 4.5 : 0) + r.danger * 2.5;
    this.fov += (wantFov - this.fov) * (1 - Math.exp(-dt / 0.28));
    this.fovKick = damp(this.fovKick, 0, 0.22, dt);
    const f = this.fov + this.fovKick;
    if (Math.abs(cam.fov - f) > 0.03) {
      cam.fov = f;
      cam.updateProjectionMatrix();
    }

    const wantVig = preset.vignette + r.danger * 0.1 + (r.air ? 0.03 : 0);
    this.vignette += (wantVig - this.vignette) * (1 - Math.exp(-dt / 0.28));
  }
}
