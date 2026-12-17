import * as THREE from 'three';

function makeRng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WorldTextures {
  gravel: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  cliffRock: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  foliageCluster: THREE.CanvasTexture;
  grassTuft: THREE.CanvasTexture;
}

let cached: WorldTextures | null = null;

export function getWorldTextures(): WorldTextures {
  if (cached) return cached;

  // 1. Soft painterly pebble footpath (warm gouache stones, zero harsh digital noise)
  const gCanvas = document.createElement('canvas');
  gCanvas.width = gCanvas.height = 512;
  const gctx = gCanvas.getContext('2d')!;
  const gr = makeRng(104729);

  gctx.fillStyle = '#ddd6ca';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 320; i++) {
    const x = gr() * 512, y = gr() * 512, r = 10 + gr() * 34;
    const v = Math.floor(194 + gr() * 50);
    gctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.22)`;
    gctx.beginPath();
    gctx.arc(x, y, r, 0, Math.PI * 2);
    gctx.fill();
  }
  for (let i = 0; i < 1600; i++) {
    const x = gr() * 512, y = gr() * 512;
    const w = 2.0 + gr() * 7.0, h = 1.6 + gr() * 5.2;
    const bright = gr() > 0.34;
    const v = bright ? Math.floor(222 + gr() * 32) : Math.floor(138 + gr() * 52);
    gctx.fillStyle = `rgba(${v},${v - 3},${v - 9},${0.26 + gr() * 0.36})`;
    gctx.beginPath();
    gctx.ellipse(x, y, w, h, gr() * Math.PI, 0, Math.PI * 2);
    gctx.fill();
  }
  const gravel = new THREE.CanvasTexture(gCanvas);
  gravel.wrapS = gravel.wrapT = THREE.RepeatWrapping;
  gravel.colorSpace = THREE.SRGBColorSpace;
  gravel.anisotropy = 4;

  // 2. Painterly Ghibli meadow texture (soft layered watercolor washes + gentle directional blades)
  const mCanvas = document.createElement('canvas');
  mCanvas.width = mCanvas.height = 512;
  const mctx = mCanvas.getContext('2d')!;
  const mr = makeRng(33107);

  mctx.fillStyle = '#ced4bc';
  mctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 360; i++) {
    const x = mr() * 512, y = mr() * 512, r = 14 + mr() * 44;
    const v = Math.floor(170 + mr() * 72);
    const grad = mctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, `rgba(${v - 6},${v + 8},${v - 16},0.24)`);
    grad.addColorStop(1, `rgba(${v - 6},${v + 8},${v - 16},0)`);
    mctx.fillStyle = grad;
    mctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 1800; i++) {
    const x = mr() * 512, y = mr() * 512;
    const len = 6 + mr() * 14;
    const ang = -0.6 + (mr() - 0.5) * 0.8;
    const v = Math.floor(168 + mr() * 82);
    mctx.strokeStyle = `rgba(${v - 4},${v + 10},${v - 20},${0.18 + mr() * 0.24})`;
    mctx.lineWidth = 1.2 + mr() * 1.8;
    mctx.lineCap = 'round';
    mctx.beginPath();
    mctx.moveTo(x, y);
    mctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    mctx.stroke();
  }
  const grass = new THREE.CanvasTexture(mCanvas);
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.anisotropy = 4;

  // 3. Chiseled painterly limestone/granite rock strata (clean planes, warm/cool value variation)
  const rCanvas = document.createElement('canvas');
  rCanvas.width = rCanvas.height = 512;
  const rctx = rCanvas.getContext('2d')!;
  const rr = makeRng(88123);

  rctx.fillStyle = '#d4d6da';
  rctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 9) {
    const h = 6 + rr() * 14;
    const v = Math.floor(175 + rr() * 68);
    rctx.fillStyle = `rgba(${v},${v},${v + 5},0.32)`;
    rctx.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 95; i++) {
    const y = rr() * 512;
    const dark = rr() > 0.36;
    rctx.strokeStyle = dark ? `rgba(54,62,78,${0.26 + rr() * 0.32})` : `rgba(248,248,244,${0.26 + rr() * 0.24})`;
    rctx.lineWidth = 1.0 + rr() * 2.4;
    rctx.beginPath();
    rctx.moveTo(0, y);
    let cy = y;
    for (let x = 32; x <= 512; x += 32) {
      cy += (rr() - 0.5) * 7;
      rctx.lineTo(x, cy);
    }
    rctx.stroke();
  }
  const cliffRock = new THREE.CanvasTexture(rCanvas);
  cliffRock.wrapS = cliffRock.wrapT = THREE.RepeatWrapping;
  cliffRock.colorSpace = THREE.SRGBColorSpace;
  cliffRock.anisotropy = 4;

  // 4. Warm painterly cedar bark
  const bCanvas = document.createElement('canvas');
  bCanvas.width = bCanvas.height = 128;
  const bctx = bCanvas.getContext('2d')!;
  const br = makeRng(4419);
  bctx.fillStyle = '#806b5c';
  bctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 65; i++) {
    const x = br() * 128;
    bctx.strokeStyle = br() > 0.45 ? 'rgba(38,28,26,0.42)' : 'rgba(205,192,180,0.22)';
    bctx.lineWidth = 1.2 + br() * 2.6;
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.lineTo(x + (br() - 0.5) * 5, 128);
    bctx.stroke();
  }
  const bark = new THREE.CanvasTexture(bCanvas);
  bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  bark.repeat.set(1, 5);
  bark.colorSpace = THREE.SRGBColorSpace;

  // 5. Painterly Fluffy Anime Foliage Cluster (256x256 organic scalloped leaf-bough silhouette!)
  // Designed for spherical-normal volumetric shading -> feels lush & painted, never a flat card!
  const fCanvas = document.createElement('canvas');
  fCanvas.width = fCanvas.height = 256;
  const fctx = fCanvas.getContext('2d')!;
  const fr = makeRng(77213);

  // Build organic layered cloud of painted cypress/cedar foliage dabs
  for (let i = 0; i < 190; i++) {
    const ang = fr() * Math.PI * 2;
    const dist = Math.pow(fr(), 0.62) * 86;
    const cx = 128 + Math.cos(ang) * dist;
    const cy = 128 + Math.sin(ang) * dist * 0.92;
    const rx = 14 + fr() * 22;
    const ry = 8 + fr() * 14;
    const rot = ang + (fr() - 0.5) * 0.8;

    // Brighter sunlit brushstrokes toward top/outer rim, deeper richer core inside
    const topBias = (128 - cy) / 128; // -1..+1
    const v = Math.floor(THREE.MathUtils.clamp(185 + topBias * 46 + (fr() - 0.5) * 44, 118, 252));
    fctx.fillStyle = `rgb(${Math.floor(v * 0.94)},${v},${Math.floor(v * 0.90)})`;
    fctx.beginPath();
    fctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    fctx.fill();
  }
  // Crisp outer feathery leaf tips so tree silhouettes read like hand-painted Japanese animation
  for (let i = 0; i < 110; i++) {
    const ang = fr() * Math.PI * 2;
    const dist = 62 + fr() * 44;
    const cx = 128 + Math.cos(ang) * dist;
    const cy = 128 + Math.sin(ang) * dist * 0.92;
    const len = 10 + fr() * 16;
    const v = Math.floor(205 + fr() * 48);
    fctx.strokeStyle = `rgb(${Math.floor(v * 0.95)},${v},${Math.floor(v * 0.88)})`;
    fctx.lineWidth = 3.2 + fr() * 2.8;
    fctx.lineCap = 'round';
    fctx.beginPath();
    fctx.moveTo(cx, cy);
    fctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
    fctx.stroke();
  }
  const foliageCluster = new THREE.CanvasTexture(fCanvas);
  foliageCluster.colorSpace = THREE.SRGBColorSpace;
  foliageCluster.anisotropy = 4;

  // 6. Lush Painterly Meadow Grass + Soft Alpine Wildflowers (256x256)
  const tCanvas = document.createElement('canvas');
  tCanvas.width = tCanvas.height = 256;
  const tctx = tCanvas.getContext('2d')!;
  const tr = makeRng(99311);

  for (let i = 0; i < 82; i++) {
    const bx = 22 + tr() * 212;
    const h = 88 + tr() * 150;
    const bend = (tr() - 0.5) * 95;
    const shade = 0.72 + tr() * 0.35;
    const grad = tctx.createLinearGradient(bx, 256, bx + bend, 256 - h);
    grad.addColorStop(0, `rgb(${Math.floor(105 * shade)},${Math.floor(135 * shade)},${Math.floor(110 * shade)})`);
    grad.addColorStop(0.55, `rgb(${Math.floor(165 * shade)},${Math.floor(205 * shade)},${Math.floor(132 * shade)})`);
    grad.addColorStop(1, `rgb(${Math.floor(225 * shade)},${Math.floor(245 * shade)},${Math.floor(155 * shade)})`);
    tctx.strokeStyle = grad;
    tctx.lineWidth = 4.2 + tr() * 4.5;
    tctx.lineCap = 'round';
    tctx.beginPath();
    tctx.moveTo(bx, 256);
    tctx.quadraticCurveTo(bx + bend * 0.45, 256 - h * 0.58, bx + bend, 256 - h);
    tctx.stroke();

    // Soft cream, buttercup & lavender-blue alpine flowers at tips
    if (i % 10 === 0) {
      const pick = tr();
      tctx.fillStyle = pick < 0.55 ? '#fffdf0' : pick < 0.82 ? '#ffe57a' : '#cde0ff';
      tctx.beginPath();
      tctx.arc(bx + bend, 256 - h, 4.2 + tr() * 2.5, 0, Math.PI * 2);
      tctx.fill();
    }
  }
  const grassTuft = new THREE.CanvasTexture(tCanvas);
  grassTuft.colorSpace = THREE.SRGBColorSpace;
  grassTuft.anisotropy = 4;

  cached = { gravel, grass, cliffRock, bark, foliageCluster, grassTuft };
  return cached;
}
