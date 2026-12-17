export type TurnKind = 'U' | 'L';

export const STAIR = {
  depth: 0.34,
  rise: 0.30,
  width: 1.7,
  height: 2.95,
  stepThickness: 0.42,
  stepsPerChunk: 12,
  chunksAhead: 5,
  chunksBehind: 1,
};

export const SLOPE = Math.atan2(STAIR.rise, STAIR.depth);
export const STEP_LEN = Math.hypot(STAIR.depth, STAIR.rise);
export const CHUNK_LEN = STEP_LEN * STAIR.stepsPerChunk;
export const CEIL_VERT = STAIR.height;

export const FAR = { near: 2, mid: 12, far: 26 };

export const zAt = (t: number) => -t * STAIR.depth;
export const treadTop = (m: number) => -(m + 1) * STAIR.rise;
export const path = { landT: 1e9 };
export const floorY = (t: number) => -(Math.min(t, path.landT - 0.5) + 0.5) * STAIR.rise;
export const groundY = (m: number) => treadTop(Math.min(m, path.landT - 1));
export const LAND = {
  doorC: 3.6,
  doorHalf: STAIR.width / 2,
};

export const LEG = { thigh: 0.55, shin: 0.55, hip: 0.98, gap: 0.11 };

export interface Config {
  autoPlay: boolean;
  vrWarp: number;
  riftSize: number;
  maxDarkChunks: number;
  speed: number; ramp: number; maxSpeed: number; timeScale: number; paused: boolean;
  fov: number; pitch: number; eye: number; headForward: number;
  bobAmp: number; swayAmp: number; rollAmp: number; wanderAmp: number;
  stepSmooth: number; lookLag: number; glance: boolean;
  legs: boolean; legsAhead: number;
  lightIntensity: number; ambient: number; flicker: number;
  fogDensity: number; exposure: number; blur: number; resolution: number; vignette: number;
  headlightIntensity: number; headlightDistance: number; headlightAngle: number;
  farLight: number;
  darkness: number;
  wallGlow: number;
  masterVolume: number;
  audio: boolean;
  footstepTrack: string;
  showHitboxes: boolean;
  revealDist: number;
  obsFlash: number;
  turnFlash: number;
  ghosts: boolean;
  ghostDensity: number;
  farGhostChance: number;
  legsGhostChance: number;
  footstepVolume: number;
  heartbeatVolume: number;
  eventMin: number;
  eventMax: number;
  breathVolume: number;
  diffDist: number;
  speedGain: number;
  turnMin: number;
  turnMax: number;
  turnWindow: number;
  obstacles: boolean;
  mirrorObs: boolean;
  obsGapMin: number;
  obsGapMax: number;
  jumpTime: number;
  jumpHeight: number;
  jumpLeap: number;
  duckTime: number;
  duckDrop: number;
  duckLeap: number;
  turnSpeed: number;
  assist: boolean;
  dodgeEarly: number;
  dodgeLate: number;
  gapMin: number;
  gapMax: number;
  gapLight: number;
  flashCut: number;
  lookUp: number;
  stepSpring: number;
  stepDamp: number;
  impact: number;
  fovKick: number;
  god: boolean;
  style: string;
}

export const cfg: Config = {
  autoPlay: false,
  vrWarp: 0.10,
  riftSize: 1.0,
  maxDarkChunks: 1,
  speed: 2.8,
  ramp: 0.032,
  maxSpeed: 8.2,
  timeScale: 1,
  paused: false,
  fov: 70,
  pitch: -0.64,
  eye: 1.58,
  headForward: 0.08,
  bobAmp: 0.42,
  swayAmp: 0.40,
  rollAmp: 0.34,
  wanderAmp: 0.16,
  stepSmooth: 0.032,
  lookLag: 0.28,
  glance: true,
  legs: false,
  legsAhead: 1.15,
  lightIntensity: 5.4,
  ambient: 0.24,
  flicker: 0.06,
  fogDensity: 0.044,
  exposure: 1.68,
  blur: 0,
  resolution: 1.0,
  vignette: 0.28,
  headlightIntensity: 0,
  headlightDistance: 2.6,
  headlightAngle: 1.1,
  farLight: 4.4,
  darkness: 0.08,
  wallGlow: 0.085,
  masterVolume: 0.55,
  audio: false,
  footstepTrack: 'auto',
  showHitboxes: false,
  revealDist: 20,
  obsFlash: 0,
  turnFlash: 0,
  ghosts: true,
  ghostDensity: 1.35,
  farGhostChance: 0.26,
  legsGhostChance: 0.48,
  footstepVolume: 0.28,
  heartbeatVolume: 0.65,
  eventMin: 24,
  eventMax: 48,
  breathVolume: 0.35,
  diffDist: 650,
  speedGain: 2.6,
  turnMin: 5,
  turnMax: 12,
  turnWindow: 15,
  obstacles: true,
  mirrorObs: true,
  obsGapMin: 24,
  obsGapMax: 46,
  jumpTime: 0.86,
  jumpHeight: 1.06,
  jumpLeap: 2.42,
  duckTime: 1.02,
  duckDrop: 0.86,
  duckLeap: 1.30,
  turnSpeed: 0.96,
  assist: true,
  dodgeEarly: 2.6,
  dodgeLate: 0.55,
  gapMin: 3,
  gapMax: 5,
  gapLight: 0.45,
  flashCut: 2.6,
  lookUp: 0.028,
  stepSpring: 14,
  stepDamp: 0.92,
  impact: 0.20,
  fovKick: 3.0,
  god: false,
  style: 'construction',
};

export interface GhostTune { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number; hx: number; hy: number; hz: number; }
export type GhostKind = 'cloak' | 'legs';
export type ObsKind = 'ossuary' | 'riseStep' | 'hellAxe' | 'wallAxe' | 'gap';
export type EditKind = GhostKind | ObsKind;

export const GHOST_KINDS: GhostKind[] = ['cloak', 'legs'];
export const OBS_KINDS: ObsKind[] = ['ossuary', 'riseStep', 'hellAxe', 'wallAxe'];
export const EDIT_KINDS: EditKind[] = [...GHOST_KINDS, ...OBS_KINDS, 'gap'];
export const isGhostKind = (k: string): k is GhostKind => (GHOST_KINDS as string[]).includes(k);

export const defaultTune = (): GhostTune => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, hx: 1, hy: 1, hz: 1 });

export const BASE_TUNE: Record<EditKind, GhostTune> = {
  cloak:    defaultTune(),
  legs:     defaultTune(),
  ossuary:  defaultTune(),
  riseStep: defaultTune(),
  hellAxe:  defaultTune(),
  wallAxe:  defaultTune(),
  gap:      defaultTune(),
};

export const TUNE = {} as Record<EditKind, GhostTune>;
for (const k of EDIT_KINDS) TUNE[k] = { ...BASE_TUNE[k] };

export const director: { force: GhostKind | 'dread' | null } = { force: null };

export const editor: {
  open: boolean; kind: EditKind; pin: boolean; onPick?: (k: EditKind, holder: object | null) => void;
} = { open: false, kind: 'cloak', pin: false };

const TUNE_KEY = 'stairRunnerTune.v14';
try {
  const raw = localStorage.getItem(TUNE_KEY);
  if (raw) {
    const saved = JSON.parse(raw);
    for (const k of EDIT_KINDS) if (saved[k]) Object.assign(TUNE[k], saved[k]);
  }
} catch { /* ignore */ }

export const saveTune = () => {
  try { localStorage.setItem(TUNE_KEY, JSON.stringify(TUNE)); } catch { /* ignore */ }
};

export const widthAt = (globalDist: number) => {
  const diff = Math.min(globalDist / 2400, 1.0);
  return STAIR.width - (STAIR.width - 1.38) * (diff * diff * (3 - 2 * diff));
};

export const wallHalf = (baseDist: number, s: number) => widthAt(baseDist + Math.max(0, s) * STEP_LEN) / 2;
