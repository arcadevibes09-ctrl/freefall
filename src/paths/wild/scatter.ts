import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { inst } from '../../gfx/inst';
import { TREES, type TreeId } from '../../props/trees';
import { buildBoulder, buildCrag, buildPitRim, buildScree } from '../../props/rocks';
import { WILD_PROPS, buildGrass, buildPost, type WildPropId } from '../../props/wild';
import { W, type BiomeDef } from './config';
import type { WildField } from './gen/field';
import { mkRockMat, syncRockMat } from './mat/rock';
import { mkCardLeafMat, mkSolidLeafMat, syncLeafMat } from './mat/foliage';
import { mkGrassMat, syncGrassMat } from './mat/grass';

export interface Collider {
  act: 'jump' | 'slide' | 'solid';
  kind: string;
  x: number; y: number; z: number; r: number; h: number;
}

const Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const mat4 = (x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number) => {
  E.set(rx, ry, rz, 'YXZ'); Q.setFromEuler(E); P.set(x, y, z); S.set(sx, sy, sz);
  return new THREE.Matrix4().compose(P, Q, S);
};

export class WildScatter {
  private rockM: THREE.ShaderMaterial;
  private slideM: THREE.ShaderMaterial;
  private barkM: THREE.ShaderMaterial;
  private cardLeafM: THREE.ShaderMaterial;
  private solidLeafM: THREE.ShaderMaterial;
  private grassM: THREE.ShaderMaterial;

  private cragA = buildCrag(101); private cragB = buildCrag(209);
  private bldA = buildBoulder(601); private bldB = buildBoulder(641);
  private screeG = buildScree(); private rimG = buildPitRim();
  private postG = buildPost(); private grassG = buildGrass();

  private hazardGeos: Record<WildPropId, { main: THREE.BufferGeometry; extra?: THREE.BufferGeometry }>;
  private treeGeos: Record<TreeId, { trunk: THREE.BufferGeometry; canopy?: THREE.BufferGeometry }>;

  constructor(b: BiomeDef) {
    this.rockM = mkRockMat(b, 'rock');
    this.slideM = mkRockMat(b, 'landslide');
    this.barkM = mkRockMat(b, 'bark');
    this.cardLeafM = mkCardLeafMat(b);
    this.solidLeafM = mkSolidLeafMat(b);
    this.grassM = mkGrassMat(b);

    this.hazardGeos = {
      log: { main: WILD_PROPS.log.geo() },
      landslide: { main: WILD_PROPS.landslide.geo() },
      arch: { main: WILD_PROPS.arch.geo() },
      hangTree: { main: WILD_PROPS.hangTree.geo(), extra: WILD_PROPS.hangTree.extraGeo!() },
    };
    this.treeGeos = {
      cedar: { trunk: TREES.cedar.trunk(), canopy: TREES.cedar.canopy!() },
      pine: { trunk: TREES.pine.trunk(), canopy: TREES.pine.canopy!() },
      dead: { trunk: TREES.dead.trunk() },
    };
  }

  setBiome(b: BiomeDef) {
    syncRockMat(this.rockM, b, 'rock'); syncRockMat(this.slideM, b, 'landslide'); syncRockMat(this.barkM, b, 'bark');
    syncLeafMat(this.cardLeafM, b); syncLeafMat(this.solidLeafM, b); syncGrassMat(this.grassM, b);
  }

  build(cx: number, cz: number, b: BiomeDef, f: WildField, near: boolean) {
    const grp = new THREE.Group(), cols: Collider[] = [];
    const rng = new Rng(((cx * 83492791) ^ (cz * 2971215073) ^ 0x9e37) | 0);
    const x0 = cx * W.chunk, z0 = cz * W.chunk, x1 = x0 + W.chunk, z1 = z0 + W.chunk;
    const busy = (x: number, z: number, d: number) => cols.some(c => Math.hypot(c.x - x, c.z - z) < c.r + d);

    // Crags (visible on all active chunks)
    const crags: THREE.Matrix4[] = [];
    for (let i = 0; i < 10 && crags.length < 4; i++) {
      const wx = x0 + rng.range(4, W.chunk - 4), wz = z0 + rng.range(4, W.chunk - 4);
      if ((wz > -22 && Math.abs(wx) < 14) || busy(wx, wz, 10.5)) continue;
      const s = f.sample(wx, wz), sc = rng.range(0.9, 1.95), rad = 3.1 * sc;
      if (s.perpTrail < W.trailHW + rad + 2.6 || s.riverD < s.riverW + rad + 1.2 || s.pitD > 0.02) continue;
      crags.push(mat4(wx, s.y - 0.8, wz, rng.range(-0.06, 0.06), rng.range(0, 6.28), rng.range(-0.06, 0.06), sc, sc * rng.range(0.9, 1.5), sc));
      cols.push({ act: 'solid', kind: 'crag', x: wx, y: s.y, z: wz, r: rad, h: 6.8 * sc });
    }
    if (crags.length) grp.add(inst((cx + cz) & 1 ? this.cragB : this.cragA, this.rockM, crags));
    if (!near) return { grp, cols };

    // Pit stone rims
    const pits = f.hazards.pitsInBox(x0, x1, z0, z1);
    if (pits.length) grp.add(inst(this.rimG, this.rockM, pits.map(p => mat4(p.x, p.baseY, p.z, 0, p.id * 1.7, 0, p.r, p.r * 0.95, p.r))));

    // Turn marker posts
    const pathHere = f.trail.inBox(x0, x1, z0, z1), posts: THREE.Matrix4[] = [];
    for (const n of pathHere) {
      if (!n.isApex || n.z > -16 || !rng.chance(0.42) || n.x < x0 + 1 || n.x >= x1 - 1 || n.z < z0 + 1 || n.z >= z1 - 1) continue;
      const turnS = f.trail.sampleAtS(n.s + 8).yaw >= n.yaw ? -1 : 1, out = -turnS;
      const px = n.x + Math.cos(n.yaw) * out * (W.trailHW + 0.55), pz = n.z - Math.sin(n.yaw) * out * (W.trailHW + 0.55);
      const s = f.sample(px, pz); if (s.pitD > 0.05) continue;
      posts.push(mat4(px, s.y - 0.1, pz, 0, n.yaw + (turnS < 0 ? Math.PI : 0), 0, 1, 1, 1));
    }
    if (posts.length) grp.add(inst(this.postG, this.barkM, posts));

    // Unified trail hazards (geometry + collider driven from WILD_PROPS)
    const buckets: Record<WildPropId, THREE.Matrix4[]> = { log: [], landslide: [], arch: [], hangTree: [] };
    for (const h of f.hazards.inBox(x0, x1, z0, z1)) {
      if (h.kind === 'pit') continue;
      const def = WILD_PROPS[h.kind], s = f.sample(h.x, h.z);
      const pitch = def.act === 'slide' ? -Math.atan(h.grade) * 0.35 : 0;
      buckets[h.kind].push(mat4(h.x, s.y + def.liftY, h.z, pitch, h.yaw, 0, 1, 1, 1));
      cols.push({ act: def.act, kind: h.kind, x: h.x, y: s.y, z: h.z, r: def.r, h: def.h });
    }
    (Object.keys(buckets) as WildPropId[]).forEach(id => {
      const list = buckets[id]; if (!list.length) return;
      const def = WILD_PROPS[id], mat = def.mat === 'bark' ? this.barkM : def.mat === 'landslide' ? this.slideM : this.rockM;
      grp.add(inst(this.hazardGeos[id].main, mat, list));
      if (this.hazardGeos[id].extra) grp.add(inst(this.hazardGeos[id].extra!, this.cardLeafM, list));
    });

    // 3-Species Forest (cedar = cutout cards, pine = solid gouache cones, dead = trunk only)
    if (!(cx === 0 && cz === 0)) {
      const tList: Record<TreeId, THREE.Matrix4[]> = { cedar: [], pine: [], dead: [] };
      const pool = (Object.keys(b.trees) as TreeId[]).map(id => ({ id, weight: b.trees[id] })).filter(x => x.weight > 0);
      const maxT = Math.round(16 * b.treeDens);
      for (let i = 0, placed = 0; i < maxT * 2 && placed < maxT; i++) {
        const wx = x0 + rng.range(0, W.chunk), wz = z0 + rng.range(0, W.chunk);
        if (wz > -20 && Math.abs(wx) < 11) continue;
        const s = f.sample(wx, wz);
        if (s.perpTrail < W.trailHW + 2.5 || s.riverD < s.riverW + 1.8 || s.pitD > 0.05 || s.slope > 1.02) continue;
        const id = rng.weighted(pool).id, sc = rng.range(0.8, 1.7);
        tList[id].push(mat4(wx, s.y - 0.25, wz, rng.range(-0.03, 0.03), rng.range(0, 6.28), rng.range(-0.03, 0.03), sc, sc * rng.range(0.95, 1.4), sc));
        cols.push({ act: 'solid', kind: 'tree', x: wx, y: s.y, z: wz, r: TREES[id].r * sc, h: TREES[id].h * sc });
        placed++;
      }
      (Object.keys(tList) as TreeId[]).forEach(id => {
        const list = tList[id]; if (!list.length) return;
        grp.add(inst(this.treeGeos[id].trunk, this.barkM, list));
        const cg = this.treeGeos[id].canopy;
        if (cg) grp.add(inst(cg, id === 'pine' ? this.solidLeafM : this.cardLeafM, list));
      });
    }

    // Wind-rippling grass tufts
    const grass: THREE.Matrix4[] = [], tgtG = Math.round(125 * b.grassDens);
    const borderN = Math.min(Math.round(tgtG * 0.58), pathHere.length * 3);
    for (let i = 0; i < borderN; i++) {
      const n = rng.pick(pathHere), sd = i % 2 ? 1 : -1, off = W.trailHW + rng.range(0.18, 3.58);
      const wx = n.x + Math.cos(n.yaw) * sd * off, wz = n.z - Math.sin(n.yaw) * sd * off;
      if (wx < x0 || wx > x1 || wz < z0 || wz > z1) continue;
      const s = f.sample(wx, wz); if (s.slope > 0.92 || s.perpTrail < W.trailHW + 0.08 || s.riverD < s.riverW + 0.55 || s.pitD > 0.05) continue;
      const sc = rng.range(0.78, 1.7);
      grass.push(mat4(wx, s.y - 0.07, wz, rng.range(-0.06, 0.06), rng.range(0, 3.14), rng.range(-0.06, 0.06), sc, sc * rng.range(0.85, 1.4), sc));
    }
    for (let i = borderN; i < tgtG; i++) {
      const wx = x0 + rng.range(0, W.chunk), wz = z0 + rng.range(0, W.chunk), s = f.sample(wx, wz);
      if (s.slope > 0.85 || s.perpTrail < W.trailHW + 0.25 || s.riverD < s.riverW + 0.6 || s.pitD > 0.05) continue;
      const sc = rng.range(0.85, 1.9);
      grass.push(mat4(wx, s.y - 0.07, wz, 0, rng.range(0, 3.14), 0, sc, sc * rng.range(0.85, 1.4), sc));
    }
    if (grass.length) grp.add(inst(this.grassG, this.grassM, grass));

    // Boulders & scree
    const blds: THREE.Matrix4[] = [];
    for (let i = 0; i < 18 && blds.length < 10; i++) {
      const wx = x0 + rng.range(2, W.chunk - 2), wz = z0 + rng.range(2, W.chunk - 2);
      if ((wz > -18 && Math.abs(wx) < 10) || busy(wx, wz, 5.5)) continue;
      const s = f.sample(wx, wz);
      if (s.perpTrail < W.trailHW + 1.4 || s.riverD < s.riverW + 1.1 || s.pitD > 0.05) continue;
      const sc = rng.range(0.72, 1.37);
      blds.push(mat4(wx, s.y - 0.1, wz, rng.range(-0.08, 0.08), rng.range(0, 6.28), rng.range(-0.08, 0.08), sc, sc, sc));
      cols.push({ act: 'solid', kind: 'boulder', x: wx, y: s.y, z: wz, r: 0.9 * sc, h: 0.88 * sc });
    }
    if (blds.length) grp.add(inst((cx ^ cz) & 1 ? this.bldB : this.bldA, this.rockM, blds));

    const scr: THREE.Matrix4[] = [];
    for (let i = 0; i < 28; i++) {
      const wx = x0 + rng.range(0, W.chunk), wz = z0 + rng.range(0, W.chunk), s = f.sample(wx, wz);
      if (s.pitD > 0.12) continue;
      scr.push(mat4(wx, s.y - 0.05, wz, rng.range(0, 3), rng.range(0, 3), rng.range(0, 3), rng.range(0.55, 1.5), rng.range(0.35, 0.95), rng.range(0.55, 1.5)));
    }
    if (scr.length) grp.add(inst(this.screeG, this.rockM, scr));

    return { grp, cols };
  }

  dispose() {
    [this.rockM, this.slideM, this.barkM, this.cardLeafM, this.solidLeafM, this.grassM].forEach(m => m.dispose());
    [this.cragA, this.cragB, this.bldA, this.bldB, this.screeG, this.rimG, this.postG, this.grassG].forEach(g => g.dispose());
    Object.values(this.hazardGeos).forEach(h => { h.main.dispose(); h.extra?.dispose(); });
    Object.values(this.treeGeos).forEach(t => { t.trunk.dispose(); t.canopy?.dispose(); });
  }
}
