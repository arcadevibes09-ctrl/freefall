import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MatName } from '../core/Textures';

export interface CarPart {
  /** 'paint' swaps to the car's chosen body finish (carPaint / carPaintB / carPaintC). */
  mat: MatName | 'paint';
  geo: THREE.BufferGeometry;
}

interface BodyStation {
  z: number;
  xArch: number;
  yArch: number;
  xMid: number;
  yMid: number;
  xBelt: number;
  yBelt: number;
  xTop: number;
  yTop: number;
  yCenter: number;
}

function prepGeo(raw: THREE.BufferGeometry, smooth = false): THREE.BufferGeometry {
  if (smooth) raw.computeVertexNormals();
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') g.deleteAttribute(key);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  return g;
}

/** Lofts an ordered list of equal-length 3D rings into a smooth outward-facing surface. */
function buildLoft(rings: [number, number, number][][], capRear = false, capFront = false): THREE.BufferGeometry {
  const nS = rings.length;
  const K = rings[0].length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let s = 0; s < nS; s++) {
    const v = s / (nS - 1);
    for (let k = 0; k < K; k++) {
      const [x, y, z] = rings[s][k];
      pos.push(x, y, z);
      uv.push(k / (K - 1), v);
    }
  }

  // Ring runs right-bottom -> right-top -> center-top -> left-top -> left-bottom;
  // stations increase from rear (-z) to front (+z), so (i00, i10, i01) faces outward.
  for (let s = 0; s < nS - 1; s++) {
    for (let k = 0; k < K - 1; k++) {
      const i00 = s * K + k;
      const i01 = i00 + 1;
      const i10 = i00 + K;
      const i11 = i10 + 1;
      idx.push(i00, i10, i01, i10, i11, i01);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const parts: THREE.BufferGeometry[] = [prepGeo(g, true)];

  // Separate crisp end caps so nose & tail creases stay sharp instead of rounding over
  const makeCap = (ring: [number, number, number][], front: boolean) => {
    let cx = 0, cy = 0, cz = 0;
    for (const [x, y, z] of ring) { cx += x; cy += y; cz += z; }
    cx /= ring.length; cy /= ring.length; cz /= ring.length;
    const cPos = [cx, cy, cz];
    const cUv = [0.5, 0.5];
    const cIdx: number[] = [];
    for (let k = 0; k < ring.length; k++) {
      const [x, y, z] = ring[k];
      cPos.push(x, y, z);
      cUv.push(0.5 + x * 0.5, y);
    }
    for (let k = 0; k < ring.length; k++) {
      const a = k + 1;
      const b = ((k + 1) % ring.length) + 1;
      if (front) cIdx.push(0, b, a);
      else cIdx.push(0, a, b);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    cg.setIndex(cIdx);
    return prepGeo(cg, true);
  };

  if (capRear) parts.push(makeCap(rings[0], false));
  if (capFront) parts.push(makeCap(rings[nS - 1], true));

  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return merged;
}

function boxPart(
  w: number, h: number, l: number,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  return prepGeo(g, false);
}

function cylPart(
  rTop: number, rBot: number, len: number, segs: number,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, segs);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  return prepGeo(g, false);
}

let _cachedParts: CarPart[] | null = null;

/**
 * Builds and caches the sculpted front-engine fastback coupe once (zero runtime allocation cost).
 * Local space: +x = left, +y = up (0 = ground contact), +z = front nose.
 */
export function getCarParts(): CarPart[] {
  if (_cachedParts) return _cachedParts;

  const map = new Map<MatName | 'paint', THREE.BufferGeometry[]>();
  const add = (mat: MatName | 'paint', geo: THREE.BufferGeometry) => {
    let arr = map.get(mat);
    if (!arr) { arr = []; map.set(mat, arr); }
    arr.push(geo);
  };

  // ---- 1. Sculpted Lower Fastback Body with Real Wheel-Arch Cutouts ----
  const stations: BodyStation[] = [
    { z: -2.14, xArch: 0.72, yArch: 0.30, xMid: 0.80, yMid: 0.58, xBelt: 0.78, yBelt: 0.89, xTop: 0.65, yTop: 0.92, yCenter: 0.94 },
    { z: -2.04, xArch: 0.78, yArch: 0.24, xMid: 0.85, yMid: 0.56, xBelt: 0.84, yBelt: 0.90, xTop: 0.70, yTop: 0.94, yCenter: 0.96 },
    { z: -1.72, xArch: 0.84, yArch: 0.21, xMid: 0.89, yMid: 0.56, xBelt: 0.88, yBelt: 0.91, xTop: 0.73, yTop: 0.95, yCenter: 0.98 },
    // Rear wheel arch cutout (center z = -1.26)
    { z: -1.62, xArch: 0.86, yArch: 0.26, xMid: 0.90, yMid: 0.60, xBelt: 0.89, yBelt: 0.92, xTop: 0.74, yTop: 0.96, yCenter: 0.99 },
    { z: -1.52, xArch: 0.89, yArch: 0.57, xMid: 0.91, yMid: 0.75, xBelt: 0.90, yBelt: 0.93, xTop: 0.75, yTop: 0.97, yCenter: 1.00 },
    { z: -1.26, xArch: 0.90, yArch: 0.68, xMid: 0.915, yMid: 0.80, xBelt: 0.90, yBelt: 0.93, xTop: 0.75, yTop: 0.97, yCenter: 1.00 },
    { z: -1.00, xArch: 0.89, yArch: 0.57, xMid: 0.905, yMid: 0.75, xBelt: 0.89, yBelt: 0.92, xTop: 0.74, yTop: 0.96, yCenter: 0.99 },
    { z: -0.90, xArch: 0.85, yArch: 0.25, xMid: 0.89, yMid: 0.58, xBelt: 0.88, yBelt: 0.90, xTop: 0.74, yTop: 0.94, yCenter: 0.97 },
    // Tapered door waist & cowl
    { z: -0.18, xArch: 0.82, yArch: 0.19, xMid: 0.865, yMid: 0.54, xBelt: 0.855, yBelt: 0.88, xTop: 0.74, yTop: 0.91, yCenter: 0.95 },
    { z:  0.56, xArch: 0.83, yArch: 0.19, xMid: 0.875, yMid: 0.54, xBelt: 0.865, yBelt: 0.87, xTop: 0.74, yTop: 0.90, yCenter: 0.95 },
    // Front wheel arch cutout (center z = +1.30)
    { z:  0.94, xArch: 0.85, yArch: 0.25, xMid: 0.885, yMid: 0.58, xBelt: 0.875, yBelt: 0.86, xTop: 0.74, yTop: 0.89, yCenter: 0.94 },
    { z:  1.04, xArch: 0.88, yArch: 0.57, xMid: 0.895, yMid: 0.73, xBelt: 0.88, yBelt: 0.85, xTop: 0.74, yTop: 0.88, yCenter: 0.93 },
    { z:  1.30, xArch: 0.89, yArch: 0.68, xMid: 0.90, yMid: 0.77, xBelt: 0.875, yBelt: 0.84, xTop: 0.73, yTop: 0.87, yCenter: 0.92 },
    { z:  1.56, xArch: 0.88, yArch: 0.57, xMid: 0.885, yMid: 0.71, xBelt: 0.86, yBelt: 0.82, xTop: 0.72, yTop: 0.85, yCenter: 0.89 },
    { z:  1.66, xArch: 0.83, yArch: 0.24, xMid: 0.86, yMid: 0.55, xBelt: 0.84, yBelt: 0.80, xTop: 0.70, yTop: 0.83, yCenter: 0.86 },
    // Long sloping hood & shark-nose front
    { z:  2.02, xArch: 0.76, yArch: 0.21, xMid: 0.81, yMid: 0.50, xBelt: 0.79, yBelt: 0.75, xTop: 0.66, yTop: 0.77, yCenter: 0.80 },
    { z:  2.16, xArch: 0.66, yArch: 0.24, xMid: 0.72, yMid: 0.48, xBelt: 0.71, yBelt: 0.71, xTop: 0.58, yTop: 0.73, yCenter: 0.75 },
  ];

  const bodyRings: [number, number, number][][] = stations.map(st => [
    [-st.xArch, st.yArch, st.z],
    [-st.xMid,  st.yMid,  st.z],
    [-st.xBelt, st.yBelt, st.z],
    [-st.xTop,  st.yTop,  st.z],
    [0,         st.yCenter, st.z],
    [ st.xTop,  st.yTop,  st.z],
    [ st.xBelt, st.yBelt, st.z],
    [ st.xMid,  st.yMid,  st.z],
    [ st.xArch, st.yArch, st.z],
  ]);
  add('paint', buildLoft(bodyRings, true, true));

  // Dark underbody floorpan + lower rocker skirts + front chin splitter & rear diffuser
  add('concreteD', boxPart(1.48, 0.14, 3.92, 0, 0.22, 0.02));
  add('concreteD', boxPart(1.52, 0.08, 0.34, 0, 0.20, 2.08)); // front chin splitter
  add('concreteD', boxPart(1.48, 0.14, 0.24, 0, 0.26, -2.06, -0.18)); // rear lower diffuser
  for (const s of [-1, 1]) {
    add('concreteD', boxPart(0.10, 0.10, 1.82, s * 0.80, 0.20, 0.02)); // side rocker sills
  }

  // ---- 2. Swept Fastback Greenhouse (Tinted Glass + Painted Roof & Pillars) ----
  const cabinStations = [
    { z: -1.66, xB: 0.62, yB: 0.92, xR: 0.52, yR: 0.94, yC: 0.95 },
    { z: -1.28, xB: 0.70, yB: 0.91, xR: 0.53, yR: 1.11, yC: 1.14 },
    { z: -0.86, xB: 0.73, yB: 0.89, xR: 0.55, yR: 1.24, yC: 1.28 },
    { z: -0.36, xB: 0.74, yB: 0.87, xR: 0.57, yR: 1.29, yC: 1.33 },
    { z:  0.08, xB: 0.74, yB: 0.86, xR: 0.57, yR: 1.25, yC: 1.29 },
    { z:  0.66, xB: 0.72, yB: 0.85, xR: 0.65, yR: 0.89, yC: 0.91 },
  ];

  const glassRings: [number, number, number][][] = cabinStations.map(c => [
    [-c.xB, c.yB, c.z],
    [-c.xR, c.yR, c.z],
    [0,     c.yC, c.z],
    [ c.xR, c.yR, c.z],
    [ c.xB, c.yB, c.z],
  ]);
  add('glass', buildLoft(glassRings, false, false));

  // Painted roof skin (sits 0.016m proud over cabin top from windshield header to rear glass top)
  const roofStations = [
    { z: -0.92, xE: 0.555, yE: 1.225, yC: 1.268 },
    { z: -0.36, xE: 0.578, yE: 1.305, yC: 1.348 },
    { z:  0.07, xE: 0.575, yE: 1.264, yC: 1.305 },
  ];
  const roofRings: [number, number, number][][] = roofStations.map(r => [
    [-r.xE, r.yE - 0.025, r.z],
    [-r.xE, r.yE,         r.z],
    [0,     r.yC,         r.z],
    [ r.xE, r.yE,         r.z],
    [ r.xE, r.yE - 0.025, r.z],
  ]);
  add('paint', buildLoft(roofRings, true, true));

  // Sculpted fastback C-pillars, slim A-pillars, dark B-pillars & aerodynamic side mirrors
  for (const s of [-1, 1]) {
    // Fastback C-pillar haunch sail sweeping from roof edge into rear quarter
    const cPillarRings: [number, number, number][][] = [
      [
        [s * 0.62, 0.92, -1.66],
        [s * 0.73, 0.92, -1.66],
        [s * 0.74, 0.97, -1.66],
        [s * 0.56, 0.98, -1.66],
      ],
      [
        [s * 0.54, 1.07, -1.24],
        [s * 0.71, 1.04, -1.24],
        [s * 0.71, 1.13, -1.24],
        [s * 0.54, 1.14, -1.24],
      ],
      [
        [s * 0.54, 1.21, -0.84],
        [s * 0.59, 1.22, -0.84],
        [s * 0.58, 1.26, -0.84],
        [s * 0.53, 1.26, -0.84],
      ],
    ];
    // Ensure consistent outward winding for left (+1) vs right (-1)
    if (s < 0) {
      for (const ring of cPillarRings) ring.reverse();
    }
    add('paint', buildLoft(cPillarRings, true, true));

    // Slim A-pillar framing the swept windshield
    add('paint', boxPart(0.065, 0.065, 0.68, s * 0.65, 1.07, 0.35, -0.58, s * 0.22, s * 0.20));
    // Dark B-pillar separating door glass and quarter window
    add('metal', boxPart(0.05, 0.42, 0.08, s * 0.66, 1.08, -0.36, 0, 0, s * 0.36));
    // Aerodynamic side mirror on stalk
    add('metal', boxPart(0.11, 0.04, 0.06, s * 0.84, 0.87, 0.42, 0, 0, s * 0.25));
    add('paint', boxPart(0.16, 0.09, 0.13, s * 0.92, 0.90, 0.40, 0, -s * 0.18, 0));
  }

  // ---- 3. Recessed Shark-Nose Grille, Headlights, Tail Cove & Dual Exhausts ----
  // Dark recessed front grille + horizontal slats
  add('windowDark', boxPart(1.16, 0.26, 0.10, 0, 0.52, 2.13, 0.12));
  add('metal', boxPart(1.14, 0.025, 0.06, 0, 0.56, 2.16));
  add('metal', boxPart(1.10, 0.025, 0.06, 0, 0.48, 2.15));
  // Lower bumper air intake
  add('windowDark', boxPart(1.06, 0.12, 0.08, 0, 0.30, 2.13));

  // Recessed headlights + crisp dual-blade DRLs
  for (const s of [-1, 1]) {
    add('windowDark', boxPart(0.32, 0.13, 0.12, s * 0.56, 0.60, 2.08, 0.08, -s * 0.26));
    add('lampGlow', boxPart(0.26, 0.035, 0.04, s * 0.57, 0.61, 2.13, 0.08, -s * 0.26));
  }

  // Deep dark rear tail cove + iconic tri-bar coupe taillights + twin exhaust tips
  add('windowDark', boxPart(1.44, 0.24, 0.08, 0, 0.66, -2.12, -0.14));
  for (const s of [-1, 1]) {
    for (const dx of [0.46, 0.55, 0.64]) {
      add('tailGlow', boxPart(0.042, 0.16, 0.035, s * dx, 0.66, -2.155, -0.14));
    }
    // Dual exhaust pipes protruding cleanly from the lower rear diffuser
    add('rim', cylPart(0.055, 0.055, 0.18, 10, s * 0.48, 0.23, -2.13, Math.PI / 2));
    add('windowDark', cylPart(0.04, 0.04, 0.04, 8, s * 0.48, 0.23, -2.21, Math.PI / 2));
  }

  // ---- 4. Four True Cylindrical Tires, Deep-Dish 5-Spoke Alloy Rims & Wheel Wells ----
  const wheelZ = [-1.26, 1.30];
  for (const wz of wheelZ) {
    for (const s of [-1, 1]) {
      const wx = s * 0.77;
      const wy = 0.315;
      // Dark wheel-well inner drum so the arch cavity is deep solid shadow
      add('windowDark', cylPart(0.355, 0.355, 0.26, 12, s * 0.64, wy + 0.01, wz, 0, 0, Math.PI / 2));
      // Rounded rubber tire (16-sided cylinder)
      add('tire', cylPart(0.315, 0.315, 0.24, 16, wx, wy, wz, 0, 0, Math.PI / 2));
      // Outer alloy rim barrel + recessed dark brake rotor backing
      add('rim', cylPart(0.215, 0.215, 0.25, 14, wx + s * 0.004, wy, wz, 0, 0, Math.PI / 2));
      add('windowDark', cylPart(0.18, 0.18, 0.256, 12, wx + s * 0.005, wy, wz, 0, 0, Math.PI / 2));
      // Center hub cap + 5 metallic spokes
      add('rim', cylPart(0.055, 0.055, 0.265, 8, wx + s * 0.008, wy, wz, 0, 0, Math.PI / 2));
      for (let sp = 0; sp < 5; sp++) {
        const a = (sp / 5) * Math.PI * 2;
        add(
          'rim',
          boxPart(0.025, 0.18, 0.032, wx + s * 0.125, wy + Math.cos(a) * 0.09, wz + Math.sin(a) * 0.09, a, 0, 0),
        );
      }
    }
  }

  const out: CarPart[] = [];
  for (const [mat, geos] of map) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (merged) out.push({ mat, geo: merged });
  }

  _cachedParts = out;
  return out;
}
