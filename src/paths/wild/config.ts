export type BiomeId = 'alpine' | 'golden' | 'snow';

export interface BiomeDef {
  id: BiomeId;
  label: string;
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  sunGlow: number;
  cloudLight: number;
  cloudShadow: number;
  fog: number;
  fogSun: number;
  fogDensity: number;
  sun: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  shadowTint: number;
  trail: number;
  grass: number;
  grassDeep: number;
  cliff: number;
  deep: number;
  rock: number;
  foliageLight: number;
  foliageDark: number;
  trunk: number;
  waterShallow: number;
  waterDeep: number;
  petalCol: number;
  treeDensity: number;
  grassDensity: number;
}

export const BIOMES: BiomeDef[] = [
  {
    id: 'alpine',
    label: 'SUMMER ALPS',
    skyTop: 0x2b6cb8,
    skyMid: 0x62a8dc,
    skyHorizon: 0xdcf0f5,
    sunGlow: 0xfff5d6,
    cloudLight: 0xfffdf7,
    cloudShadow: 0x8ca6c9,
    fog: 0xa6cbe3,
    fogSun: 0xf0ebd8,
    fogDensity: 0.0024,
    sun: 0xfff4d9,
    sunIntensity: 2.15,
    hemiSky: 0xcde8ff,
    hemiGround: 0x3b5244,
    shadowTint: 0x3c587a,
    trail: 0xdec8a6,
    grass: 0x6b9e38,
    grassDeep: 0x29593b,
    cliff: 0xaba8a2,
    deep: 0x3c4d63,
    rock: 0xa8a59e,
    foliageLight: 0x4b8744,
    foliageDark: 0x1a3e38,
    trunk: 0x523b2c,
    waterShallow: 0x4bc2b8,
    waterDeep: 0x1d6896,
    petalCol: 0xfffbe0,
    treeDensity: 1.0,
    grassDensity: 1.0,
  },
  {
    id: 'golden',
    label: 'SHINKAI DUSK',
    skyTop: 0x2a4d8f,
    skyMid: 0x738bbd,
    skyHorizon: 0xf7caa0,
    sunGlow: 0xffd59e,
    cloudLight: 0xffe4c4,
    cloudShadow: 0x6d6891,
    fog: 0xc29fa3,
    fogSun: 0xf7cfa8,
    fogDensity: 0.0025,
    sun: 0xffd6a1,
    sunIntensity: 2.30,
    hemiSky: 0xffe1c4,
    hemiGround: 0x4d3a46,
    shadowTint: 0x4a4570,
    trail: 0xe6c49a,
    grass: 0x8fa13b,
    grassDeep: 0x3b4d3e,
    cliff: 0xbd9478,
    deep: 0x473c54,
    rock: 0xb88f74,
    foliageLight: 0x6b823c,
    foliageDark: 0x2a3642,
    trunk: 0x573a32,
    waterShallow: 0x6bb8b8,
    waterDeep: 0x2c567d,
    petalCol: 0xffdfe8,
    treeDensity: 0.72,
    grassDensity: 0.85,
  },
  {
    id: 'snow',
    label: 'MISTY CEDAR',
    skyTop: 0x4573a6,
    skyMid: 0x8eb8d9,
    skyHorizon: 0xe6f2f7,
    sunGlow: 0xfffaf0,
    cloudLight: 0xffffff,
    cloudShadow: 0x99aec7,
    fog: 0xc2daea,
    fogSun: 0xf5f2ea,
    fogDensity: 0.0028,
    sun: 0xfaf6eb,
    sunIntensity: 2.05,
    hemiSky: 0xe3f2ff,
    hemiGround: 0x526b7d,
    shadowTint: 0x547094,
    trail: 0xc4cfd9,
    grass: 0xe8f1f7,
    grassDeep: 0x9ab4cc,
    cliff: 0x8594a3,
    deep: 0x3b4c63,
    rock: 0x919eab,
    foliageLight: 0x3d6e62,
    foliageDark: 0x1b363e,
    trunk: 0x423836,
    waterShallow: 0x5cc4cf,
    waterDeep: 0x226894,
    petalCol: 0xf7fbff,
    treeDensity: 0.75,
    grassDensity: 0.35,
  },
];

export const WORLD = {
  chunkSize: 52,
  gridHalfX: 2,
  gridAheadZ: 4,
  gridBehindZ: 1,
  chunkSegs: 30,
  trailHalfWidth: 1.45,
  riverHalfWidth: 1.15,
  pitRadius: 1.35,
};

export const cfg = {
  autoPlay: false,
  paused: false,
  showTrees: true,
  biomeIdx: 0,

  mountainGrade: 0.84,
  maxCarveRad: (66 * Math.PI) / 180,
  switchbackCarveRad: (94 * Math.PI) / 180,
  cliffLockSlope: 1.28,
  cliffLockGrade: 1.05,

  // Slow start -> smooth climb -> caps at maxTargetSpeed (drops on mistake & climbs back)
  startSpeed: 4.4,
  maxTargetSpeed: 10.6,
  rampDist: 550,
  obstacleGapEasy: 34,
  obstacleGapHard: 18,
  turnSafeBuffer: 10,

  baseSpeed: 4.4,
  minSpeed: 3.8,
  switchbackMinSpeed: 3.6,
  switchbackMaxSpeed: 5.5,
  maxSpeed: 11.6,
  gravity: 28.0,
  sideSlipPull: 1.6,
  turnSpeed: 4.6,
  switchbackTurnSpeed: 5.4,
  swipeTurnStep: 0.38,
  jumpClearance: 0.94,
  slideTime: 1.18,
  tuckDrop: 0.78,

  tutorialMaxDist: 150,
  tutorialMaxCues: 4,
  tutorialCueDuration: 1.5,

  fov: 76,
  eye: 1.54,
};
