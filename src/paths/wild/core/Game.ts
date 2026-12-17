import * as THREE from 'three';
import { cfg, BIOMES } from '../config';
import { Input } from '../player/Input';
import { PlayerPhysics } from '../player/Physics';
import { AutoRider } from '../player/AutoRider';
import { CameraRig } from '../player/CameraRig';
import { setMountainSeed } from '../world/MountainField';
import { ChunkManager } from '../world/ChunkManager';
import { WaterSystem } from '../world/WaterSystem';
import { Vista } from '../world/Vista';
import { Atmosphere } from '../world/Atmosphere';
import { PostProcess } from './PostProcess';

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(cfg.fov, 1, 0.12, 680);

  private post: PostProcess;
  private vista: Vista;
  private atmosphere: Atmosphere;
  private water: WaterSystem;
  private chunks: ChunkManager;
  private physics = new PlayerPhysics();
  private autoRider = new AutoRider();
  private rig = new CameraRig();
  private clock = new THREE.Clock();
  private time = 0;

  // Tutorial-only turn cue tracking (shows briefly for the first few turns, then hides permanently!)
  private tutorialCuesShown = 0;
  private tutorialCueTimer = 0;
  private lastCueDir: -1 | 0 | 1 = 0;

  private hudSpan!: HTMLSpanElement;
  private turnCue!: HTMLDivElement;
  private deathOverlay!: HTMLDivElement;
  private pauseBtn!: HTMLButtonElement;
  private autoBtn!: HTMLButtonElement;
  private biomeBtn!: HTMLButtonElement;
  private treeBtn!: HTMLButtonElement;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.scene.add(this.camera);

    const initialBiome = BIOMES[cfg.biomeIdx];
    this.post = new PostProcess(this.renderer);
    this.vista = new Vista(this.scene, initialBiome);
    this.atmosphere = new Atmosphere(this.scene, initialBiome);
    this.water = new WaterSystem(this.scene, initialBiome);
    this.chunks = new ChunkManager(this.scene, initialBiome);

    this.buildHud();

    const input = new Input(this.renderer.domElement);
    input.onJump = () => {
      if (this.physics.dead) this.restart();
      else if (!cfg.paused && !this.physics.dying) this.physics.jump();
    };
    input.onSlide = () => {
      if (!cfg.paused && !this.physics.dead && !this.physics.dying) this.physics.slide();
    };
    input.onTurn = dir => {
      if (!cfg.paused && !this.physics.dead && !this.physics.dying && !cfg.autoPlay) {
        this.physics.turn(dir);
      }
    };
    input.onTap = () => {
      if (this.physics.dead) this.restart();
      else if (!this.physics.dying) this.setPaused(!cfg.paused);
    };

    window.addEventListener('keydown', e => {
      if (e.repeat) return;
      if (e.code === 'KeyP' || e.code === 'Escape') this.setPaused(!cfg.paused);
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.applyBiome();
  }

  private buildHud() {
    const bar = document.createElement('div');
    bar.style.cssText =
      'position:fixed;left:10px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:20;' +
      'display:flex;flex-wrap:wrap;align-items:center;gap:6px;font:600 10px/1 ui-monospace,Menlo,monospace;' +
      'color:#f2f2ee;user-select:none;max-width:calc(100% - 68px);';
    document.body.appendChild(bar);

    const pill =
      'background:rgba(12,18,28,0.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);' +
      'color:#f4f3ee;border:1px solid rgba(255,255,255,0.20);border-radius:6px;padding:6px 8px;' +
      'font:600 10px/1 ui-monospace,Menlo,monospace;cursor:pointer;';

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.style.cssText = pill;
    this.pauseBtn.textContent = 'PAUSE';
    this.pauseBtn.onclick = e => { e.stopPropagation(); this.setPaused(!cfg.paused); };

    this.autoBtn = document.createElement('button');
    this.autoBtn.type = 'button';
    this.autoBtn.style.cssText = pill;
    this.autoBtn.textContent = cfg.autoPlay ? 'AUTO: ON' : 'MANUAL';
    this.autoBtn.onclick = e => {
      e.stopPropagation();
      cfg.autoPlay = !cfg.autoPlay;
      this.autoBtn.textContent = cfg.autoPlay ? 'AUTO: ON' : 'MANUAL';
    };

    this.biomeBtn = document.createElement('button');
    this.biomeBtn.type = 'button';
    this.biomeBtn.style.cssText = pill;
    this.biomeBtn.textContent = BIOMES[cfg.biomeIdx].label;
    this.biomeBtn.onclick = e => {
      e.stopPropagation();
      cfg.biomeIdx = (cfg.biomeIdx + 1) % BIOMES.length;
      this.applyBiome();
    };

    this.treeBtn = document.createElement('button');
    this.treeBtn.type = 'button';
    this.treeBtn.style.cssText = pill;
    this.treeBtn.textContent = cfg.showTrees ? 'TREES: ON' : 'TREES: OFF';
    this.treeBtn.onclick = e => {
      e.stopPropagation();
      cfg.showTrees = !cfg.showTrees;
      this.treeBtn.textContent = cfg.showTrees ? 'TREES: ON' : 'TREES: OFF';
      this.chunks.setTreesVisible(cfg.showTrees);
    };

    this.hudSpan = document.createElement('span');
    this.hudSpan.style.cssText =
      'background:rgba(12,18,28,0.52);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);' +
      'padding:6px 8px;border-radius:6px;letter-spacing:0.6px;';

    bar.append(this.pauseBtn, this.autoBtn, this.biomeBtn, this.treeBtn, this.hudSpan);

    // Tutorial-only turn cue pill (briefly appears for the first few turns, then stays off!)
    this.turnCue = document.createElement('div');
    this.turnCue.style.cssText =
      'position:fixed;left:50%;top:20%;transform:translateX(-50%);z-index:18;pointer-events:none;' +
      'background:rgba(12,18,28,0.58);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);' +
      'color:#fff7e6;border:1px solid rgba(255,245,220,0.32);border-radius:999px;padding:7px 14px;' +
      'font:700 12px/1 ui-monospace,Menlo,monospace;letter-spacing:1.2px;opacity:0;transition:opacity 0.18s;';
    document.body.appendChild(this.turnCue);

    // Soft underwater / human fall settle overlay
    this.deathOverlay = document.createElement('div');
    this.deathOverlay.style.cssText =
      'position:fixed;inset:0;z-index:15;pointer-events:none;opacity:0;' +
      'display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;' +
      'font:700 14px/1.3 ui-monospace,Menlo,monospace;color:#f7f5ef;letter-spacing:1.5px;';
    document.body.appendChild(this.deathOverlay);
  }

  private setPaused(p: boolean) {
    cfg.paused = p;
    this.pauseBtn.textContent = p ? 'PLAY' : 'PAUSE';
    this.pauseBtn.style.background = p ? 'rgba(185,62,48,0.82)' : 'rgba(12,18,28,0.62)';
  }

  private applyBiome() {
    const b = BIOMES[cfg.biomeIdx];
    this.biomeBtn.textContent = b.label;
    this.vista.setBiome(b);
    this.atmosphere.setBiome(b);
    this.water.setBiome(b);
    this.chunks.setBiome(b);
    this.restart();
  }

  restart() {
    setMountainSeed(Math.random() * 10000);
    this.chunks.clearAll();
    this.physics.reset();
    this.rig.reset();
    this.tutorialCuesShown = 0;
    this.tutorialCueTimer = 0;
    this.lastCueDir = 0;
    this.deathOverlay.style.opacity = '0';
    this.deathOverlay.textContent = '';
    this.setPaused(false);
    this.chunks.sync(this.physics.x, this.physics.z);
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.post.resize(window.innerWidth, window.innerHeight, dpr);
    this.water.resize(window.innerHeight, dpr);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.clock.start();
    const loop = () => {
      requestAnimationFrame(loop);
      const rawDt = Math.min(this.clock.getDelta(), 0.05);
      const dt = cfg.paused ? 0 : rawDt;
      this.time += dt;

      const p = this.physics;
      if (dt > 0) {
        const autoYaw = cfg.autoPlay && !p.dying && !p.dead ? this.autoRider.computeYaw(p, this.chunks) : null;
        p.step(dt, this.chunks, autoYaw);
        this.chunks.sync(p.x, p.z);
      }

      this.chunks.update(this.time);

      const slideAmt = p.slideT > 0 ? Math.min(1, p.slideT / 0.16) : 0;
      const deathView = p.getDeathView();

      this.rig.update(
        rawDt,
        this.camera,
        p.x, p.y, p.z,
        p.yaw, p.yawVel, p.grade,
        p.dead || p.dying || cfg.paused ? 0 : p.speed,
        p.inAir, p.vy, slideAmt, p.bounceShake,
        p.slipRoll,
        deathView,
      );

      this.vista.update(this.camera.position, this.time);
      this.atmosphere.update(this.camera.position, this.time);
      this.water.update(this.camera.position, dt);

      // Tutorial-only turn indicator: triggers briefly for the first few turns, then turns off permanently
      const inTutorial = !cfg.autoPlay && !p.dying && !p.dead && p.distance < cfg.tutorialMaxDist;
      if (inTutorial && p.upcomingTurnDir !== 0) {
        if (p.upcomingTurnDir !== this.lastCueDir && this.tutorialCuesShown < cfg.tutorialMaxCues) {
          this.tutorialCuesShown++;
          this.tutorialCueTimer = cfg.tutorialCueDuration;
          this.lastCueDir = p.upcomingTurnDir;
          const label = p.inSwitchback ? 'SWIPE SWITCHBACK' : `SWIPE ${p.upcomingTurnDir < 0 ? 'LEFT' : 'RIGHT'}`;
          this.turnCue.textContent = p.upcomingTurnDir < 0 ? `◀  ${label}` : `${label}  ▶`;
        }
      } else {
        this.lastCueDir = 0;
        if (p.upcomingTurnDir === 0) this.tutorialCueTimer = 0;
      }

      if (this.tutorialCueTimer > 0) {
        this.tutorialCueTimer = Math.max(0, this.tutorialCueTimer - rawDt);
        this.turnCue.style.opacity = '1';
      } else {
        this.turnCue.style.opacity = '0';
      }

      // Soft underwater / human fall overlay
      if (deathView.active) {
        if (deathView.submergedAmt > 0.05) {
          const a = (deathView.submergedAmt * 0.56).toFixed(2);
          this.deathOverlay.style.background = `rgba(18, 72, 98, ${a})`;
          this.deathOverlay.style.opacity = '1';
        } else {
          const a = deathView.fadeAmt.toFixed(2);
          this.deathOverlay.style.background = `rgba(10, 14, 22, ${a})`;
          this.deathOverlay.style.opacity = '1';
        }
        if (p.dead) {
          this.deathOverlay.innerHTML =
            `<div>${p.deadReason}</div>` +
            `<div style="font-size:11px;opacity:0.78">${Math.floor(p.distance)}m · TAP TO RETRY</div>`;
        }
      } else {
        this.deathOverlay.style.opacity = '0';
      }

      const deg = Math.round((-p.yaw * 180) / Math.PI);
      const degStr = deg === 0 ? '0°' : deg > 0 ? `R ${deg}°` : `L ${Math.abs(deg)}°`;
      const tag = p.dying || p.dead
        ? p.deadReason
        : p.slideT > 0
          ? 'CRAWL/SLIDE'
          : p.inWater
            ? 'WET SLIP'
            : p.inSwitchback
              ? `SWITCHBACK ${p.turnDeg}°`
              : p.onCliff
                ? 'CLIFF GRIP'
                : p.offTrail
                  ? 'OFF-TRAIL'
                  : `TURN ${p.turnDeg}°`;
      this.hudSpan.textContent = `${Math.floor(p.distance)}m · ${Math.round(p.speed * 3.6)} km/h · ${degStr} · ${tag}`;

      this.post.render(this.renderer, this.scene, this.camera);
    };
    loop();
  }
}
