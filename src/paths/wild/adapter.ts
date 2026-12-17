import * as THREE from 'three';
import { cfg, BIOMES } from './config';
import { PlayerPhysics } from './player/Physics';
import { CameraRig } from './player/CameraRig';
import { setMountainSeed, queryNearestPit } from './world/MountainField';
import { ChunkManager } from './world/ChunkManager';
import { WaterSystem } from './world/WaterSystem';
import { Vista } from './world/Vista';
import { Atmosphere } from './world/Atmosphere';
import { PostProcess } from './core/PostProcess';
import type { PathCard, PathSession } from '../catalog';
import { saveBestFor, nextUnlockTarget, hasSeenTutorial, markTutorialSeen } from '../catalog';
import type { Hud } from '../../ui/Hud';
import type { SoundManager } from '../../audio/SoundManager';

export function mountWildPath(
  host: HTMLElement,
  card: PathCard,
  hud: Hud,
  sounds: SoundManager,
): PathSession {
  cfg.biomeIdx = card.biomeIdx ?? 0;
  cfg.autoPlay = false;
  cfg.paused = false;
  cfg.showTrees = true;

  const biome = BIOMES[cfg.biomeIdx] ?? BIOMES[0];
  sounds.loadFamily('wild');

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(cfg.fov, 1, 0.12, 680);
  scene.add(camera);

  const post = new PostProcess(renderer);
  const vista = new Vista(scene, biome);
  const atmosphere = new Atmosphere(scene, biome);
  const water = new WaterSystem(scene, biome);
  const chunks = new ChunkManager(scene, biome);
  const physics = new PlayerPhysics();
  const rig = new CameraRig();
  const clock = new THREE.Clock();

  const waterTint = document.createElement('div');
  waterTint.style.cssText =
    'position:fixed;inset:0;z-index:35;pointer-events:none;opacity:0;background:rgba(18,72,98,0.55);';
  document.body.appendChild(waterTint);

  let disposed = false;
  let rafId = 0;
  let time = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;
  let fps = 60;
  let stepDist = 0;
  let wasAir = false;
  let wasSlide = false;
  let wasDying = false;
  let deathShown = false;
  let hurtFlash = 0;

  let tutActive = !hasSeenTutorial('wild');
  let runElapsed = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    post.resize(window.innerWidth, window.innerHeight, dpr);
    water.resize(window.innerHeight, dpr);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };

  const setPaused = (p: boolean) => {
    cfg.paused = p;
    hud.setPaused(p);
  };

  const restart = () => {
    setMountainSeed(Math.random() * 10000);
    chunks.clearAll();
    physics.reset();
    rig.reset();
    stepDist = 0;
    wasAir = false;
    wasSlide = false;
    wasDying = false;
    deathShown = false;
    hurtFlash = 0;
    runElapsed = 0;
    waterTint.style.opacity = '0';
    hud.setFlash(0);
    hud.hideDeath();
    setPaused(false);
    chunks.sync(physics.x, physics.z);
  };

  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  const preventTouch = (e: TouchEvent) => e.preventDefault();
  canvas.addEventListener('touchmove', preventTouch, { passive: false });

  let pid = -1, sx = 0, sy = 0, fired = false;
  const SWIPE = 22;

  const triggerSwipe = (dx: number, dy: number): boolean => {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return false;
    fired = true;
    sounds.unlock();
    if (cfg.paused || physics.dead || physics.dying) return true;
    if (Math.abs(dx) > Math.abs(dy)) {
      physics.turn(dx < 0 ? -1 : 1);
      sounds.play('turn', 0.35, 1.0, 0.08);
    } else if (dy < 0) {
      physics.jump();
    } else {
      physics.slide();
    }
    return true;
  };

  const onPointerDown = (e: PointerEvent) => {
    pid = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== pid || fired) return;
    triggerSwipe(e.clientX - sx, e.clientY - sy);
  };
  const onPointerEnd = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    pid = -1;
    if (!fired) triggerSwipe(dx, dy);
  };
  const onPointerCancel = () => { pid = -1; };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!physics.dead && !physics.dying) setPaused(!cfg.paused);
      return;
    }
    if (cfg.paused || physics.dead || physics.dying) return;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault(); physics.jump();
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault(); physics.slide();
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      physics.turn(-1);
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      physics.turn(1);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKeyDown);

  resize();
  vista.setBiome(biome);
  atmosphere.setBiome(biome);
  water.setBiome(biome);
  chunks.setBiome(biome);
  restart();

  const loop = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);

    const rawDt = Math.min(clock.getDelta(), 0.05);
    const dt = cfg.paused ? 0 : rawDt;
    time += dt;

    fpsAcc += rawDt;
    fpsFrames++;
    if (fpsAcc >= 0.4) {
      fps = fpsFrames / fpsAcc;
      fpsAcc = 0;
      fpsFrames = 0;
    }

    const p = physics;
    if (dt > 0) {
      runElapsed += dt;
      if (tutActive && p.distance >= 100) {
        tutActive = false;
        markTutorialSeen('wild');
      }

      p.step(dt, chunks, null);
      chunks.sync(p.x, p.z);

      const speedPct = THREE.MathUtils.clamp((p.speed - cfg.minSpeed) / Math.max(0.1, cfg.maxSpeed - cfg.minSpeed), 0, 1);

      if (p.justHit) {
        hurtFlash = 0.48;
        hud.setFlash(hurtFlash);
        sounds.impact(false);
        if (p.lastHitWater) sounds.splash();
      }
      if (hurtFlash > 0) {
        hurtFlash = Math.max(0, hurtFlash - dt * 1.15);
        hud.setFlash(hurtFlash);
      }

      if (!wasAir && p.inAir) sounds.play('jump', 0.6, 1.0, 0.08);
      if (wasAir && !p.inAir) sounds.play('land', 0.68, 1.0, 0.08);
      wasAir = p.inAir;

      const sliding = p.slideT > 0;
      if (!wasSlide && sliding) sounds.play('slide', 0.6, 1.0, 0.06);
      wasSlide = sliding;

      if (p.inWater) sounds.splash();

      if (!p.inAir && !sliding && !p.dying && !p.dead) {
        stepDist += p.speed * dt;
        if (stepDist >= 1.55) {
          stepDist = 0;
          sounds.step('step_gravel', speedPct);
        }
      }

      if (!wasDying && p.dying) {
        wasDying = true;
        hud.setFlash(0.6);
        sounds.impact(p.deathKind === 'cliff' || p.deathKind === 'trip');
        if (p.deathKind === 'pit') sounds.splash();
      }

      sounds.updateAmbience('wind_alpine', p.dead ? 0.05 : 0.14 + speedPct * 0.22);
      sounds.updateSecondaryAmbience('river', p.inWater ? 0.48 : 0.08);
      sounds.updateVitals(dt, speedPct, p.onCliff || p.inSwitchback ? 0.55 : 0);
    } else {
      sounds.updateAmbience('wind_alpine', 0.03);
      sounds.updateSecondaryAmbience('river', 0.02);
    }

    chunks.update(time);

    const slideAmt = p.slideT > 0 ? Math.min(1, p.slideT / 0.16) : 0;
    const deathView = p.getDeathView();

    rig.update(
      rawDt,
      camera,
      p.x, p.y, p.z,
      p.yaw, p.yawVel, p.grade,
      p.dead || p.dying || cfg.paused ? 0 : p.speed,
      p.inAir, p.vy, slideAmt, p.bounceShake,
      p.slipRoll,
      deathView,
    );

    vista.update(camera.position, time);
    atmosphere.update(camera.position, time);
    water.update(camera.position, dt);

    let turnCue = '';
    if (tutActive && p.distance < 100 && !p.dying && !p.dead && p.upcomingTurnDir !== 0) {
      const lbl = p.inSwitchback ? 'SWITCHBACK' : (p.upcomingTurnDir < 0 ? 'SWIPE LEFT' : 'SWIPE RIGHT');
      turnCue = p.upcomingTurnDir < 0 ? `◀ ${lbl}` : `${lbl} ▶`;
    }

    let tutorialCue = '';
    if (tutActive && p.distance < 100 && !p.dying && !p.dead && !turnCue) {
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      const near = chunks.queryNear(p.x, p.z);
      for (const c of near) {
        const dx = c.x - p.x;
        const dz = c.z - p.z;
        const ahead = dx * fx + dz * fz;
        const side = Math.abs(dx * -fz + dz * fx);
        if (ahead > 1.2 && ahead < 10.5 && side < c.radius + 1.1) {
          if (c.kind === 'slideLow') {
            tutorialCue = '↓ SWIPE DOWN TO SLIDE';
            break;
          }
          if (c.kind === 'log' || c.kind === 'landslide') {
            tutorialCue = '↑ SWIPE UP TO JUMP';
            break;
          }
        }
      }
      if (!tutorialCue) {
        const { pit, dist: pitD } = queryNearestPit(p.x + fx * 6, p.z + fz * 6);
        if (pit && pitD < pit.radius + 2.4) {
          tutorialCue = '◀ / ▶ SWIPE TO DODGE PIT';
        } else if (p.distance < 16) {
          tutorialCue = 'SWIPE ↑ JUMP · ↓ SLIDE · ← → TURN';
        }
      }
    }

    waterTint.style.opacity = deathView.active && deathView.submergedAmt > 0.05
      ? String(deathView.submergedAmt)
      : '0';

    if (p.dead && !deathShown) {
      deathShown = true;
      const res = saveBestFor(card.id, p.distance);
      hud.showDeath(p.deadReason, p.distance, res.isNew, res.best);
    }

    const speedPct = THREE.MathUtils.clamp((p.speed - cfg.minSpeed) / Math.max(0.1, cfg.maxSpeed - cfg.minSpeed), 0, 1);
    const status = p.slideT > 0
      ? 'SLIDE'
      : p.inWater
        ? 'WET SLIP'
        : p.inSwitchback
          ? `SWITCHBACK ${p.turnDeg}°`
          : p.onCliff
            ? 'CLIFF GRIP'
            : p.offTrail
              ? 'OFF-TRAIL'
              : 'ON TRAIL';

    hud.update({
      distance: p.distance,
      speedMs: p.speed,
      speedKmh: p.speed * 3.6,
      speedPct,
      fps,
      zone: biome.label,
      status,
      danger: p.onCliff || p.inSwitchback ? 0.72 : 0,
      turnCue,
      tutorialCue,
      lives: p.lives,
      maxLives: p.maxLives,
      targetDist: nextUnlockTarget(p.distance),
      paused: cfg.paused,
    });

    post.render(renderer, scene, camera);
  };

  return {
    start() {
      clock.start();
      loop();
    },
    restart,
    setPaused,
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('touchmove', preventTouch);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      sounds.stopAmbience();
      chunks.clearAll();
      waterTint.remove();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
