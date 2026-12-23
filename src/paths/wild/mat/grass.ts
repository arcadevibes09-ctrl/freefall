import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import { ANIME_GLSL } from '../../../gfx/fx/anime';
import type { BiomeDef } from '../config';
import { getWildTex } from '../tex';

export function mkGrassMat(b: BiomeDef): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: getWildTex().tuft },
      uRoot: { value: new THREE.Color(b.grassDeep) },
      uTip: { value: new THREE.Color(b.grass).lerp(new THREE.Color(0xfff5a8), 0.26) },
      uShad: { value: new THREE.Color(b.shadow) },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD, uTime: SUN.time,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv; varying vec3 vWP; varying float vW;
      void main(){
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 bp = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
        #else
          vec4 bp = modelMatrix * vec4(0., 0., 0., 1.);
        #endif
        float ph = bp.x * 0.22 + bp.z * 0.18 - uTime * 2.4;
        vW = sin(ph) * 0.65 + sin(ph * 2.1 + 1.3) * 0.35;
        vec3 p = position;
        float fl = uv.y * uv.y;
        p.x += (0.14 + vW * 0.16) * fl;
        p.z += (0.08 + vW * 0.10) * fl;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.);
        #else
          vec4 wp = modelMatrix * vec4(p, 1.);
        #endif
        vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uRoot, uTip, uShad, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uFogD, uTime;
      varying vec2 vUv; varying vec3 vWP; varying float vW;
      ${ANIME_GLSL}
      void main(){
        vec4 tx = texture2D(uMap, vUv);
        if (tx.a < 0.36) discard;
        float flw = step(0.84, max(tx.r, tx.b)) * smoothstep(0.55, 0.92, vUv.y);
        vec3 gr = mix(uRoot, uTip, smoothstep(0.05, 0.95, vUv.y)) * (0.94 + vW * 0.12 * vUv.y);
        vec3 alb = mix(gr * tx.rgb * 1.24, tx.rgb * 1.15, flw);
        float cs = cloudShadowAt(vWP.xz, uTime);
        vec3 V = normalize(cameraPosition - vWP);
        vec3 lit = mix(alb * mix(vec3(0.52), uShad * 1.12, 0.55), alb * uSunCol * 1.10, cs)
                 + uSunCol * pow(max(dot(-V, uSunDir), 0.), 3.) * vUv.y * 0.35 * cs;
        gl_FragColor = vec4(applyAnimeFog(lit, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD), 1.);
      }`,
  });
}

export function syncGrassMat(m: THREE.ShaderMaterial, b: BiomeDef) {
  m.uniforms.uRoot.value.setHex(b.grassDeep);
  m.uniforms.uTip.value.setHex(b.grass).lerp(new THREE.Color(0xfff5a8), 0.26);
  m.uniforms.uShad.value.setHex(b.shadow);
}
