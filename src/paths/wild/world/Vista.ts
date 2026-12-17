import * as THREE from 'three';
import { type BiomeDef } from '../config';
import { ANIME_COMMON_GLSL } from './StylizedMaterials';

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();

/**
 * Builds a broad, jagged multi-crested alpine massif with natural spurs, ridges & saddles
 * (replaces smooth cone peaks with authentic Japanese anime mountain silhouettes).
 */
function buildRangeMassifGeo(seed: number, baseW: number, height: number): THREE.BufferGeometry {
  const segsX = 40;
  const segsZ = 22;
  const geo = new THREE.PlaneGeometry(baseW, baseW * 0.68, segsX, segsZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const nx = x / (baseW * 0.5);   // -1..1
    const nz = z / (baseW * 0.34);  // -1..1

    const envX = Math.max(0, 1 - nx * nx);
    const envZ = Math.max(0, 1 - nz * nz);
    const env = Math.pow(envX * envZ, 0.72);

    // Multi-summit jagged ridgeline (sharp asymmetric shoulders + lateral spurs)
    const crest =
      0.56 +
      Math.exp(-Math.pow((nx + 0.38) * 3.1, 2)) * 0.44 +
      Math.exp(-Math.pow((nx - 0.14) * 2.6, 2)) * 0.58 +
      Math.exp(-Math.pow((nx - 0.56) * 3.5, 2)) * 0.34;

    // Carved vertical erosion ribs & diagonal couloirs
    const spur =
      (1.0 - Math.abs(Math.sin(nx * 6.5 + nz * 2.4 + seed))) * 0.16 +
      (1.0 - Math.abs(Math.cos(nx * 13.5 - nz * 5.2 + seed * 1.9))) * 0.08;

    const y = Math.pow(env, 0.85) * (crest + spur) * height;
    pos.setY(i, y);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Rich painterly anime mountain shader:
 * - Procedural per-pixel rock ribs, shadowed vertical couloirs & geological strata (zero flat clay look!)
 * - Forested emerald foothills -> exposed limestone cliffs -> snow-dusted upper ridges
 * - Distinct atmospheric depth mist per range layer so near, mid & far ranges separate clearly!
 */
function createLayeredMountainMaterial(
  biome: BiomeDef,
  maxH: number,
  layerMist: number,
  snowLine: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uForestCol:  { value: new THREE.Color(biome.foliageDark).lerp(new THREE.Color(biome.grassDeep), 0.45) },
      uRockCol:    { value: new THREE.Color(biome.cliff) },
      uDeepCol:    { value: new THREE.Color(biome.deep) },
      uShadowCol:  { value: new THREE.Color(biome.shadowTint) },
      uSunDir:     { value: SUN_DIR.clone() },
      uSunCol:     { value: new THREE.Color(biome.sun) },
      uFogCol:     { value: new THREE.Color(biome.fog) },
      uFogSunCol:  { value: new THREE.Color(biome.fogSun) },
      uMaxH:       { value: maxH },
      uLayerMist:  { value: layerMist },
      uSnowLine:   { value: snowLine },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uForestCol;
      uniform vec3 uRockCol;
      uniform vec3 uDeepCol;
      uniform vec3 uShadowCol;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform float uMaxH;
      uniform float uLayerMist;
      uniform float uSnowLine;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vLocalPos;

      ${ANIME_COMMON_GLSL}

      // Procedural ridged alpine rock detail for crisp sunlit facets & dark shadowed gullies
      float rockRidge(vec2 p) {
        float n1 = 1.0 - abs(aNoise(p) * 2.0 - 1.0);
        float n2 = 1.0 - abs(aNoise(p * 2.3 + vec2(4.1, 2.7)) * 2.0 - 1.0);
        return n1 * 0.65 + n2 * 0.35;
      }

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(vWorldPos - cameraPosition);

        float h01 = clamp(vLocalPos.y / max(1.0, uMaxH), 0.0, 1.0);

        // Compute multi-scale vertical cliff ribs & eroded rock facets per pixel!
        vec2 rp = vec2(vLocalPos.x * 0.065, vLocalPos.y * 0.042 + vLocalPos.z * 0.025);
        float r0 = rockRidge(rp);
        float rx = rockRidge(rp + vec2(0.14, 0.0));
        float ry = rockRidge(rp + vec2(0.0, 0.14));
        vec3 microN = normalize(N + vec3((r0 - rx) * 2.4, (r0 - ry) * 1.2, (r0 - rx) * 1.4));

        // 1. Alpine strata rock + deep shadowed vertical couloirs
        float strata = 0.88 + 0.18 * sin(vLocalPos.y * 0.28 + r0 * 3.5);
        float couloir = smoothstep(0.28, 0.68, r0);
        vec3 rock = mix(uDeepCol * 1.05, uRockCol * 1.15, couloir) * strata;

        // 2. Dark lush evergreen forest band clinging to the lower 42% of the mountainside
        float treeNoise = aNoise(vLocalPos.xz * 0.09);
        float treeLine = smoothstep(0.46 + (treeNoise - 0.5) * 0.16, 0.22, h01) * smoothstep(0.22, 0.62, N.y);
        vec3 forestTex = uForestCol * (0.82 + 0.36 * aNoise(vLocalPos.xz * 0.26));
        vec3 albedo = mix(rock, forestTex, treeLine * 0.86);

        // 3. Snow-filled gullies & bright sunlit snow caps on high crests
        float snowMask = smoothstep(uSnowLine, uSnowLine + 0.16, h01 + (1.0 - couloir) * 0.12 + (N.y - 0.45) * 0.18);
        albedo = mix(albedo, vec3(0.96, 0.98, 1.0), snowMask * 0.88);

        // Warm-vs-cool Japanese painterly directional lighting using the faceted micro-normal!
        float ndl = dot(microN, uSunDir);
        float sunBand = smoothstep(-0.15, 0.58, ndl);
        vec3 coolShadow = albedo * mix(vec3(0.42), uShadowCol * 1.25, 0.72);
        vec3 warmLit = albedo * uSunCol * 1.16;
        vec3 lit = mix(coolShadow, warmLit, sunBand);

        // Luminous atmospheric separation between the 3 mountain depth layers + valley mist at base
        float sunAmt = pow(max(dot(V, uSunDir), 0.0), 3.5);
        vec3 hazeCol = mix(uFogCol, uFogSunCol, sunAmt * 0.65);
        float valleyMist = 1.0 - smoothstep(4.0, uMaxH * 0.48, vLocalPos.y);
        float totalMist = clamp(uLayerMist + valleyMist * (0.55 - uLayerMist * 0.35), 0.0, 0.92);

        gl_FragColor = vec4(mix(lit, hazeCol, totalMist), 1.0);
      }
    `,
  });
}

/** Soft billowing mist cylinder tucked between mountain layers to make depth pop immediately. */
function createValleyMistRing(biome: BiomeDef, radius: number, height: number, opacity: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius, radius * 1.04, height, 48, 1, true);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uFogCol:    { value: new THREE.Color(biome.fog) },
      uFogSunCol: { value: new THREE.Color(biome.fogSun) },
      uSunDir:    { value: SUN_DIR.clone() },
      uOpacity:   { value: opacity },
      uTime:      { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${ANIME_COMMON_GLSL}
      void main() {
        vec3 V = normalize(vWorldPos - cameraPosition);
        float wisp = aNoise(vec2(vUv.x * 16.0 + uTime * 0.015, vUv.y * 3.5)) * 0.65
                   + aNoise(vec2(vUv.x * 32.0 - uTime * 0.01, vUv.y * 6.0)) * 0.35;
        float vertMask = smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.42, 0.96, vUv.y));
        float sunAmt = pow(max(dot(V, uSunDir), 0.0), 3.0);
        vec3 col = mix(uFogCol, uFogSunCol, sunAmt * 0.7);
        float alpha = vertMask * (0.45 + 0.55 * wisp) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  return mesh;
}

export class Vista {
  readonly root = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private peakMats: THREE.ShaderMaterial[] = [];
  private mistMats: THREE.ShaderMaterial[] = [];
  private valleyMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, initialBiome: BiomeDef) {
    // 1. Makoto Shinkai / Ghibli Sky Dome with towering sunlit cumulus clouds
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop:         { value: new THREE.Color(initialBiome.skyTop) },
        uMid:         { value: new THREE.Color(initialBiome.skyMid) },
        uHor:         { value: new THREE.Color(initialBiome.skyHorizon) },
        uSunGlow:     { value: new THREE.Color(initialBiome.sunGlow) },
        uCloudLight:  { value: new THREE.Color(initialBiome.cloudLight) },
        uCloudShadow: { value: new THREE.Color(initialBiome.cloudShadow) },
        uSunDir:      { value: SUN_DIR.clone() },
        uTime:        { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHor, uSunGlow, uCloudLight, uCloudShadow, uSunDir;
        uniform float uTime;
        varying vec3 vDir;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float s = 0.0, a = 0.52;
          for (int i = 0; i < 4; i++) {
            s += noise(p) * a;
            p = p * 2.06 + vec2(1.7, 9.2);
            a *= 0.48;
          }
          return s;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);

          vec3 sky = mix(uHor, uMid, smoothstep(0.0, 0.32, h));
          sky = mix(sky, uTop, smoothstep(0.24, 0.88, h));

          float sunDot = max(dot(d, uSunDir), 0.0);
          sky += uSunGlow * pow(sunDot, 7.0) * 0.34;
          sky += uSunGlow * pow(sunDot, 48.0) * 0.55;
          sky += vec3(1.0, 0.99, 0.94) * smoothstep(0.9985, 0.9996, sunDot) * 1.4;

          if (d.y > 0.02) {
            vec2 cuv = d.xz / (d.y + 0.24) * 1.05 + vec2(uTime * 0.007, uTime * 0.004);
            float baseC = fbm(cuv);
            float detailC = fbm(cuv * 2.25 + vec2(4.1, -2.3));
            float density = baseC * 0.72 + detailC * 0.34;

            float towardSun = fbm(cuv + uSunDir.xz * 0.14);
            float litMask = clamp(smoothstep(0.42, 0.78, baseC) + (baseC - towardSun) * 1.35 + 0.15, 0.0, 1.0);

            float cloudAlpha = smoothstep(0.47, 0.72, density) * smoothstep(0.02, 0.24, d.y);
            vec3 cloudCol = mix(uCloudShadow, uCloudLight, litMask);
            cloudCol += uSunGlow * pow(sunDot, 5.0) * 0.28 * (1.0 - cloudAlpha * 0.4);

            sky = mix(sky, cloudCol, cloudAlpha * 0.92);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.root.add(new THREE.Mesh(new THREE.SphereGeometry(560, 24, 16), this.skyMat));

    // 2. Luminous mist-filled valley floor far below
    this.valleyMat = new THREE.MeshBasicMaterial({ color: initialBiome.fog });
    const basin = new THREE.Mesh(new THREE.CircleGeometry(530, 24), this.valleyMat);
    basin.rotation.x = -Math.PI / 2;
    basin.position.y = -195;
    this.root.add(basin);

    // 3. THREE distinct atmospheric mountain ranges separated by soft drifting valley mist!
    const layerConfigs = [
      // Layer 1: Closer forested alpine foothills (crisp dark trees + rock buttresses)
      { dist: 215, width: 170, height: 122, yBase: -125, count: 9, mist: 0.16, snow: 0.88, angOff: 0.10 },
      // Layer 2: Towering craggy mid-range cliffs (sharp vertical couloirs + shadowed faces)
      { dist: 315, width: 240, height: 195, yBase: -135, count: 9, mist: 0.40, snow: 0.74, angOff: 0.45 },
      // Layer 3: Vast distant snow-capped cathedral peaks bathed in dreamy sky haze
      { dist: 435, width: 325, height: 268, yBase: -145, count: 8, mist: 0.64, snow: 0.58, angOff: 0.26 },
    ];

    layerConfigs.forEach((L, li) => {
      const mat = createLayeredMountainMaterial(initialBiome, L.height, L.mist, L.snow);
      this.peakMats.push(mat);

      for (let i = 0; i < L.count; i++) {
        const ang = (i / L.count) * Math.PI * 2 + L.angOff;
        const hVar = L.height * (0.88 + ((i * 37) % 10) * 0.028);
        const mesh = new THREE.Mesh(buildRangeMassifGeo(li * 17.3 + i * 4.1, L.width, hVar), mat);
        mesh.position.set(
          Math.cos(ang) * L.dist,
          L.yBase + (i % 3) * 10,
          Math.sin(ang) * L.dist,
        );
        mesh.rotation.y = -ang + Math.PI * 0.5;
        this.root.add(mesh);
      }

      // Add a soft drifting mist veil behind Layer 1 & Layer 2 so each range pops in depth!
      if (li < 2) {
        const mistRing = createValleyMistRing(initialBiome, L.dist + 48, 125, li === 0 ? 0.42 : 0.36);
        mistRing.position.y = -68;
        this.mistMats.push(mistRing.material as THREE.ShaderMaterial);
        this.root.add(mistRing);
      }
    });

    scene.add(this.root);
  }

  setBiome(b: BiomeDef) {
    this.skyMat.uniforms.uTop.value.setHex(b.skyTop);
    this.skyMat.uniforms.uMid.value.setHex(b.skyMid);
    this.skyMat.uniforms.uHor.value.setHex(b.skyHorizon);
    this.skyMat.uniforms.uSunGlow.value.setHex(b.sunGlow);
    this.skyMat.uniforms.uCloudLight.value.setHex(b.cloudLight);
    this.skyMat.uniforms.uCloudShadow.value.setHex(b.cloudShadow);

    const forestCol = new THREE.Color(b.foliageDark).lerp(new THREE.Color(b.grassDeep), 0.45);
    for (const m of this.peakMats) {
      m.uniforms.uForestCol.value.copy(forestCol);
      m.uniforms.uRockCol.value.setHex(b.cliff);
      m.uniforms.uDeepCol.value.setHex(b.deep);
      m.uniforms.uShadowCol.value.setHex(b.shadowTint);
      m.uniforms.uSunCol.value.setHex(b.sun);
      m.uniforms.uFogCol.value.setHex(b.fog);
      m.uniforms.uFogSunCol.value.setHex(b.fogSun);
    }
    for (const m of this.mistMats) {
      m.uniforms.uFogCol.value.setHex(b.fog);
      m.uniforms.uFogSunCol.value.setHex(b.fogSun);
    }
    this.valleyMat.color.setHex(b.fog).lerp(new THREE.Color(b.skyHorizon), 0.35);
  }

  update(camPos: THREE.Vector3, time: number) {
    this.root.position.set(camPos.x, camPos.y, camPos.z);
    this.skyMat.uniforms.uTime.value = time;
    for (const m of this.mistMats) {
      m.uniforms.uTime.value = time;
    }
  }
}
