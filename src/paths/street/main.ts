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
import { Sfx } from './player/Sfx';

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

document.body.style.cssText = 'margin:0;overflow:hidden;touch-action:none;background:#0d1117';
document.body.appendChild(renderer.domElement);

const bar = document.createElement('div');
bar.style.cssText =
  'position:fixed;left:10px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:22;' +
  'display:flex;align-items:center;gap:6px;font:600 10px/1 ui-monospace,Menlo,monospace;' +
  'color:rgba(228,236,244,0.92);user-select:none;';
document.body.appendChild(bar);

const pillCss =
  'background:rgba(12,16,22,0.72);color:#e4ecf4;border:1px solid rgba(145,170,195,0.26);' +
  'border-radius:6px;padding:5px 8px;font:600 10px/1 ui-monospace,Menlo,monospace;backdrop-filter:blur(6px);';

const autoBtn = document.createElement('button');
autoBtn.type = 'button';
autoBtn.style.cssText = pillCss;
autoBtn.textContent = 'AUTO: ON';

const soundBtn = document.createElement('button');
soundBtn.type = 'button';
soundBtn.style.cssText = pillCss;
soundBtn.textContent = 'SOUND: OFF';

const hud = document.createElement('span');
hud.style.cssText =
  'background:rgba(12,16,22,0.58);padding:5px 8px;border-radius:6px;letter-spacing:0.8px;' +
  'text-shadow:0 1px 4px rgba(0,0,0,0.85);backdrop-filter:blur(4px);';
bar.append(autoBtn, soundBtn, hud);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(cfg.fov, innerWidth / innerHeight, 0.14, 340);
scene.add(camera);

const hemi = new THREE.HemisphereLight(0x6f7c8a, 0x0c0f14, 0.54);
const dir = new THREE.DirectionalLight(0xcfe0ee, 0.58);
dir.position.set(22, 34, 16);
scene.add(hemi, dir, dir.target);

// 4 fixture-locked practical lights (zero crawling across walls/floors)
interface LightSlot {
  light: THREE.PointLight;
  spot: LightSpot | null;
  nextSpot: LightSpot | null;
}

const lightSlots: LightSlot[] = Array.from({ length: 4 }, () => {
  const light = new THREE.PointLight(0xffb454, 0, 14, 1.7);
  scene.add(light);
  return { light, spot: null, nextSpot: null };
});

const post = new Post(renderer);
const resize = () => {
  const pr = Math.min(devicePixelRatio || 1, cfg.maxPixelRatio);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr));
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
resize();
addEventListener('resize', resize);

const atmos = new Atmosphere(scene, hemi, dir);
const clouds = new Clouds(scene);
const level = new Level(scene);
const runner = new Runner(level);
const rig = new CameraRig();
const sfx = new Sfx();

rig.onStep = () => sfx.step(runner.surface, runner.zone);

const syncButtons = () => {
  autoBtn.textContent = cfg.autoPlay ? 'AUTO: ON' : 'PAUSED';
  soundBtn.textContent = cfg.audio ? 'SOUND: ON' : 'SOUND: OFF';
};

autoBtn.onclick = () => { cfg.autoPlay = !cfg.autoPlay; syncButtons(); };
soundBtn.onclick = () => { sfx.setEnabled(!cfg.audio); syncButtons(); };

addEventListener('pointerdown', e => {
  if ((e.target as HTMLElement)?.tagName === 'CANVAS') {
    cfg.autoPlay = !cfg.autoPlay;
    syncButtons();
  }
});
addEventListener('keydown', e => {
  if (e.code === 'Space') {
    cfg.autoPlay = !cfg.autoPlay;
    syncButtons();
  }
});

const sunOffset = new THREE.Vector3(26, 32, 18);
const wantedSpots: LightSpot[] = [];
const wantedDist: number[] = [];
const wantedSet = new Set<LightSpot>();
const claimedSet = new Set<LightSpot>();

let last = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
let fps = 60;
let lensWarp = 0.08;
let tensionGrain = 0;
let prevHeading = 0;

renderer.setAnimationLoop(t => {
  const rawDt = Math.min((t - last) / 1000, 0.05);
  last = t;
  const dt = cfg.autoPlay ? rawDt : 0;
  U.uTime.value = t / 1000;

  fpsAcc += rawDt;
  fpsFrames++;
  if (fpsAcc >= 0.4) {
    fps = Math.round(fpsFrames / fpsAcc);
    fpsAcc = 0;
    fpsFrames = 0;
  }

  if (dt > 0) {
    runner.update(dt);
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
    sfx.updateWind(runner.speed, runner.zone);

    const targetWarp = runner.air ? 0.12 : 0.08;
    lensWarp += (targetWarp - lensWarp) * Math.min(1, 5.5 * dt);

    // Situational tension grain: 0 on calm stretches, rises softly on blind turns, leaps & exposed edges
    const dHeading = Math.abs(Math.atan2(Math.sin(runner.heading - prevHeading), Math.cos(runner.heading - prevHeading)));
    prevHeading = runner.heading;
    const turnSpike = THREE.MathUtils.clamp((dHeading / Math.max(dt, 0.001) - 0.65) / 1.8, 0, 1);
    const leapSpike = runner.air ? 0.85 : THREE.MathUtils.clamp((runner.danger - 0.35) / 0.65, 0, 1);
    const targetGrain = Math.max(turnSpike * 0.7, leapSpike) * 0.032;
    const gTau = targetGrain > tensionGrain ? 0.22 : 0.85;
    tensionGrain += (targetGrain - tensionGrain) * (1 - Math.exp(-dt / gTau));

    if (runner.landStrength > 0) sfx.land(runner.landStrength);
  } else {
    U.uCamPos.value.copy(camera.position);
  }

  // Fixture-locked light pooling (stationary on physical fixtures; fades out before reassigning)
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
      if (pos < 4) {
        wantedSpots.push(s);
        wantedDist.push(d2);
      } else {
        pos = 3;
        wantedSpots[3] = s;
        wantedDist[3] = d2;
      }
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
      if (!claimedSet.has(wantedSpots[i])) {
        pick = wantedSpots[i];
        claimedSet.add(pick);
        break;
      }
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
      const targetInt = sl.spot.intensity * fade;
      lp.intensity += (targetInt - lp.intensity) * kUp;
    } else {
      lp.intensity += (0 - lp.intensity) * kDown;
      if (lp.intensity < 0.03) {
        lp.intensity = 0;
        sl.spot = sl.nextSpot;
        sl.nextSpot = null;
        if (sl.spot) {
          lp.position.copy(sl.spot.p);
          lp.color.set(sl.spot.color);
        }
      }
    }
  }

  dir.target.position.copy(runner.pos);
  dir.position.copy(runner.pos).add(sunOffset);

  const curTag = level.pts[runner.i]?.tag ?? runner.zone.toUpperCase();
  hud.textContent = `${fps} fps · ${curTag} · ${Math.floor(runner.distance)}m · ${runner.speed.toFixed(1)}m/s`;

  post.render(scene, camera, atmos.grade, rig.vignette, cfg.bloom, lensWarp, tensionGrain, U.uTime.value);
});

