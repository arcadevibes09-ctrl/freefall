import { cfg } from '../config';
import type { SurfaceMat, Zone } from '../world/Builder';

const STEP_FREQ: Record<SurfaceMat, number> = {
  concrete: 760,
  asphalt: 430,
  metal: 2100,
  tile: 1500,
  wood: 380,
  roof: 620,
};

/** Silent by default (`cfg.audio = false`). Never creates AudioContext until toggled ON. */
export class Sfx {
  private ctx?: AudioContext;
  private master?: GainNode;
  private windGain?: GainNode;
  private noiseBuf?: AudioBuffer;

  setEnabled(on: boolean): void {
    cfg.audio = on;
    if (on) {
      this.unlock();
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(cfg.volume, this.ctx.currentTime, 0.08);
    } else if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
    }
  }

  unlock(): void {
    if (!cfg.audio) return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = cfg.volume;
    this.master.connect(this.ctx.destination);

    const n = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    const wind = this.ctx.createBufferSource();
    wind.buffer = buf;
    wind.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.45;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(bp).connect(this.windGain).connect(this.master);
    wind.start();
  }

  step(material: SurfaceMat, zone: Zone): void {
    if (!cfg.audio || !this.ctx || !this.master || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.86 + Math.random() * 0.28;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (STEP_FREQ[material] ?? 800) * (zone === 'fire' ? 1.1 : 1);
    bp.Q.value = material === 'metal' ? 2.2 : 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(material === 'metal' ? 0.14 : 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (material === 'metal' ? 0.14 : 0.08));
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, 0.22);
  }

  land(strength = 0.6): void {
    if (!cfg.audio || !this.ctx || !this.master || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const s = Math.min(Math.max(strength, 0), 1.2);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(60, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.15);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.26 * s, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  updateWind(speed: number, zone: Zone): void {
    if (!cfg.audio || !this.ctx || !this.windGain) return;
    const exposed =
      zone === 'fire' ||
      zone === 'leap' ||
      zone === 'bridge' ||
      zone === 'construction' ||
      zone === 'canal' ||
      zone === 'cloudwall';
    const target = Math.min(0.32, 0.04 + speed * 0.025) * (exposed ? 1 : 0.28);
    this.windGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }
}
