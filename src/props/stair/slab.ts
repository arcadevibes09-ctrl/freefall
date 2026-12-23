import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { merge, norm, xform } from '../../gfx/geo';

let slabMesh: THREE.Mesh | null = null;
let trimMesh: THREE.Mesh | null = null;
const rebarMat = new THREE.MeshStandardMaterial({ color: 0x241e1c, roughness: 0.74, metalness: 0.45 });
const rubMat = new THREE.MeshStandardMaterial({ color: 0x555650, roughness: 0.95 });

export function setSlabMats(step: THREE.Material | null, trim: THREE.Material | null) {
  if (step && slabMesh) slabMesh.material = step;
  if (trim && trimMesh) trimMesh.material = trim;
}

export function buildSlab(W: number, D: number): THREE.Group {
  const H = 1.06, r = new Rng(3108);
  const splits = [
    { x0: -W * 0.5, x1: -W * 0.14, dy: -0.02, rz: 0.035, rx: -0.02 },
    { x0: -W * 0.13, x1: W * 0.19, dy: 0.03, rz: -0.025, rx: 0.03 },
    { x0: W * 0.2, x1: W * 0.5, dy: -0.015, rz: -0.04, rx: -0.02 },
  ];
  const slabs: THREE.BufferGeometry[] = [], trims: THREE.BufferGeometry[] = [], rebs: THREE.BufferGeometry[] = [], rubs: THREE.BufferGeometry[] = [];
  for (const sp of splits) {
    const sw = sp.x1 - sp.x0, cx = (sp.x0 + sp.x1) * 0.5;
    const bx = new THREE.BoxGeometry(sw - 0.012, H, D * 1.08, 5, 5, 2), p = bx.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (Math.abs(x) > sw * 0.36 && y > H * 0.38) { y -= r.range(0.01, 0.055); z += r.range(-0.025, 0.025); }
      p.setXYZ(i, x, y - H * 0.5, z);
    }
    bx.computeVertexNormals();
    slabs.push(xform(norm(bx), cx, sp.dy, 0, sp.rx, 0, sp.rz));
    trims.push(xform(new THREE.BoxGeometry(sw * r.range(0.65, 0.95), 0.025, 0.038), cx + r.range(-0.03, 0.03), -0.014 + sp.dy, D * 0.53, sp.rx, 0, sp.rz));
  }
  for (let i = 0; i < 8; i++) {
    const rx = i < 4 ? (i < 2 ? -W * 0.135 : W * 0.195) + r.range(-0.02, 0.02) : r.range(-W * 0.42, W * 0.42);
    rebs.push(xform(new THREE.CylinderGeometry(0.011, 0.013, r.range(0.16, 0.32), 5), rx, i < 4 ? r.range(-0.14, 0.02) : -r.range(0.18, 0.52), D * 0.52, Math.PI / 2 + r.range(0.15, 0.55), r.range(-0.35, 0.35), 0));
  }
  for (let i = 0; i < 14; i++) {
    rubs.push(xform(new THREE.BoxGeometry(r.range(0.07, 0.19), r.range(0.04, 0.11), r.range(0.04, 0.09)), r.range(-W * 0.45, W * 0.45), -r.range(0.04, 0.58), D * 0.54, r.range(-0.4, 0.4), r.range(-0.4, 0.4), r.range(-0.4, 0.4)));
  }
  slabMesh = new THREE.Mesh(merge(slabs), new THREE.MeshStandardMaterial({ color: 0x707470, roughness: 0.85 }));
  trimMesh = new THREE.Mesh(merge(trims), new THREE.MeshStandardMaterial({ color: 0x5c5144, roughness: 0.84 }));
  const g = new THREE.Group();
  g.add(slabMesh, trimMesh, new THREE.Mesh(merge(rebs), rebarMat), new THREE.Mesh(merge(rubs), rubMat));
  return g;
}
