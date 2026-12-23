import type { Family } from './types';

const BEST_K = 'freefallBest.v1';
const TUT_K = 'freefallTutorialSeen.v1';

export class Run {
  lives = 3;
  readonly maxLives = 3;
  invuln = 0;
  flash = 0;
  paused = false;
  dead = false;
  reason = '';

  reset() {
    this.lives = this.maxLives;
    this.invuln = 0;
    this.flash = 0;
    this.paused = false;
    this.dead = false;
    this.reason = '';
  }

  tick(dt: number) {
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 1.15);
  }

  hit(reason: string): 'ignored' | 'hurt' | 'dead' {
    if (this.dead || this.invuln > 0) return 'ignored';
    this.lives--;
    if (this.lives <= 0) {
      this.lives = 0;
      this.dead = true;
      this.reason = reason;
      this.flash = 0.6;
      return 'dead';
    }
    this.invuln = 1.6;
    this.flash = 0.48;
    return 'hurt';
  }
}

export const loadBests = (): Record<string, number> => {
  try { return JSON.parse(localStorage.getItem(BEST_K) || '{}') || {}; } catch { return {}; }
};

export const saveBest = (id: string, m: number) => {
  const d = Math.max(0, Math.floor(m));
  const map = loadBests();
  const prev = Number(map[id]) || 0;
  const isNew = d > prev;
  if (isNew) {
    map[id] = d;
    try { localStorage.setItem(BEST_K, JSON.stringify(map)); } catch {}
  }
  return { best: Math.max(prev, d), isNew };
};

export const topBest = () => {
  const v = Object.values(loadBests()).map(Number).filter(Number.isFinite);
  return v.length ? Math.max(...v) : 0;
};

export const seenTut = (f: Family) => {
  try { return Boolean(JSON.parse(localStorage.getItem(TUT_K) || '{}')[f]); } catch { return false; }
};

export const markTut = (f: Family) => {
  try {
    const m = JSON.parse(localStorage.getItem(TUT_K) || '{}') || {};
    m[f] = true;
    localStorage.setItem(TUT_K, JSON.stringify(m));
  } catch {}
};
