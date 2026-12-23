import * as THREE from 'three';
import { Post } from './post';
import { Input } from './input';
import { Run, saveBest } from './run';
import { SoundManager } from './sfx';
import type { PathCard, PathWorld, Telemetry } from './types';

export interface AppHooks {
  onHud(t: Telemetry, run: Run): void;
  onFlash(alpha: number): void;
  onPause(paused: boolean): void;
  onDeath(reason: string, dist: number, isNew: boolean, best: number): void;
}

export class App {
  readonly gl: THREE.WebGLRenderer;
  readonly post: Post;
  readonly run = new Run();
  private input: Input;
  private world: PathWorld | null = null;
  private card: PathCard | null = null;
  private raf = 0;
  private last = 0;
  private time = 0;
  private lastDist = 0;
  private deathShown = false;
  private inputLock = 0;

  constructor(host: HTMLElement, readonly sfx: SoundManager, private hooks: AppHooks) {
    this.gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.localClippingEnabled = true;
    host.appendChild(this.gl.domElement);

    this.post = new Post(this.gl);
    this.input = new Input(
      this.gl.domElement,
      a => {
        if (!this.world || this.run.paused || this.run.dead || this.inputLock > 0) return;
        this.sfx.unlock();
        this.world.act(a);
      },
      () => { if (this.world && !this.run.dead) this.setPaused(!this.run.paused); },
    );
    addEventListener('resize', this.onResize);
    this.onResize();
  }

  mount(world: PathWorld, card: PathCard) {
    this.unmount();
    this.world = world; this.card = card;
    this.run.reset();
    this.time = this.lastDist = 0;
    this.deathShown = false;
    this.inputLock = 0.35;
    world.init(card);
    this.run.invuln = 2.2;
    this.onResize();
    world.step(0, 0, 0);
    this.last = performance.now();
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  restart() {
    if (!this.world) return;
    this.run.reset();
    this.time = this.lastDist = 0;
    this.deathShown = false;
    this.inputLock = 0.35;
    this.hooks.onFlash(0);
    this.hooks.onPause(false);
    this.world.reset();
    this.run.invuln = 2.2;
    this.world.step(0, 0, 0);
    this.last = performance.now();
  }

  setPaused(p: boolean) {
    if (!this.world || this.run.dead) return;
    this.run.paused = p;
    this.hooks.onPause(p);
  }

  unmount() {
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.world?.dispose();
    this.world = this.card = null;
    this.run.reset();
    this.sfx.stopAmbience();
    this.hooks.onFlash(0);
  }

  dispose() {
    this.unmount(); this.input.dispose(); this.post.dispose();
    this.gl.dispose(); this.gl.domElement.remove();
    removeEventListener('resize', this.onResize);
  }

  private onResize = () => {
    const pr = Math.min(devicePixelRatio || 1, innerWidth < 900 ? 1.25 : 1.5);
    const w = innerWidth, h = innerHeight;
    this.gl.setPixelRatio(pr);
    this.gl.setSize(w, h, false);
    this.post.setSize((w * pr) | 0, (h * pr) | 0);
    if (this.world) {
      this.world.cam.aspect = w / Math.max(1, h);
      this.world.cam.updateProjectionMatrix();
      this.world.resize?.(w, h, pr);
    }
  };

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (!this.world || !this.card) return;
    const raw = Math.min(Math.max(0, (now - this.last) / 1000), 0.05);
    this.last = now;
    if (this.inputLock > 0) this.inputLock = Math.max(0, this.inputLock - raw);

    const dt = this.run.paused ? 0 : raw;
    if (dt > 0) { this.time += dt; this.run.tick(dt); }

    const tel = this.world.step(dt, raw, this.time);
    this.lastDist = tel.dist;
    this.hooks.onFlash(this.run.flash);
    this.hooks.onHud(tel, this.run);

    if (this.run.dead && !this.deathShown) {
      this.deathShown = true;
      const res = saveBest(this.card.id, this.lastDist);
      this.hooks.onDeath(this.run.reason, this.lastDist, res.isNew, res.best);
    }
    this.post.render(this.world.scene, this.world.cam, this.world.post, this.time);
  };
}
