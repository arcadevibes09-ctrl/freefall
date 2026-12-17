import * as THREE from 'three';
import { WORLD, type BiomeDef } from '../config';
import { getWorldTextures } from './Textures';
import { ANIME_COMMON_GLSL } from './StylizedMaterials';

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();

export function createTerrainMaterial(biome: BiomeDef): THREE.ShaderMaterial {
  const tex = getWorldTextures();

  return new THREE.ShaderMaterial({
    uniforms: {
      uTrailTex:    { value: tex.gravel },
      uGrassTex:    { value: tex.grass },
      uCliffTex:    { value: tex.cliffRock },
      uTrailCol:    { value: new THREE.Color(biome.trail) },
      uGrassCol:    { value: new THREE.Color(biome.grass) },
      uGrassDeep:   { value: new THREE.Color(biome.grassDeep) },
      uCliffCol:    { value: new THREE.Color(biome.cliff) },
      uDeepCol:     { value: new THREE.Color(biome.deep) },
      uShadowCol:   { value: new THREE.Color(biome.shadowTint) },
      uWaterShallow:{ value: new THREE.Color(biome.waterShallow) },
      uWaterDeep:   { value: new THREE.Color(biome.waterDeep) },
      uSkyRefl:     { value: new THREE.Color(biome.skyHorizon) },
      uSunDir:      { value: SUN_DIR.clone() },
      uSunCol:      { value: new THREE.Color(biome.sun) },
      uFogCol:      { value: new THREE.Color(biome.fog) },
      uFogSunCol:   { value: new THREE.Color(biome.fogSun) },
      uFogDensity:  { value: biome.fogDensity },
      uTrailHalfW:  { value: WORLD.trailHalfWidth },
      uTime:        { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aTrailDist;
      attribute float aSlope;
      attribute float aDip;
      attribute float aRidge;
      attribute float aRiverDist;
      attribute float aRiverHalfW;
      attribute float aPitDepth;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vTrailDist;
      varying float vSlope;
      varying float vDip;
      varying float vRidge;
      varying float vRiverDist;
      varying float vRiverHalfW;
      varying float vPitDepth;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vTrailDist = aTrailDist;
        vSlope = aSlope;
        vDip = aDip;
        vRidge = aRidge;
        vRiverDist = aRiverDist;
        vRiverHalfW = aRiverHalfW;
        vPitDepth = aPitDepth;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTrailTex;
      uniform sampler2D uGrassTex;
      uniform sampler2D uCliffTex;

      uniform vec3 uTrailCol;
      uniform vec3 uGrassCol;
      uniform vec3 uGrassDeep;
      uniform vec3 uCliffCol;
      uniform vec3 uDeepCol;
      uniform vec3 uShadowCol;
      uniform vec3 uWaterShallow;
      uniform vec3 uWaterDeep;
      uniform vec3 uSkyRefl;

      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform float uFogDensity;
      uniform float uTrailHalfW;
      uniform float uTime;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vTrailDist;
      varying float vSlope;
      varying float vDip;
      varying float vRidge;
      varying float vRiverDist;
      varying float vRiverHalfW;
      varying float vPitDepth;

      ${ANIME_COMMON_GLSL}

      vec3 sampleTriplanarRock(vec3 wp, vec3 N) {
        vec3 w = abs(N);
        w = pow(w, vec3(3.0));
        w /= max(w.x + w.y + w.z, 0.001);
        vec3 tx = texture2D(uCliffTex, wp.zy * 0.085).rgb;
        vec3 ty = texture2D(uCliffTex, wp.xz * 0.085).rgb;
        vec3 tz = texture2D(uCliffTex, wp.xy * 0.085).rgb;
        return tx * w.x + ty * w.y + tz * w.z;
      }

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        vec2 uvPath  = vWorldPos.xz * 0.34;
        vec2 uvGrass = vWorldPos.xz * 0.14;

        vec3 tGravel = texture2D(uTrailTex, uvPath).rgb;
        vec3 tGrass  = texture2D(uGrassTex, uvGrass).rgb;
        vec3 tCliff  = sampleTriplanarRock(vWorldPos, N);

        float meadowMacro = aNoise(vWorldPos.xz * 0.035);
        float meadowDetail = aNoise(vWorldPos.xz * 0.16);
        vec3 grassBase = mix(uGrassDeep, uGrassCol, clamp(meadowMacro * 0.72 + vRidge * 0.42, 0.0, 1.0));
        vec3 grassCol = grassBase * mix(vec3(0.92), tGrass * 1.16, 0.65) * (0.94 + 0.12 * meadowDetail);

        float strataBand = aNoise(vec2(vWorldPos.y * 0.22, vWorldPos.x * 0.02 + vWorldPos.z * 0.02));
        float strataFine = 0.90 + 0.14 * sin(vWorldPos.y * 0.72 + strataBand * 4.5);
        vec3 cliffTint = mix(uCliffCol, uDeepCol, clamp((vSlope - 0.85) * 0.48 + (1.0 - strataBand) * 0.28, 0.0, 0.62));
        vec3 rockCol = cliffTint * tCliff * 1.22 * strataFine;

        float rockMask = smoothstep(0.66, 0.98, vSlope + (meadowMacro - 0.5) * 0.18);
        vec3 terrainCol = mix(grassCol, rockCol, rockMask);

        // Crisp, unmistakable gravel footpath so turns read clearly well ahead
        float edgeNoise = (aNoise(vWorldPos.xz * 1.05) - 0.5) * 0.34
                        + (aNoise(vWorldPos.xz * 2.85) - 0.5) * 0.12;
        float trailDist = vTrailDist + edgeNoise;

        float trailMask = 1.0 - smoothstep(uTrailHalfW - 0.24, uTrailHalfW + 0.26, trailDist);
        float centerBright = 1.09 - 0.14 * clamp(vTrailDist / max(0.1, uTrailHalfW), 0.0, 1.0);
        float borderAO = 1.0 - 0.18 * exp(-pow((trailDist - uTrailHalfW) * 2.3, 2.0));

        vec3 pathCol = uTrailCol * tGravel * 1.20 * centerBright;
        if (vDip > 0.08) {
          pathCol = mix(pathCol, uDeepCol * 0.92, clamp(vDip * 0.55, 0.0, 0.72));
        }

        float pathStrength = trailMask * mix(0.96, 0.76, rockMask);
        vec3 albedo = mix(terrainCol * borderAO, pathCol, pathStrength);

        // Dark wet stone walls inside carved dodgeable Water Pits
        if (vPitDepth > 0.02) {
          vec3 pitStone = mix(uDeepCol * 0.72, uCliffCol * 0.76, 0.35) * tGravel;
          albedo = mix(albedo, pitStone, smoothstep(0.05, 0.55, vPitDepth));
        }

        // Ground-hugging shallow mountain stream (zero floating ribbon! Pairs seamlessly with droplet physics!)
        float riverEdge = vRiverDist - vRiverHalfW + edgeNoise * 0.55;
        float wetShore = 1.0 - smoothstep(0.0, 1.65, riverEdge);
        float streamBody = 1.0 - smoothstep(-0.35, 0.22, riverEdge);

        if (wetShore > 0.01) {
          vec3 wetPebbles = mix(uDeepCol, uCliffCol, 0.42) * tGravel * 0.80;
          albedo = mix(albedo, wetPebbles, wetShore * 0.85);
        }

        float ndl = dot(N, uSunDir);
        float cShade = cloudShadowAt(vWorldPos.xz, uTime);
        float sunTerm = smoothstep(-0.18, 0.65, ndl) * cShade;

        vec3 shadowCol = albedo * mix(vec3(0.45), uShadowCol * 1.12, 0.65);
        vec3 sunlitCol = albedo * uSunCol * 1.18;
        vec3 lit = mix(shadowCol, sunlitCol, sunTerm) * mix(0.88, 1.08, vRidge);

        // Animated translucent liquid water sheen, flowing caustics & sky reflection right on the stream surface!
        if (streamBody > 0.01) {
          float flowA = aNoise(vec2(vWorldPos.x * 1.6, vWorldPos.z * 0.85 - uTime * 3.4));
          float flowB = aNoise(vec2(vWorldPos.x * 3.2 + flowA, vWorldPos.z * 1.75 - uTime * 4.8));
          float caustic = pow(1.0 - abs(flowB * 2.0 - 1.0), 2.8);
          float centerMask = clamp(1.0 - vRiverDist / max(0.2, vRiverHalfW), 0.0, 1.0);

          vec3 waterTint = mix(uWaterShallow, uWaterDeep, centerMask * 0.65);
          waterTint += vec3(0.85, 0.96, 1.0) * caustic * 0.34;
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.5);
          waterTint = mix(waterTint, uSkyRefl * 1.08, fresnel * 0.46);

          // Soft white foam where water laps against pebbles
          float edgeFoam = smoothstep(0.55, 0.92, (1.0 - centerMask) + (flowB - 0.5) * 0.35);
          waterTint = mix(waterTint, vec3(0.95, 0.99, 1.0), edgeFoam * 0.55);

          lit = mix(lit, waterTint * mix(0.75, 1.12, cShade), streamBody * 0.82);
        }

        vec3 finalCol = applyAnimeFog(lit, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

export function updateTerrainBiome(mat: THREE.ShaderMaterial, biome: BiomeDef) {
  mat.uniforms.uTrailCol.value.setHex(biome.trail);
  mat.uniforms.uGrassCol.value.setHex(biome.grass);
  mat.uniforms.uGrassDeep.value.setHex(biome.grassDeep);
  mat.uniforms.uCliffCol.value.setHex(biome.cliff);
  mat.uniforms.uDeepCol.value.setHex(biome.deep);
  mat.uniforms.uShadowCol.value.setHex(biome.shadowTint);
  mat.uniforms.uWaterShallow.value.setHex(biome.waterShallow);
  mat.uniforms.uWaterDeep.value.setHex(biome.waterDeep);
  mat.uniforms.uSkyRefl.value.setHex(biome.skyHorizon);
  mat.uniforms.uSunCol.value.setHex(biome.sun);
  mat.uniforms.uFogCol.value.setHex(biome.fog);
  mat.uniforms.uFogSunCol.value.setHex(biome.fogSun);
  mat.uniforms.uFogDensity.value = biome.fogDensity;
}
