import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TUNE, EditKind, STAIR, treadTop, wallHalf } from '../config';

export const BASE = import.meta.env.BASE_URL;
const TINT = new THREE.Color();
const HSL = { h: 0, s: 0, l: 0 };
const GLTF = new GLTFLoader();

export const smooth = (a: number, b: number, x: number) => {
  const v = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return v * v * (3 - 2 * v);
};

export function ground(z: number, baseDist: number) {
  const m = Math.max(0, Math.floor(-z / STAIR.depth));
  return {
    m,
    y: treadTop(m),
    z: -(m + 0.5) * STAIR.depth,
    half: wallHalf(baseDist, m + 0.5),
  };
}

export interface ModelSpec {
  file: string;
  height?: number;
  longest?: number;
  emissive?: boolean;
  alignLongestToX?: boolean;
}

export interface Template {
  root: THREE.Group;
  box: THREE.Box3;
  pts?: Float32Array;
  hitR?: number;
}

export function samplePoints(root: THREE.Object3D, maxPts = 280): { pts: Float32Array; cell: number } {
  root.updateMatrixWorld(true);
  let totalVerts = 0;
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry?.attributes.position) {
      totalVerts += m.geometry.attributes.position.count;
    }
  });
  const stride = Math.max(1, Math.floor(totalVerts / maxPts));
  const v = new THREE.Vector3();
  const out: number[] = [];

  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const pos = m.geometry.attributes.position;
    if (!pos) return;
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      out.push(v.x, v.y, v.z);
    }
  });
  return { pts: new Float32Array(out), cell: 0.055 };
}

export const DIM_READ = {
  nearOn: { value: 1 },
  rimColor: { value: new THREE.Color(0x9ab8c0) },
};

/**
 * Grounded hallway material pass (zero fake body glow, tight near-lens guard so obstacles stay solid).
 */
export function applyDimReadability(root: THREE.Object3D, styleHex = 0x9ab8c0): void {
  harmonizeMaterials(root, styleHex);
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats as THREE.MeshStandardMaterial[]) {
      if (!(m as any).isMeshStandardMaterial) continue;
      if (m.userData._skipHarmonize) continue;
      if (m.userData._clipDissolvePatched) continue;
      m.userData._clipDissolvePatched = true;
      m.onBeforeCompile = sh => {
        sh.uniforms.uNearOn = DIM_READ.nearOn;
        sh.fragmentShader =
          'uniform float uNearOn;\n' +
          sh.fragmentShader.replace(
            '#include <dithering_fragment>',
            `#include <dithering_fragment>
             float rvC = mix(1.0, smoothstep(0.06, 0.18, length(vViewPosition)), uNearOn);
             float rvN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
             if (rvC < rvN) discard;`,
          );
      };
      m.customProgramCacheKey = () => 'clipDissolveTight';
      m.needsUpdate = true;
    }
  });
}

/** Re-tints and grounds all standard materials under `root` to match the active hallway palette. */
export function harmonizeMaterials(root: THREE.Object3D, styleHex: number): void {
  TINT.setHex(styleHex);
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats as THREE.MeshStandardMaterial[]) {
      if (!(m as any).isMeshStandardMaterial) continue;
      if (m.userData._skipHarmonize) continue;

      if (m.emissive) m.emissive.setHex(0x000000);
      m.emissiveIntensity = 0;
      m.emissiveMap = null;
      m.fog = true;
      m.transparent = false;
      m.opacity = 1;

      m.roughness = Math.max(m.roughness ?? 0.85, 0.74);
      m.metalness = Math.min(m.metalness ?? 0.05, 0.28);

      if (m.color) {
        if (typeof m.userData._rawHex !== 'number') {
          m.userData._rawHex = m.color.getHex();
        }
        const c = new THREE.Color(m.userData._rawHex);
        c.getHSL(HSL);
        c.setHSL(HSL.h, HSL.s * 0.42, Math.min(HSL.l * 0.72, 0.56));
        c.lerp(TINT, 0.24);
        m.color.copy(c);
      }
      m.needsUpdate = true;
    }
  });
}

const loadQueue: (() => void)[] = [];
let loadingActive = false;

function pumpQueue() {
  if (loadingActive || !loadQueue.length) return;
  loadingActive = true;
  const task = loadQueue.shift()!;
  const schedule = (fn: () => void) => {
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(fn, { timeout: 600 });
    else setTimeout(fn, 140);
  };
  schedule(task);
}

export function loadModel(spec: ModelSpec, done: (t: Template) => void) {
  if (!spec.file) return;
  loadQueue.push(() => {
    GLTF.load(
      `${BASE}models/${spec.file}`,
      gltf => {
        const model = gltf.scene;
        model.updateMatrixWorld(true);

        if (spec.alignLongestToX) {
          const s = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
          if (s.y >= s.x && s.y >= s.z) model.rotation.z = Math.PI / 2;
          else if (s.z >= s.x && s.z >= s.y) model.rotation.y = Math.PI / 2;
          model.updateMatrixWorld(true);
        }

        let box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const ref = spec.height ? size.y : Math.max(size.x, size.y, size.z);
        const target = spec.height ?? spec.longest ?? 1;
        model.scale.multiplyScalar(target / Math.max(ref, 0.0001));
        model.updateMatrixWorld(true);

        box = new THREE.Box3().setFromObject(model);
        const c = box.getCenter(new THREE.Vector3());
        model.position.set(-c.x, -box.min.y, -c.z);

        const root = new THREE.Group();
        root.add(model);
        root.updateMatrixWorld(true);
        done({ root, box: new THREE.Box3().setFromObject(root) });

        loadingActive = false;
        setTimeout(pumpQueue, 120);
      },
      undefined,
      () => {
        loadingActive = false;
        setTimeout(pumpQueue, 60);
      },
    );
  });
  pumpQueue();
}

export class Actor {
  readonly holder = new THREE.Group();
  readonly pivot = new THREE.Group();
  readonly box = new THREE.Box3();
  pts: Float32Array | null = null;
  hitR = 0.025;
  private mats: THREE.MeshStandardMaterial[] = [];
  ready = false;
  active = false;
  alpha = 0;
  z = 0;
  y = 0;
  half = 0.85;
  side: -1 | 1 = 1;
  jx = 0;
  jyaw = 0;
  js = 1;

  phase = Math.random() * 6.283;
  lean = 0;
  roll = 0;
  breathe = 1;
  yOff = 0;
  xOff = 0;
  yawX = 0;
  scaleX = 1;

  constructor(readonly kind: EditKind, scene: THREE.Scene) {
    this.holder.add(this.pivot);
    this.holder.visible = false;
    this.holder.userData.kind = kind;
    scene.add(this.holder);
  }

  attachOwn(t: Template, emissive: boolean) {
    this.pivot.clear();
    this.mats.length = 0;
    const root = t.root.clone(true);
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      const fix = (m: THREE.Material) => {
        const mat = m.clone() as THREE.MeshStandardMaterial;
        if (mat.color) mat.userData.baseHex = mat.color.getHex();
        mat.transparent = true;
        mat.opacity = this.alpha;
        mat.roughness = Math.max(mat.roughness ?? 0.88, 0.84);
        mat.metalness = Math.min(mat.metalness ?? 0, 0.15);
        if (emissive && 'emissive' in mat) {
          mat.emissive = new THREE.Color(0xc8d2d8);
          mat.emissiveMap = mat.map ?? null;
          mat.emissiveIntensity = 0;
        }
        this.mats.push(mat);
        return mat;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fix) : fix(mesh.material);
    });
    this.pivot.add(root);
    this.box.copy(t.box);
    this.ready = true;
  }

  attachShared(t: Template) {
    this.pivot.clear();
    const root = t.root.clone(true);
    root.traverse(obj => { obj.frustumCulled = false; });
    this.pivot.add(root);
    this.box.copy(t.box);
    this.pts = t.pts && t.pts.length ? t.pts : null;
    this.hitR = t.hitR ?? 0.025;
    this.ready = true;
  }

  jitter(on: boolean) {
    const r = () => Math.random() * 2 - 1;
    this.jx = on ? r() * 0.07 : 0;
    this.jyaw = on ? r() * 0.22 : 0;
    this.js = on ? 1 + r() * 0.04 : 1;
  }

  place(base: { x: number; y: number; z: number; yaw: number }, mirror: boolean) {
    const t = TUNE[this.kind];
    this.holder.position.set(0, base.y, base.z);
    this.holder.scale.set(mirror ? -1 : 1, this.breathe, 1);
    this.holder.rotation.x = this.lean;
    this.pivot.position.set(base.x + t.x + this.jx + this.xOff, t.y + this.yOff, t.z);
    this.pivot.rotation.set(t.rx, base.yaw + t.ry + this.jyaw + this.yawX, t.rz + this.roll, 'YXZ');
    const sc = t.s * this.js;
    this.pivot.scale.set(sc * this.scaleX, sc, sc);
  }

  worldBox(out: THREE.Box3) {
    this.holder.updateMatrixWorld(true);
    return out.copy(this.box).applyMatrix4(this.pivot.matrixWorld);
  }

  worldPoints(out: Float32Array, h: { hx: number; hy: number; hz: number }): number {
    const p = this.pts;
    if (!p) return 0;
    this.holder.updateMatrixWorld(true);
    const e = this.pivot.matrixWorld.elements;
    const n = Math.min(p.length / 3, out.length / 3);
    for (let i = 0; i < n; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      out[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      out[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      out[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    if (h.hx !== 1 || h.hy !== 1 || h.hz !== 1) {
      const bx = (this.box.min.x + this.box.max.x) / 2;
      const by = (this.box.min.y + this.box.max.y) / 2;
      const bz = (this.box.min.z + this.box.max.z) / 2;
      const cx = e[0] * bx + e[4] * by + e[8] * bz + e[12];
      const cy = e[1] * bx + e[5] * by + e[9] * bz + e[13];
      const cz = e[2] * bx + e[6] * by + e[10] * bz + e[14];
      for (let i = 0; i < n; i++) {
        out[i * 3] = cx + (out[i * 3] - cx) * h.hx;
        out[i * 3 + 1] = cy + (out[i * 3 + 1] - cy) * h.hy;
        out[i * 3 + 2] = cz + (out[i * 3 + 2] - cz) * h.hz;
      }
    }
    return n;
  }

  setAlpha(a: number) {
    this.alpha = a;
    this.holder.visible = a > 0.004;
    for (const m of this.mats) m.opacity = a;
  }

  show(v: boolean) { this.holder.visible = v; }

  tint(hex: number, k: number) {
    const c = TINT.set(hex);
    for (const m of this.mats) {
      if (typeof m.userData.baseHex === 'number') {
        m.color.setHex(m.userData.baseHex).lerp(c, k);
      }
    }
  }

  resetLife() { this.lean = 0; this.roll = 0; this.breathe = 1; this.yOff = 0; this.xOff = 0; this.yawX = 0; this.scaleX = 1; }
  setGlow(v: number) { for (const m of this.mats) m.emissiveIntensity = v; }
  hide() { this.active = false; this.setAlpha(0); this.setGlow(0); }
}
