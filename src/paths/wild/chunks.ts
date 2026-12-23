import * as THREE from 'three';
import { W, type BiomeDef } from './config';
import type { WildField } from './gen/field';
import { mkTerrainMat, syncTerrainMat } from './mat/terrain';
import { mkPitMat, syncWaterMat } from './mat/water';
import { WildScatter, type Collider } from './scatter';

interface Entry { near: boolean; grp: THREE.Group; cols: Collider[]; }

export class WildChunks {
  private map = new Map<string, Entry>();
  private tMat: THREE.ShaderMaterial;
  private pMat: THREE.ShaderMaterial;
  private pitG = new THREE.CircleGeometry(1, 28);
  private scat: WildScatter;

  constructor(private scene: THREE.Scene, private b: BiomeDef, private field: WildField) {
    this.pitG.rotateX(-Math.PI / 2);
    this.tMat = mkTerrainMat(b);
    this.pMat = mkPitMat(b);
    this.scat = new WildScatter(b);
  }

  setBiome(b: BiomeDef) {
    this.b = b;
    syncTerrainMat(this.tMat, b); syncWaterMat(this.pMat, b); this.scat.setBiome(b);
    this.clear();
  }

  setField(f: WildField) { this.field = f; this.clear(); }

  private drop(e: Entry) {
    this.scene.remove(e.grp);
    e.grp.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.ownGeo && m.geometry) m.geometry.dispose();
    });
  }

  clear() {
    for (const e of this.map.values()) this.drop(e);
    this.map.clear();
  }

  private terrainMesh(cx: number, cz: number) {
    const sz = W.chunk, sg = W.segs, x0 = cx * sz, z0 = cz * sz;
    this.field.ensureToZ(z0 - 20);
    const n = (sg + 1) * (sg + 1);
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
    const td = new Float32Array(n), sl = new Float32Array(n), dp = new Float32Array(n);
    const rd = new Float32Array(n), rvd = new Float32Array(n), rvw = new Float32Array(n), pd = new Float32Array(n);
    const idx: number[] = [];

    for (let iz = 0, k = 0; iz <= sg; iz++) {
      const wz = z0 + (iz / sg) * sz;
      for (let ix = 0; ix <= sg; ix++, k++) {
        const wx = x0 + (ix / sg) * sz, s = this.field.sample(wx, wz);
        pos[k * 3] = wx; pos[k * 3 + 1] = s.y; pos[k * 3 + 2] = wz;
        nrm[k * 3] = s.nx; nrm[k * 3 + 1] = s.ny; nrm[k * 3 + 2] = s.nz;
        td[k] = wz <= 4 ? s.perpTrail : 99; sl[k] = s.slope; dp[k] = s.dip;
        rd[k] = s.ridge; rvd[k] = wz <= 4 ? s.riverD : 99; rvw[k] = s.riverW; pd[k] = s.pitD;
      }
    }
    const row = sg + 1;
    for (let iz = 0; iz < sg; iz++) for (let ix = 0; ix < sg; ix++) {
      const a = iz * row + ix, b = a + 1, c = a + row;
      idx.push(a, c, b, b, c, c + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('aTrailDist', new THREE.BufferAttribute(td, 1));
    g.setAttribute('aSlope', new THREE.BufferAttribute(sl, 1));
    g.setAttribute('aDip', new THREE.BufferAttribute(dp, 1));
    g.setAttribute('aRidge', new THREE.BufferAttribute(rd, 1));
    g.setAttribute('aRiverDist', new THREE.BufferAttribute(rvd, 1));
    g.setAttribute('aRiverHalfW', new THREE.BufferAttribute(rvw, 1));
    g.setAttribute('aPitDepth', new THREE.BufferAttribute(pd, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, this.tMat);
    m.userData.ownGeo = true;
    return m;
  }

  sync(px: number, pz: number) {
    const pcx = Math.floor(px / W.chunk), pcz = Math.floor(pz / W.chunk);
    this.field.ensureToZ((pcz - W.aheadZ - 1) * W.chunk);
    const keep = new Set<string>();
    for (let dz = -W.aheadZ; dz <= W.behindZ; dz++) for (let dx = -W.gridX; dx <= W.gridX; dx++) {
      const cx = pcx + dx, cz = pcz + dz, k = `${cx},${cz}`; keep.add(k);
      const near = Math.abs(dx) <= 1 && dz >= -2 && dz <= 0, ex = this.map.get(k);
      if (ex && (ex.near || !near)) continue;
      if (ex) this.drop(ex);

      const grp = new THREE.Group();
      grp.add(this.terrainMesh(cx, cz));
      for (const p of this.field.hazards.pitsInBox(cx * W.chunk, (cx + 1) * W.chunk, cz * W.chunk, (cz + 1) * W.chunk)) {
        const w = new THREE.Mesh(this.pitG, this.pMat);
        w.position.set(p.x, p.waterY, p.z); w.scale.setScalar(p.r * 0.96); w.renderOrder = 2; grp.add(w);
      }
      const { grp: sg, cols } = this.scat.build(cx, cz, this.b, this.field, near);
      grp.add(sg);
      this.scene.add(grp);
      this.map.set(k, { near, grp, cols });
    }
    for (const [k, e] of this.map) if (!keep.has(k)) { this.drop(e); this.map.delete(k); }
    this.field.pruneBehind(pz + W.chunk * 2);
  }

  queryNear(wx: number, wz: number): Collider[] {
    const pcx = Math.floor(wx / W.chunk), pcz = Math.floor(wz / W.chunk), out: Collider[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const e = this.map.get(`${pcx + dx},${pcz + dz}`);
      if (e) out.push(...e.cols);
    }
    return out;
  }

  dispose() {
    this.clear(); this.pitG.dispose(); this.tMat.dispose(); this.pMat.dispose(); this.scat.dispose();
  }
}
