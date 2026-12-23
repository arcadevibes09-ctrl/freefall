import * as THREE from 'three';
import { merge, norm, xform } from '../../gfx/geo';
import { paint, vnoise } from '../../gfx/paint';

export function buildFemur(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.023, 0.026, 0.42, 8, 8);
  shaft.rotateZ(Math.PI / 2);
  const sp = shaft.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), u = x / 0.21, fl = 0.72 + 0.6 * u * u;
    sp.setXYZ(i, x, sp.getY(i) * fl + 0.016 * (1 - u * u), sp.getZ(i) * fl + 0.01 * Math.sin(u * 2.2));
  }
  shaft.computeVertexNormals();
  const m = paint(merge([
    norm(shaft),
    xform(new THREE.SphereGeometry(0.038, 8, 7),  0.225,  0.004,  0.022, 0, 0, 0, 1.15, 0.92, 0.88),
    xform(new THREE.SphereGeometry(0.037, 8, 7),  0.225, -0.002, -0.022, 0, 0, 0, 1.12, 0.9, 0.88),
    xform(new THREE.SphereGeometry(0.036, 8, 7), -0.232,  0.024,  0.014, 0, 0, 0, 1.05, 1, 1),
    xform(new THREE.SphereGeometry(0.034, 7, 6), -0.214, -0.016, -0.014, 0, 0, 0, 1.12, 0.88, 0.92),
  ]), (x, y, z, out) => out.setHex(0xcbc0aa).lerp(new THREE.Color(0x4a3f34), Math.pow(Math.abs(x) / 0.25, 1.7) * 0.65 + vnoise(x * 16, y * 18, z * 16) * 0.24));
  m.computeBoundingBox();
  const c = m.boundingBox!.getCenter(new THREE.Vector3());
  m.translate(-c.x, -m.boundingBox!.min.y, -c.z);
  return m;
}
