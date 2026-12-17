import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../rng';

export const HS = {
  rise: 0.19,
  tread: 0.34,
  doorH: 2.15,
  doorW: 1.0,
  railH: 1.0,
  railW: 0.05,
  windowH: 1.2,
  windowW: 0.9,
  sillH: 0.9,
  lampH: 2.45,
  ceiling: 2.8,
  eye: 1.62,
};

export const U = {
  uTime: { value: 0 },
  uFogTopY: { value: 58.2 },
  uCamPos: { value: new THREE.Vector3(0, 61.6, 0) },
  uAbyssFog: { value: 0.0 },
};

function hdr(hex: number, mul: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(mul) });
}

/**
 * Seamless 256x256 Arcane-inspired painterly patch map (zero boxes, zero hard seams):
 * - R: broad feathered brushstroke value variation
 * - G: soft organic warm/cool pigment mixing patches
 * - B: broken puddle / thin water-film mask (used ONLY on horizontal floors & stair treads)
 */
function makePainterlyTex(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(62200);

  // Neutral mid-grey base so all 3 channels stay centered around 0.5
  ctx.fillStyle = 'rgb(128,128,116)';
  ctx.fillRect(0, 0, s, s);

  // Soft overlapping organic brush patches (elliptical feathered strokes — never rectangles!)
  for (let i = 0; i < 190; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const rx = 18 + rnd() * 44;
    const ry = 7 + rnd() * 18;
    const ang = (rnd() - 0.5) * 0.7 + (rnd() < 0.25 ? Math.PI * 0.5 : 0);

    const rVal = 84 + ((rnd() * 92) | 0);
    const gVal = 78 + ((rnd() * 104) | 0);
    const bVal = rnd() < 0.42 ? (160 + ((rnd() * 90) | 0)) : (40 + ((rnd() * 75) | 0));
    const alpha = 0.07 + rnd() * 0.12;

    for (const ox of [-s, 0, s]) {
      for (const oy of [-s, 0, s]) {
        const px = x + ox, py = y + oy;
        if (px < -rx || px > s + rx || py < -rx || py > s + rx) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
        g.addColorStop(0, `rgba(${rVal},${gVal},${bVal},${alpha})`);
        g.addColorStop(0.6, `rgba(${rVal},${gVal},${bVal},${alpha * 0.55})`);
        g.addColorStop(1, `rgba(${rVal},${gVal},${bVal},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 2;
  return t;
}

const painterlyTex = makePainterlyTex();

/**
 * Single-tap painterly concrete & selective wet-floor shader:
 * - Vertical walls: dry matte charcoal concrete with organic blended brushstrokes & subtle color mixing.
 * - Horizontal floors/stairs (`wetAmt > 0`): thin patchy water layer catches warm lamp reflections
 *   and a subtle grazing misty-sky sheen so stair treads separate cleanly from dry risers in 3D.
 */
function patchSurface(
  mat: THREE.MeshStandardMaterial,
  key: string,
  texScale: number,
  brushAmt: number,
  wetAmt: number,
): void {
  mat.customProgramCacheKey = () => `arcDark_${key}`;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uBrush = { value: painterlyTex };
    sh.uniforms.uScale = { value: texScale };
    sh.uniforms.uBrushAmt = { value: brushAmt };
    sh.uniforms.uWetAmt = { value: wetAmt };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAWP; varying vec3 vAWN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vAWN = normalize(mat3(modelMatrix) * normal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAWP; varying vec3 vAWN;
        uniform sampler2D uBrush;
        uniform float uScale, uBrushAmt, uWetAmt;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 aa = abs(vAWN);
        vec2 aUv = aa.y > 0.7 ? vAWP.xz : (aa.x > aa.z ? vAWP.zy : vAWP.xy);
        vec3 br = texture2D(uBrush, aUv * uScale).rgb;

        // Blended painterly brushstrokes + restrained warm/cool charcoal pigment mixing
        vec3 pigMix = mix(vec3(0.90, 0.94, 1.04), vec3(1.05, 1.00, 0.94), br.g);
        diffuseColor.rgb *= mix(vec3(1.0), (0.72 + br.r * 0.56) * pigMix, uBrushAmt);

        // Strictly upward-facing surfaces (stairs, roofs, alleys) get a thin broken water film
        float upMask = smoothstep(0.84, 0.97, vAWN.y);
        float wetPatch = smoothstep(0.38, 0.72, br.b) * upMask * uWetAmt;
        diffuseColor.rgb *= mix(1.0, 0.74, wetPatch * 0.62);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(0.56, 0.16, wetPatch), upMask * uWetAmt);`)
      .replace('#include <opaque_fragment>', `
        // Subtle cool-slate depth in dark crevices + soft grazing water sheen on wet stairs/floors
        float outLum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        float shMask = 1.0 - smoothstep(0.015, 0.18, outLum);
        outgoingLight += vec3(0.006, 0.010, 0.016) * shMask;
        if (wetPatch > 0.01) {
          vec3 wdV = normalize(cameraPosition - vAWP);
          float fres = pow(1.0 - max(dot(normalize(vAWN), wdV), 0.0), 3.4);
          #ifdef USE_FOG
            vec3 skyRefl = fogColor * 0.65;
          #else
            vec3 skyRefl = vec3(0.16, 0.21, 0.27);
          #endif
          outgoingLight += skyRefl * fres * wetPatch * 0.24;
        }
        #include <opaque_fragment>`);
  };
  mat.needsUpdate = true;
}

// Dark atmospheric concrete & steel palette (62135_2 / 62138_2 / 62139_2)
export const M = {
  // Dry matte building walls (never glossy!)
  brick:      new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.96, metalness: 0.0 }),
  wallA:      new THREE.MeshStandardMaterial({ color: 0x353b45, roughness: 0.95, metalness: 0.0 }),
  wallB:      new THREE.MeshStandardMaterial({ color: 0x2b323d, roughness: 0.95, metalness: 0.0 }),
  wallC:      new THREE.MeshStandardMaterial({ color: 0x232832, roughness: 0.96, metalness: 0.0 }),
  wood:       new THREE.MeshStandardMaterial({ color: 0x302f36, roughness: 0.92, metalness: 0.0 }),
  plank:      new THREE.MeshStandardMaterial({ color: 0x3a3b42, roughness: 0.92, metalness: 0.0 }),

  // Architectural concrete/stone/floors (dry vertical sides; thin damp water layer on upward faces only)
  concrete:   new THREE.MeshStandardMaterial({ color: 0x3c434e, roughness: 0.93, metalness: 0.02 }),
  concreteD:  new THREE.MeshStandardMaterial({ color: 0x242a33, roughness: 0.94, metalness: 0.02 }),
  asphalt:    new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.88, metalness: 0.04 }),
  tile:       new THREE.MeshStandardMaterial({ color: 0x30424f, roughness: 0.80, metalness: 0.05 }),
  marble:     new THREE.MeshStandardMaterial({ color: 0x454e59, roughness: 0.72, metalness: 0.05 }),

  // Selective metals, glass, water, fabric & cars
  metal:      new THREE.MeshStandardMaterial({ color: 0x1a2029, roughness: 0.42, metalness: 0.64 }),
  metalPaint: new THREE.MeshStandardMaterial({ color: 0x2d3a46, roughness: 0.48, metalness: 0.44 }),
  scaffold:   new THREE.MeshStandardMaterial({ color: 0x323b45, roughness: 0.46, metalness: 0.54 }),
  windowDark: new THREE.MeshStandardMaterial({ color: 0x0b0f16, roughness: 0.22, metalness: 0.52 }),
  glass:      new THREE.MeshStandardMaterial({ color: 0x1a3042, roughness: 0.16, metalness: 0.66 }),
  water:      new THREE.MeshStandardMaterial({ color: 0x0c1b29, roughness: 0.12, metalness: 0.74 }),
  banner:     new THREE.MeshStandardMaterial({ color: 0x3d3036, roughness: 0.92, side: THREE.DoubleSide }),
  clothA:     new THREE.MeshStandardMaterial({ color: 0x6b7480, roughness: 0.96, side: THREE.DoubleSide }),
  clothB:     new THREE.MeshStandardMaterial({ color: 0x415366, roughness: 0.96, side: THREE.DoubleSide }),
  clothC:     new THREE.MeshStandardMaterial({ color: 0x4a3d47, roughness: 0.96, side: THREE.DoubleSide }),

  carPaint:   new THREE.MeshStandardMaterial({ color: 0x202936, roughness: 0.28, metalness: 0.64 }),
  carPaintB:  new THREE.MeshStandardMaterial({ color: 0x323944, roughness: 0.30, metalness: 0.58 }),
  carPaintC:  new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.26, metalness: 0.66 }),
  tire:       new THREE.MeshStandardMaterial({ color: 0x0d1016, roughness: 0.96, metalness: 0.0 }),
  rim:        new THREE.MeshStandardMaterial({ color: 0x6b7887, roughness: 0.34, metalness: 0.75 }),

  // Restrained linear-HDR accents: warm amber/rust lanterns & windows against cold steel-blue mist
  lampGlow:    hdr(0xd2e6f5, 1.25),
  warmLamp:    hdr(0xffb454, 1.55),
  tubeGlow:    hdr(0xdae9f5, 1.22),
  windowGlow:  hdr(0x78b4d8, 1.15),
  warmWin:     hdr(0xf5b66c, 1.38),
  exitSign:    hdr(0x52c4d1, 1.20),
  stripe:      hdr(0x3a94d4, 1.12),
  orangeGlow:  hdr(0xff9c48, 1.45),
  cyanGlow:    hdr(0x64b8de, 1.20),
  neonPink:    hdr(0xe87b54, 1.32),
  tailGlow:    hdr(0xd9483b, 1.45),
  crimsonGlow: hdr(0xff7442, 1.55),
};

export type MatName = keyof typeof M;

// Walls stay strictly dry matte (wetAmt = 0); stairs/floors get subtle broken dampness (wetAmt > 0)
patchSurface(M.wallA,     'wallA', 0.22, 0.82, 0.0);
patchSurface(M.wallB,     'wallB', 0.22, 0.82, 0.0);
patchSurface(M.wallC,     'wallC', 0.22, 0.82, 0.0);
patchSurface(M.brick,     'brick', 0.28, 0.86, 0.0);
patchSurface(M.wood,      'wood',  0.30, 0.72, 0.25);
patchSurface(M.plank,     'plank', 0.30, 0.74, 0.35);

patchSurface(M.concrete,  'conc',  0.24, 0.78, 0.75);
patchSurface(M.concreteD, 'concD', 0.24, 0.80, 0.70);
patchSurface(M.asphalt,   'asph',  0.28, 0.72, 0.90);
patchSurface(M.tile,      'tile',  0.34, 0.58, 0.85);
patchSurface(M.marble,    'marb',  0.22, 0.62, 0.90);

let _glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (_glowTex) return _glowTex;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5 - half) / half;
      const ny = (y + 0.5 - half) / half;
      const r2 = nx * nx + ny * ny;
      const falloff = r2 >= 1 ? 0 : Math.exp(-r2 * 8.5) * Math.max(0, 1 - r2);
      const idx = (y * size + x) * 4;
      d[idx] = d[idx + 1] = d[idx + 2] = 255;
      d[idx + 3] = Math.round(falloff * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

export function glowSprite(color: number, scale: number, opacity = 0.14): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    transparent: true,
    opacity,
    fog: false,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  s.scale.setScalar(scale);
  return s;
}

export const SKY_MATS = [0x12161d, 0x1d242e, 0x2b3440, 0x3d4856].map(
  color => new THREE.MeshBasicMaterial({ color, fog: true }),
);

export function addSkyline(group: THREE.Group, cx: number, cy: number, cz: number): void {
  const rnd = mulberry32(62157);
  const warmWinGeos: THREE.BufferGeometry[] = [];
  const coolWinGeos: THREE.BufferGeometry[] = [];

  for (let L = 0; L < 4; L++) {
    const r = 54 + L * 36;
    const geos: THREE.BufferGeometry[] = [];
    const n = 22 + L * 5;

    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.22;
      const w = 7 + rnd() * 11;
      const d = 7 + rnd() * 11;
      const h = 28 + rnd() * (44 + L * 30);
      const tx = cx + Math.cos(a) * r;
      const ty = cy - h * 0.28 - L * 3;
      const tz = cz + Math.sin(a) * r;

      const body = new THREE.BoxGeometry(w, h, d);
      body.translate(tx, ty, tz);
      geos.push(body);

      const topY = ty + h * 0.5;
      const roofStyle = rnd();

      if (roofStyle < 0.34) {
        const capH = 4 + rnd() * 9;
        const off = (rnd() - 0.5) * w * 0.3;
        const cap = new THREE.BoxGeometry(w * 0.54, capH, d * 0.54);
        cap.translate(tx + off, topY + capH * 0.5, tz);
        geos.push(cap);
        const s1 = new THREE.BoxGeometry(0.3, 8 + rnd() * 11, 0.3);
        s1.translate(tx + off - w * 0.12, topY + capH + 4.5, tz);
        const s2 = new THREE.BoxGeometry(0.22, 4 + rnd() * 6, 0.22);
        s2.translate(tx + off + w * 0.16, topY + capH + 2.5, tz);
        geos.push(s1, s2);
      } else if (roofStyle < 0.58) {
        const domeR = Math.min(w, d) * 0.38;
        const dome = new THREE.CylinderGeometry(domeR * 0.65, domeR, domeR * 1.45, 8);
        dome.translate(tx + (rnd() - 0.5) * w * 0.18, topY + domeR * 0.72, tz);
        const finial = new THREE.BoxGeometry(0.26, 5 + rnd() * 7, 0.26);
        finial.translate(tx + (rnd() - 0.5) * w * 0.18, topY + domeR * 1.45 + 3, tz);
        geos.push(dome, finial);
      } else if (roofStyle < 0.84) {
        const mH = 10 + rnd() * 14;
        const mx = tx + (rnd() - 0.5) * w * 0.35;
        const mast = new THREE.BoxGeometry(0.32, mH, 0.32);
        mast.translate(mx, topY + mH * 0.5, tz);
        const arm1 = new THREE.BoxGeometry(3.2, 0.22, 0.22);
        arm1.translate(mx + 0.6, topY + mH * 0.72, tz);
        const arm2 = new THREE.BoxGeometry(2.0, 0.18, 0.18);
        arm2.translate(mx - 0.5, topY + mH * 0.48, tz);
        geos.push(mast, arm1, arm2);
      } else {
        const ovH = 4 + rnd() * 5;
        const ov = new THREE.BoxGeometry(w * 0.65, ovH, d * 0.85);
        ov.translate(tx + w * 0.42, topY - ovH * 0.4, tz);
        geos.push(ov);
      }

      if (L < 2 && rnd() < 0.38) {
        const wins = 1 + ((rnd() * 2) | 0);
        for (let k = 0; k < wins; k++) {
          const wg = new THREE.BoxGeometry(0.85, 0.55, 0.3);
          wg.translate(
            tx - Math.cos(a) * (w * 0.52),
            ty + (rnd() - 0.25) * h * 0.5,
            tz - Math.sin(a) * (d * 0.52),
          );
          (rnd() < 0.72 ? warmWinGeos : coolWinGeos).push(wg);
        }
      }
    }

    const merged = mergeGeometries(geos, false);
    for (const x of geos) x.dispose();
    if (merged) {
      const mesh = new THREE.Mesh(merged, SKY_MATS[L]);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }

  for (const [list, mat] of [[warmWinGeos, M.warmWin], [coolWinGeos, M.windowGlow]] as const) {
    if (!list.length) continue;
    const wmGeo = mergeGeometries(list, false);
    for (const x of list) x.dispose();
    if (wmGeo) {
      const wm = new THREE.Mesh(wmGeo, mat);
      wm.matrixAutoUpdate = false;
      group.add(wm);
    }
  }
}
