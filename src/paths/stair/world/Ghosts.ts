import * as THREE from 'three';
import { cfg, editor, director, isGhostKind, GhostKind, STAIR, SLOPE } from '../config';
import { Actor, ModelSpec, loadModel, smooth, ground } from './Actor';
import { getProceduralModel } from './ProceduralModels';

// Realistic human-scale 1.88m Cloak Ghost (no longer towering into the ceiling)
const CLOAK_GLB: ModelSpec = { file: 'ghost_cloak.glb', height: 1.88, emissive: true };

const LAMP_IN: [number, number] = [17.0, 13.0];
const LAMP_OUT: [number, number] = [2.8, 5.4];
const LAMP_SPAWN: [number, number] = [12.0, 17.0];
const LAMP_INSET = 0.42;
const CEIL_VERT = STAIR.height / Math.cos(SLOPE) - 0.5 * STAIR.rise;

const DREAD_WEIGHT = 0.08;
const DREAD_SECONDS = 4.5;

const PREVIEW_DZ = 4.0;
const PREVIEW_GLOW = 0.45;

interface Mark {
  index: number; hasLamp: boolean; dead: boolean; afterDark: boolean; isEnd?: boolean; isFlat?: boolean; side: -1 | 1; pos: THREE.Vector3;
}

function placeGhost(a: Actor) {
  if (a.kind === 'legs') {
    // Feet hang ~2.06m above the floor while the upper gown rises completely into the ~3.78m ceiling
    a.place(
      {
        x: -(a.half - 0.52),
        y: a.y + CEIL_VERT - 1.72,
        z: a.z + 0.15,
        yaw: -Math.PI / 2,
      },
      a.side === 1,
    );
    return;
  }
  a.place(
    {
      x: -(a.half - LAMP_INSET),
      y: a.y - 0.02,
      z: a.z,
      yaw: -Math.PI / 2,
    },
    a.side === 1,
  );
}

function alive(a: Actor, time: number, camZ: number, kind: GhostKind, light: number) {
  const ph = a.phase;
  const d = camZ - a.z;
  const near = smooth(16, 7, d);
  if (kind === 'legs') {
    a.breathe = 1;
    a.lean = Math.sin(time * 0.85 + ph) * 0.04;
    a.roll = Math.sin(time * 1.05 + ph) * 0.05;
    a.yOff = Math.sin(time * 0.75 + ph) * 0.02;
    a.yawX = Math.sin(time * 0.50 + ph) * 0.26;
    a.xOff = 0;
    a.tint(light, 0.26);
    a.setGlow(0.32 * a.alpha);
    return;
  }
  a.breathe = 1 + Math.sin(time * 1.4 + ph) * 0.01;
  a.lean = -0.02 + Math.sin(time * 0.75 + ph) * 0.015;
  a.yOff = 0;
  a.yawX = near * 0.65;
  a.xOff = -(1 - a.alpha) * 0.20;
  a.tint(light, 0.24);
  a.setGlow(0.16 * a.alpha);
}

class LampGhost {
  readonly actor: Actor;
  private last = -1e9;

  constructor(
    scene: THREE.Scene,
    readonly kind: GhostKind,
    private want: (afterDark: boolean, isEnd: boolean, isFlat: boolean) => boolean,
    private done: () => void,
  ) {
    this.actor = new Actor(kind, scene);
  }

  get seen() { return this.actor.active ? this.actor.alpha : 0; }
  get side() { return this.actor.side; }

  reset() {
    this.actor.hide();
    this.last = -1e9;
  }

  update(
    cam: THREE.Vector3,
    marks: Mark[],
    baseDist: number,
    light: number,
    time: number,
    busyChunks?: Set<number>,
    otherActive = false,
  ): boolean {
    const a = this.actor;
    if (!a.ready) return false;
    let justSpawned = false;

    if (!a.active) {
      if (otherActive) return false;
      for (const m of marks) {
        if (!m.hasLamp || m.dead || m.index <= this.last) continue;
        if (!m.isEnd && !m.isFlat && busyChunks && busyChunks.has(m.index)) continue;
        const d = cam.z - m.pos.z;
        if (d > LAMP_SPAWN[0] && d <= LAMP_SPAWN[1]) {
          this.last = m.index;
          if (this.want(m.afterDark, !!m.isEnd, !!m.isFlat)) {
            this.done();
            const g = ground(m.pos.z, baseDist);
            a.active = true;
            a.z = (m.isEnd || m.isFlat) ? m.pos.z + 0.30 : g.z;
            a.y = (m.isEnd || m.isFlat) ? (m.pos.y - (STAIR.height - 0.50)) : g.y;
            a.side = m.side;
            a.half = g.half;
            a.jitter(!m.isEnd && !m.isFlat);
            justSpawned = true;
          }
          break;
        }
      }
      if (!a.active) return false;
    }

    const d = cam.z - a.z;
    a.setAlpha(smooth(LAMP_IN[0], LAMP_IN[1], d) * smooth(LAMP_OUT[0], LAMP_OUT[1], d));
    alive(a, time, cam.z, this.kind, light);
    placeGhost(a);
    if (d < LAMP_OUT[0]) a.hide();

    return justSpawned;
  }
}

export class Ghosts {
  fear = 0;
  lastSide: -1 | 1 = 1;
  private baseDist = 0;
  private cloak: LampGhost;
  private legs: LampGhost;
  private nextZ: number | null = null;
  private armed: GhostKind | null = null;
  private lastType: GhostKind | 'dread' | null = null;
  private dreadUntil = 0;
  private pinned: Actor | null = null;

  constructor(scene: THREE.Scene, _renderer: THREE.WebGLRenderer, _camera: THREE.Camera) {
    const check = (kind: GhostKind) => (afterDark: boolean, isEnd: boolean, isFlat: boolean) => {
      const chance = kind === 'cloak'
        ? (isFlat ? 0.30 : isEnd ? 0.24 : 0.08)
        : (isFlat ? 0.78 : isEnd ? 0.68 : 0.24);
      if (isFlat || isEnd) {
        if (this.armed === kind || (this.lastType !== kind && Math.random() < chance)) {
          this.lastType = kind;
          return true;
        }
        return false;
      }
      if (this.armed === kind && Math.random() < chance) return true;
      if (afterDark && this.armed === null && Math.random() < chance && this.lastType !== kind) {
        this.lastType = kind;
        return true;
      }
      return false;
    };

    this.cloak = new LampGhost(scene, 'cloak', check('cloak'), () => this.eventDone());
    this.legs  = new LampGhost(scene, 'legs',  check('legs'),  () => this.eventDone());

    this.cloak.actor.attachOwn(getProceduralModel('cloak'), true);
    this.legs.actor.attachOwn(getProceduralModel('legs'), true);

    loadModel(CLOAK_GLB, tpl => { this.cloak.actor.attachOwn(tpl, true); });
  }

  holders(): THREE.Object3D[] {
    return [this.cloak.actor.holder, this.legs.actor.holder].filter(h => h.visible);
  }

  private clearAll() {
    this.cloak.reset();
    this.legs.reset();
  }

  reset() {
    this.clearAll();
    this.nextZ = null;
    this.armed = null;
    this.dreadUntil = 0;
    this.pinned = null;
    this.fear = 0;
  }

  newRun(zShift: number) {
    this.clearAll();
    this.pinned = null;
    this.baseDist += zShift;
    if (this.nextZ !== null) this.nextZ += zShift;
  }

  private preview(cam: THREE.Vector3) {
    const kind = editor.kind as GhostKind;
    const a = kind === 'cloak' ? this.cloak.actor : this.legs.actor;
    if (!this.pinned) this.clearAll();
    else if (this.pinned !== a) this.pinned.hide();
    if (!a.ready) return;
    const ahead = cam.z - a.z;
    if (!a.active || ahead < 2.2 || ahead > 9) {
      const g = ground(cam.z - PREVIEW_DZ, this.baseDist);
      a.active = true;
      a.z = g.z; a.y = g.y; a.half = g.half; a.side = -1;
      a.jitter(false);
    }
    this.pinned = a;
    a.setAlpha(1);
    a.setGlow(PREVIEW_GLOW);
    a.resetLife();
    placeGhost(a);
    this.fear = 0;
  }

  update(
    cam: THREE.Vector3,
    marks: Mark[],
    light = 0xffe2b8,
    time = performance.now() / 1000,
    busyChunks?: Set<number>,
    inDark = false,
  ): GhostKind | null {
    if (editor.pin && isGhostKind(editor.kind)) {
      this.preview(cam);
      return null;
    }
    if (this.pinned) {
      this.clearAll();
      this.pinned = null;
    }
    if (!cfg.ghosts) {
      this.clearAll();
      this.fear = 0;
      return null;
    }

    this.direct(cam);

    let spawned: GhostKind | null = null;
    if (this.cloak.update(cam, marks, this.baseDist, light, time, busyChunks, this.legs.actor.active)) {
      spawned = 'cloak'; this.lastSide = this.cloak.side;
    }
    if (this.legs.update(cam, marks, this.baseDist, light, time, busyChunks, this.cloak.actor.active)) {
      spawned = 'legs'; this.lastSide = this.legs.side;
    }

    const lamp = Math.min(1, this.cloak.seen + this.legs.seen);
    const darkTension = inDark ? 0.24 : 0;
    this.fear = Math.min(1, lamp * 0.65 + this.dreadFear() + darkTension);

    return spawned;
  }

  private schedule(z: number) {
    const density = Math.max(0.1, cfg.ghostDensity);
    this.nextZ = z - THREE.MathUtils.lerp(cfg.eventMin, cfg.eventMax, Math.random()) / density;
  }

  private eventDone() { this.armed = null; }

  private pick(): GhostKind | 'dread' {
    const all: [GhostKind | 'dread', number][] = [
      ['cloak', cfg.farGhostChance],
      ['legs', cfg.legsGhostChance],
      ['dread', DREAD_WEIGHT],
    ];
    const pool = all.filter(([k, w]) => k !== this.lastType && w > 0);
    const sum = pool.reduce((s, [, w]) => s + w, 0);
    if (sum <= 0) return 'dread';
    let r = Math.random() * sum;
    for (const [k, w] of pool) { r -= w; if (r <= 0) return k; }
    return pool[pool.length - 1][0];
  }

  private trigger(type: GhostKind | 'dread', z: number) {
    this.lastType = type;
    this.schedule(z);
    if (type === 'dread') {
      this.dreadUntil = performance.now() + DREAD_SECONDS * 1000;
      this.armed = null;
    } else {
      this.armed = type;
    }
  }

  private dreadFear() {
    const left = (this.dreadUntil - performance.now()) / 1000;
    if (left <= 0) return 0;
    return 0.6 * Math.min(1, (DREAD_SECONDS - left) / 1) * Math.min(1, left / 2);
  }

  private direct(cam: THREE.Vector3) {
    if (director.force) {
      const f = director.force;
      director.force = null;
      this.trigger(f, cam.z);
      return;
    }
    if (this.nextZ === null) { this.schedule(cam.z); return; }
    if (this.armed === null && cam.z <= this.nextZ && performance.now() > this.dreadUntil) {
      this.trigger(this.pick(), cam.z);
    }
  }
}
