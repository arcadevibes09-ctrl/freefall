import * as THREE from 'three';
import type { BiomeDef } from '../config';
import type { WildField } from '../gen/field';
import { mkStreamMat, syncWaterMat } from '../mat/water';

interface Drop { distZ: number; u: number; hopY: number; vy: number; spd: number; kind: number; }

/** Zero-noise per-frame stream droplets: reads pre-baked riverbed height directly from RiverGen. */
export class StreamFx {
  private readonly n = 680;
  private drops: Drop[] = [];
  private posA: THREE.BufferAttribute;
  private kindA: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;
  readonly points: THREE.Points;

  constructor(b: BiomeDef, private field: WildField) {
    const pos = new Float32Array(this.n * 3), sz = new Float32Array(this.n), kd = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const u = (Math.random() * 2 - 1) * 0.94, eb = Math.abs(u), r = Math.random();
      const kind = eb > 0.68 && r < 0.65 ? 1 : r < 0.62 ? 0 : r < 0.88 ? 1 : 2;
      this.drops.push({
        distZ: Math.random() * 115, u, hopY: 0, vy: 0, kind,
        spd: (1.08 - eb * 0.34) * (0.85 + Math.random() * 0.3),
      });
      sz[i] = kind === 0 ? 1.05 + Math.random() * 0.85 : kind === 1 ? 0.75 + Math.random() * 0.65 : 0.45 + Math.random() * 0.45;
      kd[i] = kind;
    }
    const g = new THREE.BufferGeometry();
    this.posA = new THREE.BufferAttribute(pos, 3);
    this.kindA = new THREE.BufferAttribute(kd, 1);
    g.setAttribute('position', this.posA);
    g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    g.setAttribute('aKind', this.kindA);

    this.mat = mkStreamMat(b);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  setBiome(b: BiomeDef) { syncWaterMat(this.mat, b); }
  setField(f: WildField) { this.field = f; }
  resize(h: number, pr: number) { this.mat.uniforms.uScale.value = h * pr * 0.42; }

  update(cam: THREE.Vector3, dt: number) {
    const cd = Math.max(0, -cam.z), minD = Math.max(0, cd - 12), maxD = cd + 108, span = maxD - minD;
    const p = this.posA.array as Float32Array, k = this.kindA.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      const d = this.drops[i];
      if (d.distZ < minD) { d.distZ = maxD - Math.random() * 6; d.hopY = d.vy = 0; }
      else if (d.distZ > maxD) { d.distZ = minD + Math.random() * span; d.hopY = d.vy = 0; }

      const rv = this.field.river.sampleAtZ(-d.distZ);
      if (dt > 0) {
        d.distZ += (3.8 + rv.grade * 4.8) * d.spd * dt;
        d.u = Math.max(-0.94, Math.min(0.94, d.u + Math.sin(d.distZ * 0.55 + i) * 0.25 * dt));
        if (d.hopY > 0 || d.vy > 0) {
          d.vy -= 18 * dt; d.hopY += d.vy * dt;
          if (d.hopY <= 0) { d.hopY = d.vy = 0; }
        } else if (rv.grade > 0.62 && Math.random() < (rv.grade - 0.55) * dt * 2.4) {
          d.vy = 0.9 + Math.random() * 1.4; d.hopY = 0.02;
        }
      }
      const inv = 1 / Math.hypot(1, rv.dx), lat = d.u * rv.halfW;
      p[i * 3] = rv.x + lat * inv;
      p[i * 3 + 1] = rv.bedY + d.u * d.u * 0.08 + (d.kind === 0 ? 0.05 : 0.09) + d.hopY;
      p[i * 3 + 2] = -d.distZ + rv.dx * lat * inv;
      k[i] = d.hopY > 0.08 ? 2 : d.kind;
    }
    this.posA.needsUpdate = true;
    this.kindA.needsUpdate = true;
  }

  dispose() { this.points.geometry.dispose(); this.mat.dispose(); }
}
