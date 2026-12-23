import * as THREE from 'three';
import { clamp } from '../../core/math';
import { merge, norm, xform } from '../../gfx/geo';
import { paint, vnoise } from '../../gfx/paint';

export function buildSkull(): THREE.BufferGeometry {
  const b: THREE.BufferGeometry[] = [], d: THREE.BufferGeometry[] = [];
  const cran = new THREE.SphereGeometry(0.108, 14, 11);
  const p = cran.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 0.86, y = p.getY(i), z = p.getZ(i) * 1.16;
    if (z > 0.02 && y < 0.03) x *= 0.82;
    if (y < -0.02) { x *= 0.76; z *= 0.84; }
    p.setXYZ(i, x, y + 0.128, z - 0.014);
  }
  cran.computeVertexNormals();
  b.push(norm(cran), xform(new THREE.BoxGeometry(0.146, 0.025, 0.048), 0, 0.15, 0.09, 0.16));
  for (const s of [-1, 1]) {
    b.push(xform(new THREE.SphereGeometry(0.034, 8, 6), s * 0.055, 0.086, 0.076, 0, 0, 0, 0.92, 0.84, 1.32));
    b.push(xform(new THREE.BoxGeometry(0.017, 0.023, 0.08), s * 0.072, 0.084, 0.028, 0, s * 0.18));
    d.push(xform(new THREE.SphereGeometry(0.029, 8, 7), s * 0.035, 0.114, 0.096, 0, 0, 0, 1.08, 0.94, 0.65));
  }
  b.push(xform(new THREE.CylinderGeometry(0.052, 0.044, 0.054, 10), 0, 0.052, 0.08, 0, 0, 0, 1.04, 1, 0.88));
  b.push(xform(new THREE.BoxGeometry(0.021, 0.042, 0.03), 0, 0.114, 0.102, -0.22));
  for (let t = -3; t <= 3; t++) {
    const a = t * 0.22;
    b.push(xform(new THREE.BoxGeometry(0.013, 0.023, 0.013), Math.sin(a) * 0.045, 0.021, 0.078 + Math.cos(a) * 0.043, 0, a));
  }
  d.push(xform(new THREE.ConeGeometry(0.018, 0.038, 5), 0, 0.076, 0.108, 0, 0, 0, 1, 1, 0.55));
  d.push(xform(new THREE.SphereGeometry(0.044, 7, 6), 0, 0.043, 0.04, 0, 0, 0, 1, 0.5, 1));

  const ivory = new THREE.Color(0xd2c7b2), crev = new THREE.Color(0x52463a);
  const bone = paint(merge(b), (x, y, z, out) => out.copy(ivory).lerp(crev, clamp(1 - y / 0.2, 0, 1) * 0.45 + vnoise(x * 22, y * 22, z * 22) * 0.25));
  const dark = paint(merge(d), (_x, _y, _z, c) => c.setRGB(0.025, 0.02, 0.02));
  const m = merge([bone, dark], true);
  m.computeBoundingBox();
  const c = m.boundingBox!.getCenter(new THREE.Vector3());
  m.translate(-c.x, -m.boundingBox!.min.y, -c.z);
  return m;
}
