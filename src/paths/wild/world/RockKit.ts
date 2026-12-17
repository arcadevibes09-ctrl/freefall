import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../core/MathNoise';

function buildRockPrism(
  seed: number,
  rx: number,
  ry: number,
  rz: number,
  sides = 6,
  tiers = 4,
): THREE.BufferGeometry {
  const rnd = makeRng(seed);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const angs: number[] = [];
  const baseRad: number[] = [];
  for (let j = 0; j < sides; j++) {
    angs.push((j / sides) * Math.PI * 2 + (rnd() - 0.5) * (0.45 / sides));
    baseRad.push(0.75 + rnd() * 0.35);
  }

  const ringStride = sides + 1;
  const slantX = (rnd() - 0.5) * 0.34 * rx;
  const slantZ = (rnd() - 0.5) * 0.34 * rz;

  for (let t = 0; t <= tiers; t++) {
    const u = t / tiers;
    const taper = t === tiers ? 0.40 : (1.0 - Math.pow(u, 1.5) * 0.38);
    const shiftX = (rnd() - 0.5) * 0.14 * rx * Math.sin(u * Math.PI);
    const shiftZ = (rnd() - 0.5) * 0.14 * rz * Math.sin(u * Math.PI);
    const yBase = u * ry;
    const ao = THREE.MathUtils.lerp(0.52, 1.08, Math.pow(u, 0.72));

    for (let j = 0; j <= sides; j++) {
      const jj = j % sides;
      const a = angs[jj];
      const radJit = 0.90 + 0.18 * Math.sin(u * 9.0 + jj * 2.1 + seed);
      const r = baseRad[jj] * taper * radJit;
      const x = Math.cos(a) * r * rx + shiftX + u * slantX;
      const z = Math.sin(a) * r * rz + shiftZ + u * slantZ;
      const y = yBase + (t === tiers ? (Math.cos(a + seed) * 0.14 * ry) : 0);

      pos.push(x, y, z);
      uv.push((j / sides) * 2.0, u * 2.5);
      const strata = 0.92 + 0.12 * Math.sin(y * 3.2 + seed);
      col.push(ao * strata, ao * strata * 0.99, ao * strata * 0.98);
    }
  }

  for (let t = 0; t < tiers; t++) {
    for (let j = 0; j < sides; j++) {
      const a = t * ringStride + j, b = a + 1, c = a + ringStride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  const topCenter = pos.length / 3;
  pos.push(slantX, ry * 1.05, slantZ);
  uv.push(0.5, 0.5);
  col.push(1.12, 1.11, 1.09);
  const topRing = tiers * ringStride;
  for (let j = 0; j < sides; j++) {
    idx.push(topRing + j, topCenter, topRing + j + 1);
  }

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

function placed(
  geo: THREE.BufferGeometry,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  return geo;
}

function mergeRocks(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return m;
}

function buildGiantCrag(seed: number): THREE.BufferGeometry {
  return mergeRocks([
    placed(buildRockPrism(seed + 1, 2.8, 8.8, 2.6, 6, 5),  0.0, -2.0,  0.0,  0.05, 0.2, -0.05),
    placed(buildRockPrism(seed + 2, 2.0, 5.8, 2.1, 6, 4),  2.1, -2.0,  0.9, -0.05, 1.1,  0.10),
    placed(buildRockPrism(seed + 3, 1.9, 5.2, 1.8, 5, 4), -1.8, -2.0, -0.8,  0.06, -0.9, -0.08),
  ]);
}

function buildBoulderCluster(seed: number): THREE.BufferGeometry {
  return mergeRocks([
    placed(buildRockPrism(seed,     0.95, 1.35, 1.05, 6, 3),  0.0, -0.40,  0.0,  0.08,  0.3, -0.08),
    placed(buildRockPrism(seed + 5, 0.58, 0.72, 0.62, 5, 2),  0.68, -0.35, 0.35, -0.10, 1.4,  0.16),
    placed(buildRockPrism(seed + 9, 0.48, 0.58, 0.52, 5, 2), -0.56, -0.35, -0.28, 0.12, -0.8, -0.12),
  ]);
}

function buildFallenTree(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addCyl = (rT: number, rB: number, len: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    const raw = new THREE.CylinderGeometry(rT, rB, len, 7, 4);
    const g = raw.toNonIndexed();
    raw.dispose();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const cols = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < cols.length; i += 3) {
      cols[i] = 0.80; cols[i + 1] = 0.72; cols[i + 2] = 0.64;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  };

  addCyl(0.18, 0.28, 4.4, 0, 0.22, 0, 0, 0, Math.PI * 0.5);
  addCyl(0.05, 0.10, 0.9, -1.35, 0.36,  0.22,  0.4, 0.3,  0.9);
  addCyl(0.04, 0.09, 0.8,  1.25, 0.34, -0.20, -0.5, 0.2, -1.0);
  addCyl(0.14, 0.36, 0.8, -2.05, 0.26,  0.04,  0.2, 0.4,  1.45);

  return mergeRocks(parts);
}

function buildLandslideGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = makeRng(51903);

  parts.push(placed(buildRockPrism(711, 2.0, 0.52, 0.85, 7, 3),  0.0,  -0.14,  0.0, 0.06, 0.08, 0.02));
  parts.push(placed(buildRockPrism(712, 1.3, 0.48, 0.72, 6, 3), -1.1,  -0.12,  0.15, 0.04, 0.6, -0.05));
  parts.push(placed(buildRockPrism(713, 1.3, 0.50, 0.75, 6, 3),  1.1,  -0.12, -0.12, -0.05, -0.5, 0.06));

  for (let i = 0; i < 10; i++) {
    const px = (rnd() - 0.5) * 3.4;
    const pz = (rnd() - 0.5) * 1.9 - 0.2;
    const sx = 0.24 + rnd() * 0.34;
    const sy = 0.22 + rnd() * 0.26;
    parts.push(placed(
      buildRockPrism(720 + i, sx, sy, sx * 0.9, 5, 2),
      px, -0.06, pz,
      (rnd() - 0.5) * 0.4, rnd() * Math.PI, (rnd() - 0.5) * 0.4,
    ));
  }
  return mergeRocks(parts);
}

/**
 * Wide-open natural limestone arch to slide underneath:
 * - Side pillars planted wide outside the footpath (±2.25m) & deeply rooted (-1.2m)
 * - Clean, thin overhead stone lintel starting at y = 1.48m -> generous bright gap underneath!
 */
function buildSlideArchGeo(): THREE.BufferGeometry {
  return mergeRocks([
    // Deeply rooted wide limestone pillars flanking the path
    placed(buildRockPrism(801, 0.82, 3.65, 0.88, 6, 4), -2.25, -1.20,  0.0,  0.02,  0.2, -0.06),
    placed(buildRockPrism(802, 0.82, 3.65, 0.88, 6, 4),  2.25, -1.20,  0.0, -0.02, -0.3,  0.06),
    // High slim arched stone bridge (underside strictly >= 1.48m, thin 0.55m depth so slope never blocks gap!)
    placed(buildRockPrism(803, 2.55, 0.68, 0.55, 6, 3),  0.00,  1.48,  0.0,  0.00,  0.0,  0.00),
    placed(buildRockPrism(804, 1.15, 0.52, 0.48, 5, 2), -1.15,  1.58,  0.04, 0.00,  0.3,  0.06),
    placed(buildRockPrism(805, 1.15, 0.52, 0.48, 5, 2),  1.15,  1.58, -0.04, 0.00, -0.3, -0.06),
  ]);
}

/**
 * Natural propped cedar trunk spanning across the path at y = 1.66m (underside at 1.45m):
 * Clean sunlit crawl/slide space underneath with sturdy wide bank supports.
 */
function buildSlideTreeTrunkGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addCyl = (rT: number, rB: number, len: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    const raw = new THREE.CylinderGeometry(rT, rB, len, 7, 4);
    const g = raw.toNonIndexed();
    raw.dispose();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const cols = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < cols.length; i += 3) {
      cols[i] = 0.80; cols[i + 1] = 0.72; cols[i + 2] = 0.64;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  };

  // High horizontal fallen cedar trunk (center y=1.68m, radius ~0.22m -> clean 1.46m gap below!)
  addCyl(0.18, 0.25, 5.4, 0, 1.68, 0, 0, 0, Math.PI * 0.5 + 0.03);
  // Wide deeply rooted stump forks propping up both ends outside the footpath
  addCyl(0.18, 0.34, 3.0, -2.30, 0.35, 0, 0, 0, -0.10);
  addCyl(0.15, 0.26, 2.9,  2.30, 0.30, 0, 0, 0,  0.12);

  return mergeRocks(parts);
}

/** Foliage boughs sitting strictly ON TOP of the overhead trunk (never hanging down into the slide gap!). */
function buildSlideTreeCanopyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const xs = [-1.5, -0.7, 0.1, 0.9, 1.6];
  for (let i = 0; i < xs.length; i++) {
    const plane = new THREE.PlaneGeometry(1.25, 1.15);
    plane.translate(0, 0.58, 0); // Extends strictly UPWARD from anchor y = 1.78m!
    const g = plane.toNonIndexed();
    plane.dispose();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(xs[i], 1.78, (i % 2 === 0 ? 0.14 : -0.14)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18 * (i % 2 === 0 ? 1 : -1), i * 0.6, (i - 2) * 0.15, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const count = g.attributes.position.count;
    const cols = new Float32Array(count * 3).fill(0.95);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  }
  return mergeRocks(parts);
}

/** Natural ring of mossy alpine stones framing a Water Pit rim (unit radius = 1.0, scaled by pit.radius). */
function buildPitRimGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = makeRng(44921);
  const count = 12;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
    const r = 1.02 + (rnd() - 0.5) * 0.10;
    const sx = 0.30 + rnd() * 0.22;
    const sy = 0.18 + rnd() * 0.14;
    const sz = 0.24 + rnd() * 0.18;
    parts.push(placed(
      buildRockPrism(950 + i, sx, sy, sz, 6, 2),
      Math.cos(a) * r,
      -0.08,
      Math.sin(a) * r,
      (rnd() - 0.5) * 0.18,
      -a + rnd() * 0.5,
      (rnd() - 0.5) * 0.18,
    ));
  }
  return mergeRocks(parts);
}

function buildTrailPostGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, r: number, g: number, b: number) => {
    const raw = new THREE.BoxGeometry(w, h, d);
    raw.translate(x, y, z);
    const geo = raw.toNonIndexed();
    raw.dispose();
    geo.computeVertexNormals();
    const cnt = geo.attributes.position.count;
    const cols = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      cols[i * 3] = r; cols[i * 3 + 1] = g; cols[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(geo);
  };

  addBox(0.14, 1.85, 0.14, 0, 0.62, 0, 0.72, 0.62, 0.52);
  addBox(0.68, 0.22, 0.06, 0.28, 1.32, 0, 1.55, 1.48, 1.34);
  return mergeRocks(parts);
}

export interface RockKit {
  cragA: THREE.BufferGeometry;
  cragB: THREE.BufferGeometry;
  boulderA: THREE.BufferGeometry;
  boulderB: THREE.BufferGeometry;
  fallenTree: THREE.BufferGeometry;
  landslide: THREE.BufferGeometry;
  slideArch: THREE.BufferGeometry;
  slideTreeTrunk: THREE.BufferGeometry;
  slideTreeCanopy: THREE.BufferGeometry;
  pitRim: THREE.BufferGeometry;
  trailPost: THREE.BufferGeometry;
  scree: THREE.BufferGeometry;
}

let cachedKit: RockKit | null = null;

export function getRockKit(): RockKit {
  if (cachedKit) return cachedKit;
  cachedKit = {
    cragA: buildGiantCrag(101),
    cragB: buildGiantCrag(209),
    boulderA: buildBoulderCluster(601),
    boulderB: buildBoulderCluster(641),
    fallenTree: buildFallenTree(),
    landslide: buildLandslideGeo(),
    slideArch: buildSlideArchGeo(),
    slideTreeTrunk: buildSlideTreeTrunkGeo(),
    slideTreeCanopy: buildSlideTreeCanopyGeo(),
    pitRim: buildPitRimGeo(),
    trailPost: buildTrailPostGeo(),
    scree: buildRockPrism(355, 0.28, 0.18, 0.26, 5, 2),
  };
  return cachedKit;
}
