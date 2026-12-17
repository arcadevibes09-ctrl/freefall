import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD, type BiomeDef } from '../config';
import { makeRng } from '../core/MathNoise';
import { sampleMountain } from './MountainField';
import { getWorldTextures } from './Textures';
import { ANIME_COMMON_GLSL, createPainterlyRockMaterial, updatePainterlyRockBiome } from './StylizedMaterials';
import { type RockCollider } from './Scatter';

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

function buildVolumetricCedarGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = makeRng(81234);
  const canopyCenter = new THREE.Vector3(0, 5.2, 0);

  const addTuft = (size: number, pos: THREE.Vector3, rot: THREE.Euler, ao: number) => {
    const plane = new THREE.PlaneGeometry(size, size);
    const g = plane.toNonIndexed();
    plane.dispose();

    const m = new THREE.Matrix4().compose(
      pos,
      new THREE.Quaternion().setFromEuler(rot),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);

    const pAttr = g.attributes.position as THREE.BufferAttribute;
    const nAttr = g.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(pAttr.count * 3);
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();

    for (let i = 0; i < pAttr.count; i++) {
      v.fromBufferAttribute(pAttr, i);
      n.subVectors(v, canopyCenter);
      n.y = n.y * 0.65 + 0.85;
      n.normalize();
      nAttr.setXYZ(i, n.x, n.y, n.z);

      const h01 = THREE.MathUtils.clamp((v.y - 1.8) / 7.8, 0, 1);
      const shade = THREE.MathUtils.lerp(0.58, 1.12, h01) * ao;
      cols[i * 3] = shade;
      cols[i * 3 + 1] = shade;
      cols[i * 3 + 2] = shade;
    }

    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  };

  const tiers = 6;
  for (let t = 0; t < tiers; t++) {
    const u = t / (tiers - 1);
    const y = 2.2 + u * 6.2;
    const ringCount = t < 3 ? 6 : t < 5 ? 5 : 3;
    const radius = THREE.MathUtils.lerp(1.55, 0.35, Math.pow(u, 0.9));
    const tuftSize = THREE.MathUtils.lerp(2.75, 1.45, Math.pow(u, 0.78));
    const baseAng = t * 1.15;

    for (let k = 0; k < ringCount; k++) {
      const ang = baseAng + (k / ringCount) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
      const cx = Math.cos(ang) * radius;
      const cz = Math.sin(ang) * radius;
      const cy = y + (rnd() - 0.5) * 0.38;
      const pos = new THREE.Vector3(cx, cy, cz);

      addTuft(tuftSize, pos, new THREE.Euler(0.32 + (rnd() - 0.5) * 0.25, ang, (rnd() - 0.5) * 0.3, 'YXZ'), 0.96);
      addTuft(tuftSize * 0.92, pos, new THREE.Euler(-0.28 + (rnd() - 0.5) * 0.25, ang + Math.PI * 0.48, (rnd() - 0.5) * 0.3, 'YXZ'), 1.02);
    }
  }

  const crownPos = new THREE.Vector3(0, 8.9, 0);
  addTuft(1.65, crownPos, new THREE.Euler(0.1, 0.3, 0, 'YXZ'), 1.08);
  addTuft(1.65, crownPos, new THREE.Euler(-0.1, 1.85, 0, 'YXZ'), 1.08);

  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return merged;
}

function buildTrunkGeo(): THREE.BufferGeometry {
  const raw = new THREE.CylinderGeometry(0.10, 0.32, 9.8, 7);
  raw.translate(0, 3.3, 0);
  const g = raw.toNonIndexed();
  raw.dispose();
  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < count; i++) {
    const h01 = THREE.MathUtils.clamp((pos.getY(i) + 1.5) / 9.8, 0, 1);
    const v = THREE.MathUtils.lerp(0.68, 1.02, h01);
    cols[i * 3] = v; cols[i * 3 + 1] = v; cols[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

function createAnimeCanopyMaterial(biome: BiomeDef): THREE.ShaderMaterial {
  const tex = getWorldTextures();
  return new THREE.ShaderMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    uniforms: {
      uMap:         { value: tex.foliageCluster },
      uLightCol:    { value: new THREE.Color(biome.foliageLight) },
      uDarkCol:     { value: new THREE.Color(biome.foliageDark) },
      uSunDir:      { value: SUN_DIR.clone() },
      uSunCol:      { value: new THREE.Color(biome.sun) },
      uFogCol:      { value: new THREE.Color(biome.fog) },
      uFogSunCol:   { value: new THREE.Color(biome.fogSun) },
      uFogDensity:  { value: biome.fogDensity },
      uTime:        { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vColor;

      void main() {
        vUv = uv;
        vColor = color;

        #ifdef USE_INSTANCING
          vec4 baseWp = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #else
          vec4 baseWp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif

        float swayAmt = clamp((position.y - 1.5) / 8.0, 0.0, 1.0);
        float w = sin(uTime * 1.45 + baseWp.x * 0.14 + baseWp.z * 0.12 + position.y * 0.3);
        vec3 pos = position;
        pos.x += w * 0.24 * swayAmt;
        pos.z += cos(uTime * 1.15 + baseWp.z * 0.15) * 0.14 * swayAmt;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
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
      varying vec3 vWorldNormal;
      varying vec3 vColor;

      ${ANIME_COMMON_GLSL}

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.45) discard;

        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        float ndl = dot(N, uSunDir);
        float cShade = cloudShadowAt(vWorldPos.xz, uTime);
        float lightBand = smoothstep(-0.25, 0.62, ndl) * cShade;

        vec3 foliage = mix(uDarkCol, uLightCol, clamp(lightBand * 0.85 + (tex.g - 0.5) * 0.35, 0.0, 1.0));
        foliage *= mix(vec3(0.85), tex.rgb * 1.18, 0.45) * vColor;

        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6) * max(ndl + 0.35, 0.0) * cShade;
        float trans = pow(max(dot(-V, uSunDir), 0.0), 3.0) * 0.24 * cShade;
        vec3 lit = foliage * mix(vec3(0.90), uSunCol * 1.16, lightBand) + uSunCol * (rim * 0.28 + trans);

        vec3 finalCol = applyAnimeFog(lit, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

export class StaticTrees {
  private trunkGeo = buildTrunkGeo();
  private canopyGeo = buildVolumetricCedarGeo();
  private trunkMat: THREE.ShaderMaterial;
  private canopyMat: THREE.ShaderMaterial;

  constructor(initialBiome: BiomeDef) {
    this.trunkMat = createPainterlyRockMaterial(initialBiome, 'bark');
    this.canopyMat = createAnimeCanopyMaterial(initialBiome);
  }

  setBiome(b: BiomeDef) {
    updatePainterlyRockBiome(this.trunkMat, b, 'bark');
    this.canopyMat.uniforms.uLightCol.value.setHex(b.foliageLight);
    this.canopyMat.uniforms.uDarkCol.value.setHex(b.foliageDark);
    this.canopyMat.uniforms.uSunCol.value.setHex(b.sun);
    this.canopyMat.uniforms.uFogCol.value.setHex(b.fog);
    this.canopyMat.uniforms.uFogSunCol.value.setHex(b.fogSun);
    this.canopyMat.uniforms.uFogDensity.value = b.fogDensity;
  }

  update(time: number) {
    this.trunkMat.uniforms.uTime.value = time;
    this.canopyMat.uniforms.uTime.value = time;
  }

  buildChunkTrees(
    cx: number,
    cz: number,
    biome: BiomeDef,
    outColliders: RockCollider[],
  ): THREE.Group | null {
    if (cx === 0 && cz === 0) return null;

    const maxTrees = Math.round(16 * biome.treeDensity);
    if (maxTrees <= 0) return null;

    const rnd = makeRng(((cx * 73856093) ^ (cz * 19349663) ^ 0x51a7) | 0);
    const x0 = cx * WORLD.chunkSize;
    const z0 = cz * WORLD.chunkSize;

    const mats: THREE.Matrix4[] = [];
    for (let i = 0; i < maxTrees * 2 && mats.length < maxTrees; i++) {
      const wx = x0 + rnd() * WORLD.chunkSize;
      const wz = z0 + rnd() * WORLD.chunkSize;
      if (wz > -20 && Math.abs(wx) < 11) continue;

      const s = sampleMountain(wx, wz);
      if (s.perpTrail < WORLD.trailHalfWidth + 2.5) continue;
      if (s.riverDist < s.riverHalfW + 1.8) continue;
      if (s.pitDepth > 0.05) continue;
      if (s.slope > 1.02) continue;

      const sc = 0.80 + rnd() * 0.90;
      E.set((rnd() - 0.5) * 0.06, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.06);
      Q.setFromEuler(E);
      P.set(wx, s.y - 0.25, wz);
      S.set(sc, sc * (0.95 + rnd() * 0.45), sc);
      mats.push(new THREE.Matrix4().compose(P, Q, S));

      outColliders.push({
        kind: 'tree',
        x: wx, y: s.y, z: wz,
        radius: 0.42 * sc,
        height: 7.5 * sc,
      });
    }

    if (mats.length === 0) return null;
    const grp = new THREE.Group();
    const trunks = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, mats.length);
    const canopies = new THREE.InstancedMesh(this.canopyGeo, this.canopyMat, mats.length);
    mats.forEach((m, i) => {
      trunks.setMatrixAt(i, m);
      canopies.setMatrixAt(i, m);
    });
    trunks.instanceMatrix.needsUpdate = canopies.instanceMatrix.needsUpdate = true;
    grp.add(trunks, canopies);
    return grp;
  }
}
