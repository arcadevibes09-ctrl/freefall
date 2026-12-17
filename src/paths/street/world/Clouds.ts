import * as THREE from 'three';
import { mulberry32 } from '../rng';
import { U } from '../core/Textures';
import type { Zone } from './Builder';

function makeCloudTex(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(62136);

  ctx.clearRect(0, 0, s, s);
  const lobes: [number, number, number, string][] = [
    [0.50, 0.56, 0.34, 'rgba(72, 88, 106, 0.50)'],
    [0.34, 0.52, 0.28, 'rgba(90, 106, 124, 0.52)'],
    [0.66, 0.50, 0.28, 'rgba(86, 102, 120, 0.50)'],
    [0.46, 0.38, 0.26, 'rgba(184, 202, 218, 0.66)'],
    [0.58, 0.34, 0.22, 'rgba(210, 224, 236, 0.72)'],
  ];
  for (let i = 0; i < 6; i++) {
    lobes.push([
      0.3 + rnd() * 0.4,
      0.34 + rnd() * 0.32,
      0.16 + rnd() * 0.14,
      rnd() < 0.55 ? 'rgba(176, 194, 210, 0.46)' : 'rgba(64, 78, 96, 0.38)',
    ]);
  }

  for (const [nx, ny, nr, col] of lobes) {
    const x = nx * s, y = ny * s, r = nr * s;
    const g = ctx.createRadialGradient(x, y - r * 0.15, r * 0.05, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(98, 114, 132, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface PuffData {
  ox: number;
  oy: number;
  oz: number;
  baseOp: number;
  drift: number;
}

export class Clouds {
  private cloudGroup = new THREE.Group();
  private puffs: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; d: PuffData }[] = [];
  private cloudAlpha = 0;

  constructor(scene: THREE.Scene) {
    const tex = makeCloudTex();
    const rnd = mulberry32(9001);

    for (let i = 0; i < 24; i++) {
      const isSea = i < 16;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: isSea ? 0x9ab0c4 : 0xcfe0ee,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      });
      const sp = new THREE.Sprite(mat);
      const scale = isSea ? 26 + rnd() * 26 : 22 + rnd() * 22;
      sp.scale.set(scale * 1.25, scale, 1);

      const sideSign = i % 2 === 0 ? 1 : -1;
      const d: PuffData = isSea
        ? {
            ox: sideSign * (12 + rnd() * 38),
            oy: -10 - rnd() * 22,
            oz: -6 + rnd() * 78,
            baseOp: 0.42 + rnd() * 0.24,
            drift: 0.14 + rnd() * 0.2,
          }
        : {
            ox: sideSign * (20 + rnd() * 24),
            oy: -2 + (i - 16) * 5.2 + rnd() * 4,
            oz: 18 + rnd() * 64,
            baseOp: 0.44 + rnd() * 0.24,
            drift: 0.1 + rnd() * 0.16,
          };

      this.puffs.push({ sprite: sp, mat, d });
      this.cloudGroup.add(sp);
    }
    this.cloudGroup.visible = false;
    scene.add(this.cloudGroup);
  }

  update(dt: number, runnerPos: THREE.Vector3, heading: number, zone: Zone, baseY = runnerPos.y): void {
    const k = Math.min(1, 2.2 * dt);
    const wantCloud = zone === 'cloudwall' ? 1 : 0;
    this.cloudAlpha += (wantCloud - this.cloudAlpha) * k;
    this.cloudGroup.visible = this.cloudAlpha > 0.01;

    if (this.cloudGroup.visible) {
      const fx = Math.sin(heading);
      const fz = -Math.cos(heading);
      const lx = -Math.cos(heading);
      const lz = -Math.sin(heading);
      const t = U.uTime.value;

      for (let i = 0; i < this.puffs.length; i++) {
        const { sprite, mat, d } = this.puffs[i];
        const sway = Math.sin(t * d.drift + i * 1.3) * 1.8;
        sprite.position.set(
          runnerPos.x + fx * d.oz + lx * (d.ox + sway),
          baseY + d.oy + Math.cos(t * d.drift * 0.7 + i) * 0.7,
          runnerPos.z + fz * d.oz + lz * (d.ox + sway),
        );
        mat.opacity = d.baseOp * this.cloudAlpha;
      }
    }
  }
}
