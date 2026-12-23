import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { lerp } from '../../core/math';

export function rockPrism(seed: number, rx: number, ry: number, rz: number, sides = 6, tiers = 4): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const angs = Array.from({ length: sides }, (_, j) => (j / sides) * Math.PI * 2 + rng.range(-0.22, 0.22) / sides);
  const rads = Array.from({ length: sides }, () => rng.range(0.75, 1.10));
  const stride = sides + 1;
  const sx = rng.range(-0.17, 0.17) * rx, sz = rng.range(-0.17, 0.17) * rz;

  for (let t = 0; t <= tiers; t++) {
    const u = t / tiers;
    const tap = t === tiers ? 0.40 : 1 - Math.pow(u, 1.5) * 0.38;
    const ox = rng.range(-0.07, 0.07) * rx * Math.sin(u * Math.PI);
    const oz = rng.range(-0.07, 0.07) * rz * Math.sin(u * Math.PI);
    const ao = lerp(0.52, 1.08, Math.pow(u, 0.72));
    for (let j = 0; j <= sides; j++) {
      const jj = j % sides, a = angs[jj];
      const r = rads[jj] * tap * (0.90 + 0.18 * Math.sin(u * 9 + jj * 2.1 + seed));
      const y = u * ry + (t === tiers ? Math.cos(a + seed) * 0.14 * ry : 0);
      pos.push(Math.cos(a) * r * rx + ox + u * sx, y, Math.sin(a) * r * rz + oz + u * sz);
      uv.push((j / sides) * 2, u * 2.5);
      const st = 0.92 + 0.12 * Math.sin(y * 3.2 + seed);
      col.push(ao * st, ao * st * 0.99, ao * st * 0.98);
    }
  }

  for (let t = 0; t < tiers; t++) {
    for (let j = 0; j < sides; j++) {
      const a = t * stride + j, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const top = pos.length / 3;
  pos.push(sx, ry * 1.05, sz); uv.push(0.5, 0.5); col.push(1.12, 1.11, 1.09);
  for (let j = 0; j < sides; j++) idx.push(tiers * stride + j, top, tiers * stride + j + 1);

  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  raw.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  raw.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  raw.setIndex(idx);
  const g = raw.toNonIndexed();
  raw.dispose();
  g.computeVertexNormals();
  return g;
}
