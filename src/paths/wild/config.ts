import type { TreeId } from '../../props/trees';

export type BiomeId = 'alpine' | 'golden' | 'snow';

export interface BiomeDef {
  id: BiomeId;
  label: string;
  skyTop: number; skyMid: number; skyHor: number; sunGlow: number;
  cloudL: number; cloudS: number;
  fog: number; fogS: number; fogD: number;
  sun: number; shadow: number;
  trail: number; grass: number; grassDeep: number; cliff: number; deep: number; rock: number;
  leafL: number; leafD: number; trunk: number;
  waterS: number; waterD: number; petal: number;
  treeDens: number; grassDens: number;
  trees: Record<TreeId, number>;
}

export const BIOMES: BiomeDef[] = [
  {
    id: 'alpine', label: 'SUMMER ALPS',
    skyTop: 0x2b6cb8, skyMid: 0x62a8dc, skyHor: 0xdcf0f5, sunGlow: 0xfff5d6,
    cloudL: 0xfffdf7, cloudS: 0x8ca6c9,
    fog: 0xa6cbe3, fogS: 0xf0ebd8, fogD: 0.0024,
    sun: 0xfff4d9, shadow: 0x3c587a,
    trail: 0xdec8a6, grass: 0x6b9e38, grassDeep: 0x29593b, cliff: 0xaba8a2, deep: 0x3c4d63, rock: 0xa8a59e,
    leafL: 0x4b8744, leafD: 0x1a3e38, trunk: 0x523b2c,
    waterS: 0x4bc2b8, waterD: 0x1d6896, petal: 0xfffbe0,
    treeDens: 1.0, grassDens: 1.0,
    trees: { cedar: 55, pine: 37, dead: 8 },
  },
  {
    id: 'golden', label: 'SHINKAI DUSK',
    skyTop: 0x2a4d8f, skyMid: 0x738bbd, skyHor: 0xf7caa0, sunGlow: 0xffd59e,
    cloudL: 0xffe4c4, cloudS: 0x6d6891,
    fog: 0xc29fa3, fogS: 0xf7cfa8, fogD: 0.0025,
    sun: 0xffd6a1, shadow: 0x4a4570,
    trail: 0xe6c49a, grass: 0x8fa13b, grassDeep: 0x3b4d3e, cliff: 0xbd9478, deep: 0x473c54, rock: 0xb88f74,
    leafL: 0x6b823c, leafD: 0x2a3642, trunk: 0x573a32,
    waterS: 0x6bb8b8, waterD: 0x2c567d, petal: 0xffdfe8,
    treeDens: 0.78, grassDens: 0.85,
    trees: { cedar: 45, pine: 38, dead: 17 },
  },
  {
    id: 'snow', label: 'MISTY CEDAR',
    skyTop: 0x4573a6, skyMid: 0x8eb8d9, skyHor: 0xe6f2f7, sunGlow: 0xfffaf0,
    cloudL: 0xffffff, cloudS: 0x99aec7,
    fog: 0xc2daea, fogS: 0xf5f2ea, fogD: 0.0028,
    sun: 0xfaf6eb, shadow: 0x547094,
    trail: 0xc4cfd9, grass: 0xe8f1f7, grassDeep: 0x9ab4cc, cliff: 0x8594a3, deep: 0x3b4c63, rock: 0x919eab,
    leafL: 0x3d6e62, leafD: 0x1b363e, trunk: 0x423836,
    waterS: 0x5cc4cf, waterD: 0x226894, petal: 0xf7fbff,
    treeDens: 0.82, grassDens: 0.35,
    trees: { cedar: 28, pine: 58, dead: 14 },
  },
];

export const W = {
  chunk: 52, gridX: 2, aheadZ: 4, behindZ: 1, segs: 30,
  trailHW: 1.45, riverHW: 1.15, pitR: 1.35, startY: 820,
};

export const WC = {
  grade: 0.84,
  maxYaw: (66 * Math.PI) / 180,
  swYaw: (94 * Math.PI) / 180,
  cliffSlope: 1.28,
  cliffGrade: 1.05,
  startSpd: 4.4, maxSpd: 10.6, minSpd: 3.8, hardSpd: 11.6,
  swMinSpd: 3.6, swMaxSpd: 5.5,
  rampDist: 550,
  gapEasy: 34, gapHard: 18, turnBuf: 10,
  grav: 28.0, slipPull: 1.6,
  turnRate: 4.6, swTurnRate: 5.4, swipeStep: 0.38,
  jumpH: 0.94, slideT: 1.18, tuckDrop: 0.78,
  tutDist: 100, fov: 76, eye: 1.54,
};
