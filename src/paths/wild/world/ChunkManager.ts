import * as THREE from 'three';
import { WORLD, cfg, type BiomeDef } from '../config';
import { ensureWorldToZ, sampleMountain, getPitsInBox } from './MountainField';
import { createTerrainMaterial, updateTerrainBiome } from './TerrainShader';
import { createPitWaterMaterial, updatePitWaterBiome } from './WaterShader';
import { ChunkScatter, type RockCollider } from './Scatter';
import { StaticTrees } from './Trees';

interface ChunkEntry {
  cx: number;
  cz: number;
  isNear: boolean;
  group: THREE.Group;
  treeGroup: THREE.Group | null;
  colliders: RockCollider[];
}

export class ChunkManager {
  private chunks = new Map<string, ChunkEntry>();
  private terrainMat: THREE.ShaderMaterial;
  private pitWaterMat: THREE.ShaderMaterial;
  private pitPoolGeo = new THREE.CircleGeometry(1, 32);
  private scatter: ChunkScatter;
  private trees: StaticTrees;
  private biome: BiomeDef;

  constructor(private scene: THREE.Scene, initialBiome: BiomeDef) {
    this.biome = initialBiome;
    this.pitPoolGeo.rotateX(-Math.PI / 2);
    this.terrainMat = createTerrainMaterial(initialBiome);
    this.pitWaterMat = createPitWaterMaterial(initialBiome);
    this.scatter = new ChunkScatter(initialBiome);
    this.trees = new StaticTrees(initialBiome);
  }

  setBiome(b: BiomeDef) {
    this.biome = b;
    updateTerrainBiome(this.terrainMat, b);
    updatePitWaterBiome(this.pitWaterMat, b);
    this.scatter.setBiome(b);
    this.trees.setBiome(b);
    this.clearAll();
  }

  update(time: number) {
    this.terrainMat.uniforms.uTime.value = time;
    this.pitWaterMat.uniforms.uTime.value = time;
    this.scatter.update(time);
    this.trees.update(time);
  }

  setTreesVisible(visible: boolean) {
    for (const ch of this.chunks.values()) {
      if (ch.treeGroup) ch.treeGroup.visible = visible;
    }
  }

  clearAll() {
    for (const ch of this.chunks.values()) this.disposeEntry(ch);
    this.chunks.clear();
  }

  private key(cx: number, cz: number) { return `${cx},${cz}`; }

  private disposeEntry(ch: ChunkEntry) {
    this.scene.remove(ch.group);
    ch.group.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.ownGeo && m.geometry) {
        m.geometry.dispose();
      }
    });
  }

  private buildTerrainMesh(cx: number, cz: number): THREE.Mesh {
    const size = WORLD.chunkSize;
    const segs = WORLD.chunkSegs;
    const x0 = cx * size;
    const z0 = cz * size;

    // Guarantee path, river & unified hazards are built before sampling terrain vertices
    ensureWorldToZ(z0 - 20);

    const count = (segs + 1) * (segs + 1);
    const pos = new Float32Array(count * 3);
    const norm = new Float32Array(count * 3);
    const aTrailDist = new Float32Array(count);
    const aSlope = new Float32Array(count);
    const aDip = new Float32Array(count);
    const aRidge = new Float32Array(count);
    const aRiverDist = new Float32Array(count);
    const aRiverHalfW = new Float32Array(count);
    const aPitDepth = new Float32Array(count);
    const idx: number[] = [];

    let k = 0;
    for (let iz = 0; iz <= segs; iz++) {
      const wz = z0 + (iz / segs) * size;
      for (let ix = 0; ix <= segs; ix++) {
        const wx = x0 + (ix / segs) * size;
        const s = sampleMountain(wx, wz);

        pos[k * 3] = wx;
        pos[k * 3 + 1] = s.y;
        pos[k * 3 + 2] = wz;

        norm[k * 3] = s.nx;
        norm[k * 3 + 1] = s.ny;
        norm[k * 3 + 2] = s.nz;

        aTrailDist[k] = wz <= 4 ? s.perpTrail : 99.0;
        aSlope[k] = s.slope;
        aDip[k] = s.dipDepth;
        aRidge[k] = s.ridge;
        aRiverDist[k] = wz <= 4 ? s.riverDist : 99.0;
        aRiverHalfW[k] = s.riverHalfW;
        aPitDepth[k] = s.pitDepth;
        k++;
      }
    }

    const row = segs + 1;
    for (let iz = 0; iz < segs; iz++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('aTrailDist', new THREE.BufferAttribute(aTrailDist, 1));
    geo.setAttribute('aSlope', new THREE.BufferAttribute(aSlope, 1));
    geo.setAttribute('aDip', new THREE.BufferAttribute(aDip, 1));
    geo.setAttribute('aRidge', new THREE.BufferAttribute(aRidge, 1));
    geo.setAttribute('aRiverDist', new THREE.BufferAttribute(aRiverDist, 1));
    geo.setAttribute('aRiverHalfW', new THREE.BufferAttribute(aRiverHalfW, 1));
    geo.setAttribute('aPitDepth', new THREE.BufferAttribute(aPitDepth, 1));
    geo.setIndex(idx);

    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.userData.ownGeo = true;
    return mesh;
  }

  private addPitPools(cx: number, cz: number, group: THREE.Group) {
    const size = WORLD.chunkSize;
    const x0 = cx * size;
    const z0 = cz * size;
    const pits = getPitsInBox(x0, x0 + size, z0, z0 + size);
    for (const pit of pits) {
      const m = new THREE.Mesh(this.pitPoolGeo, this.pitWaterMat);
      m.position.set(pit.x, pit.waterY, pit.z);
      m.scale.setScalar(pit.radius * 0.96);
      m.renderOrder = 2;
      group.add(m);
    }
  }

  sync(px: number, pz: number) {
    const pcx = Math.floor(px / WORLD.chunkSize);
    const pcz = Math.floor(pz / WORLD.chunkSize);
    ensureWorldToZ((pcz - WORLD.gridAheadZ - 1) * WORLD.chunkSize);

    const wanted = new Set<string>();

    for (let dz = -WORLD.gridAheadZ; dz <= WORLD.gridBehindZ; dz++) {
      for (let dx = -WORLD.gridHalfX; dx <= WORLD.gridHalfX; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const k = this.key(cx, cz);
        wanted.add(k);

        const isNear = Math.abs(dx) <= 1 && dz >= -2 && dz <= 0;
        const existing = this.chunks.get(k);
        if (existing && (existing.isNear || !isNear)) continue;
        if (existing) this.disposeEntry(existing);

        const group = new THREE.Group();
        group.add(this.buildTerrainMesh(cx, cz));
        this.addPitPools(cx, cz, group);

        const { group: scatGroup, colliders } = this.scatter.buildChunkScatter(cx, cz, this.biome, isNear);
        group.add(scatGroup);

        let treeGroup: THREE.Group | null = null;
        if (Math.abs(dx) <= 1 && dz >= -3 && dz <= 0) {
          treeGroup = this.trees.buildChunkTrees(cx, cz, this.biome, colliders);
          if (treeGroup) {
            treeGroup.visible = cfg.showTrees;
            group.add(treeGroup);
          }
        }

        this.scene.add(group);
        this.chunks.set(k, { cx, cz, isNear, group, treeGroup, colliders });
      }
    }

    for (const [k, ch] of this.chunks) {
      if (!wanted.has(k)) {
        this.disposeEntry(ch);
        this.chunks.delete(k);
      }
    }
  }

  queryNear(wx: number, wz: number): RockCollider[] {
    const pcx = Math.floor(wx / WORLD.chunkSize);
    const pcz = Math.floor(wz / WORLD.chunkSize);
    const out: RockCollider[] = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ch = this.chunks.get(this.key(pcx + dx, pcz + dz));
        if (!ch) continue;
        for (const c of ch.colliders) {
          if (c.kind === 'tree' && !cfg.showTrees) continue;
          out.push(c);
        }
      }
    }
    return out;
  }
}
