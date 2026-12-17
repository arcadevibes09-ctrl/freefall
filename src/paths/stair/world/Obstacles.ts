import * as THREE from 'three';
import { cfg, ObsKind, STAIR, treadTop } from '../config';
import { Rng } from '../core/rng';
import { Actor, Template, ground, smooth, samplePoints, applyDimReadability, harmonizeMaterials, DIM_READ } from './Actor';
import {
  getProceduralModel,
  buildDetailedSkullGeo,
  buildDetailedFemurGeo,
  buildRibcageGeo,
  buildWallGashGroup,
  updateMoltenTime,
  AXE_PIVOT_LEN,
  AXE_BOTTOM_DROP,
} from './ProceduralModels';
import { RiftGate } from './RiftGate';

export type Mode = 'jump' | 'slide';
type ObsType = 'ossuary' | 'riseStep' | 'hellAxe' | 'wallAxe' | 'gap';

const CLEAR: [number, number] = [18, 25];
const FX_AHEAD = 76;
const FIRST_AT = 20;
const LAST_CLEAR = 24;
const BEHIND = 12;
const SKULL_CAP = 120;
const BONE_CAP = 260;
const RIB_CAP = 24;

interface Base { x: number; y: number; z: number; yaw: number }
interface Item {
  a: Actor;
  base: Base;
  mirror: boolean;
  gash?: THREE.Group;
  gash2?: THREE.Group;
  twitchSeed: number;
  stuckAngle: number;
  half: number;
  swungTime: number;
  released: boolean;
}
interface SkullInst {
  x: number; y: number; z: number;
  rx: number; ry: number; rz: number;
  sc: number; r: number; h: number; shade: number;
  rollDelay: number; rollDist: number; rollProg: number; rollSpd: number;
  z0: number; y0: number; rx0: number; rz0: number;
}
interface BoneInst {
  x: number; y: number; z: number;
  rx: number; ry: number; rz: number;
  sc: number; r: number; shade: number;
  rollDelay: number; rollDist: number; rollProg: number; rollSpd: number;
  z0: number; y0: number; rx0: number;
}
interface RibInst { x: number; y: number; z: number; rx: number; ry: number; rz: number; sc: number; }

export interface Plan {
  t: number; type: ObsType; seed: number; flip: boolean;
  mode: Mode; cs: number; ce: number;
  h: number;
  rows: number; len: number;
  hasCeilHole: boolean;
  willLoose: boolean;
  isSwinging: boolean;
  items: Item[] | null;
  sk: SkullInst[] | null;
  bn: BoneInst[] | null;
  rb: RibInst[] | null;
}

const D = STAIR.depth;
const R_STEP = STAIR.rise;
const body = new THREE.Box3();
const Mi = new THREE.Matrix4(), Qi = new THREE.Quaternion(), Ei = new THREE.Euler(), Vp = new THREE.Vector3(), Vs = new THREE.Vector3();
const tmpCol = new THREE.Color();

export interface Mark { index: number; hasLamp: boolean; dead: boolean; afterDark: boolean; isEnd?: boolean; side: -1 | 1; pos: THREE.Vector3; }

function smoothStairY(z: number): number {
  const s = Math.max(0, -z / D);
  const idx = Math.floor(s);
  return treadTop(idx) - R_STEP * smooth(0.72, 1.0, s - idx);
}

class InstPool {
  readonly mesh: THREE.InstancedMesh;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, cap: number, kind: string) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.04 });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.userData.kind = kind;
    applyDimReadability(this.mesh);
    scene.add(this.mesh);
  }
}

export class Obstacles {
  riftProximity = 0;

  private tpl = new Map<ObsKind, Template>();
  private free = new Map<ObsKind, Actor[]>();
  private gashFree: THREE.Group[] = [];
  private skullPool: InstPool;
  private bonePool: InstPool;
  private ribPool: InstPool;
  private ossuaryDirty = false;
  private plan: Plan[] = [];
  private pitHoleSet = new Set<number>();
  private obsChunkSet = new Set<number>();
  private baseDist = 0;
  private styleHex = 0xe6c896;
  private riftLights: THREE.PointLight[] = [];
  private riftOf = new Map<Plan, RiftGate>();
  private riftFree: RiftGate[] = [];

  constructor(private scene: THREE.Scene, _renderer: THREE.WebGLRenderer) {
    for (let i = 0; i < 2; i++) {
      const L = new THREE.PointLight(0x8a1e0e, 0, 4.2, 2.2);
      scene.add(L);
      this.riftLights.push(L);
    }

    this.skullPool = new InstPool(scene, buildDetailedSkullGeo(), SKULL_CAP, 'ossuary');
    this.bonePool  = new InstPool(scene, buildDetailedFemurGeo(), BONE_CAP, 'ossuary');
    this.ribPool   = new InstPool(scene, buildRibcageGeo(), RIB_CAP, 'ossuary');

    for (const kind of ['riseStep', 'hellAxe', 'wallAxe'] as ObsKind[]) {
      const t = getProceduralModel(kind);
      const sp = samplePoints(t.root, 200);
      t.pts = sp.pts;
      t.hitR = Math.max(0.02, sp.cell * 0.5);
      if (kind !== 'riseStep') applyDimReadability(t.root, this.styleHex);
      this.tpl.set(kind, t);
    }
  }

  setStyleLight(hex: number) {
    this.styleHex = hex;
    for (const [k, t] of this.tpl) {
      if (k !== 'riseStep') harmonizeMaterials(t.root, hex);
    }
    harmonizeMaterials(this.skullPool.mesh, hex);
    harmonizeMaterials(this.bonePool.mesh, hex);
    harmonizeMaterials(this.ribPool.mesh, hex);
  }

  setClipFade(on: boolean) { DIM_READ.nearOn.value = on ? 1 : 0; }
  occupiedChunks(): Set<number> { return this.obsChunkSet; }

  holders(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const p of this.plan) if (p.items) for (const it of p.items) if (it.a.holder.visible) out.push(it.a.holder);
    if (this.skullPool.mesh.visible) out.push(this.skullPool.mesh);
    if (this.bonePool.mesh.visible) out.push(this.bonePool.mesh);
    return out;
  }

  makePlan(stairSteps: number, baseDist: number, litChunks?: boolean[]): Plan[] {
    const out: Plan[] = [];
    if (!cfg.obstacles) return out;
    const rng = new Rng((Math.random() * 1e9) | 0);
    const end = stairSteps - LAST_CLEAR;
    const N = STAIR.stepsPerChunk;

    const isChunkLit = (ci: number) => {
      if (!litChunks || !litChunks.length) return true;
      return ci >= 0 && ci < litChunks.length && litChunks[ci];
    };

    /** Snaps candidate strictly to the bright center (steps 4..7) of a guaranteed LIT chunk—ZERO obstacles in the dark! */
    const snapToLit = (step: number): number => {
      if (!litChunks || !litChunks.length) return Math.round(step);
      let s = Math.round(step);
      while (s < end) {
        const ci = Math.floor(s / N);
        if (isChunkLit(ci)) {
          const local = s - ci * N;
          if (local < 3) return ci * N + 4;
          if (local > 7) {
            if (isChunkLit(ci + 1)) return (ci + 1) * N + 4;
            return ci * N + 6;
          }
          return s;
        }
        s = (ci + 1) * N + 4;
      }
      return end + 10;
    };

    const modeOf: Record<ObsType, Mode> = {
      ossuary:  'jump',
      riseStep: 'jump',
      gap:      'jump',
      hellAxe:  'slide',
      wallAxe:  'slide',
    };

    const make = (type: ObsType, m: number, d: number): Plan => {
      const p: Plan = {
        t: m, type, seed: (rng.next() * 1e9) | 0, flip: rng.next() < 0.5, mode: modeOf[type],
        cs: 0, ce: 0, h: 0.48, rows: 3, len: 0,
        hasCeilHole: type === 'hellAxe',
        willLoose: (type === 'hellAxe' || type === 'wallAxe') ? rng.next() < 0.5 : false,
        isSwinging: false,
        items: null, sk: null, bn: null, rb: null,
      };
      if (type === 'ossuary') {
        p.rows = 3; p.h = 0.52;
        p.cs = m - 0.80; p.ce = m + p.rows + 0.50;
      } else if (type === 'riseStep') {
        p.h = 0.66;
        p.cs = m - 0.70; p.ce = m + 1.45;
      } else if (type === 'hellAxe' || type === 'wallAxe') {
        p.h = 0.26;
        p.cs = m - 1.1; p.ce = m + 1.9;
      } else {
        const minLen = Math.max(3, Math.round(THREE.MathUtils.lerp(cfg.gapMin, cfg.gapMax - 1, d)));
        const maxLen = Math.max(minLen, Math.round(THREE.MathUtils.lerp(cfg.gapMin + 1, cfg.gapMax, d)));
        p.len = rng.int(minLen, maxLen);
        p.h = 0.14; p.cs = m - 0.45; p.ce = m + p.len + 0.45;
      }
      return p;
    };

    const pickType = (d: number, last: ObsType | null, prefer: Mode | null): ObsType => {
      const pool: { weight: number; type: ObsType }[] = [
        { type: 'riseStep', weight: 22 },
        { type: 'ossuary',  weight: 24 },
        { type: 'gap',      weight: 20 + 6 * d },
        { type: 'hellAxe',  weight: 22 },
        { type: 'wallAxe',  weight: 26 },
      ];
      for (const w of pool) {
        if (w.type === last) w.weight *= 0.15;
        if (w.type === 'gap' && last === 'gap') w.weight = 0;
        if (prefer === 'slide' && modeOf[w.type] === 'jump') w.weight *= 0.06;
        if (prefer === 'jump' && modeOf[w.type] === 'slide') w.weight *= 0.06;
      }
      return rng.weighted(pool).type;
    };

    let t = snapToLit(FIRST_AT);
    let last: ObsType | null = null;
    let prevMode: Mode | null = null;
    let idx = 0;

    while (t < end) {
      const d = THREE.MathUtils.clamp((baseDist + t * D) / cfg.diffDist, 0, 1);
      const n = idx === 0 ? 1 : (rng.next() < 0.72 ? 1 : 2);

      let cursor = t;
      let lastPlan: Plan | null = null;
      for (let i = 0; i < n; i++) {
        cursor = snapToLit(cursor);
        if (cursor >= end) break;
        const prefer: Mode | null = (i > 0 && prevMode) ? (prevMode === 'jump' ? 'slide' : 'jump') : null;

        const type: ObsType = idx === 0 && baseDist < 5
          ? 'riseStep'
          : idx === 1 && baseDist < 5
            ? 'wallAxe'
            : idx === 2 && baseDist < 5
              ? 'gap'
              : pickType(d, last, prefer);

        const p = make(type, cursor, d);
        if (idx === 1 && baseDist < 5) p.willLoose = true;
        // Verify full obstacle span stays in lit chunks (except gap which has its own lava glow)
        if (p.ce >= end) break;
        if (type !== 'gap' && !isChunkLit(Math.floor(p.t / N))) { cursor += N; continue; }

        out.push(p);
        lastPlan = p; last = type; prevMode = p.mode;
        cursor = Math.ceil(p.ce) + Math.round(rng.range(CLEAR[0], CLEAR[1]) - 2 * d);
        idx++;
      }

      const from = lastPlan ? lastPlan.ce : t;
      const gap = THREE.MathUtils.lerp(cfg.obsGapMax, cfg.obsGapMin, d) * rng.range(0.85, 1.35);
      t = snapToLit(from + Math.max(20, gap));
    }
    return out;
  }

  holesOf(plan: Plan[]): Set<number> {
    const h = new Set<number>();
    for (const p of plan) {
      if (p.type === 'gap') for (let i = 0; i < p.len; i++) h.add(p.t + i);
      else if (p.type === 'riseStep') h.add(Math.round(p.t));
    }
    return h;
  }

  useRun(plan: Plan[], baseDist: number) {
    this.releaseAll();
    this.plan = plan;
    this.pitHoleSet.clear();
    this.obsChunkSet.clear();
    for (const p of plan) {
      this.obsChunkSet.add(Math.floor(p.t / STAIR.stepsPerChunk));
      if (p.type === 'gap') for (let i = 0; i < p.len; i++) this.pitHoleSet.add(p.t + i);
    }
    this.baseDist = baseDist;
    this.ossuaryDirty = true;
  }

  newRun(stairSteps: number, baseDist: number, litChunks?: boolean[]) {
    this.useRun(this.makePlan(stairSteps, baseDist, litChunks), baseDist);
  }

  nearest(t: number): Plan | null {
    for (const p of this.plan) {
      if (p.ce < t - 0.1) continue;
      return (p.cs - t) * D < 14 ? p : null;
    }
    return null;
  }

  holeAt(step: number) { return this.pitHoleSet.has(step); }

  overheadAhead(tCam: number): number {
    let best = 1e9;
    for (const p of this.plan) {
      if (p.mode !== 'slide') continue;
      const d = p.t - tCam;
      if (d > -6 && d < best) best = d;
    }
    return best;
  }

  axeCeilingAt(pz: number): number {
    let minY = Infinity;
    for (const p of this.plan) {
      if ((p.type !== 'hellAxe' && p.type !== 'wallAxe') || !p.items) continue;
      for (const it of p.items) {
        if (Math.abs(pz - it.base.z) < 0.95) {
          const ceil = p.type === 'hellAxe'
            ? it.base.y - AXE_BOTTOM_DROP - 0.44
            : it.base.y - 0.62;
          minY = Math.min(minY, ceil);
        }
      }
    }
    return minY;
  }

  private takeGash(wallX: number, y: number, z: number, leftWall: boolean, visible = true): THREE.Group {
    let g = this.gashFree.pop();
    if (!g) { g = buildWallGashGroup(); this.scene.add(g); }
    g.position.set(wallX, y, z);
    g.scale.set(leftWall ? -1 : 1, 1, 1);
    g.visible = visible;
    return g;
  }

  private releaseGash(g?: THREE.Group) {
    if (!g) return;
    g.visible = false;
    this.gashFree.push(g);
  }

  private syncRiseStepMats(a: Actor, tpl: Template) {
    const srcMeshes: THREE.Mesh[] = [];
    tpl.root.traverse(o => { if ((o as THREE.Mesh).isMesh) srcMeshes.push(o as THREE.Mesh); });
    let idx = 0;
    a.pivot.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && srcMeshes[idx]) { m.material = srcMeshes[idx].material; idx++; }
    });
  }

  private take(kind: ObsKind): Actor | null {
    const t = this.tpl.get(kind);
    if (!t) return null;
    const list = this.free.get(kind);
    let a = list?.pop();
    if (!a) { a = new Actor(kind, this.scene); a.attachShared(t); }
    if (kind === 'riseStep') this.syncRiseStepMats(a, t);
    a.active = true; a.js = 1; a.scaleX = 1; a.yOff = 0; a.xOff = 0; a.lean = 0; a.roll = 0; a.breathe = 1;
    a.show(true);
    return a;
  }

  private release(it: Item) {
    it.a.active = false;
    it.a.show(false);
    this.releaseGash(it.gash);
    this.releaseGash(it.gash2);
    it.gash = it.gash2 = undefined;
    const kind = it.a.kind as ObsKind;
    if (!this.free.has(kind)) this.free.set(kind, []);
    this.free.get(kind)!.push(it.a);
  }

  private releaseAll() {
    for (const p of this.plan) {
      if (p.items) for (const it of p.items) this.release(it);
      p.items = null; p.sk = null; p.bn = null; p.rb = null;
      p.isSwinging = false;
      this.dropRift(p);
    }
    this.ossuaryDirty = true;
  }

  private attachRift(p: Plan, half: number) {
    if (this.riftOf.has(p)) return;
    const rf = this.riftFree.pop() ?? new RiftGate(this.scene);
    if (p.type === 'gap') rf.setupFloor(p.t, p.len, half);
    else if (p.type === 'hellAxe') rf.setupAxeCeiling(p.t + 0.5, half);
    this.riftOf.set(p, rf);
  }

  private dropRift(p: Plan) {
    const rf = this.riftOf.get(p);
    if (!rf) return;
    rf.release();
    this.riftOf.delete(p);
    this.riftFree.push(rf);
  }

  private buildOssuary(p: Plan) {
    const rng = new Rng(p.seed);
    const t0 = p.t, rows = p.rows;
    const g = ground(-(t0 + 1.0) * D, this.baseDist);
    const hf = g.half;

    const bedY = (x: number, u: number) => {
      const z = -(t0 + u * rows) * D;
      const env = Math.sin(THREE.MathUtils.clamp(u, 0, 1) * Math.PI);
      return treadTop(Math.max(0, Math.floor(-z / D))) + (0.20 * env + Math.pow(Math.abs(x) / hf, 2.2) * 0.22 * Math.pow(env, 0.6));
    };

    const rb: RibInst[] = [];
    for (let k = 0; k < 3; k++) {
      const rx = k === 0 ? -hf + 0.26 : k === 1 ? hf - 0.28 : 0.05;
      const u = k === 2 ? 0.52 : 0.38 + k * 0.24;
      rb.push({
        x: rx, y: bedY(rx, u) - 0.01, z: -(t0 + u * rows) * D,
        rx: rng.range(-0.3, 0.2), ry: rng.range(-0.6, 0.6), rz: k === 0 ? -0.35 : k === 1 ? 0.35 : 0.1,
        sc: rng.range(1.15, 1.35),
      });
    }

    const bn: BoneInst[] = [];
    for (let i = 0; i < 64; i++) {
      const eb = i < 30, sd = i % 2 === 0 ? 1 : -1;
      const x = eb ? sd * rng.range(hf - 0.34, hf - 0.05) : rng.range(-hf + 0.12, hf - 0.12);
      const u = rng.range(0.04, 0.96);
      const z0 = -(t0 + u * rows) * D;
      const y0 = bedY(x, u) + rng.range(-0.04, 0.05);
      const rx0 = rng.range(-0.6, 0.6);
      const sc = rng.range(1.05, 1.45);
      bn.push({
        x, y: y0, z: z0, rx: rx0, ry: rng.range(0, Math.PI * 2),
        rz: eb ? -sd * rng.range(0.30, 0.88) : rng.range(-0.38, 0.38),
        sc, r: 0.20 * sc, shade: rng.range(0.70, 0.96),
        rollDelay: rng.range(0, 0.35),
        rollDist: (!eb && u > 0.65 && i % 5 === 0) ? rng.range(0.32, 0.65) : 0,
        rollProg: 0, rollSpd: rng.range(0.75, 1.15), z0, y0, rx0,
      });
    }

    const sk: SkullInst[] = [];
    const placed: { x: number; z: number; rad: number }[] = [];
    let att = 0;
    while (placed.length < 18 && att < 220) {
      att++;
      const ep = placed.length < 7, sd = placed.length % 2 === 0 ? 1 : -1;
      const x = ep ? sd * rng.range(hf - 0.36, hf - 0.16) : rng.range(-hf + 0.22, hf - 0.22);
      const u = rng.range(0.10, 0.92);
      const z0 = -(t0 + u * rows) * D;
      const sc = rng.range(1.08, 1.38);
      const rad = 0.145 * sc;
      if (placed.some(q => Math.hypot(q.x - x, q.z - z0) < (q.rad + rad) * 1.18)) continue;
      placed.push({ x, z: z0, rad });

      const y0 = bedY(x, u) + 0.01;
      const rx0 = rng.range(-0.36, 0.16), rz0 = rng.range(-0.42, 0.42);
      sk.push({
        x, y: y0, z: z0, rx: rx0, ry: rng.range(-0.85, 0.85), rz: rz0,
        sc, r: rad, h: 0.24 * sc, shade: rng.range(0.74, 0.98),
        rollDelay: rng.range(0, 0.35),
        rollDist: (u > 0.64 && placed.length % 3 === 0) ? rng.range(0.40, 0.78) : 0,
        rollProg: 0, rollSpd: rng.range(0.75, 1.18), z0, y0, rx0, rz0,
      });
    }

    p.sk = sk; p.bn = bn; p.rb = rb; p.items = [];
    this.ossuaryDirty = true;
  }

  private rebuildOssuaryPools() {
    let sc = 0, bc = 0, rc = 0;
    for (const p of this.plan) {
      if (p.type !== 'ossuary') continue;
      if (p.sk) {
        for (const k of p.sk) {
          if (sc >= SKULL_CAP) break;
          Ei.set(k.rx, k.ry, k.rz, 'YXZ'); Qi.setFromEuler(Ei);
          Vp.set(k.x, k.y, k.z); Vs.setScalar(k.sc);
          Mi.compose(Vp, Qi, Vs);
          this.skullPool.mesh.setMatrixAt(sc, Mi);
          tmpCol.setRGB(k.shade, k.shade * 0.96, k.shade * 0.90);
          this.skullPool.mesh.setColorAt(sc, tmpCol);
          sc++;
        }
      }
      if (p.bn) {
        for (const b of p.bn) {
          if (bc >= BONE_CAP) break;
          Ei.set(b.rx, b.ry, b.rz, 'YXZ'); Qi.setFromEuler(Ei);
          Vp.set(b.x, b.y, b.z); Vs.setScalar(b.sc);
          Mi.compose(Vp, Qi, Vs);
          this.bonePool.mesh.setMatrixAt(bc, Mi);
          tmpCol.setRGB(b.shade, b.shade * 0.95, b.shade * 0.88);
          this.bonePool.mesh.setColorAt(bc, tmpCol);
          bc++;
        }
      }
      if (p.rb) {
        for (const r of p.rb) {
          if (rc >= RIB_CAP) break;
          Ei.set(r.rx, r.ry, r.rz, 'YXZ'); Qi.setFromEuler(Ei);
          Vp.set(r.x, r.y, r.z); Vs.setScalar(r.sc);
          Mi.compose(Vp, Qi, Vs);
          this.ribPool.mesh.setMatrixAt(rc, Mi);
          rc++;
        }
      }
    }
    this.skullPool.mesh.count = sc; this.skullPool.mesh.visible = sc > 0;
    this.bonePool.mesh.count = bc;  this.bonePool.mesh.visible = bc > 0;
    this.ribPool.mesh.count = rc;   this.ribPool.mesh.visible = rc > 0;
    this.skullPool.mesh.instanceMatrix.needsUpdate = true;
    this.bonePool.mesh.instanceMatrix.needsUpdate = true;
    this.ribPool.mesh.instanceMatrix.needsUpdate = true;
    if (this.skullPool.mesh.instanceColor) this.skullPool.mesh.instanceColor.needsUpdate = true;
    if (this.bonePool.mesh.instanceColor) this.bonePool.mesh.instanceColor.needsUpdate = true;
  }

  private build(p: Plan) {
    if (p.type === 'ossuary') { this.buildOssuary(p); return; }

    const items: Item[] = [];
    const m = Math.max(0, Math.round(p.t));
    const g = ground(-(m + 0.5) * D, this.baseDist);

    if (p.type === 'gap') {
      p.items = [];
      this.attachRift(p, g.half);
      return;
    }

    if (p.hasCeilHole) this.attachRift(p, g.half);

    const mirror = cfg.mirrorObs && p.flip;
    const kind = p.type as ObsKind;
    const a = this.take(kind);
    if (a) {
      const zPos = -(m + 0.5) * D;
      if (kind === 'riseStep') {
        a.scaleX = (2 * g.half) / STAIR.width;
        items.push({
          a, mirror: false, twitchSeed: (p.seed & 255) / 255,
          stuckAngle: 0, half: g.half, swungTime: 0, released: false,
          base: { x: 0, y: treadTop(m), z: zPos, yaw: 0 },
        });
      } else if (kind === 'hellAxe') {
        const ceilY = treadTop(m) + STAIR.height;
        const stuckAngle = Math.asin(THREE.MathUtils.clamp((g.half - 0.04) / AXE_PIVOT_LEN, 0.46, 0.88));
        const jammedX = (mirror ? -1 : 1) * g.half;
        const jammedY = ceilY - AXE_PIVOT_LEN * Math.cos(stuckAngle);
        const gash = this.takeGash(jammedX, jammedY, zPos, mirror, true);
        a.roll = stuckAngle;
        items.push({
          a, mirror, gash, twitchSeed: (p.seed & 255) / 255,
          stuckAngle, half: g.half, swungTime: 0, released: false,
          base: { x: 0, y: ceilY, z: zPos, yaw: 0 },
        });
      } else if (kind === 'wallAxe') {
        const yAxe = treadTop(m) + 1.84;
        const wallX = (mirror ? -1 : 1) * g.half;
        const gash  = this.takeGash(wallX, yAxe - 0.14, zPos, mirror, false);
        const gash2 = this.takeGash(-wallX, yAxe - 0.28, zPos, !mirror, false);
        a.lean = -0.46;
        a.roll = 0.68;
        items.push({
          a, mirror, gash, gash2, twitchSeed: (p.seed & 255) / 255,
          stuckAngle: 0.68, half: g.half, swungTime: 0, released: false,
          base: { x: g.half + 0.04, y: yAxe, z: zPos, yaw: 0 },
        });
      }
    }
    p.items = items;
  }

  update(tCam: number, camPos: THREE.Vector3, _marks: Mark[], _currentStyleLight: number, runnerSpeed = 4.0, time = 0, dt = 0.016) {
    updateMoltenTime(time);
    const camZ = camPos.z;
    const far = Math.max(6, cfg.revealDist);
    const AHEAD = Math.min(58, Math.max(34, Math.ceil((far + 6) / D)));

    const glowing: { rf: RiftGate; dist: number }[] = [];
    const farFx = Math.max(far * 1.5, 22);
    let prox = 0;

    for (const p of this.plan) {
      const ahead = p.t - tCam;
      const lim = p.type === 'gap' || p.hasCeilHole ? Math.max(AHEAD, FX_AHEAD) : AHEAD;
      if (!p.items && ahead < lim && ahead > -BEHIND) this.build(p);
      else if (p.items && ahead < -BEHIND) {
        for (const it of p.items) this.release(it);
        if (p.sk || p.bn || p.rb) { p.sk = p.bn = p.rb = null; this.ossuaryDirty = true; }
        p.items = [];
        p.isSwinging = false;
        this.dropRift(p);
      }
      if (!p.items) continue;

      if (p.type === 'ossuary' && (p.sk || p.bn)) {
        const az = -(p.t + p.rows * 0.5) * D;
        const distPit = camZ - az;
        if (dt > 0 && distPit < 12.5 && distPit > -2.0) {
          let moved = false;
          if (p.sk) {
            for (const k of p.sk) {
              if (k.rollDist <= 0 || k.rollProg >= 1) continue;
              if (k.rollDelay > 0) { k.rollDelay -= dt; continue; }
              k.rollProg = Math.min(1, k.rollProg + dt * k.rollSpd);
              const u = k.rollProg, dz = k.rollDist * (1 - Math.pow(1 - u, 3));
              k.z = k.z0 - dz;
              k.y = THREE.MathUtils.lerp(k.y0, smoothStairY(k.z), smooth(0, 0.25, u)) + Math.pow(Math.sin(u * Math.PI * 2), 2) * 0.036 * (1 - u);
              k.rx = k.rx0 - dz * 3.4;
              k.rz = k.rz0 + dz * 0.9;
              moved = true;
            }
          }
          if (p.bn) {
            for (const b of p.bn) {
              if (b.rollDist <= 0 || b.rollProg >= 1) continue;
              if (b.rollDelay > 0) { b.rollDelay -= dt; continue; }
              b.rollProg = Math.min(1, b.rollProg + dt * b.rollSpd);
              const u = b.rollProg, dz = b.rollDist * (1 - Math.pow(1 - u, 3));
              b.z = b.z0 - dz;
              b.y = THREE.MathUtils.lerp(b.y0, smoothStairY(b.z) + 0.02, smooth(0, 0.25, u)) + Math.pow(Math.sin(u * Math.PI * 1.8), 2) * 0.028 * (1 - u);
              b.rx = b.rx0 - dz * 4.5;
              moved = true;
            }
          }
          if (moved) this.ossuaryDirty = true;
        }
      } else if (p.type !== 'gap') {
        for (const it of p.items) {
          const kind = it.a.kind as ObsKind;
          const distObs = camZ - it.base.z;

          if (kind === 'riseStep') {
            const u = smooth(13.0, 6.8, distObs);
            const rumble = u > 0.02 && u < 0.94 ? Math.sin(time * 42 + it.a.phase) * 0.008 : 0;
            it.a.yOff = u * 0.66 + rumble;
            it.a.lean = -u * 0.46;
            it.a.roll = 0;
            it.a.xOff = 0;
          } else if (kind === 'hellAxe') {
            const triggerDist = Math.max(4.1, runnerSpeed * D * 1.05);
            if (p.willLoose && !it.released && distObs < triggerDist && distObs > -1.0) {
              it.released = true; p.isSwinging = true; it.swungTime = 0;
            }
            if (it.released) {
              if (dt > 0) it.swungTime += dt;
              it.a.roll = it.stuckAngle * Math.cos(1.75 * it.swungTime) * Math.exp(-it.swungTime * 0.08);
            } else {
              const near = smooth(10.0, 2.5, distObs);
              it.a.roll = it.stuckAngle + Math.sin(time * 24 + it.a.phase) * 0.014 * near;
            }
            it.a.lean = 0; it.a.yOff = 0;
          } else if (kind === 'wallAxe') {
            // Stage 1: Early wall fracture & blade poke alert (14.5m -> 9.2m)
            const breachU = smooth(14.5, 9.2, distObs);
            if (it.gash) {
              it.gash.visible = breachU > 0.02;
              it.gash.scale.set((it.mirror ? -1 : 1) * (0.01 + 0.99 * breachU), 0.01 + 0.99 * breachU, 0.01 + 0.99 * breachU);
            }
            // Stage 3: Deliberate late 50/50 launch (~1.05s ahead) with readable 0.56s heavy quarter-turn across!
            const triggerDist = Math.max(4.2, runnerSpeed * D * 1.05);
            if (p.willLoose && !it.released && distObs < triggerDist && distObs > -1.0) {
              it.released = true; p.isSwinging = true; it.swungTime = 0;
            }
            const startX = THREE.MathUtils.lerp(0.36, 0, breachU);
            if (it.released) {
              if (dt > 0) it.swungTime += dt;
              const fU = smooth(0, 0.56, it.swungTime);
              const rec = it.swungTime > 0.56 ? Math.sin((it.swungTime - 0.56) * 48) * 0.05 * Math.exp(-(it.swungTime - 0.56) * 9) : 0;
              it.a.xOff = THREE.MathUtils.lerp(startX, -(it.half * 2 - 0.04), fU);
              it.a.yOff = THREE.MathUtils.lerp(0, -0.28, fU) + Math.sin(fU * Math.PI) * 0.06;
              it.a.roll = THREE.MathUtils.lerp(0.68, 2.08, fU) + rec;
              it.a.lean = -0.46;
              if (it.gash2) it.gash2.visible = fU > 0.92;
            } else {
              const shudder = breachU > 0.8 ? Math.sin(time * 24 + it.a.phase) * 0.022 * smooth(9.5, 3.8, distObs) : 0;
              it.a.xOff = startX;
              it.a.yOff = 0;
              it.a.roll = 0.68 + shudder;
              it.a.lean = -0.46;
              if (it.gash2) it.gash2.visible = false;
            }
          }
          it.a.place(it.base, it.mirror);
        }
      }

      const rf = this.riftOf.get(p);
      if (rf) {
        rf.update(time, dt, camPos, farFx);
        const rDist = camZ - rf.worldCenter.z;
        if (rf.glowLevel > 0.02) {
          glowing.push({ rf, dist: rDist });
          prox = Math.max(prox, smooth(10.0, 2.2, Math.abs(rDist)) * rf.glowLevel);
        }
      }
    }

    if (this.ossuaryDirty) { this.rebuildOssuaryPools(); this.ossuaryDirty = false; }
    this.riftProximity = prox;

    if (dt > 0) {
      glowing.sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist));
      this.riftLights.forEach((L, i) => {
        const g = glowing[i];
        let target = 0;
        if (g && g.dist > -2.0 && g.dist < 10) {
          target = 1.8 * g.rf.glowLevel * cfg.gapLight * smooth(10, 3.5, Math.abs(g.dist));
          L.position.copy(g.rf.worldCenter);
        }
        L.intensity += (target - L.intensity) * (1 - Math.exp(-dt / 0.08));
        if (L.intensity < 0.01) L.intensity = 0;
      });
    }
  }

  collide(px: number, pz: number, feetY: number, headY: number, skip: Plan | null = null): boolean {
    for (const p of this.plan) {
      if (!p.items || p === skip || p.type === 'gap') continue;

      if (p.type === 'ossuary') {
        body.min.set(px - 0.27, feetY - 0.02, pz - 0.56);
        body.max.set(px + 0.27, feetY + 0.92, pz + 0.16);
        if (p.sk) {
          for (const k of p.sk) {
            if (Math.abs(k.z - pz) > 1.5) continue;
            const dx = Math.max(body.min.x - k.x, 0, k.x - body.max.x);
            const dy = Math.max(body.min.y - (k.y + k.h * 0.5), 0, (k.y + k.h * 0.5) - body.max.y);
            const dz = Math.max(body.min.z - k.z, 0, k.z - body.max.z);
            if (dx * dx + dy * dy + dz * dz <= (k.r * 0.8) ** 2) return true;
          }
        }
        if (p.bn) {
          for (const b of p.bn) {
            if (Math.abs(b.z - pz) > 1.5) continue;
            const dx = Math.max(body.min.x - b.x, 0, b.x - body.max.x);
            const dy = Math.max(body.min.y - (b.y + 0.10), 0, (b.y + 0.10) - body.max.y);
            const dz = Math.max(body.min.z - b.z, 0, b.z - body.max.z);
            if (dx * dx + dy * dy + dz * dz <= (b.r * 0.65) ** 2) return true;
          }
        }
        continue;
      }

      for (const it of p.items) {
        const a = it.a;
        if (Math.abs(a.holder.position.z - pz) > 3) continue;
        const kind = a.kind as ObsKind;

        if (kind === 'riseStep') {
          const topY = it.base.y + it.a.yOff;
          if (Math.abs(pz - it.base.z) < STAIR.depth * 0.85 && feetY < topY - 0.06) return true;
          continue;
        }

        if (kind === 'hellAxe') {
          if (!p.willLoose || !it.released) continue;
          const bladeX = (it.mirror ? -1 : 1) * AXE_PIVOT_LEN * Math.sin(it.a.roll);
          const bladeBottomY = it.base.y - AXE_BOTTOM_DROP * Math.cos(it.a.roll);
          if (Math.abs(pz - it.base.z) < 0.54 && Math.abs(bladeX - px) < 0.52 && headY > bladeBottomY - 0.14) return true;
          continue;
        }

        if (kind === 'wallAxe') {
          if (!p.willLoose || !it.released) continue;
          const axeY = it.base.y + it.a.yOff;
          if (Math.abs(pz - it.base.z) < 0.50 && headY > axeY - 0.24) return true;
          continue;
        }
      }
    }
    return false;
  }
}
