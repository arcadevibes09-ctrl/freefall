import * as THREE from 'three';
import { clamp } from '../../core/math';
import { merge } from '../../gfx/geo';
import { paint } from '../../gfx/paint';
import { taperedTube } from '../../gfx/tube';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function buildRib(): THREE.BufferGeometry {
  const parts = [taperedTube([V(0, 0, -0.14), V(0, 0.05, 0), V(0, 0.02, 0.14)], 0.022, 0.018, 7, 5, 0.1)];
  for (let r = 0; r < 5; r++) {
    const z = -0.11 + r * 0.055, sp = 0.11 + Math.sin((r / 4) * Math.PI) * 0.05;
    for (const s of [-1, 1]) {
      parts.push(taperedTube([V(0, 0.03, z), V(s * sp * 0.75, 0.11, z + 0.01), V(s * sp, 0.04, z + 0.025), V(s * sp * 0.55, -0.01, z + 0.03)], 0.012, 0.008, 7, 4, 0.05));
    }
  }
  return paint(merge(parts), (_x, y, _z, out) => out.setHex(0xc4b8a2).lerp(new THREE.Color(0x4a3f34), (1 - clamp(y / 0.12, 0, 1)) * 0.55));
}
