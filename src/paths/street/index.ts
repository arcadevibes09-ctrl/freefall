import { buildCityTurnSign } from '../../props/city';
import * as THREE from 'three';
import { clamp, wrap } from '../../core/math';
import { markTut, Run, seenTut } from '../../core/run';
import type { SoundManager } from '../../core/sfx';
import type { Act, PathCard, PathWorld, PostOpts, Telemetry } from '../../core/types';
import { cfg } from './config';
import { U } from './core/Textures';
import { Level } from './world/Level';
import type { LightSpot } from './world/Builder';
import { Atmosphere } from './world/Atmosphere';
import { Clouds } from './world/Clouds';
import { Runner } from './player/Runner';
import { CameraRig } from './player/CameraRig';

interface Slot { light: THREE.PointLight; spot: LightSpot | null; next: LightSpot | null; }
const SUN_OFF = new THREE.Vector3(26, 32, 18);

export class StreetPath implements PathWorld {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(cfg.fov, 1, 0.14, 340);
  readonly post: PostOpts = { mode: 0, bloom: 0.26, vig: 0.24, warp: 0.08, grain: 0, sat: 0.72, tint: [0.08, 0.13, 0.2] };

  private hemi = new THREE.HemisphereLight(0x6f7c8a, 0x0c0f14, 0.54);
  private dir = new THREE.DirectionalLight(0xcfe0ee, 0.58);
  private slots: Slot[] = [];
  private atmos: Atmosphere;
  private clouds: Clouds;
  private base: Set<THREE.Object3D>;
  private level!: Level;
  private runner!: Runner;
  private rig!: CameraRig;

  private slow = 0;
  private prevHead = 0;
  private tut = true;
  private wanted: LightSpot[] = [];
  private wDist: number[] = [];
  private wSet = new Set<LightSpot>();
  private claimed = new Set<LightSpot>();
  private signScan = 1;
  private signGroup = new THREE.Group();
  private signs: { idx: number; obj: THREE.Group }[] = [];

  constructor(readonly run: Run = new Run(), private sfx?: SoundManager) {
    this.dir.position.set(22, 34, 16);
    this.scene.add(this.cam, this.hemi, this.dir, this.dir.target);
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffb454, 0, 21, 1.5);
      this.scene.add(light);
      this.slots.push({ light, spot: null, next: null });
    }
    this.atmos = new Atmosphere(this.scene, this.hemi, this.dir);
    this.clouds = new Clouds(this.scene);
    this.scene.add(this.signGroup);
    this.base = new Set(this.scene.children);
  }

  private spdPct(sp: number) { return clamp((sp - 2) / Math.max(0.1, cfg.maxSpeed * 1.25 - 2), 0, 1); }

  private clearWorld() {
    for (const ch of [...this.scene.children]) {
      if (this.base.has(ch)) continue;
      this.scene.remove(ch);
      ch.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
    }
    for (const s of this.slots) { s.light.intensity = 0; s.spot = s.next = null; }
  }

  init(_card: PathCard) {
    cfg.autoPlay = false;
    this.tut = !seenTut('street');
    this.sfx?.loadFamily('street');
    this.reset();
  }

  reset() {
    this.clearWorld();
    this.level = new Level(this.scene);
    this.runner = new Runner(this.level);
    this.runner.manualMode = true;
    this.rig = new CameraRig();
    this.rig.onStep = () => this.sfx?.step(this.runner.surface === 'metal' ? 'step_metal' : 'step_concrete', this.spdPct(this.runner.speed));
    this.run.reset();
    this.slow = this.prevHead = 0;
    this.post.warp = 0.08; this.post.grain = 0;
    this.signGroup.clear(); this.signs.length = 0; this.signScan = 1;
    this.syncTurnSigns();
  }

  act(a: Act) {
    if (this.run.dead) return;
    if (a === 'jump') { this.runner.triggerJump(); this.sfx?.play('jump', 0.6, 1.04, 0.08); }
    else if (a === 'slide') { this.runner.triggerSlide(); this.sfx?.play('slide', 0.68, 0.98, 0.06); }
    else { this.runner.triggerTurn(a === 'left' ? -1 : 1); this.sfx?.play('turn', 0.42, 1, 0.06); }
  }


  private syncTurnSigns() {
    const P = this.level.pts;
    if (P.length < 6) return;
    const hAt = (idx: number) => {
      if (idx < 0 || idx >= P.length - 1) return null;
      const dx = P[idx + 1].p.x - P[idx].p.x, dz = P[idx + 1].p.z - P[idx].p.z;
      return Math.hypot(dx, dz) < 0.04 ? null : Math.atan2(dx, -dz);
    };
    let k = Math.max(1, this.signScan), prev = hAt(k - 1);
    while (k < P.length - 2) {
      const h = hAt(k);
      if (h === null) { k++; continue; }
      if (prev === null) { prev = h; k++; continue; }
      const d0 = wrap(h - prev);
      if (Math.abs(d0) > 0.055) {
        const sIdx = k, entryH = prev;
        let tot = d0, lastH = h, eIdx = k + 1, m = k + 1;
        while (m < P.length - 2) {
          const hm = hAt(m);
          if (hm === null) { m++; continue; }
          const dm = wrap(hm - lastH);
          if (Math.abs(dm) > 0.04 && (dm === 0 || dm * tot > 0)) {
            tot += dm; lastH = hm; eIdx = m + 1; m++;
            if (Math.abs(tot) >= 1.48) { const nh = hAt(m); if (nh !== null && Math.abs(wrap(nh - lastH)) < 0.04) break; }
          } else break;
        }
        if (Math.abs(tot) > 0.95) {
          const dir: -1 | 1 = tot > 0 ? 1 : -1;
          const p0 = P[sIdx].p, p1 = P[Math.min(eIdx, P.length - 1)].p;
          const fx = Math.sin(entryH), fz = -Math.cos(entryH), rx = Math.cos(entryH), rz = Math.sin(entryH);
          const fwdD = clamp((p1.x - p0.x) * fx + (p1.z - p0.z) * fz + 0.45, 1.8, 3.4);
          if (((sIdx * 2654435761) >>> 0) % 100 > 38) { k = Math.max(eIdx, k + 1); prev = hAt(k - 1) ?? wrap(entryH + dir * (Math.PI / 2)); continue; }
          const sign = buildCityTurnSign(dir, P[sIdx]?.zone ?? 'street');
          sign.position.set(p0.x + fx * fwdD - rx * dir * 0.58, p0.y, p0.z + fz * fwdD - rz * dir * 0.58);
          sign.rotation.y = -entryH;
          this.signGroup.add(sign);
          this.signs.push({ idx: eIdx, obj: sign });
          k = Math.max(eIdx, k + 1); prev = hAt(k - 1) ?? wrap(entryH + dir * (Math.PI / 2)); continue;
        }
      }
      prev = h; k++;
    }
    this.signScan = Math.max(this.signScan, k);
    while (this.signs.length && this.signs[0].idx < this.runner.i - 18) {
      const old = this.signs.shift()!;
      this.signGroup.remove(old.obj);
    }
  }

  private updateLights(raw: number) {
    const spots = this.level.b.lightSpots, maxR = 17.5, maxR2 = maxR * maxR;
    this.wanted.length = this.wDist.length = 0; this.wSet.clear(); this.claimed.clear();
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i], d2 = s.p.distanceToSquared(this.runner.pos);
      if (d2 >= maxR2) continue;
      if (this.wanted.length < 3 || d2 < this.wDist[this.wDist.length - 1]) {
        let p = this.wanted.length < 3 ? (this.wanted.push(s), this.wDist.push(d2), this.wanted.length - 1) : (this.wanted[2] = s, this.wDist[2] = d2, 2);
        while (p > 0 && this.wDist[p] < this.wDist[p - 1]) {
          [this.wanted[p - 1], this.wanted[p]] = [this.wanted[p], this.wanted[p - 1]];
          [this.wDist[p - 1], this.wDist[p]] = [this.wDist[p], this.wDist[p - 1]];
          p--;
        }
      }
    }
    this.wanted.forEach(s => this.wSet.add(s));
    this.slots.forEach(sl => { if (sl.spot && this.wSet.has(sl.spot)) { this.claimed.add(sl.spot); sl.next = null; } });
    this.slots.forEach(sl => {
      if (sl.spot && this.wSet.has(sl.spot)) return;
      sl.next = this.wanted.find(w => !this.claimed.has(w)) ?? null;
      if (sl.next) this.claimed.add(sl.next);
    });
    const kUp = 1 - Math.exp(-raw / 0.14), kDn = 1 - Math.exp(-raw / 0.08);
    for (const sl of this.slots) {
      if (sl.spot && this.wSet.has(sl.spot)) {
        const fade = clamp((maxR - Math.sqrt(sl.spot.p.distanceToSquared(this.runner.pos))) / 7, 0, 1);
        sl.light.intensity += (sl.spot.intensity * 1.65 * fade - sl.light.intensity) * kUp;
      } else {
        sl.light.intensity += -sl.light.intensity * kDn;
        if (sl.light.intensity < 0.03) {
          sl.light.intensity = 0; sl.spot = sl.next; sl.next = null;
          if (sl.spot) { sl.light.position.copy(sl.spot.p); sl.light.color.set(sl.spot.color); }
        }
      }
    }
  }

  step(dt: number, raw: number, t: number): Telemetry {
    U.uTime.value = t;
    const r = this.runner, sp = this.spdPct(r.speed);
    let cue = '';

    if (dt > 0) {
      if (this.tut && r.distance >= 100) { this.tut = false; markTut('street'); }
      if (this.slow > 0) this.slow = Math.max(0, this.slow - dt * 0.14);
      r.update(dt * (1 - this.slow * 0.42));

      if (r.launched) this.sfx?.play('jump', 0.66, 1, 0.08);
      if (r.offCourseEvent) {
        const ev = r.offCourseEvent; r.offCourseEvent = null;
        const res = this.run.hit(ev.reason);
        if (res === 'dead') this.sfx?.impact(ev.isFall);
        else if (res === 'hurt') { this.slow = 0.62; r.speed = Math.max(cfg.speed * 0.75, r.speed * 0.5); r.recoverAfterHit(); this.sfx?.impact(false); }
        else r.recoverAfterHit();
      }

      const up = r.findUpcomingTurn(10.5);
      if (this.tut && r.distance < 100) {
        if (up && up.dist < 8.5 && up.dist > 1.8) cue = up.dir < 0 ? 'LEFT' : 'RIGHT';
        else if (r.airAhead < 6) cue = 'UP';
        else if (r.distance < 12) cue = 'UP · DODGE · DOWN';
      }

      const air = r.air || r.manualAir;
      const preset = this.atmos.update(r.zone, dt, this.cam.position, r.pos.y, r.heading, r.distance, air);
      this.rig.update(dt, r, this.cam, preset);
      U.uCamPos.value.copy(this.cam.position);
      this.clouds.update(dt, r.pos, r.heading, r.zone, r.pos.y);

      this.post.warp += ((air ? 0.12 : 0.08) - this.post.warp) * Math.min(1, 5.5 * dt);
      const dH = Math.abs(wrap(r.heading - this.prevHead)); this.prevHead = r.heading;
      const gTgt = Math.max(clamp((dH / Math.max(dt, 0.001) - 0.65) / 1.8, 0, 1) * 0.7, air ? 0.85 : clamp((r.danger - 0.35) / 0.65, 0, 1)) * 0.032;
      this.post.grain += (gTgt - this.post.grain) * (1 - Math.exp(-dt / (gTgt > this.post.grain ? 0.22 : 0.85)));
      this.post.vig = this.rig.vignette;
      this.post.sat = this.atmos.grade.sat;
      this.post.bloom = this.atmos.grade.bloom;
      this.post.tint = [this.atmos.grade.tintR, this.atmos.grade.tintG, this.atmos.grade.tintB];

      const land = Math.max(r.landStrength, r.manualLandStrength);
      if (land > 0) this.sfx?.play('land', Math.min(0.9, 0.42 + land * 0.38), 1, 0.08);
      const exp = r.zone === 'fire' || r.zone === 'leap' || r.zone === 'bridge' || r.zone === 'construction' || r.zone === 'canal' || r.zone === 'cloudwall';
      this.sfx?.updateAmbience('city_wind', (0.08 + sp * 0.2) * (exp ? 1 : 0.32));
      this.sfx?.updateVitals(dt, sp, r.danger);
    } else {
      const preset = this.atmos.update(r.zone, raw, this.cam.position, r.pos.y, r.heading, r.distance, false);
      this.rig.update(0, r, this.cam, preset);
      U.uCamPos.value.copy(this.cam.position);
      this.clouds.update(raw, r.pos, r.heading, r.zone, r.pos.y);
      this.post.vig = this.rig.vignette; this.post.sat = this.atmos.grade.sat; this.post.bloom = this.atmos.grade.bloom;
      this.post.tint = [this.atmos.grade.tintR, this.atmos.grade.tintG, this.atmos.grade.tintB];
      this.sfx?.updateAmbience('city_wind', 0.03);
    }

    this.syncTurnSigns();
    this.updateLights(raw);
    this.dir.target.position.copy(r.pos);
    this.dir.position.copy(r.pos).add(SUN_OFF);

    return { dist: r.distance, speed: r.speed, zone: this.level.pts[r.i]?.tag ?? r.zone.toUpperCase(), danger: r.danger, cue, lives: this.run.lives, maxLives: this.run.maxLives, paused: this.run.paused };
  }

  dispose() { this.sfx?.stopAmbience(); this.signGroup.clear(); this.clearWorld(); this.scene.remove(this.signGroup); this.scene.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); }
}

export { StreetPath as StreetWorld };
