import * as THREE from 'three';
import { clamp, damp, smooth, Spring, wrap } from '../../core/math';
import { Rng } from '../../core/rng';
import { SC, STAIR } from './config';

export interface Pose { x: number; z: number; yaw: number; floor: number; }

export class StairRig {
  vig = SC.vig;
  fx = { lift: 0, duck: 0, up: 0, shake: 0, flat: 0, turnLead: 0, danger: 0, jumpU: -1 };

  private gnd = new Spring(14, 0.96); private dip = new Spring(14, 0.56);
  private liftS = new Spring(24, 0.68); private duckS = new Spring(26, 0.8);
  private kick = new Spring(15, 0.58); private roll = new Spring(9, 0.78); private lat = new Spring(9, 0.86);
  private yaw = 0; private yawV = 0; private yRate = 0; private t = 0; private ph = 0;
  private lastStep = 0; private gait = 0; private fov = SC.fov; private fovK = 0;
  private wob = 1; private slSide = 1; private imp = 0; private ready = false;
  private rng = new Rng(1234); private gT = 5.5; private gHold = 0; private gY = 0; private gP = 0;
  private lY = 0; private lP = 0; private sPitch = SC.pitch;

  launch() { this.dip.v += 1.65; this.kick.v += 0.95; this.roll.v += 0.14 * this.wob; this.fovK += 2; }
  land() { this.dip.v -= 2.45; this.kick.v -= 1.35; this.roll.v += 0.26 * this.wob; this.wob = -this.wob; this.fovK -= 1.5; this.imp = 0.28; }
  slideStart() { this.slSide = -this.slSide; this.dip.v -= 1.35; this.kick.v += 0.72; this.roll.v += 0.36 * this.slSide; this.fovK += 1.8; }
  slideEnd() { this.dip.v += 1.15; this.kick.v -= 0.52; this.roll.v -= 0.18 * this.slSide; }
  shiftY(dy: number) { this.gnd.x += dy; }
  shiftYaw(dy: number) { this.yaw = wrap(this.yaw + dy); }
  snap() {
    this.ready = false; [this.dip, this.liftS, this.duckS, this.kick, this.roll, this.lat].forEach(s => s.reset());
    this.yaw = this.yawV = this.yRate = this.imp = 0;
  }

  update(dt: number, tv: number, spd: number, cam: THREE.PerspectiveCamera, pose: Pose, airAh: number, maxEye: number) {
    dt = Math.min(dt, 1 / 30); this.t += dt;
    const fx = this.fx, eyeY = pose.floor + SC.eye, inAir = fx.lift > 0.04, sl = fx.duck > 0.08;
    if (!this.ready) { this.gnd.reset(eyeY); this.yaw = pose.yaw; this.fov = SC.fov; this.sPitch = SC.pitch; this.lastStep = Math.floor(tv); this.ready = true; }

    const spd01 = clamp(spd / 6.5, 0, 1.25);
    this.gait = damp(this.gait, inAir ? 0.06 : sl ? 0.08 : clamp(spd / 3.6, 0, 1.15), inAir || sl ? 0.12 : 0.26, dt);
    if (dt > 0) {
      if (!inAir && !sl) this.ph += ((spd * dt * STAIR.depth) / (0.68 + 0.04 * spd)) * Math.PI;
      const idx = Math.floor(this.ph / Math.PI);
      if (idx !== this.lastStep) { this.lastStep = idx; if (!inAir && !sl && spd > 0.4) this.dip.v -= SC.impact * (0.48 + 0.4 * spd01) * SC.bob * (1 - fx.flat * 0.45); }
      for (let i = 0, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; i < n; i++) {
        this.yawV += (156.25 * wrap(pose.yaw - this.yaw) - 24.5 * this.yawV) * h; this.yaw = wrap(this.yaw + this.yawV * h);
      }
      this.yRate = damp(this.yRate, this.yawV, 0.14, dt);
      this.gnd.w = inAir ? 22 : SC.stepSpring; this.gnd.z = inAir ? 0.92 : 0.98;
      this.gnd.step(eyeY, dt); this.liftS.step(fx.lift, dt); this.duckS.step(fx.duck * SC.duckDrop, dt);
      this.dip.step(-0.055 * (!inAir && !sl ? smooth(0, 1, 1 - airAh / 2.2) : 0), dt); this.kick.step(0, dt);
      this.lat.step(clamp(this.yRate * 0.011, -0.024, 0.024) + (sl ? this.slSide * 0.035 * fx.duck : 0), dt);
      this.imp *= Math.exp(-dt / 0.12);
    }

    const s = Math.sin(this.ph), sw = (Math.sqrt(s * s + 0.05) - 0.704) * 1.85;
    const busy = Math.abs(this.yRate) > 0.1 || Math.abs(fx.turnLead) > 0.008 || sl;
    this.gT -= dt;
    if (!busy && this.gT <= 0) { this.gY = this.rng.range(-0.055, 0.055); this.gP = this.rng.range(-0.014, 0.014); this.gHold = this.rng.range(0.35, 0.7); this.gT = this.rng.range(6, 12); }
    if (busy || this.gHold > 0) { this.gHold -= dt; if (busy || this.gHold <= 0) this.gY = this.gP = 0; }
    this.lY = damp(this.lY, this.gY + (Math.sin(this.t * 0.43) + 0.45 * Math.sin(this.t * 1.13 + 1.4)) * 0.0045 * SC.wander + fx.turnLead, SC.lookLag, dt);
    this.lP = damp(this.lP, this.gP + (Math.sin(this.t * 0.67) + 0.45 * Math.sin(this.t * 1.57 + 0.8)) * 0.0028 * SC.wander, SC.lookLag, dt);
    this.roll.step(clamp(this.yRate * 0.008, -0.022, 0.022) + fx.turnLead * 0.1 + (sl ? this.slSide * 0.085 * fx.duck : 0) - s * 0.006 * SC.roll * this.gait, dt);

    const sh = Math.max(fx.shake, this.imp * 0.35), scr = sl ? 0.0028 * fx.duck : 0;
    const side = 0.014 * SC.sway * this.gait * s + this.lat.x + (sh ? Math.sin(this.t * 67) * 0.018 * sh : 0) + Math.sin(this.t * 53) * scr;
    const shY = (sh ? Math.sin(this.t * 79 + 1.2) * 0.014 * sh : 0) + Math.cos(this.t * 61) * scr;
    const bob = 0.016 * SC.bob * this.gait * sw + Math.sin(this.t * 1.4) * 0.0014;
    const hx = -Math.sin(this.yaw), hz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);

    let camY = this.gnd.x + this.dip.x + this.liftS.x - this.duckS.x + bob + shY;
    if (sl && maxEye < Infinity) camY = Math.max(this.gnd.x - SC.duckDrop - 0.12, Math.min(camY, maxEye));
    cam.position.set(pose.x + hx * SC.headFwd + rx * side, camY, pose.z + hz * SC.headFwd + rz * side);

    this.sPitch = damp(this.sPitch, SC.pitch * (1 - 0.22 * fx.flat), 0.36, dt);
    const airP = fx.jumpU >= 0 ? Math.sin(fx.jumpU * Math.PI * 2) * 0.055 + Math.sin(fx.jumpU * Math.PI) * 0.035 : 0;
    cam.rotation.set(
      this.sPitch + this.lP + this.kick.x * 0.052 + 0.0038 * this.gait * sw + fx.up * SC.lookUp + airP + fx.duck * 0.14,
      this.yaw + this.lY,
      this.roll.x + (sh ? Math.sin(this.t * 58) * 0.025 * sh : 0),
      'YXZ',
    );

    const wFov = SC.fov + (cam.aspect < 0.8 ? 14 : 0) + SC.fovKick * spd01 + (inAir ? 3.8 : 0) + fx.duck * 2.4 + fx.danger * 1.8;
    this.fov = damp(this.fov, wFov, 0.24, dt);
    this.fovK = damp(this.fovK, 0, 0.2, dt);
    const fFov = this.fov + this.fovK;
    if (Math.abs(cam.fov - fFov) > 0.02) { cam.fov = fFov; cam.updateProjectionMatrix(); }
    this.vig = damp(this.vig, SC.vig + fx.danger * 0.12 + (inAir ? 0.03 : 0) + fx.duck * 0.04, 0.24, dt);
  }
}
