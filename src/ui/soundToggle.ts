import type { SoundManager } from '../core/sfx';
import { LiquidToggle } from './toggle';

const SPK_ON =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7"/><path d="M18.8 5.8a9 9 0 010 12.4"/></svg>';
const SPK_OFF =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>';

export function installSoundToggles(sfx: SoundManager, onTap?: () => void) {
  if (!document.getElementById('ff-stog-css')) {
    const st = document.createElement('style');
    st.id = 'ff-stog-css';
    st.textContent = `
      .ff-play-btn{
        width:76px;height:76px;padding:0;border:0;border-radius:50%;cursor:pointer;background:none;
        box-shadow:0 16px 38px rgba(0,0,0,0.90),0 0 22px rgba(239,71,73,0.16);
        display:flex;align-items:center;justify-content:center;
        animation:ffPlayBreath 2.8s ease-in-out infinite;
        transition:transform .16s ease;
      }
      .ff-play-btn:active{transform:scale(0.92);}
      @keyframes ffPlayBreath{
        0%,100%{box-shadow:0 16px 38px rgba(0,0,0,0.90),0 0 14px rgba(239,71,73,0.12);}
        50%{box-shadow:0 16px 38px rgba(0,0,0,0.90),0 0 26px rgba(239,71,73,0.26);}
      }
      .ff-hint:not(.locked){display:none !important;}
      .ff-dots, #ff-dots{display:none !important;}
      .ff-sound-btn{
        width:34px;height:32px;padding:0;border-radius:999px;
        background:rgba(10,12,15,0.72);border:1px solid rgba(255,255,255,0.16);
        backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
        display:inline-flex;align-items:center;justify-content:center;
        color:#dfe2e0;cursor:pointer;transition:transform .12s ease,opacity .18s ease;
      }
      .ff-sound-btn:active{transform:scale(0.90);}
      .ff-sound-btn.muted{color:rgba(220,224,228,0.44);border-color:rgba(255,255,255,0.10);}
      .ff-carousel-tog{display:flex;align-items:center;justify-content:center;padding:2px 0;min-height:48px;}
    `;
    document.head.appendChild(st);
  }

  // 1. Simple tap-to-mute speaker icon in Menu top bar
  const topRow = document.querySelector<HTMLElement>('.ff-top-row');
  const pauseSoundBtn = document.querySelector<HTMLElement>('#hud-pause-sound');
  if (pauseSoundBtn) pauseSoundBtn.style.display = '';

  let topSoundBtn = topRow?.querySelector<HTMLButtonElement>('.ff-sound-btn') ?? null;
  const syncSoundUi = () => {
    if (topSoundBtn) {
      topSoundBtn.innerHTML = sfx.enabled ? SPK_ON : SPK_OFF;
      topSoundBtn.classList.toggle('muted', !sfx.enabled);
    }
    if (pauseSoundBtn) pauseSoundBtn.textContent = sfx.enabled ? 'SOUND: ON' : 'SOUND: OFF';
  };

  if (topRow && !topSoundBtn) {
    topSoundBtn = document.createElement('button');
    topSoundBtn.type = 'button';
    topSoundBtn.className = 'ff-sound-btn';
    topSoundBtn.setAttribute('aria-label', 'Toggle sound');
    topSoundBtn.addEventListener('click', e => {
      e.stopPropagation();
      sfx.setEnabled(!sfx.enabled);
      syncSoundUi();
      if (sfx.enabled) onTap?.();
    });
    topRow.appendChild(topSoundBtn);
    pauseSoundBtn?.addEventListener('click', () => setTimeout(syncSoundUi, 0));
    syncSoundUi();
  }

  // 2. Replace the bottom dots bar (.ff-dots / #ff-dots) with a single slow Liquid Toggle
  const dotsEl = document.querySelector<HTMLElement>('.ff-dots, #ff-dots');
  const host = dotsEl?.parentElement ?? document.querySelector<HTMLElement>('.ff-menu-footer');
  const stageEl = document.querySelector<HTMLElement>('.ff-carousel-stage, #ff-stage');
  if (!host || !dotsEl || host.querySelector('.ff-carousel-tog')) return;

  const wrap = document.createElement('div');
  wrap.className = 'ff-carousel-tog';
  const tog = new LiquidToggle({ theme: 'dark', width: 76, clickable: false });
  wrap.appendChild(tog.root);
  host.insertBefore(wrap, dotsEl);

  const getActiveDot = () => {
    const kids = Array.from(dotsEl.children);
    const i = kids.findIndex(k => k.classList.contains('active'));
    return i >= 0 ? i : 0;
  };
  let curIdx = getActiveDot();

  new MutationObserver(() => {
    const next = getActiveDot();
    if (next !== curIdx) {
      const diff = next - curIdx;
      curIdx = next;
      tog.step(diff);
    }
  }).observe(dotsEl, { subtree: true, attributes: true, attributeFilter: ['class'] });

  if (stageEl) {
    let pid = -1, sx = 0, moved = false;
    stageEl.addEventListener('pointerdown', e => { pid = e.pointerId; sx = e.clientX; moved = false; });
    stageEl.addEventListener('pointermove', e => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx;
      if (!moved && Math.abs(dx) > 6) { moved = true; tog.beginDrag(); }
      if (moved) {
        const span = Math.min(285, innerWidth * 0.74);
        tog.drag((-dx / span) * Math.PI);
      }
    });
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = -1;
      if (moved) setTimeout(() => tog.endDrag(), 16);
    };
    stageEl.addEventListener('pointerup', finish);
    stageEl.addEventListener('pointercancel', finish);
  }

  tog.root.addEventListener('click', e => {
    e.stopPropagation();
    const r = tog.root.getBoundingClientRect();
    const code = e.clientX < r.left + r.width * 0.5 ? 'ArrowLeft' : 'ArrowRight';
    window.dispatchEvent(new KeyboardEvent('keydown', { code }));
  });
}
