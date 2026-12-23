import * as THREE from 'three';
import { clamp } from '../../core/math';
import { merge, norm, xform } from '../../gfx/geo';
import { taperedTube } from '../../gfx/tube';

const h3 = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const vn3 = (x: number, y: number, z: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), l(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v), l(l(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), l(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v), w);
};

function paint(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, c: THREE.Color) => void) {
  const p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(p.getX(i), p.getY(i), p.getZ(i), c); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function buildSkull(): THREE.BufferGeometry {
  const bP: THREE.BufferGeometry[] = [], dP: THREE.BufferGeometry[] = [];
  const cr = new THREE.SphereGeometry(0.108, 14, 11), pos = cr.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.86, y = pos.getY(i), z = pos.getZ(i) * 1.16;
    if (z > 0.02 && y < 0.03) x *= 0.82;
    if (y < -0.02) { x *= 0.76; z *= 0.84; }
    pos.setXYZ(i, x, y + 0.128, z - 0.014);
  }
  cr.computeVertexNormals(); bP.push(norm(cr));
  bP.push(xform(new THREE.BoxGeometry(0.146, 0.025, 0.048), 0, 0.15, 0.09, 0.16));
  for (const s of [-1, 1]) {
    bP.push(xform(new THREE.SphereGeometry(0.034, 8, 6), s * 0.055, 0.086, 0.076, 0, 0, 0, 0.92, 0.84, 1.32));
    bP.push(xform(new THREE.BoxGeometry(0.017, 0.023, 0.08), s * 0.072, 0.084, 0.028, 0, s * 0.18));
    dP.push(xform(new THREE.SphereGeometry(0.029, 8, 7), s * 0.035, 0.114, 0.096, 0, 0, 0, 1.08, 0.94, 0.65));
  }
  bP.push(xform(new THREE.CylinderGeometry(0.052, 0.044, 0.054, 10), 0, 0.052, 0.08, 0, 0, 0, 1.04, 1, 0.88));
  bP.push(xform(new THREE.BoxGeometry(0.021, 0.042, 0.03), 0, 0.114, 0.102, -0.22));
  for (let t = -3; t <= 3; t++) { const a = t * 0.22; bP.push(xform(new THREE.BoxGeometry(0.013, 0.023, 0.013), Math.sin(a) * 0.045, 0.021, 0.078 + Math.cos(a) * 0.043, 0, a)); }
  dP.push(xform(new THREE.ConeGeometry(0.018, 0.038, 5), 0, 0.076, 0.108, 0, 0, 0, 1, 1, 0.55));
  dP.push(xform(new THREE.SphereGeometry(0.044, 7, 6), 0, 0.043, 0.04, 0, 0, 0, 1, 0.5, 1));

  const iv = new THREE.Color(0xd2c7b2), cv = new THREE.Color(0x52463a);
  const bone = paint(merge(bP), (x, y, z, o) => o.copy(iv).lerp(cv, clamp(1 - y / 0.2, 0, 1) * 0.45 + vn3(x * 22, y * 22, z * 22) * 0.25));
  const dark = paint(merge(dP), (_x, _y, _z, o) => o.setRGB(0.025, 0.02, 0.02));
  const m = merge([bone, dark], true); m.computeBoundingBox();
  const c = m.boundingBox!.getCenter(new THREE.Vector3()); m.translate(-c.x, -m.boundingBox!.min.y, -c.z);
  return m;
}

export function buildFemur(): THREE.BufferGeometry {
  const sh = new THREE.CylinderGeometry(0.023, 0.026, 0.42, 8, 8); sh.rotateZ(Math.PI / 2);
  const sp = sh.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), u = x / 0.21, fl = 0.72 + 0.6 * u * u;
    sp.setXYZ(i, x, sp.getY(i) * fl + 0.016 * (1 - u * u), sp.getZ(i) * fl + 0.01 * Math.sin(u * 2.2));
  }
  sh.computeVertexNormals();
  const m = paint(merge([
    norm(sh),
    xform(new THREE.SphereGeometry(0.038, 8, 7),  0.225,  0.004,  0.022, 0, 0, 0, 1.15, 0.92, 0.88),
    xform(new THREE.SphereGeometry(0.037, 8, 7),  0.225, -0.002, -0.022, 0, 0, 0, 1.12, 0.90, 0.88),
    xform(new THREE.SphereGeometry(0.036, 8, 7), -0.232,  0.024,  0.014, 0, 0, 0, 1.05, 1, 1),
    xform(new THREE.SphereGeometry(0.034, 7, 6), -0.214, -0.016, -0.014, 0, 0, 0, 1.12, 0.88, 0.92),
  ]), (x, y, z, o) => o.setHex(0xcbc0aa).lerp(new THREE.Color(0x4a3f34), Math.pow(Math.abs(x) / 0.25, 1.7) * 0.65 + vn3(x * 16, y * 18, z * 16) * 0.24));
  m.computeBoundingBox(); const c = m.boundingBox!.getCenter(new THREE.Vector3()); m.translate(-c.x, -m.boundingBox!.min.y, -c.z);
  return m;
}

export function buildRib(): THREE.BufferGeometry {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts = [taperedTube([V(0, 0, -0.14), V(0, 0.05, 0), V(0, 0.02, 0.14)], 0.022, 0.018, 7, 5, 0.1)];
  for (let r = 0; r < 5; r++) {
    const z = -0.11 + r * 0.055, span = 0.11 + Math.sin((r / 4) * Math.PI) * 0.05;
    for (const s of [-1, 1]) parts.push(taperedTube([V(0, 0.03, z), V(s * span * 0.75, 0.11, z + 0.01), V(s * span, 0.04, z + 0.025), V(s * span * 0.55, -0.01, z + 0.03)], 0.012, 0.008, 7, 4, 0.05));
  }
  return paint(merge(parts), (_x, y, _z, o) => o.setHex(0xc4b8a2).lerp(new THREE.Color(0x4a3f34), (1 - clamp(y / 0.12, 0, 1)) * 0.55));
}
