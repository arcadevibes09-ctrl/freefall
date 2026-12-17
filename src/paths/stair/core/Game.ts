import * as THREE from 'three';
import { cfg, editor, STAIR, LAND, path, floorY, TurnKind } from '../config';
import { Rng } from './rng';
import { Post } from './Post';
import { Staircase, U_TURN, SQ_TURN } from '../world/Staircase';
import { STYLES, StyleDef, styleById } from '../world/styles';
import { Obstacles, Plan } from '../world/Obstacles';
import { Ghosts } from '../world/Ghosts';
import { RiftGate, setRiftWallTexture } from '../world/RiftGate';
import { setRiseStepMaterial } from '../world/ProceduralModels';
import { VisionFX } from '../player/VisionFX';
import { smooth } from '../world/Actor';
import { CameraRig, Pose } from '../player/CameraRig';
import { HeadLight } from '../player/HeadLight';
import { Legs } from '../player/Legs';
import { Input } from '../player/Input';
import { AudioEngine } from '../player/Audio';
import { Hud } from '../../../ui/Hud';

type State = 'run' | 'turning' | 'dead';
const DEATH_LOCK = 0.7;
const D = STAIR.depth, R = STAIR.rise;

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(cfg.fov, 1, 0.16, 68);
  readonly audio = new AudioEngine();
  style!: StyleDef;
  onFps?: (fps: number) => void;

  private post: Post;
  private pool = [new Staircase(), new Staircase()];
  private stairs = this.pool[0];
  private spare: Staircase | null = this.pool[1];
  private retired: Staircase | null = null;
  private retiredT = 0;
  private spareFrame = new THREE.Matrix4();
  private spareReady = false;
  private rig = new CameraRig();
  private vision = new VisionFX();
  private headLight: HeadLight;
  private legs: Legs;
  private ghosts: Ghosts;
  private obstacles: Obstacles;
  private input: Input;
  private hud = new Hud();
  private hemi = new THREE.HemisphereLight(0xffffff, 0x0a0a0c, cfg.ambient);
  // 4 persistent lights for current flight + 2 dedicated lights for upcoming flight (zero pop-in at turns!)
  private lights: THREE.SpotLight[] = [];
  private nextLights: THREE.SpotLight[] = [];
  private turnGate: RiftGate;
  private turnGateLight: THREE.PointLight;
  private clock = new THREE.Clock();
  private seed = (Math.random() * 1e9) | 0;
  private runRng = new Rng((Math.random() * 1e9) | 0);
  private playerPos = new THREE.Vector3();
  private runIdx = 0;
  private lastDir: -1 | 1 = 1;
  private burstLeft = 0;
  private lastArchetype: 'flat' | 'burst' | 'big' | 'mid' = 'mid';


  private state: State = 'run';
  private t = 0;
  private baseDist = 0;
  private turnQueued = false;
  private arc = {
    kind: 'U' as TurnKind,
    p0: new THREE.Vector2(),
    p1: new THREE.Vector2(),
    p2: new THREE.Vector2(),
    p3: new THREE.Vector2(),
    rx: 0.99,
    rz: 1.45,
    zLand: 0,
    len: 1,
    u: 0,
    t0: 0,
  };
  private jump = -1;
  private duck = -1;
  private lift = 0;
  private duckAmt = 0;
  private leap = 1;
  private flat = 0;
  private sinceSwap = 99;
  private deadTime = 0;
  private speed = 0;
  private rampBonus = 0;

  private jumpL = 2.42;
  private lock: Plan | null = null;
  private holdPlan: Plan | null = null;
  private queued: { kind: 'jump' | 'slide'; plan: Plan; L: number } | null = null;
  private pendingPlan: Plan[] | null = null;
  private fell = false; private fallDepth = 0; private fallV = 0;
  private time = 0;
  private lastBlur = -1;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 60;
  private stepIdx = 0;
  private lensWarp = cfg.vrWarp;
  private tensionGrain = 0;
  private styleIdx = 0;

  private hudSpan!: HTMLSpanElement;
  private autoBtn!: HTMLButtonElement;
  private soundBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.localClippingEnabled = true;
    host.appendChild(this.renderer.domElement);

    this.post = new Post(this.renderer);

    this.scene.add(this.camera, this.hemi);
    for (const s of this.pool) this.scene.add(s.root);
    this.headLight = new HeadLight(this.camera);

    const mkSpot = () => {
      const l = new THREE.SpotLight(0xffffff, 0, 12, Math.PI / 2.5, 0.5, 2);
      l.target.position.set(0, -10, 0);
      this.scene.add(l, l.target);
      return l;
    };
    for (let i = 0; i < 4; i++) this.lights.push(mkSpot());
    for (let i = 0; i < 2; i++) this.nextLights.push(mkSpot());

    this.turnGateLight = new THREE.PointLight(0x6e1e12, 0, 3.8, 2.4);
    this.scene.add(this.turnGateLight);

    this.turnGate = new RiftGate(this.scene);
    this.legs = new Legs(this.scene);
    this.ghosts = new Ghosts(this.scene, this.renderer, this.camera);
    this.obstacles = new Obstacles(this.scene, this.renderer);

    this.buildMinimalPills();
    this.hud.onRetry = () => this.restart();
    this.hud.onHome = () => this.restart();

    this.applyStyle();
    this.beginRun(true);
    window.addEventListener('resize', () => this.resize());

    this.input = new Input(this.renderer.domElement);
    this.input.onJump = () => this.doJump();
    this.input.onDuck = () => this.doDuck();
    this.input.onTurn = d => this.doTurn(d);
    this.input.onTap = () => {
      if (this.state === 'dead') {
        if (this.deadTime > DEATH_LOCK) this.restart();
      } else {
        this.setPaused(!cfg.paused);
      }
    };
    window.addEventListener('keydown', e => {
      if (e.repeat) return;
      if (e.code === 'KeyP' || e.code === 'Escape') this.setPaused(!cfg.paused);
    });

    this.resize();
  }

  private buildMinimalPills() {
    const bar = document.createElement('div');
    bar.style.cssText =
      'position:fixed;left:10px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:22;' +
      'display:flex;align-items:center;gap:6px;font:600 10px/1 ui-monospace,Menlo,monospace;' +
      'color:rgba(235,235,230,0.92);user-select:none;';
    document.body.appendChild(bar);

    const pillCss =
      'background:rgba(12,10,12,0.72);color:#eceae6;border:1px solid rgba(255,105,65,0.28);' +
      'border-radius:6px;padding:5px 8px;font:600 10px/1 ui-monospace,Menlo,monospace;backdrop-filter:blur(6px);';

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.style.cssText = pillCss;
    this.pauseBtn.textContent = 'PAUSE';
    this.pauseBtn.onclick = () => this.setPaused(!cfg.paused);

    this.autoBtn = document.createElement('button');
    this.autoBtn.type = 'button';
    this.autoBtn.style.cssText = pillCss;
    this.autoBtn.textContent = cfg.autoPlay ? 'AUTO: ON' : 'MANUAL';
    this.autoBtn.onclick = () => {
      cfg.autoPlay = !cfg.autoPlay;
      this.autoBtn.textContent = cfg.autoPlay ? 'AUTO: ON' : 'MANUAL';
    };

    this.soundBtn = document.createElement('button');
    this.soundBtn.type = 'button';
    this.soundBtn.style.cssText = pillCss;
    this.soundBtn.textContent = cfg.audio ? 'SOUND: ON' : 'SOUND: OFF';
    this.soundBtn.onclick = () => {
      cfg.audio = !cfg.audio;
      if (cfg.audio) { this.audio.init(); this.audio.resume(); }
      this.soundBtn.textContent = cfg.audio ? 'SOUND: ON' : 'SOUND: OFF';
    };

    const styleBtn = document.createElement('button');
    styleBtn.type = 'button';
    styleBtn.style.cssText = pillCss;
    styleBtn.textContent = 'STYLE';
    styleBtn.onclick = () => {
      this.styleIdx = (this.styleIdx + 1) % STYLES.length;
      cfg.style = STYLES[this.styleIdx].id;
      this.applyStyle();
    };

    this.hudSpan = document.createElement('span');
    this.hudSpan.style.cssText =
      'background:rgba(12,10,12,0.58);padding:5px 8px;border-radius:6px;letter-spacing:0.8px;' +
      'text-shadow:0 1px 4px rgba(0,0,0,0.85);backdrop-filter:blur(4px);';

    bar.append(this.pauseBtn, this.autoBtn, this.soundBtn, styleBtn, this.hudSpan);
  }

  private setPaused(p: boolean) {
    cfg.paused = p;
    this.pauseBtn.textContent = p ? 'PAUSED' : 'PAUSE';
    this.pauseBtn.style.background = p ? 'rgba(185,38,24,0.78)' : 'rgba(12,10,12,0.72)';
    this.audio.setVolume(p ? 0 : cfg.masterVolume);
  }

  applyStyle() {
    this.style = cfg.style === 'random'
      ? STYLES[Math.floor(new Rng(this.seed).next() * STYLES.length)]
      : (styleById(cfg.style) ?? STYLES[0]);
    for (const s of this.pool) s.setStyle(this.style, this.seed);
    setRiftWallTexture(this.pool[0].wallTexture);
    setRiseStepMaterial(this.pool[0].stepMaterial, this.pool[0].trimMaterial);
    this.obstacles.setStyleLight(this.style.light);
    this.audio.setSurface(this.style.id);
    this.scene.background = new THREE.Color(this.style.fog);
    this.scene.fog = new THREE.FogExp2(this.style.fog, cfg.fogDensity);
    for (const l of [...this.lights, ...this.nextLights]) l.color.setHex(this.style.light);
    if (this.stairs) this.beginRun(true);
  }

  reroll() {
    this.seed = (Math.random() * 1e9) | 0;
    this.applyStyle();
  }

    restart() {
    this.state = 'run';
    this.speed = 0;
    this.rampBonus = 0;
    this.baseDist = 0;
    this.deadTime = 0;
    this.runIdx = 0;
    this.lastDir = 1;
    this.burstLeft = 0;
    this.lastArchetype = 'mid';
    this.runRng = new Rng((Math.random() * 1e9) | 0);
    this.rig.fx.shake = 0;
    this.vision.reset();
    this.fell = false; this.fallDepth = 0; this.fallV = 0;
    this.hud.hideDeath();
    this.hud.setFade(0);
    this.beginRun(true);
  }


  start() {
    this.clock.start();
    requestAnimationFrame(this.frame);
  }

  private distance() { return this.baseDist + this.t * D; }

  /** Only Big 180° Switchback Platforms ('U', ~65%) & Tall-Building Square 90° Platforms ('L', ~35%) */
    private pickRun() {
    this.runIdx++;
    const rng = this.runRng;

    if (this.burstLeft > 0) {
      this.burstLeft--;
      const isLast = this.burstLeft === 0;
      const turnKind: TurnKind = isLast ? 'U' : 'L';
      return {
        chunks: rng.int(2, 3),
        dir: this.lastDir,
        turnKind,
        flatLen: 0,
      };
    }

    const pool: { kind: 'flat' | 'burst' | 'big' | 'mid'; weight: number }[] = [
      { kind: 'flat',  weight: 30 },
      { kind: 'burst', weight: 26 },
      { kind: 'big',   weight: 24 },
      { kind: 'mid',   weight: 20 },
    ];
    for (const p of pool) {
      if (p.kind === this.lastArchetype) p.weight *= 0.18;
    }
    const pick = rng.weighted(pool).kind;
    this.lastArchetype = pick;

    if (pick === 'big' || rng.chance(0.40)) {
      this.lastDir = (-this.lastDir) as -1 | 1;
    }

    if (pick === 'flat') {
      return {
        chunks: rng.int(4, 7),
        dir: this.lastDir,
        turnKind: (rng.chance(0.55) ? 'L' : 'U') as TurnKind,
        flatLen: rng.range(7.0, 13.0),
      };
    }

    if (pick === 'burst') {
      this.burstLeft = rng.int(1, 2);
      return {
        chunks: rng.int(2, 3),
        dir: this.lastDir,
        turnKind: 'L' as TurnKind,
        flatLen: 0,
      };
    }

    if (pick === 'big') {
      return {
        chunks: rng.int(9, 14),
        dir: this.lastDir,
        turnKind: (rng.chance(0.70) ? 'U' : 'L') as TurnKind,
        flatLen: rng.chance(0.30) ? rng.range(6.0, 9.5) : 0,
      };
    }

    return {
      chunks: rng.int(Math.max(4, Math.round(cfg.turnMin)), Math.max(6, Math.round(cfg.turnMax))),
      dir: this.lastDir,
      turnKind: (rng.chance(0.60) ? 'U' : 'L') as TurnKind,
      flatLen: 0,
    };
  }

  private placeDecoyTurnGate() {
    const A = this.stairs;
    if (Math.random() > 0.65) {
      this.turnGate.release();
      return;
    }
    const yLand = -A.landT * R;
    const zBackU = -(A.landT * D + A.flatLen + U_TURN.depth) + 0.010;
    const zBackL = -(A.landT * D + A.flatLen + SQ_TURN.depth) + 0.010;

    if (A.turnKind === 'U') {
      const pos = new THREE.Vector3(0, yLand + 1.24, zBackU);
      this.turnGate.setupWall(pos, 0);
      return;
    }
    const onDeadEnd = Math.random() < 0.60;
    if (onDeadEnd) {
      const pos = new THREE.Vector3(0, yLand + 1.24, zBackL);
      this.turnGate.setupWall(pos, 0);
    } else {
      const wrongSide = -A.dir;
      const pos = new THREE.Vector3(wrongSide * (STAIR.width / 2 - 0.010), yLand + 1.24, -A.doorT * D);
      this.turnGate.setupWall(pos, -wrongSide * (Math.PI / 2));
    }
  }




  private activate(s: Staircase) {
    this.stairs = s;
    path.landT = s.landT;
    this.placeDecoyTurnGate();
  }

    


  private beginRun(first: boolean) {
    if (first) {
      for (const s of this.pool) { s.setFrame(null); s.root.visible = true; }
      this.retired = null;
      this.activate(this.pool[0]);
      this.spare = this.pool[1];
      this.spare.beginSegment({ lastChunk: 2, dir: 1, turnKind: 'U', salt: 0, baseDist: 0 });
      this.state = 'run';
    }
    const { chunks, dir, turnKind, flatLen } = this.pickRun();
    this.stairs.beginSegment({ lastChunk: chunks, dir, turnKind, flatLen, salt: (Math.random() * 1e6) | 0, baseDist: this.baseDist });
    path.landT = this.stairs.landT;
    this.placeDecoyTurnGate();
    this.spareReady = false;

    const plan = this.obstacles.makePlan(this.stairs.landT, this.baseDist, this.stairs.litMask());
    this.stairs.setHoles(this.obstacles.holesOf(plan));
    this.obstacles.useRun(plan, this.baseDist);
    this.pendingPlan = null;
    this.lock = null; this.holdPlan = null; this.queued = null;
    if (first) this.ghosts.reset();
    this.t = 0;
    this.turnQueued = false;
    this.jump = -1; this.duck = -1; this.lift = 0; this.duckAmt = 0; this.leap = 1;
    this.flat = 0; this.sinceSwap = 99;
    this.legs.group.position.set(0, 0, 0); this.legs.group.rotation.set(0, 0, 0);
    this.rig.snap();
  }

    private segLength(A: Staircase): number {
    return A.turnKind === 'U' ? (A.landT * D + A.flatLen + 3.8) : (A.doorT * D);
  }


  private prepareSpare() {
    if (!this.spare || this.spareReady) return;
        const { chunks, dir, turnKind, flatLen } = this.pickRun();
    const A = this.stairs;
    const nextDist = this.baseDist + this.segLength(A);
    this.spare.beginSegment({ lastChunk: chunks, dir, turnKind, flatLen, salt: (Math.random() * 1e6) | 0, baseDist: nextDist });
    this.pendingPlan = this.obstacles.makePlan(this.spare.landT, nextDist, this.spare.litMask());
    this.spare.setHoles(this.obstacles.holesOf(this.pendingPlan));

    const pos = A.exitPos;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), A.exitYaw);
    this.spareFrame.compose(pos, q, new THREE.Vector3(1, 1, 1));
    this.spare.setFrame(this.spareFrame);
    this.spare.root.visible = true;
    // Pre-build first 2 chunks immediately so walls & stairs are 100% visible well before the turn!
    this.spare.update(0, this.nextLights, 2);
    this.spareReady = true;
  }

  private completeTurn() {
    const A = this.stairs, B = this.spare!;
    const segLen = this.segLength(A);
    const yl = A.exitPos.y;
    const exitYaw = A.exitYaw;
    const inv = this.spareFrame.clone().invert();
    A.setFrame(inv);
    B.setFrame(null);
    this.retired = A; this.retiredT = 0.65;
    this.spare = null;
    this.activate(B);
    this.baseDist += segLen;
    if (this.pendingPlan) this.obstacles.useRun(this.pendingPlan, this.baseDist);
    else this.obstacles.newRun(B.landT, this.baseDist, B.litMask());
    this.pendingPlan = null;
    this.lock = null; this.holdPlan = null; this.queued = null;
    this.ghosts.newRun(segLen);
    this.rig.shiftY(-yl);
    this.rig.shiftYaw(-exitYaw);
    this.t = 0;
    this.turnQueued = false;
    this.jump = -1; this.duck = -1; this.lift = 0; this.duckAmt = 0; this.leap = 1;
    this.sinceSwap = 0;
    this.spareReady = false;
    this.legs.group.position.set(0, 0, 0);
    this.legs.group.rotation.set(0, 0, 0);
    this.state = 'run';
  }

  private playSfx(kind: 'hit' | 'jump' | 'land' | 'duck' | 'turn' | 'monk') {
    if (cfg.audio) this.audio.sfx(kind);
  }

  private die(reason: string, fell = false) {
    if (this.state === 'dead') return;
    this.fell = fell;
    this.fallDepth = 0;
    this.fallV = 0;
    this.state = 'dead';
    this.deadTime = 0;
    this.turnQueued = false;
    this.speed = 0;
    this.leap = 0;
    this.playSfx('hit');
    this.hud.setFlash(0.55);
    this.hud.showDeath(reason, Math.floor(this.distance()), false, 0);
  }

  private invulnerable() { return cfg.god || cfg.autoPlay || editor.open; }
  private busy() { return cfg.paused || editor.open || this.state !== 'run'; }
  private metresPerSec() { return Math.max(this.speed, 1.5) * D; }

  private apexDist(L: number) {
    const k = this.metresPerSec(), T = cfg.jumpTime;
    return k * (T / 2 + (L - 1) * T / Math.PI);
  }

  private slideLead() { return Math.max(1.35, this.metresPerSec() * 0.56); }

  private startJump(L: number, plan: Plan | null) {
    this.jump = 0; this.jumpL = L; this.lock = plan; this.queued = null;
    this.rig.launch();
    this.playSfx('jump');
  }

  private startSlide(plan: Plan | null) {
    this.duck = 0; this.holdPlan = plan; this.lock = plan; this.queued = null;
    this.rig.slideStart();
    this.playSfx('duck');
  }

  private doJump() {
    if (this.busy() || this.jump >= 0 || this.duck >= 0) return;
    this.queued = null;
    const th = cfg.assist ? this.obstacles.nearest(this.t) : null;
    if (!th || th.mode === 'slide') { this.startJump(cfg.jumpLeap, null); return; }

    const k = this.metresPerSec(), T = cfg.jumpTime, H = cfg.jumpHeight;
    const f = Math.sqrt(Math.max(0.05, 1 - th.h / H));
    const cover = ((th.ce - th.cs) * D) / (f * 0.9);
    const Lw = 1 + (cover / (k * T) - 1) * Math.PI / 2;
    const L = THREE.MathUtils.clamp(Math.max(cfg.jumpLeap, Lw), 1, 4.8);
    const apex = this.apexDist(L);
    const mid = ((th.cs + th.ce) / 2 - this.t) * D;
    if (mid > apex + 0.05) {
      if (mid - apex <= cfg.dodgeEarly) this.queued = { kind: 'jump', plan: th, L };
      else this.startJump(cfg.jumpLeap, null);
    } else if (mid < apex - 0.05) {
      const Lh = 1 + (mid / k - T / 2) * Math.PI / T;
      if (mid >= this.apexDist(1) - cfg.dodgeLate) this.startJump(Math.max(1, Lh), th);
      else this.startJump(cfg.jumpLeap, null);
    } else this.startJump(L, th);
  }

  private doDuck() {
    if (this.busy() || this.jump >= 0 || this.duck >= 0) return;
    this.queued = null;
    const th = cfg.assist ? this.obstacles.nearest(this.t) : null;
    if (!th || th.mode === 'jump') { this.startSlide(null); return; }
    const front = (th.cs - this.t) * D;
    const lead = this.slideLead();
    if (front > lead + 0.05) {
      if (front - lead <= cfg.dodgeEarly) this.queued = { kind: 'slide', plan: th, L: 1 };
      else this.startSlide(null);
    } else this.startSlide(th);
  }

  private runQueue() {
    const q = this.queued;
    if (!q) return;
    if (this.t > q.plan.ce || this.jump >= 0 || this.duck >= 0) { this.queued = null; return; }
    if (q.kind === 'jump') {
      const mid = ((q.plan.cs + q.plan.ce) / 2 - this.t) * D;
      if (mid <= this.apexDist(q.L) + 0.02) this.startJump(q.L, q.plan);
    } else if ((q.plan.cs - this.t) * D <= this.slideLead()) {
      this.startSlide(q.plan);
    }
  }

  private runAutoPlay() {
    if (!cfg.autoPlay || this.state !== 'run') return;
    const A = this.stairs;
    if (!this.turnQueued && this.t >= A.turnStartT - 1.2) {
      this.turnQueued = true;
    }
    if (this.jump >= 0 || this.duck >= 0 || this.queued) return;

    const near = this.obstacles.nearest(this.t);
    if (!near) return;

    const frontM = (near.cs - this.t) * D;
    const midM = ((near.cs + near.ce) / 2 - this.t) * D;

    if (near.type === 'hellAxe' || near.type === 'wallAxe') {
      if (near.willLoose && near.isSwinging && frontM <= this.slideLead() + 0.70 && frontM > -0.2) {
        this.doDuck();
      }
      return;
    }

    if (near.mode === 'jump') {
      const needApex = this.apexDist(cfg.jumpLeap);
      if (midM <= needApex + 0.72 && midM > 0.1) this.doJump();
    } else {
      if (frontM <= this.slideLead() + 0.45 && frontM > -0.2) this.doDuck();
    }
  }

  private doTurn(d: -1 | 1) {
    if (this.busy() || this.turnQueued) return;
    const A = this.stairs;
    const distToTurn = (A.turnStartT - this.t) * D;
    if (distToTurn > cfg.turnWindow + 5) return;
    if (this.t > A.wallT) return;

    if (d !== A.dir && !this.invulnerable()) {
      this.die('you ran into the wrong wall');
      return;
    }
    this.turnQueued = true;
  }

  private startTurn() {
    const A = this.stairs;
    this.prepareSpare();
    const a = this.arc;
    a.kind = A.turnKind;
    a.u = 0;
    a.t0 = this.t;
        a.zLand = -(A.landT * D + A.flatLen);

    
         if (a.kind === 'U') {
      a.rx = (STAIR.width + U_TURN.gap) * 0.46;
      a.rz = 0.86;
      const h = Math.pow((a.rx - a.rz) / (a.rx + a.rz), 2);
      a.len = 0.5 * Math.PI * (a.rx + a.rz) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    } else {
      const z0 = -this.t * D;
      const zc = -A.doorT * D;
      const dz = Math.max(0.55, z0 - zc);
      a.p0.set(0, z0);
      a.p1.set(0, z0 - dz * 0.68);
      a.p2.set(A.dir * LAND.doorHalf * 0.32, zc);
      a.p3.set(A.dir * LAND.doorHalf, zc);
      let len = 0;
      const prev = a.p0.clone();
      const tmp = new THREE.Vector2();
      for (let i = 1; i <= 28; i++) {
        this.bez(i / 28, tmp);
        len += tmp.distanceTo(prev);
        prev.copy(tmp);
      }
      a.len = Math.max(len, 0.45);
    }

    this.state = 'turning';
    this.playSfx('turn');
  }

  private bez(u: number, out: THREE.Vector2) {
    const a = this.arc, k = 1 - u;
    const k2 = k * k, u2 = u * u;
    const c0 = k2 * k, c1 = 3 * k2 * u, c2 = 3 * k * u2, c3 = u2 * u;
    return out.set(
      c0 * a.p0.x + c1 * a.p1.x + c2 * a.p2.x + c3 * a.p3.x,
      c0 * a.p0.y + c1 * a.p1.y + c2 * a.p2.y + c3 * a.p3.y,
    );
  }

  private bezTangent(u: number, out: THREE.Vector2) {
    const a = this.arc, k = 1 - u;
    const c0 = 3 * k * k, c1 = 6 * k * u, c2 = 3 * u * u;
    return out.set(
      c0 * (a.p1.x - a.p0.x) + c1 * (a.p2.x - a.p1.x) + c2 * (a.p3.x - a.p2.x),
      c0 * (a.p1.y - a.p0.y) + c1 * (a.p2.y - a.p1.y) + c2 * (a.p3.y - a.p2.y),
    );
  }

  private resize() {
    const pr = Math.min(window.devicePixelRatio || 1, 2.0) * cfg.resolution;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.post.setSize(Math.floor(window.innerWidth * pr), Math.floor(window.innerHeight * pr));
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private floorTarget(t: number) {
    const landT = this.stairs.landT;
    let f = -(t + 0.5) * R;

    if (t < 4.0) {
      const L = 4.0;
      const u = THREE.MathUtils.clamp(t / L, 0, 1);
      const u2 = u * u, u3 = u2 * u;
      f = (2 * u3 - 3 * u2 + 1) * (-0.5 * R) + (-2 * u3 + 3 * u2) * (-(L + 0.5) * R) + (u3 - u2) * (-L * R);
    }

    const tA = landT - 2.5;
    const L = 4.0;
    if (t >= tA) {
      const u = THREE.MathUtils.clamp((t - tA) / L, 0, 1);
      f = -(tA + 0.5) * R - R * L * (u - 0.5 * u * u);
    }

    return f;
  }

  private frame = () => {
    requestAnimationFrame(this.frame);
    const raw = Math.min(this.clock.getDelta(), 0.05);
    const dt = cfg.paused ? 0 : raw * cfg.timeScale;
    this.time += dt;
    const pose = this.logic(dt);
    const A = this.stairs;
    const tv = this.state === 'turning' ? this.arc.t0 + this.arc.u * this.arc.len / D : this.t;
    const turning = this.state === 'turning';

    // Always keep 4 persistent lights on current flight AND 2 dedicated lights on upcoming flight (zero turn light pops!)
    A.update(this.t, this.lights);
    if (this.spareReady && this.spare) {
      const dToExit = turning ? (1 - this.arc.u) * this.arc.len : Math.max(0, (A.turnStartT - this.t) * D);
      this.spare.update(-dToExit / D, this.nextLights, 2);
    } else {
      for (const l of this.nextLights) l.intensity = 0;
    }

        if (this.retired && dt > 0) {
      this.retiredT -= dt;
      if (this.retiredT <= 0) {
        this.retired.root.visible = false;
        this.retired.beginSegment({ lastChunk: 2, dir: 1, turnKind: 'U', salt: 0, baseDist: 0 });
        this.retired.setFrame(null);
        this.spare = this.retired;
        this.retired = null;
      }
    }


    let airAhead = Infinity;
    const nearObs = this.obstacles.nearest(this.t);
    if (nearObs && nearObs.mode === 'jump') {
      const d = (nearObs.cs - this.t) * D;
      if (d > 0) airAhead = d;
    }

    const effSpeed = this.speed * this.leap;
    const maxEyeY = this.duckAmt > 0.08 ? this.obstacles.axeCeilingAt(pose.z) : Infinity;
    this.rig.update(dt, tv, effSpeed, this.camera, pose, airAhead, maxEyeY);
    this.playerPos.copy(this.camera.position);
    this.headLight.update();

    const tuck = smooth(0.03, 0.2, this.lift);
    this.legs.update(tv, this.lift, this.duckAmt * cfg.duckDrop * 0.8, tuck);
    if (turning) {
      const g = this.legs.group;
      g.rotation.y = pose.yaw;
      const zs = -tv * D;
      g.position.set(pose.x - zs * Math.sin(pose.yaw), 0, pose.z - zs * Math.cos(pose.yaw));
    }

    this.obstacles.setClipFade(this.state !== 'dead');

    this.turnGate.update(this.time, dt, this.playerPos, 18);
    if (this.turnGate.active && this.turnGate.glowLevel > 0.02) {
      const dGate = Math.abs(this.playerPos.z - this.turnGate.worldCenter.z);
      this.turnGateLight.position.copy(this.turnGate.worldCenter);
      const yaw = this.turnGate.group.rotation.y;
      this.turnGateLight.position.x += Math.sin(yaw) * 0.50;
      this.turnGateLight.position.z += Math.cos(yaw) * 0.50;
      this.turnGateLight.position.y -= 0.12;
      this.turnGateLight.intensity = 1.45 * this.turnGate.glowLevel * smooth(8.5, 4.0, dGate);
    } else {
      this.turnGateLight.intensity = 0;
    }

    let inDark = false;
    if (!turning) {
      const marks = A.marks();
      inDark = true;
      for (const m of marks) {
        if (m.hasLamp && !m.dead && Math.abs(m.pos.z - this.playerPos.z) < 4.4) { inDark = false; break; }
      }
      this.obstacles.update(this.t, this.playerPos, marks, this.style.light, effSpeed, this.time, dt);
      const newGhost = this.ghosts.update(
        this.playerPos, marks, this.style.light, this.time, this.obstacles.occupiedChunks(), inDark,
      );
      if (newGhost) {
        this.audio.ghostAppear('cloak', this.ghosts.lastSide);
        this.vision.ghostAppeared();
      }
    } else {
      this.obstacles.update(this.t, this.playerPos, [], this.style.light, effSpeed, this.time, dt);
      this.ghosts.update(this.playerPos, [], this.style.light, this.time, undefined, false);
    }

    this.applyLook();

    if (this.lift < 0.04) this.stepIdx = Math.floor(tv + cfg.legsAhead + 0.5);
    const fear = Math.min(1, (this.state === 'dead' ? 1 : this.ghosts.fear) + this.obstacles.riftProximity * 0.45);
    this.audio.update(dt, this.stepIdx, effSpeed, cfg.darkness, fear, inDark && this.state === 'run');

    const targetWarp = cfg.vrWarp + (this.lift > 0.04 ? 0.04 : 0) + this.duckAmt * 0.018;
    this.lensWarp += (targetWarp - this.lensWarp) * Math.min(1, 5.0 * raw);

    const peril = Math.max(fear * 0.80, this.obstacles.riftProximity, this.lift > 0.04 ? 0.42 : 0);
    const targetGrain = peril * 0.022;
    this.tensionGrain += (targetGrain - this.tensionGrain) * (1 - Math.exp(-raw / (targetGrain > this.tensionGrain ? 0.2 : 0.75)));
    this.rig.fx.danger += (peril - this.rig.fx.danger) * Math.min(1, 5 * raw);

    const totalBlur = this.vision.update(dt, effSpeed, this.state === 'dead' ? 0 : this.ghosts.fear, 0);
    if (Math.abs(totalBlur - this.lastBlur) > 0.08) {
      this.renderer.domElement.style.filter = totalBlur > 0.12 ? `blur(${totalBlur.toFixed(2)}px)` : 'none';
      this.lastBlur = totalBlur;
    }

    this.post.render(this.scene, this.camera, this.rig.vignette, this.lensWarp, this.tensionGrain, this.time);

    this.fpsAcc += raw;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.45) {
      this.fps = Math.round(this.fpsFrames / this.fpsAcc);
      this.onFps?.(this.fps);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    this.hudSpan.textContent = `${this.fps} fps · ${this.style.label.toUpperCase()} · ${Math.floor(this.distance())}m`;
  };

  private logic(dt: number): Pose {
    const A = this.stairs;
    const diff = THREE.MathUtils.clamp(this.distance() / cfg.diffDist, 0, 1);
    const fx = this.rig.fx;
    const turning = this.state === 'turning';

    this.rampBonus = Math.min(this.rampBonus + cfg.ramp * dt, 3.0);
    let target = Math.min(cfg.maxSpeed, cfg.speed + cfg.speedGain * diff + this.rampBonus);
    if (turning) target *= cfg.turnSpeed;
    if (this.state === 'dead') target = 0;
    const tau = this.state === 'dead' ? 0.12 : 0.35;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / tau));

    if (this.jump >= 0) {
      this.jump += dt / Math.max(cfg.jumpTime, 0.2);
      if (this.jump >= 1) { this.jump = -1; this.rig.land(1.0); this.playSfx('land'); }
    }
    if (this.duck >= 0) {
      const holding = this.holdPlan && this.t < this.holdPlan.ce + 0.65 && this.state === 'run';
      if (holding && this.duck >= 0.48) this.duck = 0.48;
      else this.duck += dt / Math.max(cfg.duckTime, 0.3);
      if (this.duck >= 1) { this.duck = -1; this.holdPlan = null; this.rig.slideEnd(); }
    }

    if (this.jump < 0 && this.duck < 0) this.lock = null;
    if (this.state === 'run') {
      this.runAutoPlay();
      this.runQueue();
    }

    const s = this.jump;
    const wantLift = s >= 0 ? cfg.jumpHeight * 4 * s * (1 - s) : 0;
    this.lift = this.state === 'dead' ? this.lift * Math.exp(-dt / 0.12) : wantLift;
    const d = this.duck;
    this.duckAmt = d >= 0 ? smooth(0, 0.10, d) * (1 - smooth(0.80, 1, d)) : 0;
    this.leap = 1;
    if (s >= 0) this.leap = Math.max(this.leap, 1 + (this.jumpL - 1) * Math.sin(Math.PI * s));
    if (d >= 0) this.leap = Math.max(this.leap, 1 + (cfg.duckLeap - 1) * this.duckAmt);
    fx.lift = this.lift;
    fx.jumpU = this.jump;
    fx.duck = this.duckAmt;
    fx.turn = 0;

    const ahead = this.obstacles.overheadAhead(this.t);
    fx.up = smooth(26, 14, ahead) * smooth(-5, -0.5, ahead);

    const wantFlat = turning
      ? 1.0 - smooth(0.65, 1.0, this.arc.u) * 0.50
      : smooth(A.landT - 3.6, A.landT, this.t);
    this.flat += (wantFlat - this.flat) * (1 - Math.exp(-dt / 0.28));
    fx.flat = this.flat;

    fx.turnLead = !turning && this.state === 'run'
      ? smooth(A.turnStartT - 3.6, A.turnStartT, this.t) * (-A.dir * 0.055)
      : 0;

    if (this.state === 'dead') {
      this.t += this.speed * dt;
      this.deadTime += dt;
      fx.shake = Math.max(0, 1 - this.deadTime / 0.5);
      this.hud.setFlash(Math.max(0, 0.55 * (1 - this.deadTime / 0.9)));
      if (this.fell) { this.fallV += 14 * dt; this.fallDepth += this.fallV * dt; }
      return this.straightPose();
    }

    if (turning) {
      const a = this.arc;
      a.u = Math.min(1, a.u + this.speed * this.leap * D * dt / a.len);
      this.t = a.t0 + a.u * a.len / D;
      fx.turnLead = 0;
      this.hud.setFade(0);

      const sCurve = a.u * a.u * (3 - 2 * a.u);
      const uSmooth = 0.55 * a.u + 0.45 * sCurve;

      let px = 0, pz = 0, yaw = 0, floor = -A.landT * R;
      const yStart = this.floorTarget(a.t0);
      const yEnd = -A.landT * R - 0.5 * R;

      if (a.kind === 'U') {
        const th = uSmooth * Math.PI;
        px = A.dir * a.rx * (1 - Math.cos(th));
        pz = a.zLand - a.rz * Math.sin(th);
        const thLook = Math.min(Math.PI, th + 0.10 * (1 - a.u));
        yaw = -A.dir * Math.atan2(a.rx * Math.sin(thLook), a.rz * Math.cos(thLook));
        floor = THREE.MathUtils.lerp(yStart, yEnd, smooth(0.55, 1.0, a.u));
        fx.turn = A.dir * Math.sin(th) * 0.22;
      } else {
        const p = this.bez(a.u, new THREE.Vector2());
        px = p.x; pz = p.y;
        const uLook = Math.min(1, a.u + 0.12 * (1 - a.u));
        const look = this.bezTangent(uLook, new THREE.Vector2());
        yaw = Math.atan2(-look.x, -look.y);
        floor = THREE.MathUtils.lerp(yStart, yEnd, smooth(0.45, 1.0, a.u));
        fx.turn = A.dir * Math.pow(Math.sin(Math.PI * a.u), 1.35) * 0.5;
      }

      const pose: Pose = { x: px, z: pz, yaw, floor };
      if (a.u >= 1) { this.completeTurn(); return this.straightPose(); }
      return pose;
    }

    this.t += this.speed * this.leap * dt;
    this.sinceSwap += this.speed * this.leap * dt;
    fx.shake = 0;

    // Prepare next flight 34 m ahead so walls, stairs & lights already exist long before the turn!
    if (A.wallT * D - this.t * D < 34) this.prepareSpare();
    if (this.turnQueued && this.t >= A.turnStartT) { this.startTurn(); return this.straightPose(); }
    if ((A.wallT - this.t) * D <= 0.35) {
      if (cfg.autoPlay) { this.startTurn(); return this.straightPose(); }
      this.die('you ran into the wall');
      return this.straightPose();
    }

    if (!this.invulnerable()) {
      const px = this.camera.position.x;
      const pz = -this.t * D;
      const feetY = floorY(this.t) + this.lift + 0.04;
      const headY = floorY(this.t) + cfg.eye + this.lift - this.duckAmt * cfg.duckDrop;
      const dodging = this.jump >= 0 || this.duck >= 0;
      const skip = dodging ? this.lock : null;
      const near = this.obstacles.nearest(this.t);
      const inside = !!near && this.t >= near.cs && this.t <= near.ce;
      const isCoinAxe = near?.type === 'hellAxe' || near?.type === 'wallAxe';
      const activeSlideHazard = !!near && near.mode === 'slide' && (!isCoinAxe || near.willLoose);
      const wrongMove = inside && (
        (activeSlideHazard && this.jump >= 0) ||
        (near!.mode === 'jump' && this.duck >= 0));
      if (wrongMove || this.obstacles.collide(px, pz, feetY, headY, skip)) {
        this.die('something was in the way');
      } else if (this.lift < 0.12 && !(skip && skip.type === 'gap') && this.obstacles.holeAt(Math.floor(this.t))) {
        this.die('you fell into the rift', true);
      }
      if (near && this.jump < 0 && this.duck < 0) {
        const dist = (near.cs - this.t) * D;
        if (dist > 0.15 && dist < 1.1) this.audio.nearMiss();
      }
    }
    return this.straightPose();
  }

  private straightPose(): Pose {
    return { x: 0, z: -this.t * D, yaw: 0, floor: this.floorTarget(this.t) - this.fallDepth };
  }

  private applyLook() {
    RiftGate.setView(this.renderer.domElement.height || window.innerHeight, this.camera.fov);

    const dark = cfg.darkness;
    this.renderer.toneMappingExposure = cfg.exposure * (1 - dark * 0.65);

    this.hemi.intensity = (cfg.ambient + cfg.wallGlow) * (1 - dark * 0.65);
    this.hemi.color.setHex(0x5a6870);
    this.hemi.groundColor.setHex(0x060506);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = cfg.fogDensity;
    }

    this.audio.setVolume(cfg.paused ? 0 : cfg.masterVolume);

    const dim = this.stairs.dim;
    const allLights = [...this.lights, ...this.nextLights];
    allLights.forEach((light, i) => {
      const flicker = 1 - cfg.flicker * Math.max(
        0,
        Math.sin(this.time * 31 + i * 4.7) * Math.sin(this.time * 11.5 + i),
      );
      if (light.userData.assigned) {
        light.intensity *= flicker * (1 - dark * 0.72) * dim;
      } else {
        light.intensity = 0;
      }
    });
  }
}
