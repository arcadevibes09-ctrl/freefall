import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import { ANIME_GLSL } from '../../../gfx/fx/anime';
import type { BiomeDef } from '../config';

export function mkPitMat(b: BiomeDef): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uWatS: { value: new THREE.Color(b.waterS) }, uWatD: { value: new THREE.Color(b.waterD) },
      uSky: { value: new THREE.Color(b.skyHor) },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD, uTime: SUN.time,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWP;
      void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uWatS, uWatD, uSky, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uFogD, uTime;
      varying vec2 vUv; varying vec3 vWP;
      ${ANIME_GLSL}
      void main(){
        vec2 p = vUv * 2. - 1.;
        float r = length(p) + (aNoise(vWP.xz * 1.9 + 2.1) - 0.5) * 0.14;
        if (r > 1.) discard;
        vec3 V = normalize(cameraPosition - vWP);
        float ring = sin(r * 14. - uTime * 2.4) * 0.5 + 0.5;
        float n1 = aNoise(vWP.xz * 2.4 + vec2(uTime * 0.25, -uTime * 0.2));
        float n2 = aNoise(vWP.xz * 4.8 + vec2(-uTime * 0.35, uTime * 0.3));
        float ca = pow(1. - abs(n2 * 2. - 1.), 2.8);
        float dep = smoothstep(0.92, 0.18, r);
        vec3 base = mix(uWatS * 1.08, uWatD * 0.52, dep) + uWatS * (ca * 0.3 + ring * n1 * 0.14) * (1. - dep * 0.45);
        vec3 col = mix(base, uSky * 1.06, pow(1. - max(V.y, 0.), 2.4) * 0.48);
        float foam = smoothstep(0.76, 0.92, r + (n1 - 0.5) * 0.12);
        col = mix(col, vec3(0.94, 0.98, 1.), foam * 0.62) + uSunCol * smoothstep(0.84, 0.96, aNoise(vWP.xz * 6.5 + uTime * 1.1)) * 0.48;
        col = applyAnimeFog(col, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD);
        gl_FragColor = vec4(col, (1. - smoothstep(0.84, 1., r)) * mix(0.76, 0.96, max(dep, foam * 0.6)));
      }`,
  });
}

export function mkStreamMat(b: BiomeDef): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uWatS: { value: new THREE.Color(b.waterS) }, uWatD: { value: new THREE.Color(b.waterD) },
      uScale: { value: 360 },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD,
    },
    vertexShader: /* glsl */ `
      attribute float aSize, aKind; uniform float uScale;
      varying float vKind; varying vec3 vWP;
      void main(){
        vKind = aKind; vec4 wp = modelMatrix * vec4(position, 1.); vWP = wp.xyz;
        vec4 mv = viewMatrix * wp;
        gl_PointSize = clamp((aSize * uScale) / max(1.2, -mv.z), 2.5, 42.);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uWatS, uWatD, uSunCol, uSunDir, uFogCol, uFogSun; uniform float uFogD;
      varying float vKind; varying vec3 vWP;
      ${ANIME_GLSL}
      void main(){
        vec2 p = gl_PointCoord * 2. - 1.; float r2 = dot(p, p); if (r2 > 1.) discard;
        float r = sqrt(r2), core = pow(1. - r, 1.25), sp = smoothstep(0.55, 0.08, length(p - vec2(-0.28, -0.3)));
        vec3 col; float a;
        if (vKind < 0.5) { col = mix(uWatD, uWatS * 1.18, core) + uSunCol * sp * 0.42; a = core * 0.56; }
        else if (vKind < 1.5) { col = mix(uWatS * 1.15, vec3(0.96, 0.99, 1.), 0.72 + sp * 0.28); a = pow(1. - r, 1.45) * 0.78; }
        else { col = mix(vec3(0.92, 0.98, 1.), uSunCol * 1.2, 0.45 + sp * 0.55); a = pow(1. - r, 1.8) * 0.85; }
        gl_FragColor = vec4(applyAnimeFog(col, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD), a);
      }`,
  });
}

export function syncWaterMat(m: THREE.ShaderMaterial, b: BiomeDef) {
  m.uniforms.uWatS.value.setHex(b.waterS);
  m.uniforms.uWatD.value.setHex(b.waterD);
  if (m.uniforms.uSky) m.uniforms.uSky.value.setHex(b.skyHor);
}
