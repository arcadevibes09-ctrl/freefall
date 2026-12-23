import * as THREE from 'three';
import { clamp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { merge, norm, xform } from '../../gfx/geo';
import { taperedTube } from '../../gfx/tube';
import { moltenIronMat, moltenWoodMat } from '../../gfx/fx/molten';

export const AXE_LEN = 1.12;
export const AXE_DROP = 1.30;

function addLava(g: THREE.BufferGeometry, fn: (x: number, y: number) => number) {
  const p = g.attributes.position as THREE.BufferAttribute, a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = fn(p.getX(i), p.getY(i));
  g.setAttribute('aLava', new THREE.BufferAttribute(a, 1));
  return g;
}

export function buildHellAxe(): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 13; i++) {
    const lnk = new THREE.TorusGeometry(0.05, 0.016, 6, 10); lnk.scale(0.74, 1.28, 1);
    parts.push(addLava(xform(lnk, 0, THREE.MathUtils.lerp(0.06, -0.88, i / 12), 0, 0, i % 2 ? Math.PI / 2 : 0), (_x, y) => 0.22 + 0.58 * Math.max(clamp((y + 0.3) / 0.4, 0, 1), clamp((-0.68 - y) / 0.24, 0, 1))));
  }
  parts.push(addLava(xform(new THREE.TorusGeometry(0.064, 0.019, 6, 12), 0, -0.9, 0), () => 0.52));
  parts.push(addLava(xform(new THREE.BoxGeometry(0.16, 0.2, 0.12), 0, -0.99, 0), () => 0.35));
  parts.push(addLava(xform(new THREE.BoxGeometry(0.28, 0.075, 0.095), 0, -1.03, 0), () => 0.4));

  const sh = new THREE.Shape();
  sh.moveTo(-0.34, -0.98); sh.quadraticCurveTo(-0.38, -1.16, -0.18, -1.26); sh.quadraticCurveTo(0, -1.3, 0.18, -1.26);
  sh.quadraticCurveTo(0.38, -1.16, 0.34, -0.98); sh.quadraticCurveTo(0.16, -1.04, 0.08, -0.94); sh.lineTo(-0.08, -0.94);
  sh.quadraticCurveTo(-0.16, -1.04, -0.34, -0.98); sh.closePath();
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.022, bevelSegments: 2, curveSegments: 14 });
  bg.translate(0, 0, -0.02);
  parts.push(addLava(norm(bg), (x, y) => { const r = Math.hypot(x * 0.9, (y + 0.98) * 1.15); return Math.min(0.86, Math.max(smooth(0.21, 0.37, r) * 0.72, Math.exp(-(((r - 0.17) / 0.035) ** 2)) * 0.52, 0.12)); }));
  for (const s of [-1, 1]) parts.push(addLava(xform(new THREE.ConeGeometry(0.032, 0.13, 5), s * 0.13, -0.9, 0, 0, 0, -s * 0.38), () => 0.38));

  const g = new THREE.Group();
  const mat = moltenIronMat();
  for (const geo of parts) g.add(new THREE.Mesh(geo, mat));
  return g;
}

export function buildWallAxe(): THREE.Group {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const hGeo = taperedTube([V(0, -1.62, 0), V(0.038, -1.14, 0), V(-0.026, -0.58, 0), V(0.015, -0.06, 0), V(0, 0.16, 0)], 0.035, 0.026, 18, 8, 0.05);
  hGeo.scale(1.18, 1, 0.68);
  addLava(hGeo, (_x, y) => Math.max(smooth(-0.38, 0.12, y) * 0.55, 0.18));

  const hs = new THREE.Shape();
  hs.moveTo(0.07, -0.03); hs.lineTo(0.07, 0.17); hs.quadraticCurveTo(-0.1, 0.16, -0.34, 0.24);
  hs.quadraticCurveTo(-0.42, 0.06, -0.35, -0.12); hs.quadraticCurveTo(-0.1, -0.03, 0.07, -0.03);
  const bg = new THREE.ExtrudeGeometry(hs, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.013, bevelSize: 0.013, bevelSegments: 2, curveSegments: 12 });
  bg.translate(0, 0, -0.025);
  const hg = addLava(norm(bg), x => Math.min(0.95, 0.34 + smooth(-0.14, -0.36, x) * 0.64));

  const g = new THREE.Group();
  g.add(new THREE.Mesh(hGeo, moltenWoodMat()), new THREE.Mesh(hg, moltenIronMat()));
  return g;
}

let gGeo: THREE.BufferGeometry | null = null;
const gMat = new THREE.MeshStandardMaterial({ color: 0x2c2825, roughness: 0.94, metalness: 0.04 });

export function buildGash(): THREE.Group {
  if (!gGeo) {
    const rng = new Rng(7741), parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283 + rng.range(-0.2, 0.2), r = rng.range(0.07, 0.24), cw = rng.range(0.035, 0.085);
      parts.push(xform(new THREE.BoxGeometry(cw, rng.range(0.06, 0.16), rng.range(0.06, 0.15)), -cw * 0.36, Math.sin(a) * r * 1.15, Math.cos(a) * r, rng.range(-0.5, 0.5), rng.range(-0.4, 0.4), rng.range(-0.5, 0.5)));
    }
    gGeo = merge(parts);
  }
  const g = new THREE.Group();
  const h = new THREE.Mesh(new THREE.CircleGeometry(0.18, 12), new THREE.MeshBasicMaterial({ color: 0x050404, side: THREE.DoubleSide }));
  h.rotation.y = -Math.PI / 2; h.position.x = -0.012;
  const rb = new THREE.Mesh(gGeo, gMat); h.frustumCulled = rb.frustumCulled = false;
  g.add(h, rb); return g;
}
