import * as THREE from 'three';
import { type BiomeDef } from '../config';
import { getWorldTextures } from './Textures';

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();

/** Shared GLSL helpers for drifting cloud shadows & directional Japanese aerial perspective. */
export const ANIME_COMMON_GLSL = /* glsl */ `
  float aHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float aNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(aHash(i), aHash(i + vec2(1.0, 0.0)), u.x),
      mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float cloudShadowAt(vec2 xz, float time) {
    vec2 p = xz * 0.0115 + vec2(time * 0.022, time * 0.014);
    float c = aNoise(p) * 0.65 + aNoise(p * 2.15 + 3.7) * 0.35;
    // Soft moving pools of cool cloud shadow (0.64 in cloud shade .. 1.0 in open sun)
    return mix(0.64, 1.0, smoothstep(0.42, 0.72, c));
  }
  vec3 applyAnimeFog(
    vec3 col,
    vec3 worldPos,
    vec3 camPos,
    vec3 sunDir,
    vec3 fogCol,
    vec3 fogSunCol,
    float fogDensity
  ) {
    vec3 toFrag = worldPos - camPos;
    float dist = length(toFrag);
    vec3 viewDir = toFrag / max(dist, 0.001);

    // Directional Mie sun-scattering: warm glowing haze toward sun, cool azure away from sun
    float sunAmt = pow(max(dot(viewDir, sunDir), 0.0), 4.0);
    vec3 skyFog = mix(fogCol, fogSunCol, sunAmt * 0.68);

    // Distance haze + luminous mist pooling in lower valleys
    float distFog = 1.0 - exp(-pow(dist * fogDensity, 1.65));
    float valleyDrop = clamp((camPos.y - worldPos.y - 16.0) / 88.0, 0.0, 1.0);
    float totalFog = clamp(distFog + valleyDrop * valleyDrop * 0.42, 0.0, 0.94);

    return mix(col, skyFog, totalFog);
  }
`;

export function createPainterlyRockMaterial(
  biome: BiomeDef,
  tintMode: 'rock' | 'landslide' | 'bark' = 'rock',
): THREE.ShaderMaterial {
  const tex = getWorldTextures();
  const baseMap = tintMode === 'bark' ? tex.bark : tex.cliffRock;
  const baseCol = tintMode === 'bark'
    ? new THREE.Color(biome.trunk)
    : tintMode === 'landslide'
      ? new THREE.Color(biome.trail).multiplyScalar(0.76)
      : new THREE.Color(biome.rock);

  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uMap:         { value: baseMap },
      uBaseCol:     { value: baseCol },
      uMossCol:     { value: new THREE.Color(biome.grass) },
      uShadowCol:   { value: new THREE.Color(biome.shadowTint) },
      uSunDir:      { value: SUN_DIR.clone() },
      uSunCol:      { value: new THREE.Color(biome.sun) },
      uFogCol:      { value: new THREE.Color(biome.fog) },
      uFogSunCol:   { value: new THREE.Color(biome.fogSun) },
      uFogDensity:  { value: biome.fogDensity },
      uMossStrength:{ value: tintMode === 'bark' ? 0.18 : 0.62 },
      uTime:        { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vColor;
      varying vec2 vUv;

      void main() {
        vColor = color;
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uBaseCol;
      uniform vec3 uMossCol;
      uniform vec3 uShadowCol;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform float uFogDensity;
      uniform float uMossStrength;
      uniform float uTime;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vColor;
      varying vec2 vUv;

      ${ANIME_COMMON_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        vec3 texCol = texture2D(uMap, vUv * 0.9).rgb;
        vec3 base = uBaseCol * texCol * 1.18 * vColor;

        // Automatic moss/snow cap on upward-facing rock planes (makes boulders sit naturally in the meadow!)
        float mossNoise = aNoise(vWorldPos.xz * 0.45);
        float upMask = smoothstep(0.48, 0.84, N.y + (mossNoise - 0.5) * 0.25) * uMossStrength;
        vec3 albedo = mix(base, uMossCol * (0.92 + 0.18 * mossNoise), upMask);

        // Soft painterly two-tone warm/cool shading + drifting cloud shadows
        float ndl = dot(N, uSunDir);
        float cShade = cloudShadowAt(vWorldPos.xz, uTime);
        float sunTerm = smoothstep(-0.22, 0.68, ndl) * cShade;

        vec3 coolShadow = albedo * mix(vec3(0.46), uShadowCol * 1.08, 0.62);
        vec3 warmLit = albedo * uSunCol * 1.16;
        vec3 lit = mix(coolShadow, warmLit, sunTerm);

        // Subtle sunlit Fresnel rim along rock edges
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2) * max(ndl + 0.25, 0.0) * cShade;
        lit += uSunCol * rim * 0.24;

        vec3 finalCol = applyAnimeFog(lit, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

export function updatePainterlyRockBiome(
  mat: THREE.ShaderMaterial,
  biome: BiomeDef,
  tintMode: 'rock' | 'landslide' | 'bark' = 'rock',
) {
  if (tintMode === 'bark') mat.uniforms.uBaseCol.value.setHex(biome.trunk);
  else if (tintMode === 'landslide') mat.uniforms.uBaseCol.value.setHex(biome.trail).multiplyScalar(0.76);
  else mat.uniforms.uBaseCol.value.setHex(biome.rock);

  mat.uniforms.uMossCol.value.setHex(biome.grass);
  mat.uniforms.uShadowCol.value.setHex(biome.shadowTint);
  mat.uniforms.uSunCol.value.setHex(biome.sun);
  mat.uniforms.uFogCol.value.setHex(biome.fog);
  mat.uniforms.uFogSunCol.value.setHex(biome.fogSun);
  mat.uniforms.uFogDensity.value = biome.fogDensity;
}

/**
 * Animated Ghibli Wind-Rippling Grass Material:
 * - Rolling diagonal wind gusts bend blade tips organically
 * - Root-to-tip ambient occlusion + golden sun translucency (never looks like flat pasted cards!)
 */
export function createWindGrassMaterial(biome: BiomeDef): THREE.ShaderMaterial {
  const tex = getWorldTextures();

  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap:        { value: tex.grassTuft },
      uRootCol:    { value: new THREE.Color(biome.grassDeep) },
      uTipCol:     { value: new THREE.Color(biome.grass).lerp(new THREE.Color(0xfff5a8), 0.26) },
      uShadowCol:  { value: new THREE.Color(biome.shadowTint) },
      uSunDir:     { value: SUN_DIR.clone() },
      uSunCol:     { value: new THREE.Color(biome.sun) },
      uFogCol:     { value: new THREE.Color(biome.fog) },
      uFogSunCol:  { value: new THREE.Color(biome.fogSun) },
      uFogDensity: { value: biome.fogDensity },
      uTime:       { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vWindWave;

      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 baseWp = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #else
          vec4 baseWp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif

        // Rolling wind gust waves sweeping across the mountain meadow!
        float phase = baseWp.x * 0.22 + baseWp.z * 0.18 - uTime * 2.4;
        float gust = sin(phase) * 0.65 + sin(phase * 2.1 + 1.3) * 0.35;
        vWindWave = gust;

        vec3 pos = position;
        float tipFlex = uv.y * uv.y;
        pos.x += (0.14 + gust * 0.16) * tipFlex;
        pos.z += (0.08 + gust * 0.10) * tipFlex;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
        #else
          vec4 wp = modelMatrix * vec4(pos, 1.0);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uRootCol;
      uniform vec3 uTipCol;
      uniform vec3 uShadowCol;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uFogCol;
      uniform vec3 uFogSunCol;
      uniform float uFogDensity;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vWindWave;

      ${ANIME_COMMON_GLSL}

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.36) discard;

        // Preserve bright white/yellow wildflowers while tinting grass blades cleanly
        float isFlower = step(0.84, max(tex.r, tex.b)) * smoothstep(0.55, 0.92, vUv.y);
        vec3 bladeGrad = mix(uRootCol, uTipCol, smoothstep(0.05, 0.95, vUv.y));
        // Sun-kissed ripple highlight as wind gusts bend tips toward the sun
        bladeGrad *= (0.94 + vWindWave * 0.12 * vUv.y);

        vec3 albedo = mix(bladeGrad * tex.rgb * 1.24, tex.rgb * 1.15, isFlower);

        float cShade = cloudShadowAt(vWorldPos.xz, uTime);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Subsurface golden glow when looking through backlit meadow blades toward the sun
        float backLit = pow(max(dot(-V, uSunDir), 0.0), 3.0) * vUv.y * 0.35 * cShade;

        vec3 shaded = mix(albedo * mix(vec3(0.52), uShadowCol * 1.12, 0.55), albedo * uSunCol * 1.10, cShade);
        shaded += uSunCol * backLit;

        vec3 finalCol = applyAnimeFog(shaded, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

export function updateWindGrassBiome(mat: THREE.ShaderMaterial, biome: BiomeDef) {
  mat.uniforms.uRootCol.value.setHex(biome.grassDeep);
  mat.uniforms.uTipCol.value.setHex(biome.grass).lerp(new THREE.Color(0xfff5a8), 0.26);
  mat.uniforms.uShadowCol.value.setHex(biome.shadowTint);
  mat.uniforms.uSunCol.value.setHex(biome.sun);
  mat.uniforms.uFogCol.value.setHex(biome.fog);
  mat.uniforms.uFogSunCol.value.setHex(biome.fogSun);
  mat.uniforms.uFogDensity.value = biome.fogDensity;
}
