import * as THREE from 'three';
import { clamp, lerp } from '../../../core/math';
import { SUN } from '../../../gfx/sun';
import { ANIME_GLSL } from '../../../gfx/fx/anime';
import { W, type BiomeDef } from '../config';

function buildAlpineRing(rTop: number, rBot: number, baseY: number, peakH: number, segs: number, seed: number) {
  const vSegs = 12, str = segs + 1;
  const pos: number[] = [], hAttr: number[] = [], idx: number[] = [];

  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    const isSkirt = j === 0;
    const u = isSkirt ? 0 : Math.pow((j - 1) / (vSegs - 1), 1.08);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const w1 = 0.5 + 0.5 * Math.sin(a * 4 + seed);
      const w2 = 1 - Math.abs(Math.sin(a * 7 - seed * 1.4));
      const w3 = 1 - Math.abs(Math.cos(a * 13 + seed * 2.1));
      const w4 = 0.5 + 0.5 * Math.sin(a * 21 - seed * 0.7);
      const ridge = 0.30 + w1 * 0.34 + w2 * w2 * 0.24 + w3 * 0.14 + w4 * 0.06;

      const spur = Math.sin(a * 11 + seed * 1.3 + u * 2.2) * (1 - u) * 16 + Math.cos(a * 19 - seed) * (1 - u) * 8;
      const rad = lerp(rBot, rTop, Math.pow(u, 0.8)) + spur * (isSkirt ? 0 : 1);
      const y = isSkirt ? -420 : baseY + u * ridge * peakH;

      pos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
      hAttr.push(isSkirt ? 0 : clamp(u * ridge / 0.85, 0, 1));
    }
  }
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * str + i, b = a + 1, c = a + str, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hAttr, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mkRangeMat(b: BiomeDef, mist: number, snow: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uForest: { value: new THREE.Color(b.leafD).lerp(new THREE.Color(b.grassDeep), 0.45) },
      uRock: { value: new THREE.Color(b.cliff) }, uDeep: { value: new THREE.Color(b.deep) },
      uShad: { value: new THREE.Color(b.shadow) }, uMist: { value: mist }, uSnow: { value: snow },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS,
    },
    vertexShader: /* glsl */ `
      attribute float aH; varying float vH; varying vec3 vWP, vN, vLP;
      void main(){
        vH = aH; vLP = position;
        vec4 wp = modelMatrix * vec4(position, 1.);
        vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uForest, uRock, uDeep, uShad, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uMist, uSnow;
      varying float vH; varying vec3 vWP, vN, vLP;
      ${ANIME_GLSL}
      void main(){
        vec3 N = normalize(vN), V = normalize(vWP - cameraPosition);
        float ang = atan(vLP.z, vLP.x);
        float band = 0.92 + 0.08 * sin(vLP.y * 0.14 + sin(ang * 14.) * 2.5);
        float fine = aNoise(vec2(ang * 42., vLP.y * 0.05));
        vec3 rk = mix(uDeep, uRock, 0.35 + 0.65 * smoothstep(0.25, 0.85, vH)) * band * (0.92 + 0.14 * fine);

        float treeEdge = smoothstep(0.46 + (fine - 0.5) * 0.14, 0.24, vH);
        vec3 alb = mix(rk, uForest * (0.86 + 0.24 * fine), treeEdge * 0.85);

        float snowM = smoothstep(uSnow, uSnow + 0.16, vH + (N.y - 0.35) * 0.26 + (fine - 0.5) * 0.08);
        alb = mix(alb, vec3(0.95, 0.97, 1.0), snowM * 0.90);

        float ridgeCrest = smoothstep(0.45, 0.85, fine) * 0.18;
        float sunB = smoothstep(-0.18, 0.46, dot(N, uSunDir) + ridgeCrest);
        vec3 lit = mix(alb * mix(vec3(0.50), uShad * 1.22, 0.68), alb * uSunCol * 1.14, sunB);

        vec3 hz = mix(uFogCol, uFogSun, pow(max(dot(V, uSunDir), 0.), 3.5) * 0.62);
        float lowMist = 1. - smoothstep(0.02, 0.34, vH);
        gl_FragColor = vec4(mix(lit, hz, clamp(uMist + lowMist * (0.72 - uMist * 0.4), 0., 0.96)), 1.);
      }`,
  });
}

export class VistaPeaks {
  readonly root = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];
  private basinMat: THREE.MeshBasicMaterial;
  private geos: THREE.BufferGeometry[] = [];

  constructor(b: BiomeDef) {
    this.basinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(b.fog).lerp(new THREE.Color(b.skyHor), 0.32) });
    const bg = new THREE.CircleGeometry(540, 28); bg.rotateX(-Math.PI / 2);
    this.geos.push(bg);
    const basin = new THREE.Mesh(bg, this.basinMat); basin.position.y = -245;
    this.root.add(basin);

    const ranges = [
      { rT: 265, rB: 215, baseY: -130, h: 165, mist: 0.22, snow: 0.84, seed: 1.4 },
      { rT: 365, rB: 300, baseY: -135, h: 240, mist: 0.44, snow: 0.68, seed: 4.1 },
      { rT: 485, rB: 410, baseY: -140, h: 315, mist: 0.66, snow: 0.54, seed: 7.7 },
    ];
    for (const r of ranges) {
      const g = buildAlpineRing(r.rT, r.rB, r.baseY, r.h, 112, r.seed);
      const m = mkRangeMat(b, r.mist, r.snow);
      this.geos.push(g); this.mats.push(m);
      this.root.add(new THREE.Mesh(g, m));
    }
  }

  setBiome(b: BiomeDef) {
    const fc = new THREE.Color(b.leafD).lerp(new THREE.Color(b.grassDeep), 0.45);
    for (const m of this.mats) {
      m.uniforms.uForest.value.copy(fc); m.uniforms.uRock.value.setHex(b.cliff);
      m.uniforms.uDeep.value.setHex(b.deep); m.uniforms.uShad.value.setHex(b.shadow);
    }
    this.basinMat.color.setHex(b.fog).lerp(new THREE.Color(b.skyHor), 0.32);
  }

  update(cam: THREE.Vector3) {
    const drop = clamp(W.startY - cam.y, 0, 1200);
    this.root.position.set(cam.x, cam.y + Math.tanh(drop / 240) * 38, cam.z);
  }

  dispose() { this.geos.forEach(g => g.dispose()); this.mats.forEach(m => m.dispose()); this.basinMat.dispose(); }
}
