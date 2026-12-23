import * as THREE from 'three';
import { clamp, lerp } from '../../core/math';
import { Rng } from '../../core/rng';
import { merge } from '../../gfx/geo';
import type { TreeSpec } from './types';

function trunkGeo() {
  const g = new THREE.CylinderGeometry(0.05, 0.28, 7.8, 7).toNonIndexed();
  g.translate(0, 2.5, 0);
  const p = g.attributes.position as THREE.BufferAttribute, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = lerp(0.72, 1.02, clamp((p.getY(i) + 1.2) / 9, 0, 1));
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

/** Sculpted alpine spruce bough tier with drooping star-fluted branches (not a toy cone). */
function boughTier(y: number, r: number, h: number, pts: number, rot: number, rng: Rng) {
  const g = new THREE.ConeGeometry(r, h, pts * 2, 2, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), py = p.getY(i), z = p.getZ(i);
    const rad = Math.hypot(x, z);
    if (rad > 0.05) {
      const a = Math.atan2(z, x);
      const lobe = 0.78 + 0.26 * Math.cos(a * pts + rot) + 0.10 * Math.sin(a * (pts - 1) - rot);
      const droop = py < 0 ? -0.22 * (lobe - 0.7) : 0;
      x *= lobe + rng.range(-0.04, 0.04);
      z *= lobe + rng.range(-0.04, 0.04);
      py += droop;
    }
    p.setXYZ(i, x, py + y, z);
  }
  const ni = g.toNonIndexed(); g.dispose();
  ni.computeVertexNormals();
  const np = ni.attributes.position as THREE.BufferAttribute, col = new Float32Array(np.count * 3);
  for (let i = 0; i < np.count; i++) {
    const py = np.getY(i), rad = Math.hypot(np.getX(i), np.getZ(i));
    const s = lerp(0.74, 1.10, clamp((py - 1.2) / 7.2, 0, 1)) * (0.86 + 0.18 * clamp(rad / Math.max(0.2, r), 0, 1));
    col[i * 3] = s * 0.96; col[i * 3 + 1] = s; col[i * 3 + 2] = s * 0.94;
  }
  ni.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ni;
}

function canopyGeo() {
  const rng = new Rng(55201);
  const tiers = [
    [2.1, 2.05, 1.95, 7], [3.2, 1.80, 1.85, 7], [4.3, 1.52, 1.75, 6],
    [5.3, 1.24, 1.65, 6], [6.3, 0.96, 1.55, 5], [7.2, 0.68, 1.45, 5], [8.0, 0.42, 1.25, 5],
  ];
  return merge(tiers.map(([y, r, h, pts], i) => boughTier(y, r, h, pts, i * 2.399, rng)), true);
}

export const pine: TreeSpec = { id: 'pine', r: 0.36, h: 8.4, trunk: trunkGeo, canopy: canopyGeo };
