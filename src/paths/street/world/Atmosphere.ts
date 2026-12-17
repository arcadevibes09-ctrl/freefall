import * as THREE from 'three';
import { addSkyline, SKY_MATS, U } from '../core/Textures';
import type { Zone } from './Builder';

export interface Grade { sat: number; tintR: number; tintG: number; tintB: number; bloom: number; }

export type MoonStyle = 'full' | 'crescent' | 'eclipse' | 'veiled' | 'dayCrescent';

export interface ZonePreset {
  fov: number;
  vignette: number;
  fogDensity: number;
  hemiInt: number;
  dirInt: number;
  exposure: number;
  indoor: boolean;
}

interface SkyMood {
  fog: number;
  skyTop: number;
  skyMid: number;
  hemiSky: number;
  hemiGround: number;
  dirColor: number;
  skyLayerTint: number;
  shadowTint: number;
  sat: number;
  bloom: number;
  moonStyle: MoonStyle;
  moonColor: number;
  moonSize: number;
  moonEl: number;
  starVis: number;
  cloudVis: number;
}

const MOODS: Record<string, SkyMood> = {
  mistySteel: {
    fog: 0x454f59, skyTop: 0x181e26, skyMid: 0x2f3842,
    hemiSky: 0x6f7c8a, hemiGround: 0x0c0f14, dirColor: 0xcfe0ee,
    skyLayerTint: 0x10141a, shadowTint: 0x16202b, sat: 0.62, bloom: 0.25,
    moonStyle: 'veiled', moonColor: 0xedf4fa, moonSize: 0.23, moonEl: 0.28,
    starVis: 0.35, cloudVis: 0.72,
  },
  abyssalSlate: {
    fog: 0x263442, skyTop: 0x080e16, skyMid: 0x17222e,
    hemiSky: 0x566f87, hemiGround: 0x090d12, dirColor: 0xc2daf0,
    skyLayerTint: 0x0b1017, shadowTint: 0x101e2b, sat: 0.78, bloom: 0.28,
    moonStyle: 'crescent', moonColor: 0xeef6ff, moonSize: 0.19, moonEl: 0.29,
    starVis: 0.75, cloudVis: 0.66,
  },
  charcoalFullMoon: {
    fog: 0x30363e, skyTop: 0x0b0e13, skyMid: 0x1d232b,
    hemiSky: 0x626c78, hemiGround: 0x090b0f, dirColor: 0xdce6f0,
    skyLayerTint: 0x0a0d12, shadowTint: 0x151b24, sat: 0.56, bloom: 0.28,
    moonStyle: 'full', moonColor: 0xf4f8fc, moonSize: 0.25, moonEl: 0.23,
    starVis: 0.65, cloudVis: 0.58,
  },
  midnightEclipse: {
    fog: 0x1d2a3a, skyTop: 0x060b14, skyMid: 0x111c2b,
    hemiSky: 0x4c6888, hemiGround: 0x080c14, dirColor: 0xb4d2f0,
    skyLayerTint: 0x080e17, shadowTint: 0x0e1d30, sat: 0.86, bloom: 0.28,
    moonStyle: 'eclipse', moonColor: 0xe0f0ff, moonSize: 0.20, moonEl: 0.26,
    starVis: 0.82, cloudVis: 0.64,
  },
};

const SKY_PAIRS: [SkyMood, SkyMood][] = [
  [MOODS.mistySteel, MOODS.abyssalSlate],
  [MOODS.abyssalSlate, MOODS.charcoalFullMoon],
  [MOODS.mistySteel, MOODS.midnightEclipse],
  [MOODS.midnightEclipse, MOODS.charcoalFullMoon],
];

const TRANSITION_START = 160;
const TRANSITION_END = 480;

export const ZONES: Record<Zone, ZonePreset> = {
  street:       { fov: 66, vignette: 0.24, fogDensity: 0.0150, hemiInt: 0.54, dirInt: 0.58, exposure: 1.00, indoor: false },
  cloudwall:    { fov: 74, vignette: 0.18, fogDensity: 0.0080, hemiInt: 0.62, dirInt: 0.78, exposure: 1.02, indoor: false },
  leap:         { fov: 73, vignette: 0.20, fogDensity: 0.0090, hemiInt: 0.56, dirInt: 0.68, exposure: 1.02, indoor: false },
  bridge:       { fov: 72, vignette: 0.20, fogDensity: 0.0100, hemiInt: 0.56, dirInt: 0.64, exposure: 1.02, indoor: false },
  fire:         { fov: 72, vignette: 0.22, fogDensity: 0.0115, hemiInt: 0.54, dirInt: 0.62, exposure: 1.02, indoor: false },
  construction: { fov: 71, vignette: 0.22, fogDensity: 0.0115, hemiInt: 0.56, dirInt: 0.62, exposure: 1.01, indoor: false },
  canal:        { fov: 70, vignette: 0.22, fogDensity: 0.0125, hemiInt: 0.54, dirInt: 0.60, exposure: 1.02, indoor: false },
  atrium:       { fov: 71, vignette: 0.22, fogDensity: 0.0130, hemiInt: 0.70, dirInt: 0.48, exposure: 1.04, indoor: true },
  parking:      { fov: 67, vignette: 0.24, fogDensity: 0.0145, hemiInt: 0.72, dirInt: 0.42, exposure: 1.05, indoor: true },
  subway:       { fov: 66, vignette: 0.24, fogDensity: 0.0145, hemiInt: 0.74, dirInt: 0.42, exposure: 1.05, indoor: true },
  house:        { fov: 66, vignette: 0.24, fogDensity: 0.0150, hemiInt: 0.74, dirInt: 0.44, exposure: 1.05, indoor: true },
};

const tmpC = new THREE.Color();
const fogC = new THREE.Color();
const indoorFogTarget = new THREE.Color(0x161d26);

export class Atmosphere {
  readonly grade: Grade = { sat: 0.72, tintR: 0.08, tintG: 0.13, tintB: 0.20, bloom: 0.26 };
  exposure = 1.0;

  private fog: THREE.FogExp2;
  private sky: THREE.Mesh;
  private horizonRing = new THREE.Group();
  private pair: [SkyMood, SkyMood];
  private startPack: Record<string, number>;
  private endPack: Record<string, number>;
  private cur: Record<string, number>;
  private sunYaw = 0.08;

  constructor(
    private scene: THREE.Scene,
    private hemi: THREE.HemisphereLight,
    private dir: THREE.DirectionalLight,
  ) {
    this.pair = SKY_PAIRS[Math.floor(Math.random() * SKY_PAIRS.length)];
    this.startPack = this.packMood(this.pair[0]);
    this.endPack = this.packMood(this.pair[1]);

    const z = ZONES.street;
    this.cur = {
      ...this.startPack,
      fogDensity: z.fogDensity,
      hemiInt: z.hemiInt,
      dirInt: z.dirInt,
      exposure: z.exposure,
      indoorMix: 0,
    };

    const m0 = this.pair[0];
    this.fog = new THREE.FogExp2(m0.fog, z.fogDensity);
    scene.fog = this.fog;
    scene.background = new THREE.Color(m0.fog);

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(m0.skyTop) },
        uMid: { value: new THREE.Color(m0.skyMid) },
        uHorizon: { value: new THREE.Color(m0.fog) },
        uSunDir: { value: new THREE.Vector3(0, m0.moonEl, -1).normalize() },
        uMoonCol: { value: new THREE.Color(m0.moonColor) },
        uMoonSize: { value: m0.moonSize },
        uWFull: { value: this.startPack.wFull },
        uWCresc: { value: this.startPack.wCresc },
        uWEclipse: { value: this.startPack.wEclipse },
        uWVeil: { value: this.startPack.wVeil },
        uWDay: { value: this.startPack.wDay },
        uStarVis: { value: m0.starVis },
        uCloudVis: { value: m0.cloudVis },
        uTime: U.uTime,
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uTop, uMid, uHorizon, uSunDir, uMoonCol;
        uniform float uMoonSize, uWFull, uWCresc, uWEclipse, uWVeil, uWDay, uStarVis, uCloudVis, uTime;
        varying vec3 vDir;

        // Sine-free integer-snapped hash: bit-identical across cell edges on mobile GPUs (no grid seams)
        float h21(vec2 p) {
          p = floor(p + 0.5) + vec2(17.0, 31.0);
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        float vn(vec2 p) {
          vec2 i = floor(p);
          vec2 f = p - i;
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
            mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += a * vn(p);
            p = rot * p * 2.02 + vec2(13.7, 7.9);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;

          vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.34, h));
          c = mix(c, uTop, smoothstep(0.24, 0.88, h));
          c = mix(uHorizon * 0.78, c, smoothstep(-0.34, 0.0, h));

          vec3 sd = normalize(uSunDir);
          float facing = dot(d, sd);
          float moonOcc = 0.0;
          float cloudMask = 1.0;

          // Pre-compute moon occlusion so stars never shine through the solid moon body
          vec2 lp = vec2(0.0);
          float r = 10.0;
          float ang = 3.14159;
          float disc = 0.0;
          float eclipseCore = 0.0;

          if (facing > 0.0) {
            vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), sd));
            vec3 up = cross(sd, right);
            lp = vec2(dot(d, right), dot(d, up)) / max(uMoonSize, 0.01);
            r = length(lp);
            ang = acos(clamp(facing, -1.0, 1.0));
            disc = 1.0 - smoothstep(0.97, 1.005, r);
            eclipseCore = 1.0 - smoothstep(0.88, 0.94, r);
            moonOcc = clamp(disc * (uWFull + uWCresc + uWDay) + eclipseCore * uWEclipse, 0.0, 1.0);
          }

          // Round pinpoint stars (completely occluded behind full, crescent & eclipsed moons)
          if (h > 0.08 && uStarVis > 0.01 && moonOcc < 0.98) {
            vec2 suv = vec2(atan(d.x, d.z) * 30.55775, asin(clamp(h, -1.0, 1.0)) * 30.55775);
            vec2 si = floor(suv);
            vec2 sf = suv - si - 0.5;
            float seed = h21(si);
            if (seed > 0.94) {
              vec2 off = vec2(h21(si + vec2(19.0, 7.0)), h21(si + vec2(5.0, 29.0))) * 0.48 - 0.24;
              float star = smoothstep(0.12, 0.02, length(sf - off));
              float tw = 0.72 + 0.28 * sin(uTime * 1.4 + seed * 50.0);
              c += vec3(0.80, 0.88, 0.98) * star * tw * uStarVis * smoothstep(0.08, 0.38, h) * (1.0 - moonOcc);
            }
          }

          // Celestial moon rendering
          if (facing > 0.0) {
            float maria = vn(lp * 2.8 + 1.3) * 0.62 + vn(lp * 6.5 + 4.1) * 0.38;
            vec3 lunar = uMoonCol * (0.96 + 0.28 * smoothstep(0.28, 0.74, maria));

            float fullHalo = exp(-ang * 5.2) * 0.20;

            float cut = smoothstep(0.84, 0.91, length(lp - vec2(-0.34, 0.22)));
            float crescMask = disc * cut;
            float crescHalo = exp(-ang * 6.0) * 0.16;

            float corona = exp(-abs(r - 0.99) * 9.0) * 0.68 + exp(-ang * 5.6) * 0.18;
            float veiled = exp(-r * r * 1.3) * 0.42;

            float dayCut = smoothstep(0.82, 0.91, length(lp - vec2(-0.32, 0.20)));
            float dayCresc = disc * dayCut * 0.58;

            c += uMoonCol * (fullHalo * uWFull + crescHalo * uWCresc + corona * uWEclipse + veiled * uWVeil);
            c = mix(c, lunar, disc * uWFull);
            c = mix(c, lunar, crescMask * uWCresc);
            c = mix(c, uTop * 0.35, eclipseCore * uWEclipse);
            c = mix(c, lunar, dayCresc * uWDay);

            // Keep clouds soft & subtle over the moon and cleanly dark inside the eclipse core
            cloudMask = 1.0 - clamp(
              (disc * uWFull + crescMask * uWCresc + dayCresc * uWDay) * 0.75 + eclipseCore * uWEclipse * 0.90,
              0.0,
              0.92
            );
          }

          // Smooth organic moonlit clouds (zero grid seams)
          if (h > 0.01 && uCloudVis > 0.01) {
            vec2 cuv = d.xz / (h + 0.32) * 1.05 + vec2(uTime * 0.004, uTime * 0.002);
            float n = fbm(cuv);
            float cl = smoothstep(0.46, 0.78, n) * smoothstep(0.01, 0.22, h) * (1.0 - smoothstep(0.56, 0.90, h));
            float rim = smoothstep(0.46, 0.64, n) * (1.0 - smoothstep(0.64, 0.80, n));
            float moonGlow = pow(max(facing, 0.0), 3.5);
            vec3 clBody = mix(uMid * 0.90, uHorizon * 1.12, 0.35 + 0.45 * moonGlow);
            vec3 clCol = clBody + uMoonCol * rim * (0.18 + 0.32 * moonGlow);
            c = mix(c, clCol, cl * uCloudVis * 0.46 * cloudMask);
          }

          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 20), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;

    addSkyline(this.horizonRing, 0, -6, 0);
    scene.add(this.sky, this.horizonRing);
  }

  private packMood(m: SkyMood): Record<string, number> {
    const rgb = (c: number) => [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255];
    const [fR, fG, fB] = rgb(m.fog);
    const [hR, hG, hB] = rgb(m.hemiSky);
    const [gR, gG, gB] = rgb(m.hemiGround);
    const [dR, dG, dB] = rgb(m.dirColor);
    const [tR, tG, tB] = rgb(m.skyTop);
    const [mR, mG, mB] = rgb(m.skyMid);
    const [sR, sG, sB] = rgb(m.skyLayerTint);
    const [mcR, mcG, mcB] = rgb(m.moonColor);
    const [stR, stG, stB] = rgb(m.shadowTint);
    return {
      fR, fG, fB,
      hR, hG, hB, gR, gG, gB,
      dR, dG, dB,
      sat: m.sat, stR, stG, stB, bloom: m.bloom,
      tR, tG, tB, mR, mG, mB, sR, sG, sB,
      mcR, mcG, mcB,
      moonSize: m.moonSize, moonEl: m.moonEl,
      starVis: m.starVis, cloudVis: m.cloudVis,
      wFull: m.moonStyle === 'full' ? 1 : 0,
      wCresc: m.moonStyle === 'crescent' ? 1 : 0,
      wEclipse: m.moonStyle === 'eclipse' ? 1 : 0,
      wVeil: m.moonStyle === 'veiled' ? 1 : 0,
      wDay: m.moonStyle === 'dayCrescent' ? 1 : 0,
    };
  }

  update(
    zone: Zone,
    dt: number,
    camPos: THREE.Vector3,
    runnerY: number,
    heading = 0,
    distance = 0,
    _inAir = false,
  ): ZonePreset {
    const z = ZONES[zone] ?? ZONES.street;
    U.uFogTopY.value = runnerY - 1.8;
    U.uAbyssFog.value = 0.0;

    const rawU = THREE.MathUtils.clamp((distance - TRANSITION_START) / (TRANSITION_END - TRANSITION_START), 0, 1);
    const uBlend = rawU * rawU * (3 - 2 * rawU);

    if (!z.indoor) {
      const targetYaw = heading + (zone === 'cloudwall' ? 0.22 : 0.08);
      let dyaw = targetYaw - this.sunYaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      this.sunYaw += dyaw * Math.min(1, 0.35 * dt);
    }

    const kMood = Math.min(1, 1.2 * dt);
    for (const key of Object.keys(this.startPack)) {
      const tgt = this.startPack[key] + (this.endPack[key] - this.startPack[key]) * uBlend;
      this.cur[key] += (tgt - this.cur[key]) * kMood;
    }

    const kZone = Math.min(1, 2.0 * dt);
    this.cur.fogDensity += (z.fogDensity - this.cur.fogDensity) * kZone;
    this.cur.hemiInt += (z.hemiInt - this.cur.hemiInt) * kZone;
    this.cur.dirInt += (z.dirInt - this.cur.dirInt) * kZone;
    this.cur.exposure += (z.exposure - this.cur.exposure) * kZone;
    this.cur.indoorMix += ((z.indoor ? 1 : 0) - this.cur.indoorMix) * kZone;

    const c = this.cur;
    fogC.setRGB(c.fR, c.fG, c.fB);
    tmpC.copy(fogC).lerp(indoorFogTarget, c.indoorMix * 0.65);
    this.fog.color.copy(tmpC);
    this.fog.density = c.fogDensity;
    (this.scene.background as THREE.Color).copy(tmpC);

    this.hemi.color.setRGB(c.hR, c.hG, c.hB);
    this.hemi.groundColor.setRGB(c.gR, c.gG, c.gB);
    this.hemi.intensity = c.hemiInt;
    this.dir.color.setRGB(c.dR, c.dG, c.dB);
    this.dir.intensity = c.dirInt;
    this.exposure = c.exposure;

    this.grade.sat = c.sat;
    this.grade.tintR = c.stR;
    this.grade.tintG = c.stG;
    this.grade.tintB = c.stB;
    this.grade.bloom = c.bloom;

    tmpC.setRGB(c.sR, c.sG, c.sB);
    const mixSteps = [0.06, 0.26, 0.50, 0.76];
    for (let i = 0; i < SKY_MATS.length; i++) {
      SKY_MATS[i].color.copy(tmpC).lerp(fogC, mixSteps[i]);
    }

    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    (u.uTop.value as THREE.Color).setRGB(c.tR, c.tG, c.tB);
    (u.uMid.value as THREE.Color).setRGB(c.mR, c.mG, c.mB);
    (u.uHorizon.value as THREE.Color).setRGB(c.fR, c.fG, c.fB);
    (u.uMoonCol.value as THREE.Color).setRGB(c.mcR, c.mcG, c.mcB);
    (u.uSunDir.value as THREE.Vector3)
      .set(Math.sin(this.sunYaw), c.moonEl, -Math.cos(this.sunYaw))
      .normalize();
    u.uMoonSize.value = c.moonSize;
    u.uStarVis.value = c.starVis;
    u.uCloudVis.value = c.cloudVis;
    u.uWFull.value = c.wFull;
    u.uWCresc.value = c.wCresc;
    u.uWEclipse.value = c.wEclipse;
    u.uWVeil.value = c.wVeil;
    u.uWDay.value = c.wDay;

    this.sky.position.copy(camPos);
    this.horizonRing.position.set(camPos.x, runnerY - 4, camPos.z);
    this.horizonRing.visible = zone !== 'cloudwall';
    return z;
  }
}
