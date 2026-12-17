import { cfg } from '../config';
import { GHOST_VOICES, BACKGROUND, IN_DARK, SOUND_TUNE, BASE_FILES, Snd, VoiceKind } from '../audioMap';

const BASE = import.meta.env.BASE_URL;
const audioUrl = (f: string) => `${BASE}audio/${f}`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private started = false;

  private buffers = new Map<string, AudioBuffer>();
  
  private lastStepIndex = -1;
  private breathPhase = 0;

  // Heartbeat tracking
  private heartStress = 0;       
  private ghostFear = 0;         
  
  // Rate limiting so sounds don't overlap wildly at high speeds
  private lastFootstep = 0;
  private lastBreath = 0;
  private lastBeat = 0;
  private lastHit = 0;
  
  private nearMissStress = 0;   // NEW
  private speedStress = 0;

  // ---- ghost voices / background / in-dark ----
  private voices: Record<VoiceKind, Snd[]> = {
    cloak: [...GHOST_VOICES.cloak], monk: [...GHOST_VOICES.monk], book: [...GHOST_VOICES.book]
  };
  private bg: Snd[] = [...BACKGROUND];
  private dark: Snd[] = [...IN_DARK];
  private voiceUntil = 0;          // a ghost voice is playing until this audio-clock time
  private bgTimer = this.rr(SOUND_TUNE.bgEvery);
  private darkTimer = this.rr(SOUND_TUNE.darkFirst);
  private wasDark = false;

  get stress() { return this.heartStress; }
  
  init() {
    if (this.started) return;
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx: AudioContext = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = cfg.masterVolume;
    this.master.connect(ctx.destination);
    this.started = true;
    this.resume();
    void this.loadAll();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setVolume(v: number) {
    if (this.master) this.master.gain.value = v;
  }
  nearMiss() {
    this.nearMissStress = Math.min(1, this.nearMissStress + 0.55);
  }

  // Provided by Game but not needed since we only have one footstep track now
  setSurface(_styleId: string) {}

  private async fetchBuffer(file: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(audioUrl(file));
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.arrayBuffer();
      return await this.ctx!.decodeAudioData(data);
    } catch (e) {
      console.warn('[audio] could not load', file, e);
      return null;
    }
  }

  private rr(r: [number, number]) { return r[0] + Math.random() * (r[1] - r[0]); }

  // manifest.json is written by tools/copy-audio.sh. Files are sorted into roles by name.
  private async readManifest(): Promise<string[]> {
    try {
      const res = await fetch(audioUrl('manifest.json'));
      if (!res.ok) return [];
      const list = await res.json();
      return Array.isArray(list) ? list.filter((x: unknown) => typeof x === 'string') : [];
    } catch { return []; }
  }

  private async loadAll() {
    const base = [...BASE_FILES];
    const manifest = await this.readManifest();

    // files already named in audioMap.ts keep their role; the rest are sorted by name
    const named = new Set<string>([
      ...GHOST_VOICES.cloak, ...GHOST_VOICES.monk, ...GHOST_VOICES.book, ...BACKGROUND, ...IN_DARK
    ].map(s => s.file));
    for (const file of manifest) {
      if (BASE_FILES.includes(file) || named.has(file)) continue;
      const n = file.toLowerCase();
      if (n.includes('indark')) this.dark.push({ file });
      else if (n.includes('cloak')) this.voices.cloak.push({ file });
      else if (n.includes('monk')) this.voices.monk.push({ file });
      else if (n.includes('book')) this.voices.book.push({ file });
      else this.bg.push({ file });
    }

    const all = new Set<string>(base);
    for (const k of ['cloak', 'monk', 'book'] as VoiceKind[]) for (const s of this.voices[k]) all.add(s.file);
    for (const s of this.bg) all.add(s.file);
    for (const s of this.dark) all.add(s.file);

    await Promise.all([...all].map(async file => {
      const buf = await this.fetchBuffer(file);
      if (buf) this.buffers.set(file, buf);
    }));
    // forget anything that failed to load so it is never picked
    const ok = (s: Snd) => this.buffers.has(s.file);
    for (const k of ['cloak', 'monk', 'book'] as VoiceKind[]) this.voices[k] = this.voices[k].filter(ok);
    this.bg = this.bg.filter(ok);
    this.dark = this.dark.filter(ok);
  }

  private playBuffer(file: string, vol: number, rate: number = 1.0, pan = 0): number {
    const ctx = this.ctx;
    if (!ctx || !this.master) return 0;
    const buf = this.buffers.get(file);
    if (!buf) return 0;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;

    const gain = ctx.createGain();
    gain.gain.value = vol;

    let node: AudioNode = gain;
    src.connect(gain);
    if (pan !== 0 && (ctx as any).createStereoPanner) {
      const p = (ctx as any).createStereoPanner() as StereoPannerNode;
      p.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(p);
      node = p;
    }
    node.connect(this.master);
    src.start(ctx.currentTime);
    return buf.duration / rate;
  }

  private pick(list: Snd[]): Snd | null {
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }

  private playSnd(s: Snd, vol: number, pan = 0): number {
    const r = s.rate ?? [0.96, 1.04];
    return this.playBuffer(s.file, vol * (s.vol ?? 1), r[0] + Math.random() * (r[1] - r[0]), pan);
  }

  /** A ghost just appeared: play ITS sound. side = which wall it stands in (-1 left, 1 right). */
  ghostAppear(kind: VoiceKind, side: -1 | 1 = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !cfg.audio) return;
    const s = this.pick(this.voices[kind]);
    if (!s) return;
    const delay = SOUND_TUNE.ghostDelay;
    window.setTimeout(() => {
      const dur = this.playSnd(s, 1.0, side * 0.55);
      this.voiceUntil = ctx.currentTime + dur;
    }, delay * 1000);
  }

  // Called every frame
  update(dt: number, stepIndex: number, speed: number, _darkness: number, fear = 0, inDark = false) {
    if (!this.started || !cfg.audio) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // ---- background sounds, splattered here and there (never over a ghost voice) ----
    this.bgTimer -= dt;
    if (this.bgTimer <= 0) {
      this.bgTimer = this.rr(SOUND_TUNE.bgEvery);
      const s = this.pick(this.bg);
      if (s && now > this.voiceUntil) {
        const pan = (Math.random() * 2 - 1) * SOUND_TUNE.panSpread;
        this.playSnd(s, SOUND_TUNE.bgVolume * (0.55 + Math.random() * 0.6), pan);
      }
    }

    // ---- indark.wav: only while you are in the dark ----
    if (inDark && !this.wasDark) this.darkTimer = this.rr(SOUND_TUNE.darkFirst);
    this.wasDark = inDark;
    if (inDark && fear < 0.2) {
      this.darkTimer -= dt;
      if (this.darkTimer <= 0) {
        this.darkTimer = this.rr(SOUND_TUNE.darkEvery);
        const s = this.pick(this.dark);
        if (s && now > this.voiceUntil) {
          const pan = (Math.random() * 2 - 1) * SOUND_TUNE.panSpread;
          this.playSnd(s, SOUND_TUNE.darkVolume, pan);
        }
      }
    }

    // ---- footsteps (quieter + rate limited) ----
    if (stepIndex !== this.lastStepIndex) {
      this.lastStepIndex = stepIndex;
      if (speed > 0.15 && now - this.lastFootstep > 0.28) {
        const speed01 = Math.min(speed / 7, 1);
        const vol = (0.22 + speed01 * 0.45) * cfg.footstepVolume;
        this.playBuffer('footstep-single.mp3', vol, 0.97 + Math.random() * 0.12);
        this.lastFootstep = now;
      }
    }

    // ---- breathing (reacts to stress) ----
    const speed01 = Math.min(speed / 7, 1);
    this.speedStress += ((speed > 5.8 ? 0.7 : 0) - this.speedStress) * (1 - Math.exp(-dt / 1.2));
    this.nearMissStress = Math.max(0, this.nearMissStress - dt * 0.55);

    const breathIntensity = Math.max(
      this.nearMissStress * 0.9,
      this.speedStress * 0.7,
      fear * 0.6
    );

    const breathRate = 0.32 + speed01 * 0.55 + breathIntensity * 0.7;
    this.breathPhase += dt * breathRate;
    if (this.breathPhase >= 1) {
      this.breathPhase -= 1;
      if (cfg.breathVolume > 0.02 && now - this.lastBreath > 0.9) {
        const vol = cfg.breathVolume * (0.35 + breathIntensity * 0.65);
        this.playBuffer('horror-breath single.mp3', vol, 0.92 + Math.random() * 0.12);
        this.lastBreath = now;
      }
    }

    // ---- heartbeat ----
    const runFear = clamp01((speed - 5.2) / 3.2);
    const k = fear > this.ghostFear ? 0.28 : 2.2;
    this.ghostFear += (fear - this.ghostFear) * (1 - Math.exp(-dt / k));
    const target = Math.min(1,
      runFear * 0.75 +
      this.ghostFear * 0.9 +
      this.nearMissStress * 0.8 +
      this.speedStress * 0.5
    );
    this.heartStress += (target - this.heartStress) * (1 - Math.exp(-dt / 0.55));
    const s = this.heartStress;

    if (s > 0.10) {
      const period = 60 / (58 + s * 78);
      if (now - this.lastBeat > period) {
        this.playBuffer('heartbeat-single.mp3', cfg.heartbeatVolume * s * 0.9, 1.0 + s * 0.18);
        this.lastBeat = now;
      }
    }
  }

  // Events triggered by Game.ts
    // Events triggered by Game.ts
  sfx(kind: 'hit' | 'jump' | 'land' | 'duck' | 'turn' | 'monk') {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;

    if (kind === 'hit' && now - this.lastHit > 1.0) {
      this.playBuffer('collision with wall once.mp3', 1.0);
      this.playBuffer('body-fall once.mp3', 0.8);
      this.lastHit = now;
    } else if (kind === 'jump') {
      this.playBuffer('jumplanding.mp3', 0.9);
    } else if (kind === 'land') {
      this.playBuffer('jumplanding.mp3', 0.9);
    } else if (kind === 'duck') {
      this.playBuffer('slide.mp3', 0.85, 0.96);
    }
  }

}
