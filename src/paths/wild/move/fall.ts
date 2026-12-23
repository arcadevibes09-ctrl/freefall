import { clamp } from '../../../core/math';
import { WC } from '../config';
import type { WildField } from '../gen/field';

export type FallKind = 'none' | 'cliff' | 'pit' | 'trip' | 'overhang' | 'impact';

export interface DeathView {
  active: boolean; kind: FallKind; eyeH: number; pitch: number; yaw: number; roll: number; sub: number;
}

export class FallCtrl {
  active = false;
  done = false;
  kind: FallKind = 'none';
  reason = '';
  t = 0;

  private vx = 0; private vy = 0; private vz = 0;
  private eyeH = WC.eye; private p = 0; private yw = 0; private rl = 0;
  private pv = 0; private yv = 0; private rv = 0;
  private bounces = 0; private waterY = 0;

  reset() {
    this.active = this.done = false; this.kind = 'none'; this.reason = ''; this.t = 0;
    this.eyeH = WC.eye; this.bounces = 0;
  }

  start(kind: FallKind, reason: string, yaw: number, grade: number, spd: number, slipR: number, slide: boolean, px = 0, pz = 0, waterY = 0) {
    this.active = true; this.done = false; this.kind = kind; this.reason = reason; this.t = 0;
    this.bounces = 0; this.waterY = waterY;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), sd = Math.random() < 0.5 ? -1 : 1;
    this.eyeH = slide ? WC.eye - WC.tuckDrop : WC.eye;
    this.yw = yaw; this.p = -Math.atan(Math.max(0.24, grade)) * 0.72; this.rl = slipR;

    if (kind === 'cliff') { this.vx = fx * spd * 0.85 + px * 2.5; this.vz = fz * spd * 0.85 + pz * 2.5; this.vy = -1.2; this.pv = -2.4; this.rv = sd * 2.8; this.yv = sd * 1.1; }
    else if (kind === 'pit') { this.vx = fx * spd * 0.25; this.vz = fz * spd * 0.25; this.vy = -3.2; this.pv = -1.6; this.rv = sd * 1.4; this.yv = sd * 0.5; }
    else if (kind === 'trip') { this.vx = fx * spd * 0.78; this.vz = fz * spd * 0.78; this.vy = 1.6; this.pv = -4.2; this.rv = sd * 2.6; this.yv = sd * 0.7; }
    else if (kind === 'overhang') { this.vx = -fx * 2.6; this.vz = -fz * 2.6; this.vy = 0.6; this.pv = 3.9; this.rv = sd * 2.1; this.yv = sd * 0.6; }
    else { this.vx = px * 3.2 - fx * 1.4; this.vz = pz * 3.2 - fz * 1.4; this.vy = 1.1; this.pv = 1.8; this.rv = sd * 3.2; this.yv = sd * 1.4; }
  }

  step(dt: number, pos: { x: number; y: number; z: number }, field: WildField) {
    this.t += dt;
    if (this.kind === 'pit') {
      const inP = pos.y + this.eyeH < this.waterY;
      this.vy -= (inP ? 3.8 : 22) * dt;
      if (inP) { const k = Math.exp(-4 * dt); this.vx *= k; this.vz *= k; this.vy *= k; this.pv *= k; this.rv *= k; }
      pos.x += this.vx * dt; pos.z += this.vz * dt; pos.y = Math.max(field.heightOnly(pos.x, pos.z), pos.y + this.vy * dt);
      this.eyeH += (0.36 - this.eyeH) * Math.min(1, dt * 3.2);
      if (this.t > 1.35) this.done = true;
    } else {
      this.vy -= WC.grav * 0.92 * dt;
      pos.x += this.vx * dt; pos.z += this.vz * dt; pos.y += this.vy * dt;
      const gy = field.heightOnly(pos.x, pos.z);
      if (pos.y <= gy) {
        pos.y = gy;
        if (this.vy < -3.2 && this.bounces < 2) {
          this.vy = -this.vy * 0.28; this.vx *= 0.56; this.vz *= 0.56; this.pv *= 0.45; this.rv *= 0.55; this.bounces++;
        } else {
          this.vy = 0; const k = Math.exp(-5.4 * dt);
          this.vx *= k; this.vz *= k; this.pv *= k; this.rv *= k; this.yv *= k;
        }
      }
      this.eyeH += (0.25 - this.eyeH) * Math.min(1, dt * (this.kind === 'cliff' ? 2.2 : 5.2));
      if (this.t > 1.55 || (this.t > 0.95 && Math.hypot(this.vx, this.vz) < 0.45 && this.vy === 0)) this.done = true;
    }
    this.p = clamp(this.p + this.pv * dt, -1.35, 1.05);
    this.rl = clamp(this.rl + this.rv * dt, -1.48, 1.48);
    this.yw += this.yv * dt;
  }

  view(posY: number): DeathView {
    return {
      active: this.active, kind: this.kind, eyeH: this.eyeH, pitch: this.p, yaw: this.yw, roll: this.rl,
      sub: this.kind === 'pit' ? clamp((this.waterY - (posY + this.eyeH)) * 1.4, 0, 1) : 0,
    };
  }
}
