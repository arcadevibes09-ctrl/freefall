import * as THREE from 'three';
import { fillCol, merge, xform } from '../../gfx/geo';
import type { WildProp } from './types';

export const hangTree: WildProp = {
  id: 'hangTree', act: 'slide', r: 1.10, h: 1.45, liftY: 0.14, mat: 'bark',
  geo: () => fillCol(merge([
    xform(new THREE.CylinderGeometry(0.18, 0.25, 5.4, 7, 4),  0.00, 1.68, 0, 0, 0, Math.PI * 0.5 + 0.03),
    xform(new THREE.CylinderGeometry(0.18, 0.34, 3.0, 7, 2), -2.30, 0.35, 0, 0, 0, -0.10),
    xform(new THREE.CylinderGeometry(0.15, 0.26, 2.9, 7, 2),  2.30, 0.30, 0, 0, 0,  0.12),
  ]), 0.80, 0.72, 0.64),
  extraGeo: () => {
    const xs = [-1.5, -0.7, 0.1, 0.9, 1.6];
    return fillCol(merge(xs.map((x, i) => {
      const p = new THREE.PlaneGeometry(1.25, 1.15);
      p.translate(0, 0.58, 0);
      return xform(p, x, 1.78, i % 2 === 0 ? 0.14 : -0.14, i % 2 === 0 ? 0.18 : -0.18, i * 0.6, (i - 2) * 0.15);
    })), 0.95, 0.95, 0.95);
  },
};
