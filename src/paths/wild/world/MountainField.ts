import * as THREE from 'three';
import { WORLD, cfg } from '../config';
import { fbm2, ridgedFbm2, makeRng } from '../core/MathNoise';

let offX = 41.7;
let offZ = 19.3;

export type HazardKind = 'log' | 'landslide' | 'slideArch' | 'slideTree' | 'pit';

export interface TrailHazard {
  id: number;
  kind: HazardKind;
  s: number;
  x: number;
  z: number;
  yaw: number;
  grade: number;
  side: -1 | 0 | 1;
  radius: number;
}

export interface MountainSample {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  slope: number;
  ridge: number;
  perpTrail: number;
  dipDepth: number;
  riverDist: number;
  riverHalfW: number;
  riverGrade: number;
  pitDepth: number;
  inSwitchback: boolean;
}

export interface PathNode {
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  dip: number;
  turnDeg: number;
  isSwitchback: boolean;
  isTurnApex: boolean;
}

export interface NearestPathResult {
  dist: number;
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  dip: number;
  turnDeg: number;
  isSwitchback: boolean;
}

export interface RiverSample {
  x: number;
  dx: number;
  bedY: number;
  halfW: number;
  grade: number;
}

export interface WaterPit {
  id: number;
  s: number;
  x: number;
  z: number;
  baseY: number;    // Leveled stone-ring rim height
  waterY: number;   // Recessed spring water surface (strictly below rim)
  radius: number;
  side: -1 | 1;
}

interface CliffBand {
  dTop: number;
  dBot: number;
  extraGrade: number;
}

interface ZBucket {
  minX: number;
  maxX: number;
  indices: number[];
}

const BUCKET_Z = 6;
let cliffBands: CliffBand[] = [];
let pathNodes: PathNode[] = [];
let buckets = new Map<number, ZBucket>();

// Single linear natural alpine stream
let riverXs: number[] = [];
let riverYs: number[] = [];
let riverWs: number[] = [];
let riverMacroX = 0;
let riverPhase = 1.2;

// Unified sequential hazard planner (strictly 1 hazard at a time, never on turns or in river)
let hazards: TrailHazard[] = [];
let hazardBuckets = new Map<number, number[]>();
let waterPits: WaterPit[] = [];
let pitBuckets = new Map<number, number[]>();
let hazardCursorS = 32;
let lastHazardKind: HazardKind | null = null;
let hRng = makeRng(7717);

let pRng = makeRng(1337);
let genMode: 'normal' | 'traverse' | 'hairpin' = 'normal';
let segRem = 26;
let segTargetYaw = 0;
let segCurveRate = 0.14;
let segTurnDeg = 0;
let lastSign = 1;
let hairpinRate = 0.25;
let hairpinNextYaw = 0;
let hairpinTurnDeg = 170;

export function setMountainSeed(seed: number) {
  const s = Math.floor(seed) | 0;
  offX = ((Math.abs(s) * 13.73) % 900) + 100;
  offZ = ((Math.abs(s) * 29.17) % 900) + 100;
  pRng = makeRng(s ^ 0x51a7);
  hRng = makeRng((s * 3) ^ 0x9e37);
  riverPhase = 0.4 + pRng() * 4.5;

  cliffBands = [];
  pathNodes = [];
  buckets.clear();
  hazards = [];
  hazardBuckets.clear();
  waterPits = [];
  pitBuckets.clear();
  hazardCursorS = 32;
  lastHazardKind = null;

  riverXs = [];
  riverYs = [];
  riverWs = [];
  riverMacroX = 0;

  genMode = 'normal';
  segRem = 26;
  segTargetYaw = 0;
  segCurveRate = 0.14;
  segTurnDeg = 0;
  lastSign = pRng() < 0.5 ? -1 : 1;

  ensureWorldToZ(-280);
}

/** Strict 3-stage world builder: Path -> River -> Unified Non-Overlapping Hazards. */
export function ensureWorldToZ(minZ: number) {
  ensurePathToZ(minZ);
  ensureRiverToDist(Math.max(40, -minZ + 60));
  if (pathNodes.length > 25) {
    ensureHazardsToS(pathNodes[pathNodes.length - 1].s - 18);
  }
}

function ensureCliffBands(maxDistZ: number) {
  let cursor = cliffBands.length === 0 ? 118 : cliffBands[cliffBands.length - 1].dBot + 88 + pRng() * 52;
  while (cursor < maxDistZ + 120) {
    const len = 24 + pRng() * 18;
    const extraGrade = 0.65 + pRng() * 0.28;
    cliffBands.push({ dTop: cursor, dBot: cursor + len, extraGrade });
    cursor += len + 88 + pRng() * 55;
  }
}

function cliffExtraDropAtDist(d: number): number {
  if (d <= 0) return 0;
  ensureCliffBands(d);
  let total = 0;
  const r = 0.16;
  for (let i = 0; i < cliffBands.length; i++) {
    const b = cliffBands[i];
    if (d <= b.dTop) break;
    const L = b.dBot - b.dTop;
    if (d >= b.dBot) {
      total += b.extraGrade * L * (1 - r);
    } else {
      const u = (d - b.dTop) / L;
      let area = 0;
      if (u < r) {
        area = 0.5 * u - (r / (2 * Math.PI)) * Math.sin((Math.PI * u) / r);
      } else if (u < 1 - r) {
        area = 0.5 * r + (u - r);
      } else {
        const v = (u - (1 - r)) / r;
        area = (1 - 1.5 * r) + r * (0.5 * v + Math.sin(Math.PI * v) / (2 * Math.PI));
      }
      total += b.extraGrade * L * area;
    }
  }
  return total;
}

function activeCliffBandAtZ(wz: number): CliffBand | null {
  const d = -wz;
  if (d < 0) return null;
  ensureCliffBands(d);
  for (let i = 0; i < cliffBands.length; i++) {
    const b = cliffBands[i];
    if (d < b.dTop - 3) return null;
    if (d >= b.dTop - 3 && d <= b.dBot - 2) return b;
  }
  return null;
}

function rawMountainBase(wx: number, wz: number, includeMicro: boolean): number {
  const x = wx + offX;
  const z = wz + offZ;
  const distDown = Math.max(0, -wz);

  const baseDescent = 820 - distDown * cfg.mountainGrade - cliffExtraDropAtDist(distDown);

  const macroRidge = ridgedFbm2(x * 0.0056, z * 0.0048, 3);
  const macroBowl  = fbm2(x * 0.0042 + 11.3, z * 0.0042 - 7.1, 2);
  const macroH = (macroRidge - 0.42) * 46.0 + (macroBowl - 0.5) * 24.0;

  const medRidge = ridgedFbm2(x * 0.019 + 3.1, z * 0.016 - 5.4, 3);
  const medH = (medRidge - 0.45) * 8.8;

  const micro = includeMicro ? (fbm2(x * 0.075, z * 0.075, 2) - 0.5) * 1.1 : 0;
  const spawnCalm = THREE.MathUtils.clamp((distDown - 4) / 22, 0, 1);

  return baseDescent + (macroH + medH + micro) * (0.28 + 0.72 * spawnCalm);
}

function registerNodeInBucket(node: PathNode, idx: number) {
  const bz = Math.floor(-node.z / BUCKET_Z);
  let b = buckets.get(bz);
  if (!b) {
    b = { minX: node.x, maxX: node.x, indices: [] };
    buckets.set(bz, b);
  } else {
    if (node.x < b.minX) b.minX = node.x;
    if (node.x > b.maxX) b.maxX = node.x;
  }
  b.indices.push(idx);
}

function ensurePathToZ(minZ: number) {
  if (pathNodes.length === 0) {
    const startNode: PathNode = {
      s: 0, x: 0, y: rawMountainBase(0, 0, false), z: 0,
      yaw: 0, dip: 0, turnDeg: 0, isSwitchback: false, isTurnApex: false,
    };
    pathNodes.push(startNode);
    registerNodeInBucket(startNode, 0);
  }

  let safety = 0;
  while (pathNodes[pathNodes.length - 1].z > minZ - 48 && safety < 4000) {
    safety++;
    const prev = pathNodes[pathNodes.length - 1];
    const s = prev.s + 1;
    const inBand = activeCliffBandAtZ(prev.z) !== null;

    let yaw = prev.yaw;
    let isSwitchback = false;
    let isTurnApex = false;
    let turnDeg = segTurnDeg;

    if (genMode === 'normal') {
      if (inBand) {
        genMode = 'traverse';
        lastSign = prev.yaw >= 0 ? 1 : -1;
        const travDeg = 78 + pRng() * 8;
        segTargetYaw = lastSign * (travDeg * Math.PI) / 180;
        segRem = 18 + pRng() * 14;
        segTurnDeg = Math.round(travDeg * 2);
        isTurnApex = true;
      } else {
        if (segRem <= 0) {
          lastSign = -lastSign;
          const deg = 22 + pRng() * 32;
          segTargetYaw = lastSign * (deg * Math.PI) / 180;
          // Generous clean straightaways (30..44m) so obstacles sit cleanly between turns!
          segRem = 30 + pRng() * 14;
          segCurveRate = 0.16;
          segTurnDeg = Math.round(deg);
          isTurnApex = true;
        }
        yaw = prev.yaw + (segTargetYaw - prev.yaw) * segCurveRate;
        yaw = THREE.MathUtils.clamp(yaw, -(58 * Math.PI) / 180, (58 * Math.PI) / 180);
        segRem -= 1;
        turnDeg = segTurnDeg;
      }
    }

    if (genMode === 'traverse') {
      isSwitchback = true;
      yaw = prev.yaw + (segTargetYaw - prev.yaw) * 0.24;
      segRem -= 1;
      turnDeg = segTurnDeg;

      if (segRem <= 0) {
        if (inBand) {
          genMode = 'hairpin';
          lastSign = -lastSign;
          const nextTravDeg = 76 + pRng() * 10;
          hairpinNextYaw = lastSign * (nextTravDeg * Math.PI) / 180;
          const radius = 3.6 + pRng() * 1.0;
          hairpinRate = (1 / radius) * lastSign;
          hairpinTurnDeg = Math.round((Math.abs(hairpinNextYaw - yaw) * 180) / Math.PI);
          segTurnDeg = hairpinTurnDeg;
          isTurnApex = true;
        } else {
          genMode = 'normal';
          const exitDeg = 22 + pRng() * 22;
          lastSign = -lastSign;
          segTargetYaw = lastSign * (exitDeg * Math.PI) / 180;
          segRem = 30 + pRng() * 14;
          segCurveRate = 0.14;
          segTurnDeg = Math.round(exitDeg);
          isTurnApex = true;
        }
      }
    } else if (genMode === 'hairpin') {
      isSwitchback = true;
      turnDeg = hairpinTurnDeg;
      yaw = prev.yaw + hairpinRate;

      if ((hairpinRate > 0 && yaw >= hairpinNextYaw) || (hairpinRate < 0 && yaw <= hairpinNextYaw)) {
        yaw = hairpinNextYaw;
        if (inBand) {
          genMode = 'traverse';
          segTargetYaw = hairpinNextYaw;
          segRem = 17 + pRng() * 15;
        } else {
          genMode = 'normal';
          const exitDeg = 22 + pRng() * 24;
          segTargetYaw = lastSign * (exitDeg * Math.PI) / 180;
          segRem = 28 + pRng() * 14;
          segCurveRate = 0.14;
          segTurnDeg = Math.round(exitDeg);
        }
      }
    }

    const x = prev.x - Math.sin(yaw);
    const z = prev.z - Math.cos(yaw);

    const rawCenterY = rawMountainBase(x, z, false);
    let y: number;
    if (isSwitchback) {
      const blended = prev.y * 0.48 + rawCenterY * 0.52;
      const minStepY = prev.y - (genMode === 'hairpin' ? 0.92 : 0.42);
      const maxStepY = prev.y - 0.06;
      y = THREE.MathUtils.clamp(blended, minStepY, maxStepY);
      y = THREE.MathUtils.clamp(y, rawCenterY - 4.8, rawCenterY + 3.2);
    } else {
      y = prev.y * 0.28 + rawCenterY * 0.72;
    }

    const node: PathNode = { s, x, y, z, yaw, dip: 0, turnDeg, isSwitchback, isTurnApex };
    const idx = pathNodes.length;
    pathNodes.push(node);
    registerNodeInBucket(node, idx);
  }
}

function ensureRiverToDist(maxDist: number) {
  const need = Math.max(20, Math.ceil(maxDist) + 60);
  if (riverXs.length >= need) return;
  ensurePathToZ(-need - 20);

  if (riverXs.length === 0) {
    riverMacroX = 0;
    const rx0 = 11.5;
    riverXs.push(rx0);
    riverYs.push(terrainBeforeRiver(rx0, 0) - 0.24);
    riverWs.push(WORLD.riverHalfWidth);
  }

  while (riverXs.length < need) {
    const k = riverXs.length;
    const wz = -k;
    const bz = Math.floor(k / BUCKET_Z);
    const b = buckets.get(bz);
    if (b) {
      const midX = (b.minX + b.maxX) * 0.5;
      riverMacroX += (midX - riverMacroX) * 0.018;
    }

    const meander = Math.cos(k * 0.024 + riverPhase) * 9.5 + Math.sin(k * 0.011) * 4.5;
    const rx = riverMacroX + meander;

    const bankY = terrainBeforeRiver(rx, wz);
    const prevY = riverYs[k - 1];
    let ry = Math.min(bankY - 0.22, prevY - 0.05);
    ry = Math.max(ry, bankY - 0.85);

    const widthWave = Math.sin(k * 0.055 + riverPhase) * 0.22;
    const hw = THREE.MathUtils.clamp(WORLD.riverHalfWidth + widthWave, 0.90, 1.45);

    riverXs.push(rx);
    riverYs.push(ry);
    riverWs.push(hw);
  }
}

function registerHazard(h: TrailHazard) {
  const idx = hazards.length;
  hazards.push(h);
  const bz = Math.floor(-h.z / BUCKET_Z);
  let arr = hazardBuckets.get(bz);
  if (!arr) {
    arr = [];
    hazardBuckets.set(bz, arr);
  }
  arr.push(idx);
}

function registerPit(pit: WaterPit) {
  const idx = waterPits.length;
  waterPits.push(pit);
  const bzMin = Math.floor(-(pit.z + pit.radius + 4) / BUCKET_Z);
  const bzMax = Math.floor(-(pit.z - pit.radius - 4) / BUCKET_Z);
  for (let bz = bzMin; bz <= bzMax; bz++) {
    let arr = pitBuckets.get(bz);
    if (!arr) {
      arr = [];
      pitBuckets.set(bz, arr);
    }
    arr.push(idx);
  }
}

/**
 * Checks whether a 20m stretch centered at `sIdx` is genuinely straight and safe for a single obstacle:
 * - Zero switchbacks
 * - Zero turn apexes within ±turnSafeBuffer meters
 * - Minimal yaw bend across the entire window
 */
function isStraightForObstacle(sIdx: number): boolean {
  const buf = cfg.turnSafeBuffer;
  if (sIdx < buf + 6 || sIdx + buf >= pathNodes.length) return false;
  const center = pathNodes[sIdx];
  if (center.isSwitchback) return false;

  for (let k = sIdx - buf; k <= sIdx + buf; k++) {
    const n = pathNodes[k];
    if (n.isSwitchback || n.isTurnApex) return false;
    if (Math.abs(n.yaw - center.yaw) > 0.20) return false;
  }

  // Check local downhill grade so we don't spawn obstacles on sheer cliff-locked walls
  const prev = pathNodes[sIdx - 1];
  const next = pathNodes[sIdx + 1];
  const grade = (prev.y - next.y) * 0.5;
  if (grade > cfg.cliffLockGrade - 0.15) return false;

  return true;
}

/**
 * Unified chronological hazard planner:
 * - Strictly ONE obstacle at a time (never two at once!)
 * - Strictly on clean straightaways (never at turns!)
 * - Never puts a water pond inside or near the river!
 * - Smooth difficulty progression: wide simple jumps early -> slides & ponds -> tighter gap -> caps at rampDist!
 */
function ensureHazardsToS(maxS: number) {
  const limit = Math.min(Math.floor(maxS), pathNodes.length - cfg.turnSafeBuffer - 3);
  while (hazardCursorS < limit) {
    const s = Math.floor(hazardCursorS);

    if (!isStraightForObstacle(s)) {
      hazardCursorS += 2;
      continue;
    }

    const node = pathNodes[s];
    const rvCenter = riverEvalAt(node.x, node.z);
    // Never place ANY trail obstacle inside or right next to the flowing river!
    if (rvCenter.dist < rvCenter.halfW + 4.8) {
      hazardCursorS += 4;
      continue;
    }

    // Progressive difficulty factor: 0.0 at start -> 1.0 at cfg.rampDist -> capped at 1.0 forever!
    const prog = THREE.MathUtils.clamp(s / cfg.rampDist, 0, 1);

    // Distinct progressive introduction of obstacle types:
    // Early (<70m): clean jump obstacles (fallen tree / landslide)
    // Mid (70..125m): introduces wide-open slide obstacles (rock arch / propped cedar trunk)
    // Later (>=125m): full set including dodgeable stone-rimmed water ponds!
    let pool: HazardKind[];
    if (s < 70) {
      pool = ['log', 'landslide'];
    } else if (s < 125) {
      pool = ['log', 'landslide', 'slideArch', 'slideTree'];
    } else {
      pool = ['log', 'landslide', 'slideArch', 'slideTree', 'pit'];
    }

    // Avoid repeating the exact same obstacle back-to-back so every hazard feels distinct
    const choices = pool.length > 1 ? pool.filter(k => k !== lastHazardKind) : pool;
    let kind = choices[Math.floor(hRng() * choices.length)];

    const prevN = pathNodes[s - 1];
    const nextN = pathNodes[s + 1];
    const grade = Math.max(0, (prevN.y - nextN.y) * 0.5);

    if (kind === 'pit') {
      const side: -1 | 1 = hRng() < 0.5 ? -1 : 1;
      const rx = Math.cos(node.yaw);
      const rz = -Math.sin(node.yaw);
      const px = node.x + rx * side * 0.95;
      const pz = node.z + rz * side * 0.95;
      const pitRadius = WORLD.pitRadius + (hRng() - 0.5) * 0.14;
      const rvPit = riverEvalAt(px, pz);

      // Strict guarantee: NEVER place a water pond near the river!
      if (rvPit.dist < rvPit.halfW + pitRadius + 5.5) {
        kind = lastHazardKind === 'log' ? 'slideArch' : 'log';
      } else {
        const baseY = node.y - 0.04;
        registerPit({
          id: waterPits.length,
          s,
          x: px,
          z: pz,
          baseY,
          waterY: baseY - 0.22,
          radius: pitRadius,
          side,
        });
        registerHazard({
          id: hazards.length,
          kind: 'pit',
          s,
          x: px,
          z: pz,
          yaw: node.yaw,
          grade,
          side,
          radius: pitRadius,
        });
        lastHazardKind = 'pit';
        const baseGap = THREE.MathUtils.lerp(cfg.obstacleGapEasy, cfg.obstacleGapHard, prog);
        hazardCursorS = s + baseGap + hRng() * 9.0;
        continue;
      }
    }

    registerHazard({
      id: hazards.length,
      kind,
      s,
      x: node.x,
      z: node.z,
      yaw: node.yaw,
      grade,
      side: 0,
      radius: kind === 'landslide' ? 1.12 : 1.05,
    });
    lastHazardKind = kind;

    // Guaranteed clean spacing before the next obstacle (starts wide, gets tighter, then caps!)
    const baseGap = THREE.MathUtils.lerp(cfg.obstacleGapEasy, cfg.obstacleGapHard, prog);
    hazardCursorS = s + baseGap + hRng() * 9.0;
  }
}

export function sampleRiverAtZ(wz: number): RiverSample {
  const d = Math.max(0, -wz);
  ensureRiverToDist(d + 4);
  const i0 = Math.floor(d);
  const f = d - i0;
  const x0 = riverXs[i0], x1 = riverXs[i0 + 1];
  const y0 = riverYs[i0], y1 = riverYs[i0 + 1];
  const w0 = riverWs[i0], w1 = riverWs[i0 + 1];

  const dx = x1 - x0;
  const stepLen = Math.hypot(1, dx);
  return {
    x: x0 + dx * f,
    dx,
    bedY: y0 + (y1 - y0) * f,
    halfW: w0 + (w1 - w0) * f,
    grade: Math.max(0, (y0 - y1) / stepLen),
  };
}

export function samplePathAtArc(s: number): PathNode {
  const sc = Math.max(0, s);
  const needIdx = Math.ceil(sc) + 4;
  while (pathNodes.length <= needIdx) {
    ensurePathToZ(pathNodes[pathNodes.length - 1].z - 40);
  }
  const i0 = Math.floor(sc);
  const f = sc - i0;
  const a = pathNodes[i0];
  const b = pathNodes[i0 + 1];
  const lerp = (u: number, v: number) => u + (v - u) * f;
  return {
    s: sc,
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    z: lerp(a.z, b.z),
    yaw: lerp(a.yaw, b.yaw),
    dip: lerp(a.dip, b.dip),
    turnDeg: a.turnDeg,
    isSwitchback: a.isSwitchback || b.isSwitchback,
    isTurnApex: a.isTurnApex,
  };
}

export function queryNearestPath(wx: number, wz: number, hintS = -1): NearestPathResult {
  ensurePathToZ(wz - 12);
  const bz0 = Math.floor(-wz / BUCKET_Z);

  let bestD2 = 1e9;
  let bestIdx = 0;
  let bestT = 0;
  const maxCheckDist = hintS >= 0 ? 40 : 6.0;

  for (let bz = bz0 - 1; bz <= bz0 + 1; bz++) {
    const b = buckets.get(bz);
    if (!b) continue;
    if (wx < b.minX - maxCheckDist || wx > b.maxX + maxCheckDist) continue;

    const list = b.indices;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      if (i >= pathNodes.length - 1) continue;
      const a = pathNodes[i];
      if (hintS >= 0 && Math.abs(a.s - hintS) > 22) continue;

      const c = pathNodes[i + 1];
      const abx = c.x - a.x;
      const abz = c.z - a.z;
      const abLen2 = abx * abx + abz * abz || 1;
      const t = THREE.MathUtils.clamp(((wx - a.x) * abx + (wz - a.z) * abz) / abLen2, 0, 1);
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dx = wx - px;
      const dz = wz - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
        bestT = t;
      }
    }
  }

  if (bestD2 > 1e8 && hintS >= 0) {
    return queryNearestPath(wx, wz, -1);
  }

  if (bestD2 > 1e8) {
    return { dist: 99, s: 0, x: wx, y: 0, z: wz, yaw: 0, dip: 0, turnDeg: 0, isSwitchback: false };
  }

  const a = pathNodes[bestIdx];
  const b = pathNodes[bestIdx + 1];
  const lerp = (u: number, v: number) => u + (v - u) * bestT;
  return {
    dist: Math.sqrt(bestD2),
    s: lerp(a.s, b.s),
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    z: lerp(a.z, b.z),
    yaw: lerp(a.yaw, b.yaw),
    dip: lerp(a.dip, b.dip),
    turnDeg: a.turnDeg,
    isSwitchback: a.isSwitchback || b.isSwitchback,
  };
}

export function getPathNodesInBox(x0: number, x1: number, z0: number, z1: number): PathNode[] {
  ensureWorldToZ(Math.min(z0, z1) - 10);
  const bzMin = Math.floor(-Math.max(z0, z1) / BUCKET_Z) - 1;
  const bzMax = Math.floor(-Math.min(z0, z1) / BUCKET_Z) + 1;
  const out: PathNode[] = [];

  for (let bz = bzMin; bz <= bzMax; bz++) {
    const b = buckets.get(bz);
    if (!b) continue;
    if (b.maxX < x0 - 4 || b.minX > x1 + 4) continue;
    for (let k = 0; k < b.indices.length; k++) {
      const n = pathNodes[b.indices[k]];
      if (n.x >= x0 - 3 && n.x <= x1 + 3 && n.z >= z0 - 2 && n.z <= z1 + 2) {
        out.push(n);
      }
    }
  }
  return out;
}

export function getHazardsInBox(x0: number, x1: number, z0: number, z1: number): TrailHazard[] {
  ensureWorldToZ(Math.min(z0, z1) - 12);
  const bzMin = Math.floor(-Math.max(z0, z1) / BUCKET_Z) - 1;
  const bzMax = Math.floor(-Math.min(z0, z1) / BUCKET_Z) + 1;
  const out: TrailHazard[] = [];

  for (let bz = bzMin; bz <= bzMax; bz++) {
    const arr = hazardBuckets.get(bz);
    if (!arr) continue;
    for (let k = 0; k < arr.length; k++) {
      const h = hazards[arr[k]];
      if (h.x >= x0 && h.x < x1 && h.z >= z0 && h.z < z1) out.push(h);
    }
  }
  return out;
}

export function queryNearestPit(wx: number, wz: number): { pit: WaterPit | null; dist: number } {
  if (wz > 6) return { pit: null, dist: 99 };
  ensureWorldToZ(wz - 12);
  const bz = Math.floor(-wz / BUCKET_Z);
  let bestPit: WaterPit | null = null;
  let bestD = 99;

  for (let b = bz - 1; b <= bz + 1; b++) {
    const arr = pitBuckets.get(b);
    if (!arr) continue;
    for (let k = 0; k < arr.length; k++) {
      const p = waterPits[arr[k]];
      const d = Math.hypot(wx - p.x, wz - p.z);
      if (d < bestD) {
        bestD = d;
        bestPit = p;
      }
    }
  }
  return { pit: bestPit, dist: bestD };
}

export function getPitsInBox(x0: number, x1: number, z0: number, z1: number): WaterPit[] {
  ensureWorldToZ(Math.min(z0, z1) - 12);
  const bzMin = Math.floor(-Math.max(z0, z1) / BUCKET_Z) - 1;
  const bzMax = Math.floor(-Math.min(z0, z1) / BUCKET_Z) + 1;
  const seen = new Set<number>();
  const out: WaterPit[] = [];

  for (let bz = bzMin; bz <= bzMax; bz++) {
    const arr = pitBuckets.get(bz);
    if (!arr) continue;
    for (let k = 0; k < arr.length; k++) {
      const id = arr[k];
      if (seen.has(id)) continue;
      seen.add(id);
      const p = waterPits[id];
      if (p.x >= x0 && p.x < x1 && p.z >= z0 && p.z < z1) out.push(p);
    }
  }
  return out;
}

function terrainBeforeRiver(wx: number, wz: number): number {
  const rawY = rawMountainBase(wx, wz, true);
  if (wz > 4) return rawY;

  const np = queryNearestPath(wx, wz);
  const hw = WORLD.trailHalfWidth;
  const blendW = np.isSwitchback ? 2.15 : 3.2;

  if (np.dist >= hw + blendW) return rawY;

  const uTrail = Math.min(1, np.dist / hw);
  const trailFloor = np.y - np.dip + uTrail * uTrail * 0.06;

  if (np.dist <= hw) return trailFloor;

  const t = (np.dist - hw) / blendW;
  const s = t * t * (3 - 2 * t);
  return THREE.MathUtils.lerp(trailFloor, rawY, s);
}

function riverEvalAt(wx: number, wz: number): { dist: number; halfW: number; bedY: number; grade: number } {
  if (wz > 6) return { dist: 99, halfW: WORLD.riverHalfWidth, bedY: -999, grade: 0 };
  const d = Math.max(0, -wz);
  ensureRiverToDist(d + 2);
  const i0 = Math.floor(d);
  const f = d - i0;
  const x0 = riverXs[i0], x1 = riverXs[i0 + 1];
  const y0 = riverYs[i0], y1 = riverYs[i0 + 1];
  const w0 = riverWs[i0], w1 = riverWs[i0 + 1];

  const rx = x0 + (x1 - x0) * f;
  const dx = x1 - x0;
  const invSec = 1 / Math.hypot(1, dx);
  return {
    dist: Math.abs(wx - rx) * invSec,
    halfW: w0 + (w1 - w0) * f,
    bedY: y0 + (y1 - y0) * f,
    grade: Math.max(0, (y0 - y1) * invSec),
  };
}

export function mountainHeightOnly(wx: number, wz: number): number {
  let h = terrainBeforeRiver(wx, wz);
  if (wz > 4) return h;

  // 1. Shallow natural stream channel
  const rv = riverEvalAt(wx, wz);
  const erodeW = rv.halfW + 2.4;
  if (rv.dist < erodeW) {
    const u = rv.dist / erodeW;
    const dip = Math.pow(Math.cos(u * Math.PI * 0.5), 1.65) * 0.42;
    h -= dip;
  }

  // 2. Clean sunken Water Pit basin with a flat leveled rim plateau (eliminates jagged spikes!)
  const { pit, dist } = queryNearestPit(wx, wz);
  if (pit && dist < pit.radius + 3.4) {
    const rimOuter = pit.radius + 0.65;
    if (dist <= pit.radius) {
      const u = dist / pit.radius;
      return pit.baseY - 1.25 * (1 - u * u);
    }
    if (dist <= rimOuter) {
      return pit.baseY;
    }
    const t = (dist - rimOuter) / (pit.radius + 3.4 - rimOuter);
    const smooth = t * t * (3 - 2 * t);
    return THREE.MathUtils.lerp(pit.baseY, h, smooth);
  }

  return h;
}

export function sampleMountain(wx: number, wz: number): MountainSample {
  const eps = 0.70;
  const y = mountainHeightOnly(wx, wz);
  const yL = mountainHeightOnly(wx - eps, wz);
  const yR = mountainHeightOnly(wx + eps, wz);
  const yB = mountainHeightOnly(wx, wz + eps);
  const yF = mountainHeightOnly(wx, wz - eps);

  const dhdx = (yR - yL) / (2 * eps);
  const dhdz = (yB - yF) / (2 * eps);

  const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
  const nx = -dhdx * invLen;
  const ny = 1 * invLen;
  const nz = -dhdz * invLen;

  const slope = Math.hypot(dhdx, dhdz);
  const avgNbr = (yL + yR + yB + yF) * 0.25;
  const ridge = THREE.MathUtils.clamp(0.5 + (y - avgNbr) * 1.5, 0, 1);

  const np = wz <= 4 ? queryNearestPath(wx, wz) : null;
  const rv = riverEvalAt(wx, wz);
  const { pit, dist: pitD } = queryNearestPit(wx, wz);
  const pitDepth = pit && pitD < pit.radius + 0.85
    ? THREE.MathUtils.clamp(1 - pitD / (pit.radius + 0.85), 0, 1)
    : 0;

  return {
    y, nx, ny, nz, slope, ridge,
    perpTrail: np ? np.dist : 99,
    dipDepth: np ? np.dip : 0,
    riverDist: rv.dist,
    riverHalfW: rv.halfW,
    riverGrade: rv.grade,
    pitDepth,
    inSwitchback: np ? (np.isSwitchback && np.dist < WORLD.trailHalfWidth + 2.8) : false,
  };
}
