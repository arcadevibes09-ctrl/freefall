import { setSlabMats } from '../../props/stair';
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { markTut, Run, seenTut } from '../../core/run';
import type { SoundManager } from '../../core/sfx';
import type { Act, PathCard, PathWorld, PostOpts, Telemetry } from '../../core/types';
import { floorY, LAND, pathState, SC, STAIR, STEP_LEN, type TurnKind, U_TURN } from './config';
import { Flight } from './flight';
import { Ghosts } from './ghosts';
import { Hazards, type Plan } from './hazards';
import { StairRig, type Pose } from './rig';
import { STYLES, styleById, type StyleDef } from './styles';

type State = 'run' | 'turn' | 'dead';
const D = STAIR.depth, R = STAIR.rise;

export class StairPath implements PathWorld {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(SC.fov, 1, 0.16, 68);
  readonly post: PostOpts = { mode: 0, bloom: 0.32, vig: SC.vig, warp: SC.warp, grain: 0, sat: 1, tint: [0.04, 0.04, 0.05] };

  private pool = [new Flight(), new Flight()];
  private stairs = this.pool[0];
  private spare: Flight | null = this.pool[1];
  private retired: Flight | null = null;
  private retT = 0;
  private spareM = new THREE.Matrix4();
  private spareOk = false;

  private hemi = new THREE.HemisphereLight(0x8898a2, 0x141518, SC.ambient);
  private lights: THREE.SpotLight[] = [];
  private nextLights: THREE.SpotLight[] = [];
  private obs!: Hazards;
  private ghosts!: Ghosts;
  private rig = new StairRig();

  private style: StyleDef = STYLES[0];
  private seed = (Math.random() * 1e9) | 0;
  private rng = new Rng((Math.random() * 1e9) | 0);
  private pPos = new THREE.Vector3();

  private state: State = 'run';
  private t = 0; private baseDist = 0; private turnQ = false;
  private lastDir: -1 | 1 = 1; private burst = 0; private lastArch: 'flat' | 'burst' | 'big' | 'mid' = 'mid';
  private speed = SC.speed * 0.85; private ramp = 0;
  private jump = -1; private duck = -1; private lift = 0; private duckAmt = 0; private leap = 1; private flat = 0;
  private deadT = 0; private jumpL = SC.jumpL;
  private lock: Plan | null = null; private hold: Plan | null = null;
  private queued: { k: 'jump' | 'slide'; plan: Plan; L: number } | null = null;
  private pendPlan: Plan[] | null = null;
  private fell = false; private fallD = 0; private fallV = 0;
  private lastStep = -1; private darkT = 8; private wasDark = false; private tut = true;

  private arc = {
    kind: 'U' as TurnKind, p0: new THREE.Vector2(), p1: new THREE.Vector2(), p2: new THREE.Vector2(), p3: new THREE.Vector2(),
    rx: 0.99, rz: 0.86, zLand: 0, len: 1, u: 0, t0: 0,
  };

  constructor(readonly run: Run = new Run(), private sfx?: SoundManager) {
    this.scene.add(this.cam, this.hemi);
    for (const s of this.pool) this.scene.add(s.root);
    const mk = () => { const l = new THREE.SpotLight(0xffffff, 0, 14, Math.PI / 2.3, 0.5, 1.8); l.target.position.set(0, -10, 0); this.scene.add(l, l.target); return l; };
    for (let i = 0; i < 3; i++) this.lights.push(mk());
    for (let i = 0; i < 2; i++) this.nextLights.push(mk());
  }

  private dist() { return this.baseDist + this.t * D; }
  private mps() { return Math.max(this.speed, 1.5) * D; }
  private apexD(L: number) { return this.mps() * (SC.jumpT / 2 + ((L - 1) * SC.jumpT) / Math.PI); }
  private slideLead() { return Math.max(1.35, this.mps() * 0.56); }
  private segLen(f: Flight) { return f.turnKind === 'U' ? f.landT * D + f.flatLen + 3.8 : f.doorT * D; }

  private pickRun() {
    const r = this.rng;
    if (this.burst > 0) { this.burst--; return { chunks: r.int(2, 3), dir: this.lastDir, turnKind: (this.burst === 0 ? 'U' : 'L') as TurnKind, flatLen: 0 }; }
    const pool: { kind: 'flat' | 'burst' | 'big' | 'mid'; weight: number }[] = [
      { kind: 'flat', weight: 30 }, { kind: 'burst', weight: 26 }, { kind: 'big', weight: 24 }, { kind: 'mid', weight: 20 },
    ];
    for (const p of pool) if (p.kind === this.lastArch) p.weight *= 0.18;
    const pick = r.weighted(pool).kind; this.lastArch = pick;
    if (pick === 'big' || r.chance(0.4)) this.lastDir = (-this.lastDir) as -1 | 1;
    if (pick === 'flat') return { chunks: r.int(4, 7), dir: this.lastDir, turnKind: (r.chance(0.55) ? 'L' : 'U') as TurnKind, flatLen: r.range(7, 13) };
    if (pick === 'burst') { this.burst = r.int(1, 2); return { chunks: r.int(2, 3), dir: this.lastDir, turnKind: 'L' as TurnKind, flatLen: 0 }; }
    if (pick === 'big') return { chunks: r.int(9, 14), dir: this.lastDir, turnKind: (r.chance(0.7) ? 'U' : 'L') as TurnKind, flatLen: r.chance(0.3) ? r.range(6, 9.5) : 0 };
    return { chunks: r.int(SC.turnMin, SC.turnMax), dir: this.lastDir, turnKind: (r.chance(0.6) ? 'U' : 'L') as TurnKind, flatLen: 0 };
  }

  private beginRun(first: boolean) {
    if (first) {
      for (const s of this.pool) { s.setFrame(null); s.root.visible = true; }
      this.retired = null; this.stairs = this.pool[0]; this.spare = this.pool[1];
      this.spare.begin({ lastChunk: 2, dir: 1, turnKind: 'U', salt: 0, baseDist: 0 });
      this.state = 'run';
    }
    const { chunks, dir, turnKind, flatLen } = this.pickRun();
    this.stairs.begin({ lastChunk: chunks, dir, turnKind, flatLen, salt: (Math.random() * 1e6) | 0, baseDist: this.baseDist });
    pathState.landT = this.stairs.landT; this.spareOk = false;
    const plan = this.obs.makePlan(this.stairs.landT, this.baseDist, this.stairs.litMask());
    this.stairs.setHoles(this.obs.holesOf(plan));
    this.obs.useRun(plan, this.baseDist);
    this.pendPlan = this.lock = this.hold = this.queued = null;
    if (first) this.ghosts.reset();
    this.t = 0; this.turnQ = false; this.jump = this.duck = -1; this.lift = this.duckAmt = this.flat = 0; this.leap = 1; this.lastStep = -1;
    this.rig.snap();
  }

  private prepSpare() {
    if (!this.spare || this.spareOk) return;
    const { chunks, dir, turnKind, flatLen } = this.pickRun(), A = this.stairs, nextD = this.baseDist + this.segLen(A);
    this.spare.begin({ lastChunk: chunks, dir, turnKind, flatLen, salt: (Math.random() * 1e6) | 0, baseDist: nextD });
    this.pendPlan = this.obs.makePlan(this.spare.landT, nextD, this.spare.litMask());
    this.spare.setHoles(this.obs.holesOf(this.pendPlan));
    this.spareM.compose(A.exitPos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), A.exitYaw), new THREE.Vector3(1, 1, 1));
    this.spare.setFrame(this.spareM); this.spare.root.visible = true;
    this.spare.update(0, this.nextLights, 3); this.spareOk = true;
  }

  private endTurn() {
    const A = this.stairs, B = this.spare!, sLen = this.segLen(A);
    A.setFrame(this.spareM.clone().invert()); B.setFrame(null);
    this.retired = A; this.retT = 0.65; this.spare = null; this.stairs = B; pathState.landT = B.landT;
    this.baseDist += sLen;
    this.obs.useRun(this.pendPlan ?? this.obs.makePlan(B.landT, this.baseDist, B.litMask()), this.baseDist);
    this.pendPlan = this.lock = this.hold = this.queued = null;
    this.ghosts.newRun(sLen); this.rig.shiftY(-A.exitPos.y); this.rig.shiftYaw(-A.exitYaw);
    this.t = 0; this.turnQ = false; this.jump = this.duck = -1; this.lift = this.duckAmt = 0; this.leap = 1; this.spareOk = false;
    this.state = 'run';
  }

  private bez(u: number, out: THREE.Vector2) {
    const k = 1 - u, k2 = k * k, u2 = u * u, a = this.arc;
    return out.set(k2 * k * a.p0.x + 3 * k2 * u * a.p1.x + 3 * k * u2 * a.p2.x + u2 * u * a.p3.x, k2 * k * a.p0.y + 3 * k2 * u * a.p1.y + 3 * k * u2 * a.p2.y + u2 * u * a.p3.y);
  }
  private bezT(u: number, out: THREE.Vector2) {
    const k = 1 - u, a = this.arc;
    return out.set(3 * k * k * (a.p1.x - a.p0.x) + 6 * k * u * (a.p2.x - a.p1.x) + 3 * u * u * (a.p3.x - a.p2.x), 3 * k * k * (a.p1.y - a.p0.y) + 6 * k * u * (a.p2.y - a.p1.y) + 3 * u * u * (a.p3.y - a.p2.y));
  }

  private startTurn() {
    const A = this.stairs, a = this.arc; this.prepSpare();
    a.kind = A.turnKind; a.u = 0; a.t0 = this.t; a.zLand = -(A.landT * D + A.flatLen);
    if (a.kind === 'U') {
      a.rx = (STAIR.width + U_TURN.gap) * 0.50; a.rz = 0.86;
      const h = ((a.rx - a.rz) / (a.rx + a.rz)) ** 2;
      a.len = 0.5 * Math.PI * (a.rx + a.rz) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    } else {
      const z0 = -this.t * D, zc = -A.doorT * D, dz = Math.max(0.55, z0 - zc);
      a.p0.set(0, z0); a.p1.set(0, z0 - dz * 0.68); a.p2.set(A.dir * LAND.doorHalf * 0.32, zc); a.p3.set(A.dir * LAND.doorHalf, zc);
      let len = 0; const pr = a.p0.clone(), tp = new THREE.Vector2();
      for (let i = 1; i <= 28; i++) { this.bez(i / 28, tp); len += tp.distanceTo(pr); pr.copy(tp); }
      a.len = Math.max(len, 0.45);
    }
    this.state = 'turn'; this.sfx?.play('turn', 0.4, 1, 0.08);
  }

  private startJump(L: number, plan: Plan | null) { this.jump = 0; this.jumpL = L; this.lock = plan; this.queued = null; this.rig.launch(); this.sfx?.play('jump', 0.65, 1, 0.08); }
  private startSlide(plan: Plan | null) { this.duck = 0; this.hold = this.lock = plan; this.queued = null; this.rig.slideStart(); this.sfx?.play('slide', 0.72, 0.96, 0.06); }

  private takeHit(reason: string, didFall = false, autoTurn = false) {
    const res = this.run.hit(reason);
    if (res === 'ignored') return;
    if (res === 'dead') {
      this.fell = didFall; this.fallD = this.fallV = 0; this.state = 'dead'; this.deadT = 0; this.turnQ = false; this.speed = this.leap = 0;
      this.sfx?.impact(didFall); return;
    }
    this.speed = Math.max(SC.speed * 0.82, this.speed * 0.52); this.ramp *= 0.25; this.rig.fx.shake = 0.72; this.sfx?.impact(false);
    if (autoTurn) { this.turnQ = true; if (this.t >= this.stairs.turnStartT) this.startTurn(); }
    else if (didFall && this.jump < 0) this.startJump(SC.jumpL, null);
  }

  private floorTgt(tv: number) {
    let f = -(tv + 0.5) * R;
    if (tv < 4) { const u = clamp(tv / 4, 0, 1), u2 = u * u, u3 = u2 * u; f = (2 * u3 - 3 * u2 + 1) * (-0.5 * R) + (-2 * u3 + 3 * u2) * (-4.5 * R) + (u3 - u2) * (-4 * R); }
    const tA = this.stairs.landT - 2.5;
    if (tv >= tA) { const u = clamp((tv - tA) / 4, 0, 1); f = -(tA + 0.5) * R - 4 * R * (u - 0.5 * u * u); }
    return f;
  }

  init(card: PathCard) {
    this.tut = !seenTut('stair'); this.sfx?.loadFamily('stair');
    this.style = styleById(card.variant) ?? STYLES[0];
    this.obs = new Hazards(this.scene); this.ghosts = new Ghosts(this.scene);
    for (const s of this.pool) s.setStyle(this.style, this.seed);
    setSlabMats(this.pool[0].stepMat, this.pool[0].trimMat);
    this.obs.setStyleLight(this.style.light);
    this.scene.background = new THREE.Color(this.style.fog);
    this.scene.fog = new THREE.FogExp2(this.style.fog, SC.fog);
    for (const l of [...this.lights, ...this.nextLights]) l.color.setHex(this.style.light);
    this.reset();
  }

  reset() {
    this.run.reset(); this.state = 'run'; this.speed = SC.speed * 0.85; this.ramp = this.baseDist = this.deadT = 0;
    this.lastDir = 1; this.burst = 0; this.lastArch = 'mid'; this.rng = new Rng((Math.random() * 1e9) | 0);
    this.rig.fx.shake = 0; this.fell = false; this.fallD = this.fallV = 0;
    this.beginRun(true);
  }

  act(a: Act) {
    if (this.state !== 'run') return;
    if (a === 'left' || a === 'right') {
      const d: -1 | 1 = a === 'left' ? -1 : 1, A = this.stairs;
      if (this.turnQ || (A.turnStartT - this.t) * D > SC.turnWin + 5 || this.t > A.wallT) return;
      if (d !== A.dir && this.run.invuln <= 0) { this.takeHit('you ran into the wrong wall', false, true); return; }
      this.turnQ = true; return;
    }
    if (this.jump >= 0 || this.duck >= 0) return;
    this.queued = null; const th = this.obs.nearest(this.t);
    if (a === 'jump') {
      if (!th || th.mode === 'slide') { this.startJump(SC.jumpL, null); return; }
      const k = this.mps(), f = Math.sqrt(Math.max(0.05, 1 - th.h / SC.jumpH));
      const Lw = 1 + ((((th.ce - th.cs) * D) / (f * 0.9) / (k * SC.jumpT) - 1) * Math.PI) / 2;
      const L = clamp(Math.max(SC.jumpL, Lw * 1.02), 1.2, 3.2), ap = this.apexD(L), mid = ((th.cs + th.ce) / 2 - this.t) * D;
      if (mid > ap + 0.15) { if (mid - ap <= SC.dodgeEarly) this.queued = { k: 'jump', plan: th, L }; else this.startJump(SC.jumpL, th); }
      else if (mid < ap - 0.05) { const Lh = 1 + ((mid / k - SC.jumpT / 2) * Math.PI) / SC.jumpT; this.startJump(clamp(Math.max(1.2, Lh), 1.2, SC.jumpL), th); }
      else this.startJump(L, th);
    } else {
      if (!th || th.mode === 'jump') { this.startSlide(null); return; }
      const front = (th.cs - this.t) * D, lead = this.slideLead();
      if (front > lead + 0.05) { if (front - lead <= SC.dodgeEarly) this.queued = { k: 'slide', plan: th, L: 1 }; else this.startSlide(null); }
      else this.startSlide(th);
    }
  }

  private logic(dt: number): Pose {
    const A = this.stairs, diff = clamp(this.dist() / SC.diffDist, 0, 1), fx = this.rig.fx, turn = this.state === 'turn';
    if (dt > 0 && this.state !== 'dead') { if (this.tut && this.dist() >= SC.tutDist) { this.tut = false; markTut('stair'); } }

    this.ramp = Math.min(this.ramp + SC.ramp * dt, SC.maxSpeed - SC.speed);
    let tgt = Math.min(SC.maxSpeed, SC.speed + SC.speedGain * diff + this.ramp);
    if (turn) tgt *= SC.turnSpd; if (this.state === 'dead') tgt = 0;
    this.speed += (tgt - this.speed) * (1 - Math.exp(-dt / (this.state === 'dead' ? 0.12 : 0.75)));

    if (this.jump >= 0) { this.jump += dt / SC.jumpT; if (this.jump >= 1) { this.jump = -1; this.rig.land(); this.sfx?.play('land', 0.72, 1, 0.08); } }
    if (this.duck >= 0) {
      if (this.hold && this.t < this.hold.ce + 0.65 && this.state === 'run' && this.duck >= 0.48) this.duck = 0.48;
      else this.duck += dt / SC.duckT;
      if (this.duck >= 1) { this.duck = -1; this.hold = null; this.rig.slideEnd(); }
    }
    if (this.jump < 0 && this.duck < 0) this.lock = null;

    if (this.state === 'run' && this.queued) {
      const q = this.queued;
      if (this.t > q.plan.ce || this.jump >= 0 || this.duck >= 0) this.queued = null;
      else if (q.k === 'jump' && ((q.plan.cs + q.plan.ce) / 2 - this.t) * D <= this.apexD(q.L) + 0.02) this.startJump(q.L, q.plan);
      else if (q.k === 'slide' && (q.plan.cs - this.t) * D <= this.slideLead()) this.startSlide(q.plan);
    }

    this.lift = this.state === 'dead' ? this.lift * Math.exp(-dt / 0.12) : this.jump >= 0 ? SC.jumpH * 4 * this.jump * (1 - this.jump) : 0;
    this.duckAmt = this.duck >= 0 ? smooth(0, 0.1, this.duck) * (1 - smooth(0.8, 1, this.duck)) : 0;
    this.leap = Math.max(1, this.jump >= 0 ? 1 + (this.jumpL - 1) * Math.sin(Math.PI * this.jump) : 1, this.duck >= 0 ? 1 + (SC.duckL - 1) * this.duckAmt : 1);
    fx.lift = this.lift; fx.jumpU = this.jump; fx.duck = this.duckAmt;
    const ah = this.obs.overheadAhead(this.t); fx.up = smooth(26, 14, ah) * smooth(-5, -0.5, ah);
    this.flat += ((turn ? 1 - smooth(0.65, 1, this.arc.u) * 0.5 : smooth(A.landT - 3.6, A.landT, this.t)) - this.flat) * (1 - Math.exp(-dt / 0.28));
    fx.flat = this.flat; fx.turnLead = !turn && this.state === 'run' ? smooth(A.turnStartT - 3.6, A.turnStartT, this.t) * (-A.dir * 0.055) : 0;

    const straight = (): Pose => ({ x: 0, z: -this.t * D, yaw: 0, floor: this.floorTgt(this.t) - this.fallD });
    if (this.state === 'dead') { this.t += this.speed * dt; this.deadT += dt; fx.shake = Math.max(0, 1 - this.deadT / 0.5); if (this.fell) { this.fallV += 14 * dt; this.fallD += this.fallV * dt; } return straight(); }

    if (turn) {
      const a = this.arc; a.u = Math.min(1, a.u + (this.speed * this.leap * D * dt) / a.len); this.t = a.t0 + (a.u * a.len) / D; fx.turnLead = 0;
      const uS = 0.55 * a.u + 0.45 * a.u * a.u * (3 - 2 * a.u), y0 = this.floorTgt(a.t0), y1 = -A.landT * R - 0.5 * R;
      let px = 0, pz = 0, yaw = 0, fl = y1;
      if (a.kind === 'U') {
        const th = uS * Math.PI, tl = Math.min(Math.PI, th + 0.1 * (1 - a.u));
        px = A.dir * a.rx * (1 - Math.cos(th)); pz = a.zLand - a.rz * Math.sin(th);
        yaw = -A.dir * Math.atan2(a.rx * Math.sin(tl), a.rz * Math.cos(tl)); fl = lerp(y0, y1, smooth(0.55, 1, a.u));
      } else {
        const p = this.bez(a.u, new THREE.Vector2()), lk = this.bezT(Math.min(1, a.u + 0.12 * (1 - a.u)), new THREE.Vector2());
        px = p.x; pz = p.y; yaw = Math.atan2(-lk.x, -lk.y); fl = lerp(y0, y1, smooth(0.45, 1, a.u));
      }
      if (a.u >= 1) { this.endTurn(); return straight(); }
      return { x: px, z: pz, yaw, floor: fl };
    }

    this.t += this.speed * this.leap * dt; fx.shake = Math.max(0, fx.shake - dt * 2.2);
    if (A.wallT * D - this.t * D < 34) this.prepSpare();
    if (this.turnQ && this.t >= A.turnStartT) { this.startTurn(); return straight(); }
    if ((A.wallT - this.t) * D <= 0.35) { this.takeHit('you ran into the wall', false, true); return straight(); }

    if (this.run.invuln <= 0) {
      const pz = -this.t * D, fY = floorY(this.t) + this.lift + 0.04, hY = floorY(this.t) + SC.eye + this.lift - this.duckAmt * SC.duckDrop;
      const skip = this.jump >= 0 || this.duck >= 0 ? this.lock : null, near = this.obs.nearest(this.t);
      const inside = !!near && this.t >= near.cs && this.t <= near.ce;
      const axe = near?.type === 'hellAxe' || near?.type === 'wallAxe';
      const wrong = inside && ((near!.mode === 'slide' && (!axe || near!.willLoose) && this.jump >= 0) || (near!.mode === 'jump' && this.duck >= 0));
      if (wrong || this.obs.collide(this.cam.position.x, pz, fY, hY, skip)) this.takeHit('something was in the way');
      else if (this.lift < 0.06 && this.jump < 0 && !(skip && skip.type === 'gap') && this.obs.holeAt(Math.floor(this.t))) this.takeHit('you fell into the rift', true);
    }
    return straight();
  }

  step(dt: number, raw: number, time: number): Telemetry {
    const pose = this.logic(dt), A = this.stairs, turn = this.state === 'turn';
    const tv = turn ? this.arc.t0 + (this.arc.u * this.arc.len) / D : this.t;
    A.update(this.t, this.lights);
    if (this.spareOk && this.spare) this.spare.update(-(turn ? (1 - this.arc.u) * this.arc.len : Math.max(0, (A.turnStartT - this.t) * D)) / D, this.nextLights, 3);
    else for (const l of this.nextLights) l.intensity = 0;

    if (this.retired && dt > 0 && (this.retT -= dt) <= 0) {
      this.retired.root.visible = false; this.retired.begin({ lastChunk: 2, dir: 1, turnKind: 'U', salt: 0, baseDist: 0 });
      this.retired.setFrame(null); this.spare = this.retired; this.retired = null;
    }

    const near = this.obs.nearest(this.t), effSpd = this.speed * this.leap;
    const airAh = near && near.mode === 'jump' && near.cs > this.t ? (near.cs - this.t) * D : Infinity;
    this.rig.update(dt, tv, effSpd, this.cam, pose, airAh, this.duckAmt > 0.08 ? this.obs.axeCeil(pose.z) : Infinity);
    this.pPos.copy(this.cam.position);
    this.obs.setClip(this.state !== 'dead');

    let inDark = false;
    if (!turn) {
      const marks = A.marks(); inDark = !marks.some(m => m.hasLamp && !m.dead && Math.abs(m.pos.z - this.pPos.z) < 4.4);
      this.obs.update(this.t, this.pPos, effSpd, time, dt);
      if (this.ghosts.update(this.pPos, marks, this.style.light, time, this.obs.occupied(), inDark)) {
        this.sfx?.play('ghost_cloak', 0.9, 1, 0.05, this.ghosts.lastSide * 0.55);
      }
    } else {
      this.obs.update(this.t, this.pPos, effSpd, time, dt);
      this.ghosts.update(this.pPos, [], this.style.light, time, undefined, false);
    }

    this.hemi.intensity = (SC.ambient + SC.wallGlow) * (1 - SC.dark * 0.4);
    [...this.lights, ...this.nextLights].forEach((l, i) => {
      if (l.userData.assigned) l.intensity *= (1 - SC.flicker * Math.max(0, Math.sin(time * 31 + i * 4.7) * Math.sin(time * 11.5 + i))) * (1 - SC.dark * 0.45) * A.dim;
      else l.intensity = 0;
    });

    const sp01 = clamp((this.speed - 2) / (SC.maxSpeed - 2), 0, 1);
    const fear = Math.min(1, (this.state === 'dead' ? 1 : this.ghosts.fear) + this.obs.riftProx * 0.45);
    if (dt > 0 && this.state !== 'dead') {
      if (this.lift < 0.04 && this.duckAmt < 0.15) {
        const idx = Math.floor(tv + 1.65);
        if (idx !== this.lastStep) { this.lastStep = idx; if (effSpd > 0.2) this.sfx?.step('step_stair', sp01); }
      }
      if (inDark && !this.wasDark) this.darkT = 5 + Math.random() * 6;
      this.wasDark = inDark;
      if (inDark && fear < 0.2 && (this.darkT -= dt) <= 0) { this.darkT = 14 + Math.random() * 16; this.sfx?.play('indark', 0.7, 1, 0.06, (Math.random() * 2 - 1) * 0.75); }
      this.sfx?.updateAmbience('ambient_1', 0.16); this.sfx?.updateVitals(dt, sp01, fear);
    } else this.sfx?.updateAmbience('ambient_1', 0.04);

    const peril = Math.max(fear * 0.8, this.obs.riftProx, this.lift > 0.04 ? 0.42 : 0);
    this.rig.fx.danger += (peril - this.rig.fx.danger) * Math.min(1, 5 * raw);
    this.post.vig = this.rig.vig;
    this.post.warp += ((SC.warp + (this.lift > 0.04 ? 0.04 : 0) + this.duckAmt * 0.018) - this.post.warp) * Math.min(1, 5 * raw);
    this.post.grain += (peril * 0.022 - this.post.grain) * (1 - Math.exp(-raw / (peril * 0.022 > this.post.grain ? 0.2 : 0.75)));

    let cue = '';
    if (this.tut && this.dist() < SC.tutDist && this.state === 'run') {
      const dtTurn = (A.turnStartT - this.t) * D;
      if (!this.turnQ && dtTurn > 0 && dtTurn < 8) cue = A.dir < 0 ? 'LEFT' : 'RIGHT';
      else if (near && (near.cs - this.t) * D > 0 && (near.cs - this.t) * D < 8.5) cue = near.mode === 'jump' ? 'UP' : 'DOWN';
      else if (this.dist() < 12) cue = 'UP · DODGE · DOWN';
    }

    return { dist: this.dist(), speed: effSpd * STEP_LEN, zone: this.style.label, danger: peril, cue, lives: this.run.lives, maxLives: this.run.maxLives, paused: this.run.paused };
  }

  dispose() {
    this.sfx?.stopAmbience();
    this.pool.forEach(s => { this.scene.remove(s.root); s.dispose(); });
    this.obs?.dispose(); this.ghosts?.dispose();
    [...this.lights, ...this.nextLights].forEach(l => this.scene.remove(l, l.target));
  }
}
export { StairPath as StairWorld };
