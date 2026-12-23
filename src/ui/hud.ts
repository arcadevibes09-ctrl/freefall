import type { Telemetry } from '../core/types';
import { ARROW_SVG, type CueKind } from './cues';

const HEART = 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.5v13l10-6.5z"/></svg>';
const spanOf = (stage: number) => (stage <= 1 ? 200 : 200 + (stage - 1) * 100);

export class Hud {
  onHome?: () => void;
  onRetry?: () => void;
  onPause?: () => void;
  onSound?: () => void;

  private root: HTMLDivElement;
  private flashEl: HTMLDivElement;
  private fadeEl: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private distEl: HTMLDivElement;
  private trackEl: HTMLDivElement;
  private fillEl: HTMLDivElement;
  private dotEl: HTMLDivElement;
  private goalEl: HTMLDivElement;
  private popEl: HTMLDivElement;
  private heartWrap: HTMLDivElement;
  private heartRect: SVGRectElement;
  private heartFill: SVGPathElement;
  private pauseBtn: HTMLButtonElement;
  private cueEl: HTMLDivElement;
  private legendEl: HTMLDivElement;
  private pauseModal: HTMLDivElement;
  private soundBtn: HTMLButtonElement;
  private deathModal: HTMLDivElement;
  private deathReason: HTMLParagraphElement;
  private deathDist: HTMLDivElement;
  private deathBest: HTMLDivElement;
  private deathNew: HTMLDivElement;

  private lastLives = 3;
  private lastCue = '';
  private stage = 0;
  private segStart = 0;
  private segEnd = 200;
  private lastDist = 0;
  private toastT = 0;

  constructor() {
    this.flashEl = document.createElement('div'); this.flashEl.className = 'hud-flash';
    this.fadeEl = document.createElement('div'); this.fadeEl.className = 'hud-fade';
    this.toastEl = document.createElement('div'); this.toastEl.className = 'hud-toast';
    this.root = document.createElement('div'); this.root.id = 'ff-hud';

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-pill" id="h-dist">0M</div>
        <div class="hud-prog"><div class="hud-track" id="h-track"><div class="hud-fill" id="h-fill"></div><div class="hud-dot" id="h-dot"></div></div></div>
        <div class="hud-goal-wrap"><div class="hud-pill hud-goal" id="h-goal">200M</div><div class="hud-pop" id="h-pop">+200M</div></div>
        <div class="hud-heart" id="h-heart">
          <svg viewBox="0 0 24 24">
            <defs><clipPath id="ff-hc"><rect id="h-hr" x="0" y="2.8" width="24" height="18.8"/></clipPath></defs>
            <path d="${HEART}" fill="rgba(255,255,255,0.12)" stroke="rgba(220,235,245,0.75)" stroke-width="1.4"/>
            <path id="h-hf" d="${HEART}" fill="#5ea3c4" clip-path="url(#ff-hc)"/>
          </svg>
        </div>
      </div>
      <button type="button" class="hud-pause-btn" id="h-pause" aria-label="Pause">${ICON_PAUSE}</button>
      <div class="hud-legend" id="h-legend">${ARROW_SVG.up}${ARROW_SVG.dodge}${ARROW_SVG.down}</div>
      <div class="hud-cue" id="h-cue"></div>
      <div class="hud-modal" id="h-pm">
        <div class="hud-sheet">
          <h2 class="hud-title">PAUSED</h2><p class="hud-sub">TAKE A BREATH</p>
          <div class="hud-btns">
            <button type="button" class="hud-btn primary" id="h-res">RESUME</button>
            <button type="button" class="hud-btn" id="h-pr">RESTART</button>
            <button type="button" class="hud-btn" id="h-snd">SOUND: ON</button>
            <button type="button" class="hud-btn" id="h-ph">MENU</button>
          </div>
        </div>
      </div>
      <div class="hud-modal" id="h-dm">
        <div class="hud-sheet">
          <h2 class="hud-title dead">FALLEN</h2><p class="hud-sub" id="h-dr">RUN ENDED</p>
          <div class="hud-badge" id="h-dn" style="display:none">NEW RECORD</div>
          <div class="hud-stats">
            <div><div class="hud-lbl">DISTANCE</div><div class="hud-val" id="h-dd">0M</div></div>
            <div><div class="hud-lbl">BEST</div><div class="hud-val red" id="h-db">0M</div></div>
          </div>
          <div class="hud-btns">
            <button type="button" class="hud-btn primary" id="h-ret">RUN AGAIN</button>
            <button type="button" class="hud-btn" id="h-hm">MENU</button>
          </div>
        </div>
      </div>`;

    document.body.append(this.flashEl, this.fadeEl, this.toastEl, this.root);
    const q = <T extends Element>(s: string) => this.root.querySelector<T>(s)!;
    this.distEl = q('#h-dist'); this.trackEl = q('#h-track'); this.fillEl = q('#h-fill'); this.dotEl = q('#h-dot');
    this.goalEl = q('#h-goal'); this.popEl = q('#h-pop'); this.heartWrap = q('#h-heart');
    this.heartRect = q('#h-hr'); this.heartFill = q('#h-hf'); this.pauseBtn = q('#h-pause');
    this.cueEl = q('#h-cue'); this.legendEl = q('#h-legend');
    this.pauseModal = q('#h-pm'); this.soundBtn = q('#h-snd');
    this.deathModal = q('#h-dm'); this.deathReason = q('#h-dr');
    this.deathDist = q('#h-dd'); this.deathBest = q('#h-db'); this.deathNew = q('#h-dn');

    this.pauseBtn.addEventListener('click', e => { e.stopPropagation(); this.onPause?.(); });
    q('#h-res').addEventListener('click', () => this.onPause?.());
    q('#h-pr').addEventListener('click', () => { this.pauseModal.classList.remove('show'); this.onRetry?.(); });
    this.soundBtn.addEventListener('click', () => this.onSound?.());
    q('#h-ph').addEventListener('click', () => { this.pauseModal.classList.remove('show'); this.onHome?.(); });
    q('#h-ret').addEventListener('click', () => { this.hideDeath(); this.onRetry?.(); });
    q('#h-hm').addEventListener('click', () => { this.hideDeath(); this.onHome?.(); });
  }

  toast(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = window.setTimeout(() => this.toastEl.classList.remove('show'), 1800);
  }

  private resetMile() {
    this.stage = 0; this.segStart = 0; this.segEnd = spanOf(0); this.lastDist = 0;
    this.goalEl.textContent = `${this.segEnd}M`;
    this.fillEl.style.width = '0%'; this.dotEl.style.left = '0%';
  }

  setVisible(on: boolean) {
    this.root.classList.toggle('show', on);
    this.pauseModal.classList.remove('show');
    this.deathModal.classList.remove('show');
    this.setCue('');
    this.setFlash(0);
    this.setFade(0);
    this.lastLives = 3;
    this.drawHeart(3, 3, false);
    this.resetMile();
  }

  setSound(on: boolean) { this.soundBtn.textContent = on ? 'SOUND: ON' : 'SOUND: OFF'; }
  setFlash(a: number) { this.flashEl.style.opacity = String(Math.max(0, Math.min(1, a))); }
  setFade(a: number) { this.fadeEl.style.opacity = String(Math.max(0, Math.min(1, a))); }

  setPaused(p: boolean) {
    this.pauseBtn.innerHTML = p ? ICON_PLAY : ICON_PAUSE;
    this.pauseBtn.classList.toggle('is-paused', p);
    this.pauseModal.classList.toggle('show', p && !this.deathModal.classList.contains('show'));
  }

  showDeath(reason: string, dist: number, isNew: boolean, best: number) {
    this.pauseModal.classList.remove('show');
    this.setCue('');
    this.drawHeart(0, 3, true);
    this.deathReason.textContent = reason.toUpperCase();
    this.deathDist.textContent = `${Math.floor(dist)}M`;
    this.deathBest.textContent = `${Math.floor(Math.max(best, dist))}M`;
    this.deathNew.style.display = isNew ? 'inline-block' : 'none';
    this.deathModal.classList.add('show');
  }

  hideDeath() {
    this.deathModal.classList.remove('show');
    this.lastLives = 3;
    this.drawHeart(3, 3, false);
    this.resetMile();
  }

  private drawHeart(lives: number, maxLives: number, hurt: boolean) {
    const r = Math.max(0, Math.min(1, lives / Math.max(1, maxLives)));
    const h = 18.8 * r;
    this.heartRect.setAttribute('y', (2.8 + 18.8 - h).toFixed(2));
    this.heartRect.setAttribute('height', h.toFixed(2));
    this.heartFill.setAttribute('fill', r <= 0.36 ? '#d7262b' : r <= 0.72 ? '#d97b54' : '#5ea3c4');
    this.heartWrap.classList.toggle('low', lives === 1);
    if (hurt) {
      this.heartWrap.classList.remove('hurt');
      void this.heartWrap.offsetWidth;
      this.heartWrap.classList.add('hurt');
    }
  }

  private setCue(raw: string) {
    const k = (raw || '') as CueKind;
    if (k === this.lastCue) return;
    this.lastCue = k;
    if (!k) { this.legendEl.classList.remove('show'); this.cueEl.className = 'hud-cue'; return; }
    if (k === 'legend') { this.cueEl.className = 'hud-cue'; this.legendEl.classList.add('show'); return; }
    this.legendEl.classList.remove('show');
    this.cueEl.innerHTML = ARROW_SVG[k] ?? '';
    this.cueEl.className = `hud-cue dir-${k} show`;
  }

  update(t: Telemetry) {
    const d = Math.max(0, t.dist);
    if (d < this.lastDist - 5) this.resetMile();
    this.lastDist = d;
    this.distEl.textContent = `${Math.floor(d)}M`;

    if (d >= this.segEnd) {
      let add = 0;
      while (d >= this.segEnd) {
        add = this.segEnd - this.segStart;
        this.segStart = this.segEnd;
        this.segEnd += spanOf(++this.stage);
      }
      this.goalEl.textContent = `${this.segEnd}M`;
      this.popEl.textContent = `+${add}M`;
      this.goalEl.classList.remove('flip'); this.popEl.classList.remove('show'); this.trackEl.classList.remove('flash');
      void this.goalEl.offsetWidth;
      this.goalEl.classList.add('flip'); this.popEl.classList.add('show'); this.trackEl.classList.add('flash');
    }

    const pct = Math.max(0, Math.min(100, ((d - this.segStart) / Math.max(1, this.segEnd - this.segStart)) * 100));
    this.fillEl.style.width = `${pct.toFixed(1)}%`;
    this.dotEl.style.left = `${pct.toFixed(1)}%`;

    if (t.lives !== this.lastLives) {
      this.drawHeart(t.lives, t.maxLives, t.lives < this.lastLives);
      this.lastLives = t.lives;
    }
    this.setCue(d < 100 ? t.cue : '');
  }
}
