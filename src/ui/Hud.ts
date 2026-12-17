import type { Telemetry } from '../paths/catalog';

const HEART_PATH =
  'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';

const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>';
const ICON_PLAY =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.5v13l10-6.5z"/></svg>';

const ARROW_SVG: { left: string; right: string; up: string; down: string; [k: string]: string } = {
  left: '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true"><path class="chev-tick" d="M29 18H22"/><path class="chev-tail" d="M24 9L15 18L24 27"/><path class="chev-lead" d="M17 9L8 18L17 27"/></svg>',
  right: '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true"><path class="chev-tick" d="M7 18H14"/><path class="chev-tail" d="M12 9L21 18L12 27"/><path class="chev-lead" d="M19 9L28 18L19 27"/></svg>',
  up: '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true"><path class="chev-tick" d="M18 29V22"/><path class="chev-tail" d="M9 24L18 15L27 24"/><path class="chev-lead" d="M9 17L18 8L27 17"/></svg>',
  down: '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true"><path class="chev-tick" d="M18 7V14"/><path class="chev-tail" d="M9 12L18 21L27 12"/><path class="chev-lead" d="M9 19L18 28L27 19"/></svg>',
};

type CueKind = 'none' | 'legend' | 'left' | 'right' | 'up' | 'down' | 'dodge';

function stageSpan(stage: number): number {
  return stage <= 1 ? 200 : 200 + (stage - 1) * 100;
}

export class Hud {
  onHome?: () => void;
  onRetry?: () => void;
  onPauseToggle?: () => void;
  onAutoToggle?: () => void;
  onSoundToggle?: () => void;

  private root: HTMLDivElement;
  private distEl: HTMLDivElement;
  private progTrack: HTMLDivElement;
  private progFill: HTMLDivElement;
  private progDot: HTMLDivElement;
  private goalEl: HTMLDivElement;
  private milestonePopEl: HTMLDivElement;
  private heartWrap: HTMLDivElement;
  private heartClipRect: SVGRectElement;
  private heartFillPath: SVGPathElement;
  private pauseBtn: HTMLButtonElement;

  private legendEl: HTMLDivElement;
  private swipeCueEl: HTMLDivElement;
  private swipeCapsuleEl: HTMLDivElement;
  private swipeThumbEl: HTMLDivElement;
  private lastCueKey = '';

  private flashEl: HTMLDivElement;
  private fadeEl: HTMLDivElement;

  private pauseModal: HTMLDivElement;
  private soundBtn: HTMLButtonElement;

  private deathModal: HTMLDivElement;
  private deathReason: HTMLParagraphElement;
  private deathDist: HTMLDivElement;
  private deathBest: HTMLDivElement;
  private deathNewBadge: HTMLDivElement;

  private lastLives = 3;
  private soundOn = true;

  private mStage = 0;
  private segStart = 0;
  private segEnd = 200;
  private lastDist = 0;

  constructor() {
    this.flashEl = document.createElement('div');
    this.flashEl.className = 'hud-flash';

    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'hud-fade';

    this.root = document.createElement('div');
    this.root.id = 'ff-hud';

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-dist-pill" id="hud-dist">0M</div>
        <div class="hud-progress-wrap">
          <div class="hud-progress-track" id="hud-prog-track">
            <div class="hud-progress-fill" id="hud-prog-fill"></div>
            <div class="hud-progress-dot" id="hud-prog-dot"></div>
          </div>
        </div>
        <div class="hud-goal-wrap">
          <div class="hud-goal-pill" id="hud-goal">200M</div>
          <div class="hud-milestone-pop" id="hud-milestone-pop">+200M</div>
        </div>
        <div class="hud-heart-wrap" id="hud-heart-wrap">
          <svg class="hud-heart-svg" viewBox="0 0 24 24">
            <defs>
              <clipPath id="ff-heart-clip">
                <rect id="ff-heart-rect" x="0" y="2" width="24" height="20"></rect>
              </clipPath>
            </defs>
            <path d="${HEART_PATH}" fill="rgba(255,255,255,0.12)" stroke="rgba(220,235,245,0.75)" stroke-width="1.4"/>
            <path id="ff-heart-fill" d="${HEART_PATH}" fill="#5ea3c4" clip-path="url(#ff-heart-clip)"/>
          </svg>
        </div>
      </div>

      <button type="button" class="hud-pause-btn" id="hud-pause-btn" aria-label="Pause">${ICON_PAUSE}</button>

      <div class="hud-guide-layer">
        <div class="hud-legend" id="hud-legend">
          <div class="hud-mini-item">
            <div class="swipe-capsule mini-v anim-up">
              <div class="swipe-thumb">${ARROW_SVG.up}</div>
            </div>
          </div>
          <div class="hud-mini-item">
            <div class="swipe-capsule mini-h anim-dodge">
              <div class="swipe-thumb">${ARROW_SVG.dodge}</div>
            </div>
          </div>
          <div class="hud-mini-item">
            <div class="swipe-capsule mini-v anim-down">
              <div class="swipe-thumb">${ARROW_SVG.down}</div>
            </div>
          </div>
        </div>

        <div class="hud-swipe-cue" id="hud-swipe-cue">
          <div class="swipe-capsule vertical anim-up" id="hud-swipe-capsule">
            <div class="swipe-thumb" id="hud-swipe-thumb">${ARROW_SVG.up}</div>
          </div>
        </div>
      </div>

      <div class="hud-modal" id="hud-pause-modal">
        <div class="hud-sheet">
          <h2 class="hud-sheet-title">PAUSED</h2>
          <p class="hud-sheet-sub">TAKE A BREATH</p>
          <div class="hud-btn-col">
            <button type="button" class="hud-btn primary" id="hud-resume">RESUME</button>
            <button type="button" class="hud-btn" id="hud-pause-retry">RESTART</button>
            <button type="button" class="hud-btn" id="hud-pause-sound">SOUND: ON</button>
            <button type="button" class="hud-btn" id="hud-pause-home">MENU</button>
          </div>
        </div>
      </div>

      <div class="hud-modal" id="hud-death-modal">
        <div class="hud-sheet">
          <h2 class="hud-sheet-title dead">FALLEN</h2>
          <p class="hud-sheet-sub" id="hud-death-reason">RUN ENDED</p>
          <div class="hud-new-badge" id="hud-new-badge" style="display:none">NEW RECORD</div>
          <div class="hud-stat-row">
            <div>
              <div class="hud-stat-lbl">DISTANCE</div>
              <div class="hud-stat-val" id="hud-death-dist">0M</div>
            </div>
            <div>
              <div class="hud-stat-lbl">BEST</div>
              <div class="hud-stat-val red" id="hud-death-best">0M</div>
            </div>
          </div>
          <div class="hud-btn-col">
            <button type="button" class="hud-btn primary" id="hud-retry">RUN AGAIN</button>
            <button type="button" class="hud-btn" id="hud-home">MENU</button>
          </div>
        </div>
      </div>
    `;

    document.body.append(this.flashEl, this.fadeEl, this.root);

    this.distEl = this.root.querySelector('#hud-dist') as HTMLDivElement;
    this.progTrack = this.root.querySelector('#hud-prog-track') as HTMLDivElement;
    this.progFill = this.root.querySelector('#hud-prog-fill') as HTMLDivElement;
    this.progDot = this.root.querySelector('#hud-prog-dot') as HTMLDivElement;
    this.goalEl = this.root.querySelector('#hud-goal') as HTMLDivElement;
    this.milestonePopEl = this.root.querySelector('#hud-milestone-pop') as HTMLDivElement;
    this.heartWrap = this.root.querySelector('#hud-heart-wrap') as HTMLDivElement;
    this.heartClipRect = this.root.querySelector('#ff-heart-rect') as SVGRectElement;
    this.heartFillPath = this.root.querySelector('#ff-heart-fill') as SVGPathElement;
    this.pauseBtn = this.root.querySelector('#hud-pause-btn') as HTMLButtonElement;

    this.legendEl = this.root.querySelector('#hud-legend') as HTMLDivElement;
    this.swipeCueEl = this.root.querySelector('#hud-swipe-cue') as HTMLDivElement;
    this.swipeCapsuleEl = this.root.querySelector('#hud-swipe-capsule') as HTMLDivElement;
    this.swipeThumbEl = this.root.querySelector('#hud-swipe-thumb') as HTMLDivElement;

    this.pauseModal = this.root.querySelector('#hud-pause-modal') as HTMLDivElement;
    this.soundBtn = this.root.querySelector('#hud-pause-sound') as HTMLButtonElement;

    this.deathModal = this.root.querySelector('#hud-death-modal') as HTMLDivElement;
    this.deathReason = this.root.querySelector('#hud-death-reason') as HTMLParagraphElement;
    this.deathDist = this.root.querySelector('#hud-death-dist') as HTMLDivElement;
    this.deathBest = this.root.querySelector('#hud-death-best') as HTMLDivElement;
    this.deathNewBadge = this.root.querySelector('#hud-new-badge') as HTMLDivElement;

    this.pauseBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.onPauseToggle?.();
    });
    this.root.querySelector('#hud-resume')?.addEventListener('click', () => this.onPauseToggle?.());
    this.root.querySelector('#hud-pause-retry')?.addEventListener('click', () => {
      this.pauseModal.classList.remove('show');
      this.onRetry?.();
    });
    this.soundBtn.addEventListener('click', () => this.onSoundToggle?.());
    this.root.querySelector('#hud-pause-home')?.addEventListener('click', () => {
      this.pauseModal.classList.remove('show');
      this.onHome?.();
    });
    this.root.querySelector('#hud-retry')?.addEventListener('click', () => {
      this.hideDeath();
      this.onRetry?.();
    });
    this.root.querySelector('#hud-home')?.addEventListener('click', () => {
      this.hideDeath();
      this.onHome?.();
    });
  }

  private resetMilestones(): void {
    this.mStage = 0;
    this.segStart = 0;
    this.segEnd = stageSpan(0);
    this.lastDist = 0;
    this.goalEl.textContent = `${this.segEnd}M`;
    this.goalEl.classList.remove('flip');
    this.milestonePopEl.classList.remove('show');
    this.progTrack.classList.remove('flash');
    this.progFill.style.width = '0%';
    this.progDot.style.left = '0%';
  }

  private triggerMilestoneAnimation(addedMetres: number, nextGoal: number): void {
    this.goalEl.textContent = `${nextGoal}M`;
    this.milestonePopEl.textContent = `+${addedMetres}M`;

    this.goalEl.classList.remove('flip');
    this.milestonePopEl.classList.remove('show');
    this.progTrack.classList.remove('flash');
    void this.goalEl.offsetWidth;

    this.goalEl.classList.add('flip');
    this.milestonePopEl.classList.add('show');
    this.progTrack.classList.add('flash');
  }

  setVisible(show: boolean): void {
    this.root.classList.toggle('show', show);
    if (!show) {
      this.pauseModal.classList.remove('show');
      this.deathModal.classList.remove('show');
      this.legendEl.classList.remove('show');
      this.swipeCueEl.classList.remove('show');
      this.lastCueKey = '';
      this.setFlash(0);
      this.setFade(0);
      this.lastLives = 3;
      this.renderHeart(3, 3, false);
      this.resetMilestones();
    } else {
      this.resetMilestones();
    }
  }

  setSoundState(on: boolean): void {
    this.soundOn = on;
    this.soundBtn.textContent = on ? 'SOUND: ON' : 'SOUND: OFF';
  }

  setPaused(paused: boolean): void {
    this.pauseBtn.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
    this.pauseBtn.classList.toggle('is-paused', paused);
    const deadOpen = this.deathModal.classList.contains('show');
    this.pauseModal.classList.toggle('show', paused && !deadOpen);
  }

  setFlash(alpha: number): void {
    this.flashEl.style.opacity = String(Math.max(0, Math.min(1, alpha)));
  }

  setFade(alpha: number): void {
    this.fadeEl.style.opacity = String(Math.max(0, Math.min(1, alpha)));
  }

  showDeath(reason: string, distance: number, isNew: boolean, best: number): void {
    this.pauseModal.classList.remove('show');
    this.legendEl.classList.remove('show');
    this.swipeCueEl.classList.remove('show');
    this.renderHeart(0, 3, true);
    this.deathReason.textContent = reason.toUpperCase();
    this.deathDist.textContent = `${Math.floor(distance)}M`;
    this.deathBest.textContent = `${Math.floor(Math.max(best, distance))}M`;
    this.deathNewBadge.style.display = isNew ? 'inline-block' : 'none';
    this.deathModal.classList.add('show');
  }

  hideDeath(): void {
    this.deathModal.classList.remove('show');
    this.lastLives = 3;
    this.renderHeart(3, 3, false);
    this.resetMilestones();
  }

  private renderHeart(lives: number, maxLives: number, pulseHurt: boolean): void {
    const ratio = Math.max(0, Math.min(1, lives / Math.max(1, maxLives)));
    const fullTop = 2.8;
    const fullH = 18.8;
    const fillH = fullH * ratio;
    const fillY = fullTop + (fullH - fillH);

    this.heartClipRect.setAttribute('y', fillY.toFixed(2));
    this.heartClipRect.setAttribute('height', fillH.toFixed(2));

    if (ratio <= 0.36) {
      this.heartFillPath.setAttribute('fill', '#d7262b');
    } else if (ratio <= 0.72) {
      this.heartFillPath.setAttribute('fill', '#d97b54');
    } else {
      this.heartFillPath.setAttribute('fill', '#5ea3c4');
    }

    this.heartWrap.classList.toggle('low', lives === 1);
    if (pulseHurt) {
      this.heartWrap.classList.remove('hurt');
      void this.heartWrap.offsetWidth;
      this.heartWrap.classList.add('hurt');
    }
  }

  private parseCue(raw: string): CueKind {
    const s = raw.toUpperCase();
    if (!s) return 'none';
    if (s.includes('·')) return 'legend';
    if (s.includes('DODGE') || s.includes('PIT')) return 'dodge';
    if (s.includes('LEFT') || s.includes('◀')) return 'left';
    if (s.includes('RIGHT') || s.includes('▶')) return 'right';
    if (s.includes('UP') || s.includes('JUMP') || s.includes('LEAP') || s.includes('↑')) return 'up';
    if (s.includes('DOWN') || s.includes('SLIDE') || s.includes('↓')) return 'down';
    return 'none';
  }

  private renderCue(raw: string): void {
    const kind = this.parseCue(raw);
    if (kind === this.lastCueKey) return;
    this.lastCueKey = kind;

    if (kind === 'none') {
      this.legendEl.classList.remove('show');
      this.swipeCueEl.classList.remove('show');
      return;
    }

    if (kind === 'legend') {
      this.swipeCueEl.classList.remove('show');
      this.legendEl.classList.add('show');
      return;
    }

    this.legendEl.classList.remove('show');
    const isVert = kind === 'up' || kind === 'down';
    this.swipeCapsuleEl.className = `swipe-capsule ${isVert ? 'vertical' : 'horizontal'} anim-${kind}`;
    this.swipeThumbEl.innerHTML = ARROW_SVG[kind];
    this.swipeCueEl.className = `hud-swipe-cue dir-${kind} show`;
  }

  update(t: Telemetry): void {
    const rawDist = Math.max(0, t.distance);
    if (rawDist < this.lastDist - 5) {
      this.resetMilestones();
    }
    this.lastDist = rawDist;

    const dist = Math.floor(rawDist);
    this.distEl.textContent = `${dist}M`;

    if (rawDist >= this.segEnd) {
      let lastAdded = 0;
      while (rawDist >= this.segEnd) {
        lastAdded = this.segEnd - this.segStart;
        this.segStart = this.segEnd;
        this.mStage++;
        this.segEnd = this.segStart + stageSpan(this.mStage);
      }
      this.triggerMilestoneAnimation(lastAdded, this.segEnd);
    }

    const segSpan = Math.max(1, this.segEnd - this.segStart);
    const pct = Math.max(0, Math.min(100, ((rawDist - this.segStart) / segSpan) * 100));
    this.progFill.style.width = `${pct.toFixed(1)}%`;
    this.progDot.style.left = `${pct.toFixed(1)}%`;

    const maxLives = t.maxLives ?? 3;
    const lives = t.lives ?? maxLives;
    if (lives !== this.lastLives) {
      this.renderHeart(lives, maxLives, lives < this.lastLives);
      this.lastLives = lives;
    }

    this.renderCue(rawDist < 100 ? (t.turnCue || t.tutorialCue || '').trim() : '');
    void this.soundOn;
  }
}
