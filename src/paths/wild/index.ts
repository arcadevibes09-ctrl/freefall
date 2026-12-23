import * as THREE from 'three';
import { clamp } from '../../core/math';
import { markTut, Run, seenTut } from '../../core/run';
import type { SoundManager } from '../../core/sfx';
import type { Act, PathCard, PathWorld, PostOpts, Telemetry } from '../../core/types';
import { SUN } from '../../gfx/sun';
import { BIOMES, WC, type BiomeDef } from './config';
import { WildField } from './gen/field';
import { WildChunks } from './chunks';
import { SkyDome } from './sky/dome';
import { VistaPeaks } from './sky/peaks';
import { Motes } from './sky/motes';
import { StreamFx } from './water/stream';
import { WildMove } from './move/state';
import { WildRig } from './move/rig';

export class WildPath implements PathWorld {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(WC.fov, 1, 0.12, 680);
  readonly post: PostOpts = { mode: 1, bloom: 0.34, vig: 0.38, warp: 0, grain: 0, sat: 1.12, tint: [0.015, 0.028, 0.048] };

  private biome: BiomeDef = BIOMES[0];
  private field = new WildField(1337);
  private dome!: SkyDome;
  private peaks!: VistaPeaks;
  private motes!: Motes;
  private stream!: StreamFx;
  private chunks!: WildChunks;
  private mv!: WildMove;
  private rig = new WildRig();
  private tut = true;
  private stepD = 0; private wasAir = false; private wasSlide = false; private wasFall = false;

  constructor(readonly run: Run = new Run(), private sfx?: SoundManager) {
    this.scene.add(this.cam);
  }

  private applySun(b: BiomeDef) {
    SUN.col.value.setHex(b.sun);
    SUN.fog.value.setHex(b.fog);
    SUN.fogS.value.setHex(b.fogS);
    SUN.fogD.value = b.fogD;
  }

  init(card: PathCard) {
    this.biome = BIOMES[card.biomeIdx ?? 0] ?? BIOMES[0];
    this.tut = !seenTut('wild');
    this.sfx?.loadFamily('wild');
    this.applySun(this.biome);

    this.dome = new SkyDome(this.biome);
    this.peaks = new VistaPeaks(this.biome);
    this.motes = new Motes(this.biome);
    this.stream = new StreamFx(this.biome, this.field);
    this.chunks = new WildChunks(this.scene, this.biome, this.field);
    this.mv = new WildMove(this.run, this.field);

    this.scene.add(this.dome.mesh, this.peaks.root, this.motes.points, this.stream.points);
    this.reset();
  }

  act(a: Act) {
    if (a === 'jump') this.mv.jump();
    else if (a === 'slide') this.mv.slide();
    else if (a === 'left') { this.mv.turn(-1); this.sfx?.play('turn', 0.35, 1, 0.08); }
    else { this.mv.turn(1); this.sfx?.play('turn', 0.35, 1, 0.08); }
  }

  resize(_w: number, h: number, pr: number) { this.stream?.resize(h, pr); }

  reset() {
    this.field = new WildField((Math.random() * 10000) | 0);
    this.chunks.setField(this.field);
    this.stream.setField(this.field);
    this.mv.setField(this.field);
    this.rig.reset();
    this.run.reset();
    this.stepD = 0; this.wasAir = this.wasSlide = this.wasFall = false;
    this.chunks.sync(this.mv.x, this.mv.z);
  }

  private nextCue(): string {
    const m = this.mv;
    if (!this.tut || m.dist >= WC.tutDist || m.fall.active || this.run.dead) return '';
    if (m.turnDir !== 0) return m.turnDir < 0 ? 'LEFT' : 'RIGHT';
    const fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw);
    for (const c of this.chunks.queryNear(m.x, m.z)) {
      const dx = c.x - m.x, dz = c.z - m.z, ah = dx * fx + dz * fz;
      if (ah > 1.2 && ah < 10.5 && Math.abs(dx * -fz + dz * fx) < c.r + 1.1) {
        if (c.act === 'slide') return 'DOWN';
        if (c.act === 'jump') return 'UP';
      }
    }
    const { pit, dist } = this.field.hazards.nearestPit(m.x + fx * 6, m.z + fz * 6);
    if (pit && dist < pit.r + 2.4) return 'DODGE';
    return m.dist < 16 ? 'UP · DODGE · DOWN' : '';
  }

  step(dt: number, raw: number, t: number): Telemetry {
    SUN.time.value = t;
    const m = this.mv, sp = clamp((m.speed - WC.minSpd) / (WC.hardSpd - WC.minSpd), 0, 1);

    if (dt > 0) {
      if (this.tut && m.dist >= WC.tutDist) { this.tut = false; markTut('wild'); }
      m.step(dt, this.chunks);
      this.chunks.sync(m.x, m.z);

      if (m.justHit) { this.sfx?.impact(false); if (m.hitWater) this.sfx?.splash(); }
      const air = m.mode === 'air', sl = m.slideT > 0;
      if (!this.wasAir && air) this.sfx?.play('jump', 0.6, 1, 0.08);
      if (this.wasAir && !air) this.sfx?.play('land', 0.68, 1, 0.08);
      if (!this.wasSlide && sl) this.sfx?.play('slide', 0.6, 1, 0.06);
      if (m.inWater) this.sfx?.splash();
      if (!air && !sl && !m.fall.active) {
        this.stepD += m.speed * dt;
        if (this.stepD >= 1.55) { this.stepD = 0; this.sfx?.step('step_gravel', sp); }
      }
      if (!this.wasFall && m.fall.active) {
        this.wasFall = true;
        this.sfx?.impact(m.fall.kind === 'cliff' || m.fall.kind === 'trip');
        if (m.fall.kind === 'pit') this.sfx?.splash();
      }
      this.wasAir = air; this.wasSlide = sl;
      this.sfx?.updateAmbience('wind_alpine', this.run.dead ? 0.05 : 0.14 + sp * 0.22);
      this.sfx?.updateSecondaryAmbience('river', m.inWater ? 0.48 : 0.08);
      this.sfx?.updateVitals(dt, sp, m.onCliff || m.inSw ? 0.55 : 0);
    }

    this.rig.update(raw, this.cam, m, this.run.paused);
    this.dome.update(this.cam.position);
    this.peaks.update(this.cam.position);
    this.motes.update(this.cam.position);
    this.stream.update(this.cam.position, dt);

    return {
      dist: m.dist, speed: m.speed, zone: this.biome.label,
      danger: m.onCliff || m.inSw ? 0.72 : 0, cue: this.nextCue(),
      lives: this.run.lives, maxLives: this.run.maxLives, paused: this.run.paused,
    };
  }

  dispose() {
    this.sfx?.stopAmbience();
    this.chunks?.dispose(); this.stream?.dispose();
    this.dome?.dispose(); this.peaks?.dispose(); this.motes?.dispose();
  }
}
export { WildPath as WildWorld };
