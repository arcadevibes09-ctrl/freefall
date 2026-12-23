import { buildPlayBtnHtml } from './playIcon';
import { openCreatorProfile } from './creator';
import { buildGameLogoSvg } from './logo';
import { ALL_PATHS, isUnlocked } from '../paths/catalog';
import { loadBests, topBest } from '../core/run';
import type { PathCard } from '../core/types';

const LOCK_SVG = `<svg class="ff-wing-lock" viewBox="0 0 180 140"><defs><linearGradient id="gG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff099"/><stop offset="45%" stop-color="#f5c22c"/><stop offset="100%" stop-color="#b86b08"/></linearGradient></defs><path d="M90 12 L134 32 L134 86 L90 124 L46 86 L46 32 Z" fill="url(#gG)" stroke="#ffdf70" stroke-width="2"/><path d="M68 60 V42 C68 27 112 27 112 42 V60" fill="none" stroke="url(#gG)" stroke-width="11" stroke-linecap="round"/><rect x="54" y="54" width="72" height="54" rx="10" fill="url(#gG)" stroke="#ffe98a" stroke-width="1.8"/><circle cx="90" cy="75" r="7.5" fill="#7c3608"/><path d="M86 78 L83 96 H97 L94 78 Z" fill="#7c3608"/></svg>`;
const TROPHY_SVG = '<svg viewBox="0 0 24 24"><path d="M6 3h12v3h3v3c0 2.5-1.8 4.4-4.2 4.8-.7 1.3-1.9 2.3-3.3 2.7V19h4v2H6.5v-2h4v-2.5c-1.4-.4-2.6-1.4-3.3-2.7C4.8 13.4 3 11.5 3 9V6h3V3z"/></svg>';

interface Node { card: PathCard; el: HTMLDivElement; maxEl: HTMLDivElement; }

export class Menu {
  onStart?: (card: PathCard) => void;
  onClick?: () => void;

  private root: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private splashEl: HTMLDivElement;
  private selectEl: HTMLDivElement;
  private stageEl: HTMLDivElement;
  private topEl: HTMLSpanElement;
  private hintEl: HTMLDivElement;
  private dots: HTMLDivElement[] = [];
  private nodes: Node[] = [];
  private mode: 'hidden' | 'splash' | 'select' = 'hidden';
  private idx = 0;
  private pos = 0;
  private tgt = 0;
  private drag = false;
  private moved = false;
  private dx0 = 0;
  private p0 = 0;
  private pid = -1;
  private raf = 0;
  private t = 0;
  private last = 0;
  private splashDone?: () => void;

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'ff-menu-root';
    this.root.innerHTML = `
      <canvas id="ff-bg-canvas"></canvas>
      <div class="ff-splash" id="m-sp">
        <div class="ff-brand-block">${buildGameLogoSvg(false)}</div>
        ${buildPlayBtnHtml()}
      </div>
      <div class="ff-select" id="m-sel">
        <div class="ff-top-row">
          <div class="ff-badge">${TROPHY_SVG}<span id="m-top">0M</span></div>
          <div class="ff-badge" id="m-prof"><span>CREATOR</span></div>
        </div>
        <div class="ff-menu-header">${buildGameLogoSvg(true)}</div>
        <div class="ff-carousel-stage" id="m-st"></div>
        <div class="ff-menu-footer"><div class="ff-dots" id="m-dots"></div><div class="ff-hint" id="m-hint"></div></div>
      </div>`;
    document.body.appendChild(this.root);

    const q = <T extends Element>(s: string) => this.root.querySelector<T>(s)!;
    this.cv = q('#ff-bg-canvas'); this.ctx = this.cv.getContext('2d')!;
    this.splashEl = q('#m-sp'); this.selectEl = q('#m-sel'); this.stageEl = q('#m-st');
    this.topEl = q('#m-top'); this.hintEl = q('#m-hint');

    const dotsEl = q('#m-dots');
    const base = import.meta.env.BASE_URL;
    ALL_PATHS.forEach((card, i) => {
      const el = document.createElement('div');
      el.className = 'ff-card';
      el.innerHTML = `
        <img class="ff-card-still" alt="${card.title}" draggable="false" />
        <div class="ff-card-loading" style="background:linear-gradient(155deg,${card.accent}38 0%,#10151c 48%,#06080b 100%)"></div>
        <div class="ff-card-scrim"></div>
        <div class="ff-card-max"><span>0</span>M</div>
        <div class="ff-card-name-pill"><div class="ff-card-title">${card.title}</div><div class="ff-card-sub">${card.subtitle}</div></div>
        <div class="ff-lock-overlay">${LOCK_SVG}<div class="ff-lock-label">LOCKED</div><div class="ff-lock-req">REACH <span>${card.unlockDist}M</span></div></div>`;
      const img = el.querySelector<HTMLImageElement>('img')!;
      img.onload = () => img.classList.add('loaded');
      img.onerror = () => img.remove();
      img.src = `${base}previews/${card.id}.webp`;
      el.addEventListener('click', () => {
        if (this.moved) return;
        if (i !== this.idx) { this.onClick?.(); this.go(i); } else this.launch();
      });
      this.stageEl.appendChild(el);
      this.nodes.push({ card, el, maxEl: el.querySelector('.ff-card-max')! });
      const d = document.createElement('div'); d.className = 'ff-dot';
      dotsEl.appendChild(d); this.dots.push(d);
    });

    this.splashEl.addEventListener('click', () => { if (this.mode === 'splash') { this.onClick?.(); this.splashDone?.(); } });
    q('#m-prof').addEventListener('click', () => { this.onClick?.(); openCreatorProfile(); });

    this.stageEl.addEventListener('pointerdown', e => {
      if (this.mode !== 'select') return;
      this.pid = e.pointerId; this.drag = true; this.moved = false; this.dx0 = e.clientX; this.p0 = this.pos;
      try { this.stageEl.setPointerCapture(e.pointerId); } catch {}
    });
    this.stageEl.addEventListener('pointermove', e => {
      if (!this.drag || e.pointerId !== this.pid) return;
      const dx = e.clientX - this.dx0;
      if (Math.abs(dx) > 8) this.moved = true;
      this.pos = this.tgt = Math.max(-0.24, Math.min(ALL_PATHS.length - 0.76, this.p0 - dx / Math.min(285, innerWidth * 0.74)));
      this.layout();
    });
    const end = (e: PointerEvent) => {
      if (!this.drag || e.pointerId !== this.pid) return;
      this.drag = false; this.pid = -1;
      const dx = e.clientX - this.dx0;
      let next = Math.round(this.pos);
      if (Math.abs(dx) > 36 && next === this.idx) next += dx < 0 ? 1 : -1;
      next = Math.max(0, Math.min(ALL_PATHS.length - 1, next));
      if (next !== this.idx) this.onClick?.();
      this.go(next);
      setTimeout(() => { this.moved = false; }, 40);
    };
    this.stageEl.addEventListener('pointerup', end);
    this.stageEl.addEventListener('pointercancel', end);
    addEventListener('resize', () => this.resize());
    addEventListener('keydown', e => {
      if (this.mode === 'splash' && (e.code === 'Space' || e.code === 'Enter')) { this.onClick?.(); this.splashDone?.(); return; }
      if (this.mode !== 'select') return;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { this.onClick?.(); this.go(Math.min(ALL_PATHS.length - 1, this.idx + 1)); }
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { this.onClick?.(); this.go(Math.max(0, this.idx - 1)); }
      else if (e.code === 'Enter' || e.code === 'Space') this.launch();
    });
    this.resize();
  }

  private resize() {
    const pr = Math.min(devicePixelRatio || 1, 1.5);
    this.cv.width = Math.max(1, (innerWidth * pr) | 0);
    this.cv.height = Math.max(1, (innerHeight * pr) | 0);
  }

  private go(i: number) {
    this.idx = Math.max(0, Math.min(ALL_PATHS.length - 1, i));
    this.tgt = this.idx;
    this.syncFooter();
  }

  private syncFooter() {
    const c = ALL_PATHS[this.idx];
    const ok = isUnlocked(c);
    this.dots.forEach((d, i) => d.classList.toggle('active', i === this.idx));
    this.hintEl.textContent = ok ? '' : `REACH ${c.unlockDist}M (${Math.max(1, c.unlockDist - topBest())}M LEFT)`;
    this.hintEl.classList.toggle('locked', !ok);
  }

  private launch() {
    const n = this.nodes[this.idx];
    if (!n) return;
    if (!isUnlocked(n.card)) {
      n.el.classList.remove('shake'); void n.el.offsetWidth; n.el.classList.add('shake'); return;
    }
    this.onClick?.();
    this.onStart?.(n.card);
  }

  splash(done: () => void) {
    this.splashDone = done; this.mode = 'splash';
    this.root.classList.add('show'); this.splashEl.classList.remove('hidden'); this.selectEl.classList.remove('show');
    this.start();
  }

  select() {
    this.mode = 'select';
    this.root.classList.add('show'); this.splashEl.classList.add('hidden'); this.selectEl.classList.add('show');
    const map = loadBests();
    this.topEl.textContent = `${topBest()}M`;
    for (const n of this.nodes) {
      const ok = isUnlocked(n.card);
      n.el.classList.toggle('locked', !ok);
      n.maxEl.innerHTML = ok ? `<span>${Math.floor(Number(map[n.card.id]) || 0)}</span>M` : `<span>${n.card.unlockDist}</span>M`;
    }
    this.syncFooter(); this.layout(); this.start();
  }

  hide() { this.mode = 'hidden'; this.root.classList.remove('show'); cancelAnimationFrame(this.raf); this.raf = 0; }

  private layout() {
    const sp = Math.min(282, innerWidth * 0.72);
    for (let i = 0; i < this.nodes.length; i++) {
      const d = i - this.pos, a = Math.abs(d), el = this.nodes[i].el;
      if (a > 2.2) { el.style.display = 'none'; continue; }
      el.style.display = 'block';
      el.style.transform = `translate3d(${(d * sp).toFixed(1)}px,${(a * 12).toFixed(1)}px,0) scale(${Math.max(0.8, 1 - a * 0.14).toFixed(3)})`;
      el.style.opacity = Math.max(0.24, 1 - a * 0.5).toFixed(3);
      el.style.zIndex = String(20 - Math.round(a * 6));
      el.classList.toggle('active', a < 0.45);
    }
  }

  private start() {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number) => {
      if (this.mode === 'hidden') { this.raf = 0; return; }
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now; this.t += dt;
      if (!this.drag && this.mode === 'select') {
        const diff = this.tgt - this.pos;
        this.pos = Math.abs(diff) > 0.0008 ? this.pos + diff * (1 - Math.exp(-dt * 12)) : this.tgt;
        this.layout();
      }
      this.drawBg(this.mode === 'splash' ? 0 : this.pos * 2);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private drawBg(climb: number) {
    const ctx = this.ctx, w = this.cv.width, h = this.cv.height;
    const cx = w * 0.5, cy = h * 0.54, focal = h * 0.88;
    const SD = 0.58, SR = 0.25, HW = 1.28, WH = 3.6;
    const camY = climb * SR + 2.15, camZ = -climb * SD, cp = Math.cos(0.21), sp = Math.sin(0.21);
    const proj = (x: number, y: number, z: number): [number, number] | null => {
      const dy = y - camY, dz = -(z - camZ), ry = dy * cp - dz * sp, rz = dy * sp + dz * cp;
      return rz <= 0.18 ? null : [cx + (x / rz) * focal, cy - (ry / rz) * focal];
    };
    ctx.fillStyle = '#030305'; ctx.fillRect(0, 0, w, h);
    const fk = climb + 22, fz = -fk * SD, fy = fk * SR;
    const fBL = proj(-HW, fy, fz), fBR = proj(HW, fy, fz), fTL = proj(-HW, fy + WH, fz);
    if (fBL && fBR && fTL) {
      const p = 0.85 + 0.15 * Math.sin(this.t * 1.7);
      const px = (fBL[0] + fBR[0]) * 0.5, py = (fTL[1] + fBL[1]) * 0.5, r = Math.max(40, (fBR[0] - fBL[0]) * 1.15);
      const g = ctx.createRadialGradient(px, py, 2, px, py, r);
      g.addColorStop(0, `rgba(195,28,32,${(0.42 * p).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }
    const b0 = Math.floor(climb);
    for (let k = b0 + 22; k >= b0; k--) {
      const a = proj(-HW, k * SR, -k * SD), b = proj(HW, k * SR, -k * SD);
      const c = proj(-HW, (k + 1) * SR, -k * SD), d = proj(HW, (k + 1) * SR, -k * SD);
      if (!a || !b || !c || !d) continue;
      const fd = Math.max(0.08, Math.min(1, 1 - (k - climb) / 22));
      const v = Math.round(10 + fd * 24);
      ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(a[0], a[1]); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(210,218,224,${(0.18 * fd).toFixed(3)})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
    }
  }
}
