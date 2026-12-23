import * as THREE from 'three';

const TINT = new THREE.Color();
const HSL = { h: 0, s: 0, l: 0 };

export const CLIP_FADE = { nearOn: { value: 1 } };

export function harmonize(root: THREE.Object3D, hex: number) {
  TINT.setHex(hex);
  root.traverse(o => {
    const msh = o as THREE.Mesh; if (!msh.isMesh) return;
    const mats = Array.isArray(msh.material) ? msh.material : [msh.material];
    for (const m of mats as THREE.MeshStandardMaterial[]) {
      if (!(m as unknown as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial || m.userData._skipHarm) continue;
      if (m.emissive) m.emissive.setHex(0);
      m.emissiveIntensity = 0; m.emissiveMap = null; m.fog = true; m.transparent = false; m.opacity = 1;
      m.roughness = Math.max(m.roughness ?? 0.85, 0.74);
      m.metalness = Math.min(m.metalness ?? 0.05, 0.28);
      if (m.color) {
        if (typeof m.userData._rawHex !== 'number') m.userData._rawHex = m.color.getHex();
        const c = new THREE.Color(m.userData._rawHex);
        c.getHSL(HSL);
        c.setHSL(HSL.h, HSL.s * 0.42, Math.min(HSL.l * 0.72, 0.56));
        c.lerp(TINT, 0.24);
        m.color.copy(c);
      }
      m.needsUpdate = true;
    }
  });
}

export function applyClipFade(root: THREE.Object3D, hex = 0x9ab8c0) {
  harmonize(root, hex);
  root.traverse(o => {
    const msh = o as THREE.Mesh; if (!msh.isMesh) return;
    const mats = Array.isArray(msh.material) ? msh.material : [msh.material];
    for (const m of mats as THREE.MeshStandardMaterial[]) {
      if (!(m as unknown as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial || m.userData._skipHarm || m.userData._clipPatched) continue;
      m.userData._clipPatched = true;
      m.onBeforeCompile = sh => {
        sh.uniforms.uNearOn = CLIP_FADE.nearOn;
        sh.fragmentShader = 'uniform float uNearOn;\n' + sh.fragmentShader.replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
           float rvC = mix(1., smoothstep(0.06, 0.18, length(vViewPosition)), uNearOn);
           if (rvC < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`,
        );
      };
      m.customProgramCacheKey = () => 'clipDissolveTight';
      m.needsUpdate = true;
    }
  });
}
