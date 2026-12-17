import * as THREE from 'three';
import { Rng } from '../core/rng';

// Every prop faces local +Z with its back on the z=0 plane (the wall surface).
// The staircase rotates/positions it onto the left or right wall.
export type PropFactory = (rng: Rng, kit: PropKit) => THREE.Object3D;
export interface PropSpec {
  name: string;
  make: PropFactory;
  weight: number;
  side: 'left' | 'right' | 'both';
  y: [number, number];   // height range on wall (slope frame)
  margin: number;        // keep this far from chunk ends (metres)
}

// ---------- shared resources (no per-prop geometry => no leaks) ----------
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
    for (let i = 0; i < 5; i++) this.art.push(makeArt(rng));
    for (let i = 0; i < 3; i++) this.stains.push(makeStain(rng));
    for (let i = 0; i < 2; i++) this.cracks.push(makeCrack(rng));
  }

  mat(color: number, rough = 0.8, metal = 0): THREE.MeshStandardMaterial {
    const key = `m${color}-${rough}-${metal}`;
    let m = this.mats.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); this.mats.set(key, m); }
    return m;
  }

  texMat(tex: THREE.Texture, decal: boolean): THREE.MeshStandardMaterial {
    const key = `t${tex.uuid}`;
    let m = this.mats.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        map: tex, roughness: decal ? 1 : 0.55, transparent: decal, depthWrite: !decal,
        polygonOffset: decal, polygonOffsetFactor: -2
      });
      this.mats.set(key, m);
    }
    return m;
  }

  dispose() {
    this.box.dispose(); this.cyl.dispose(); this.plane.dispose();
    this.mats.forEach(m => m.dispose());
    [...this.art, ...this.stains, ...this.cracks].forEach(t => t.dispose());
  }
}

function canvasTex(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeArt(rng: Rng) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 160;
  const g = c.getContext('2d')!;
  const hue = rng.range(20, 50);
  const grad = g.createLinearGradient(0, 0, 0, 160);
  grad.addColorStop(0, `hsl(${hue},25%,${rng.range(35, 55)}%)`);
  grad.addColorStop(1, `hsl(${hue},30%,${rng.range(15, 30)}%)`);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 160);
  g.fillStyle = 'rgba(20,15,10,0.85)';
  if (rng.chance(0.55)) { // faded portrait
    g.beginPath(); g.ellipse(64, 70, 22, 28, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(64, 150, 50, 40, 0, 0, Math.PI * 2); g.fill();
  } else {               // landscape
    g.fillRect(0, 100, 128, 60);
    g.beginPath(); g.moveTo(0, 100); g.lineTo(40, 70); g.lineTo(80, 95); g.lineTo(128, 60); g.lineTo(128, 100); g.fill();
  }
  const v = g.createRadialGradient(64, 80, 30, 64, 80, 110);
  v.addColorStop(0, 'rgba(255,240,200,0.10)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = v; g.fillRect(0, 0, 128, 160);
  return canvasTex(c);
}

function makeStain(rng: Rng) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(128, 110, 5, 128, 110, rng.range(70, 115));
  r.addColorStop(0, 'rgba(35,25,12,0.55)'); r.addColorStop(0.6, 'rgba(35,25,12,0.22)'); r.addColorStop(1, 'rgba(35,25,12,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5; i++) {
    const x = rng.range(70, 186), h = rng.range(60, 140);
    const d = g.createLinearGradient(0, 110, 0, 110 + h);
    d.addColorStop(0, 'rgba(35,25,12,0.3)'); d.addColorStop(1, 'rgba(35,25,12,0)');
    g.fillStyle = d; g.fillRect(x, 110, rng.range(3, 8), Math.min(h, 146));
  }
  return canvasTex(c);
}

function makeCrack(rng: Rng) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(10,8,6,0.85)'; g.lineCap = 'round';
  const walk = (x: number, y: number, w: number, depth: number) => {
    g.lineWidth = w; g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 14; i++) {
      x += rng.range(-9, 9); y += rng.range(8, 16);
      g.lineTo(x, y);
      if (depth < 2 && rng.chance(0.18)) { g.stroke(); walk(x, y, w * 0.6, depth + 1); g.beginPath(); g.moveTo(x, y); }
    }
    g.stroke();
  };
  walk(64, 4, 2, 0);
  return canvasTex(c);
}

// ---------- prop factories ----------
const add = (g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material,
  sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz); m.position.set(x, y, z); g.add(m); return m;
};

const frame: PropFactory = (rng, k) => {
  const g = new THREE.Group();
  const w = rng.range(0.28, 0.55), h = w * rng.range(0.75, 1.3);
  add(g, k.box, k.mat(0x2b1d12, 0.6), w, h, 0.03, 0, 0, 0.015);
  add(g, k.plane, k.texMat(rng.pick(k.art), false), w - 0.05, h - 0.05, 1, 0, 0, 0.032);
  g.rotation.z = rng.range(-0.08, 0.08); // slightly crooked
  return g;
};

const lightSwitch: PropFactory = (_r, k) => {
  const g = new THREE.Group();
  add(g, k.box, k.mat(0xd8d2c0, 0.5), 0.075, 0.12, 0.012, 0, 0, 0.006);
  add(g, k.box, k.mat(0xb8b2a0, 0.5), 0.015, 0.04, 0.02, 0, 0.01, 0.018);
  return g;
};

const vent: PropFactory = (_r, k) => {
  const g = new THREE.Group();
  add(g, k.box, k.mat(0x2b2b2b, 0.6, 0.3), 0.34, 0.22, 0.035, 0, 0, 0.0175);
  for (let i = -2; i <= 2; i++) add(g, k.box, k.mat(0x050505, 1), 0.30, 0.012, 0.02, 0, i * 0.04, 0.03);
  return g;
};

const pipe: PropFactory = (rng, k) => {
  const g = new THREE.Group();
  const len = rng.range(1.4, 2.2), r = rng.range(0.03, 0.05) * 2;
  const p = add(g, k.cyl, k.mat(0x3a3f3c, 0.5, 0.6), r, len, r, 0, 0, 0.06);
  p.rotation.z = Math.PI / 2; // lies along the wall
  for (const x of [-len * 0.4, len * 0.4]) add(g, k.box, k.mat(0x222222, 0.7, 0.4), 0.03, r + 0.04, 0.06, x, 0, 0.03);
  return g;
};

const shelf: PropFactory = (rng, k) => {
  const g = new THREE.Group();
  const w = rng.range(0.6, 1.0);
  add(g, k.box, k.mat(0x4a3320, 0.8), w, 0.03, 0.22, 0, 0, 0.11);
  for (const x of [-w * 0.38, w * 0.38]) add(g, k.box, k.mat(0x222222, 0.7), 0.025, 0.14, 0.025, x, -0.08, 0.02);
  const n = rng.int(2, 4);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.1 + (i / Math.max(1, n - 1)) * (w - 0.2), s = rng.range(0.08, 0.17);
    const col = rng.pick([0x6b4a3a, 0x3d4a3a, 0x555a60, 0x7a6a4a]);
    if (rng.chance(0.5)) add(g, k.box, k.mat(col, 0.7), s, s * 1.3, s, x, 0.015 + s * 0.65, 0.11);
    else add(g, k.cyl, k.mat(col, 0.5), s, s * 1.4, s, x, 0.015 + s * 0.7, 0.11);
  }
  return g;
};

const clock: PropFactory = (rng, k) => {
  const g = new THREE.Group();
  const rim = add(g, k.cyl, k.mat(0x241a12, 0.6), 0.36, 0.03, 0.36, 0, 0, 0.015);
  const face = add(g, k.cyl, k.mat(0xcfc8b5, 0.6), 0.32, 0.03, 0.32, 0, 0, 0.022);
  rim.rotation.x = face.rotation.x = Math.PI / 2;
  for (const [len, a] of [[0.11, rng.range(0, 6.28)], [0.08, rng.range(0, 6.28)]] as const) {
    const pivot = new THREE.Group(); pivot.position.z = 0.045; pivot.rotation.z = a;
    add(pivot, k.box, k.mat(0x101010, 0.7), 0.01, len, 0.006, 0, len / 2, 0);
    g.add(pivot); // stopped clock
  }
  return g;
};

const stain: PropFactory = (rng, k) => {
  const g = new THREE.Group();
  const s = rng.range(0.6, 1.3);
  add(g, k.plane, k.texMat(rng.pick(k.stains), true), s, s * rng.range(1, 1.8), 1, 0, 0, 0.003);
  return g;
};

const crack: PropFactory = (rng, k) => {
  const g = new THREE.Group();
  const h = rng.range(0.5, 1.2);
  add(g, k.plane, k.texMat(rng.pick(k.cracks), true), h * 0.5, h, 1, 0, 0, 0.003);
  g.rotation.z = rng.range(-0.5, 0.5);
  return g;
};

export const PROPS: Record<string, PropSpec> = {
  frame:  { name: 'frame',  make: frame,       weight: 3, side: 'both', y: [1.2, 2.0], margin: 0.4 },
  sw:     { name: 'switch', make: lightSwitch, weight: 1, side: 'left', y: [1.0, 1.3], margin: 0.3 },
  vent:   { name: 'vent',   make: vent,        weight: 1, side: 'both', y: [0.3, 0.6], margin: 0.4 },
  pipe:   { name: 'pipe',   make: pipe,        weight: 2, side: 'left', y: [1.8, 2.3], margin: 1.2 },
  shelf:  { name: 'shelf',  make: shelf,       weight: 1, side: 'left', y: [1.3, 1.8], margin: 0.7 },
  clock:  { name: 'clock',  make: clock,       weight: 1, side: 'both', y: [1.5, 2.1], margin: 0.4 },
  stain:  { name: 'stain',  make: stain,       weight: 3, side: 'both', y: [0.6, 1.9], margin: 0.5 },
  crack:  { name: 'crack',  make: crack,       weight: 2, side: 'both', y: [0.9, 1.9], margin: 0.4 }
};
