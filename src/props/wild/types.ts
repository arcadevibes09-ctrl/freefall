import type * as THREE from 'three';

export interface WildProp {
  id: string;
  act: 'jump' | 'slide';
  r: number;
  h: number;
  liftY: number;
  mat: 'rock' | 'landslide' | 'bark';
  geo: () => THREE.BufferGeometry;
  extraGeo?: () => THREE.BufferGeometry;
}
