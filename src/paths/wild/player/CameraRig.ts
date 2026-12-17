import * as THREE from 'three';
import { cfg } from '../config';
import { type DeathCameraView } from './Physics';

const damp = (cur: number, target: number, tau: number, dt: number) =>
  cur + (target - cur) * (1 - Math.exp(-dt / Math.max(tau, 0.001)));

const wrapAngle = (a: number) =>
  ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;

const dampAngle = (cur: number, target: number, tau: number, dt: number) =>
  wrapAngle(cur + wrapAngle(target - cur) * (1 - Math.exp(-dt / Math.max(tau, 0.001))));

export class CameraRig {
  private yaw = 0;
  private pitch = -0.44;
  private roll = 0;
  private smoothYawVel = 0;
  private fov = cfg.fov;
  private phase = 0;
  private landDip = 0;
  private wasAir = false;
  private time = 0;

  reset() {
    this.yaw = 0;
    this.pitch = -0.44;
    this.roll = 0;
    this.smoothYawVel = 0;
    this.fov = cfg.fov;
    this.landDip = 0;
    this.wasAir = false;
  }

  update(
    dt: number,
    cam: THREE.PerspectiveCamera,
    x: number,
    y: number,
    z: number,
    targetYaw: number,
    yawVel: number,
    grade: number,
    speed: number,
    inAir: boolean,
    vy: number,
    tuckAmt: number,
    bounceShake: number,
    slipRoll: number,
    deathView: DeathCameraView,
  ) {
    dt = Math.min(dt, 0.05);
    this.time += dt;

    // Human falling / tumbling / dying camera mode
    if (deathView.active) {
      this.pitch = damp(this.pitch, deathView.pitch, 0.08, dt);
      this.yaw   = dampAngle(this.yaw, deathView.yaw, 0.08, dt);
      this.roll  = damp(this.roll, deathView.roll, 0.08, dt);

      cam.position.set(x, y + deathView.eyeH, z);
      cam.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');

      const portraitBoost = cam.aspect < 0.8 ? 12 : 0;
      const deathFov = cfg.fov + portraitBoost + (deathView.kind === 'cliff' ? 8 : -2);
      this.fov = damp(this.fov, deathFov, 0.18, dt);
      if (Math.abs(cam.fov - this.fov) > 0.03) {
        cam.fov = this.fov;
        cam.updateProjectionMatrix();
      }
      return;
    }

    if (this.wasAir && !inAir) this.landDip = -0.15;
    this.wasAir = inAir;
    this.landDip = damp(this.landDip, 0, 0.12, dt);

    if (!inAir && tuckAmt < 0.2) this.phase += dt * speed * 1.4;
    const g = inAir || tuckAmt > 0.2 ? 0 : 1;

    // Smooth shortest-angle yaw tracking (eliminates whip/snapping on switchbacks & bends)
    this.yaw = dampAngle(this.yaw, targetYaw, 0.14, dt);
    this.smoothYawVel = damp(this.smoothYawVel, yawVel, 0.18, dt);

    // Calm slope pitch smoothing so turns never jerk the horizon vertically
    const slopePitch = -Math.atan(THREE.MathUtils.clamp(grade, 0.22, 1.12)) * 0.76;
    const airPitch = inAir ? THREE.MathUtils.clamp(vy * 0.014, -0.14, 0.11) : 0;
    this.pitch = damp(this.pitch, slopePitch + airPitch + tuckAmt * 0.12, 0.22, dt);

    // Subtle, comfortable banking during turns + gentle wet slip lean
    const carveBank = THREE.MathUtils.clamp(this.smoothYawVel * 0.042 + slipRoll * 0.72, -0.095, 0.095);
    const shRoll = bounceShake * Math.sin(this.time * 42) * 0.04;
    this.roll = damp(this.roll, carveBank + Math.sin(this.phase) * 0.012 * g, 0.16, dt) + shRoll;

    const bobY = Math.cos(this.phase * 2) * 0.042 * g + this.landDip - tuckAmt * cfg.tuckDrop;
    const bobX = Math.sin(this.phase) * 0.022 * g;
    const shX = bounceShake * Math.sin(this.time * 52) * 0.035;
    const shY = bounceShake * Math.cos(this.time * 58) * 0.030;

    cam.position.set(x + bobX + shX, y + cfg.eye + bobY + shY, z);
    cam.rotation.set(this.pitch + Math.sin(this.phase * 2) * 0.008 * g, this.yaw, this.roll, 'YXZ');

    const portraitBoost = cam.aspect < 0.8 ? 12 : 0;
    const wantFov = cfg.fov + portraitBoost + Math.max(0, speed - cfg.baseSpeed) * 0.8 + (inAir ? 2.2 : 0) + tuckAmt * 2.2;
    this.fov = damp(this.fov, wantFov, 0.18, dt);
    if (Math.abs(cam.fov - this.fov) > 0.03) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
