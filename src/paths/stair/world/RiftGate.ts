import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STAIR, SLOPE, cfg } from '../config';
import { Rng } from '../core/rng';
import { taperedTube } from './ProceduralModels';

export type RiftMode = 'floor' | 'ceiling' | 'wall';

const D = STAIR.depth;
const R = STAIR.rise;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const sm = (a: number, b: number, x: number) => {
  const v = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return v * v * (3 - 2 * v);
};

function makeNoiseTex(seed: number, bg: string, dk: string, lines = false): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(seed);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 95; i++) {
    const x = rng.range(0, s), y = rng.range(0, s), r = rng.range(8, 36);
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, dk);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (lines) {
    ctx.strokeStyle = 'rgba(8,6,5,0.40)';
    for (let i = 0; i < 24; i++) {
      ctx.lineWidth = rng.range(0.8, 2.0);
      const x = rng.range(0, s);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + rng.range(-10, 10), s * 0.35, x + rng.range(-10, 10), s * 0.7, x + rng.range(-4, 4), s);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const CRUST_VERT = `
attribute float aDepth;
varying float vD;
varying vec3 vP;
varying vec3 vN;
varying vec3 vView;
void main() {
  vD = aDepth;
  vP = position;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const CRUST_FRAG = `
uniform sampler2D uN;
uniform float uT, uG, uAlpha, uHeat;
varying float vD;
varying vec3 vP;
varying vec3 vN;
varying vec3 vView;
void main() {
  vec3 vd = normalize(vView);
  vec2 pStep = clamp(vd.xy / max(abs(vd.z), 0.45), vec2(-1.1), vec2(1.1));

  // vD: 0.0..0.24 = burnt outer rim, 0.28..0.64 = caving inner walls, 0.80..1.0 = deep dark-red lava core
  float isLava = smoothstep(0.56, 0.80, vD);
  vec2 uv0 = vP.xy * 1.45 + vP.z * 0.75 + pStep * (0.45 * isLava);
  vec2 uvDeep = vP.xy * 1.10 + pStep * (1.05 * isLava);

  vec2 flow = (texture2D(uN, uv0 * 0.75 + vec2(uT * 0.005, -uT * 0.004)).rg - 0.5) * 0.18;
  float n1 = texture2D(uN, uv0 + flow).r;
  float n2 = texture2D(uN, uv0 * 2.5 - flow * 0.7).g;
  float nDeep = texture2D(uN, uvDeep * 1.35 + vec2(-uT * 0.004, uT * 0.006)).r;
  float pulse = 0.80 + 0.20 * sin(uT * 0.55 - length(uv0) * 3.0 + n1 * 4.2);

  float rimLit = 0.28 + 0.72 * max(dot(vN, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);
  vec3 burntCol = vec3(0.048, 0.036, 0.032) * rimLit * (0.65 + 0.60 * n2);

  // Far-wall red under-glow makes the ground pit depth clearly visible at 30 deg from afar
  float farWall = uG * smoothstep(-0.10, 0.55, vP.y);
  float wallGrad = smoothstep(0.24, 0.70, vD) * (1.0 - isLava);
  burntCol += vec3(0.46, 0.038, 0.012) * wallGrad * (0.35 + 0.85 * farWall) * (0.55 + 0.45 * n1) * pulse * uHeat;

  float slagBits = smoothstep(0.62, 0.76, n1 * 0.55 + n2 * 0.45);
  float deepGlow = (1.0 - smoothstep(0.18, 0.82, nDeep)) * pulse;

  vec3 cBlackSlag = vec3(0.014, 0.007, 0.007);
  vec3 cDeepRed   = vec3(0.28,  0.022, 0.009);
  vec3 cDarkLava  = vec3(0.64,  0.052, 0.014);
  vec3 cFaintRed  = vec3(0.96,  0.135, 0.024);

  vec3 lavaCol = mix(cDeepRed, cDarkLava, smoothstep(0.12, 0.56, deepGlow));
  lavaCol = mix(lavaCol, cFaintRed, smoothstep(0.56, 0.95, deepGlow));
  lavaCol = mix(lavaCol, cBlackSlag, slagBits * 0.86);
  lavaCol *= (0.72 + 0.38 * smoothstep(0.74, 1.0, vD)) * uHeat;

  gl_FragColor = vec4(mix(burntCol, lavaCol, isLava), uAlpha);
}`;

interface CavernPack {
  cavernGeo: THREE.BufferGeometry;
  debrisGeo: THREE.BufferGeometry;
  branchGeo: THREE.BufferGeometry;
  veilGeo: THREE.BufferGeometry;
}

interface RiftAssets {
  noiseTex: THREE.CanvasTexture;
  floorPack: CavernPack;
  wallPack: CavernPack;
  debrisMat: THREE.MeshStandardMaterial;
  branchMat: THREE.MeshStandardMaterial;
  veilMat: THREE.MeshStandardMaterial;
}

let _assets: RiftAssets | null = null;

function mergeClean(arr: THREE.BufferGeometry[], keepColor = false): THREE.BufferGeometry {
  const out = arr.map(raw => {
    const g = raw.index ? raw.toNonIndexed() : raw;
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(keepColor && k === 'color')) g.deleteAttribute(k);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  });
  const m = mergeGeometries(out, false)!;
  for (const g of out) g.dispose();
  return m;
}

function buildCavernPack(rx: number, ry: number, zRim: number, zFloor: number, isGround: boolean, seed: number): CavernPack {
  const r = new Rng(seed), segs = 44, STR = segs + 1, rings = 10;
  const peri = (u: number) => {
    const a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const ex = isGround ? 0.54 : 0.80, pn = isGround ? 1.0 : (0.82 + 0.18 * Math.cos(a * 2));
    const sx = Math.sign(ca) * Math.pow(Math.abs(ca), ex) * rx * pn;
    const sy = Math.sign(sa) * Math.pow(Math.abs(sa), ex) * ry;
    const wv = Math.sin(a * 5 + 0.4) * 0.034 + Math.cos(a * 9 - 0.7) * 0.020;
    return { x: sx + ca * wv, y: sy + sa * wv, nx: ca, ny: sa };
  };
  const pc: { x: number; y: number; nx: number; ny: number }[] = [];
  for (let i = 0; i <= segs; i++) pc.push(peri(i === segs ? 0 : i / segs));

  const dropDepth = Math.max(0.01, zRim - zFloor);
  const yShiftAt = (t: number) => isGround ? (t * dropDepth * Math.sin(SLOPE) * 0.92) : 0;

  const pos: number[] = [], uv: number[] = [], depthAttr: number[] = [], idx: number[] = [];
  for (let k = 0; k < rings; k++) {
    for (let i = 0; i <= segs; i++) {
      const u = i === segs ? 0 : i / segs, a = u * Math.PI * 2, q = pc[i];
      const lobe = 0.76 + 0.24 * Math.sin(a * 6 + 0.7) + 0.14 * Math.cos(a * 11 - 0.3);
      const spread = (isGround ? 0.24 : 0.22) * lobe;
      let x = q.x, y = q.y, z = 0, dVal = 0;

      if (k === 0) { x = q.x + q.nx * spread; y = q.y + q.ny * spread; z = 0.004; dVal = 0.0; }
      else if (k === 1) { x = q.x + q.nx * (spread * 0.45); y = q.y + q.ny * (spread * 0.45); z = zRim * 0.65; dVal = 0.12; }
      else if (k === 2) { x = q.x + q.nx * 0.02; y = q.y + q.ny * 0.02; z = zRim; dVal = 0.24; }
      else if (k <= 7) {
        const t = (k - 2) / 5;
        const inward = 1.0 - 0.18 * t + 0.04 * Math.sin(t * Math.PI * 3 + i * 0.8);
        x = (q.x - q.nx * 0.02) * inward;
        y = (q.y - q.ny * 0.02) * inward + yShiftAt(t);
        z = THREE.MathUtils.lerp(zRim * 0.92, zFloor + 0.015, Math.pow(t, 0.88));
        dVal = 0.28 + 0.36 * t;
      } else if (k === 8) {
        x = (q.x - q.nx * 0.02) * 0.80; y = (q.y - q.ny * 0.02) * 0.80 + yShiftAt(1.0); z = zFloor; dVal = 0.84;
      } else {
        x = q.x * 0.05; y = q.y * 0.05 + yShiftAt(1.0); z = zFloor; dVal = 1.0;
      }
      pos.push(x, y, z);
      uv.push(u * 2, k / (rings - 1));
      depthAttr.push(dVal);
    }
  }
  for (let k = 0; k < rings - 1; k++) {
    for (let i = 0; i < segs; i++) {
      const a = k * STR + i, b = a + 1, c = a + STR, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cavernGeo = new THREE.BufferGeometry();
  cavernGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cavernGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  cavernGeo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depthAttr, 1));
  cavernGeo.setIndex(idx);
  cavernGeo.computeVertexNormals();

  // Inward-caving broken concrete chunks
  const debParts: THREE.BufferGeometry[] = [];
  const debCount = isGround ? 18 : 14;
  for (let i = 0; i < debCount; i++) {
    const q = pc[Math.floor((i / debCount) * segs)];
    const inT = r.range(0.15, 0.55);
    const ang = Math.atan2(q.ny, q.nx);
    const bx = new THREE.BoxGeometry(r.range(0.06, 0.14), r.range(0.06, 0.13), r.range(0.04, 0.08));
    bx.applyMatrix4(new THREE.Matrix4().compose(
      V(q.x * (1.0 - 0.14 * inT), q.y * (1.0 - 0.14 * inT) + yShiftAt(inT), THREE.MathUtils.lerp(zRim * 0.85, zFloor + 0.08, inT)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.sin(ang) * 0.55, Math.cos(ang) * 0.55, r.range(-0.4, 0.4), 'YXZ')),
      V(1, 1, 1),
    ));
    debParts.push(bx);
  }

  // Partially burnt wood-like branching tendrils spreading outward
  const branchParts: THREE.BufferGeometry[] = [];
  const growBranch = (pStart: THREE.Vector3, ang: number, len: number, rad: number, depth: number) => {
    const bnd = r.range(-0.26, 0.26);
    const pMid = V(
      pStart.x + Math.cos(ang) * len * 0.52 - Math.sin(ang) * bnd * 0.5,
      pStart.y + Math.sin(ang) * len * 0.52 + Math.cos(ang) * bnd * 0.5,
      Math.max(0.008, pStart.z * 0.55),
    );
    const pEnd = V(
      pStart.x + Math.cos(ang) * len - Math.sin(ang) * bnd,
      pStart.y + Math.sin(ang) * len + Math.cos(ang) * bnd,
      0.006,
    );
    branchParts.push(taperedTube([pStart, pMid, pEnd], rad, rad * 0.28, 6, 4, 0.22));
    if (depth < 2) {
      const forks = depth === 0 ? 2 : (r.chance(0.55) ? 2 : 1);
      for (let f = 0; f < forks; f++) {
        const side = f === 0 ? 1 : -1;
        const fStart = pStart.clone().lerp(pEnd, r.range(0.42, 0.78));
        fStart.z = Math.max(0.007, fStart.z);
        growBranch(fStart, ang + side * r.range(0.38, 0.82), len * r.range(0.52, 0.72), rad * 0.56, depth + 1);
      }
    }
  };
  const trunks = isGround ? 12 : 14;
  for (let i = 0; i < trunks; i++) {
    const q = pc[Math.floor((i / trunks) * segs)];
    growBranch(V(q.x - q.nx * 0.02, q.y - q.ny * 0.02, zRim * 0.90), Math.atan2(q.ny, q.nx) + r.range(-0.32, 0.32), r.range(0.24, 0.46), r.range(0.022, 0.036), 0);
  }
  const branchGeo = mergeClean(branchParts);

  // Dual-layer dark charred veils hovering above the lava
  const veilParts: THREE.BufferGeometry[] = [];
  const addVeil = (count: number, depthRatio: number, rMin: number, rMax: number) => {
    const zLayer = THREE.MathUtils.lerp(zRim * 0.82, zFloor + dropDepth * 0.28, depthRatio);
    const yOff = yShiftAt(depthRatio), sc = 1.0 - 0.14 * depthRatio;
    for (let i = 0; i < count; i++) {
      const a0 = r.range(0, 1), a1 = (a0 + r.range(0.22, 0.66)) % 1, p0 = peri(a0), p1 = peri(a1);
      const sag = dropDepth * r.range(0.08, 0.20), pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 6; k++) {
        const u = k / 6, env = Math.sin(u * Math.PI);
        pts.push(V(
          THREE.MathUtils.lerp(p0.x * sc, p1.x * sc, u) + r.range(-0.035, 0.035) * env,
          THREE.MathUtils.lerp(p0.y * sc, p1.y * sc, u) + yOff + r.range(-0.035, 0.035) * env,
          zLayer - sag * env,
        ));
      }
      veilParts.push(taperedTube(pts, r.range(rMin, rMax), rMin * 0.75, 7, 4, 0.12));
    }
  };
  addVeil(isGround ? 10 : 12, 0.22, 0.0032, 0.0060);
  addVeil(isGround ? 8 : 10, 0.62, 0.0022, 0.0042);

  return {
    cavernGeo,
    debrisGeo: mergeClean(debParts),
    branchGeo,
    veilGeo: mergeClean(veilParts),
  };
}

function getAssets(): RiftAssets {
  if (_assets) return _assets;
  const woodTex = makeNoiseTex(612, '#2d1e15', 'rgba(8,5,4,0.55)', true);
  _assets = {
    noiseTex: makeNoiseTex(62270, '#787878', 'rgba(18,18,18,0.45)'),
    floorPack: buildCavernPack(0.75, 0.78, 0.06, -0.68, true, 8842),
    wallPack:  buildCavernPack(0.32, 0.86, 0.16,  0.008, false, 8843),
    debrisMat: new THREE.MeshStandardMaterial({ color: 0x4a4a46, roughness: 0.94 }),
    branchMat: new THREE.MeshStandardMaterial({ color: 0x1b130e, map: woodTex, bumpMap: woodTex, bumpScale: 0.04, roughness: 0.56, metalness: 0.08 }),
    veilMat:   new THREE.MeshStandardMaterial({ color: 0x070505, roughness: 0.78, metalness: 0.06 }),
  };
  return _assets;
}

export function setRiftWallTexture(tex: THREE.Texture | null): void {
  const a = getAssets();
  a.debrisMat.map = tex;
  a.debrisMat.bumpMap = tex;
  a.debrisMat.bumpScale = 0.20;
  a.debrisMat.needsUpdate = true;
}

export class RiftGate {
  static setView(_heightPx: number, _fovDeg: number) { /* no particles */ }

  readonly group = new THREE.Group();
  active = false;
  mode: RiftMode = 'floor';
  worldCenter = new THREE.Vector3();
  glowLevel = 0;

  private crustMat: THREE.ShaderMaterial;
  private cavernMesh: THREE.Mesh;
  private debrisMesh: THREE.Mesh;
  private branchMesh: THREE.Mesh;
  private veilMesh: THREE.Mesh;
  private phase = Math.random() * 6.283;

  constructor(scene: THREE.Scene) {
    const a = getAssets();
    this.crustMat = new THREE.ShaderMaterial({
      uniforms: {
        uN: { value: a.noiseTex },
        uT: { value: 0 },
        uG: { value: 1.0 },
        uAlpha: { value: 1.0 },
        uHeat: { value: 1.0 },
      },
      vertexShader: CRUST_VERT,
      fragmentShader: CRUST_FRAG,
      transparent: true,
      side: THREE.DoubleSide,
    });

    this.cavernMesh = new THREE.Mesh(a.floorPack.cavernGeo, this.crustMat);
    this.debrisMesh = new THREE.Mesh(a.floorPack.debrisGeo, a.debrisMat);
    this.branchMesh = new THREE.Mesh(a.floorPack.branchGeo, a.branchMat);
    this.veilMesh   = new THREE.Mesh(a.floorPack.veilGeo, a.veilMat);
    this.cavernMesh.frustumCulled = this.debrisMesh.frustumCulled = this.branchMesh.frustumCulled = this.veilMesh.frustumCulled = false;

    this.group.add(this.cavernMesh, this.debrisMesh, this.branchMesh, this.veilMesh);
    this.group.visible = false;
    scene.add(this.group);
  }

  private applyPack(isGround: boolean) {
    const a = getAssets();
    const p = isGround ? a.floorPack : a.wallPack;
    this.cavernMesh.geometry = p.cavernGeo;
    this.debrisMesh.geometry = p.debrisGeo;
    this.branchMesh.geometry = p.branchGeo;
    this.veilMesh.geometry   = p.veilGeo;
    this.crustMat.uniforms.uG.value = isGround ? 1.0 : 0.0;
  }

  setupFloor(t0: number, len: number, half: number) {
    this.mode = 'floor';
    this.active = true;
    this.applyPack(true);
    const sc = cfg.riftSize;
    const yc = -(t0 + (len + 1) / 2) * R;
    const zc = -(t0 + len / 2) * D;
    this.worldCenter.set(0, yc + 0.15, zc);

    this.group.position.set(0, yc, zc);
    this.group.rotation.set(-Math.PI / 2 - SLOPE, 0, 0, 'YXZ');
    this.group.scale.set((half / 0.85) * sc, ((len * D * 0.54) / 0.78) * sc, 1.0);
    this.group.visible = true;
  }

  setupAxeCeiling(tMid: number, half: number) {
    this.mode = 'ceiling';
    this.active = true;
    this.applyPack(false);
    const sc = cfg.riftSize;
    const yc = -tMid * R + STAIR.height - 0.01;
    const zc = -tMid * D;
    this.worldCenter.set(0, yc - 0.24, zc);

    this.group.position.set(0, yc, zc);
    this.group.rotation.set(Math.PI / 2 - SLOPE, 0, 0, 'YXZ');
    this.group.scale.set((half / 0.85) * 1.15 * sc, 0.95 * sc, 1.0);
    this.group.visible = true;
  }

  setupWall(pos: THREE.Vector3, yaw: number) {
    this.mode = 'wall';
    this.active = true;
    this.applyPack(false);
    const sc = cfg.riftSize;
    this.worldCenter.copy(pos);

    this.group.position.copy(pos);
    this.group.rotation.set(0, yaw, 0, 'YXZ');
    this.group.scale.set(sc, sc, 1.0);
    this.group.visible = true;
  }

  release() {
    this.active = false;
    this.glowLevel = 0;
    this.group.visible = false;
  }

  update(time: number, _dt: number, camPos: THREE.Vector3, far: number) {
    if (!this.active) { this.glowLevel = 0; return; }
    const dist = camPos.z - this.worldCenter.z;

    const vis = this.mode === 'wall'
      ? (dist > -1.8 ? sm(8.5, 4.2, dist) : 1 - sm(1.8, 5.0, -dist))
      : (1 - sm(far * 0.78, far * 1.30, Math.abs(dist))) * (dist < 0 ? 1 - sm(2.5, 7.5, -dist) : 1);

    if (vis <= 0.01) {
      this.group.visible = false;
      this.glowLevel = 0;
      return;
    }
    this.group.visible = true;

    const thermal = 0.86 + 0.14 * Math.sin(time * 1.1 + this.phase);
    this.glowLevel = vis * thermal * (this.mode === 'floor' ? 1.0 : 0.65);

    this.crustMat.uniforms.uT.value = time;
    this.crustMat.uniforms.uAlpha.value = vis;
    this.crustMat.uniforms.uHeat.value = thermal;
  }
}
