import * as THREE from 'three';
import { blotchTex } from '../tex2d';

export const U_MOLTEN = { value: 0 };

function patch(mat: THREE.MeshStandardMaterial, key: string, freq: number, boost: number) {
  mat.userData._skipHarm = true;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uMT = U_MOLTEN; sh.uniforms.uF = { value: freq }; sh.uniforms.uB = { value: boost };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLava; varying float vL; varying vec3 vMP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aLava; vMP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uMT, uF, uB; varying float vL; varying vec3 vMP;')
      .replace('#include <opaque_fragment>', `
        if (vL > 0.02) {
          float cr = 0.5 + 0.5 * sin(vMP.y * uF + vMP.x * (uF * 0.78) + sin(vMP.z * (uF * 1.2)) * 1.6);
          float hot = clamp(vL * (0.38 + 0.62 * cr) * (0.76 + 0.24 * sin(uMT * 0.55 - vMP.y * 2.8 + vMP.x * 1.8)), 0., 1.);
          vec3 lv = mix(vec3(0.), vec3(0.24, 0.048, 0.028), smoothstep(0.1, 0.46, hot));
          lv = mix(lv, vec3(0.58, 0.135, 0.045), smoothstep(0.44, 0.78, hot));
          lv = mix(lv, vec3(0.86, 0.26, 0.075), smoothstep(0.76, 1., hot));
          outgoingLight += lv * uB;
        }
        #include <opaque_fragment>`);
  };
  return mat;
}

let _iron: THREE.MeshStandardMaterial | null = null;
let _wood: THREE.MeshStandardMaterial | null = null;

export function moltenIronMat() {
  if (_iron) return _iron;
  const t = blotchTex(505, '#252120', 'rgba(6,4,4,0.62)', true);
  return (_iron = patch(new THREE.MeshStandardMaterial({ color: 0x241d1c, map: t, bumpMap: t, bumpScale: 0.032, roughness: 0.52, metalness: 0.58 }), 'moltenIron', 18, 0.68));
}

export function moltenWoodMat() {
  if (_wood) return _wood;
  const t = blotchTex(612, '#7d6248', 'rgba(22,14,8,0.34)', true);
  return (_wood = patch(new THREE.MeshStandardMaterial({ color: 0x8a6d50, map: t, bumpMap: t, bumpScale: 0.024, roughness: 0.76, metalness: 0.04 }), 'moltenWood', 14, 0.45));
}
