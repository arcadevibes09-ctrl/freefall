// Touch + keyboard input for the runner.
//   swipe up / tap / Space / ↑  = jump        swipe down / ↓ = duck
//   swipe left / right / ← →    = turn at the corner
// Only the game canvas listens, so the menu and the edit pad never trigger a jump.
export class Input {
  onJump?: () => void;
  onDuck?: () => void;
  onTurn?: (dir: -1 | 1) => void;
  onTap?: (x: number, y: number) => void;

  private static readonly SWIPE = 30;   // px of finger travel that counts as a swipe
  private static readonly TAP = 14;     // below this the press is a tap

  constructor(el: HTMLElement) {
    let id = -1, sx = 0, sy = 0, fired = false;

    el.addEventListener('pointerdown', e => {
      id = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false;
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });

    el.addEventListener('pointermove', e => {
      if (e.pointerId !== id || fired) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < Input.SWIPE) return;
      fired = true;   // one action per swipe, fired as soon as it is clear (no waiting for the finger to lift)
      if (Math.abs(dx) > Math.abs(dy)) this.onTurn?.(dx < 0 ? -1 : 1);
      else if (dy < 0) this.onJump?.();
      else this.onDuck?.();
    });

    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      if (!fired && Math.hypot(e.clientX - sx, e.clientY - sy) < Input.TAP) this.onTap?.(e.clientX, e.clientY);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => { id = -1; });

    window.addEventListener('keydown', e => {
      if (e.repeat) return;
      switch (e.code) {
        case 'Space': case 'ArrowUp': case 'KeyW': e.preventDefault(); this.onJump?.(); break;
        case 'ArrowDown': case 'KeyS': e.preventDefault(); this.onDuck?.(); break;
        case 'ArrowLeft': case 'KeyA': e.preventDefault(); this.onTurn?.(-1); break;
        case 'ArrowRight': case 'KeyD': e.preventDefault(); this.onTurn?.(1); break;
      }
    });
  }
}
