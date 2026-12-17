import type { PathFamily } from '../audio/SoundManager';

export interface PathCard {
  id: string;
  family: PathFamily;
  variant: string;
  biomeIdx?: number;
  title: string;
  subtitle: string;
  tag: string;
  accent: string;
  tint: [number, number, number];
  unlockDist: number;
}

export interface Telemetry {
  distance: number;
  speedMs: number;
  speedKmh: number;
  speedPct: number;
  fps: number;
  zone: string;
  status?: string;
  danger?: number;
  turnCue?: string;
  tutorialCue?: string;
  lives?: number;
  maxLives?: number;
  targetDist?: number;
  autoPlay?: boolean;
  paused: boolean;
}

export interface PathSession {
  start(): void;
  restart(): void;
  setPaused(paused: boolean): void;
  toggleAuto?(): boolean;
  dispose(): void;
}

// Ordered: WILD -> STREET -> STAIRS
export const ALL_PATHS: PathCard[] = [
  // 1. WILD
  {
    id: 'wild-alpine',
    family: 'wild',
    variant: 'alpine',
    biomeIdx: 0,
    title: 'SUMMER ALPS',
    subtitle: 'MOUNTAIN DESCENT',
    tag: 'WILD',
    accent: '#6ec498',
    tint: [110, 196, 152],
    unlockDist: 0,
  },
  {
    id: 'wild-golden',
    family: 'wild',
    variant: 'golden',
    biomeIdx: 1,
    title: 'SHINKAI DUSK',
    subtitle: 'GOLDEN RIDGE RUN',
    tag: 'WILD',
    accent: '#f0b878',
    tint: [240, 184, 120],
    unlockDist: 150,
  },
  {
    id: 'wild-snow',
    family: 'wild',
    variant: 'snow',
    biomeIdx: 2,
    title: 'MISTY CEDAR',
    subtitle: 'FROST TRAIL DROP',
    tag: 'WILD',
    accent: '#a8d0ea',
    tint: [168, 208, 234],
    unlockDist: 250,
  },

  // 2. STREET
  {
    id: 'street-twilight',
    family: 'street',
    variant: 'twilight',
    title: 'NIGHT CITY',
    subtitle: 'ROOFTOP PARKOUR',
    tag: 'STREET',
    accent: '#82b4dc',
    tint: [130, 180, 220],
    unlockDist: 350,
  },

  // 3. STAIRS
  {
    id: 'stair-construction',
    family: 'stair',
    variant: 'construction',
    title: 'OLD SITE',
    subtitle: 'RAW CONCRETE SHAFT',
    tag: 'STAIR',
    accent: '#d8be8e',
    tint: [216, 190, 142],
    unlockDist: 450,
  },
  {
    id: 'stair-subway',
    family: 'stair',
    variant: 'subway',
    title: 'DEAD SUBWAY',
    subtitle: 'TILED UNDERPASS',
    tag: 'STAIR',
    accent: '#8cd4c4',
    tint: [140, 212, 196],
    unlockDist: 600,
  },
  {
    id: 'stair-concrete',
    family: 'stair',
    variant: 'concrete',
    title: 'COLD SLAB',
    subtitle: 'BRUTALIST STAIRWELL',
    tag: 'STAIR',
    accent: '#b4e4d2',
    tint: [180, 228, 210],
    unlockDist: 750,
  },
  {
    id: 'stair-plaster',
    family: 'stair',
    variant: 'plaster',
    title: 'OLD PLASTER',
    subtitle: 'CREAKING WOOD STEPS',
    tag: 'STAIR',
    accent: '#e8c488',
    tint: [232, 196, 136],
    unlockDist: 900,
  },
  {
    id: 'stair-brick',
    family: 'stair',
    variant: 'brick',
    title: 'DARK BRICK',
    subtitle: 'CARPETED ABYSS',
    tag: 'STAIR',
    accent: '#df8c62',
    tint: [223, 140, 98],
    unlockDist: 1050,
  },
  {
    id: 'stair-asylum',
    family: 'stair',
    variant: 'asylum',
    title: 'DARK ASYLUM',
    subtitle: 'NOTHING IS ON YOUR SIDE',
    tag: 'STAIR',
    accent: '#78d8c8',
    tint: [120, 216, 200],
    unlockDist: 1200,
  },
];

export function shufflePaths(list: PathCard[] = ALL_PATHS): PathCard[] {
  return [...list];
}

const BEST_KEY = 'freefallBest.v1';
const NAME_KEY = 'freefallPlayerName.v1';
const TUT_KEY = 'freefallTutorialSeen.v1';

export function loadBestMap(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(BEST_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export function saveBestFor(pathId: string, metres: number): { best: number; isNew: boolean } {
  const m = Math.max(0, Math.floor(metres));
  const map = loadBestMap();
  const prev = Number(map[pathId]) || 0;
  const isNew = m > prev;
  if (isNew) {
    map[pathId] = m;
    try { localStorage.setItem(BEST_KEY, JSON.stringify(map)); } catch { /* ignore */ }
  }
  return { best: Math.max(prev, m), isNew };
}

export function getTopBest(): number {
  const vals = Object.values(loadBestMap()).map(Number).filter(n => Number.isFinite(n));
  return vals.length ? Math.max(...vals) : 0;
}

export function isPathUnlocked(card: PathCard): boolean {
  return card.unlockDist <= 0 || getTopBest() >= card.unlockDist;
}

export function nextUnlockTarget(currentDist = 0): number {
  const top = Math.max(getTopBest(), currentDist);
  for (const p of ALL_PATHS) {
    if (p.unlockDist > top) return p.unlockDist;
  }
  return Math.max(500, Math.ceil((top + 100) / 250) * 250);
}

export function getPlayerName(): string {
  try {
    const saved = (localStorage.getItem(NAME_KEY) || '').trim();
    return saved ? saved.toUpperCase().slice(0, 12) : 'RUNNER';
  } catch {
    return 'RUNNER';
  }
}

export function setPlayerName(name: string): string {
  const clean = name.trim().toUpperCase().slice(0, 12) || 'RUNNER';
  try { localStorage.setItem(NAME_KEY, clean); } catch { /* ignore */ }
  return clean;
}

export function hasSeenTutorial(family: PathFamily): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem(TUT_KEY) || '{}');
    return Boolean(raw && raw[family]);
  } catch {
    return false;
  }
}

export function markTutorialSeen(family: PathFamily): void {
  try {
    const raw = JSON.parse(localStorage.getItem(TUT_KEY) || '{}');
    const next = raw && typeof raw === 'object' ? raw : {};
    next[family] = true;
    localStorage.setItem(TUT_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
}
