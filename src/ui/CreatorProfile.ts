interface AtlasFrame { x: number; width: number; }
interface AtlasRow { row: number; y: number; height: number; frames: AtlasFrame[]; }
interface SpriteAtlas { sheetWidth: number; sheetHeight: number; rows: AtlasRow[]; }

const BASE = import.meta.env.BASE_URL;
const PROFILE = {
  stack: 'FREEFALL RUNNER',
  name: 'Omkar Rathod',
  badge: 'CREATOR',
  email: 'Arcanelies09@gmail.com',
  note: 'So this is my first game i hope u like it.',
};

const CSS = `
.cp-wrap {
  position: fixed; inset: 0; z-index: 9999;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: calc(env(safe-area-inset-top, 0px) + 22px) 22px calc(env(safe-area-inset-bottom, 0px) + 22px);
  background: rgba(0, 0, 0, 0.90);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  opacity: 0; pointer-events: none; transition: opacity 0.24s ease;
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif;
}
.cp-wrap.open { opacity: 1; pointer-events: auto; }
.cp-stack {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 22px);
  left: 22px;
  font: 600 11px/1 ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: 3px; color: rgba(255, 255, 255, 0.34);
}
.cp-card {
  width: min(360px, 100%);
  min-height: 360px;
  border-radius: 32px;
  background: linear-gradient(180deg, #090a0d 0%, #050507 100%);
  border: 1px solid rgba(255, 255, 255, 0.10);
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  padding: 22px;
  display: flex; flex-direction: column; justify-content: space-between;
  transform: translateY(14px) scale(0.96);
  transition: transform 0.26s cubic-bezier(0.2, 0.85, 0.25, 1);
}
.cp-wrap.open .cp-card { transform: translateY(0) scale(1); }
.cp-head { display: flex; align-items: center; gap: 14px; }
.cp-avatar {
  width: 52px; height: 52px; flex-shrink: 0;
  border-radius: 15px; background: #101218;
  border: 1px solid rgba(255, 255, 255, 0.11);
  display: flex; align-items: center; justify-content: center;
  overflow: hidden; cursor: pointer;
  box-shadow: inset 0 0 12px rgba(0, 0, 0, 0.65);
}
.cp-avatar canvas { width: 44px; height: 44px; display: block; image-rendering: pixelated; }
.cp-name {
  flex: 1; min-width: 0;
  font-size: 20px; font-weight: 700; letter-spacing: -0.2px;
  color: #f4f4f2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cp-badge {
  flex-shrink: 0; padding: 6px 12px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.11);
  background: rgba(255, 255, 255, 0.03);
  font: 600 9px/1 ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: 2.2px; color: rgba(255, 255, 255, 0.50);
}
.cp-inset {
  margin-top: 96px; border-radius: 20px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.08);
  padding: 18px 18px 20px;
  display: flex; flex-direction: column; gap: 14px;
}
.cp-mail {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  text-decoration: none; color: rgba(255, 255, 255, 0.54);
  font-size: 13px; letter-spacing: 0.2px;
}
.cp-mail:active { color: #fff; }
.cp-arrow { font-size: 14px; color: rgba(255, 255, 255, 0.36); }
.cp-note { font-size: 14px; font-weight: 500; color: rgba(255, 255, 255, 0.86); }
`;

let openFn: (() => void) | null = null;
let sfxCb: (() => void) | undefined;

export function installCreatorProfile(onTapSfx?: () => void): void {
  if (onTapSfx) sfxCb = onTapSfx;
  if (openFn) return;

  const style = document.createElement('style');
  style.id = 'cp-style';
  style.textContent = CSS;
  document.head.appendChild(style);

  const wrap = document.createElement('div');
  wrap.className = 'cp-wrap';
  wrap.innerHTML =
    `<div class="cp-stack">${PROFILE.stack}</div>` +
    `<div class="cp-card" role="dialog" aria-label="Creator profile">` +
      `<div class="cp-head">` +
        `<div class="cp-avatar" id="cp-cat" title="Tap to switch animation"><canvas width="88" height="88"></canvas></div>` +
        `<div class="cp-name">${PROFILE.name}</div>` +
        `<div class="cp-badge">${PROFILE.badge}</div>` +
      `</div>` +
      `<div class="cp-inset">` +
        `<a class="cp-mail" href="mailto:${PROFILE.email}">` +
          `<span>${PROFILE.email}</span><span class="cp-arrow">&#8599;</span>` +
        `</a>` +
        `<div class="cp-note">${PROFILE.note}</div>` +
      `</div>` +
    `</div>`;
  document.body.appendChild(wrap);

  const card = wrap.querySelector('.cp-card') as HTMLElement;
  const catBtn = wrap.querySelector('#cp-cat') as HTMLElement;
  const canvas = catBtn.querySelector('canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;

  let atlas: SpriteAtlas | null = null;
  let sheet: HTMLImageElement | null = null;
  let sheetReady = false;
  let assetsStarted = false;

  let isOpen = false;
  let rafId = 0;
  let rowIdx = 0;
  let frameIdx = 0;
  let lastFrameMs = 0;
  let cyclesOnRow = 0;

  const loadAssets = () => {
    if (assetsStarted) return;
    assetsStarted = true;
    void fetch(`${BASE}sprites/cat-atlas.json`)
      .then(r => (r.ok ? r.json() : null))
      .then((data: SpriteAtlas | null) => {
        if (data && Array.isArray(data.rows) && data.rows.length) atlas = data;
      })
      .catch(() => {});

    const img = new Image();
    img.onload = () => { sheetReady = true; };
    img.src = `${BASE}sprites/spritesheet.webp`;
    sheet = img;
  };

  const drawFrame = (now: number) => {
    if (!isOpen) return;
    rafId = requestAnimationFrame(drawFrame);
    if (!sheetReady || !sheet || !atlas) return;
    if (now - lastFrameMs < 115) return;
    lastFrameMs = now;

    const row = atlas.rows[rowIdx % atlas.rows.length];
    if (!row || !row.frames.length) return;
    const f = row.frames[frameIdx % row.frames.length];

    const cw = canvas.width, ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = false;

    const scale = Math.min((cw - 6) / f.width, (ch - 6) / row.height);
    const dw = Math.round(f.width * scale);
    const dh = Math.round(row.height * scale);
    ctx.drawImage(sheet, f.x, row.y, f.width, row.height, Math.round((cw - dw) * 0.5), Math.round((ch - dh) * 0.5), dw, dh);

    frameIdx++;
    if (frameIdx >= row.frames.length) {
      frameIdx = 0;
      cyclesOnRow++;
      if (cyclesOnRow >= 2) {
        cyclesOnRow = 0;
        rowIdx = (rowIdx + 1) % atlas.rows.length;
      }
    }
  };

  const open = () => {
    loadAssets();
    sfxCb?.();
    if (isOpen) return;
    isOpen = true;
    lastFrameMs = 0;
    wrap.classList.add('open');
    rafId = requestAnimationFrame(drawFrame);
  };

  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    wrap.classList.remove('open');
    cancelAnimationFrame(rafId);
  };

  catBtn.addEventListener('click', e => {
    e.stopPropagation();
    sfxCb?.();
    if (atlas) {
      rowIdx = (rowIdx + 1) % atlas.rows.length;
      frameIdx = 0;
      cyclesOnRow = 0;
      lastFrameMs = 0;
    }
  });

  card.addEventListener('click', e => e.stopPropagation());
  wrap.addEventListener('click', () => { sfxCb?.(); close(); });
  window.addEventListener('keydown', e => { if (e.code === 'Escape' && isOpen) close(); });

  openFn = open;
}

export function openCreatorProfile(): void {
  if (!openFn) installCreatorProfile();
  openFn?.();
}
