import type { App } from '../core/app';
import { Run } from '../core/run';
import type { PathCard, PathWorld } from '../core/types';

const PW = 260;
const PH = 390;

const CARD_BY_TITLE: Record<string, PathCard> = {
  'SUMMER ALPS':  { id: 'wild-alpine',        family: 'wild',   variant: 'alpine',       biomeIdx: 0, title: 'SUMMER ALPS',  subtitle: '', accent: '#6ec498', unlockDist: 0 },
  'SHINKAI DUSK': { id: 'wild-golden',        family: 'wild',   variant: 'golden',       biomeIdx: 1, title: 'SHINKAI DUSK', subtitle: '', accent: '#f0b878', unlockDist: 150 },
  'MISTY CEDAR':  { id: 'wild-snow',          family: 'wild',   variant: 'snow',         biomeIdx: 2, title: 'MISTY CEDAR',  subtitle: '', accent: '#a8d0ea', unlockDist: 250 },
  'NIGHT CITY':   { id: 'street-twilight',    family: 'street', variant: 'twilight',                  title: 'NIGHT CITY',   subtitle: '', accent: '#82b4dc', unlockDist: 350 },
  'OLD SITE':     { id: 'stair-construction', family: 'stair',  variant: 'construction',              title: 'OLD SITE',     subtitle: '', accent: '#d8be8e', unlockDist: 450 },
  'DEAD SUBWAY':  { id: 'stair-subway',       family: 'stair',  variant: 'subway',                    title: 'DEAD SUBWAY',  subtitle: '', accent: '#8cd4c4', unlockDist: 600 },
  'COLD SLAB':    { id: 'stair-concrete',     family: 'stair',  variant: 'concrete',                  title: 'COLD SLAB',    subtitle: '', accent: '#b4e4d2', unlockDist: 750 },
  'OLD PLASTER':  { id: 'stair-plaster',      family: 'stair',  variant: 'plaster',                   title: 'OLD PLASTER',  subtitle: '', accent: '#e8c488', unlockDist: 900 },
  'DARK BRICK':   { id: 'stair-brick',        family: 'stair',  variant: 'brick',                     title: 'DARK BRICK',   subtitle: '', accent: '#df8c62', unlockDist: 1050 },
  'DARK ASYLUM':  { id: 'stair-asylum',       family: 'stair',  variant: 'asylum',                    title: 'DARK ASYLUM',  subtitle: '', accent: '#78d8c8', unlockDist: 1200 },
};

interface Slot {
  el: HTMLElement;
  card: PathCard;
  img: HTMLImageElement;
}

const stillCache = new Map<string, string>();

export class LivePreview {
  private running = false;
  private timer = 0;
  private slots: Slot[] = [];

  constructor(
    private app: App,
    private makeWorld: (card: PathCard, run: Run) => PathWorld,
  ) {
    if (!document.getElementById('ff-still-css')) {
      const st = document.createElement('style');
      st.id = 'ff-still-css';
      st.textContent =
        `.ff-still-img{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover;pointer-events:none;border-radius:inherit;opacity:0;transition:opacity .28s ease}` +
        `.ff-still-img.on{opacity:1}.ff-card.locked .ff-still-img{filter:brightness(.42) saturate(.45)}`;
      document.head.appendChild(st);
    }
  }

  private scan() {
    if (this.slots.length) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.ff-card'));
    for (const el of els) {
      const title = el.querySelector('.ff-card-title')?.textContent?.trim().toUpperCase() ?? '';
      const card = CARD_BY_TITLE[title];
      if (!card) continue;
      let img = el.querySelector<HTMLImageElement>('.ff-still-img');
      if (!img) {
        img = document.createElement('img');
        img.className = 'ff-still-img';
        img.alt = card.title;
        img.draggable = false;
        const scrim = el.querySelector('.ff-card-scrim');
        if (scrim) el.insertBefore(img, scrim); else el.prepend(img);
      }
      const cached = stillCache.get(card.id);
      if (cached) this.apply(el, img, cached);
      this.slots.push({ el, card, img });
    }
  }

  private apply(el: HTMLElement, img: HTMLImageElement, url: string) {
    if (img.src !== url) img.src = url;
    img.classList.add('on');
    const ld = el.querySelector<HTMLElement>('.ff-card-loading');
    if (ld) ld.style.opacity = '0';
  }

  private nextUncaptured(): Slot | null {
    // Capture the active card first, then radiate outward so visible cards paint immediately
    let active = this.slots.findIndex(s => s.el.classList.contains('active'));
    if (active < 0) active = 0;
    for (let d = 0; d < this.slots.length; d++) {
      for (const idx of d === 0 ? [active] : [active + d, active - d]) {
        const s = this.slots[idx];
        if (s && !stillCache.has(s.card.id)) return s;
      }
    }
    return null;
  }

  private captureOne(slot: Slot) {
    const w = this.makeWorld(slot.card, new Run());
    w.init(slot.card);

    this.app.gl.toneMappingExposure = slot.card.family === 'stair' ? 1.26 : 1.02;
    this.app.gl.setPixelRatio(1);
    this.app.gl.setSize(PW, PH, false);
    this.app.post.setSize(PW, PH);
    w.cam.aspect = PW / PH;
    w.cam.updateProjectionMatrix();
    w.resize?.(PW, PH, 1);

    // raw = 0.8 snaps street lights & atmosphere to full brightness on frame 1
    w.step(0, 0.8, 0.8);
    this.app.post.render(w.scene, w.cam, w.post, 0.8);

    const scratch = document.createElement('canvas');
    scratch.width = PW; scratch.height = PH;
    scratch.getContext('2d')?.drawImage(this.app.gl.domElement, 0, 0, PW, PH);
    const url = scratch.toDataURL('image/jpeg', 0.82);
    scratch.width = scratch.height = 0;

    // Immediately free all 3D geometry, shaders & buffers for this preview
    w.dispose();

    stillCache.set(slot.card.id, url);
    this.apply(slot.el, slot.img, url);
  }

  private pump = () => {
    if (!this.running) return;
    this.scan();
    const slot = this.nextUncaptured();
    if (!slot) {
      this.running = false;
      dispatchEvent(new Event('resize'));
      return;
    }
    this.captureOne(slot);
    this.timer = window.setTimeout(this.pump, 45);
  };

  start() {
    this.scan();
    if (this.running || !this.nextUncaptured()) return;
    this.running = true;
    this.timer = window.setTimeout(this.pump, 40);
  }

  stop() {
    this.running = false;
    window.clearTimeout(this.timer);
    dispatchEvent(new Event('resize'));
  }
}
