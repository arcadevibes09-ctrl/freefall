import type { WildPropId } from '../../../props/wild';

export type HazardKind = WildPropId | 'pit';

export interface Hazard {
  id: number; kind: HazardKind; s: number;
  x: number; z: number; yaw: number; grade: number; side: -1 | 0 | 1; r: number;
}

export interface WaterPit {
  id: number; s: number; x: number; z: number;
  baseY: number; waterY: number; r: number; side: -1 | 1;
}

export interface PathNode {
  s: number; x: number; y: number; z: number; yaw: number;
  dip: number; turnDeg: number; isSw: boolean; isApex: boolean;
}

export interface NearPath {
  dist: number; s: number; x: number; y: number; z: number; yaw: number;
  dip: number; turnDeg: number; isSw: boolean;
}

export interface RiverSample {
  x: number; dx: number; bedY: number; halfW: number; grade: number;
}

export interface MtnSample {
  y: number; nx: number; ny: number; nz: number; slope: number; ridge: number;
  perpTrail: number; dip: number; riverD: number; riverW: number; riverG: number;
  pitD: number; inSw: boolean;
}
