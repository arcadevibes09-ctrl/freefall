import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../rng';

export const HS = {
  rise: 0.19, tread: 0.34, doorH: 2.15, doorW: 1.0, railH: 1.0, railW: 0.05,
  windowH: 1.2, windowW: 0.9, sillH: 0.9, lampH: 2.45, ceiling: 2.8, eye: 1.62,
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
 * 512x512 seamless layered urban weathering map:
 * - R: chipped plaster patches, formwork seams & rough masonry aggregate
 * - G: vertical rain/rust seepage streaks, soot grime & faded poster/graffiti ghosts
 * - B: broken puddle / thin water-film mask (horizontal roofs, alleys & stairs)
 */
function makeCityWeatherTex(): THREE.CanvasTexture {
  const s = 512, c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d')!, rnd = mulberry32(62200);
  ctx.fillStyle = 'rgb(138,132,112)'; ctx.fillRect(0, 0, s, s);

  // Broad painterly pigment & wear blotches
  for (let i = 0; i < 220; i++) {
    const x = rnd() * s, y = rnd() * s, rx = 20 + rnd() * 64, ry = 10 + rnd() * 28;
    const ang = (rnd() - 0.5) * 0.6 + (rnd() < 0.25 ? 1.57 : 0);
    const rv = 78 + ((rnd() * 110) | 0), gv = 74 + ((rnd() * 112) | 0);
    const bv = rnd() < 0.44 ? (164 + ((rnd() * 88) | 0)) : (36 + ((rnd() * 78) | 0));
    const a = 0.08 + rnd() * 0.14;
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      const px = x + ox, py = y + oy;
      if (px < -rx || px > s + rx || py < -rx || py > s + rx) continue;
      ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      g.addColorStop(0, `rgba(${rv},${gv},${bv},${a})`); g.addColorStop(1, `rgba(${rv},${gv},${bv},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.283); ctx.fill(); ctx.restore();
    }
  }

  // Peeled plaster / chipped concrete craters + ragged dark edge (human aging)
  for (let i = 0; i < 18; i++) {
    const cx = rnd() * s, cy = rnd() * s, rx = 14 + rnd() * 34, ry = 10 + rnd() * 26;
    ctx.fillStyle = 'rgba(42,38,95,0.48)';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, rnd() * 3.14, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(20,18,80,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  }

  // Vertical rain seepage & rust streaks + subtle worn wall posters/scuff rectangles
  for (let i = 0; i < 48; i++) {
    const x = rnd() * s, y = rnd() * s, h = 45 + rnd() * 165, w = 2 + rnd() * 9;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, rnd() < 0.4 ? 'rgba(60,35,95,0.38)' : 'rgba(30,40,90,0.34)');
    g.addColorStop(1, 'rgba(128,128,112,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  }
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(195,180,105,0.22)' : 'rgba(165,110,95,0.20)';
    ctx.fillRect(rnd() * (s - 40), rnd() * (s - 50), 18 + rnd() * 26, 24 + rnd() * 34);
  }

  // Fine masonry/aggregate grit
  const img = ctx.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 18; d[i] += n; d[i + 1] += n; }
  ctx.putImageData(img, 0, 0);

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const cityTex = makeCityWeatherTex();

function patchSurface(mat: THREE.MeshStandardMaterial, key: string, scale: number, brushAmt: number, wetAmt: number) {
  mat.customProgramCacheKey = () => `arcLayer_${key}`;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uBrush = { value: cityTex };
    sh.uniforms.uScale = { value: scale };
    sh.uniforms.uBrushAmt = { value: brushAmt };
    sh.uniforms.uWetAmt = { value: wetAmt };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAWP, vAWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAWP = (modelMatrix * vec4(transformed, 1.)).xyz; vAWN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAWP, vAWN;\nuniform sampler2D uBrush;\nuniform float uScale, uBrushAmt, uWetAmt;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 aa = abs(vAWN);
        vec2 aUv = aa.y > 0.7 ? vAWP.xz : (aa.x > aa.z ? vAWP.zy : vAWP.xy);
        vec3 br = texture2D(uBrush, aUv * uScale).rgb;
        vec3 brD = texture2D(uBrush, aUv * uScale * 2.4 + vec2(0.37, 0.19)).rgb;

        // World-space architectural concrete panels, brick courses & exposed broken-plaster layers
        float isWall = 1. - smoothstep(0.55, 0.85, aa.y);
        float hJoint = smoothstep(0.032, 0.0, abs(fract(aUv.y * 0.55) - 0.5) * 2. - 0.94);
        float vJoint = smoothstep(0.026, 0.0, abs(fract(aUv.x * 0.35 + floor(aUv.y * 0.55) * 0.5) - 0.5) * 2. - 0.96);
        float seam = max(hJoint, vJoint) * isWall * 0.34;

        // Peeled outer coat reveals darker rough sub-layer with crisp shadow lip
        float peel = smoothstep(0.36, 0.24, br.r) * isWall;
        float peelLip = smoothstep(0.39, 0.35, br.r) * (1. - smoothstep(0.34, 0.29, br.r)) * isWall;
        float relief = clamp(0.84 + (brD.r - br.r) * 0.55 - seam - peel * 0.28 - peelLip * 0.22, 0.42, 1.24);

        // Warm/cool weathered concrete pigment + rain-grime tint
        vec3 pig = mix(vec3(0.86, 0.92, 1.05), vec3(1.08, 0.98, 0.90), br.g);
        diffuseColor.rgb *= mix(vec3(1.), (0.72 + br.r * 0.54) * pig * relief, uBrushAmt);

        float upMask = smoothstep(0.84, 0.97, vAWN.y);
        float wetPatch = smoothstep(0.38, 0.72, br.b) * upMask * uWetAmt;
        diffuseColor.rgb *= mix(1., 0.70, wetPatch * 0.65);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(clamp(roughnessFactor + (0.5 - brD.r) * 0.18, 0.55, 0.99), mix(0.52, 0.14, wetPatch), upMask * uWetAmt);`)
      .replace('#include <opaque_fragment>', `
        float outLum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight += vec3(0.006, 0.010, 0.018) * (1. - smoothstep(0.015, 0.18, outLum));
        if (wetPatch > 0.01) {
          vec3 wdV = normalize(cameraPosition - vAWP);
          float fres = pow(1. - max(dot(normalize(vAWN), wdV), 0.), 3.2);
          #ifdef USE_FOG
            vec3 skyRefl = fogColor * 0.72;
          #else
            vec3 skyRefl = vec3(0.18, 0.24, 0.34);
          #endif
          outgoingLight += skyRefl * fres * wetPatch * 0.58;
        }
        #include <opaque_fragment>`);
  };
  mat.needsUpdate = true;
}

export const M = {
  brick:      new THREE.MeshStandardMaterial({ color: 0x4b3b3d, roughness: 0.95, metalness: 0.0 }),
  wallA:      new THREE.MeshStandardMaterial({ color: 0x455264, roughness: 0.94, metalness: 0.0 }),
  wallB:      new THREE.MeshStandardMaterial({ color: 0x384456, roughness: 0.94, metalness: 0.0 }),
  wallC:      new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.95, metalness: 0.0 }),
  wood:       new THREE.MeshStandardMaterial({ color: 0x3b3438, roughness: 0.92, metalness: 0.0 }),
  plank:      new THREE.MeshStandardMaterial({ color: 0x444046, roughness: 0.92, metalness: 0.0 }),
  concrete:   new THREE.MeshStandardMaterial({ color: 0x525e70, roughness: 0.92, metalness: 0.02 }),
  concreteD:  new THREE.MeshStandardMaterial({ color: 0x323b4a, roughness: 0.93, metalness: 0.02 }),
  asphalt:    new THREE.MeshStandardMaterial({ color: 0x222a38, roughness: 0.88, metalness: 0.04 }),
  tile:       new THREE.MeshStandardMaterial({ color: 0x3d5b6e, roughness: 0.80, metalness: 0.05 }),
  marble:     new THREE.MeshStandardMaterial({ color: 0x4c5764, roughness: 0.72, metalness: 0.05 }),
  metal:      new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.44, metalness: 0.64 }),
  metalPaint: new THREE.MeshStandardMaterial({ color: 0x31404e, roughness: 0.50, metalness: 0.44 }),
  scaffold:   new THREE.MeshStandardMaterial({ color: 0x36404b, roughness: 0.48, metalness: 0.54 }),
  windowDark: new THREE.MeshStandardMaterial({ color: 0x0b0f16, roughness: 0.22, metalness: 0.52 }),
  glass:      new THREE.MeshStandardMaterial({ color: 0x1a3042, roughness: 0.16, metalness: 0.66 }),
  water:      new THREE.MeshStandardMaterial({ color: 0x0c1b29, roughness: 0.12, metalness: 0.74 }),
  banner:     new THREE.MeshStandardMaterial({ color: 0x48363e, roughness: 0.92, side: THREE.DoubleSide }),
  clothA:     new THREE.MeshStandardMaterial({ color: 0x6b7480, roughness: 0.96, side: THREE.DoubleSide }),
  clothB:     new THREE.MeshStandardMaterial({ color: 0x415366, roughness: 0.96, side: THREE.DoubleSide }),
  clothC:     new THREE.MeshStandardMaterial({ color: 0x4a3d47, roughness: 0.96, side: THREE.DoubleSide }),
  carPaint:   new THREE.MeshStandardMaterial({ color: 0x222d3c, roughness: 0.28, metalness: 0.64 }),
  carPaintB:  new THREE.MeshStandardMaterial({ color: 0x363e4a, roughness: 0.30, metalness: 0.58 }),
  carPaintC:  new THREE.MeshStandardMaterial({ color: 0x181e28, roughness: 0.26, metalness: 0.66 }),
  tire:       new THREE.MeshStandardMaterial({ color: 0x0d1016, roughness: 0.96, metalness: 0.0 }),
  rim:        new THREE.MeshStandardMaterial({ color: 0x6b7887, roughness: 0.34, metalness: 0.75 }),
  lampGlow:    hdr(0xd2e6f5, 1.35),
  warmLamp:    hdr(0xffb248, 2.20),
  tubeGlow:    hdr(0xdae9f5, 1.28),
  windowGlow:  hdr(0x78b4d8, 1.25),
  warmWin:     hdr(0xffbc66, 2.00),
  exitSign:    hdr(0x52c4d1, 1.30),
  stripe:      hdr(0x46b8ff, 1.75),
  orangeGlow:  hdr(0xff9638, 2.10),
  cyanGlow:    hdr(0x52d6ff, 1.85),
  neonPink:    hdr(0xff7452, 1.95),
  tailGlow:    hdr(0xd9483b, 1.55),
  crimsonGlow: hdr(0xff6438, 2.10),
};

export type MatName = keyof typeof M;

patchSurface(M.wallA,     'wallA', 0.16, 0.92, 0.0);
patchSurface(M.wallB,     'wallB', 0.16, 0.92, 0.0);
patchSurface(M.wallC,     'wallC', 0.16, 0.92, 0.0);
patchSurface(M.brick,     'brick', 0.22, 0.95, 0.0);
patchSurface(M.wood,      'wood',  0.26, 0.80, 0.25);
patchSurface(M.plank,     'plank', 0.26, 0.82, 0.35);
patchSurface(M.concrete,  'conc',  0.18, 0.88, 0.75);
patchSurface(M.concreteD, 'concD', 0.18, 0.90, 0.70);
patchSurface(M.asphalt,   'asph',  0.22, 0.80, 0.90);
patchSurface(M.tile,      'tile',  0.28, 0.68, 0.85);
patchSurface(M.marble,    'marb',  0.18, 0.70, 0.90);

let _glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (_glowTex) return _glowTex;
  const size = 64, c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(size, size), d = img.data, half = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (x + 0.5 - half) / half, ny = (y + 0.5 - half) / half, r2 = nx * nx + ny * ny;
    const f = r2 >= 1 ? 0 : Math.exp(-r2 * 8.5) * Math.max(0, 1 - r2), i = (y * size + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(f * 255);
  }
  ctx.putImageData(img, 0, 0);
  return (_glowTex = new THREE.CanvasTexture(c));
}

export function glowSprite(color: number, scale: number, opacity = 0.14): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity, fog: false, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  s.scale.setScalar(scale); return s;
}

export const SKY_MATS = [0x12161d, 0x1d242e, 0x2b3440, 0x3d4856].map(color => new THREE.MeshBasicMaterial({ color, fog: true }));

export function addSkyline(group: THREE.Group, cx: number, cy: number, cz: number): void {
  const rnd = mulberry32(62157), warmW: THREE.BufferGeometry[] = [], coolW: THREE.BufferGeometry[] = [];
  for (let L = 0; L < 4; L++) {
    const r = 54 + L * 36, geos: THREE.BufferGeometry[] = [], n = 22 + L * 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.22, w = 7 + rnd() * 11, d = 7 + rnd() * 11, h = 28 + rnd() * (44 + L * 30);
      const tx = cx + Math.cos(a) * r, ty = cy - h * 0.28 - L * 3, tz = cz + Math.sin(a) * r;
      const body = new THREE.BoxGeometry(w, h, d); body.translate(tx, ty, tz); geos.push(body);
      const topY = ty + h * 0.5;
      if (rnd() < 0.5) {
        const capH = 4 + rnd() * 9, cap = new THREE.BoxGeometry(w * 0.55, capH, d * 0.55);
        cap.translate(tx, topY + capH * 0.5, tz); geos.push(cap);
      } else {
        const mH = 10 + rnd() * 14, mast = new THREE.BoxGeometry(0.32, mH, 0.32);
        mast.translate(tx, topY + mH * 0.5, tz); geos.push(mast);
      }
      if (L < 2 && rnd() < 0.45) {
        for (let k = 0; k < 2; k++) {
          const wg = new THREE.BoxGeometry(0.85, 0.55, 0.3);
          wg.translate(tx - Math.cos(a) * (w * 0.52), ty + (rnd() - 0.25) * h * 0.5, tz - Math.sin(a) * (d * 0.52));
          (rnd() < 0.72 ? warmW : coolW).push(wg);
        }
      }
    }
    const merged = mergeGeometries(geos, false); geos.forEach(x => x.dispose());
    if (merged) { const m = new THREE.Mesh(merged, SKY_MATS[L]); m.matrixAutoUpdate = false; group.add(m); }
  }
  for (const [list, mat] of [[warmW, M.warmWin], [coolW, M.windowGlow]] as const) {
    if (!list.length) continue;
    const g = mergeGeometries(list, false); list.forEach(x => x.dispose());
    if (g) { const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; group.add(m); }
  }
}
