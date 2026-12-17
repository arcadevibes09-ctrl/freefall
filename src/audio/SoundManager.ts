export type PathFamily = 'wild' | 'stair' | 'street';

export type SoundKey =
  | 'breath' | 'heartbeat' | 'jump' | 'land' | 'slide' | 'hit' | 'fall' | 'turn' | 'ui_click'
  | 'step_gravel' | 'water_splash' | 'wind_alpine' | 'river'
  | 'step_stair' | 'ghost_cloak' | 'indark' | 'ambient_1'
  | 'step_concrete' | 'step_metal' | 'city_wind';

const SOUND_PATHS: Record<SoundKey, string> = {
  breath:        'universal/breath.mp3',
  heartbeat:     'universal/heartbeat.mp3',
  jump:          'universal/jump.mp3',
  land:          'universal/land.mp3',
  slide:         'universal/slide.mp3',
  hit:           'universal/hit.mp3',
  fall:          'universal/fall.mp3',
  turn:          'universal/turn.mp3',
  ui_click:      'universal/ui_click.mp3',
  step_gravel:   'wild/step_gravel.mp3',
  water_splash:  'wild/water_splash.mp3',
  wind_alpine:   'wild/wind_alpine.mp3',
  river:         'wild/river.mp3',
  step_stair:    'stair/step_stair.mp3',
  ghost_cloak:   'stair/ghost_cloak.mp3',
  indark:        'stair/indark.wav',
  ambient_1:     'stair/ambient_1.mp3',
  step_concrete: 'street/step_concrete.mp3',
  step_metal:    'street/step_metal.mp3',
  city_wind:     'street/city_wind.mp3',
};

/** Max playback window (seconds) per one-shot clip so multi-hit files never bleed into other sounds. */
const MAX_DUR: Partial<Record<SoundKey, number>> = {
  breath:        0.85,
  heartbeat:     0.55,
  jump:          0.45,
  land:          0.45,
  slide:         0.85,
  hit:           0.75,
  fall:          0.85,
  turn:          0.35,
  ui_click:      0.20,
  step_gravel:   0.28,
  step_stair:    0.28,
  step_concrete: 0.28,
  step_metal:    0.28,
  water_splash:  0.70,
  ghost_cloak:   1.80,
  indark:        2.20,
};

const SINGLE_VOICE = new Set<SoundKey>(['breath', 'heartbeat', 'slide', 'hit', 'fall', 'water_splash']);
const LOOP_KEYS = new Set<SoundKey>(['wind_alpine', 'river', 'ambient_1', 'city_wind']);

const FAMILY_SFX: Record<PathFamily, SoundKey[]> = {
  wild:   ['step_gravel', 'water_splash'],
  stair:  ['step_stair', 'ghost_cloak', 'indark'],
  street: ['step_concrete', 'step_metal'],
};

const UNIVERSAL_KEYS: SoundKey[] = [
  'breath', 'heartbeat', 'jump', 'land', 'slide', 'hit', 'fall', 'turn', 'ui_click',
];

const BASE = import.meta.env.BASE_URL;

interface StreamSlot {
  key: SoundKey | null;
  el: HTMLAudioElement | null;
  vol: number;
}

export class SoundManager {
  enabled = true;
  volume = 0.65;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SoundKey, AudioBuffer>();
  private loading = new Set<SoundKey>();
  private activeVoice = new Map<SoundKey, { src: AudioBufferSourceNode; gain: GainNode }>();

  private mainAmb: StreamSlot = { key: null, el: null, vol: 0 };
  private subAmb: StreamSlot = { key: null, el: null, vol: 0 };

  private lastStep = 0;
  private lastBreath = 0;
  private lastBeat = 0;
  private lastSplash = 0;
  private lastHit = 0;
  private breathPhase = 0;

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = this.enabled ? this.volume : 0;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      void this.preload(UNIVERSAL_KEYS);
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.unlock();
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? this.volume : 0, this.ctx.currentTime, 0.05);
    }
    if (!on) {
      if (this.mainAmb.el) this.mainAmb.el.volume = 0;
      if (this.subAmb.el) this.subAmb.el.volume = 0;
    }
  }

  loadFamily(family: PathFamily): void {
    this.unlock();
    void this.preload([...UNIVERSAL_KEYS, ...FAMILY_SFX[family]]);
  }

  private async preload(keys: SoundKey[]): Promise<void> {
    if (!this.ctx) return;
    await Promise.all(keys.map(async key => {
      if (LOOP_KEYS.has(key) || this.buffers.has(key) || this.loading.has(key)) return;
      this.loading.add(key);
      try {
        const res = await fetch(`${BASE}audio/${SOUND_PATHS[key]}`);
        if (!res.ok) return;
        const arr = await res.arrayBuffer();
        if (!this.ctx) return;
        const buf = await this.ctx.decodeAudioData(arr);
        this.buffers.set(key, buf);
      } catch {
        // Sound file not added yet — stay silent cleanly
      } finally {
        this.loading.delete(key);
      }
    }));
  }

  play(key: SoundKey, vol = 0.8, rate = 1.0, jitter = 0.08, pan = 0): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const buf = this.buffers.get(key);
    if (!buf) return;

    const now = this.ctx.currentTime;

    // Cut previous instance cleanly on single-voice channels so long sounds never stack
    if (SINGLE_VOICE.has(key)) {
      const prev = this.activeVoice.get(key);
      if (prev) {
        try {
          prev.gain.gain.cancelScheduledValues(now);
          prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
          prev.gain.gain.linearRampToValueAtTime(0.0001, now + 0.03);
          prev.src.stop(now + 0.035);
        } catch { /* already stopped */ }
        this.activeVoice.delete(key);
      }
    }

    const finalRate = Math.max(0.5, rate + (Math.random() * 2 - 1) * jitter);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = finalRate;

    const gain = this.ctx.createGain();
    const rawDur = buf.duration / finalRate;
    const maxDur = MAX_DUR[key];
    const playDur = maxDur ? Math.min(rawDur, maxDur) : rawDur;
    const fade = Math.min(0.14, playDur * 0.28);

    gain.gain.setValueAtTime(vol, now);
    if (maxDur && rawDur > maxDur && playDur > fade) {
      gain.gain.setValueAtTime(vol, now + playDur - fade);
      gain.gain.linearRampToValueAtTime(0.0001, now + playDur);
    }

    src.connect(gain);
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(p);
      p.connect(this.master);
    } else {
      gain.connect(this.master);
    }

    if (SINGLE_VOICE.has(key)) {
      this.activeVoice.set(key, { src, gain });
      src.onended = () => {
        if (this.activeVoice.get(key)?.src === src) this.activeVoice.delete(key);
      };
    }

    src.start(now, 0);
    if (maxDur && rawDur > maxDur) {
      src.stop(now + playDur + 0.02);
    }
  }

  step(key: SoundKey, speed01: number): void {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const minGap = Math.max(0.18, 0.34 - speed01 * 0.12);
    if (now - this.lastStep < minGap) return;
    this.lastStep = now;
    this.play(key, 0.24 + speed01 * 0.28, 0.96 + speed01 * 0.14, 0.08);
  }

  splash(): void {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSplash < 0.55) return;
    this.lastSplash = now;
    this.play('water_splash', 0.55, 1.0, 0.10);
  }

  impact(isFall = false): void {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHit < 0.85) return;
    this.lastHit = now;
    this.play('hit', 0.82, 1.0, 0.05);
    if (isFall) this.play('fall', 0.72, 1.0, 0.05);
  }

  private stopSlot(slot: StreamSlot): void {
    if (slot.el) {
      slot.el.pause();
      slot.el.src = '';
      slot.el = null;
    }
    slot.key = null;
    slot.vol = 0;
  }

  private tickSlot(slot: StreamSlot, key: SoundKey | null, targetGain: number): void {
    if (!this.enabled || !key) {
      if (slot.el) {
        slot.vol += (0 - slot.vol) * 0.15;
        slot.el.volume = Math.max(0, Math.min(1, slot.vol * this.volume));
      }
      return;
    }
    if (slot.key !== key) {
      this.stopSlot(slot);
      const el = new Audio(`${BASE}audio/${SOUND_PATHS[key]}`);
      el.loop = true;
      el.volume = 0;
      void el.play().catch(() => {});
      slot.key = key;
      slot.el = el;
      slot.vol = 0;
    }
    if (slot.el) {
      const clamped = Math.max(0, Math.min(0.65, targetGain));
      slot.vol += (clamped - slot.vol) * 0.1;
      slot.el.volume = Math.max(0, Math.min(1, slot.vol * this.volume));
      if (slot.el.paused && clamped > 0.02) void slot.el.play().catch(() => {});
    }
  }

  stopAmbience(): void {
    this.stopSlot(this.mainAmb);
    this.stopSlot(this.subAmb);
  }

  updateAmbience(key: SoundKey | null, targetGain: number): void {
    this.tickSlot(this.mainAmb, key, targetGain);
  }

  updateSecondaryAmbience(key: SoundKey | null, targetGain: number): void {
    this.tickSlot(this.subAmb, key, targetGain);
  }

  updateVitals(dt: number, speed01: number, stress01: number): void {
    if (!this.ctx || !this.enabled || dt <= 0) return;
    const now = this.ctx.currentTime;

    const intensity = Math.max(speed01 * 0.7, stress01);
    const breathRate = 0.26 + intensity * 0.62;
    this.breathPhase += dt * breathRate;
    if (this.breathPhase >= 1) {
      this.breathPhase -= 1;
      if (intensity > 0.24 && now - this.lastBreath > 1.05) {
        this.lastBreath = now;
        this.play('breath', 0.16 + intensity * 0.28, 0.95 + intensity * 0.12, 0.05);
      }
    }

    const heart = Math.max(stress01, Math.max(0, (speed01 - 0.55) / 0.45) * 0.7);
    if (heart > 0.16) {
      const period = Math.max(0.62, 60 / (60 + heart * 68));
      if (now - this.lastBeat > period) {
        this.lastBeat = now;
        this.play('heartbeat', heart * 0.50, 1.0 + heart * 0.14, 0.03);
      }
    }
  }
}
