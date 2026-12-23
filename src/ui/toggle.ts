const SVG_NS = 'http://www.w3.org/2000/svg';
let uidSeq = 0;

export interface ToggleOpts {
  on?: boolean;
  theme?: 'dark' | 'light';
  width?: number;
  clickable?: boolean;
  onChange?: (on: boolean) => void;
}

const CX = 60, CY = 38, XL = 36, XR = 84, DX = 24;
const R_OUT = 19, R_DOT = 13.4, BULGE = 15.2;

function membranePath(bulgeAmt: number, inset = 0): string {
  const r = R_OUT - inset, d = BULGE * bulgeAmt;
  const yT = CY - r, yB = CY + r, sp = CX - XL;
  const c1 = XL + sp * 0.38, c2 = CX - sp * 0.65, c3 = CX + sp * 0.65, c4 = XR - sp * 0.38;
  return [
    `M ${XL}${yB}`, `A ${r}${r} 0 1 1 ${XL}${yT}`,
    `C ${c1}${yT} ${c2}${yT - d} ${CX}${yT - d}`, `C ${c3}${yT - d} ${c4}${yT} ${XR}${yT}`,
    `A ${r}${r} 0 1 1 ${XR}${yB}`,
    `C ${c4}${yB} ${c3}${yB + d} ${CX}${yB + d}`, `C ${c2}${yB + d} ${c1}${yB} ${XL}${yB}`, 'Z',
  ].join(' ');
}

function orbitPos(angle: number, side: 1 | -1) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const lift = Math.sign(s) * Math.pow(Math.abs(s), 1.85);
  return { x: CX - side * DX * c, y: CY - side * BULGE * lift };
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

export class LiquidToggle {
  readonly root: HTMLButtonElement;
  on: boolean;
  onChange?: (on: boolean) => void;

  private outerFill: SVGPathElement;
  private outerStroke: SVGPathElement;
  private clipPath: SVGPathElement;
  private knob: SVGCircleElement;
  private drops: SVGCircleElement[];

  private angle = 0;
  private vel = 0;
  private target = 0;
  private dragBase = 0;
  private dragging = false;
  private raf = 0;
  private lastTs = 0;

  constructor(opts: ToggleOpts = {}) {
    const id = ++uidSeq;
    this.on = Boolean(opts.on);
    this.onChange = opts.onChange;
    this.angle = this.target = this.on ? Math.PI : 0;

    if (!document.getElementById('ff-liq-toggle-css')) {
      const st = document.createElement('style');
      st.id = 'ff-liq-toggle-css';
      st.textContent = `
        .ff-ltog{display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;}
        .ff-ltog svg{display:block;overflow:visible;}
        .ff-ltog[data-theme="dark"]{--lt-track:#101319;--lt-border:rgba(225,232,238,0.52);--lt-knob:#2a303a;--lt-knob-stroke:rgba(225,232,238,0.46);--lt-liquid:#f3f5f8;}
        .ff-ltog[data-theme="light"]{--lt-track:#c7cdd6;--lt-border:#2c3138;--lt-knob:#c7cdd6;--lt-knob-stroke:#2c3138;--lt-liquid:#ffffff;}
      `;
      document.head.appendChild(st);
    }

    const w = opts.width ?? 74;
    const h = Math.round((w * 76) / 120);

    this.root = document.createElement('button');
    this.root.type = 'button';
    this.root.className = 'ff-ltog';
    this.root.dataset.theme = opts.theme ?? 'dark';

    const svg = el('svg', { width: w, height: h, viewBox: '0 0 120 76' });
    const defs = el('defs', {});
    const filt = el('filter', { id: `ff-goo-${id}`, filterUnits: 'userSpaceOnUse', x: 0, y: 0, width: 120, height: 76 }); filt.append( el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 3.4, result: 'b' }), el('feColorMatrix', { in: 'b', mode: 'matrix', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 21 -8.5', result: 'g' }), ); const clip = el('clipPath', { id: `ff-clip-${id}` });
    this.clipPath = el('path', { d: membranePath(0, 1.4) });
    clip.appendChild(this.clipPath);
    defs.append(filt, clip);

    this.outerFill = el('path', { fill: 'var(--lt-track)' });
    const inner = el('g', { 'clip-path': `url(#ff-clip-${id})` }); const liq = el('g', { filter: `url(#ff-goo-${id})` });
    this.drops = [13.4, 11.6, 9.4, 6.8].map(r => {
      const c = el('circle', { cx: XR, cy: CY, r, fill: 'var(--lt-liquid)' });
      liq.appendChild(c);
      return c;
    });
    this.knob = el('circle', { cx: XL, cy: CY, r: R_DOT, fill: 'var(--lt-knob)', stroke: 'var(--lt-knob-stroke)', 'stroke-width': 2.2 });
    this.outerStroke = el('path', { fill: 'none', stroke: 'var(--lt-border)', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });

    inner.append(liq, this.knob);
    svg.append(defs, this.outerFill, inner, this.outerStroke);
    this.root.appendChild(svg);

    if (opts.clickable !== false) {
      this.root.addEventListener('click', e => { e.stopPropagation(); this.toggle(); });
    }
    this.render(this.angle, 0);
  }

  toggle() { this.step(1); }

  step(deltaSteps: number) {
    if (!deltaSteps) return;
    this.dragging = false;
    this.on = !this.on;
    this.target += deltaSteps * Math.PI;
    this.onChange?.(this.on);
    this.wake();
  }

  beginDrag() {
    this.dragging = true;
    this.dragBase = this.target;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  drag(offsetRad: number) {
    if (!this.dragging) return;
    const prev = this.angle;
    this.angle = this.dragBase + offsetRad;
    const v = Math.max(-5, Math.min(5, (this.angle - prev) * 24));
    this.vel += (v - this.vel) * 0.35;
    this.render(this.angle, this.vel);
  }

  endDrag() {
    if (!this.dragging) return;
    this.dragging = false;
    this.wake();
  }

  private wake() {
    if (this.raf || this.dragging) return;
    this.lastTs = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.dragging) { this.raf = 0; return; }
    const dt = Math.min((now - this.lastTs) / 1000, 0.04);
    this.lastTs = now;

    // Slow, viscous, critically-damped liquid spring (~0.9s silky glide)
    const k = 28, c = 10.2;
    for (let i = 0; i < 4; i++) {
      const h = dt * 0.25;
      this.vel += (k * (this.target - this.angle) - c * this.vel) * h;
      this.angle += this.vel * h;
    }

    this.render(this.angle, this.vel);

    if (Math.abs(this.target - this.angle) < 0.0015 && Math.abs(this.vel) < 0.006) {
      this.angle = this.target;
      this.vel = 0;
      this.render(this.angle, 0);
      this.raf = 0;
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private render(a: number, vel: number) {
    const bulge = Math.pow(Math.abs(Math.sin(a)), 1.08);
    const dOut = membranePath(bulge, 0);
    this.outerFill.setAttribute('d', dOut);
    this.outerStroke.setAttribute('d', dOut);
    this.clipPath.setAttribute('d', membranePath(bulge, 1.3));

    const kp = orbitPos(a, 1);
    this.knob.setAttribute('cx', kp.x.toFixed(2));
    this.knob.setAttribute('cy', kp.y.toFixed(2));

    const flow = Math.min(1, Math.abs(vel) / 3.1);
    const dir = vel >= 0 ? 1 : -1;
    const lags = [0.0, 0.25, 0.50, 0.74];
    const baseR = [R_DOT, 11.6, 9.4, 6.8];
    for (let i = 0; i < this.drops.length; i++) {
      const lp = orbitPos(a - dir * lags[i] * flow, -1);
      const r = i === 0 ? R_DOT - flow * 0.85 : baseR[i] * (0.48 + 0.52 * flow);
      this.drops[i].setAttribute('cx', lp.x.toFixed(2));
      this.drops[i].setAttribute('cy', lp.y.toFixed(2));
      this.drops[i].setAttribute('r', r.toFixed(2));
    }
  }

  dispose() { cancelAnimationFrame(this.raf); this.root.remove(); }
}
