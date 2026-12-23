import * as THREE from 'three';
import { fillCol, merge, xform } from '../../gfx/geo';
import type { TreeSpec } from './types';

function trunkGeo() {
  const parts = [
    xform(new THREE.CylinderGeometry(0.06, 0.24, 6.2, 6), 0, 2.4, 0, 0.04, 0, -0.05),
    xform(new THREE.CylinderGeometry(0.02, 0.08, 1.8, 5), 0.55, 3.6, 0.15, 0.2, 0.4, -0.95),
    xform(new THREE.CylinderGeometry(0.02, 0.07, 1.5, 5), -0.48, 4.4, -0.18, -0.25, -0.3, 1.05),
    xform(new THREE.CylinderGeometry(0.02, 0.06, 1.1, 5), 0.30, 5.1, -0.22, -0.4, 0.6, -0.75),
  ];
  return fillCol(merge(parts), 0.74, 0.72, 0.68);
}

export const dead: TreeSpec = { id: 'dead', r: 0.30, h: 5.5, trunk: trunkGeo };
