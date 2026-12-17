import * as THREE from 'three';
import type { Grade } from '../world/Atmosphere';

// Banding-free dark atmospheric post-pipeline:
// HalfFloat HDR + 2x MSAA, tight HDR bloom, subtle spherical warp,
// situational film grain on tricky moments only, ACES tone mapping, and 1-LSB dithering.

const VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = `
uniform sampler2D tScene;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  float soft = smoothstep(0.92, 1.45, m);
  gl_FragColor = vec4(c * soft * 0.60, 1.0);
}`;

const BLUR_FRAG = `
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
  c += texture2D(tSrc, vUv + uDir * 1.384).rgb * 0.316;
  c += texture2D(tSrc, vUv - uDir * 1.384).rgb * 0.316;
  c += texture2D(tSrc, vUv + uDir * 3.230).rgb * 0.070;
  c += texture2D(tSrc, vUv - uDir * 3.230).rgb * 0.070;
  gl_FragColor = vec4(c, 1.0);
}`;

const COMP_FRAG = `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec3 uShadowTint;
uniform float uSat, uBloom, uVig, uBloomOn, uAspect, uWarp, uGrain, uTime;
varying vec2 vUv;

vec2 sphereWarp(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  vec2 ap = uAspect < 1.0 ? vec2(p.x * uAspect, p.y) : vec2(p.x, p.y / uAspect);
  float r2 = dot(ap, ap);
  float maxR2 = uAspect < 1.0 ? (uAspect * uAspect + 1.0) : (1.0 + 1.0 / (uAspect * uAspect));
  float scale = (1.0 + uWarp * r2) / (1.0 + uWarp * maxR2);
  return p * scale * 0.5 + 0.5;
}

float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 uv = sphereWarp(vUv);
  vec3 c = texture2D(tScene, uv).rgb;

  // Tight HDR bloom on warm lanterns, windows & moons
  c += texture2D(tBloom, uv).rgb * (uBloom * uBloomOn);

  // Dark atmospheric charcoal-slate shadows + preserved warm amber highlights
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += uShadowTint * 0.015 * (1.0 - smoothstep(0.0, 0.35, luma));
  float hi = smoothstep(0.35, 1.2, max(c.r, max(c.g, c.b)));
  c = mix(vec3(luma), c, mix(uSat, max(uSat, 1.04), hi));

  // Subtle edge vignette
  float d = distance(vUv, vec2(0.5));
  c *= 1.0 - uVig * smoothstep(0.36, 0.90, d);

  gl_FragColor = vec4(max(c, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

  // Situational organic film grain (0 on calm stretches, rises softly on leaps/blind turns)
  if (uGrain > 0.001) {
    float g1 = h21(floor(gl_FragCoord.xy * 0.85) + fract(uTime * 23.0) * 97.0);
    float g2 = h21(floor(gl_FragCoord.xy * 0.85) + fract(uTime * 19.0) * 53.0 + 11.7);
    float midWeight = 1.0 - smoothstep(0.55, 0.95, dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)));
    gl_FragColor.rgb += (g1 + g2 - 1.0) * uGrain * (0.45 + 0.55 * midWeight);
  }

  // Invisible 1-LSB triangular dither eliminates 8-bit banding cleanly
  float r1 = h21(gl_FragCoord.xy);
  float r2 = h21(gl_FragCoord.xy + vec2(17.3, 31.7));
  gl_FragColor.rgb += (r1 + r2 - 1.0) / 255.0;
}`;

export class Post {
  private rtScene: THREE.WebGLRenderTarget;
  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private brightMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;

  constructor(private renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const hasHalfFloat = isWebGL2
      ? !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
      : !!gl.getExtension('EXT_color_buffer_half_float');
    const rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const samples = isWebGL2 ? Math.min(2, renderer.capabilities.maxSamples || 0) : 0;

    this.rtScene = new THREE.WebGLRenderTarget(4, 4, { type: rtType, depthBuffer: true, samples });
    this.rtA = new THREE.WebGLRenderTarget(4, 4, { type: rtType, depthBuffer: false });
    this.rtB = new THREE.WebGLRenderTarget(4, 4, { type: rtType, depthBuffer: false });

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: BRIGHT_FRAG,
      uniforms: { tScene: { value: null } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COMP_FRAG,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uShadowTint: { value: new THREE.Vector3(0.08, 0.13, 0.20) },
        uSat: { value: 0.72 },
        uBloom: { value: 0.26 },
        uVig: { value: 0.22 },
        uBloomOn: { value: 1 },
        uAspect: { value: 1 },
        uWarp: { value: 0.08 },
        uGrain: { value: 0 },
        uTime: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quad = new THREE.Mesh(geo, this.brightMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  setSize(w: number, h: number): void {
    this.rtScene.setSize(w, h);
    this.rtA.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.rtB.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.compMat.uniforms.uAspect.value = w / Math.max(1, h);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    grade: Grade,
    vignette: number,
    bloomOn = true,
    warp = 0.08,
    grain = 0,
    time = 0,
  ): void {
    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.render(scene, camera);

    if (bloomOn) {
      this.brightMat.uniforms.tScene.value = this.rtScene.texture;
      this.pass(this.brightMat, this.rtA);

      const bw = this.rtA.width, bh = this.rtA.height;
      for (let i = 0; i < 2; i++) {
        this.blurMat.uniforms.tSrc.value = this.rtA.texture;
        this.blurMat.uniforms.uDir.value.set(1 / bw, 0);
        this.pass(this.blurMat, this.rtB);
        this.blurMat.uniforms.tSrc.value = this.rtB.texture;
        this.blurMat.uniforms.uDir.value.set(0, 1 / bh);
        this.pass(this.blurMat, this.rtA);
      }
    }

    const u = this.compMat.uniforms;
    u.tScene.value = this.rtScene.texture;
    u.tBloom.value = this.rtA.texture;
    (u.uShadowTint.value as THREE.Vector3).set(grade.tintR, grade.tintG, grade.tintB);
    u.uSat.value = grade.sat;
    u.uBloom.value = grade.bloom;
    u.uVig.value = vignette;
    u.uBloomOn.value = bloomOn ? 1 : 0;
    u.uWarp.value = warp;
    u.uGrain.value = grain;
    u.uTime.value = time;
    this.pass(this.compMat, null);
  }
}


