import * as THREE from 'three';
import { type BiomeDef } from '../config';
import { ANIME_COMMON_GLSL } from './StylizedMaterials';

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();

/** Crystal-clear alpine spring pool shader for stone-rimmed dodgeable Water Pits. */
export function createPitWaterMaterial(biome: BiomeDef): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime:        { value: 0 },
      uShallowCol:  { value: new THREE.Color(biome.waterShallow) },
      uDeepCol:     { value: new THREE.Color(biome.waterDeep) },
      uSkyRefl:     { value: new THREE.Color(biome.skyHorizon) },
      uSunCol:      { value: new THREE.Color(biome.sun) },
      uSunDir:      { value: SUN_DIR.clone() },
      uFogCol:      { value: new THREE.Color(biome.fog) },
      uFogSunCol:   { value: new THREE.Color(biome.fogSun) },
      uFogDensity:  { value: biome.fogDensity },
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
      uniform float uTime;
      uniform vec3 uShallowCol;
      uniform vec3 uDeepCol;
      uniform vec3 uSkyRefl;
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      ${ANIME_COMMON_GLSL}

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float warp = (aNoise(vWorldPos.xz * 1.9 + 2.1) - 0.5) * 0.14;
        float r = length(p) + warp;
        if (r > 1.0) discard;

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = vec3(0.0, 1.0, 0.0);

        // Gentle spring upwelling ripples & drifting underwater caustics
        float ring = sin(r * 14.0 - uTime * 2.4) * 0.5 + 0.5;
        float n1 = aNoise(vWorldPos.xz * 2.4 + vec2(uTime * 0.25, -uTime * 0.20));
        float n2 = aNoise(vWorldPos.xz * 4.8 + vec2(-uTime * 0.35, uTime * 0.30));
        float caustic = pow(1.0 - abs(n2 * 2.0 - 1.0), 2.8);

        // Transparent emerald-turquoise shallow edges grading smoothly into a deep cobalt sinkhole center
        float depth = smoothstep(0.92, 0.18, r);
        vec3 base = mix(uShallowCol * 1.08, uDeepCol * 0.52, depth);
        base += uShallowCol * (caustic * 0.30 + ring * n1 * 0.14) * (1.0 - depth * 0.45);

        // Glassy Fresnel sky reflection + delicate white meniscus around the stone rim
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);
        vec3 col = mix(base, uSkyRefl * 1.06, fresnel * 0.48);

        float rimFoam = smoothstep(0.76, 0.92, r + (n1 - 0.5) * 0.12);
        col = mix(col, vec3(0.94, 0.98, 1.0), rimFoam * 0.62);

        float spark = smoothstep(0.84, 0.96, aNoise(vWorldPos.xz * 6.5 + uTime * 1.1));
        col += uSunCol * spark * 0.48;

        col = applyAnimeFog(col, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);

        float edgeFade = 1.0 - smoothstep(0.84, 1.0, r);
        float alpha = edgeFade * mix(0.76, 0.96, max(depth, rimFoam * 0.6));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function updatePitWaterBiome(mat: THREE.ShaderMaterial, biome: BiomeDef) {
  mat.uniforms.uShallowCol.value.setHex(biome.waterShallow);
  mat.uniforms.uDeepCol.value.setHex(biome.waterDeep);
  mat.uniforms.uSkyRefl.value.setHex(biome.skyHorizon);
  mat.uniforms.uSunCol.value.setHex(biome.sun);
  mat.uniforms.uFogCol.value.setHex(biome.fog);
  mat.uniforms.uFogSunCol.value.setHex(biome.fogSun);
  mat.uniforms.uFogDensity.value = biome.fogDensity;
}
