import type { Act } from './types';

export class Input {
  private cleanups: (() => void)[] = [];

  constructor(el: HTMLElement, onAct: (a: Act) => void, onPause: () => void) {
    el.style.touchAction = 'none';
    const noScroll = (e: TouchEvent) => e.preventDefault();
    el.addEventListener('touchmove', noScroll, { passive: false });

    let pid = -1, sx = 0, sy = 0, fired = false;
    const fire = (dx: number, dy: number) => {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return false;
      fired = true;
      if (Math.abs(dx) > Math.abs(dy)) onAct(dx < 0 ? 'left' : 'right');
      else onAct(dy < 0 ? 'jump' : 'slide');
      return true;
    };

    const down = (e: PointerEvent) => {
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false;
      try { el.setPointerCapture(e.pointerId); } catch {}
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId === pid && !fired) fire(e.clientX - sx, e.clientY - sy);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = -1;
      if (!fired) fire(e.clientX - sx, e.clientY - sy);
    };
    const cancel = () => { pid = -1; };
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyP' || e.code === 'Escape') return onPause();
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); onAct('jump'); }
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); onAct('slide'); }
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') onAct('left');
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') onAct('right');
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    addEventListener('keydown', key);

    this.cleanups.push(() => {
      el.removeEventListener('touchmove', noScroll);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', key);
    });
  }

  dispose() { this.cleanups.forEach(fn => fn()); }
}
