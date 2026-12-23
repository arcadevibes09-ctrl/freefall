import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import { ANIME_GLSL } from '../../../gfx/fx/anime';
import type { BiomeDef } from '../config';
import { getWildTex } from '../tex';

export type RockTint = 'rock' | 'landslide' | 'bark';

const baseHex = (b: BiomeDef, t: RockTint) =>
  t === 'bark' ? new THREE.Color(b.trunk)
    : t === 'landslide' ? new THREE.Color(b.trail).multiplyScalar(0.76)
    : new THREE.Color(b.rock);

export function mkRockMat(b: BiomeDef, mode: RockTint): THREE.ShaderMaterial {
  const tx = getWildTex();
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uMap: { value: mode === 'bark' ? tx.bark : tx.cliff },
      uBase: { value: baseHex(b, mode) },
      uMoss: { value: new THREE.Color(b.grass) },
      uShad: { value: new THREE.Color(b.shadow) },
      uMossAmt: { value: mode === 'bark' ? 0.18 : 0.62 },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD, uTime: SUN.time,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWP, vWN, vC; varying vec2 vUv;
      void main(){
        vC = color; vUv = uv;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.);
          vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.);
          vWN = normalize(mat3(modelMatrix) * normal);
        #endif
        vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uBase, uMoss, uShad, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uMossAmt, uFogD, uTime;
      varying vec3 vWP, vWN, vC; varying vec2 vUv;
      ${ANIME_GLSL}
      void main(){
        vec3 N = normalize(vWN), V = normalize(cameraPosition - vWP);
        vec3 base = uBase * texture2D(uMap, vUv * 0.9).rgb * 1.18 * vC;
        float mn = aNoise(vWP.xz * 0.45);
        float up = smoothstep(0.48, 0.84, N.y + (mn - 0.5) * 0.25) * uMossAmt;
        vec3 alb = mix(base, uMoss * (0.92 + 0.18 * mn), up);
        float ndl = dot(N, uSunDir), cs = cloudShadowAt(vWP.xz, uTime);
        vec3 lit = mix(alb * mix(vec3(0.46), uShad * 1.08, 0.62), alb * uSunCol * 1.16, smoothstep(-0.22, 0.68, ndl) * cs);
        lit += uSunCol * pow(1. - max(dot(N, V), 0.), 3.2) * max(ndl + 0.25, 0.) * cs * 0.24;
        gl_FragColor = vec4(applyAnimeFog(lit, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD), 1.);
      }`,
  });
}

export function syncRockMat(m: THREE.ShaderMaterial, b: BiomeDef, mode: RockTint) {
  m.uniforms.uBase.value.copy(baseHex(b, mode));
  m.uniforms.uMoss.value.setHex(b.grass);
  m.uniforms.uShad.value.setHex(b.shadow);
}
