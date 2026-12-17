import * as THREE from 'three';
import { cfg, editor, STAIR, LAND, path, floorY, type TurnKind } from './config';
import { Rng } from './core/rng';
import { Post } from './core/Post';
import { Staircase, U_TURN, SQ_TURN } from './world/Staircase';
import { STYLES, type StyleDef, styleById } from './world/styles';
import { Obstacles, type Plan } from './world/Obstacles';
import { Ghosts } from './world/Ghosts';
import { RiftGate, setRiftWallTexture } from './world/RiftGate';
import { setRiseStepMaterial } from './world/ProceduralModels';
import { VisionFX } from './player/VisionFX';
import { smooth } from './world/Actor';
import { CameraRig, type Pose } from './player/CameraRig';
import { HeadLight } from './player/HeadLight';
import { Legs } from './player/Legs';
import type { PathCard, PathSession } from '../catalog';
import { saveBestFor, nextUnlockTarget, hasSeenTutorial, markTutorialSeen } from '../catalog';
import type { Hud } from '../../ui/Hud';
import type { SoundManager } from '../../audio/SoundManager';

type State = 'run' | 'turning' | 'dead';
const D = STAIR.depth;
const R = STAIR.rise;
const STEP_LEN = Math.hypot(D, R);
const MAX_LIVES = 3;

export function mountStairPath(
  host: HTMLElement,
  card: PathCard,
  hud: Hud,
  sounds: SoundManager,
): PathSession {
  cfg.style = card.variant;
  cfg.autoPlay = false;
  cfg.paused = false;
  sounds.loadFamily('stair');

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(cfg.fov, 1, 0.16, 68);
  const post = new Post(renderer);

  const pool = [new Staircase(), new Staircase()];
  let stairs = pool[0];
  let spare: Staircase | null = pool[1];
  let retired: Staircase | null = null;
  let retiredT = 0;
  const spareFrame = new THREE.Matrix4();
  let spareReady = false;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x0e0f12, cfg.ambient);
  scene.add(camera, hemi);
  for (const s of pool) scene.add(s.root);

  const headLight = new HeadLight(camera);
  const mkSpot = () => {
    const l = new THREE.SpotLight(0xffffff, 0, 14, Math.PI / 2.3, 0.5, 1.8);
    l.target.position.set(0, -10, 0);
    scene.add(l, l.target);
    return l;
  };
  const lights = [mkSpot(), mkSpot(), mkSpot(), mkSpot()];
  const nextLights = [mkSpot(), mkSpot()];

  const turnGateLight = new THREE.PointLight(0x6e1e12, 0, 4.2, 2.2);
  scene.add(turnGateLight);

  const turnGate = new RiftGate(scene);
  const legs = new Legs(scene);
  const ghosts = new Ghosts(scene, renderer, camera);
  const obstacles = new Obstacles(scene, renderer);
  const rig = new CameraRig();
  const vision = new VisionFX();
  const clock = new THREE.Clock();

  const seed = (Math.random() * 1e9) | 0;
  let runRng = new Rng((Math.random() * 1e9) | 0);
  const playerPos = new THREE.Vector3();
  let style: StyleDef = styleById(card.variant) ?? STYLES[0];

  let disposed = false;
  let rafId = 0;
  let state: State = 'run';
  let t = 0;
  let baseDist = 0;
  let turnQueued = false;
  let lastDir: -1 | 1 = 1;
  let burstLeft = 0;
  let lastArchetype: 'flat' | 'burst' | 'big' | 'mid' = 'mid';

  let lives = MAX_LIVES;
  let invuln = 0;
  let hurtFlash = 0;
  let speed = cfg.speed * 0.65;
  let rampBonus = 0;
  let tutActive = !hasSeenTutorial('stair');
  let runElapsed = 0;

  const arc = {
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

  let jump = -1;
  let duck = -1;
  let lift = 0;
  let duckAmt = 0;
  let leap = 1;
  let flat = 0;
  let deadTime = 0;
  let jumpL = 2.42;
  let lock: Plan | null = null;
  let holdPlan: Plan | null = null;
  let queued: { kind: 'jump' | 'slide'; plan: Plan; L: number } | null = null;
  let pendingPlan: Plan[] | null = null;
  let fell = false;
  let fallDepth = 0;
  let fallV = 0;
  let time = 0;
  let lastBlur = -1;
  let fpsAcc = 0;
  let fpsFrames = 0;
  let fps = 60;
  let lastStepIdx = -1;
  let lensWarp = cfg.vrWarp;
  let tensionGrain = 0;
  let darkTimer = 6 + Math.random() * 6;
  let wasDark = false;

  const distance = () => baseDist + t * D;
  const invulnerable = () => cfg.god || editor.open || invuln > 0;
  const busy = () => cfg.paused || editor.open || state !== 'run';
  const metresPerSec = () => Math.max(speed, 1.5) * D;
  const apexDist = (L: number) => metresPerSec() * (cfg.jumpTime / 2 + ((L - 1) * cfg.jumpTime) / Math.PI);
  const slideLead = () => Math.max(1.35, metresPerSec() * 0.56);
  const segLength = (A: Staircase) => (A.turnKind === 'U' ? A.landT * D + A.flatLen + 3.8 : A.doorT * D);

  const pickRun = () => {
    const rng = runRng;
    if (burstLeft > 0) {
      burstLeft--;
      return { chunks: rng.int(2, 3), dir: lastDir, turnKind: (burstLeft === 0 ? 'U' : 'L') as TurnKind, flatLen: 0 };
    }
    const poolPick: { kind: 'flat' | 'burst' | 'big' | 'mid'; weight: number }[] = [
      { kind: 'flat', weight: 30 },
      { kind: 'burst', weight: 26 },
      { kind: 'big', weight: 24 },
      { kind: 'mid', weight: 20 },
    ];
    for (const p of poolPick) if (p.kind === lastArchetype) p.weight *= 0.18;
    const pick = rng.weighted(poolPick).kind;
    lastArchetype = pick;
    if (pick === 'big' || rng.chance(0.4)) lastDir = (-lastDir) as -1 | 1;

    if (pick === 'flat') {
      return { chunks: rng.int(4, 7), dir: lastDir, turnKind: (rng.chance(0.55) ? 'L' : 'U') as TurnKind, flatLen: rng.range(7, 13) };
    }
    if (pick === 'burst') {
      burstLeft = rng.int(1, 2);
      return { chunks: rng.int(2, 3), dir: lastDir, turnKind: 'L' as TurnKind, flatLen: 0 };
    }
    if (pick === 'big') {
      return {
        chunks: rng.int(9, 14), dir: lastDir,
        turnKind: (rng.chance(0.7) ? 'U' : 'L') as TurnKind,
        flatLen: rng.chance(0.3) ? rng.range(6, 9.5) : 0,
      };
    }
    return {
      chunks: rng.int(Math.max(4, Math.round(cfg.turnMin)), Math.max(6, Math.round(cfg.turnMax))),
      dir: lastDir,
      turnKind: (rng.chance(0.6) ? 'U' : 'L') as TurnKind,
      flatLen: 0,
    };
  };

  const placeDecoyTurnGate = () => {
    const A = stairs;
    if (Math.random() > 0.65) { turnGate.release(); return; }
    const yLand = -A.landT * R;
    const zBackU = -(A.landT * D + A.flatLen + U_TURN.depth) + 0.01;
    const zBackL = -(A.landT * D + A.flatLen + SQ_TURN.depth) + 0.01;
    if (A.turnKind === 'U') {
      turnGate.setupWall(new THREE.Vector3(0, yLand + 1.24, zBackU), 0);
      return;
    }
    if (Math.random() < 0.6) {
      turnGate.setupWall(new THREE.Vector3(0, yLand + 1.24, zBackL), 0);
    } else {
      const wrongSide = -A.dir;
      turnGate.setupWall(new THREE.Vector3(wrongSide * (STAIR.width / 2 - 0.01), yLand + 1.24, -A.doorT * D), -wrongSide * (Math.PI / 2));
    }
  };

  const activate = (s: Staircase) => {
    stairs = s;
    path.landT = s.landT;
    placeDecoyTurnGate();
  };

  const beginRun = (first: boolean) => {
    if (first) {
      for (const s of pool) { s.setFrame(null); s.root.visible = true; }
      retired = null;
      activate(pool[0]);
      spare = pool[1];
      spare.beginSegment({ lastChunk: 2, dir: 1, turnKind: 'U', salt: 0, baseDist: 0 });
      state = 'run';
    }
    const { chunks, dir, turnKind, flatLen } = pickRun();
    stairs.beginSegment({ lastChunk: chunks, dir, turnKind, flatLen, salt: (Math.random() * 1e6) | 0, baseDist });
    path.landT = stairs.landT;
    placeDecoyTurnGate();
    spareReady = false;

    const plan = obstacles.makePlan(stairs.landT, baseDist, stairs.litMask());
    stairs.setHoles(obstacles.holesOf(plan));
    obstacles.useRun(plan, baseDist);
    pendingPlan = null;
    lock = null; holdPlan = null; queued = null;
    if (first) ghosts.reset();
    t = 0; turnQueued = false;
    jump = -1; duck = -1; lift = 0; duckAmt = 0; leap = 1; flat = 0;
    lastStepIdx = -1;
    legs.group.position.set(0, 0, 0);
    legs.group.rotation.set(0, 0, 0);
    rig.snap();
  };

  const prepareSpare = () => {
    if (!spare || spareReady) return;
    const { chunks, dir, turnKind, flatLen } = pickRun();
    const A = stairs;
    const nextDist = baseDist + segLength(A);
    spare.beginSegment({ lastChunk: chunks, dir, turnKind, flatLen, salt: (Math.random() * 1e6) | 0, baseDist: nextDist });
    pendingPlan = obstacles.makePlan(spare.landT, nextDist, spare.litMask());
    spare.setHoles(obstacles.holesOf(pendingPlan));
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), A.exitYaw);
    spareFrame.compose(A.exitPos, q, new THREE.Vector3(1, 1, 1));
    spare.setFrame(spareFrame);
    spare.root.visible = true;
    spare.update(0, nextLights, 2);
    spareReady = true;
  };

  const completeTurn = () => {
    const A = stairs, B = spare!;
    const segLen = segLength(A);
    const yl = A.exitPos.y;
    const exitYaw = A.exitYaw;
    const inv = spareFrame.clone().invert();
    A.setFrame(inv);
    B.setFrame(null);
    retired = A; retiredT = 0.65;
    spare = null;
    activate(B);
    baseDist += segLen;
    if (pendingPlan) obstacles.useRun(pendingPlan, baseDist);
    else obstacles.newRun(B.landT, baseDist, B.litMask());
    pendingPlan = null;
    lock = null; holdPlan = null; queued = null;
    ghosts.newRun(segLen);
    rig.shiftY(-yl);
    rig.shiftYaw(-exitYaw);
    t = 0; turnQueued = false;
    jump = -1; duck = -1; lift = 0; duckAmt = 0; leap = 1;
    spareReady = false;
    legs.group.position.set(0, 0, 0);
    legs.group.rotation.set(0, 0, 0);
    state = 'run';
  };

  const die = (reason: string, didFall = false) => {
    if (state === 'dead') return;
    lives = 0;
    fell = didFall; fallDepth = 0; fallV = 0;
    state = 'dead'; deadTime = 0; turnQueued = false; speed = 0; leap = 0;
    sounds.impact(didFall);
    hud.setFlash(0.6);
    const d = Math.floor(distance());
    const res = saveBestFor(card.id, d);
    hud.showDeath(reason, d, res.isNew, res.best);
  };

  const takeHit = (reason: string, didFall = false, autoRecoverTurn = false) => {
    if (state === 'dead' || invuln > 0) return;
    lives--;
    if (lives <= 0) {
      die(reason, didFall);
      return;
    }
    invuln = 1.75;
    hurtFlash = 0.48;
    speed = Math.max(cfg.speed * 0.82, speed * 0.52);
    rampBonus = Math.max(0, rampBonus * 0.25);
    rig.fx.shake = 0.72;
    sounds.impact(false);
    hud.setFlash(hurtFlash);

    if (autoRecoverTurn) {
      turnQueued = true;
      if (t >= stairs.turnStartT) startTurn();
    } else if (didFall && jump < 0) {
      startJump(cfg.jumpLeap, null);
    }
  };

  const startJump = (L: number, plan: Plan | null) => {
    jump = 0; jumpL = L; lock = plan; queued = null;
    rig.launch();
    sounds.play('jump', 0.65, 1.0, 0.08);
  };

  const startSlide = (plan: Plan | null) => {
    duck = 0; holdPlan = plan; lock = plan; queued = null;
    rig.slideStart();
    sounds.play('slide', 0.72, 0.96, 0.06);
  };

  const doJump = () => {
    if (busy() || jump >= 0 || duck >= 0) return;
    queued = null;
    const th = cfg.assist ? obstacles.nearest(t) : null;
    if (!th || th.mode === 'slide') { startJump(cfg.jumpLeap, null); return; }
    const k = metresPerSec(), T = cfg.jumpTime, H = cfg.jumpHeight;
    const f = Math.sqrt(Math.max(0.05, 1 - th.h / H));
    const cover = ((th.ce - th.cs) * D) / (f * 0.9);
    const Lw = 1 + ((cover / (k * T) - 1) * Math.PI) / 2;
    const L = THREE.MathUtils.clamp(Math.max(cfg.jumpLeap, Lw), 1, 4.8);
    const apex = apexDist(L);
    const mid = ((th.cs + th.ce) / 2 - t) * D;
    if (mid > apex + 0.05) {
      if (mid - apex <= cfg.dodgeEarly) queued = { kind: 'jump', plan: th, L };
      else startJump(cfg.jumpLeap, null);
    } else if (mid < apex - 0.05) {
      const Lh = 1 + ((mid / k - T / 2) * Math.PI) / T;
      if (mid >= apexDist(1) - cfg.dodgeLate) startJump(Math.max(1, Lh), th);
      else startJump(cfg.jumpLeap, null);
    } else startJump(L, th);
  };

  const doDuck = () => {
    if (busy() || jump >= 0 || duck >= 0) return;
    queued = null;
    const th = cfg.assist ? obstacles.nearest(t) : null;
    if (!th || th.mode === 'jump') { startSlide(null); return; }
    const front = (th.cs - t) * D;
    const lead = slideLead();
    if (front > lead + 0.05) {
      if (front - lead <= cfg.dodgeEarly) queued = { kind: 'slide', plan: th, L: 1 };
      else startSlide(null);
    } else startSlide(th);
  };

  const doTurn = (d: -1 | 1) => {
    if (busy() || turnQueued) return;
    const A = stairs;
    if ((A.turnStartT - t) * D > cfg.turnWindow + 5 || t > A.wallT) return;
    if (d !== A.dir && !invulnerable()) {
      takeHit('you ran into the wrong wall', false, true);
      return;
    }
    turnQueued = true;
  };

  const bez = (u: number, out: THREE.Vector2) => {
    const k = 1 - u, k2 = k * k, u2 = u * u;
    const c0 = k2 * k, c1 = 3 * k2 * u, c2 = 3 * k * u2, c3 = u2 * u;
    return out.set(
      c0 * arc.p0.x + c1 * arc.p1.x + c2 * arc.p2.x + c3 * arc.p3.x,
      c0 * arc.p0.y + c1 * arc.p1.y + c2 * arc.p2.y + c3 * arc.p3.y,
    );
  };

  const bezTangent = (u: number, out: THREE.Vector2) => {
    const k = 1 - u, c0 = 3 * k * k, c1 = 6 * k * u, c2 = 3 * u * u;
    return out.set(
      c0 * (arc.p1.x - arc.p0.x) + c1 * (arc.p2.x - arc.p1.x) + c2 * (arc.p3.x - arc.p2.x),
      c0 * (arc.p1.y - arc.p0.y) + c1 * (arc.p2.y - arc.p1.y) + c2 * (arc.p3.y - arc.p2.y),
    );
  };

  const startTurn = () => {
    const A = stairs;
    prepareSpare();
    arc.kind = A.turnKind; arc.u = 0; arc.t0 = t;
    arc.zLand = -(A.landT * D + A.flatLen);
    if (arc.kind === 'U') {
      arc.rx = (STAIR.width + U_TURN.gap) * 0.46;
      arc.rz = 0.86;
      const h = Math.pow((arc.rx - arc.rz) / (arc.rx + arc.rz), 2);
      arc.len = 0.5 * Math.PI * (arc.rx + arc.rz) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    } else {
      const z0 = -t * D, zc = -A.doorT * D, dz = Math.max(0.55, z0 - zc);
      arc.p0.set(0, z0); arc.p1.set(0, z0 - dz * 0.68);
      arc.p2.set(A.dir * LAND.doorHalf * 0.32, zc); arc.p3.set(A.dir * LAND.doorHalf, zc);
      let len = 0;
      const prev = arc.p0.clone(), tmp = new THREE.Vector2();
      for (let i = 1; i <= 28; i++) { bez(i / 28, tmp); len += tmp.distanceTo(prev); prev.copy(tmp); }
      arc.len = Math.max(len, 0.45);
    }
    state = 'turning';
    sounds.play('turn', 0.4, 1.0, 0.08);
  };

  const floorTarget = (tv: number) => {
    const landT = stairs.landT;
    let f = -(tv + 0.5) * R;
    if (tv < 4.0) {
      const L = 4.0, u = THREE.MathUtils.clamp(tv / L, 0, 1), u2 = u * u, u3 = u2 * u;
      f = (2 * u3 - 3 * u2 + 1) * (-0.5 * R) + (-2 * u3 + 3 * u2) * (-(L + 0.5) * R) + (u3 - u2) * (-L * R);
    }
    const tA = landT - 2.5, L = 4.0;
    if (tv >= tA) {
      const u = THREE.MathUtils.clamp((tv - tA) / L, 0, 1);
      f = -(tA + 0.5) * R - R * L * (u - 0.5 * u * u);
    }
    return f;
  };

  const straightPose = (): Pose => ({ x: 0, z: -t * D, yaw: 0, floor: floorTarget(t) - fallDepth });

  const setPaused = (p: boolean) => {
    cfg.paused = p;
    hud.setPaused(p);
  };

  const restart = () => {
    state = 'run';
    lives = MAX_LIVES;
    invuln = 0;
    hurtFlash = 0;
    speed = cfg.speed * 0.65;
    rampBonus = 0;
    baseDist = 0;
    deadTime = 0;
    runElapsed = 0;
    lastDir = 1; burstLeft = 0; lastArchetype = 'mid';
    runRng = new Rng((Math.random() * 1e9) | 0);
    rig.fx.shake = 0; vision.reset();
    fell = false; fallDepth = 0; fallV = 0;
    hud.hideDeath(); hud.setFade(0); hud.setFlash(0);
    setPaused(false);
    beginRun(true);
  };

  const resize = () => {
    const pr = Math.min(window.devicePixelRatio || 1, 2.0) * cfg.resolution;
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    post.setSize(Math.floor(window.innerWidth * pr), Math.floor(window.innerHeight * pr));
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };

  style = styleById(cfg.style) ?? STYLES[0];
  for (const s of pool) s.setStyle(style, seed);
  setRiftWallTexture(pool[0].wallTexture);
  setRiseStepMaterial(pool[0].stepMaterial, pool[0].trimMaterial);
  obstacles.setStyleLight(style.light);
  scene.background = new THREE.Color(style.fog);
  scene.fog = new THREE.FogExp2(style.fog, cfg.fogDensity);
  for (const l of [...lights, ...nextLights]) l.color.setHex(style.light);
  beginRun(true);
  resize();

  const canvas = renderer.domElement;
  let pid = -1, sx = 0, sy = 0, fired = false;

  const onPointerDown = (e: PointerEvent) => {
    pid = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== pid || fired) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
    fired = true;
    sounds.unlock();
    if (Math.abs(dx) > Math.abs(dy)) doTurn(dx < 0 ? -1 : 1);
    else if (dy < 0) doJump();
    else doDuck();
  };
  const onPointerEnd = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    pid = -1;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state !== 'dead') setPaused(!cfg.paused);
      return;
    }
    switch (e.code) {
      case 'Space': case 'ArrowUp': case 'KeyW': e.preventDefault(); doJump(); break;
      case 'ArrowDown': case 'KeyS': e.preventDefault(); doDuck(); break;
      case 'ArrowLeft': case 'KeyA': doTurn(-1); break;
      case 'ArrowRight': case 'KeyD': doTurn(1); break;
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKeyDown);

  const logic = (dt: number): Pose => {
    const A = stairs;
    const diff = THREE.MathUtils.clamp(distance() / cfg.diffDist, 0, 1);
    const fx = rig.fx;
    const turning = state === 'turning';

    if (dt > 0 && state !== 'dead') {
      runElapsed += dt;
      if (tutActive && distance() >= 100) {
        tutActive = false;
        markTutorialSeen('stair');
      }
      if (invuln > 0) invuln = Math.max(0, invuln - dt);
      if (hurtFlash > 0) {
        hurtFlash = Math.max(0, hurtFlash - dt * 1.15);
        hud.setFlash(hurtFlash);
      }
    }

    rampBonus = Math.min(rampBonus + cfg.ramp * dt, cfg.maxSpeed - cfg.speed);
    let target = Math.min(cfg.maxSpeed, cfg.speed + cfg.speedGain * diff + rampBonus);
    if (turning) target *= cfg.turnSpeed;
    if (state === 'dead') target = 0;
    speed += (target - speed) * (1 - Math.exp(-dt / (state === 'dead' ? 0.12 : 0.75)));

    if (jump >= 0) {
      jump += dt / Math.max(cfg.jumpTime, 0.2);
      if (jump >= 1) { jump = -1; rig.land(1.0); sounds.play('land', 0.72, 1.0, 0.08); }
    }
    if (duck >= 0) {
      const holding = holdPlan && t < holdPlan.ce + 0.65 && state === 'run';
      if (holding && duck >= 0.48) duck = 0.48;
      else duck += dt / Math.max(cfg.duckTime, 0.3);
      if (duck >= 1) { duck = -1; holdPlan = null; rig.slideEnd(); }
    }
    if (jump < 0 && duck < 0) lock = null;

    if (state === 'run' && queued) {
      if (t > queued.plan.ce || jump >= 0 || duck >= 0) queued = null;
      else if (queued.kind === 'jump' && ((queued.plan.cs + queued.plan.ce) / 2 - t) * D <= apexDist(queued.L) + 0.02) {
        startJump(queued.L, queued.plan);
      } else if (queued.kind === 'slide' && (queued.plan.cs - t) * D <= slideLead()) {
        startSlide(queued.plan);
      }
    }

    const s = jump;
    lift = state === 'dead' ? lift * Math.exp(-dt / 0.12) : (s >= 0 ? cfg.jumpHeight * 4 * s * (1 - s) : 0);
    duckAmt = duck >= 0 ? smooth(0, 0.1, duck) * (1 - smooth(0.8, 1, duck)) : 0;
    leap = 1;
    if (s >= 0) leap = Math.max(leap, 1 + (jumpL - 1) * Math.sin(Math.PI * s));
    if (duck >= 0) leap = Math.max(leap, 1 + (cfg.duckLeap - 1) * duckAmt);
    fx.lift = lift; fx.jumpU = jump; fx.duck = duckAmt; fx.turn = 0;

    const ahead = obstacles.overheadAhead(t);
    fx.up = smooth(26, 14, ahead) * smooth(-5, -0.5, ahead);

    const wantFlat = turning ? 1 - smooth(0.65, 1, arc.u) * 0.5 : smooth(A.landT - 3.6, A.landT, t);
    flat += (wantFlat - flat) * (1 - Math.exp(-dt / 0.28));
    fx.flat = flat;
    fx.turnLead = !turning && state === 'run' ? smooth(A.turnStartT - 3.6, A.turnStartT, t) * (-A.dir * 0.055) : 0;

    if (state === 'dead') {
      t += speed * dt;
      deadTime += dt;
      fx.shake = Math.max(0, 1 - deadTime / 0.5);
      hud.setFlash(Math.max(0, 0.55 * (1 - deadTime / 0.9)));
      if (fell) { fallV += 14 * dt; fallDepth += fallV * dt; }
      return straightPose();
    }

    if (turning) {
      arc.u = Math.min(1, arc.u + (speed * leap * D * dt) / arc.len);
      t = arc.t0 + (arc.u * arc.len) / D;
      fx.turnLead = 0;
      const sCurve = arc.u * arc.u * (3 - 2 * arc.u);
      const uSmooth = 0.55 * arc.u + 0.45 * sCurve;
      let px = 0, pz = 0, yaw = 0, floor = -A.landT * R;
      const yStart = floorTarget(arc.t0);
      const yEnd = -A.landT * R - 0.5 * R;
      if (arc.kind === 'U') {
        const th = uSmooth * Math.PI;
        px = A.dir * arc.rx * (1 - Math.cos(th));
        pz = arc.zLand - arc.rz * Math.sin(th);
        const thLook = Math.min(Math.PI, th + 0.1 * (1 - arc.u));
        yaw = -A.dir * Math.atan2(arc.rx * Math.sin(thLook), arc.rz * Math.cos(thLook));
        floor = THREE.MathUtils.lerp(yStart, yEnd, smooth(0.55, 1, arc.u));
        fx.turn = A.dir * Math.sin(th) * 0.22;
      } else {
        const p = bez(arc.u, new THREE.Vector2());
        px = p.x; pz = p.y;
        const look = bezTangent(Math.min(1, arc.u + 0.12 * (1 - arc.u)), new THREE.Vector2());
        yaw = Math.atan2(-look.x, -look.y);
        floor = THREE.MathUtils.lerp(yStart, yEnd, smooth(0.45, 1, arc.u));
        fx.turn = A.dir * Math.pow(Math.sin(Math.PI * arc.u), 1.35) * 0.5;
      }
      const pose: Pose = { x: px, z: pz, yaw, floor };
      if (arc.u >= 1) { completeTurn(); return straightPose(); }
      return pose;
    }

    t += speed * leap * dt;
    fx.shake = Math.max(0, fx.shake - dt * 2.2);
    if (A.wallT * D - t * D < 34) prepareSpare();
    if (turnQueued && t >= A.turnStartT) { startTurn(); return straightPose(); }
    if ((A.wallT - t) * D <= 0.35) {
      takeHit('you ran into the wall', false, true);
      return straightPose();
    }

    if (!invulnerable()) {
      const px = camera.position.x, pz = -t * D;
      const feetY = floorY(t) + lift + 0.04;
      const headY = floorY(t) + cfg.eye + lift - duckAmt * cfg.duckDrop;
      const skip = jump >= 0 || duck >= 0 ? lock : null;
      const near = obstacles.nearest(t);
      const inside = !!near && t >= near.cs && t <= near.ce;
      const isCoinAxe = near?.type === 'hellAxe' || near?.type === 'wallAxe';
      const activeSlideHazard = !!near && near.mode === 'slide' && (!isCoinAxe || near.willLoose);
      const wrongMove = inside && ((activeSlideHazard && jump >= 0) || (near!.mode === 'jump' && duck >= 0));
      if (wrongMove || obstacles.collide(px, pz, feetY, headY, skip)) {
        takeHit('something was in the way');
      } else if (lift < 0.12 && !(skip && skip.type === 'gap') && obstacles.holeAt(Math.floor(t))) {
        takeHit('you fell into the rift', true);
      }
    }
    return straightPose();
  };

  const frame = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);

    const raw = Math.min(clock.getDelta(), 0.05);
    const dt = cfg.paused ? 0 : raw * cfg.timeScale;
    time += dt;

    const pose = logic(dt);
    const A = stairs;
    const tv = state === 'turning' ? arc.t0 + (arc.u * arc.len) / D : t;
    const turning = state === 'turning';

    A.update(t, lights);
    if (spareReady && spare) {
      const dToExit = turning ? (1 - arc.u) * arc.len : Math.max(0, (A.turnStartT - t) * D);
      spare.update(-dToExit / D, nextLights, 2);
    } else {
      for (const l of nextLights) l.intensity = 0;
    }

    if (retired && dt > 0) {
      retiredT -= dt;
      if (retiredT <= 0) {
        retired.root.visible = false;
        retired.beginSegment({ lastChunk: 2, dir: 1, turnKind: 'U', salt: 0, baseDist: 0 });
        retired.setFrame(null);
        spare = retired;
        retired = null;
      }
    }

    let airAhead = Infinity;
    const nearObs = obstacles.nearest(t);
    if (nearObs && nearObs.mode === 'jump') {
      const d = (nearObs.cs - t) * D;
      if (d > 0) airAhead = d;
    }

    const effSpeed = speed * leap;
    const maxEyeY = duckAmt > 0.08 ? obstacles.axeCeilingAt(pose.z) : Infinity;
    rig.update(dt, tv, effSpeed, camera, pose, airAhead, maxEyeY);
    playerPos.copy(camera.position);
    headLight.update();

    const tuck = smooth(0.03, 0.2, lift);
    legs.update(tv, lift, duckAmt * cfg.duckDrop * 0.8, tuck);
    if (turning) {
      legs.group.rotation.y = pose.yaw;
      const zs = -tv * D;
      legs.group.position.set(pose.x - zs * Math.sin(pose.yaw), 0, pose.z - zs * Math.cos(pose.yaw));
    }

    obstacles.setClipFade(state !== 'dead');
    turnGate.update(time, dt, playerPos, 18);
    if (turnGate.active && turnGate.glowLevel > 0.02) {
      const dGate = Math.abs(playerPos.z - turnGate.worldCenter.z);
      turnGateLight.position.copy(turnGate.worldCenter);
      const yaw = turnGate.group.rotation.y;
      turnGateLight.position.x += Math.sin(yaw) * 0.5;
      turnGateLight.position.z += Math.cos(yaw) * 0.5;
      turnGateLight.position.y -= 0.12;
      turnGateLight.intensity = 1.45 * turnGate.glowLevel * smooth(8.5, 4.0, dGate);
    } else {
      turnGateLight.intensity = 0;
    }

    let inDark = false;
    if (!turning) {
      const marks = A.marks();
      inDark = true;
      for (const m of marks) {
        if (m.hasLamp && !m.dead && Math.abs(m.pos.z - playerPos.z) < 4.4) { inDark = false; break; }
      }
      obstacles.update(t, playerPos, marks, style.light, effSpeed, time, dt);
      const newGhost = ghosts.update(playerPos, marks, style.light, time, obstacles.occupiedChunks(), inDark);
      if (newGhost) {
        sounds.play('ghost_cloak', 0.9, 1.0, 0.05, ghosts.lastSide * 0.55);
        vision.ghostAppeared();
      }
    } else {
      obstacles.update(t, playerPos, [], style.light, effSpeed, time, dt);
      ghosts.update(playerPos, [], style.light, time, undefined, false);
    }

    RiftGate.setView(renderer.domElement.height || window.innerHeight, camera.fov);
    const dark = cfg.darkness;
    renderer.toneMappingExposure = cfg.exposure * (1 - dark * 0.45);
    hemi.intensity = (cfg.ambient + cfg.wallGlow) * (1 - dark * 0.40);
    hemi.color.setHex(0x8898a2);
    hemi.groundColor.setHex(0x141518);
    if (scene.fog instanceof THREE.FogExp2) scene.fog.density = cfg.fogDensity;

    const dim = stairs.dim;
    [...lights, ...nextLights].forEach((light, i) => {
      const fl = 1 - cfg.flicker * Math.max(0, Math.sin(time * 31 + i * 4.7) * Math.sin(time * 11.5 + i));
      if (light.userData.assigned) light.intensity *= fl * (1 - dark * 0.45) * dim;
      else light.intensity = 0;
    });

    const speedPct = THREE.MathUtils.clamp((speed - 2.0) / Math.max(0.1, cfg.maxSpeed - 2.0), 0, 1);
    const fear = Math.min(1, (state === 'dead' ? 1 : ghosts.fear) + obstacles.riftProximity * 0.45);
    if (dt > 0 && state !== 'dead') {
      if (lift < 0.04 && duckAmt < 0.15) {
        const idx = Math.floor(tv + cfg.legsAhead + 0.5);
        if (idx !== lastStepIdx) {
          lastStepIdx = idx;
          if (effSpeed > 0.2) sounds.step('step_stair', speedPct);
        }
      }
      if (inDark && !wasDark) darkTimer = 5 + Math.random() * 6;
      wasDark = inDark;
      if (inDark && fear < 0.2) {
        darkTimer -= dt;
        if (darkTimer <= 0) {
          darkTimer = 14 + Math.random() * 16;
          sounds.play('indark', 0.7, 1.0, 0.06, (Math.random() * 2 - 1) * 0.75);
        }
      }
      sounds.updateAmbience('ambient_1', 0.16);
      sounds.updateVitals(dt, speedPct, fear);
    } else {
      sounds.updateAmbience('ambient_1', 0.04);
    }

    const targetWarp = cfg.vrWarp + (lift > 0.04 ? 0.04 : 0) + duckAmt * 0.018;
    lensWarp += (targetWarp - lensWarp) * Math.min(1, 5.0 * raw);
    const peril = Math.max(fear * 0.8, obstacles.riftProximity, lift > 0.04 ? 0.42 : 0);
    const targetGrain = peril * 0.022;
    tensionGrain += (targetGrain - tensionGrain) * (1 - Math.exp(-raw / (targetGrain > tensionGrain ? 0.2 : 0.75)));
    rig.fx.danger += (peril - rig.fx.danger) * Math.min(1, 5 * raw);

    const totalBlur = vision.update(dt, effSpeed, state === 'dead' ? 0 : ghosts.fear, 0);
    if (Math.abs(totalBlur - lastBlur) > 0.08) {
      canvas.style.filter = totalBlur > 0.12 ? `blur(${totalBlur.toFixed(2)}px)` : 'none';
      lastBlur = totalBlur;
    }

    post.render(scene, camera, rig.vignette, lensWarp, tensionGrain, time);

    fpsAcc += raw;
    fpsFrames++;
    if (fpsAcc >= 0.45) {
      fps = fpsFrames / fpsAcc;
      fpsAcc = 0;
      fpsFrames = 0;
    }

    const distToTurn = (A.turnStartT - t) * D;
    let turnCue = '';
    if (tutActive && distance() < 100 && state === 'run' && !turnQueued && distToTurn > 0 && distToTurn < 8) {
      turnCue = A.dir < 0 ? '◀ SWIPE LEFT' : 'SWIPE RIGHT ▶';
    }

    let tutorialCue = '';
    if (tutActive && distance() < 100 && state === 'run' && !turnCue) {
      if (nearObs) {
        const obsDist = (nearObs.cs - t) * D;
        if (obsDist > 0 && obsDist < 8.5) {
          tutorialCue = nearObs.mode === 'jump' ? '↑ SWIPE UP TO JUMP' : '↓ SWIPE DOWN TO SLIDE';
        }
      }
      if (!tutorialCue && distance() < 12) {
        tutorialCue = 'SWIPE ↑ JUMP · ↓ SLIDE · ← → TURN';
      }
    }

    const speedMs = effSpeed * STEP_LEN;
    hud.update({
      distance: distance(),
      speedMs,
      speedKmh: speedMs * 3.6,
      speedPct,
      fps,
      zone: style.label.toUpperCase(),
      status: turning ? 'TURNING' : 'DESCEND',
      danger: peril,
      turnCue,
      tutorialCue,
      lives,
      maxLives: MAX_LIVES,
      targetDist: nextUnlockTarget(distance()),
      paused: cfg.paused,
    });
  };

  return {
    start() {
      clock.start();
      frame();
    },
    restart,
    setPaused,
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      canvas.style.filter = 'none';
      sounds.stopAmbience();
      renderer.dispose();
      canvas.remove();
    },
  };
}
