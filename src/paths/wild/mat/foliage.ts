import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import { ANIME_GLSL } from '../../../gfx/fx/anime';
import type { BiomeDef } from '../config';
import { getWildTex } from '../tex';

const SWAY_VERT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv; varying vec3 vWP, vWN, vC;
  void main(){
    vUv = uv; vC = color;
    #ifdef USE_INSTANCING
      vec4 bp = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
    #else
      vec4 bp = modelMatrix * vec4(0., 0., 0., 1.);
    #endif
    float sw = clamp((position.y - 1.5) / 8., 0., 1.);
    vec3 p = position;
    p.x += sin(uTime * 1.45 + bp.x * 0.14 + bp.z * 0.12 + position.y * 0.3) * 0.22 * sw;
    p.z += cos(uTime * 1.15 + bp.z * 0.15) * 0.12 * sw;
    #ifdef USE_INSTANCING
      vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.);
      vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    #else
      vec4 wp = modelMatrix * vec4(p, 1.);
      vWN = normalize(mat3(modelMatrix) * normal);
    #endif
    vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

export function mkCardLeafMat(b: BiomeDef): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexColors: true, side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: getWildTex().leaf },
      uLight: { value: new THREE.Color(b.leafL) }, uDark: { value: new THREE.Color(b.leafD) },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD, uTime: SUN.time,
    },
    vertexShader: SWAY_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uLight, uDark, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uFogD, uTime;
      varying vec2 vUv; varying vec3 vWP, vWN, vC;
      ${ANIME_GLSL}
      void main(){
        vec4 tx = texture2D(uMap, vUv);
        if (tx.a < 0.45) discard;
        vec3 N = normalize(vWN), V = normalize(cameraPosition - vWP);
        float ndl = dot(N, uSunDir), cs = cloudShadowAt(vWP.xz, uTime);
        float lb = smoothstep(-0.35, 0.65, ndl) * cs;
        vec3 fol = mix(uDark * 1.32, uLight * 1.05, clamp(lb * 0.78 + 0.16 + (tx.g - 0.5) * 0.28, 0., 1.)) * mix(vec3(0.88), tx.rgb * 1.12, 0.4) * vC;
        float rim = pow(1. - max(dot(N, V), 0.), 2.8) * max(ndl + 0.35, 0.) * cs;
        vec3 lit = fol * mix(vec3(0.92), uSunCol * 1.12, lb) + uSunCol * rim * 0.22;
        gl_FragColor = vec4(applyAnimeFog(lit, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD), 1.);
      }`,
  });
}

export function mkSolidLeafMat(b: BiomeDef): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uLight: { value: new THREE.Color(b.leafL) }, uDark: { value: new THREE.Color(b.leafD) },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD, uTime: SUN.time,
    },
    vertexShader: SWAY_VERT,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight, uDark, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uFogD, uTime;
      varying vec2 vUv; varying vec3 vWP, vWN, vC;
      ${ANIME_GLSL}
      void main(){
        vec3 N = normalize(vWN), V = normalize(cameraPosition - vWP);
        float ndl = dot(N, uSunDir), cs = cloudShadowAt(vWP.xz, uTime);
        float dap = aNoise(vWP.xz * 2.4 + vWP.y * 1.6);
        float lb = smoothstep(-0.30, 0.62, ndl) * cs;
        vec3 fol = mix(uDark * 1.28, uLight * 1.06, clamp(lb * 0.80 + 0.14 + (dap - 0.5) * 0.30, 0., 1.)) * vC;
        float rim = pow(1. - max(dot(N, V), 0.), 2.8) * max(ndl + 0.3, 0.) * cs;
        vec3 lit = fol * mix(vec3(0.90), uSunCol * 1.12, lb) + uSunCol * rim * 0.20;
        gl_FragColor = vec4(applyAnimeFog(lit, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD), 1.);
      }`,
  });
}

export function syncLeafMat(m: THREE.ShaderMaterial, b: BiomeDef) {
  m.uniforms.uLight.value.setHex(b.leafL);
  m.uniforms.uDark.value.setHex(b.leafD);
}
