import * as THREE from 'three';
import { Rng } from '../../core/rng';

export type PropFactory = (rng: Rng, kit: PropKit) => THREE.Object3D;
export interface PropSpec { name: string; make: PropFactory; weight: number; side: 'left' | 'right' | 'both'; y: [number, number]; margin: number; }

function cTex(w: number, h: number, fn: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class PropKit {
  readonly box = new THREE.BoxGeometry(1, 1, 1);
  readonly cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  readonly plane = new THREE.PlaneGeometry(1, 1);
  readonly art: THREE.CanvasTexture[] = [];
  readonly stains: THREE.CanvasTexture[] = [];
  readonly cracks: THREE.CanvasTexture[] = [];
  readonly flyers: THREE.CanvasTexture[] = [];
  private mats = new Map<string, THREE.Material>();

  constructor(seed: number) {
    const rng = new Rng(seed ^ 0x9e3779b1);
    for (let i = 0; i < 4; i++) this.art.push(cTex(96, 120, g => {
      const hue = rng.range(20, 50), gr = g.createLinearGradient(0, 0, 0, 120);
      gr.addColorStop(0, `hsl(${hue},22%,38%)`); gr.addColorStop(1, `hsl(${hue},26%,18%)`);
      g.fillStyle = gr; g.fillRect(0, 0, 96, 120); g.fillStyle = 'rgba(18,14,10,0.85)';
      g.beginPath(); g.ellipse(48, 52, 16, 22, 0, 0, 6.283); g.fill();
    }));
    for (let i = 0; i < 3; i++) this.stains.push(cTex(128, 128, g => {
      const r = g.createRadialGradient(64, 55, 4, 64, 55, 52);
      r.addColorStop(0, 'rgba(30,22,12,0.58)'); r.addColorStop(1, 'rgba(30,22,12,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    }));
    for (let i = 0; i < 2; i++) this.cracks.push(cTex(96, 192, g => {
      g.strokeStyle = 'rgba(8,6,5,0.88)'; g.lineWidth = 2.2; g.beginPath(); let x = 48, y = 4; g.moveTo(x, y);
      for (let k = 0; k < 14; k++) { x += rng.range(-9, 9); y += rng.range(8, 14); g.lineTo(x, y); }
      g.stroke();
    }));
    for (let i = 0; i < 3; i++) this.flyers.push(cTex(96, 128, g => {
      g.fillStyle = rng.chance(0.5) ? '#b7ad98' : '#a8a294';
      g.fillRect(6, 4, 84, 118);
      g.fillStyle = 'rgba(32,26,22,0.72)'; g.fillRect(14, 16, 68, 10);
      for (let y = 38; y < 104; y += 11) g.fillRect(14, y, rng.range(36, 66), 4);
      g.fillStyle = 'rgba(120,28,22,0.45)'; g.fillRect(14, 108, 28, 6);
    }));
  }

  mat(col: number, rough = 0.85, metal = 0) {
    const k = `m${col}-${rough}-${metal}`; let m = this.mats.get(k) as THREE.MeshStandardMaterial | undefined;
    if (!m) { m = new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: metal }); this.mats.set(k, m); }
    return m;
  }
  texMat(tex: THREE.Texture, decal: boolean) {
    const k = `t${tex.uuid}`; let m = this.mats.get(k) as THREE.MeshStandardMaterial | undefined;
    if (!m) { m = new THREE.MeshStandardMaterial({ map: tex, roughness: decal ? 1 : 0.78, transparent: decal, depthWrite: !decal, polygonOffset: decal, polygonOffsetFactor: -2 }); this.mats.set(k, m); }
    return m;
  }
  dispose() {
    this.box.dispose(); this.cyl.dispose(); this.plane.dispose();
    this.mats.forEach(m => m.dispose()); [...this.art, ...this.stains, ...this.cracks, ...this.flyers].forEach(t => t.dispose());
  }
}

const add = (g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); g.add(m); return m;
};

export const WALL_PROPS: Record<string, PropSpec> = {
  frame: { name: 'frame', weight: 2, side: 'both', y: [1.2, 1.9], margin: 0.4, make: (r, k) => { const g = new THREE.Group(), w = r.range(0.28, 0.52), h = w * r.range(0.8, 1.3); add(g, k.box, k.mat(0x2b1d12, 0.65), w, h, 0.03, 0, 0, 0.015); add(g, k.plane, k.texMat(r.pick(k.art), false), w - 0.05, h - 0.05, 1, 0, 0, 0.032); g.rotation.z = r.range(-0.16, 0.16); return g; } },
  sw: { name: 'switch', weight: 1, side: 'left', y: [1.0, 1.3], margin: 0.3, make: (_r, k) => { const g = new THREE.Group(); add(g, k.box, k.mat(0xc0baa8, 0.6), 0.075, 0.12, 0.014, 0, 0, 0.007); add(g, k.box, k.mat(0x9a9484, 0.6), 0.015, 0.04, 0.02, 0, 0.01, 0.018); return g; } },
  vent: { name: 'vent', weight: 2, side: 'both', y: [0.3, 0.65], margin: 0.4, make: (_r, k) => { const g = new THREE.Group(); add(g, k.box, k.mat(0x2b2d2e, 0.65, 0.35), 0.36, 0.24, 0.04, 0, 0, 0.02); for (let i = -2; i <= 2; i++) add(g, k.box, k.mat(0x050505, 1), 0.31, 0.014, 0.02, 0, i * 0.042, 0.035); return g; } },
  pipe: { name: 'pipe', weight: 3, side: 'left', y: [1.7, 2.35], margin: 1.2, make: (r, k) => { const g = new THREE.Group(), l = r.range(1.6, 2.6), d = r.range(0.05, 0.09); add(g, k.cyl, k.mat(0x3a3f3c, 0.55, 0.58), d, l, d, 0, 0, 0.055).rotation.z = Math.PI / 2; for (const x of [-l * 0.38, l * 0.38]) add(g, k.box, k.mat(0x1f2022, 0.7, 0.5), 0.035, d + 0.05, 0.07, x, 0, 0.035); return g; } },
  shelf: { name: 'shelf', weight: 1, side: 'left', y: [1.3, 1.8], margin: 0.7, make: (r, k) => { const g = new THREE.Group(), w = r.range(0.6, 1); add(g, k.box, k.mat(0x4a3320, 0.85), w, 0.03, 0.22, 0, 0, 0.11); g.rotation.z = r.range(-0.08, 0.08); return g; } },
  clock: { name: 'clock', weight: 1, side: 'both', y: [1.5, 2.1], margin: 0.4, make: (_r, k) => { const g = new THREE.Group(); add(g, k.cyl, k.mat(0x241a12, 0.65), 0.36, 0.03, 0.36, 0, 0, 0.015).rotation.x = Math.PI / 2; add(g, k.cyl, k.mat(0xc0b9a6, 0.7), 0.32, 0.03, 0.32, 0, 0, 0.022).rotation.x = Math.PI / 2; return g; } },
  stain: { name: 'stain', weight: 3, side: 'both', y: [0.5, 1.9], margin: 0.5, make: (r, k) => { const g = new THREE.Group(), s = r.range(0.6, 1.3); add(g, k.plane, k.texMat(r.pick(k.stains), true), s, s * r.range(1, 1.8), 1, 0, 0, 0.004); return g; } },
  crack: { name: 'crack', weight: 3, side: 'both', y: [0.8, 1.9], margin: 0.4, make: (r, k) => { const g = new THREE.Group(), h = r.range(0.55, 1.3); add(g, k.plane, k.texMat(r.pick(k.cracks), true), h * 0.5, h, 1, 0, 0, 0.004); g.rotation.z = r.range(-0.5, 0.5); return g; } },
  // New layered broken-wall & human-touch props:
  spall: { name: 'spall', weight: 4, side: 'both', y: [0.4, 2.1], margin: 0.5, make: (r, k) => { const g = new THREE.Group(), w = r.range(0.32, 0.78), h = r.range(0.24, 0.62); add(g, k.box, k.mat(0x22201e, 0.96), w, h, 0.014, 0, 0, 0.007); for (let i = 0; i < 3; i++) add(g, k.box, k.mat(0x4b4844, 0.94), w * r.range(0.28, 0.55), h * r.range(0.25, 0.48), 0.026, r.range(-w * 0.25, w * 0.25), r.range(-h * 0.25, h * 0.25), 0.014); return g; } },
  flyer: { name: 'flyer', weight: 3, side: 'both', y: [1.1, 1.85], margin: 0.4, make: (r, k) => { const g = new THREE.Group(), w = r.range(0.22, 0.34); add(g, k.plane, k.texMat(r.pick(k.flyers), false), w, w * 1.35, 1, 0, 0, 0.009); g.rotation.z = r.range(-0.22, 0.22); return g; } },
  fuse: { name: 'fuse', weight: 2, side: 'both', y: [1.15, 1.65], margin: 0.5, make: (_r, k) => { const g = new THREE.Group(); add(g, k.box, k.mat(0x303538, 0.6, 0.55), 0.34, 0.46, 0.11, 0, 0, 0.055); add(g, k.box, k.mat(0x16181a, 0.7, 0.4), 0.28, 0.38, 0.02, 0.01, 0, 0.112).rotation.y = 0.25; add(g, k.cyl, k.mat(0x222426, 0.5, 0.6), 0.024, 0.9, 0.024, 0, 0.65, 0.04); return g; } },
};
