import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD, type BiomeDef } from '../config';
import { makeRng } from '../core/MathNoise';
import {
  sampleMountain,
  getPathNodesInBox,
  samplePathAtArc,
  getHazardsInBox,
  getPitsInBox,
} from './MountainField';
import { getWorldTextures } from './Textures';
import { getRockKit } from './RockKit';
import {
  ANIME_COMMON_GLSL,
  createPainterlyRockMaterial,
  updatePainterlyRockBiome,
  createWindGrassMaterial,
  updateWindGrassBiome,
} from './StylizedMaterials';

export type ColliderKind = 'crag' | 'boulder' | 'log' | 'landslide' | 'slideLow' | 'tree';

export interface RockCollider {
  kind: ColliderKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

function buildGrassTuftGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(0.92, 0.62, 1, 2);
    p.translate(0, 0.28, 0);
    p.rotateY((i / 3) * Math.PI);
    const g = p.toNonIndexed();
    p.dispose();
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

function createHangFoliageMaterial(biome: BiomeDef): THREE.ShaderMaterial {
  const tex = getWorldTextures();
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap:        { value: tex.foliageCluster },
      uLightCol:   { value: new THREE.Color(biome.foliageLight) },
      uDarkCol:    { value: new THREE.Color(biome.foliageDark) },
      uSunDir:     { value: SUN_DIR.clone() },
      uSunCol:     { value: new THREE.Color(biome.sun) },
      uFogCol:     { value: new THREE.Color(biome.fog) },
      uFogSunCol:  { value: new THREE.Color(biome.fogSun) },
      uFogDensity: { value: biome.fogDensity },
      uTime:       { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uLightCol;
      uniform vec3 uDarkCol;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform float uFogDensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${ANIME_COMMON_GLSL}
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.42) discard;
        float cShade = cloudShadowAt(vWorldPos.xz, uTime);
        vec3 col = mix(uDarkCol, uLightCol, 0.55 * cShade) * tex.rgb * 1.15 * uSunCol;
        col = applyAnimeFog(col, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export class ChunkScatter {
  private rockMat: THREE.ShaderMaterial;
  private slideRockMat: THREE.ShaderMaterial;
  private barkMat: THREE.ShaderMaterial;
  private hangFoliageMat: THREE.ShaderMaterial;
  private grassGeo = buildGrassTuftGeo();
  private grassMat: THREE.ShaderMaterial;

  constructor(initialBiome: BiomeDef) {
    this.rockMat = createPainterlyRockMaterial(initialBiome, 'rock');
    this.slideRockMat = createPainterlyRockMaterial(initialBiome, 'landslide');
    this.barkMat = createPainterlyRockMaterial(initialBiome, 'bark');
    this.hangFoliageMat = createHangFoliageMaterial(initialBiome);
    this.grassMat = createWindGrassMaterial(initialBiome);
  }

  setBiome(b: BiomeDef) {
    updatePainterlyRockBiome(this.rockMat, b, 'rock');
    updatePainterlyRockBiome(this.slideRockMat, b, 'landslide');
    updatePainterlyRockBiome(this.barkMat, b, 'bark');
    updateWindGrassBiome(this.grassMat, b);

    this.hangFoliageMat.uniforms.uLightCol.value.setHex(b.foliageLight);
    this.hangFoliageMat.uniforms.uDarkCol.value.setHex(b.foliageDark);
    this.hangFoliageMat.uniforms.uSunCol.value.setHex(b.sun);
    this.hangFoliageMat.uniforms.uFogCol.value.setHex(b.fog);
    this.hangFoliageMat.uniforms.uFogSunCol.value.setHex(b.fogSun);
    this.hangFoliageMat.uniforms.uFogDensity.value = b.fogDensity;
  }

  update(time: number) {
    this.rockMat.uniforms.uTime.value = time;
    this.slideRockMat.uniforms.uTime.value = time;
    this.barkMat.uniforms.uTime.value = time;
    this.hangFoliageMat.uniforms.uTime.value = time;
    this.grassMat.uniforms.uTime.value = time;
  }

  buildChunkScatter(
    cx: number,
    cz: number,
    biome: BiomeDef,
    isNear: boolean,
  ): { group: THREE.Group; colliders: RockCollider[] } {
    const grp = new THREE.Group();
    const colliders: RockCollider[] = [];
    const kit = getRockKit();
    const rnd = makeRng(((cx * 83492791) ^ (cz * 2971215073) ^ 0x9e37) | 0);

    const x0 = cx * WORLD.chunkSize;
    const z0 = cz * WORLD.chunkSize;
    const x1 = x0 + WORLD.chunkSize;
    const z1 = z0 + WORLD.chunkSize;

    const tooClose = (wx: number, wz: number, minDist: number) =>
      colliders.some(c => Math.hypot(c.x - wx, c.z - wz) < c.radius + minDist);

    // 1. Giant moss-capped limestone crags (strictly away from path, river & pits)
    const cragMats: THREE.Matrix4[] = [];
    for (let i = 0; i < 10 && cragMats.length < 4; i++) {
      const wx = x0 + 4 + rnd() * (WORLD.chunkSize - 8);
      const wz = z0 + 4 + rnd() * (WORLD.chunkSize - 8);
      if (wz > -22 && Math.abs(wx) < 14) continue;
      if (tooClose(wx, wz, 10.5)) continue;

      const s = sampleMountain(wx, wz);
      const sc = 0.90 + rnd() * 1.05;
      const rad = 3.1 * sc;
      if (s.perpTrail < WORLD.trailHalfWidth + rad + 2.6) continue;
      if (s.riverDist < s.riverHalfW + rad + 1.2) continue;
      if (s.pitDepth > 0.02) continue;

      E.set((rnd() - 0.5) * 0.12, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.12);
      Q.setFromEuler(E);
      P.set(wx, s.y - 0.8, wz);
      S.set(sc, sc * (0.9 + rnd() * 0.6), sc);
      cragMats.push(new THREE.Matrix4().compose(P, Q, S));

      colliders.push({ kind: 'crag', x: wx, y: s.y, z: wz, radius: rad, height: 6.8 * sc });
    }
    if (cragMats.length > 0) {
      const mesh = new THREE.InstancedMesh(((cx + cz) & 1) === 0 ? kit.cragA : kit.cragB, this.rockMat, cragMats.length);
      cragMats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      grp.add(mesh);
    }

    if (!isNear) return { group: grp, colliders };

    const pathHere = getPathNodesInBox(x0, x1, z0, z1);

    // 2. Natural stone rims framing every Water Pit in this chunk (eliminates jagged terrain edges!)
    const pitsHere = getPitsInBox(x0, x1, z0, z1);
    if (pitsHere.length > 0) {
      const rimMesh = new THREE.InstancedMesh(kit.pitRim, this.rockMat, pitsHere.length);
      pitsHere.forEach((pit, i) => {
        E.set(0, pit.id * 1.7, 0);
        Q.setFromEuler(E);
        P.set(pit.x, pit.baseY, pit.z);
        S.set(pit.radius, pit.radius * 0.95, pit.radius);
        rimMesh.setMatrixAt(i, new THREE.Matrix4().compose(P, Q, S));
      });
      rimMesh.instanceMatrix.needsUpdate = true;
      grp.add(rimMesh);
    }

    // 3. Alpine Wooden Trail-Posts on outer bend shoulders
    const postMats: THREE.Matrix4[] = [];
    for (let i = 0; i < pathHere.length; i++) {
      const node = pathHere[i];
      if (!node.isTurnApex || node.z > -16) continue;
      if (node.x < x0 + 1 || node.x >= x1 - 1 || node.z < z0 + 1 || node.z >= z1 - 1) continue;

      const ahead = samplePathAtArc(node.s + 8);
      const turnSign = ahead.yaw >= node.yaw ? -1 : 1;
      const outSide = -turnSign;
      const rx = Math.cos(node.yaw);
      const rz = -Math.sin(node.yaw);
      const px = node.x + rx * outSide * (WORLD.trailHalfWidth + 0.55);
      const pz = node.z + rz * outSide * (WORLD.trailHalfWidth + 0.55);
      const s = sampleMountain(px, pz);
      if (s.pitDepth > 0.05) continue;

      const signYaw = node.yaw + (turnSign < 0 ? Math.PI : 0);
      E.set(0, signYaw, 0);
      Q.setFromEuler(E);
      P.set(px, s.y - 0.10, pz);
      S.setScalar(1.0);
      postMats.push(new THREE.Matrix4().compose(P, Q, S));
    }
    if (postMats.length > 0) {
      const posts = new THREE.InstancedMesh(kit.trailPost, this.barkMat, postMats.length);
      postMats.forEach((m, i) => posts.setMatrixAt(i, m));
      posts.instanceMatrix.needsUpdate = true;
      grp.add(posts);
    }

    // 4. Unified Planned Trail Hazards (strictly 1 at a time, clean straightaways only!)
    const planned = getHazardsInBox(x0, x1, z0, z1);
    const logMats: THREE.Matrix4[] = [];
    const slideLandMats: THREE.Matrix4[] = [];
    const archMats: THREE.Matrix4[] = [];
    const hangTreeMats: THREE.Matrix4[] = [];

    for (const h of planned) {
      if (h.kind === 'pit') continue; // Rendered via terrain bowl + pitRim + water disc
      const s = sampleMountain(h.x, h.z);
      // Slight pitch alignment on overhead slide beams so the sunlit 1.45m opening stays crisp on steep grades!
      const isSlide = h.kind === 'slideArch' || h.kind === 'slideTree';
      const liftY = isSlide ? 0.14 : -0.04;
      const pitch = isSlide ? -Math.atan(h.grade) * 0.35 : 0;

      E.set(pitch, h.yaw, 0, 'YXZ');
      Q.setFromEuler(E);
      P.set(h.x, s.y + liftY, h.z);
      S.setScalar(1.0);
      const mat = new THREE.Matrix4().compose(P, Q, S);

      if (h.kind === 'log') {
        logMats.push(mat);
        colliders.push({ kind: 'log', x: h.x, y: s.y, z: h.z, radius: 1.05, height: 0.44 });
      } else if (h.kind === 'landslide') {
        slideLandMats.push(mat);
        colliders.push({ kind: 'landslide', x: h.x, y: s.y, z: h.z, radius: 1.12, height: 0.46 });
      } else if (h.kind === 'slideArch') {
        archMats.push(mat);
        colliders.push({ kind: 'slideLow', x: h.x, y: s.y, z: h.z, radius: 1.15, height: 1.45 });
      } else if (h.kind === 'slideTree') {
        hangTreeMats.push(mat);
        colliders.push({ kind: 'slideLow', x: h.x, y: s.y, z: h.z, radius: 1.10, height: 1.45 });
      }
    }

    if (logMats.length > 0) {
      const mesh = new THREE.InstancedMesh(kit.fallenTree, this.barkMat, logMats.length);
      logMats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      grp.add(mesh);
    }
    if (slideLandMats.length > 0) {
      const mesh = new THREE.InstancedMesh(kit.landslide, this.slideRockMat, slideLandMats.length);
      slideLandMats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      grp.add(mesh);
    }
    if (archMats.length > 0) {
      const mesh = new THREE.InstancedMesh(kit.slideArch, this.rockMat, archMats.length);
      archMats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      grp.add(mesh);
    }
    if (hangTreeMats.length > 0) {
      const trunks = new THREE.InstancedMesh(kit.slideTreeTrunk, this.barkMat, hangTreeMats.length);
      const canopy = new THREE.InstancedMesh(kit.slideTreeCanopy, this.hangFoliageMat, hangTreeMats.length);
      hangTreeMats.forEach((m, i) => {
        trunks.setMatrixAt(i, m);
        canopy.setMatrixAt(i, m);
      });
      trunks.instanceMatrix.needsUpdate = canopy.instanceMatrix.needsUpdate = true;
      grp.add(trunks, canopy);
    }

    // 5. Dense Wind-Rippling Ghibli Grass & Wildflower Tufts (strictly outside pits & river)
    const grassMats: THREE.Matrix4[] = [];
    const targetGrass = Math.round(135 * biome.grassDensity);

    const borderCount = Math.min(Math.round(targetGrass * 0.58), pathHere.length * 3);
    for (let i = 0; i < borderCount; i++) {
      const node = pathHere[Math.floor(rnd() * pathHere.length)];
      const side = i % 2 === 0 ? -1 : 1;
      const rx = Math.cos(node.yaw);
      const rz = -Math.sin(node.yaw);
      const off = WORLD.trailHalfWidth + 0.18 + rnd() * 3.4;
      const wx = node.x + rx * side * off;
      const wz = node.z + rz * side * off;
      if (wx < x0 || wx > x1 || wz < z0 || wz > z1) continue;

      const s = sampleMountain(wx, wz);
      if (s.slope > 0.92 || s.perpTrail < WORLD.trailHalfWidth + 0.08) continue;
      if (s.riverDist < s.riverHalfW + 0.55 || s.pitDepth > 0.05) continue;

      const sc = 0.78 + rnd() * 0.92;
      E.set((rnd() - 0.5) * 0.12, rnd() * Math.PI, (rnd() - 0.5) * 0.12);
      Q.setFromEuler(E);
      P.set(wx, s.y - 0.07, wz);
      S.set(sc, sc * (0.85 + rnd() * 0.55), sc);
      grassMats.push(new THREE.Matrix4().compose(P, Q, S));
    }

    for (let i = 0; i < targetGrass - borderCount; i++) {
      const wx = x0 + rnd() * WORLD.chunkSize;
      const wz = z0 + rnd() * WORLD.chunkSize;
      const s = sampleMountain(wx, wz);
      if (s.slope > 0.85 || s.perpTrail < WORLD.trailHalfWidth + 0.25) continue;
      if (s.riverDist < s.riverHalfW + 0.6 || s.pitDepth > 0.05) continue;

      const sc = 0.85 + rnd() * 1.05;
      E.set(0, rnd() * Math.PI, 0);
      Q.setFromEuler(E);
      P.set(wx, s.y - 0.07, wz);
      S.set(sc, sc * (0.85 + rnd() * 0.55), sc);
      grassMats.push(new THREE.Matrix4().compose(P, Q, S));
    }

    if (grassMats.length > 0) {
      const gMesh = new THREE.InstancedMesh(this.grassGeo, this.grassMat, grassMats.length);
      grassMats.forEach((m, i) => gMesh.setMatrixAt(i, m));
      gMesh.instanceMatrix.needsUpdate = true;
      grp.add(gMesh);
    }

    // 6. Off-trail mountainside boulders (never blocking the carved path!)
    const bMats: THREE.Matrix4[] = [];
    for (let i = 0; i < 18 && bMats.length < 10; i++) {
      const wx = x0 + 2 + rnd() * (WORLD.chunkSize - 4);
      const wz = z0 + 2 + rnd() * (WORLD.chunkSize - 4);
      if (wz > -18 && Math.abs(wx) < 10) continue;
      if (tooClose(wx, wz, 5.5)) continue;

      const s = sampleMountain(wx, wz);
      if (s.perpTrail < WORLD.trailHalfWidth + 1.4) continue;
      if (s.riverDist < s.riverHalfW + 1.1 || s.pitDepth > 0.05) continue;

      const sc = 0.72 + rnd() * 0.65;
      E.set((rnd() - 0.5) * 0.16, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.16);
      Q.setFromEuler(E);
      P.set(wx, s.y - 0.10, wz);
      S.setScalar(sc);
      bMats.push(new THREE.Matrix4().compose(P, Q, S));

      colliders.push({ kind: 'boulder', x: wx, y: s.y, z: wz, radius: 0.90 * sc, height: 0.88 * sc });
    }
    if (bMats.length > 0) {
      const mesh = new THREE.InstancedMesh(((cx ^ cz) & 1) === 0 ? kit.boulderA : kit.boulderB, this.rockMat, bMats.length);
      bMats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      grp.add(mesh);
    }

    // 7. Loose gravel pebbles
    const sCount = 30;
    const scree = new THREE.InstancedMesh(kit.scree, this.rockMat, sCount);
    for (let i = 0; i < sCount; i++) {
      const wx = x0 + rnd() * WORLD.chunkSize;
      const wz = z0 + rnd() * WORLD.chunkSize;
      const s = sampleMountain(wx, wz);
      if (s.pitDepth > 0.12) continue;
      E.set(rnd() * 3, rnd() * 3, rnd() * 3);
      Q.setFromEuler(E);
      P.set(wx, s.y - 0.05, wz);
      S.set(0.55 + rnd() * 0.95, 0.35 + rnd() * 0.6, 0.55 + rnd() * 0.95);
      scree.setMatrixAt(i, new THREE.Matrix4().compose(P, Q, S));
    }
    scree.instanceMatrix.needsUpdate = true;
    grp.add(scree);

    return { group: grp, colliders };
  }
}
