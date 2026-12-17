import * as THREE from 'three';

// Banding-free dark hallway post-pipeline:
// HalfFloat HDR + 2x WebGL2 MSAA, spherical VR lens warp, tight HDR bloom
// (makes Stranger Things hell gates, vine veins & sconces glow cleanly),
// situational tension grain, ACES tone mapping, and 1-LSB dithering.

const VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = `
uniform sampler2D tScene;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  float soft = smoothstep(1.12, 1.95, m);
  gl_FragColor = vec4(c * soft * 0.56, 1.0);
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
uniform float uBloom, uVig, uAspect, uWarp, uGrain, uTime;
varying vec2 vUv;

vec2 sphereWarp(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  vec2 ap = uAspect < 1.0 ? vec2(p.x * uAspect, p.y) : vec2(p.x, p.y / uAspect);
  float r2 = dot(ap, ap);
  float maxR2 = uAspect < 1.0 ? (uAspect * uAspect + 1.0) : (1.0 + 1.0 / (uAspect * uAspect));
  float scale = (1.0 + uWarp * r2) / (1.0 + uWarp * maxR2);
  return p * scale * 0.5 + 0.5;
}

float h21(vec2 p) {
  p = floor(p) + vec2(17.0, 31.0);
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = sphereWarp(vUv);
  vec3 c = texture2D(tScene, uv).rgb;

  // Tight HDR bloom around rifts, ember veins, and hallway sconces
  c += texture2D(tBloom, uv).rgb * uBloom;

  // Lens vignette framing the spherical VR warp
  float d = distance(vUv, vec2(0.5));
  c *= 1.0 - uVig * smoothstep(0.32, 0.90, d);

  gl_FragColor = vec4(max(c, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

  // Situational tension grain (quiet normally, swells around rifts, ghosts, jumps & turns)
  if (uGrain > 0.001) {
    float t1 = floor(uTime * 24.0);
    float g1 = h21(floor(gl_FragCoord.xy * 0.85) + vec2(t1 * 13.0, t1 * 7.0));
    float g2 = h21(floor(gl_FragCoord.xy * 0.85) + vec2(t1 * 29.0 + 11.0, t1 * 19.0 + 5.0));
    gl_FragColor.rgb += (g1 + g2 - 1.0) * uGrain;
  }

  // Invisible 1-LSB triangular dither eliminates dark-hallway banding
  float r1 = h21(gl_FragCoord.xy);
  float r2 = h21(gl_FragCoord.xy + vec2(17.0, 31.0));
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
    const samples = isWebGL2 && window.innerWidth >= 900 ? Math.min(2, renderer.capabilities.maxSamples || 0) : 0;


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
        uBloom: { value: 0.42 },
        uVig: { value: 0.34 },
        uAspect: { value: 1 },
        uWarp: { value: 0.13 },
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
    vignette: number,
    warp: number,
    grain: number,
    time: number,
    bloom = 0.32,
  ): void {
    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.render(scene, camera);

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

    const u = this.compMat.uniforms;
    u.tScene.value = this.rtScene.texture;
    u.tBloom.value = this.rtA.texture;
    u.uBloom.value = bloom;
    u.uVig.value = vignette;
    u.uWarp.value = warp;
    u.uGrain.value = grain;
    u.uTime.value = time;
    this.pass(this.compMat, null);
  }
}
