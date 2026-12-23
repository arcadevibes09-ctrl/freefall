import * as THREE from 'three';
import { fillCol, merge, xform } from '../../gfx/geo';
import type { WildProp } from './types';

export const log: WildProp = {
  id: 'log', act: 'jump', r: 1.05, h: 0.44, liftY: -0.04, mat: 'bark',
  geo: () => fillCol(merge([
    xform(new THREE.CylinderGeometry(0.18, 0.28, 4.4, 7, 4), 0, 0.22, 0, 0, 0, Math.PI * 0.5),
    xform(new THREE.CylinderGeometry(0.05, 0.10, 0.9, 7, 2), -1.35, 0.36, 0.22, 0.4, 0.3, 0.9),
    xform(new THREE.CylinderGeometry(0.04, 0.09, 0.8, 7, 2),  1.25, 0.34, -0.20, -0.5, 0.2, -1.0),
    xform(new THREE.CylinderGeometry(0.14, 0.36, 0.8, 7, 2), -2.05, 0.26, 0.04, 0.2, 0.4, 1.45),
  ]), 0.80, 0.72, 0.64),
};
