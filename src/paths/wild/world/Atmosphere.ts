import * as THREE from 'three';
import { type BiomeDef } from '../config';

/**
 * Drifting sunlit pollen motes / petals / snow flurries wrapped continuously in a 3D volume
 * around the camera so the air itself feels alive, deep, and soothing (1 single draw call!).
 */
export class Atmosphere {
  private points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, initialBiome: BiomeDef) {
    const count = 170;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      pos[i * 3]     = Math.random();
      pos[i * 3 + 1] = Math.random();
      pos[i * 3 + 2] = Math.random();
      seed[i] = Math.random() * 6.2831;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uCamPos: { value: new THREE.Vector3() },
        uTime:   { value: 0 },
        uCol:    { value: new THREE.Color(initialBiome.petalCol) },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform vec3 uCamPos;
        uniform float uTime;
        varying float vAlpha;

        void main() {
          vec3 box = vec3(34.0, 18.0, 34.0);
          // Drift gently on alpine breeze and wrap seamlessly around the moving runner
          vec3 drift = vec3(
            uTime * 0.75 + sin(uTime * 0.9 + aSeed) * 1.1,
            -uTime * 0.32 + cos(uTime * 0.7 + aSeed) * 0.65,
            uTime * 0.45
          );
          vec3 rel = mod(position * box + drift - uCamPos, box) - box * 0.5;
          vec3 wp = uCamPos + rel;

          float dist = length(rel);
          vAlpha = smoothstep(17.0, 7.0, dist) * smoothstep(1.2, 3.2, dist) * (0.45 + 0.35 * sin(uTime * 2.2 + aSeed));

          vec4 mv = modelViewMatrix * vec4(wp, 1.0);
          gl_PointSize = clamp(28.0 / max(1.0, -mv.z), 2.0, 7.5);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol;
        varying float vAlpha;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float soft = pow(1.0 - d * 2.0, 1.8);
          gl_FragColor = vec4(uCol, soft * vAlpha * 0.72);
        }
      `,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
  }

  setBiome(b: BiomeDef) {
    this.mat.uniforms.uCol.value.setHex(b.petalCol);
  }

  update(camPos: THREE.Vector3, time: number) {
    this.mat.uniforms.uCamPos.value.copy(camPos);
    this.mat.uniforms.uTime.value = time;
  }
}
