import * as THREE from 'three';
import { clamp, lerp, smooth } from '../../core/math';
import { merge, norm, xform } from '../../gfx/geo';
import { blotchTex } from '../../gfx/tex2d';

function buildLeg(sd: number): THREE.BufferGeometry {
  const rings = 20, segs = 12, str = segs + 1;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    let cy = 0, cz = 0, cx = sd * 0.085, rx = 0.036, rz = 0.036;
    if (u <= 0.78) {
      const k = u / 0.78;
      cy = lerp(1.05, 0.14, k); cz = Math.sin(k * Math.PI) * 0.025 + (sd < 0 ? 0.015 : -0.01) * k;
      rx = lerp(0.056, 0.024, smooth(0, 1, k)); rz = rx * 1.06;
    } else {
      const f = (u - 0.78) / 0.22, tp = 1 - Math.pow(smooth(0.78, 1, f), 1.4) * 0.75;
      cy = lerp(0.14, 0, Math.pow(f, 0.85)); cz = (sd < 0 ? 0.015 : -0.01) + lerp(-0.01, 0.14, Math.pow(f, 0.9));
      rx = 0.028 * tp; rz = 0.030 * tp;
    }
    // Muted shadow-drenched skin tone — never bright glowing white
    const sh = lerp(0.12, 0.42, smooth(0, 0.7, u));
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * 6.2832;
      pos.push(cx + Math.cos(a) * rx, cy, cz + Math.sin(a) * rz); uv.push(j / segs, u * 2);
      col.push(sh * 0.92, sh * 0.90, sh * 0.88);
    }
  }
  for (let r = 0; r < rings; r++) for (let j = 0; j < segs; j++) { const a = r * str + j, c = a + str; idx.push(a, c, a + 1, a + 1, c, c + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); return norm(g, true);
}

/** Dark tattered shroud extending seamlessly into the ceiling darkness with dim dangling feet. */
export function buildHangingLegs(): THREE.Group {
  const skinM = new THREE.MeshStandardMaterial({ color: 0x6e6a64, vertexColors: true, roughness: 0.92 });
  const robeM = new THREE.MeshStandardMaterial({
    color: 0x16181a, vertexColors: true, map: blotchTex(308, '#1b1d20', 'rgba(4,5,6,0.65)'), roughness: 0.96, side: THREE.DoubleSide,
  });
  const gR = 16, gS = 28, st = gS + 1, pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let r = 0; r <= gR; r++) {
    const v = r / gR, y = lerp(3.10, 0.72, v);
    const rx = lerp(0.12, 0.25, Math.pow(v, 0.8)), rz = lerp(0.10, 0.20, Math.pow(v, 0.8));
    for (let j = 0; j <= gS; j++) {
      const a = (j / gS) * 6.2832;
      const fold = 1 + (Math.sin(a * 6 + 0.5) * 0.10 + Math.cos(a * 11 - 0.7) * 0.05) * smooth(0.15, 0.95, v);
      const tatter = v > 0.76 ? (Math.sin(a * 5 + 0.4) * 0.08 + Math.cos(a * 9) * 0.05) * smooth(0.76, 1, v) : 0;
      const sh = clamp(lerp(0.08, 0.55, smooth(0.05, 0.85, v)), 0.06, 0.60);
      pos.push(Math.cos(a) * rx * fold, y - tatter, Math.sin(a) * rz * fold);
      uv.push((j / gS) * 2, v * 2); col.push(sh, sh, sh * 1.02);
    }
  }
  for (let r = 0; r < gR; r++) for (let j = 0; j < gS; j++) { const a = r * st + j, c = a + st; idx.push(a, c, a + 1, a + 1, c, c + 1); }
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  gg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  gg.setIndex(idx);

  const g = new THREE.Group();
  g.add(new THREE.Mesh(buildLeg(-1), skinM), new THREE.Mesh(buildLeg(1), skinM), new THREE.Mesh(norm(gg, true), robeM));
  return g;
}

/** Gaunt hunched shadow watcher hugging the wall pocket (fallback while GLB loads). */
export function buildCloak(): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ color: 0x0d0e11, map: blotchTex(303, '#14151a', 'rgba(2,2,4,0.6)'), roughness: 0.96, side: THREE.DoubleSide });
  const body = merge([
    xform(new THREE.CylinderGeometry(0.11, 0.28, 1.48, 10), 0, 0.74, 0, 0.06, 0, 0),
    xform(new THREE.SphereGeometry(0.20, 10, 8), 0, 1.48, 0.04, 0, 0, 0, 1.15, 0.78, 0.85),
    xform(new THREE.SphereGeometry(0.115, 10, 8), 0, 1.72, 0.09, 0.18, 0, 0, 0.92, 1.15, 1.05),
  ]);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(body, mat));
  return g;
}
