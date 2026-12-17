import { openCreatorProfile } from './CreatorProfile';
import {
  ALL_PATHS,
  type PathCard,
  getPlayerName,
  setPlayerName,
  getTopBest,
  isPathUnlocked,
  loadBestMap,
} from '../paths/catalog';
import { buildGameLogoSvg } from './Logo';
import { captureRealPathPreviews, getCachedPreview } from './PathPreviews';

const WINGED_LOCK_SVG = `
<svg class="ff-wing-lock" viewBox="0 0 180 140" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="gGold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff099"/>
      <stop offset="45%" stop-color="#f5c22c"/>
      <stop offset="100%" stop-color="#b86b08"/>
    </linearGradient>
    <linearGradient id="gShield" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffd54a"/>
      <stop offset="55%" stop-color="#d88a12"/>
      <stop offset="100%" stop-color="#8f4b04"/>
    </linearGradient>
    <linearGradient id="gWing" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff4ad"/>
      <stop offset="60%" stop-color="#f0b624"/>
      <stop offset="100%" stop-color="#a85e06"/>
    </linearGradient>
  </defs>
  <path d="M90 12 L134 32 L134 86 L90 124 L46 86 L46 32 Z" fill="url(#gShield)" stroke="#ffdf70" stroke-width="2"/>
  <path d="M90 14 L132 33 L132 85 L90 121 Z" fill="rgba(0,0,0,0.14)"/>
  <path d="M56 62 C34 54 18 46 8 34 C14 54 26 66 48 72 Z" fill="url(#gWing)"/>
  <path d="M54 72 C34 70 20 66 12 60 C19 74 32 82 52 84 Z" fill="url(#gWing)"/>
  <path d="M56 82 C40 84 28 84 20 82 C28 94 40 96 58 94 Z" fill="url(#gWing)"/>
  <path d="M124 62 C146 54 162 46 172 34 C166 54 154 66 132 72 Z" fill="url(#gWing)"/>
  <path d="M126 72 C146 70 160 66 168 60 C161 74 148 82 128 84 Z" fill="url(#gWing)"/>
  <path d="M124 82 C140 84 152 84 160 82 C152 94 140 96 122 94 Z" fill="url(#gWing)"/>
  <path d="M68 60 V42 C68 27 112 27 112 42 V60" fill="none" stroke="url(#gGold)" stroke-width="11" stroke-linecap="round"/>
  <path d="M68 58 V42 C68 30 112 30 112 42 V58" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="2.5" stroke-linecap="round"/>
  <rect x="54" y="54" width="72" height="54" rx="10" fill="url(#gGold)" stroke="#ffe98a" stroke-width="1.8"/>
  <rect x="90" y="55" width="35" height="52" rx="8" fill="rgba(120,58,0,0.16)"/>
  <circle cx="90" cy="75" r="7.5" fill="#7c3608"/>
  <path d="M86 78 L83 96 H97 L94 78 Z" fill="#7c3608"/>
  <path d="M74 28 L76 34 L82 36 L76 38 L74 44 L72 38 L66 36 L72 34 Z" fill="#ffffff"/>
</svg>`;

const TROPHY_SVG =
  '<svg viewBox="0 0 24 24"><path d="M6 3h12v3h3v3c0 2.5-1.8 4.4-4.2 4.8-.7 1.3-1.9 2.3-3.3 2.7V19h4v2H6.5v-2h4v-2.5c-1.4-.4-2.6-1.4-3.3-2.7C4.8 13.4 3 11.5 3 9V6h3V3zm-1 5v1c0 1.4.9 2.6 2.1 3V8H5zm14 0h-2.1v4c1.2-.4 2.1-1.6 2.1-3V8z"/></svg>';

interface CardNode {
  card: PathCard;
  el: HTMLDivElement;
  img: HTMLImageElement;
  maxEl: HTMLDivElement;
}

export class Menu {
  onStart?: (card: PathCard) => void;
  onClickSfx?: () => void;

  private root: HTMLDivElement;
  private bgCanvas: HTMLCanvasElement;
  private bgCtx: CanvasRenderingContext2D;
  private splashEl: HTMLDivElement;
  private selectEl: HTMLDivElement;
  private stageEl: HTMLDivElement;
  private topBestEl: HTMLSpanElement;
  private nameEl: HTMLSpanElement;
  private dotsEl: HTMLDivElement;
  private hintEl: HTMLDivElement;

  private cards: CardNode[] = [];
  private dots: HTMLDivElement[] = [];

  private mode: 'hidden' | 'splash' | 'select' = 'hidden';
  private activeIdx = 0;
  private scrollPos = 0;
  private targetPos = 0;
  private dragStartX = 0;
  private dragStartPos = 0;
  private dragging = false;
  private dragMoved = false;
  private pointerId = -1;

  private rafId = 0;
  private time = 0;
  private lastTs = 0;
  private splashDone?: () => void;

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'ff-menu-root';

    this.root.innerHTML = `
      <canvas id="ff-bg-canvas"></canvas>

      <div class="ff-splash" id="ff-splash">
        <div class="ff-brand-block">${buildGameLogoSvg(false)}</div>
        <div class="ff-tap-begin">TAP TO BEGIN</div>
      </div>

      <div class="ff-select" id="ff-select">
        <div class="ff-top-row">
          <div class="ff-badge" id="ff-top-best">${TROPHY_SVG}<span>0M</span></div>
          <div class="ff-badge" id="ff-name-badge"><span>HI, RUNNER</span></div>
        </div>

        <div class="ff-menu-header">${buildGameLogoSvg(true)}</div>

        <div class="ff-carousel-stage" id="ff-stage"></div>

        <div class="ff-menu-footer">
          <div class="ff-dots" id="ff-dots"></div>
          <div class="ff-hint" id="ff-hint">TAP CARD TO BEGIN</div>
        </div>
      </div>
    `;

    document.body.appendChild(this.root);

    this.bgCanvas = this.root.querySelector('#ff-bg-canvas') as HTMLCanvasElement;
    this.bgCtx = this.bgCanvas.getContext('2d')!;
    this.splashEl = this.root.querySelector('#ff-splash') as HTMLDivElement;
    this.selectEl = this.root.querySelector('#ff-select') as HTMLDivElement;
    this.stageEl = this.root.querySelector('#ff-stage') as HTMLDivElement;
    this.topBestEl = this.root.querySelector('#ff-top-best span') as HTMLSpanElement;
    this.nameEl = this.root.querySelector('#ff-name-badge span') as HTMLSpanElement;
    this.dotsEl = this.root.querySelector('#ff-dots') as HTMLDivElement;
    this.hintEl = this.root.querySelector('#ff-hint') as HTMLDivElement;

    this.buildCards();
    this.bindEvents();
    this.resizeBg();
    window.addEventListener('resize', () => this.resizeBg());

    void captureRealPathPreviews((id, url) => this.applyPreview(id, url));
  }

  private applyPreview(pathId: string, url: string): void {
    const node = this.cards.find(c => c.card.id === pathId);
    if (!node) return;
    node.img.src = url;
    node.img.classList.add('loaded');
  }

  private buildCards(): void {
    this.stageEl.innerHTML = '';
    this.dotsEl.innerHTML = '';
    this.cards = [];
    this.dots = [];

    ALL_PATHS.forEach((card, idx) => {
      const el = document.createElement('div');
      el.className = 'ff-card';
      el.innerHTML = `
        <img class="ff-card-still" alt="${card.title}" draggable="false" />
        <div class="ff-card-loading"></div>
        <div class="ff-card-scrim"></div>
        <div class="ff-card-max"><span>0</span>M</div>
        <div class="ff-card-name-pill">
          <div class="ff-card-title">${card.title}</div>
          <div class="ff-card-sub">${card.subtitle}</div>
        </div>
        <div class="ff-lock-overlay">
          ${WINGED_LOCK_SVG}
          <div class="ff-lock-label">LOCKED</div>
          <div class="ff-lock-req">REACH <span>${card.unlockDist}M</span></div>
        </div>
      `;

      el.addEventListener('click', () => {
        if (this.dragMoved) return;
        if (idx !== this.activeIdx) {
          this.onClickSfx?.();
          this.goTo(idx);
        } else {
          this.tryLaunchActive();
        }
      });

      const img = el.querySelector('.ff-card-still') as HTMLImageElement;
      const maxEl = el.querySelector('.ff-card-max') as HTMLDivElement;

      const cached = getCachedPreview(card.id);
      if (cached) {
        img.src = cached;
        img.classList.add('loaded');
      }

      this.stageEl.appendChild(el);
      this.cards.push({ card, el, img, maxEl });

      const dot = document.createElement('div');
      dot.className = 'ff-dot';
      this.dotsEl.appendChild(dot);
      this.dots.push(dot);
    });
  }

  private bindEvents(): void {
    this.splashEl.addEventListener('click', () => {
      if (this.mode !== 'splash') return;
      this.onClickSfx?.();
      this.splashDone?.();
    });

    this.root.querySelector('#ff-name-badge')?.addEventListener('click', () => {
      this.onClickSfx?.();
      const entered = (openCreatorProfile(), null as string | null);
      if (entered !== null) {
        const clean = setPlayerName(entered);
        this.nameEl.textContent = `HI, ${clean}`;
      }
    });

    this.stageEl.addEventListener('pointerdown', e => {
      if (this.mode !== 'select') return;
      this.pointerId = e.pointerId;
      this.dragging = true;
      this.dragMoved = false;
      this.dragStartX = e.clientX;
      this.dragStartPos = this.scrollPos;
      try { this.stageEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });

    this.stageEl.addEventListener('pointermove', e => {
      if (!this.dragging || e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.dragStartX;
      if (Math.abs(dx) > 8) this.dragMoved = true;
      const cardSpan = Math.min(285, window.innerWidth * 0.74);
      const raw = this.dragStartPos - dx / cardSpan;
      this.scrollPos = Math.max(-0.24, Math.min(ALL_PATHS.length - 0.76, raw));
      this.targetPos = this.scrollPos;
      this.layoutCards();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging || e.pointerId !== this.pointerId) return;
      this.dragging = false;
      this.pointerId = -1;
      const dx = e.clientX - this.dragStartX;
      let nextIdx = Math.round(this.scrollPos);
      if (Math.abs(dx) > 36 && nextIdx === this.activeIdx) {
        nextIdx = this.activeIdx + (dx < 0 ? 1 : -1);
      }
      nextIdx = Math.max(0, Math.min(ALL_PATHS.length - 1, nextIdx));
      if (nextIdx !== this.activeIdx) this.onClickSfx?.();
      this.goTo(nextIdx);
      setTimeout(() => { this.dragMoved = false; }, 40);
    };

    this.stageEl.addEventListener('pointerup', endDrag);
    this.stageEl.addEventListener('pointercancel', endDrag);

    window.addEventListener('keydown', e => {
      if (this.mode === 'splash' && (e.code === 'Space' || e.code === 'Enter')) {
        this.onClickSfx?.();
        this.splashDone?.();
        return;
      }
      if (this.mode !== 'select') return;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.onClickSfx?.();
        this.goTo(Math.min(ALL_PATHS.length - 1, this.activeIdx + 1));
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.onClickSfx?.();
        this.goTo(Math.max(0, this.activeIdx - 1));
      } else if (e.code === 'Enter' || e.code === 'Space') {
        this.tryLaunchActive();
      }
    });
  }

  private resizeBg(): void {
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.bgCanvas.width = Math.max(1, Math.floor(window.innerWidth * pr));
    this.bgCanvas.height = Math.max(1, Math.floor(window.innerHeight * pr));
  }

  private goTo(idx: number): void {
    this.activeIdx = Math.max(0, Math.min(ALL_PATHS.length - 1, idx));
    this.targetPos = this.activeIdx;
    this.syncFooter();
  }

  private refreshProgress(): void {
    const map = loadBestMap();
    const top = getTopBest();
    this.topBestEl.textContent = `${top}M`;
    this.nameEl.textContent = `HI, ${getPlayerName()}`;

    for (const node of this.cards) {
      const unlocked = isPathUnlocked(node.card);
      const best = Math.floor(Number(map[node.card.id]) || 0);
      node.el.classList.toggle('locked', !unlocked);
      node.maxEl.innerHTML = unlocked
        ? `<span>${best}</span>M`
        : `<span>${node.card.unlockDist}</span>M`;
    }
    this.syncFooter();
  }

  private syncFooter(): void {
    const card = ALL_PATHS[this.activeIdx];
    const unlocked = isPathUnlocked(card);
    this.dots.forEach((d, i) => d.classList.toggle('active', i === this.activeIdx));
    if (unlocked) {
      this.hintEl.textContent = 'TAP CARD TO START';
      this.hintEl.classList.remove('locked');
    } else {
      const need = Math.max(1, card.unlockDist - getTopBest());
      this.hintEl.textContent = `REACH ${card.unlockDist}M (${need}M LEFT)`;
      this.hintEl.classList.add('locked');
    }
  }

  private tryLaunchActive(): void {
    const node = this.cards[this.activeIdx];
    if (!node) return;
    if (!isPathUnlocked(node.card)) {
      node.el.classList.remove('shake');
      void node.el.offsetWidth;
      node.el.classList.add('shake');
      return;
    }
    this.onClickSfx?.();
    this.hide();
    this.onStart?.(node.card);
  }

  splash(done: () => void): void {
    this.splashDone = done;
    this.mode = 'splash';
    this.root.classList.add('show');
    this.splashEl.classList.remove('hidden');
    this.selectEl.classList.remove('show');
    this.startLoop();
  }

  select(show: boolean): void {
    if (!show) {
      this.hide();
      return;
    }
    this.mode = 'select';
    this.root.classList.add('show');
    this.splashEl.classList.add('hidden');
    this.selectEl.classList.add('show');
    this.refreshProgress();
    this.layoutCards();
    this.startLoop();
  }

  hide(): void {
    this.mode = 'hidden';
    this.root.classList.remove('show');
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private layoutCards(): void {
    const spacing = Math.min(282, window.innerWidth * 0.72);
    for (let i = 0; i < this.cards.length; i++) {
      const d = i - this.scrollPos;
      const abs = Math.abs(d);
      const node = this.cards[i];
      if (abs > 2.2) {
        node.el.style.display = 'none';
        continue;
      }
      node.el.style.display = 'block';
      const scale = Math.max(0.80, 1 - abs * 0.14);
      const tx = d * spacing;
      const ty = abs * 12;
      const opacity = Math.max(0.24, 1 - abs * 0.50);
      node.el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      node.el.style.opacity = opacity.toFixed(3);
      node.el.style.zIndex = String(20 - Math.round(abs * 6));
      node.el.classList.toggle('active', abs < 0.45);
    }
  }

  private startLoop(): void {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      if (this.mode === 'hidden') { this.rafId = 0; return; }
      this.rafId = requestAnimationFrame(tick);

      const dt = Math.min(0.05, (now - this.lastTs) / 1000);
      this.lastTs = now;
      this.time += dt;

      if (!this.dragging && this.mode === 'select') {
        const diff = this.targetPos - this.scrollPos;
        if (Math.abs(diff) > 0.0008) {
          this.scrollPos += diff * (1 - Math.exp(-dt * 12));
        } else {
          this.scrollPos = this.targetPos;
        }
        this.layoutCards();
      }

      const climbSteps = this.mode === 'splash' ? 0 : this.scrollPos * 2.0;
      this.drawAscendingStairs(climbSteps);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private drawAscendingStairs(climbSteps: number): void {
    const ctx = this.bgCtx;
    const w = this.bgCanvas.width;
    const h = this.bgCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.54;
    const focal = h * 0.88;

    const STEP_DEPTH = 0.58;
    const STEP_RISE = 0.25;
    const HALF_W = 1.28;
    const WALL_H = 3.6;

    const camY = climbSteps * STEP_RISE + 2.15;
    const camZ = -climbSteps * STEP_DEPTH;
    const pitch = 0.21;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const project = (wx: number, wy: number, wz: number): [number, number, number] | null => {
      const dy = wy - camY;
      const dz = -(wz - camZ);
      const ry = dy * cosP - dz * sinP;
      const rz = dy * sinP + dz * cosP;
      if (rz <= 0.18) return null;
      return [cx + (wx / rz) * focal, cy - (ry / rz) * focal, rz];
    };

    ctx.fillStyle = '#030305';
    ctx.fillRect(0, 0, w, h);

    const farK = climbSteps + 22;
    const farZ = -farK * STEP_DEPTH;
    const farFloorY = farK * STEP_RISE;
    const farTL = project(-HALF_W, farFloorY + WALL_H, farZ);
    const farTR = project(HALF_W, farFloorY + WALL_H, farZ);
    const farBL = project(-HALF_W, farFloorY, farZ);
    const farBR = project(HALF_W, farFloorY, farZ);

    if (farTL && farTR && farBL && farBR) {
      const nearK = climbSteps + 0.5;
      const nearZ = -nearK * STEP_DEPTH;
      const nearY = nearK * STEP_RISE;
      const nTL = project(-HALF_W, nearY + WALL_H, nearZ) ?? [-w * 0.4, -h * 0.4, 0.5];
      const nTR = project(HALF_W, nearY + WALL_H, nearZ) ?? [w * 1.4, -h * 0.4, 0.5];
      const nBL = project(-HALF_W, nearY - 0.5, nearZ) ?? [-w * 0.4, h * 1.4, 0.5];
      const nBR = project(HALF_W, nearY - 0.5, nearZ) ?? [w * 1.4, h * 1.4, 0.5];

      const wgL = ctx.createLinearGradient(0, 0, farBL[0], 0);
      wgL.addColorStop(0, '#14161a');
      wgL.addColorStop(0.7, '#0a0b0e');
      wgL.addColorStop(1, '#040406');
      ctx.fillStyle = wgL;
      ctx.beginPath();
      ctx.moveTo(nTL[0], nTL[1]);
      ctx.lineTo(farTL[0], farTL[1]);
      ctx.lineTo(farBL[0], farBL[1]);
      ctx.lineTo(nBL[0], nBL[1]);
      ctx.closePath();
      ctx.fill();

      const wgR = ctx.createLinearGradient(w, 0, farBR[0], 0);
      wgR.addColorStop(0, '#14161a');
      wgR.addColorStop(0.7, '#0a0b0e');
      wgR.addColorStop(1, '#040406');
      ctx.fillStyle = wgR;
      ctx.beginPath();
      ctx.moveTo(nTR[0], nTR[1]);
      ctx.lineTo(farTR[0], farTR[1]);
      ctx.lineTo(farBR[0], farBR[1]);
      ctx.lineTo(nBR[0], nBR[1]);
      ctx.closePath();
      ctx.fill();

      const pulse = 0.85 + 0.15 * Math.sin(this.time * 1.7);
      const portalCx = (farBL[0] + farBR[0]) * 0.5;
      const portalCy = (farTL[1] + farBL[1]) * 0.5;
      const portalR = Math.max(40, (farBR[0] - farBL[0]) * 1.15);

      const glow = ctx.createRadialGradient(portalCx, portalCy, 2, portalCx, portalCy, portalR);
      glow.addColorStop(0, `rgba(195, 28, 32, ${(0.42 * pulse).toFixed(3)})`);
      glow.addColorStop(0.45, `rgba(120, 16, 20, ${(0.16 * pulse).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(portalCx - portalR, portalCy - portalR, portalR * 2, portalR * 2);

      const dw = (farBR[0] - farBL[0]) * 0.62;
      const dh = (farBL[1] - farTL[1]) * 0.68;
      ctx.strokeStyle = `rgba(175, 28, 34, ${(0.42 * pulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, w * 0.0025);
      ctx.strokeRect(portalCx - dw * 0.5, farBL[1] - dh, dw, dh);
    }

    const baseK = Math.floor(climbSteps);
    for (let k = baseK + 22; k >= baseK; k--) {
      const zFront = -k * STEP_DEPTH;
      const zBack = -(k + 1) * STEP_DEPTH;
      const yBot = k * STEP_RISE;
      const yTop = (k + 1) * STEP_RISE;

      const fBL = project(-HALF_W, yBot, zFront);
      const fBR = project(HALF_W, yBot, zFront);
      const fTL = project(-HALF_W, yTop, zFront);
      const fTR = project(HALF_W, yTop, zFront);
      const bTL = project(-HALF_W, yTop, zBack);
      const bTR = project(HALF_W, yTop, zBack);

      if (!fBL || !fBR || !fTL || !fTR) continue;

      const distSteps = k - climbSteps;
      const depthFade = Math.max(0.08, Math.min(1, 1 - distSteps / 22));
      const topRedGlow = Math.max(0, (distSteps - 11) / 11);

      if (bTL && bTR && bTL[1] < fTL[1]) {
        const tv = Math.round(16 + depthFade * 30);
        const trCol = Math.round(tv + topRedGlow * 28);
        ctx.fillStyle = `rgb(${trCol},${tv},${tv + 2})`;
        ctx.beginPath();
        ctx.moveTo(fTL[0], fTL[1]);
        ctx.lineTo(fTR[0], fTR[1]);
        ctx.lineTo(bTR[0], bTR[1]);
        ctx.lineTo(bTL[0], bTL[1]);
        ctx.closePath();
        ctx.fill();
      }

      const rv = Math.round(8 + depthFade * 16);
      const rrCol = Math.round(rv + topRedGlow * 18);
      ctx.fillStyle = `rgb(${rrCol},${rv},${rv + 2})`;
      ctx.beginPath();
      ctx.moveTo(fTL[0], fTL[1]);
      ctx.lineTo(fTR[0], fTR[1]);
      ctx.lineTo(fBR[0], fBR[1]);
      ctx.lineTo(fBL[0], fBL[1]);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = topRedGlow > 0.35
        ? `rgba(195, 42, 46, ${(0.28 * topRedGlow).toFixed(3)})`
        : `rgba(210, 218, 224, ${(0.18 * depthFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, (1.4 - distSteps * 0.04));
      ctx.beginPath();
      ctx.moveTo(fTL[0], fTL[1]);
      ctx.lineTo(fTR[0], fTR[1]);
      ctx.stroke();
    }

    for (const side of [-1, 1]) {
      const rNear = project(side * (HALF_W - 0.08), (climbSteps + 1.2) * STEP_RISE + 0.92, -(climbSteps + 1.2) * STEP_DEPTH);
      const rFar = project(side * (HALF_W - 0.08), farFloorY + 0.92, farZ);
      if (rNear && rFar) {
        ctx.strokeStyle = 'rgba(84, 88, 94, 0.56)';
        ctx.lineWidth = Math.max(2, w * 0.007);
        ctx.beginPath();
        ctx.moveTo(rNear[0], rNear[1]);
        ctx.lineTo(rFar[0], rFar[1]);
        ctx.stroke();
      }
    }

    const firstLamp = Math.floor(climbSteps / 6) * 6 + 6;
    const flicker = 0.95 + 0.05 * Math.sin(this.time * 17) * Math.sin(this.time * 6.3);
    for (let lk = firstLamp + 12; lk >= firstLamp; lk -= 6) {
      const lp = project(0, lk * STEP_RISE + WALL_H - 0.52, -lk * STEP_DEPTH);
      if (!lp) continue;
      const dist = lk - climbSteps;
      if (dist < 1.2 || dist > 20) continue;
      const scale = Math.max(0.25, Math.min(1.3, 6.5 / lp[2]));
      const alpha = Math.max(0.08, 1 - dist / 20) * flicker;

      const haloR = 72 * scale;
      const cone = ctx.createRadialGradient(lp[0], lp[1], 2, lp[0], lp[1] + haloR * 0.45, haloR * 1.4);
      cone.addColorStop(0, `rgba(235, 238, 232, ${(0.24 * alpha).toFixed(3)})`);
      cone.addColorStop(0.45, `rgba(170, 178, 180, ${(0.07 * alpha).toFixed(3)})`);
      cone.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cone;
      ctx.fillRect(lp[0] - haloR * 1.4, lp[1] - haloR * 0.4, haloR * 2.8, haloR * 2.2);

      const sr = 18 * scale;
      ctx.fillStyle = '#0d0e11';
      ctx.beginPath();
      ctx.arc(lp[0], lp[1], sr, Math.PI, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = `rgba(248, 250, 246, ${(0.92 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(lp[0], lp[1] + sr * 0.12, sr * 0.28, sr * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const topVig = ctx.createLinearGradient(0, 0, 0, h * 0.30);
    topVig.addColorStop(0, 'rgba(0,0,0,0.82)');
    topVig.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topVig;
    ctx.fillRect(0, 0, w, h * 0.30);
  }
}
