import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import type { BiomeDef } from '../config';

export class SkyDome {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(b: BiomeDef) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(b.skyTop) }, uMid: { value: new THREE.Color(b.skyMid) },
        uHor: { value: new THREE.Color(b.skyHor) }, uGlow: { value: new THREE.Color(b.sunGlow) },
        uCL: { value: new THREE.Color(b.cloudL) }, uCS: { value: new THREE.Color(b.cloudS) },
        uSunDir: SUN.dir, uTime: SUN.time,
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHor, uGlow, uCL, uCS, uSunDir; uniform float uTime;
        varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){
          vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
          return mix(mix(h(i), h(i + vec2(1., 0.)), u.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), u.x), u.y);
        }
        float fbm(vec2 p){
          float s = 0., a = 0.52;
          for (int i = 0; i < 4; i++){ s += n(p) * a; p = p * 2.06 + vec2(1.7, 9.2); a *= 0.48; }
          return s;
        }
        void main(){
          vec3 d = normalize(vDir); float y = clamp(d.y, 0., 1.);
          vec3 sky = mix(mix(uHor, uMid, smoothstep(0., 0.32, y)), uTop, smoothstep(0.24, 0.88, y));
          float sd = max(dot(d, uSunDir), 0.);
          sky += uGlow * (pow(sd, 7.) * 0.34 + pow(sd, 48.) * 0.55) + vec3(1., 0.99, 0.94) * smoothstep(0.9985, 0.9996, sd) * 1.4;
          if (d.y > 0.02) {
            vec2 cuv = d.xz / (d.y + 0.24) * 1.05 + vec2(uTime * 0.007, uTime * 0.004);
            float bc = fbm(cuv), dc = fbm(cuv * 2.25 + vec2(4.1, -2.3)), tw = fbm(cuv + uSunDir.xz * 0.14);
            float ca = smoothstep(0.47, 0.72, bc * 0.72 + dc * 0.34) * smoothstep(0.02, 0.24, d.y);
            vec3 cc = mix(uCS, uCL, clamp(smoothstep(0.42, 0.78, bc) + (bc - tw) * 1.35 + 0.15, 0., 1.));
            sky = mix(sky, cc + uGlow * pow(sd, 5.) * 0.28 * (1. - ca * 0.4), ca * 0.92);
          }
          gl_FragColor = vec4(sky, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(560, 24, 16), this.mat);
  }

  setBiome(b: BiomeDef) {
    const u = this.mat.uniforms;
    u.uTop.value.setHex(b.skyTop); u.uMid.value.setHex(b.skyMid); u.uHor.value.setHex(b.skyHor);
    u.uGlow.value.setHex(b.sunGlow); u.uCL.value.setHex(b.cloudL); u.uCS.value.setHex(b.cloudS);
  }

  update(cam: THREE.Vector3) { this.mesh.position.copy(cam); }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}
