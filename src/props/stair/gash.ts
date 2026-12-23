import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { merge, xform } from '../../gfx/geo';

let geo: THREE.BufferGeometry | null = null;
let mat: THREE.MeshStandardMaterial | null = null;
let holeGeo: THREE.CircleGeometry | null = null;
let holeMat: THREE.MeshBasicMaterial | null = null;

export function buildGash(): THREE.Group {
  if (!geo || !mat || !holeGeo || !holeMat) {
    const rng = new Rng(7741), chunks: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng.range(-0.2, 0.2), r = rng.range(0.07, 0.24), cw = rng.range(0.035, 0.085);
      chunks.push(xform(new THREE.BoxGeometry(cw, rng.range(0.06, 0.16), rng.range(0.06, 0.15)), -cw * 0.36, Math.sin(a) * r * 1.15, Math.cos(a) * r, rng.range(-0.5, 0.5), rng.range(-0.4, 0.4), rng.range(-0.5, 0.5)));
    }
    geo = merge(chunks);
    mat = new THREE.MeshStandardMaterial({ color: 0x2c2825, roughness: 0.94, metalness: 0.04 });
    holeGeo = new THREE.CircleGeometry(0.18, 12);
    holeMat = new THREE.MeshBasicMaterial({ color: 0x050404, side: THREE.DoubleSide });
  }
  const g = new THREE.Group();
  const h = new THREE.Mesh(holeGeo, holeMat); h.rotation.y = -Math.PI / 2; h.position.x = -0.012;
  const r = new THREE.Mesh(geo, mat);
  h.frustumCulled = r.frustumCulled = false;
  g.add(h, r);
  return g;
}
