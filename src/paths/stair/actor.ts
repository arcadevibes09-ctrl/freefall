import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STAIR, treadTop, wallHalf } from './config';

const BASE = import.meta.env.BASE_URL;
const GLTF = new GLTFLoader();
const TINT = new THREE.Color();

export function groundAt(z: number, baseDist: number) {
  const m = Math.max(0, Math.floor(-z / STAIR.depth));
  return { m, y: treadTop(m), z: -(m + 0.5) * STAIR.depth, half: wallHalf(baseDist, m + 0.5) };
}

export function loadGlb(file: string, height: number, done: (root: THREE.Group) => void) {
  setTimeout(() => GLTF.load(`${BASE}models/${file}`, gltf => {
    const model = gltf.scene; model.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(model);
    model.scale.multiplyScalar(height / Math.max(box.getSize(new THREE.Vector3()).y, 0.001));
    model.updateMatrixWorld(true); box = new THREE.Box3().setFromObject(model);
    const c = box.getCenter(new THREE.Vector3()); model.position.set(-c.x, -box.min.y, -c.z);
    const root = new THREE.Group(); root.add(model); done(root);
  }, undefined, () => {}), 180);
}

export class Actor {
  readonly holder = new THREE.Group();
  readonly pivot = new THREE.Group();
  private mats: THREE.MeshStandardMaterial[] = [];
  active = false; alpha = 0; z = 0; y = 0; half = 0.85; side: -1 | 1 = 1;
  jx = 0; jyaw = 0; js = 1; phase = Math.random() * 6.283;
  lean = 0; roll = 0; breathe = 1; yOff = 0; xOff = 0; yawX = 0; scaleX = 1;

  constructor(readonly kind: string, scene: THREE.Scene) { this.holder.add(this.pivot); this.holder.visible = false; scene.add(this.holder); }

  attachOwn(src: THREE.Group, emissive = true) {
    this.pivot.clear(); this.mats.length = 0;
    const root = src.clone(true);
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; m.frustumCulled = false;
      const fix = (orig: THREE.Material) => {
        const mat = orig.clone() as THREE.MeshStandardMaterial;
        if (mat.color) mat.userData.baseHex = mat.color.getHex();
        mat.transparent = true; mat.opacity = this.alpha;
        mat.roughness = Math.max(mat.roughness ?? 0.88, 0.84); mat.metalness = Math.min(mat.metalness ?? 0, 0.15);
        if (emissive && 'emissive' in mat) { mat.emissive = new THREE.Color(0xc8d2d8); mat.emissiveMap = mat.map ?? null; mat.emissiveIntensity = 0; }
        this.mats.push(mat); return mat;
      };
      m.material = Array.isArray(m.material) ? m.material.map(fix) : fix(m.material);
    });
    this.pivot.add(root);
  }

  attachShared(src: THREE.Group) { this.pivot.clear(); const r = src.clone(true); r.traverse(o => { o.frustumCulled = false; }); this.pivot.add(r); }
  jitter(on: boolean) { const r = () => Math.random() * 2 - 1; this.jx = on ? r() * 0.07 : 0; this.jyaw = on ? r() * 0.22 : 0; this.js = on ? 1 + r() * 0.04 : 1; }
  place(base: { x: number; y: number; z: number; yaw: number }, mirror: boolean) {
    this.holder.position.set(0, base.y, base.z); this.holder.scale.set(mirror ? -1 : 1, this.breathe, 1); this.holder.rotation.x = this.lean;
    this.pivot.position.set(base.x + this.jx + this.xOff, this.yOff, 0);
    this.pivot.rotation.set(0, base.yaw + this.jyaw + this.yawX, this.roll, 'YXZ');
    this.pivot.scale.set(this.js * this.scaleX, this.js, this.js);
  }
  setAlpha(a: number) { this.alpha = a; this.holder.visible = a > 0.004; for (const m of this.mats) m.opacity = a; }
  tint(hex: number, k: number) { TINT.set(hex); for (const m of this.mats) if (typeof m.userData.baseHex === 'number') m.color.setHex(m.userData.baseHex).lerp(TINT, k); }
  setGlow(v: number) { for (const m of this.mats) m.emissiveIntensity = v; }
  hide() { this.active = false; this.setAlpha(0); this.setGlow(0); }
}
