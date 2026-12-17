import * as THREE from 'three';

/**
 * Lightweight single-pass cinematic post-processor designed for mobile 60fps:
 * - Soft dreamy highlight bloom on clouds, sunlit meadow tips & water sparkles
 * - Filmic ACES-soft tone curve with gentle Japanese pastel highlight rolloff
 * - Split-tone color grading (cool tranquil shadows, warm creamy highlights) + subtle vignette
 */
export class PostProcess {
  private rt: THREE.WebGLRenderTarget;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    const useHalfFloat =
      renderer.capabilities.isWebGL2 &&
      Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene:   { value: this.rt.texture },
        uTexel:   { value: new THREE.Vector2(1 / 640, 1 / 480) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform vec2 uTexel;
        varying vec2 vUv;

        // Soft filmic tone curve (prevents harsh blown-out cartoon highlights)
        vec3 filmicCurve(vec3 x) {
          vec3 a = x * (2.35 * x + 0.05);
          vec3 b = x * (2.28 * x + 0.56) + 0.08;
          return clamp(a / b, 0.0, 1.0);
        }

        vec3 sampleBloom(vec2 uv) {
          vec2 off1 = uTexel * 2.8;
          vec2 off2 = uTexel * 6.2;
          vec3 acc = vec3(0.0);
          vec3 s;

          s = texture2D(tScene, uv + vec2( off1.x,  off1.y)).rgb; acc += max(s - 0.78, 0.0);
          s = texture2D(tScene, uv + vec2(-off1.x,  off1.y)).rgb; acc += max(s - 0.78, 0.0);
          s = texture2D(tScene, uv + vec2( off1.x, -off1.y)).rgb; acc += max(s - 0.78, 0.0);
          s = texture2D(tScene, uv + vec2(-off1.x, -off1.y)).rgb; acc += max(s - 0.78, 0.0);

          s = texture2D(tScene, uv + vec2( off2.x,  0.0)).rgb;    acc += max(s - 0.80, 0.0) * 0.75;
          s = texture2D(tScene, uv + vec2(-off2.x,  0.0)).rgb;    acc += max(s - 0.80, 0.0) * 0.75;
          s = texture2D(tScene, uv + vec2( 0.0,  off2.y)).rgb;    acc += max(s - 0.80, 0.0) * 0.75;
          s = texture2D(tScene, uv + vec2( 0.0, -off2.y)).rgb;    acc += max(s - 0.80, 0.0) * 0.75;

          return acc / 7.0;
        }

        void main() {
          vec3 col = texture2D(tScene, vUv).rgb;

          // Dreamy Makoto Shinkai highlight glow on clouds, river glints & sunlit sky
          vec3 bloom = sampleBloom(vUv);
          col += bloom * 0.34;

          // Filmic tone mapping
          col = filmicCurve(col * 1.04);

          // Soothing Japanese split-tone color grading:
          // - Lift shadows gently with tranquil cool blue-teal (no harsh dead blacks!)
          // - Kiss highlights with warm cream sunlight
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 shadowLift = vec3(0.015, 0.028, 0.048) * (1.0 - smoothstep(0.0, 0.45, lum));
          vec3 warmHi = vec3(1.03, 1.01, 0.96);
          col = col * mix(vec3(0.96, 0.99, 1.04), warmHi, smoothstep(0.32, 0.88, lum)) + shadowLift;

          // Gentle vibrance boost (keeps greens/blues rich without neon video-game oversaturation)
          float avg = dot(col, vec3(0.3333));
          col = mix(vec3(avg), col, 1.12);

          // Soft atmospheric cinema vignette
          vec2 q = vUv - 0.5;
          float vig = 1.0 - dot(q, q) * 0.38;
          col *= clamp(vig, 0.82, 1.0);

          // Linear -> sRGB display output
          col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  resize(width: number, height: number, dpr: number) {
    const rw = Math.max(1, Math.floor(width * dpr));
    const rh = Math.max(1, Math.floor(height * dpr));
    this.rt.setSize(rw, rh);
    this.mat.uniforms.uTexel.value.set(1 / rw, 1 / rh);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }
}
