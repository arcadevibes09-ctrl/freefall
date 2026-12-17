export class Input {
  onJump?: () => void;
  onSlide?: () => void;
  onTurn?: (dir: -1 | 1) => void;
  onTap?: () => void;

  private static readonly SWIPE = 22;
  private static readonly TAP = 14;

  constructor(el: HTMLElement) {
    // Apply directly on the canvas so Android Chrome never steals vertical swipes
    el.style.touchAction = 'none';
    el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

    let id = -1, sx = 0, sy = 0, fired = false;

    const triggerSwipe = (dx: number, dy: number): boolean => {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < Input.SWIPE) return false;
      fired = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        this.onTurn?.(dx < 0 ? -1 : 1);
      } else if (dy < 0) {
        this.onJump?.();
      } else {
        this.onSlide?.();
      }
      return true;
    };

    el.addEventListener('pointerdown', e => {
      id = e.pointerId;
      sx = e.clientX;
      sy = e.clientY;
      fired = false;
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });

    el.addEventListener('pointermove', e => {
      if (e.pointerId !== id || fired) return;
      triggerSwipe(e.clientX - sx, e.clientY - sy);
    });

    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      id = -1;
      if (!fired && triggerSwipe(dx, dy)) return;
      if (!fired && Math.hypot(dx, dy) < Input.TAP) {
        this.onTap?.();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => { id = -1; });

    window.addEventListener('keydown', e => {
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        this.onJump?.();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        this.onSlide?.();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.onTurn?.(-1);
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.onTurn?.(1);
      }
    });
  }
}



