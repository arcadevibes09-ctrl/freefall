import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import type { BiomeDef } from '../config';

export class Motes {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor(b: BiomeDef) {
    const N = 160, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random();
      seed[i] = Math.random() * 6.2831;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: SUN.time, uCol: { value: new THREE.Color(b.petal) } },
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform vec3 uCam; uniform float uTime; varying float vA;
        void main(){
          vec3 box = vec3(34., 18., 34.);
          vec3 dr = vec3(uTime * 0.75 + sin(uTime * 0.9 + aSeed) * 1.1, -uTime * 0.32 + cos(uTime * 0.7 + aSeed) * 0.65, uTime * 0.45);
          vec3 rel = mod(position * box + dr - uCam, box) - box * 0.5;
          vA = smoothstep(17., 7., length(rel)) * smoothstep(1.2, 3.2, length(rel)) * (0.45 + 0.35 * sin(uTime * 2.2 + aSeed));
          vec4 mv = modelViewMatrix * vec4(uCam + rel, 1.);
          gl_PointSize = clamp(28. / max(1., -mv.z), 2., 7.5);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 uCol; varying float vA; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5)discard; gl_FragColor=vec4(uCol, pow(1.-d*2., 1.8)*vA*0.72); }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  setBiome(b: BiomeDef) { this.mat.uniforms.uCol.value.setHex(b.petal); }
  update(cam: THREE.Vector3) { this.mat.uniforms.uCam.value.copy(cam); }
  dispose() { this.points.geometry.dispose(); this.mat.dispose(); }
}
