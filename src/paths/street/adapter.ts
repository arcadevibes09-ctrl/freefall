import * as THREE from 'three';
import { cfg } from './config';
import { Post } from './core/Post';
import { U } from './core/Textures';
import { Level } from './world/Level';
import type { LightSpot } from './world/Builder';
import { Atmosphere } from './world/Atmosphere';
import { Clouds } from './world/Clouds';
import { Runner } from './player/Runner';
import { CameraRig } from './player/CameraRig';
import type { PathCard, PathSession } from '../catalog';
import { saveBestFor, nextUnlockTarget, hasSeenTutorial, markTutorialSeen } from '../catalog';
import type { Hud } from '../../ui/Hud';
import type { SoundManager } from '../../audio/SoundManager';

interface LightSlot {
  light: THREE.PointLight;
  spot: LightSpot | null;
  nextSpot: LightSpot | null;
}

const MAX_LIVES = 3;
const wrapAngle = (a: number) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;

export function mountStreetPath(
  host: HTMLElement,
  card: PathCard,
  hud: Hud,
  sounds: SoundManager,
): PathSession {
  cfg.autoPlay = false;
  sounds.loadFamily('street');

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(cfg.fov, window.innerWidth / window.innerHeight, 0.14, 340);
  scene.add(camera);

  const hemi = new THREE.HemisphereLight(0x6f7c8a, 0x0c0f14, 0.54);
  const dir = new THREE.DirectionalLight(0xcfe0ee, 0.58);
  dir.position.set(22, 34, 16);
  scene.add(hemi, dir, dir.target);

  const lightSlots: LightSlot[] = Array.from({ length: 4 }, () => {
    const light = new THREE.PointLight(0xffb454, 0, 14, 1.7);
    scene.add(light);
    return { light, spot: null, nextSpot: null };
  });

  const post = new Post(renderer);
  const atmos = new Atmosphere(scene, hemi, dir);
  const clouds = new Clouds(scene);

  const baseChildren = new Set<THREE.Object3D>(scene.children);

  let level = new Level(scene);
  let runner = new Runner(level);
  let rig = new CameraRig();

  const speedPctOf = (sp: number) =>
    THREE.MathUtils.clamp((sp - 2.0) / Math.max(0.1, cfg.maxSpeed * 1.25 - 2.0), 0, 1);

  const bindRigStep = () => {
    rig.onStep = () => {
      const key = runner.surface === 'metal' ? 'step_metal' : 'step_concrete';
      sounds.step(key, speedPctOf(runner.speed));
    };
  };
  bindRigStep();

  const resize = () => {
    const pr = Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio);
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(Math.floor(window.innerWidth * pr), Math.floor(window.innerHeight * pr));
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();

  let disposed = false;
  let paused = false;
  let dead = false;
  let rafId = 0;
  let last = performance.now();
  let fpsAcc = 0;
  let fpsFrames = 0;
  let fps = 60;
  let lensWarp = 0.08;
  let tensionGrain = 0;
  let prevHeading = 0;
  let lastSavedDist = 0;

  let lives = MAX_LIVES;
  let invuln = 0;
  let hurtFlash = 0;
  let slowPenalty = 0;
  let jumpQueuedUntil = 0;
  let turnQueuedDir: -1 | 0 | 1 = 0;
  let turnQueuedUntil = 0;
  let lastCheckedCornerIdx = -999;
  let tutActive = !hasSeenTutorial('street');
  let runElapsed = 0;

  const sunOffset = new THREE.Vector3(26, 32, 18);
  const wantedSpots: LightSpot[] = [];
  const wantedDist: number[] = [];
  const wantedSet = new Set<LightSpot>();
  const claimedSet = new Set<LightSpot>();

  const setPaused = (p: boolean) => {
    if (dead) return;
    paused = p;
    hud.setPaused(p);
  };

  const findUpcomingTurn = (): { dir: -1 | 1; dist: number; idx: number } | null => {
    const P = level.pts;
    if (runner.i + 4 >= P.length) return null;
    const baseH = runner.heading;
    let dist = 0;
    for (let k = runner.i; k < P.length - 2 && dist < 11.5; k++) {
      dist += P[k].p.distanceTo(P[k + 1].p);
      if (dist < 1.2) continue;
      const dx = P[k + 2].p.x - P[k].p.x;
      const dz = P[k + 2].p.z - P[k].p.z;
      if (Math.hypot(dx, dz) < 0.25) continue;
      const h = Math.atan2(dx, -dz);
      const dYaw = wrapAngle(h - baseH);
      if (Math.abs(dYaw) > 0.62) {
        return { dir: dYaw > 0 ? 1 : -1, dist, idx: k };
      }
    }
    return null;
  };

  const triggerDeath = (reason: string, isFall = false) => {
    if (dead) return;
    dead = true;
    lives = 0;
    sounds.impact(isFall);
    hud.setFlash(0.6);
    const d = Math.floor(runner.distance);
    const res = saveBestFor(card.id, d);
    hud.showDeath(reason, d, res.isNew, res.best);
  };

  const takeHit = (reason: string, isFall = false) => {
    if (dead || invuln > 0) return;
    lives--;
    if (lives <= 0) {
      triggerDeath(reason, isFall);
      return;
    }
    invuln = 1.85;
    hurtFlash = 0.48;
    slowPenalty = 0.62;
    runner.speed = Math.max(cfg.speed * 0.75, runner.speed * 0.50);
    sounds.impact(false);
    hud.setFlash(hurtFlash);
  };

  const doJumpInput = () => {
    if (paused || dead) return;
    jumpQueuedUntil = performance.now() + 900;
    sounds.play('jump', 0.45, 1.05, 0.08);
  };

  const doTurnInput = (dirSign: -1 | 1) => {
    if (paused || dead) return;
    const upcoming = findUpcomingTurn();
    if (upcoming && upcoming.dist < 9.5 && upcoming.dir !== dirSign) {
      lastCheckedCornerIdx = upcoming.idx;
      takeHit('scraped the wrong corner');
      return;
    }
    turnQueuedDir = dirSign;
    turnQueuedUntil = performance.now() + 1400;
    sounds.play('turn', 0.38, 1.0, 0.06);
  };

  const restart = () => {
    saveBestFor(card.id, runner.distance);
    for (const child of [...scene.children]) {
      if (baseChildren.has(child)) continue;
      scene.remove(child);
      child.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
    for (const sl of lightSlots) {
      sl.light.intensity = 0;
      sl.spot = null;
      sl.nextSpot = null;
    }
    level = new Level(scene);
    runner = new Runner(level);
    rig = new CameraRig();
    bindRigStep();
    dead = false;
    paused = false;
    lives = MAX_LIVES;
    invuln = 0;
    hurtFlash = 0;
    slowPenalty = 0;
    jumpQueuedUntil = 0;
    turnQueuedDir = 0;
    turnQueuedUntil = 0;
    lastCheckedCornerIdx = -999;
    runElapsed = 0;
    lensWarp = 0.08;
    tensionGrain = 0;
    prevHeading = 0;
    lastSavedDist = 0;
    hud.hideDeath();
    hud.setFlash(0);
    hud.setPaused(false);
  };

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
    if (Math.abs(dx) > Math.abs(dy)) doTurnInput(dx < 0 ? -1 : 1);
    else if (dy < 0) doJumpInput();
    else sounds.play('slide', 0.45, 1.0, 0.06);
  };
  const onPointerEnd = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    pid = -1;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!dead) setPaused(!paused);
      return;
    }
    switch (e.code) {
      case 'Space': case 'ArrowUp': case 'KeyW': e.preventDefault(); doJumpInput(); break;
      case 'ArrowLeft': case 'KeyA': doTurnInput(-1); break;
      case 'ArrowRight': case 'KeyD': doTurnInput(1); break;
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKeyDown);

  const loop = (t: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);

    const rawDt = Math.min((t - last) / 1000, 0.05);
    last = t;
    const dt = !paused && !dead ? rawDt : 0;
    U.uTime.value = t / 1000;

    fpsAcc += rawDt;
    fpsFrames++;
    if (fpsAcc >= 0.4) {
      fps = fpsFrames / fpsAcc;
      fpsAcc = 0;
      fpsFrames = 0;
    }

    const spPct = speedPctOf(runner.speed);
    const nowMs = performance.now();
    let turnCue = '';
    let tutorialCue = '';

    if (dt > 0) {
      runElapsed += dt;
      if (tutActive && runner.distance >= 100) {
        tutActive = false;
        markTutorialSeen('street');
      }
      if (invuln > 0) invuln = Math.max(0, invuln - dt);
      if (hurtFlash > 0) {
        hurtFlash = Math.max(0, hurtFlash - dt * 1.15);
        hud.setFlash(hurtFlash);
      }

      if (slowPenalty > 0) {
        slowPenalty = Math.max(0, slowPenalty - dt * 0.14);
      }
      const effDt = dt * (1 - slowPenalty * 0.42);
      runner.update(effDt);

      if (runner.launched) {
        if (nowMs <= jumpQueuedUntil) {
          jumpQueuedUntil = 0;
          sounds.play('jump', 0.65, 1.0, 0.08);
        } else {
          takeHit('missed the rooftop leap', true);
        }
      }

      const upcomingTurn = findUpcomingTurn();
      if (upcomingTurn && upcomingTurn.idx > lastCheckedCornerIdx + 4) {
        if (tutActive && runner.distance < 100 && upcomingTurn.dist < 8.5 && upcomingTurn.dist > 1.8) {
          turnCue = upcomingTurn.dir < 0 ? '◀ SWIPE LEFT' : 'SWIPE RIGHT ▶';
        }
        if (upcomingTurn.dist <= 2.2) {
          lastCheckedCornerIdx = upcomingTurn.idx;
          const ok = nowMs <= turnQueuedUntil && turnQueuedDir === upcomingTurn.dir;
          turnQueuedDir = 0;
          turnQueuedUntil = 0;
          if (!ok) {
            takeHit('missed the rooftop turn');
          }
        }
      }

      if (tutActive && runner.distance < 100 && !turnCue) {
        if (runner.airAhead < 6.0) {
          tutorialCue = '↑ SWIPE UP TO LEAP';
        } else if (runner.distance < 12) {
          tutorialCue = 'SWIPE ↑ LEAP · ← → TURN';
        }
      } else if (tutActive && runner.distance < 100 && !turnCue && runner.airAhead < 3.6) {
        turnCue = '↑ SWIPE UP';
      }

      const preset = atmos.update(
        runner.zone,
        dt,
        camera.position,
        runner.pos.y,
        runner.heading,
        runner.distance,
        runner.air,
      );
      renderer.toneMappingExposure = atmos.exposure;
      rig.update(dt, runner, camera, preset);
      U.uCamPos.value.copy(camera.position);
      clouds.update(dt, runner.pos, runner.heading, runner.zone, runner.pos.y);

      const targetWarp = runner.air ? 0.12 : 0.08;
      lensWarp += (targetWarp - lensWarp) * Math.min(1, 5.5 * dt);

      const dHeading = Math.abs(wrapAngle(runner.heading - prevHeading));
      prevHeading = runner.heading;
      const turnSpike = THREE.MathUtils.clamp((dHeading / Math.max(dt, 0.001) - 0.65) / 1.8, 0, 1);
      const leapSpike = runner.air ? 0.85 : THREE.MathUtils.clamp((runner.danger - 0.35) / 0.65, 0, 1);
      const targetGrain = Math.max(turnSpike * 0.7, leapSpike) * 0.032;
      const gTau = targetGrain > tensionGrain ? 0.22 : 0.85;
      tensionGrain += (targetGrain - tensionGrain) * (1 - Math.exp(-dt / gTau));

      if (runner.landStrength > 0) {
        sounds.play('land', Math.min(0.9, 0.42 + runner.landStrength * 0.38), 1.0, 0.08);
      }

      const exposed =
        runner.zone === 'fire' ||
        runner.zone === 'leap' ||
        runner.zone === 'bridge' ||
        runner.zone === 'construction' ||
        runner.zone === 'canal' ||
        runner.zone === 'cloudwall';
      sounds.updateAmbience('city_wind', (0.08 + spPct * 0.2) * (exposed ? 1 : 0.32));
      sounds.updateVitals(dt, spPct, runner.danger);

      if (runner.distance - lastSavedDist >= 25) {
        lastSavedDist = runner.distance;
        saveBestFor(card.id, runner.distance);
      }
    } else {
      U.uCamPos.value.copy(camera.position);
      sounds.updateAmbience('city_wind', 0.03);
    }

    const spots = level.b.lightSpots;
    wantedSpots.length = 0;
    wantedDist.length = 0;
    wantedSet.clear();
    claimedSet.clear();

    const maxRange = 17.5;
    const maxRangeSq = maxRange * maxRange;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const d2 = s.p.distanceToSquared(runner.pos);
      if (d2 >= maxRangeSq) continue;
      if (wantedSpots.length < 4 || d2 < wantedDist[wantedDist.length - 1]) {
        let pos = wantedSpots.length;
        if (pos < 4) { wantedSpots.push(s); wantedDist.push(d2); }
        else { pos = 3; wantedSpots[3] = s; wantedDist[3] = d2; }
        while (pos > 0 && wantedDist[pos] < wantedDist[pos - 1]) {
          const ts = wantedSpots[pos - 1]; wantedSpots[pos - 1] = wantedSpots[pos]; wantedSpots[pos] = ts;
          const td = wantedDist[pos - 1]; wantedDist[pos - 1] = wantedDist[pos]; wantedDist[pos] = td;
          pos--;
        }
      }
    }
    for (let i = 0; i < wantedSpots.length; i++) wantedSet.add(wantedSpots[i]);

    for (let j = 0; j < lightSlots.length; j++) {
      const sl = lightSlots[j];
      if (sl.spot && wantedSet.has(sl.spot)) {
        claimedSet.add(sl.spot);
        sl.nextSpot = null;
      }
    }
    for (let j = 0; j < lightSlots.length; j++) {
      const sl = lightSlots[j];
      if (sl.spot && wantedSet.has(sl.spot)) continue;
      let pick: LightSpot | null = null;
      for (let i = 0; i < wantedSpots.length; i++) {
        if (!claimedSet.has(wantedSpots[i])) { pick = wantedSpots[i]; claimedSet.add(pick); break; }
      }
      sl.nextSpot = pick;
    }

    const kUp = 1 - Math.exp(-rawDt / 0.14);
    const kDown = 1 - Math.exp(-rawDt / 0.08);
    for (let j = 0; j < lightSlots.length; j++) {
      const sl = lightSlots[j];
      const lp = sl.light;
      if (sl.spot && wantedSet.has(sl.spot)) {
        const dist = Math.sqrt(sl.spot.p.distanceToSquared(runner.pos));
        const fade = THREE.MathUtils.clamp((maxRange - dist) / 7.0, 0, 1);
        lp.intensity += (sl.spot.intensity * fade - lp.intensity) * kUp;
      } else {
        lp.intensity += (0 - lp.intensity) * kDown;
        if (lp.intensity < 0.03) {
          lp.intensity = 0;
          sl.spot = sl.nextSpot;
          sl.nextSpot = null;
          if (sl.spot) { lp.position.copy(sl.spot.p); lp.color.set(sl.spot.color); }
        }
      }
    }

    dir.target.position.copy(runner.pos);
    dir.position.copy(runner.pos).add(sunOffset);

    const curTag = level.pts[runner.i]?.tag ?? runner.zone.toUpperCase();
    hud.update({
      distance: runner.distance,
      speedMs: runner.speed,
      speedKmh: runner.speed * 3.6,
      speedPct: spPct,
      fps,
      zone: curTag,
      status: runner.air ? 'LEAP' : runner.stairs ? 'STAIRS' : 'PARKOUR',
      danger: runner.danger,
      turnCue,
      tutorialCue,
      lives,
      maxLives: MAX_LIVES,
      targetDist: nextUnlockTarget(runner.distance),
      paused,
    });

    post.render(scene, camera, atmos.grade, rig.vignette, cfg.bloom, lensWarp, tensionGrain, U.uTime.value);
  };

  return {
    start() {
      last = performance.now();
      rafId = requestAnimationFrame(loop);
    },
    restart,
    setPaused,
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      saveBestFor(card.id, runner.distance);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      sounds.stopAmbience();
      renderer.dispose();
      canvas.remove();
    },
  };
}
