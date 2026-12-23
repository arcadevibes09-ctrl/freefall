import * as THREE from 'three';
import { Rng } from '../../core/rng';

export type PropFn = (rng: Rng, kit: PropKit) => THREE.Object3D;
export interface PropSpec {
  name: string; make: PropFn; weight: number; side: 'left' | 'right' | 'both'; y: [number, number]; margin: number;
}

const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

export class PropKit {
  readonly box = new THREE.BoxGeometry(1, 1, 1);
  readonly cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  readonly plane = new THREE.PlaneGeometry(1, 1);
  readonly art: THREE.CanvasTexture[] = [];
  readonly stains: THREE.CanvasTexture[] = [];
  readonly cracks: THREE.CanvasTexture[] = [];
  private mats = new Map<string, THREE.Material>();

  constructor(seed: number) {
    const rng = new Rng(seed ^ 0x9e3779b1);
    for (let i = 0; i < 5; i++) this.art.push(mkArt(rng));
    for (let i = 0; i < 3; i++) this.stains.push(mkStain(rng));
    for (let i = 0; i < 2; i++) this.cracks.push(mkCrack(rng));
  }

  mat(col: number, rough = 0.8, metal = 0) {
    const k = `m${col}-${rough}-${metal}`;
    let m = this.mats.get(k) as THREE.MeshStandardMaterial | undefined;
    if (!m) this.mats.set(k, m = new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: metal }));
    return m;
  }

  texMat(t: THREE.Texture, decal: boolean) {
    const k = `t${t.uuid}`;
    let m = this.mats.get(k) as THREE.MeshStandardMaterial | undefined;
    if (!m) this.mats.set(k, m = new THREE.MeshStandardMaterial({ map: t, roughness: decal ? 1 : 0.55, transparent: decal, depthWrite: !decal, polygonOffset: decal, polygonOffsetFactor: -2 }));
    return m;
  }

  dispose() {
    this.box.dispose(); this.cyl.dispose(); this.plane.dispose();
    this.mats.forEach(m => m.dispose());
    [...this.art, ...this.stains, ...this.cracks].forEach(t => t.dispose());
  }
}

function mkArt(rng: Rng) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 160;
  const g = c.getContext('2d')!, hue = rng.range(20, 50), gr = g.createLinearGradient(0, 0, 0, 160);
  gr.addColorStop(0, `hsl(${hue},25%,${rng.range(35, 55)}%)`); gr.addColorStop(1, `hsl(${hue},30%,${rng.range(15, 30)}%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 160); g.fillStyle = 'rgba(20,15,10,0.85)';
  if (rng.chance(0.55)) { g.beginPath(); g.ellipse(64, 70, 22, 28, 0, 0, 6.283); g.fill(); g.beginPath(); g.ellipse(64, 150, 50, 40, 0, 0, 6.283); g.fill(); }
  else { g.fillRect(0, 100, 128, 60); g.beginPath(); g.moveTo(0, 100); g.lineTo(40, 70); g.lineTo(80, 95); g.lineTo(128, 60); g.lineTo(128, 100); g.fill(); }
  return tex(c);
}

function mkStain(rng: Rng) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!, r = g.createRadialGradient(128, 110, 5, 128, 110, rng.range(70, 115));
  r.addColorStop(0, 'rgba(35,25,12,0.55)'); r.addColorStop(0.6, 'rgba(35,25,12,0.22)'); r.addColorStop(1, 'rgba(35,25,12,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5; i++) {
    const x = rng.range(70, 186), h = rng.range(60, 140), d = g.createLinearGradient(0, 110, 0, 110 + h);
    d.addColorStop(0, 'rgba(35,25,12,0.3)'); d.addColorStop(1, 'rgba(35,25,12,0)');
    g.fillStyle = d; g.fillRect(x, 110, rng.range(3, 8), Math.min(h, 146));
  }
  return tex(c);
}

function mkCrack(rng: Rng) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d')!; g.strokeStyle = 'rgba(10,8,6,0.85)'; g.lineCap = 'round';
  const walk = (x: number, y: number, w: number, dp: number) => {
    g.lineWidth = w; g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 14; i++) {
      x += rng.range(-9, 9); y += rng.range(8, 16); g.lineTo(x, y);
      if (dp < 2 && rng.chance(0.18)) { g.stroke(); walk(x, y, w * 0.6, dp + 1); g.beginPath(); g.moveTo(x, y); }
    }
    g.stroke();
  };
  walk(64, 4, 2, 0); return tex(c);
}

const add = (g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); g.add(m); return m;
};

export const WALL_PROPS: Record<string, PropSpec> = {
  frame: { name: 'frame', weight: 3, side: 'both', y: [1.2, 2.0], margin: 0.4, make: (r, k) => {
    const g = new THREE.Group(), w = r.range(0.28, 0.55), h = w * r.range(0.75, 1.3);
    add(g, k.box, k.mat(0x2b1d12, 0.6), w, h, 0.03, 0, 0, 0.015);
    add(g, k.plane, k.texMat(r.pick(k.art), false), w - 0.05, h - 0.05, 1, 0, 0, 0.032);
    g.rotation.z = r.range(-0.08, 0.08); return g;
  }},
  sw: { name: 'switch', weight: 1, side: 'left', y: [1.0, 1.3], margin: 0.3, make: (_r, k) => {
    const g = new THREE.Group();
    add(g, k.box, k.mat(0xd8d2c0, 0.5), 0.075, 0.12, 0.012, 0, 0, 0.006);
    add(g, k.box, k.mat(0xb8b2a0, 0.5), 0.015, 0.04, 0.02, 0, 0.01, 0.018); return g;
  }},
  vent: { name: 'vent', weight: 1, side: 'both', y: [0.3, 0.6], margin: 0.4, make: (_r, k) => {
    const g = new THREE.Group();
    add(g, k.box, k.mat(0x2b2b2b, 0.6, 0.3), 0.34, 0.22, 0.035, 0, 0, 0.0175);
    for (let i = -2; i <= 2; i++) add(g, k.box, k.mat(0x050505, 1), 0.3, 0.012, 0.02, 0, i * 0.04, 0.03); return g;
  }},
  pipe: { name: 'pipe', weight: 2, side: 'left', y: [1.8, 2.3], margin: 1.2, make: (r, k) => {
    const g = new THREE.Group(), len = r.range(1.4, 2.2), rad = r.range(0.06, 0.1);
    add(g, k.cyl, k.mat(0x3a3f3c, 0.5, 0.6), rad, len, rad, 0, 0, 0.06).rotation.z = Math.PI / 2;
    for (const x of [-len * 0.4, len * 0.4]) add(g, k.box, k.mat(0x222222, 0.7, 0.4), 0.03, rad + 0.04, 0.06, x, 0, 0.03); return g;
  }},
  shelf: { name: 'shelf', weight: 1, side: 'left', y: [1.3, 1.8], margin: 0.7, make: (r, k) => {
    const g = new THREE.Group(), w = r.range(0.6, 1.0), n = r.int(2, 4);
    add(g, k.box, k.mat(0x4a3320, 0.8), w, 0.03, 0.22, 0, 0, 0.11);
    for (const x of [-w * 0.38, w * 0.38]) add(g, k.box, k.mat(0x222222, 0.7), 0.025, 0.14, 0.025, x, -0.08, 0.02);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.1 + (i / Math.max(1, n - 1)) * (w - 0.2), s = r.range(0.08, 0.17);
      const col = r.pick([0x6b4a3a, 0x3d4a3a, 0x555a60, 0x7a6a4a]);
      add(g, r.chance(0.5) ? k.box : k.cyl, k.mat(col, 0.65), s, s * 1.35, s, x, 0.015 + s * 0.68, 0.11);
    }
    return g;
  }},
  clock: { name: 'clock', weight: 1, side: 'both', y: [1.5, 2.1], margin: 0.4, make: (r, k) => {
    const g = new THREE.Group();
    add(g, k.cyl, k.mat(0x241a12, 0.6), 0.36, 0.03, 0.36, 0, 0, 0.015).rotation.x = Math.PI / 2;
    add(g, k.cyl, k.mat(0xcfc8b5, 0.6), 0.32, 0.03, 0.32, 0, 0, 0.022).rotation.x = Math.PI / 2;
    for (const l of [0.11, 0.08]) {
      const pv = new THREE.Group(); pv.position.z = 0.045; pv.rotation.z = r.range(0, 6.28);
      add(pv, k.box, k.mat(0x101010, 0.7), 0.01, l, 0.006, 0, l / 2, 0); g.add(pv);
    }
    return g;
  }},
  stain: { name: 'stain', weight: 3, side: 'both', y: [0.6, 1.9], margin: 0.5, make: (r, k) => {
    const g = new THREE.Group(), s = r.range(0.6, 1.3);
    add(g, k.plane, k.texMat(r.pick(k.stains), true), s, s * r.range(1, 1.8), 1, 0, 0, 0.003); return g;
  }},
  crack: { name: 'crack', weight: 2, side: 'both', y: [0.9, 1.9], margin: 0.4, make: (r, k) => {
    const g = new THREE.Group(), h = r.range(0.5, 1.2);
    add(g, k.plane, k.texMat(r.pick(k.cracks), true), h * 0.5, h, 1, 0, 0, 0.003);
    g.rotation.z = r.range(-0.5, 0.5); return g;
  }},
};
