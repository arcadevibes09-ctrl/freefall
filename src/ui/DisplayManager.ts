interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener?(type: string, fn: () => void): void;
}

type NavigatorWithWakeLock = Omit<Navigator, 'wakeLock'> & {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

interface FullscreenElementLike extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface DocumentWithWebkitFS extends Document {
  webkitFullscreenElement?: Element | null;
}

/**
 * Keeps the phone screen permanently awake (Screen Wake Lock API) and
 * enters immersive fullscreen (hiding Android status & navigation bars) on gesture.
 */
export class DisplayManager {
  private sentinel: WakeLockSentinelLike | null = null;
  private wantedFullscreen = false;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.requestWakeLock();
      }
    });

    // Re-enter fullscreen cleanly on the next tap if user swiped out of fullscreen
    window.addEventListener(
      'pointerdown',
      () => {
        void this.requestWakeLock();
        if (this.wantedFullscreen && !this.isFullscreen()) {
          void this.requestFullscreen();
        }
      },
      { passive: true },
    );

    void this.requestWakeLock();
  }

  isFullscreen(): boolean {
    const doc = document as DocumentWithWebkitFS;
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  async enterImmersive(): Promise<void> {
    this.wantedFullscreen = true;
    await Promise.allSettled([
      this.requestFullscreen(),
      this.requestWakeLock(),
      this.lockPortrait(),
    ]);
  }

  private isNativeApp(): boolean {
    const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
    return Boolean(w.Capacitor?.isNativePlatform?.());
  }

  async requestFullscreen(): Promise<void> {
    if (this.isNativeApp() || this.isFullscreen()) return;
    const el = document.documentElement as FullscreenElementLike;
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen({ navigationUI: 'hide' });
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Browser requires direct user tap; next pointerdown will retry cleanly
    }
  }

  async requestWakeLock(): Promise<void> {
    if (document.visibilityState !== 'visible') return;
    if (this.sentinel && !this.sentinel.released) return;
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock) return;
    try {
      const lock = await nav.wakeLock.request('screen');
      this.sentinel = lock;
      lock.addEventListener?.('release', () => {
        if (this.sentinel === lock) this.sentinel = null;
      });
    } catch {
      // Ignore if denied or unsupported
    }
  }

  private async lockPortrait(): Promise<void> {
    try {
      const ori = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      await ori?.lock?.('portrait');
    } catch {
      // Not all mobile browsers allow orientation lock outside installed PWA
    }
  }
}
