import type * as THREE from 'three';

export type Family = 'wild' | 'street' | 'stair';
export type Act = 'jump' | 'slide' | 'left' | 'right';

export interface PathCard {
  id: string;
  family: Family;
  variant: string;
  biomeIdx?: number;
  title: string;
  subtitle: string;
  accent: string;
  unlockDist: number;
}

export interface PostOpts {
  mode: 0 | 1; // 0 = dark ACES (street/stair), 1 = sunlit filmic (wild)
  bloom: number;
  vig: number;
  warp: number;
  grain: number;
  sat: number;
  tint: [number, number, number];
}

export interface Telemetry {
  dist: number;
  speed: number;
  zone: string;
  danger: number;
  cue: string;
  lives: number;
  maxLives: number;
  paused: boolean;
}

export interface PathWorld {
  readonly scene: THREE.Scene;
  readonly cam: THREE.PerspectiveCamera;
  readonly post: PostOpts;
  init(card: PathCard): void;
  act(a: Act): void;
  step(dt: number, raw: number, t: number): Telemetry;
  resize?(w: number, h: number, pr: number): void;
  reset(): void;
  dispose(): void;
}
