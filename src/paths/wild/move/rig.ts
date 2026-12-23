import * as THREE from 'three';
import { clamp, damp, dampAng } from '../../../core/math';
import { WC } from '../config';
import type { WildMove } from './state';

export class WildRig {
  private yaw = 0; private pitch = -0.44; private roll = 0;
  private yv = 0; private fov = WC.fov; private ph = 0;
  private dip = 0; private wasAir = false; private t = 0; private ready = false;

  reset() { this.yaw = this.roll = this.yv = this.dip = 0; this.pitch = -0.44; this.fov = WC.fov; this.wasAir = this.ready = false; }

  update(dt: number, cam: THREE.PerspectiveCamera, m: WildMove, paused: boolean) {
    const pBoost = cam.aspect < 0.8 ? 12 : 0;
    if (!this.ready) {
      this.yaw = m.yaw;
      this.pitch = -Math.atan(clamp(m.grade, 0.22, 1.12)) * 0.76;
      this.roll = this.yv = this.dip = 0;
      this.fov = WC.fov + pBoost;
      cam.position.set(m.x, m.y + WC.eye, m.z);
      cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      cam.fov = this.fov; cam.updateProjectionMatrix();
      this.ready = true;
      if (dt <= 0) return;
    }

    dt = Math.min(dt, 0.05); this.t += dt;
    const dv = m.fall.view(m.y);
    if (dv.active) {
      this.pitch = damp(this.pitch, dv.pitch, 0.08, dt);
      this.yaw = dampAng(this.yaw, dv.yaw, 0.08, dt);
      this.roll = damp(this.roll, dv.roll, 0.08, dt);
      cam.position.set(m.x, m.y + dv.eyeH, m.z);
      cam.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
      this.fov = damp(this.fov, WC.fov + pBoost + (dv.kind === 'cliff' ? 8 : -2), 0.18, dt);
      if (Math.abs(cam.fov - this.fov) > 0.03) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
      return;
    }

    const inAir = m.mode === 'air', tuck = m.slideT > 0 ? Math.min(1, m.slideT / 0.16) : 0;
    if (this.wasAir && !inAir) this.dip = -0.15;
    this.wasAir = inAir; this.dip = damp(this.dip, 0, 0.12, dt);

    const spd = paused ? 0 : m.speed;
    if (!inAir && tuck < 0.2) this.ph += dt * spd * 1.4;
    const g = inAir || tuck > 0.2 ? 0 : 1;

    this.yaw = dampAng(this.yaw, m.yaw, 0.14, dt);
    this.yv = damp(this.yv, m.yawVel, 0.18, dt);
    this.pitch = damp(this.pitch, -Math.atan(clamp(m.grade, 0.22, 1.12)) * 0.76 + (inAir ? clamp(m.vy * 0.014, -0.14, 0.11) : 0) + tuck * 0.12, 0.22, dt);
    this.roll = damp(this.roll, clamp(this.yv * 0.042 + m.slipR * 0.72, -0.095, 0.095) + Math.sin(this.ph) * 0.012 * g, 0.16, dt) + m.shake * Math.sin(this.t * 42) * 0.04;

    cam.position.set(
      m.x + Math.sin(this.ph) * 0.022 * g + m.shake * Math.sin(this.t * 52) * 0.035,
      m.y + WC.eye + Math.cos(this.ph * 2) * 0.042 * g + this.dip - tuck * WC.tuckDrop + m.shake * Math.cos(this.t * 58) * 0.03,
      m.z,
    );
    cam.rotation.set(this.pitch + Math.sin(this.ph * 2) * 0.008 * g, this.yaw, this.roll, 'YXZ');

    const wFov = WC.fov + pBoost + Math.max(0, spd - WC.startSpd) * 0.8 + (inAir ? 2.2 : 0) + tuck * 2.2;
    this.fov = damp(this.fov, wFov, 0.18, dt);
    if (Math.abs(cam.fov - this.fov) > 0.03) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }
}
