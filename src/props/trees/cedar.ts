import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { clamp, lerp } from '../../core/math';
import { merge } from '../../gfx/geo';
import type { TreeSpec } from './types';

function trunkGeo(): THREE.BufferGeometry {
  // Top ends at y = 6.7m — buried well inside the 8.6m crown so no stick ever pokes out
  const g = new THREE.CylinderGeometry(0.06, 0.30, 8.2, 7).toNonIndexed();
  g.translate(0, 2.6, 0);
  const pos = g.attributes.position as THREE.BufferAttribute, cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = lerp(0.70, 0.98, clamp((pos.getY(i) + 1.5) / 8.2, 0, 1));
    cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

function canopyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], rng = new Rng(81234);
  const ctr = new THREE.Vector3(0, 4.6, 0), v = new THREE.Vector3(), n = new THREE.Vector3();

  const tuft = (sz: number, pos: THREE.Vector3, rot: THREE.Euler, ao: number) => {
    const g = new THREE.PlaneGeometry(sz, sz).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(rot), new THREE.Vector3(1, 1, 1)));
    const pA = g.attributes.position as THREE.BufferAttribute, nA = g.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(pA.count * 3);
    for (let i = 0; i < pA.count; i++) {
      v.fromBufferAttribute(pA, i);
      n.subVectors(v, ctr); n.y = n.y * 0.55 + 0.95; n.normalize();
      nA.setXYZ(i, n.x, n.y, n.z);
      const s = lerp(0.76, 1.06, clamp((v.y - 1.2) / 7.2, 0, 1)) * ao;
      cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = s;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  };

  for (let t = 0; t < 6; t++) {
    const u = t / 5, y = 1.6 + u * 5.8;
    const rc = t < 3 ? 6 : t < 5 ? 5 : 4;
    const rad = lerp(1.75, 0.28, Math.pow(u, 0.85));
    const sz = lerp(2.85, 1.45, Math.pow(u, 0.72));
    for (let k = 0; k < rc; k++) {
      const a = t * 1.15 + (k / rc) * 6.283 + rng.range(-0.18, 0.18);
      const p = new THREE.Vector3(Math.cos(a) * rad, y + rng.range(-0.16, 0.16), Math.sin(a) * rad);
      tuft(sz, p, new THREE.Euler(0.32 + rng.range(-0.12, 0.12), a, rng.range(-0.14, 0.14), 'YXZ'), 0.95);
      tuft(sz * 0.9, p, new THREE.Euler(-0.24 + rng.range(-0.12, 0.12), a + 1.5, rng.range(-0.14, 0.14), 'YXZ'), 1.0);
    }
  }
  const top = new THREE.Vector3(0, 7.9, 0);
  tuft(1.45, top, new THREE.Euler(0.12, 0.2, 0, 'YXZ'), 1.04);
  tuft(1.45, top, new THREE.Euler(-0.12, 1.75, 0, 'YXZ'), 1.04);
  tuft(1.05, new THREE.Vector3(0, 8.45, 0), new THREE.Euler(0, 0.9, 0, 'YXZ'), 1.06);
  return merge(parts, true);
}

export const cedar: TreeSpec = { id: 'cedar', r: 0.42, h: 8.2, trunk: trunkGeo, canopy: canopyGeo };
