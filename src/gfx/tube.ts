import * as THREE from 'three';
import { norm } from './geo';

export function taperedTube(
  pts: THREE.Vector3[],
  r0: number,
  r1: number,
  tubSegs = 12,
  radSegs = 6,
  twist = 0.25,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const fr = curve.computeFrenetFrames(tubSegs, false);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const ring = radSegs + 1, P = new THREE.Vector3();

  for (let i = 0; i <= tubSegs; i++) {
    const u = i / tubSegs;
    curve.getPointAt(u, P);
    const N = fr.normals[i], B = fr.binormals[i];
    const r = THREE.MathUtils.lerp(r0, r1, Math.pow(u, 0.85));
    for (let j = 0; j <= radSegs; j++) {
      const v = j / radSegs, a = v * 6.2832 + u * twist * 6.2832;
      const lp = 1 + 0.12 * Math.sin(a * 3 + u * 11) + 0.06 * Math.cos(u * 17);
      const ca = Math.cos(a) * r * lp, sa = Math.sin(a) * r * lp;
      pos.push(P.x + ca * N.x + sa * B.x, P.y + ca * N.y + sa * B.y, P.z + ca * N.z + sa * B.z);
      uv.push(v, u * 3);
    }
  }
  for (let i = 0; i < tubSegs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * ring + j, b = a + ring;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return norm(g, false, true);
}
