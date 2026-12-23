import * as THREE from 'three';
import { merge, xform } from '../../gfx/geo';

export const buildGrass = () => merge([0, 1, 2].map(i => {
  const p = new THREE.PlaneGeometry(0.92, 0.62, 1, 2);
  p.translate(0, 0.28, 0);
  return xform(p, 0, 0, 0, 0, (i / 3) * Math.PI, 0);
}));
