import * as THREE from 'three';
import { smooth } from '../../core/math';
import { buildCloak, buildHangingLegs } from '../../props/stair';
import { SLOPE, STAIR, type GhostKind } from './config';
import { Actor, groundAt, loadGlb } from './actor';
import type { LampMark } from './flight';

const CEIL = STAIR.height / Math.cos(SLOPE) - 0.5 * STAIR.rise;

class Slot {
  readonly actor: Actor;
  private last = -1e9;
  constructor(scene: THREE.Scene, readonly kind: GhostKind, private want: (aD: boolean, end: boolean, flat: boolean) => boolean, private done: () => void) {
    this.actor = new Actor(kind, scene);
  }
  get seen() { return this.actor.active ? this.actor.alpha : 0; }
  get side() { return this.actor.side; }
  reset() { this.actor.hide(); this.last = -1e9; }

  update(cam: THREE.Vector3, marks: LampMark[], baseDist: number, light: number, time: number, busy: Set<number> | undefined, other: boolean) {
    const a = this.actor; let spawn = false;
    if (!a.active) {
      if (other) return false;
      for (const m of marks) {
        if (!m.hasLamp || m.dead || m.index <= this.last || (!m.isEnd && !m.isFlat && busy?.has(m.index))) continue;
        const d = cam.z - m.pos.z;
        if (d > 13 && d <= 19) {
          this.last = m.index;
          if (this.want(m.afterDark, m.isEnd, m.isFlat)) {
            this.done();
            const g = groundAt(m.pos.z, baseDist);
            a.active = true; a.z = m.isEnd || m.isFlat ? m.pos.z + 0.35 : g.z;
            a.y = m.isEnd || m.isFlat ? m.pos.y - (STAIR.height - 0.5) : g.y;
            a.side = m.side; a.half = g.half; a.jitter(!m.isEnd && !m.isFlat); spawn = true;
          }
          break;
        }
      }
      if (!a.active) return false;
    }
    const d = cam.z - a.z;
    // Subtle ghostly presence: fades in softly at 18m, caps at 0.58 opacity, vanishes by 5.2m before inspection
    const vis = smooth(18.5, 13.5, d) * smooth(5.2, 8.6, d) * (this.kind === 'legs' ? 0.52 : 0.62);
    a.setAlpha(vis);
    const ph = a.phase;
    if (this.kind === 'legs') {
      a.lean = Math.sin(time * 0.7 + ph) * 0.03; a.roll = Math.sin(time * 0.85 + ph) * 0.035;
      a.yOff = Math.sin(time * 0.6 + ph) * 0.015; a.yawX = Math.sin(time * 0.4 + ph) * 0.18;
      a.tint(light, 0.14); a.setGlow(0.02 * vis);
      a.place({ x: -(a.half - 0.42), y: a.y + CEIL - 2.05, z: a.z + 0.12, yaw: -Math.PI / 2 }, a.side === 1);
    } else {
      a.breathe = 1 + Math.sin(time * 1.2 + ph) * 0.01; a.lean = -0.02 + Math.sin(time * 0.7 + ph) * 0.012;
      a.yawX = smooth(16, 8, d) * 0.45; a.xOff = -(1 - vis) * 0.18;
      a.tint(light, 0.12); a.setGlow(0.015 * vis);
      a.place({ x: -(a.half - 0.36), y: a.y - 0.02, z: a.z, yaw: -Math.PI / 2 }, a.side === 1);
    }
    if (d < 5.2) a.hide();
    return spawn;
  }
}

export class Ghosts {
  fear = 0; lastSide: -1 | 1 = 1;
  private baseDist = 0; private cloak: Slot; private legs: Slot;
  private nextZ: number | null = null; private armed: GhostKind | null = null; private lastT: GhostKind | null = null;

  constructor(private scene: THREE.Scene) {
    const chk = (k: GhostKind) => (aD: boolean, end: boolean, flat: boolean) => {
      const ch = k === 'cloak' ? (flat ? 0.35 : end ? 0.28 : 0.12) : (flat ? 0.48 : end ? 0.42 : 0.16);
      if ((end || flat) && (this.armed === k || (this.lastT !== k && Math.random() < ch))) { this.lastT = k; return true; }
      if (this.armed === k && Math.random() < ch) return true;
      if (aD && !this.armed && Math.random() < ch && this.lastT !== k) { this.lastT = k; return true; }
      return false;
    };
    this.cloak = new Slot(scene, 'cloak', chk('cloak'), () => { this.armed = null; });
    this.legs = new Slot(scene, 'legs', chk('legs'), () => { this.armed = null; });
    this.cloak.actor.attachOwn(buildCloak(), false);
    this.legs.actor.attachOwn(buildHangingLegs(), false);
    loadGlb('ghost_cloak.glb', 1.86, g => this.cloak.actor.attachOwn(g, false));
  }

  reset() { this.cloak.reset(); this.legs.reset(); this.nextZ = null; this.armed = null; this.fear = 0; }
  newRun(dz: number) { this.cloak.reset(); this.legs.reset(); this.baseDist += dz; if (this.nextZ !== null) this.nextZ += dz; }

  update(cam: THREE.Vector3, marks: LampMark[], light: number, time: number, busy: Set<number> | undefined, inDark: boolean): GhostKind | null {
    if (this.nextZ === null) this.nextZ = cam.z - THREE.MathUtils.lerp(24, 46, Math.random()) / 1.35;
    else if (!this.armed && cam.z <= this.nextZ) {
      this.armed = this.lastT === 'legs' || Math.random() < 0.55 ? 'cloak' : 'legs';
      this.nextZ = cam.z - THREE.MathUtils.lerp(24, 46, Math.random()) / 1.35;
    }
    let sp: GhostKind | null = null;
    if (this.cloak.update(cam, marks, this.baseDist, light, time, busy, this.legs.actor.active)) { sp = 'cloak'; this.lastSide = this.cloak.side; }
    if (this.legs.update(cam, marks, this.baseDist, light, time, busy, this.cloak.actor.active)) { sp = 'legs'; this.lastSide = this.legs.side; }
    this.fear = Math.min(1, Math.min(1, this.cloak.seen + this.legs.seen) * 0.75 + (inDark ? 0.24 : 0));
    return sp;
  }

  dispose() { this.scene.remove(this.cloak.actor.holder, this.legs.actor.holder); }
}
