import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng';
import { STAIR } from '../config';
import type { Template } from './Actor';
import type { EditKind } from '../config';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sm = (a: number, b: number, x: number) => {
  const v = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return v * v * (3 - 2 * v);
};

function normGeo(raw: THREE.BufferGeometry, dispose = true, keepColor = false): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (dispose) raw.dispose();
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && !(keepColor && key === 'color')) {
      g.deleteAttribute(key);
    }
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  return g;
}

function mergeList(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(list, false)!;
  for (const g of list) g.dispose();
  return m;
}

function xform(
  raw: THREE.BufferGeometry,
  x: number, y: number, z: number,
  sx = 1, sy = 1, sz = 1,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    V(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    V(sx, sy, sz),
  );
  raw.applyMatrix4(m);
  return normGeo(raw);
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

function paint(
  g: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(p.getX(i), p.getY(i), p.getZ(i), c);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

export function taperedTube(
  pts: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs = 12,
  radialSegs = 6,
  twist = 0.25,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ring = radialSegs + 1;
  const P = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, P);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(u, 0.85));

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const a = v * Math.PI * 2 + u * twist * 6.28;
      const lump = 1 + 0.12 * Math.sin(a * 3 + u * 11) + 0.06 * Math.cos(u * 17);
      const ca = Math.cos(a) * r * lump;
      const sa = Math.sin(a) * r * lump;
      pos.push(
        P.x + ca * N.x + sa * B.x,
        P.y + ca * N.y + sa * B.y,
        P.z + ca * N.z + sa * B.z,
      );
      uv.push(v, u * 3);
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = a + ring;
      const c = b + 1;
      const d = a + 1;
      idx.push(a, b, d, b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return normGeo(g, true);
}

function makeCanvasTex(seed: number, baseHex: string, darkHex: string, streaks: boolean): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    const x = rng.range(0, s), y = rng.range(0, s), r = rng.range(6, 26);
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, darkHex);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (streaks) {
    ctx.strokeStyle = 'rgba(10,5,4,0.42)';
    for (let i = 0; i < 24; i++) {
      ctx.lineWidth = rng.range(0.8, 2.2);
      const x = rng.range(0, s);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + rng.range(-8, 8), s * 0.35, x + rng.range(-8, 8), s * 0.7, x + rng.range(-4, 4), s);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const U_MOLTEN = { value: 0 };
export function updateMoltenTime(t: number): void { U_MOLTEN.value = t; }

let moltenIronMat: THREE.MeshStandardMaterial | null = null;
let moltenWoodMat: THREE.MeshStandardMaterial | null = null;
let riseStepSlabMesh: THREE.Mesh | null = null;
let riseStepTrimMesh: THREE.Mesh | null = null;
let riseStepMatRef: THREE.MeshStandardMaterial | null = null;
let riseTrimMatRef: THREE.MeshStandardMaterial | null = null;

let MATS: {
  boneTex: THREE.CanvasTexture;
  woodTex: THREE.CanvasTexture;
  forgedTex: THREE.CanvasTexture;
  gownTex: THREE.CanvasTexture;
  skinTex: THREE.CanvasTexture;
  rebar: THREE.MeshStandardMaterial;
  rubble: THREE.MeshStandardMaterial;
  clothDark: THREE.MeshStandardMaterial;
} | null = null;

function patchMoltenShader(mat: THREE.MeshStandardMaterial, key: string, crackFreq: number, glowBoost = 0.62) {
  mat.userData._skipHarmonize = true;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uMTime = U_MOLTEN;
    sh.uniforms.uFreq = { value: crackFreq };
    sh.uniforms.uBoost = { value: glowBoost };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aLava;
        varying float vLava;
        varying vec3 vMPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLava = aLava;
        vMPos = position;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uMTime;
        uniform float uFreq;
        uniform float uBoost;
        varying float vLava;
        varying vec3 vMPos;`)
      .replace(
        '#include <opaque_fragment>',
        `if (vLava > 0.02) {
           float crack = 0.5 + 0.5 * sin(vMPos.y * uFreq + vMPos.x * (uFreq * 0.78) + sin(vMPos.z * (uFreq * 1.2)) * 1.6);
           float wave  = 0.76 + 0.24 * sin(uMTime * 0.55 - vMPos.y * 2.8 + vMPos.x * 1.8);
           float hot   = clamp(vLava * (0.38 + 0.62 * crack) * wave, 0.0, 1.0);
           vec3 cRust  = vec3(0.24, 0.048, 0.028);
           vec3 cEmber = vec3(0.58, 0.135, 0.045);
           vec3 cAsh   = vec3(0.86, 0.26,  0.075);
           vec3 lava = mix(vec3(0.0), cRust, smoothstep(0.10, 0.46, hot));
           lava = mix(lava, cEmber, smoothstep(0.44, 0.78, hot));
           lava = mix(lava, cAsh,   smoothstep(0.76, 1.00, hot));
           outgoingLight += lava * uBoost;
         }
         #include <opaque_fragment>`,
      );
  };
}

function getMats() {
  if (MATS) return MATS;
  const boneTex   = makeCanvasTex(101, '#cfc5b2', 'rgba(55,45,35,0.24)', false);
  const woodTex   = makeCanvasTex(612, '#7d6248', 'rgba(22,14,8,0.34)', true);
  const forgedTex = makeCanvasTex(505, '#252120', 'rgba(6,4,4,0.62)', true);
  const gownTex   = makeCanvasTex(308, '#8a867e', 'rgba(28,25,22,0.32)', false);
  const skinTex   = makeCanvasTex(404, '#b8b0a6', 'rgba(62,56,54,0.20)', false);
  const clothTex  = makeCanvasTex(303, '#222126', 'rgba(8,7,10,0.38)', false);

  MATS = {
    boneTex,
    woodTex,
    forgedTex,
    gownTex,
    skinTex,
    rebar:     new THREE.MeshStandardMaterial({ color: 0x241e1c, roughness: 0.74, metalness: 0.45 }),
    rubble:    new THREE.MeshStandardMaterial({ color: 0x555650, roughness: 0.95 }),
    clothDark: new THREE.MeshStandardMaterial({ color: 0x1a181e, map: clothTex, roughness: 0.92, side: THREE.DoubleSide }),
  };

  moltenIronMat = new THREE.MeshStandardMaterial({
    color: 0x241d1c,
    map: forgedTex,
    bumpMap: forgedTex,
    bumpScale: 0.032,
    roughness: 0.52,
    metalness: 0.58,
  });
  patchMoltenShader(moltenIronMat, 'moltenHellIronMuted', 18.0, 0.68);

  moltenWoodMat = new THREE.MeshStandardMaterial({
    color: 0x8a6d50,
    map: woodTex,
    bumpMap: woodTex,
    bumpScale: 0.024,
    roughness: 0.76,
    metalness: 0.04,
  });
  patchMoltenShader(moltenWoodMat, 'moltenAxeWood', 14.0, 0.45);
  return MATS;
}

export function setRiseStepMaterial(
  stepMat: THREE.MeshStandardMaterial | null,
  trimMat: THREE.MeshStandardMaterial | null,
): void {
  if (stepMat) {
    riseStepMatRef = stepMat;
    if (riseStepSlabMesh) riseStepSlabMesh.material = stepMat;
  }
  if (trimMat) {
    riseTrimMatRef = trimMat;
    if (riseStepTrimMesh) riseStepTrimMesh.material = trimMat;
  }
}

function finalize(root: THREE.Group, centerOrigin = true): Template {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (centerOrigin) {
    const c = box.getCenter(new THREE.Vector3());
    root.position.set(-c.x, -box.min.y, -c.z);
  }
  const wrap = new THREE.Group();
  wrap.add(root);
  wrap.updateMatrixWorld(true);
  return { root: wrap, box: new THREE.Box3().setFromObject(wrap) };
}

// ================================================================= 1. OSSUARY GEOMETRIES
export function buildDetailedSkullGeo(): THREE.BufferGeometry {
  const bParts: THREE.BufferGeometry[] = [];
  const dParts: THREE.BufferGeometry[] = [];
  const cran = new THREE.SphereGeometry(0.108, 14, 11);
  const pos = cran.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    z *= 1.16; x *= 0.86;
    if (z > 0.02 && y < 0.03) x *= 0.82;
    if (y < -0.02) { x *= 0.76; z *= 0.84; }
    pos.setXYZ(i, x, y + 0.128, z - 0.014);
  }
  cran.computeVertexNormals();
  bParts.push(normGeo(cran));

  bParts.push(xform(new THREE.BoxGeometry(0.146, 0.025, 0.048), 0, 0.150, 0.090, 1, 1, 1, 0.16));
  for (const s of [-1, 1]) {
    bParts.push(xform(new THREE.SphereGeometry(0.034, 8, 6), s * 0.055, 0.086, 0.076, 0.92, 0.84, 1.32));
    bParts.push(xform(new THREE.BoxGeometry(0.017, 0.023, 0.080), s * 0.072, 0.084, 0.028, 1, 1, 1, 0, s * 0.18));
    dParts.push(xform(new THREE.SphereGeometry(0.029, 8, 7), s * 0.035, 0.114, 0.096, 1.08, 0.94, 0.65));
  }
  bParts.push(xform(new THREE.CylinderGeometry(0.052, 0.044, 0.054, 10), 0, 0.052, 0.080, 1.04, 1, 0.88));
  bParts.push(xform(new THREE.BoxGeometry(0.021, 0.042, 0.030), 0, 0.114, 0.102, 1, 1, 1, -0.22));
  for (let t = -3; t <= 3; t++) {
    const a = t * 0.22;
    bParts.push(xform(
      new THREE.BoxGeometry(0.013, 0.023, 0.013),
      Math.sin(a) * 0.045, 0.021, 0.078 + Math.cos(a) * 0.043, 1, 1, 1, 0, a,
    ));
  }
  dParts.push(xform(new THREE.ConeGeometry(0.018, 0.038, 5), 0, 0.076, 0.108, 1, 1, 0.55));
  dParts.push(xform(new THREE.SphereGeometry(0.044, 7, 6), 0, 0.043, 0.040, 1, 0.5, 1));

  const cIvory = new THREE.Color(0xd2c7b2);
  const cCrevice = new THREE.Color(0x52463a);
  const bone = paint(mergeList(bParts), (x, y, z, out) => {
    const n = vnoise(x * 22, y * 22, z * 22);
    const low = THREE.MathUtils.clamp(1 - y / 0.20, 0, 1);
    out.copy(cIvory).lerp(cCrevice, low * 0.45 + n * 0.25);
  });
  const dark = paint(mergeList(dParts), (_x, _y, _z, c) => c.setRGB(0.025, 0.020, 0.020));
  const m = mergeList([bone, dark]);
  m.computeBoundingBox();
  const c = m.boundingBox!.getCenter(new THREE.Vector3());
  m.translate(-c.x, -m.boundingBox!.min.y, -c.z);
  return m;
}

export function buildDetailedFemurGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(0.023, 0.026, 0.42, 8, 8);
  shaft.rotateZ(Math.PI / 2);
  const sp = shaft.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
    const u = x / 0.21;
    const flare = 0.72 + 0.60 * u * u;
    sp.setXYZ(i, x, y * flare + 0.016 * (1 - u * u), z * flare + 0.010 * Math.sin(u * 2.2));
  }
  shaft.computeVertexNormals();
  parts.push(
    normGeo(shaft, true),
    xform(new THREE.SphereGeometry(0.038, 8, 7),  0.225,  0.004,  0.022, 1.15, 0.92, 0.88),
    xform(new THREE.SphereGeometry(0.037, 8, 7),  0.225, -0.002, -0.022, 1.12, 0.90, 0.88),
    xform(new THREE.SphereGeometry(0.036, 8, 7), -0.232,  0.024,  0.014, 1.05, 1.0, 1.0),
    xform(new THREE.SphereGeometry(0.034, 7, 6), -0.214, -0.016, -0.014, 1.12, 0.88, 0.92),
  );
  const m = paint(mergeList(parts), (x, y, z, out) => {
    out.setHex(0xcbc0aa).lerp(new THREE.Color(0x4a3f34), Math.pow(Math.abs(x) / 0.25, 1.7) * 0.65 + vnoise(x * 16, y * 18, z * 16) * 0.24);
  });
  m.computeBoundingBox();
  const c = m.boundingBox!.getCenter(new THREE.Vector3());
  m.translate(-c.x, -m.boundingBox!.min.y, -c.z);
  return m;
}

export function buildRibcageGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    taperedTube([V(0, 0, -0.14), V(0, 0.05, 0), V(0, 0.02, 0.14)], 0.022, 0.018, 7, 5, 0.1),
  ];
  for (let r = 0; r < 5; r++) {
    const z = -0.11 + r * 0.055;
    const span = 0.11 + Math.sin((r / 4) * Math.PI) * 0.05;
    for (const s of [-1, 1]) {
      parts.push(taperedTube([
        V(0, 0.03, z),
        V(s * span * 0.75, 0.11, z + 0.01),
        V(s * span, 0.04, z + 0.025),
        V(s * span * 0.55, -0.01, z + 0.03),
      ], 0.012, 0.008, 7, 4, 0.05));
    }
  }
  return paint(mergeList(parts), (_x, y, _z, out) => {
    out.setHex(0xc4b8a2).lerp(new THREE.Color(0x4a3f34), (1 - THREE.MathUtils.clamp(y / 0.12, 0, 1)) * 0.55);
  });
}

// ================================================================= 2. SHATTERED 3-SLAB RISING WALL STAIR
function makeRiseStep(): Template {
  const m = getMats();
  const W = STAIR.width, D = STAIR.depth, H = 1.06;
  const r = new Rng(3108);
  const splits = [
    { x0: -W * 0.50, x1: -W * 0.14, dy: -0.02,  rz:  0.035, rx: -0.02 },
    { x0: -W * 0.13, x1:  W * 0.19, dy:  0.03,  rz: -0.025, rx:  0.03 },
    { x0:  W * 0.20, x1:  W * 0.50, dy: -0.015, rz: -0.04,  rx: -0.02 },
  ];
  const slabs: THREE.BufferGeometry[] = [];
  const trims: THREE.BufferGeometry[] = [];
  const rebs: THREE.BufferGeometry[] = [];
  const rubs: THREE.BufferGeometry[] = [];

  for (const sp of splits) {
    const sw = sp.x1 - sp.x0, cx = (sp.x0 + sp.x1) * 0.5;
    const bx = new THREE.BoxGeometry(sw - 0.012, H, D * 1.08, 5, 5, 2);
    const p = bx.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (Math.abs(x) > sw * 0.36 && y > H * 0.38) {
        y -= r.range(0.01, 0.055);
        z += r.range(-0.025, 0.025);
      }
      const n = (vnoise((x + cx) * 14, y * 14, z * 14) - 0.5) * 0.024;
      p.setXYZ(i, x + n * 0.5, y - H * 0.5 + (y > H * 0.38 ? n * 0.6 : 0), z + n);
    }
    bx.computeVertexNormals();
    slabs.push(xform(normGeo(bx, true), cx, sp.dy, 0, 1, 1, 1, sp.rx, 0, sp.rz));
    if (r.chance(0.85)) {
      trims.push(xform(
        new THREE.BoxGeometry(sw * r.range(0.65, 0.95), 0.025, 0.038),
        cx + r.range(-0.03, 0.03), -0.014 + sp.dy, D * 0.53,
        1, 1, 1, sp.rx, 0, sp.rz,
      ));
    }
  }
  for (let i = 0; i < 8; i++) {
    const rx = i < 4 ? (i < 2 ? -W * 0.135 : W * 0.195) + r.range(-0.02, 0.02) : r.range(-W * 0.42, W * 0.42);
    const ry = i < 4 ? r.range(-0.14, 0.02) : -r.range(0.18, 0.52);
    rebs.push(xform(
      new THREE.CylinderGeometry(0.011, 0.013, r.range(0.16, 0.32), 5),
      rx, ry, D * 0.52,
      1, 1, 1, Math.PI / 2 + r.range(0.15, 0.55), r.range(-0.35, 0.35), 0,
    ));
  }
  for (let i = 0; i < 16; i++) {
    rubs.push(xform(
      new THREE.BoxGeometry(r.range(0.07, 0.19), r.range(0.04, 0.11), r.range(0.04, 0.09)),
      r.range(-W * 0.45, W * 0.45), -r.range(0.04, 0.58), D * 0.54,
      1, 1, 1, r.range(-0.4, 0.4), r.range(-0.4, 0.4), r.range(-0.4, 0.4),
    ));
  }

  const slabMat = riseStepMatRef ?? new THREE.MeshStandardMaterial({ color: 0x707470, roughness: 0.85 });
  const trimMat = riseTrimMatRef ?? new THREE.MeshStandardMaterial({ color: 0x5c5144, roughness: 0.84 });
  const slabMesh = new THREE.Mesh(mergeList(slabs), slabMat);
  const trimMesh = new THREE.Mesh(mergeList(trims), trimMat);
  riseStepSlabMesh = slabMesh;
  riseStepTrimMesh = trimMesh;

  const g = new THREE.Group();
  g.add(slabMesh, trimMesh, new THREE.Mesh(mergeList(rebs), m.rebar), new THREE.Mesh(mergeList(rubs), m.rubble));
  return finalize(g, false);
}

// ================================================================= 3. SINGLE-CHAIN PENDULUM HELL AXE
export const AXE_PIVOT_LEN = 1.12;
export const AXE_BOTTOM_DROP = 1.30;

function makeHellAxe(): Template {
  getMats();
  const parts: { geo: THREE.BufferGeometry; lavaFn: (x: number, y: number, z: number) => number }[] = [];
  const push = (geo: THREE.BufferGeometry, lavaFn: (x: number, y: number, z: number) => number) => parts.push({ geo, lavaFn });

  for (let i = 0; i < 13; i++) {
    const y = THREE.MathUtils.lerp(0.06, -0.88, i / 12);
    const link = new THREE.TorusGeometry(0.050, 0.016, 6, 10);
    link.scale(0.74, 1.28, 1.0);
    push(xform(link, 0, y, 0, 1, 1, 1, 0, i % 2 === 0 ? 0 : Math.PI / 2, 0), (_x, py) =>
      0.22 + 0.58 * Math.max(THREE.MathUtils.clamp((py + 0.30) / 0.40, 0, 1), THREE.MathUtils.clamp((-0.68 - py) / 0.24, 0, 1)),
    );
  }
  push(xform(new THREE.TorusGeometry(0.064, 0.019, 6, 12), 0, -0.90, 0), () => 0.52);
  push(xform(new THREE.BoxGeometry(0.16, 0.20, 0.12), 0, -0.99, 0), () => 0.35);
  push(xform(new THREE.BoxGeometry(0.28, 0.075, 0.095), 0, -1.03, 0), () => 0.40);

  const blade = new THREE.Shape();
  blade.moveTo(-0.34, -0.98);
  blade.quadraticCurveTo(-0.38, -1.16, -0.18, -1.26);
  blade.quadraticCurveTo( 0.00, -1.30,  0.18, -1.26);
  blade.quadraticCurveTo( 0.38, -1.16,  0.34, -0.98);
  blade.quadraticCurveTo( 0.16, -1.04,  0.08, -0.94);
  blade.lineTo(-0.08, -0.94);
  blade.quadraticCurveTo(-0.16, -1.04, -0.34, -0.98);
  blade.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(blade, {
    depth: 0.040, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.022, bevelSegments: 2, curveSegments: 14,
  });
  bladeGeo.translate(0, 0, -0.020);
  push(normGeo(bladeGeo, true), (x, y) => {
    const r = Math.hypot(x * 0.9, (y + 0.98) * 1.15);
    return Math.min(0.86, Math.max(sm(0.21, 0.37, r) * 0.72, Math.exp(-Math.pow((r - 0.17) / 0.035, 2)) * 0.52, 0.12));
  });
  for (const s of [-1, 1]) {
    push(xform(new THREE.ConeGeometry(0.032, 0.13, 5), s * 0.13, -0.90, 0, 1, 1, 1, 0, 0, -s * 0.38), () => 0.38);
  }

  const geos = parts.map(p => {
    const pos = p.geo.attributes.position as THREE.BufferAttribute;
    const lava = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) lava[i] = p.lavaFn(pos.getX(i), pos.getY(i), pos.getZ(i));
    p.geo.setAttribute('aLava', new THREE.BufferAttribute(lava, 1));
    return p.geo;
  });

  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeList(geos), moltenIronMat!));
  return finalize(g, false);
}

// ================================================================= 4. LONG-HANDLED LAVA-VEINED WALL AXE
// Long wooden shaft (~1.48m) physically spans across the corridor when lodged in the opposite wall
// so the player clearly sees why they must slide underneath it, with muted molten lava veins for dim-light readability!
function makeWallAxe(): Template {
  getMats();

  // Extended ~1.78m curved wooden handle (-1.62 .. +0.16) spanning wall-to-wall across the corridor
  const hGeo = taperedTube([
    V(0, -1.62, 0), V(0.038, -1.14, 0), V(-0.026, -0.58, 0), V(0.015, -0.06, 0), V(0, 0.16, 0),
  ], 0.035, 0.026, 18, 8, 0.05);
  hGeo.scale(1.18, 1.0, 0.68);
  const hPos = hGeo.attributes.position as THREE.BufferAttribute;
  const hLava = new Float32Array(hPos.count);
  for (let i = 0; i < hPos.count; i++) {
    const py = hPos.getY(i);
    hLava[i] = Math.max(sm(-0.38, 0.12, py) * 0.55, 0.18);
  }
  hGeo.setAttribute('aLava', new THREE.BufferAttribute(hLava, 1));

  // Forged iron axe head with glowing molten lava cracks & hot cutting edge
  const hs = new THREE.Shape();
  hs.moveTo(0.07, -0.03); hs.lineTo(0.07, 0.17);
  hs.quadraticCurveTo(-0.10, 0.16, -0.34, 0.24);
  hs.quadraticCurveTo(-0.42, 0.06, -0.35, -0.12);
  hs.quadraticCurveTo(-0.10, -0.03, 0.07, -0.03);
  const hgRaw = new THREE.ExtrudeGeometry(hs, {
    depth: 0.050, bevelEnabled: true, bevelThickness: 0.013, bevelSize: 0.013, bevelSegments: 2, curveSegments: 12,
  });
  hgRaw.translate(0, 0, -0.025);
  const hg = normGeo(hgRaw, true);
  const bPos = hg.attributes.position as THREE.BufferAttribute;
  const bLava = new Float32Array(bPos.count);
  for (let i = 0; i < bPos.count; i++) {
    const px = bPos.getX(i);
    bLava[i] = Math.min(0.95, 0.34 + sm(-0.14, -0.36, px) * 0.64);
  }
  hg.setAttribute('aLava', new THREE.BufferAttribute(bLava, 1));

  const g = new THREE.Group();
  g.add(new THREE.Mesh(hGeo, moltenWoodMat!), new THREE.Mesh(hg, moltenIronMat!));
  return finalize(g, false);
}


// ================================================================= 5. 3D WALL IMPACT GASH
let _gashGeo: THREE.BufferGeometry | null = null;
let _gashMat: THREE.MeshStandardMaterial | null = null;

export function buildWallGashGroup(): THREE.Group {
  if (!_gashGeo || !_gashMat) {
    const rng = new Rng(7741);
    const chunks: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const r = rng.range(0.07, 0.24);
      const cw = rng.range(0.035, 0.085);
      chunks.push(xform(
        new THREE.BoxGeometry(cw, rng.range(0.06, 0.16), rng.range(0.06, 0.15)),
        -cw * 0.36, Math.sin(a) * r * 1.15, Math.cos(a) * r,
        1, 1, 1, rng.range(-0.5, 0.5), rng.range(-0.4, 0.4), rng.range(-0.5, 0.5),
      ));
    }
    _gashGeo = mergeList(chunks);
    _gashMat = new THREE.MeshStandardMaterial({ color: 0x2c2825, roughness: 0.94, metalness: 0.04 });
  }

  const g = new THREE.Group();
  const hole = new THREE.Mesh(
    new THREE.CircleGeometry(0.18, 12),
    new THREE.MeshBasicMaterial({ color: 0x050404, side: THREE.DoubleSide }),
  );
  hole.rotation.y = -Math.PI / 2;
  hole.position.x = -0.012;
  const rubble = new THREE.Mesh(_gashGeo, _gashMat);
  rubble.frustumCulled = hole.frustumCulled = false;
  g.add(hole, rubble);
  return g;
}

// ================================================================= 6. OPAQUE-GOWN HANGING DOLL + FALLBACK CLOAK
function buildAnatomicalLeg(sd: number): THREE.BufferGeometry {
  const rings = 26, segs = 16, str = segs + 1;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    let cy = 0, cz = 0, cx = sd * 0.095, rx = 0.04, rz = 0.04;
    if (u <= 0.78) {
      const k = u / 0.78;
      cy = THREE.MathUtils.lerp(1.18, 0.14, k);
      cz = Math.sin(k * Math.PI) * 0.032 + (sd < 0 ? 0.015 : -0.010) * k;
      cx += sd * (-0.008 * k);
      const tr = THREE.MathUtils.lerp(0.068, 0.046, sm(0, 0.45, k));
      const kb = Math.exp(-Math.pow((k - 0.50) / 0.08, 2)) * 0.006;
      const cs = Math.exp(-Math.pow((k - 0.66) / 0.11, 2)) * 0.012;
      const at = sm(0.74, 1.0, k);
      rx = THREE.MathUtils.lerp(tr + kb * 0.5 + cs * 0.7, 0.026, at);
      rz = THREE.MathUtils.lerp(tr * 1.06 + kb + cs, 0.030, at);
    } else {
      const f = (u - 0.78) / 0.22;
      cy = THREE.MathUtils.lerp(0.14, 0, Math.pow(f, 0.85));
      cz = (sd < 0 ? 0.015 : -0.010) + THREE.MathUtils.lerp(-0.012, 0.165, Math.pow(f, 0.92));
      cx += sd * (-0.008 + 0.012 * f);
      const hl = Math.exp(-Math.pow((f - 0.12) / 0.12, 2)) * 0.010;
      const bl = Math.exp(-Math.pow((f - 0.72) / 0.16, 2)) * 0.012;
      const tp = 1.0 - Math.pow(sm(0.78, 1.0, f), 1.4) * 0.78;
      rx = (0.026 + bl) * tp;
      rz = (0.030 + hl - 0.004 * Math.sin(f * Math.PI)) * tp;
    }
    const sh = THREE.MathUtils.lerp(0.32, 0.86, sm(0, 0.55, u));
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const sp = (u > 0.42 && u < 0.76 && sa > 0) ? (1 - 0.10 * sa) : 1.0;
      pos.push(cx + ca * rx * sp, cy, cz + sa * rz);
      uv.push(j / segs, u * 2);
      col.push(sh, sh * 0.96, sh * 0.92);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let j = 0; j < segs; j++) {
      const a = r * str + j, b = a + 1, c = a + str, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return normGeo(g, true, true);
}

function makeLegsGhost(): Template {
  const m = getMats();
  const ld = new THREE.Group();
  const legMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, map: m.skinTex, roughness: 0.68,
  });
  ld.add(new THREE.Mesh(buildAnatomicalLeg(-1), legMat), new THREE.Mesh(buildAnatomicalLeg(1), legMat));

  const gR = 20, gS = 44, gSt = gS + 1;
  const gP: number[] = [], gU: number[] = [], gC: number[] = [], gI: number[] = [];
  for (let r = 0; r <= gR; r++) {
    const v = r / gR, yb = THREE.MathUtils.lerp(2.65, 0.80, v);
    const rx = THREE.MathUtils.lerp(0.16, 0.31, Math.pow(v, 0.85));
    const rz = THREE.MathUtils.lerp(0.13, 0.25, Math.pow(v, 0.85));
    const fa = sm(0.08, 0.92, v);
    for (let j = 0; j <= gS; j++) {
      const u = j / gS, a = u * Math.PI * 2;
      const fd = Math.sin(a * 7 + 0.5) * 0.028 + Math.cos(a * 13 - 0.7) * 0.014;
      const hm = v > 0.78 ? (Math.sin(a * 5 + 0.4) * 0.048 + Math.cos(a * 9) * 0.024) * sm(0.78, 1.0, v) : 0;
      const rm = 1.0 + fd * 3.1 * fa;
      gP.push(Math.cos(a) * rx * rm, yb - hm, Math.sin(a) * rz * rm);
      gU.push(u * 2, v * 2);
      const sh = THREE.MathUtils.clamp((0.78 + fd * 6.0 * fa) * sm(0.06, 0.45, v), 0.18, 0.96);
      gC.push(sh, sh * 0.98, sh * 0.94);
    }
  }
  for (let r = 0; r < gR; r++) {
    for (let j = 0; j < gS; j++) {
      const a = r * gSt + j, b = a + 1, c = a + gSt, d = c + 1;
      gI.push(a, c, b, b, c, d);
    }
  }
  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gP, 3));
  gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gU, 2));
  gGeo.setAttribute('color', new THREE.Float32BufferAttribute(gC, 3));
  gGeo.setIndex(gI);

  const gownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, map: m.gownTex, roughness: 0.86,
    side: THREE.DoubleSide, transparent: false, depthWrite: true,
  });
  ld.add(new THREE.Mesh(normGeo(gGeo, true, true), gownMat));
  return finalize(ld, false);
}

function makeCloakFallback(): Template {
  const m = getMats();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(xform(new THREE.CylinderGeometry(0.14, 0.34, 1.88, 12), 0, 0.94, 0), m.clothDark));
  return finalize(g);
}


const CACHE = new Map<EditKind, Template>();

export function getProceduralModel(kind: EditKind): Template {
  const hit = CACHE.get(kind);
  if (hit) return hit;

  let t: Template;
  switch (kind) {
    case 'riseStep': t = makeRiseStep(); break;
    case 'hellAxe':  t = makeHellAxe(); break;
    case 'wallAxe':  t = makeWallAxe(); break;
    case 'legs':     t = makeLegsGhost(); break;
    case 'cloak':
    default:         t = makeCloakFallback(); break;
  }

  CACHE.set(kind, t);
  return t;
}
