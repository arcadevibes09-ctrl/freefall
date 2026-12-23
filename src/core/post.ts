import * as THREE from 'three';
import type { PostOpts } from './types';

const VERT = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

const BRIGHT = `
uniform sampler2D tScene; uniform float uThresh; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(uThresh, uThresh + 0.65, m) * 0.58, 1.);
}`;

const BLUR = `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
  c += texture2D(tSrc, vUv + uDir * 1.384).rgb * 0.316;
  c += texture2D(tSrc, vUv - uDir * 1.384).rgb * 0.316;
  c += texture2D(tSrc, vUv + uDir * 3.230).rgb * 0.070;
  c += texture2D(tSrc, vUv - uDir * 3.230).rgb * 0.070;
  gl_FragColor = vec4(c, 1.);
}`;

const COMP = `
uniform sampler2D tScene, tBloom;
uniform vec3 uTint;
uniform float uMode, uBloom, uVig, uAspect, uWarp, uGrain, uSat, uTime;
varying vec2 vUv;

vec2 warpUv(vec2 uv){
  if (uWarp < 0.001) return uv;
  vec2 p = uv * 2. - 1.;
  vec2 ap = uAspect < 1. ? vec2(p.x * uAspect, p.y) : vec2(p.x, p.y / uAspect);
  float r2 = dot(ap, ap);
  float m2 = uAspect < 1. ? (uAspect * uAspect + 1.) : (1. + 1. / (uAspect * uAspect));
  return p * ((1. + uWarp * r2) / (1. + uWarp * m2)) * 0.5 + 0.5;
}

float h21(vec2 p){
  p = floor(p) + vec2(17., 31.);
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 filmic(vec3 x){
  vec3 a = x * (2.35 * x + 0.05);
  vec3 b = x * (2.28 * x + 0.56) + 0.08;
  return clamp(a / b, 0., 1.);
}

void main(){
  vec2 uv = warpUv(vUv);
  vec3 c = texture2D(tScene, uv).rgb + texture2D(tBloom, uv).rgb * uBloom;
  float d = distance(vUv, vec2(0.5));

  if (uMode > 0.5) {
    c = filmic(c * 1.04);
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    c = c * mix(vec3(0.96, 0.99, 1.04), vec3(1.03, 1.01, 0.96), smoothstep(0.32, 0.88, lum))
      + vec3(0.015, 0.028, 0.048) * (1. - smoothstep(0., 0.45, lum));
    float avg = dot(c, vec3(0.3333));
    c = mix(vec3(avg), c, uSat) * clamp(1. - d * d * uVig, 0.80, 1.);
    gl_FragColor = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);
  } else {
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += uTint * 0.015 * (1. - smoothstep(0., 0.35, luma));
    c = mix(vec3(luma), c, mix(uSat, max(uSat, 1.04), smoothstep(0.35, 1.2, max(c.r, max(c.g, c.b)))));
    c *= 1. - uVig * smoothstep(0.32, 0.90, d);
    gl_FragColor = vec4(max(c, 0.), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }

  if (uGrain > 0.001) {
    float t1 = floor(uTime * 24.);
    float g1 = h21(floor(gl_FragCoord.xy * 0.85) + vec2(t1 * 13., t1 * 7.));
    float g2 = h21(floor(gl_FragCoord.xy * 0.85) + vec2(t1 * 29. + 11., t1 * 19. + 5.));
    gl_FragColor.rgb += (g1 + g2 - 1.) * uGrain;
  }
  float r1 = h21(gl_FragCoord.xy);
  float r2 = h21(gl_FragCoord.xy + vec2(17., 31.));
  gl_FragColor.rgb += (r1 + r2 - 1.) / 255.;
}`;

export class Post {
  private rtS: THREE.WebGLRenderTarget;
  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private qs = new THREE.Scene();
  private qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bMat: THREE.ShaderMaterial;
  private kMat: THREE.ShaderMaterial;
  private cMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;

  constructor(private gl: THREE.WebGLRenderer) {
    const ctx = gl.getContext();
    const w2 = gl.capabilities.isWebGL2;
    const hf = w2
      ? !!(ctx.getExtension('EXT_color_buffer_float') || ctx.getExtension('EXT_color_buffer_half_float'))
      : !!ctx.getExtension('EXT_color_buffer_half_float');
    const type = hf ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const samples = w2 && innerWidth >= 900 ? Math.min(2, gl.capabilities.maxSamples || 0) : 0;

    this.rtS = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: true, samples });
    this.rtA = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });
    this.rtB = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });

    const base = { vertexShader: VERT, depthTest: false, depthWrite: false, toneMapped: false };
    this.bMat = new THREE.ShaderMaterial({ ...base, fragmentShader: BRIGHT, uniforms: { tScene: { value: null }, uThresh: { value: 0.92 } } });
    this.kMat = new THREE.ShaderMaterial({ ...base, fragmentShader: BLUR, uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } } });
    this.cMat = new THREE.ShaderMaterial({
      ...base,
      toneMapped: true,
      fragmentShader: COMP,
      uniforms: {
        tScene: { value: null }, tBloom: { value: null },
        uTint: { value: new THREE.Vector3() },
        uMode: { value: 0 }, uBloom: { value: 0.3 }, uVig: { value: 0.28 },
        uAspect: { value: 1 }, uWarp: { value: 0 }, uGrain: { value: 0 },
        uSat: { value: 1 }, uTime: { value: 0 },
      },
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quad = new THREE.Mesh(geo, this.bMat);
    this.quad.frustumCulled = false;
    this.qs.add(this.quad);
  }

  setSize(w: number, h: number) {
    this.rtS.setSize(w, h);
    this.rtA.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.rtB.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.cMat.uniforms.uAspect.value = w / Math.max(1, h);
  }

  private pass(m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(t);
    this.gl.render(this.qs, this.qc);
  }

  render(scene: THREE.Scene, cam: THREE.Camera, o: PostOpts, time: number) {
    this.gl.setRenderTarget(this.rtS);
    this.gl.render(scene, cam);

    if (o.bloom > 0.005) {
      this.bMat.uniforms.tScene.value = this.rtS.texture;
      this.bMat.uniforms.uThresh.value = o.mode > 0.5 ? 0.78 : 0.96;
      this.pass(this.bMat, this.rtA);
      const bw = this.rtA.width, bh = this.rtA.height;
      for (let i = 0, n = innerWidth < 900 ? 1 : 2; i < n; i++) {
        this.kMat.uniforms.tSrc.value = this.rtA.texture;
        this.kMat.uniforms.uDir.value.set(1 / bw, 0);
        this.pass(this.kMat, this.rtB);
        this.kMat.uniforms.tSrc.value = this.rtB.texture;
        this.kMat.uniforms.uDir.value.set(0, 1 / bh);
        this.pass(this.kMat, this.rtA);
      }
    }

    const u = this.cMat.uniforms;
    u.tScene.value = this.rtS.texture;
    u.tBloom.value = this.rtA.texture;
    u.uMode.value = o.mode;
    u.uBloom.value = o.bloom;
    u.uVig.value = o.vig;
    u.uWarp.value = o.warp;
    u.uGrain.value = o.grain;
    u.uSat.value = o.sat;
    u.uTime.value = time;
    (u.uTint.value as THREE.Vector3).set(o.tint[0], o.tint[1], o.tint[2]);
    this.pass(this.cMat, null);
  }

  dispose() {
    this.rtS.dispose(); this.rtA.dispose(); this.rtB.dispose();
    this.bMat.dispose(); this.kMat.dispose(); this.cMat.dispose();
    this.quad.geometry.dispose();
  }
}
