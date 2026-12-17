import * as THREE from 'three';
import { type BiomeDef } from '../config';
import { sampleRiverAtZ, mountainHeightOnly } from './MountainField';
import { ANIME_COMMON_GLSL } from './StylizedMaterials';

const SUN_DIR = new THREE.Vector3(0.56, 0.62, -0.55).normalize();

interface Droplet {
  distZ: number;    // -z coordinate along the mountain stream
  u: number;        // -0.95 .. +0.95 lateral position across the stream
  hopY: number;     // Parabolic splash bounce height above ground surface
  vy: number;       // Vertical splash velocity
  speedMul: number; // Faster in center current, slower near bank rocks
  size: number;
  kind: number;     // 0 = liquid blue droplet, 1 = foaming rapid bead, 2 = white spray mist
}

/**
 * True physics-driven water particle system:
 * Instead of a stiff floating sheet-metal ribbon, 780 overlapping liquid droplets, foam beads,
 * and sparkling splash sprites flow downhill strictly along the mountain's surface height—
 * accelerating on steep chutes, bouncing into mist droplets over drops, and hugging every contour.
 */
export class WaterSystem {
  private readonly count = 780;
  private droplets: Droplet[] = [];
  private posAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private kindAttr: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;
  private points: THREE.Points;

  constructor(scene: THREE.Scene, initialBiome: BiomeDef) {
    const pos = new Float32Array(this.count * 3);
    const sizes = new Float32Array(this.count);
    const kinds = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      const u = (Math.random() * 2 - 1) * 0.94;
      const edgeBias = Math.abs(u);
      const r = Math.random();
      const kind = (edgeBias > 0.68 && r < 0.65) ? 1 : (r < 0.62 ? 0 : r < 0.88 ? 1 : 2);
      const size = kind === 0 ? (1.05 + Math.random() * 0.85)
        : kind === 1 ? (0.75 + Math.random() * 0.65)
        : (0.45 + Math.random() * 0.45);

      this.droplets.push({
        distZ: Math.random() * 115,
        u,
        hopY: 0,
        vy: 0,
        // Center current runs faster than bank-dragged edges
        speedMul: (1.08 - edgeBias * 0.34) * (0.85 + Math.random() * 0.30),
        size,
        kind,
      });
      sizes[i] = size;
      kinds[i] = kind;
    }

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.sizeAttr = new THREE.BufferAttribute(sizes, 1);
    this.kindAttr = new THREE.BufferAttribute(kinds, 1);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aKind', this.kindAttr);

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uShallowCol: { value: new THREE.Color(initialBiome.waterShallow) },
        uDeepCol:    { value: new THREE.Color(initialBiome.waterDeep) },
        uSunCol:     { value: new THREE.Color(initialBiome.sun) },
        uSunDir:     { value: SUN_DIR.clone() },
        uFogCol:     { value: new THREE.Color(initialBiome.fog) },
        uFogSunCol:  { value: new THREE.Color(initialBiome.fogSun) },
        uFogDensity: { value: initialBiome.fogDensity },
        uScale:      { value: 360 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aKind;
        uniform float uScale;
        varying float vKind;
        varying vec3 vWorldPos;

        void main() {
          vKind = aKind;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vec4 mv = viewMatrix * wp;
          float dist = max(1.2, -mv.z);
          gl_PointSize = clamp((aSize * uScale) / dist, 2.5, 42.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uShallowCol;
        uniform vec3 uDeepCol;
        uniform vec3 uSunCol;
        uniform vec3 uSunDir;
        uniform vec3 uFogCol;
        uniform vec3 uFogSunCol;
        uniform float uFogDensity;

        varying float vKind;
        varying vec3 vWorldPos;

        ${ANIME_COMMON_GLSL}

        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float r = sqrt(r2);

          // Soft glossy painterly water droplet with sunlit top-left specular crescent!
          float core = pow(1.0 - r, 1.25);
          float spec = smoothstep(0.55, 0.08, length(p - vec2(-0.28, -0.30)));

          vec3 col;
          float alpha;
          if (vKind < 0.5) {
            // Translucent turquoise-cerulean liquid water blob
            col = mix(uDeepCol, uShallowCol * 1.18, core) + uSunCol * spec * 0.42;
            alpha = core * 0.56;
          } else if (vKind < 1.5) {
            // Foaming whitewater rapid bead
            col = mix(uShallowCol * 1.15, vec3(0.96, 0.99, 1.0), 0.72 + spec * 0.28);
            alpha = pow(1.0 - r, 1.45) * 0.78;
          } else {
            // Sparkling airborne splash spray droplet
            col = mix(vec3(0.92, 0.98, 1.0), uSunCol * 1.2, 0.45 + spec * 0.55);
            alpha = pow(1.0 - r, 1.8) * 0.85;
          }

          col = applyAnimeFog(col, vWorldPos, cameraPosition, uSunDir, uFogCol, uFogSunCol, uFogDensity);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }

  setBiome(b: BiomeDef) {
    this.mat.uniforms.uShallowCol.value.setHex(b.waterShallow);
    this.mat.uniforms.uDeepCol.value.setHex(b.waterDeep);
    this.mat.uniforms.uSunCol.value.setHex(b.sun);
    this.mat.uniforms.uFogCol.value.setHex(b.fog);
    this.mat.uniforms.uFogSunCol.value.setHex(b.fogSun);
    this.mat.uniforms.uFogDensity.value = b.fogDensity;
  }

  resize(height: number, dpr: number) {
    this.mat.uniforms.uScale.value = height * dpr * 0.42;
  }

  update(camPos: THREE.Vector3, dt: number) {
    const camDist = Math.max(0, -camPos.z);
    const minD = Math.max(0, camDist - 12);
    const maxD = camDist + 108;
    const span = maxD - minD;

    const arr = this.posAttr.array as Float32Array;
    const kinds = this.kindAttr.array as Float32Array;

    for (let i = 0; i < this.count; i++) {
      const d = this.droplets[i];

      // Wrap droplets into the visible downhill stretch around the player
      if (d.distZ < minD) {
        d.distZ = maxD - Math.random() * 6;
        d.hopY = 0;
        d.vy = 0;
      } else if (d.distZ > maxD) {
        d.distZ = minD + Math.random() * span;
        d.hopY = 0;
        d.vy = 0;
      }

      const rv = sampleRiverAtZ(-d.distZ);

      // Gravity-accelerated water flow along the stream grade
      if (dt > 0) {
        const flowSpeed = (3.8 + rv.grade * 4.8) * d.speedMul;
        d.distZ += flowSpeed * dt;

        // Gentle turbulent lateral weave inside the channel
        d.u += Math.sin(d.distZ * 0.55 + i) * 0.25 * dt;
        if (d.u > 0.94) d.u = 0.94;
        else if (d.u < -0.94) d.u = -0.94;

        // Parabolic spray splash physics over steeper rapids!
        if (d.hopY > 0 || d.vy > 0) {
          d.vy -= 18.0 * dt;
          d.hopY += d.vy * dt;
          if (d.hopY <= 0) {
            d.hopY = 0;
            d.vy = 0;
          }
        } else if (rv.grade > 0.62 && Math.random() < (rv.grade - 0.55) * dt * 2.4) {
          d.vy = 0.9 + Math.random() * 1.4;
          d.hopY = 0.02;
        }
      }

      const invSec = 1 / Math.hypot(1, rv.dx);
      const lat = d.u * rv.halfW;
      const wx = rv.x + lat * invSec;
      const wz = -d.distZ + rv.dx * lat * invSec;

      // Physically sample the ground elevation right underneath the droplet (NEVER floats in mid-air!)
      // Use fast terrain lookup for close droplets (<42m) and smooth river bed profile beyond 42m
      const distFromCam = Math.abs(wz - camPos.z);
      const groundY = distFromCam < 44
        ? mountainHeightOnly(wx, wz)
        : rv.bedY - 0.14 + Math.abs(d.u) * 0.10;

      const lift = d.kind === 0 ? 0.05 : 0.09;
      arr[i * 3]     = wx;
      arr[i * 3 + 1] = groundY + lift + d.hopY;
      arr[i * 3 + 2] = wz;

      // Turn airborne droplets into bright white spray mist dynamically!
      kinds[i] = d.hopY > 0.08 ? 2 : d.kind;
    }

    this.posAttr.needsUpdate = true;
    this.kindAttr.needsUpdate = true;
  }
}
