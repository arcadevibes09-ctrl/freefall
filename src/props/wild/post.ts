import * as THREE from 'three';
import { fillCol, merge, xform } from '../../gfx/geo';

// Weathered timber trail post — blends naturally into the slope instead of flashing bright white
export const buildPost = () => merge([
  fillCol(xform(new THREE.BoxGeometry(0.11, 1.55, 0.11), 0, 0.48, 0, 0.04, 0, -0.03), 0.48, 0.41, 0.35),
  fillCol(xform(new THREE.BoxGeometry(0.52, 0.15, 0.045), 0.22, 1.06, 0, 0, 0, 0.03), 0.72, 0.67, 0.58),
], true);
