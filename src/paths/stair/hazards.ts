import * as THREE from 'three';
import { clamp, lerp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { applyClipFade, CLIP_FADE, harmonize } from '../../gfx/fx/clipFade';
import { U_MOLTEN } from '../../gfx/fx/molten';
import { AXE_DROP, AXE_LEN, buildFemur, buildGash, buildHellAxe, buildRib, buildSkull, buildSlab, buildWallAxe, Rift } from '../../props/stair';
import { SC, SLOPE, STAIR, treadTop, type ObsKind } from './config';
import { Actor, groundAt } from './actor';

export interface Plan {
  t: number; type: ObsKind; seed: number; flip: boolean; mode: 'jump' | 'slide';
  cs: number; ce: number; h: number; rows: number; len: number; willLoose: boolean; isSwinging: boolean;
  items: { a: Actor; base: { x: number; y: number; z: number; yaw: number }; mirror: boolean; gash?: THREE.Group; gash2?: THREE.Group; stuck: number; half: number; swung: number; rel: boolean }[] | null;
  sk: { x: number; y: number; z: number; rx: number; ry: number; rz: number; sc: number; r: number; h: number; sh: number; dl: number; rd: number; rp: number; rs: number; z0: number; y0: number; rx0: number; rz0: number }[] | null;
  bn: { x: number; y: number; z: number; rx: number; ry: number; rz: number; sc: number; r: number; sh: number; dl: number; rd: number; rp: number; rs: number; z0: number; y0: number; rx0: number }[] | null;
  rb: { x: number; y: number; z: number; rx: number; ry: number; rz: number; sc: number }[] | null;
}

const D = STAIR.depth, R = STAIR.rise, SK_CAP = 120, BN_CAP = 260, RB_CAP = 24;
const Mi = new THREE.Matrix4(), Qi = new THREE.Quaternion(), Ei = new THREE.Euler(), Vp = new THREE.Vector3(), Vs = new THREE.Vector3(), C = new THREE.Color(), BOX = new THREE.Box3();

export class Hazards {
  riftProx = 0;
  private tpl = new Map<ObsKind, THREE.Group>(); private free = new Map<ObsKind, Actor[]>(); private gashes: THREE.Group[] = [];
  private skPool: THREE.InstancedMesh; private bnPool: THREE.InstancedMesh; private rbPool: THREE.InstancedMesh;
  private plan: Plan[] = []; private holes = new Set<number>(); private chunks = new Set<number>();
  private baseDist = 0; private dirty = false; private rLights: THREE.PointLight[] = [];
  private rifts = new Map<Plan, Rift>(); private riftFree: Rift[] = [];

  constructor(private scene: THREE.Scene) {
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0x8a1e0e, 0, 4.2, 2.2); scene.add(l); this.rLights.push(l); }
    const mk = (geo: THREE.BufferGeometry, cap: number) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.04 }), cap);
      m.frustumCulled = false; m.count = 0; m.visible = false; applyClipFade(m); scene.add(m); return m;
    };
    this.skPool = mk(buildSkull(), SK_CAP); this.bnPool = mk(buildFemur(), BN_CAP); this.rbPool = mk(buildRib(), RB_CAP);
    for (const k of ['riseStep', 'hellAxe', 'wallAxe'] as ObsKind[]) {
      const g = k === 'riseStep' ? buildSlab(STAIR.width, D) : k === 'hellAxe' ? buildHellAxe() : buildWallAxe();
      if (k !== 'riseStep') applyClipFade(g, 0xe6c896);
      this.tpl.set(k, g);
    }
  }

  setStyleLight(hex: number) {
    for (const [k, t] of this.tpl) if (k !== 'riseStep') harmonize(t, hex);
    harmonize(this.skPool, hex); harmonize(this.bnPool, hex); harmonize(this.rbPool, hex);
  }
  setClip(on: boolean) { CLIP_FADE.nearOn.value = on ? 1 : 0; }
  occupied() { return this.chunks; }
  holeAt(step: number) { return this.holes.has(step); }

  makePlan(steps: number, baseDist: number, lit?: boolean[]): Plan[] {
    const out: Plan[] = [], rng = new Rng((Math.random() * 1e9) | 0), end = steps - 14, N = STAIR.perChunk;
    const isLit = (ci: number) => !lit?.length || (ci >= 0 && ci < lit.length && lit[ci]);
    const snap = (st: number) => {
      if (!lit?.length) return Math.round(st);
      let s = Math.round(st);
      while (s < end) {
        const ci = Math.floor(s / N);
        if (isLit(ci)) { const l = s - ci * N; return l < 3 ? ci * N + 4 : l > 7 ? (isLit(ci + 1) ? (ci + 1) * N + 4 : ci * N + 6) : s; }
        s = (ci + 1) * N + 4;
      }
      return end + 10;
    };
    const modeOf: Record<ObsKind, 'jump' | 'slide'> = { ossuary: 'jump', riseStep: 'jump', gap: 'jump', hellAxe: 'slide', wallAxe: 'slide' };
    let t = snap(11), last: ObsKind | null = null, prevM: 'jump' | 'slide' | null = null, idx = 0;
    while (t < end) {
      const d = clamp((baseDist + t * D) / SC.diffDist, 0, 1), n = idx === 0 ? 1 : rng.chance(0.42) ? 1 : rng.chance(0.76) ? 2 : 3;
      let cur = t, lastP: Plan | null = null;
      for (let i = 0; i < n; i++) {
        cur = snap(cur); if (cur >= end) break;
        const pref = i > 0 && prevM ? (prevM === 'jump' ? 'slide' : 'jump') : null;
        const pool: { type: ObsKind; weight: number }[] = [
          { type: 'riseStep', weight: 22 }, { type: 'ossuary', weight: 24 },
          { type: 'gap', weight: 20 + 6 * d }, { type: 'hellAxe', weight: 22 }, { type: 'wallAxe', weight: 26 },
        ];
        for (const w of pool) { if (w.type === last) w.weight *= 0.15; if (w.type === 'gap' && last === 'gap') w.weight = 0; if (pref && modeOf[w.type] !== pref) w.weight *= 0.06; }
        const type: ObsKind = baseDist < 5 && idx < 3 ? (idx === 0 ? 'riseStep' : idx === 1 ? 'wallAxe' : 'gap') : rng.weighted(pool).type;
        const p: Plan = { t: cur, type, seed: rng.int(1, 1e9), flip: rng.chance(0.5), mode: modeOf[type], cs: cur - 0.8, ce: cur + 1.5, h: 0.48, rows: 2, len: 0, willLoose: (type === 'hellAxe' || type === 'wallAxe') && (idx === 1 && baseDist < 5 ? true : rng.chance(0.5)), isSwinging: false, items: null, sk: null, bn: null, rb: null };
        if (type === 'ossuary') { p.h = 0.42; p.cs = cur - 0.50; p.ce = cur + 2.15; }
        else if (type === 'riseStep') { p.h = 0.56; p.cs = cur - 0.50; p.ce = cur + 1.10; }
        else if (type === 'hellAxe' || type === 'wallAxe') { p.h = 0.26; p.cs = cur - 1.1; p.ce = cur + 1.9; }
        else { p.len = rng.int(Math.max(3, Math.round(lerp(SC.gapMin, SC.gapMax - 1, d))), Math.round(lerp(SC.gapMin + 1, SC.gapMax, d))); p.h = 0.14; p.cs = cur - 0.45; p.ce = cur + p.len + 0.45; }
        if (p.ce >= end) break;
        if (type !== 'gap' && !isLit(Math.floor(p.t / N))) { cur += N; continue; }
        out.push(p); lastP = p; last = type; prevM = p.mode; cur = Math.ceil(p.ce) + Math.round(rng.range(11, 16) - 2 * d); idx++;
      }
      t = snap((lastP ? lastP.ce : t) + Math.max(12, lerp(SC.obsGapMax, SC.obsGapMin, d) * rng.range(0.85, 1.35)));
    }
    return out;
  }

  holesOf(plan: Plan[]) { const h = new Set<number>(); for (const p of plan) { if (p.type === 'gap') for (let i = 0; i < p.len; i++) h.add(p.t + i); else if (p.type === 'riseStep') h.add(Math.round(p.t)); } return h; }
  useRun(plan: Plan[], baseDist: number) { this.releaseAll(); this.plan = plan; this.holes.clear(); this.chunks.clear(); for (const p of plan) { this.chunks.add(Math.floor(p.t / STAIR.perChunk)); if (p.type === 'gap') for (let i = 0; i < p.len; i++) this.holes.add(p.t + i); } this.baseDist = baseDist; this.dirty = true; }
  nearest(t: number): Plan | null { for (const p of this.plan) { if (p.ce < t - 0.1) continue; return (p.cs - t) * D < 14 ? p : null; } return null; }
  overheadAhead(t: number) { let b = 1e9; for (const p of this.plan) if (p.mode === 'slide' && p.t - t > -6 && p.t - t < b) b = p.t - t; return b; }
  axeCeil(pz: number) { let minY = Infinity; for (const p of this.plan) if ((p.type === 'hellAxe' || p.type === 'wallAxe') && p.items) for (const it of p.items) if (Math.abs(pz - it.base.z) < 0.95) minY = Math.min(minY, p.type === 'hellAxe' ? it.base.y - AXE_DROP - 0.44 : it.base.y - 0.62); return minY; }

  private takeGash(x: number, y: number, z: number, left: boolean, vis: boolean) {
    const g = this.gashes.pop() ?? (() => { const n = buildGash(); this.scene.add(n); return n; })();
    g.position.set(x, y, z); g.scale.set(left ? -1 : 1, 1, 1); g.visible = vis; return g;
  }
  private releaseAll() {
    for (const p of this.plan) {
      if (p.items) for (const it of p.items) {
        it.a.active = false; it.a.holder.visible = false;
        if (it.gash) { it.gash.visible = false; this.gashes.push(it.gash); }
        if (it.gash2) { it.gash2.visible = false; this.gashes.push(it.gash2); }
        const k = it.a.kind as ObsKind; (this.free.get(k) ?? (this.free.set(k, []), this.free.get(k)!)).push(it.a);
      }
      p.items = null; p.sk = null; p.bn = null; p.rb = null; p.isSwinging = false;
      const rf = this.rifts.get(p); if (rf) { rf.release(); this.rifts.delete(p); this.riftFree.push(rf); }
    }
    this.dirty = true;
  }

  private buildItem(p: Plan) {
    if (p.type === 'ossuary') {
      const rng = new Rng(p.seed), hf = groundAt(-(p.t + 1) * D, this.baseDist).half;
      const bedY = (x: number, u: number) => { const env = Math.sin(clamp(u, 0, 1) * Math.PI); return treadTop(Math.max(0, Math.floor(p.t + u * p.rows))) + 0.2 * env + Math.pow(Math.abs(x) / hf, 2.2) * 0.22 * Math.pow(env, 0.6); };
      p.rb = [0, 1, 2].map(k => ({ x: k === 0 ? -hf + 0.26 : k === 1 ? hf - 0.28 : 0.05, y: bedY(k === 0 ? -hf + 0.26 : k === 1 ? hf - 0.28 : 0.05, k === 2 ? 0.52 : 0.38 + k * 0.24) - 0.01, z: -(p.t + (k === 2 ? 0.52 : 0.38 + k * 0.24) * p.rows) * D, rx: rng.range(-0.3, 0.2), ry: rng.range(-0.6, 0.6), rz: k === 0 ? -0.35 : k === 1 ? 0.35 : 0.1, sc: rng.range(1.15, 1.35) }));
      p.bn = Array.from({ length: 64 }, (_, i) => {
        const eb = i < 30, sd = i % 2 ? -1 : 1, x = eb ? sd * rng.range(hf - 0.34, hf - 0.05) : rng.range(-hf + 0.12, hf - 0.12), u = rng.range(0.04, 0.96), z0 = -(p.t + u * p.rows) * D, y0 = bedY(x, u) + rng.range(-0.04, 0.05), rx0 = rng.range(-0.6, 0.6), sc = rng.range(1.05, 1.45);
        return { x, y: y0, z: z0, rx: rx0, ry: rng.range(0, 6.28), rz: eb ? -sd * rng.range(0.3, 0.88) : rng.range(-0.38, 0.38), sc, r: 0.2 * sc, sh: rng.range(0.7, 0.96), dl: rng.range(0, 0.35), rd: !eb && u > 0.65 && i % 5 === 0 ? rng.range(0.32, 0.65) : 0, rp: 0, rs: rng.range(0.75, 1.15), z0, y0, rx0 };
      });
      const sk: NonNullable<Plan['sk']> = [];
      for (let a = 0; sk.length < 18 && a < 220; a++) {
        const ep = sk.length < 7, sd = sk.length % 2 ? -1 : 1, x = ep ? sd * rng.range(hf - 0.36, hf - 0.16) : rng.range(-hf + 0.22, hf - 0.22), u = rng.range(0.1, 0.92), z0 = -(p.t + u * p.rows) * D, sc = rng.range(1.08, 1.38), rad = 0.145 * sc;
        if (sk.some(q => Math.hypot(q.x - x, q.z - z0) < (q.r + rad) * 1.18)) continue;
        const y0 = bedY(x, u) + 0.01, rx0 = rng.range(-0.36, 0.16), rz0 = rng.range(-0.42, 0.42);
        sk.push({ x, y: y0, z: z0, rx: rx0, ry: rng.range(-0.85, 0.85), rz: rz0, sc, r: rad, h: 0.24 * sc, sh: rng.range(0.74, 0.98), dl: rng.range(0, 0.35), rd: u > 0.64 && sk.length % 3 === 0 ? rng.range(0.4, 0.78) : 0, rp: 0, rs: rng.range(0.75, 1.18), z0, y0, rx0, rz0 });
      }
      p.sk = sk; p.items = []; this.dirty = true; return;
    }
    const m = Math.max(0, Math.round(p.t)), g = groundAt(-(m + 0.5) * D, this.baseDist), zP = -(m + 0.5) * D;
    if (p.type === 'gap' || p.type === 'hellAxe') {
      const rf = this.riftFree.pop() ?? new Rift(this.scene, SLOPE);
      if (p.type === 'gap') rf.setupFloor(p.t, p.len, g.half, D, R, SLOPE, SC.riftSize);
      else rf.setupCeil(p.t + 0.5, g.half, D, R, STAIR.height, SLOPE, SC.riftSize);
      this.rifts.set(p, rf);
      if (p.type === 'gap') { p.items = []; return; }
    }
    const tpl = this.tpl.get(p.type); if (!tpl) { p.items = []; return; }
    const a = this.free.get(p.type)?.pop() ?? (() => { const x = new Actor(p.type, this.scene); x.attachShared(tpl); return x; })();
    a.active = true; a.holder.visible = true; a.scaleX = 1; a.yOff = a.xOff = a.lean = a.roll = 0; a.breathe = 1;
    if (p.type === 'riseStep') {
      a.scaleX = (2 * g.half) / STAIR.width;
      p.items = [{ a, mirror: false, stuck: 0, half: g.half, swung: 0, rel: false, base: { x: 0, y: treadTop(m), z: zP, yaw: 0 } }];
    } else if (p.type === 'hellAxe') {
      const cY = treadTop(m) + STAIR.height, st = Math.asin(clamp((g.half - 0.04) / AXE_LEN, 0.46, 0.88));
      p.items = [{ a, mirror: p.flip, gash: this.takeGash((p.flip ? -1 : 1) * g.half, cY - AXE_LEN * Math.cos(st), zP, p.flip, true), stuck: st, half: g.half, swung: 0, rel: false, base: { x: 0, y: cY, z: zP, yaw: 0 } }];
    } else {
      const yA = treadTop(m) + 1.84, wX = (p.flip ? -1 : 1) * g.half;
      p.items = [{ a, mirror: p.flip, gash: this.takeGash(wX, yA - 0.14, zP, p.flip, false), gash2: this.takeGash(-wX, yA - 0.28, zP, !p.flip, false), stuck: 0.68, half: g.half, swung: 0, rel: false, base: { x: g.half + 0.04, y: yA, z: zP, yaw: 0 } }];
    }
  }

  private flushBones() {
    let sc = 0, bc = 0, rc = 0;
    for (const p of this.plan) {
      if (p.type !== 'ossuary') continue;
      if (p.sk) for (const k of p.sk) if (sc < SK_CAP) { Ei.set(k.rx, k.ry, k.rz, 'YXZ'); Qi.setFromEuler(Ei); Mi.compose(Vp.set(k.x, k.y, k.z), Qi, Vs.setScalar(k.sc)); this.skPool.setMatrixAt(sc, Mi); this.skPool.setColorAt(sc++, C.setRGB(k.sh, k.sh * 0.96, k.sh * 0.9)); }
      if (p.bn) for (const b of p.bn) if (bc < BN_CAP) { Ei.set(b.rx, b.ry, b.rz, 'YXZ'); Qi.setFromEuler(Ei); Mi.compose(Vp.set(b.x, b.y, b.z), Qi, Vs.setScalar(b.sc)); this.bnPool.setMatrixAt(bc, Mi); this.bnPool.setColorAt(bc++, C.setRGB(b.sh, b.sh * 0.95, b.sh * 0.88)); }
      if (p.rb) for (const r of p.rb) if (rc < RB_CAP) { Ei.set(r.rx, r.ry, r.rz, 'YXZ'); Qi.setFromEuler(Ei); Mi.compose(Vp.set(r.x, r.y, r.z), Qi, Vs.setScalar(r.sc)); this.rbPool.setMatrixAt(rc++, Mi); }
    }
    this.skPool.count = sc; this.skPool.visible = sc > 0; this.bnPool.count = bc; this.bnPool.visible = bc > 0; this.rbPool.count = rc; this.rbPool.visible = rc > 0;
    this.skPool.instanceMatrix.needsUpdate = this.bnPool.instanceMatrix.needsUpdate = this.rbPool.instanceMatrix.needsUpdate = true;
    if (this.skPool.instanceColor) this.skPool.instanceColor.needsUpdate = true;
    if (this.bnPool.instanceColor) this.bnPool.instanceColor.needsUpdate = true;
  }

  update(tCam: number, camPos: THREE.Vector3, spd: number, time: number, dt: number) {
    U_MOLTEN.value = time;
    const far = SC.reveal, aheadL = Math.min(58, Math.max(34, Math.ceil((far + 6) / D)));
    const glow: { rf: Rift; d: number }[] = []; let prox = 0;
    for (const p of this.plan) {
      const ah = p.t - tCam, lim = p.type === 'gap' || p.type === 'hellAxe' ? Math.max(aheadL, 76) : aheadL;
      if (!p.items && ah < lim && ah > -12) this.buildItem(p);
      else if (p.items && ah < -12) {
        for (const it of p.items) { it.a.holder.visible = false; if (it.gash) { it.gash.visible = false; this.gashes.push(it.gash); } if (it.gash2) { it.gash2.visible = false; this.gashes.push(it.gash2); } }
        p.items = []; p.sk = p.bn = p.rb = null; this.dirty = true;
        const rf = this.rifts.get(p); if (rf) { rf.release(); this.rifts.delete(p); this.riftFree.push(rf); }
      }
      if (!p.items) continue;
      if (p.type === 'ossuary' && dt > 0 && camPos.z + (p.t + 1.5) * D < 12.5 && camPos.z + (p.t + 1.5) * D > -2) {
        let mv = false;
        const sY = (z: number) => { const s = Math.max(0, -z / D), i = Math.floor(s); return treadTop(i) - R * smooth(0.72, 1, s - i); };
        p.sk?.forEach(k => { if (k.rd > 0 && k.rp < 1) { if (k.dl > 0) { k.dl -= dt; return; } k.rp = Math.min(1, k.rp + dt * k.rs); const dz = k.rd * (1 - Math.pow(1 - k.rp, 3)); k.z = k.z0 - dz; k.y = lerp(k.y0, sY(k.z), smooth(0, 0.25, k.rp)) + Math.pow(Math.sin(k.rp * Math.PI * 2), 2) * 0.036 * (1 - k.rp); k.rx = k.rx0 - dz * 3.4; mv = true; } });
        p.bn?.forEach(b => { if (b.rd > 0 && b.rp < 1) { if (b.dl > 0) { b.dl -= dt; return; } b.rp = Math.min(1, b.rp + dt * b.rs); const dz = b.rd * (1 - Math.pow(1 - b.rp, 3)); b.z = b.z0 - dz; b.y = lerp(b.y0, sY(b.z) + 0.02, smooth(0, 0.25, b.rp)); b.rx = b.rx0 - dz * 4.5; mv = true; } });
        if (mv) this.dirty = true;
      } else for (const it of p.items) {
        const dObs = camPos.z - it.base.z;
        if (p.type === 'riseStep') { const u = smooth(13, 6.8, dObs); it.a.yOff = u * 0.66 + (u > 0.02 && u < 0.94 ? Math.sin(time * 42 + it.a.phase) * 0.008 : 0); it.a.lean = -u * 0.46; }
        else if (p.type === 'hellAxe') {
          if (p.willLoose && !it.rel && dObs < Math.max(4.1, spd * D * 1.05) && dObs > -1) { it.rel = p.isSwinging = true; it.swung = 0; }
          if (it.rel) { it.swung += dt; it.a.roll = it.stuck * Math.cos(1.75 * it.swung) * Math.exp(-it.swung * 0.08); }
          else it.a.roll = it.stuck + Math.sin(time * 24 + it.a.phase) * 0.014 * smooth(10, 2.5, dObs);
        } else if (p.type === 'wallAxe') {
          const br = smooth(14.5, 9.2, dObs);
          if (it.gash) { it.gash.visible = br > 0.02; const sc = 0.01 + 0.99 * br; it.gash.scale.set((it.mirror ? -1 : 1) * sc, sc, sc); }
          if (p.willLoose && !it.rel && dObs < Math.max(4.2, spd * D * 1.05) && dObs > -1) { it.rel = p.isSwinging = true; it.swung = 0; }
          const sx = lerp(0.36, 0, br);
          if (it.rel) { it.swung += dt; const fU = smooth(0, 0.56, it.swung); it.a.xOff = lerp(sx, -(it.half * 2 - 0.04), fU); it.a.yOff = lerp(0, -0.28, fU) + Math.sin(fU * Math.PI) * 0.06; it.a.roll = lerp(0.68, 2.08, fU); it.a.lean = -0.46; if (it.gash2) it.gash2.visible = fU > 0.92; }
          else { it.a.xOff = sx; it.a.yOff = 0; it.a.roll = 0.68 + (br > 0.8 ? Math.sin(time * 24 + it.a.phase) * 0.022 * smooth(9.5, 3.8, dObs) : 0); it.a.lean = -0.46; if (it.gash2) it.gash2.visible = false; }
        }
        it.a.place(it.base, it.mirror);
      }
      const rf = this.rifts.get(p);
      if (rf) { rf.update(time, camPos, Math.max(far * 1.5, 22)); if (rf.glow > 0.02) { const d = camPos.z - rf.center.z; glow.push({ rf, d }); prox = Math.max(prox, smooth(10, 2.2, Math.abs(d)) * rf.glow); } }
    }
    if (this.dirty) { this.flushBones(); this.dirty = false; }
    this.riftProx = prox;
    if (dt > 0) {
      glow.sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
      this.rLights.forEach((L, i) => { const g = glow[i], tgt = g && g.d > -2 && g.d < 10 ? 1.8 * g.rf.glow * SC.gapLight * smooth(10, 3.5, Math.abs(g.d)) : 0; if (g) L.position.copy(g.rf.center); L.intensity += (tgt - L.intensity) * (1 - Math.exp(-dt / 0.08)); });
    }
  }

  collide(px: number, pz: number, feetY: number, headY: number, skip: Plan | null): boolean {
    for (const p of this.plan) {
      if (!p.items || p === skip || p.type === 'gap') continue;
      if (p.type === 'ossuary') {
        BOX.min.set(px - 0.27, feetY + 0.14, pz - 0.56); BOX.max.set(px + 0.27, feetY + 0.92, pz + 0.16);
        const hit = (x: number, y: number, z: number, r: number) => { const dx = Math.max(BOX.min.x - x, 0, x - BOX.max.x), dy = Math.max(BOX.min.y - y, 0, y - BOX.max.y), dz = Math.max(BOX.min.z - z, 0, z - BOX.max.z); return dx * dx + dy * dy + dz * dz <= r * r; };
        if (p.sk?.some(k => Math.abs(k.z - pz) < 1.5 && hit(k.x, k.y + k.h * 0.5, k.z, k.r * 0.8))) return true;
        if (p.bn?.some(b => Math.abs(b.z - pz) < 1.5 && hit(b.x, b.y + 0.1, b.z, b.r * 0.65))) return true;
        continue;
      }
      for (const it of p.items) {
        if (Math.abs(it.base.z - pz) > 3) continue;
        if (p.type === 'riseStep' && Math.abs(pz - it.base.z) < D * 0.85 && feetY < it.base.y + it.a.yOff - 0.18) return true;
        if (p.type === 'hellAxe' && p.willLoose && it.rel) {
          const bx = (it.mirror ? -1 : 1) * AXE_LEN * Math.sin(it.a.roll), by = it.base.y - AXE_DROP * Math.cos(it.a.roll);
          if (Math.abs(pz - it.base.z) < 0.54 && Math.abs(bx - px) < 0.52 && headY > by - 0.14) return true;
        }
        if (p.type === 'wallAxe' && p.willLoose && it.rel && Math.abs(pz - it.base.z) < 0.5 && headY > it.base.y + it.a.yOff - 0.24) return true;
      }
    }
    return false;
  }

  dispose() {
    this.releaseAll(); this.rLights.forEach(l => this.scene.remove(l));
    this.riftFree.forEach(r => r.dispose()); this.gashes.forEach(g => this.scene.remove(g));
    [this.skPool, this.bnPool, this.rbPool].forEach(m => { this.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
  }
}
