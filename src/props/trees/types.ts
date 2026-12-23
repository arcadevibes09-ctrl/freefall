import type * as THREE from 'three';

export interface TreeSpec {
  id: string;
  r: number;
  h: number;
  trunk: () => THREE.BufferGeometry;
  canopy?: () => THREE.BufferGeometry;
}
