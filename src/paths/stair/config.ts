export type TurnKind = 'U' | 'L';
export type GhostKind = 'cloak' | 'legs';
export type ObsKind = 'ossuary' | 'riseStep' | 'hellAxe' | 'wallAxe' | 'gap';

export const STAIR = { depth: 0.34, rise: 0.30, width: 1.7, height: 2.95, thick: 0.42, perChunk: 12, ahead: 5, behind: 1 };
export const SLOPE = Math.atan2(STAIR.rise, STAIR.depth);
export const STEP_LEN = Math.hypot(STAIR.depth, STAIR.rise);
export const CHUNK_LEN = STEP_LEN * STAIR.perChunk;
export const LAND = { doorC: 3.6, doorHalf: STAIR.width / 2 };
export const U_TURN = { gap: 0.28, depth: 2.45 };
export const SQ_TURN = { depth: 2.55 };

export const pathState = { landT: 1e9 };
export const treadTop = (m: number) => -(m + 1) * STAIR.rise;
export const floorY = (t: number) => -(Math.min(t, pathState.landT - 0.5) + 0.5) * STAIR.rise;
export const widthAt = (d: number) => { const u = Math.min(d / 2400, 1); return STAIR.width - (STAIR.width - 1.38) * (u * u * (3 - 2 * u)); };
export const wallHalf = (baseDist: number, s: number) => widthAt(baseDist + Math.max(0, s) * STEP_LEN) / 2;

export const SC = {
  warp: 0.06, riftSize: 1.0, maxDark: 1, speed: 5.2, ramp: 0.09, maxSpeed: 10.6,
  fov: 76, pitch: -0.48, eye: 1.58, headFwd: 0.08, bob: 0.38, sway: 0.34, roll: 0.30, wander: 0.14,
  lookLag: 0.22, stepSpring: 16, impact: 0.18, fovKick: 3.5, lookUp: 0.032,
  ambient: 0.12, flicker: 0.06, fog: 0.056, exp: 1.68, vig: 0.26, farLight: 5.4, dark: 0.18, wallGlow: 0.035,
  reveal: 22, diffDist: 520, speedGain: 3.2, turnMin: 5, turnMax: 11, turnWin: 15, turnSpd: 0.94,
  obsGapMin: 13, obsGapMax: 24, gapMin: 2, gapMax: 4, gapLight: 0.45,
  jumpT: 0.76, jumpH: 1.08, jumpL: 2.08, duckT: 0.85, duckDrop: 0.86, duckL: 1.25,
  dodgeEarly: 3.2, dodgeLate: 0.85, tutDist: 100,
};
