import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { clamp } from '../../core/math';

export interface WildTex {
  gravel: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  cliff: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  leaf: THREE.CanvasTexture;
  tuft: THREE.CanvasTexture;
}

let cached: WildTex | null = null;

function mkCanvas(sz: number, draw: (ctx: CanvasRenderingContext2D, r: Rng) => void, seed: number, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  draw(c.getContext('2d')!, new Rng(seed));
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function getWildTex(): WildTex {
  if (cached) return cached;

  const gravel = mkCanvas(512, (ctx, r) => {
    ctx.fillStyle = '#ddd6ca'; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 320; i++) {
      const v = r.int(194, 244);
      ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.22)`;
      ctx.beginPath(); ctx.arc(r.range(0, 512), r.range(0, 512), r.range(10, 44), 0, 6.283); ctx.fill();
    }
    for (let i = 0; i < 1500; i++) {
      const v = r.next() > 0.34 ? r.int(222, 254) : r.int(138, 190);
      ctx.fillStyle = `rgba(${v},${v - 3},${v - 9},${r.range(0.26, 0.62)})`;
      ctx.beginPath(); ctx.ellipse(r.range(0, 512), r.range(0, 512), r.range(2, 9), r.range(1.6, 6.8), r.range(0, 3.14), 0, 6.283); ctx.fill();
    }
  }, 104729);

  const grass = mkCanvas(512, (ctx, r) => {
    ctx.fillStyle = '#ced4bc'; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 340; i++) {
      const x = r.range(0, 512), y = r.range(0, 512), rad = r.range(14, 58), v = r.int(170, 242);
      const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
      g.addColorStop(0, `rgba(${v - 6},${v + 8},${v - 16},0.24)`);
      g.addColorStop(1, `rgba(${v - 6},${v + 8},${v - 16},0)`);
      ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 1700; i++) {
      const x = r.range(0, 512), y = r.range(0, 512), len = r.range(6, 20), a = -0.6 + r.range(-0.4, 0.4), v = r.int(168, 250);
      ctx.strokeStyle = `rgba(${v - 4},${v + 10},${v - 20},${r.range(0.18, 0.42)})`;
      ctx.lineWidth = r.range(1.2, 3); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    }
  }, 33107);

  const cliff = mkCanvas(512, (ctx, r) => {
    ctx.fillStyle = '#d4d6da'; ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 9) {
      const v = r.int(175, 243);
      ctx.fillStyle = `rgba(${v},${v},${v + 5},0.32)`;
      ctx.fillRect(0, y, 512, r.range(6, 20));
    }
    for (let i = 0; i < 95; i++) {
      let cy = r.range(0, 512);
      ctx.strokeStyle = r.next() > 0.36 ? `rgba(54,62,78,${r.range(0.26, 0.58)})` : `rgba(248,248,244,${r.range(0.26, 0.5)})`;
      ctx.lineWidth = r.range(1, 3.4);
      ctx.beginPath(); ctx.moveTo(0, cy);
      for (let x = 32; x <= 512; x += 32) { cy += r.range(-3.5, 3.5); ctx.lineTo(x, cy); }
      ctx.stroke();
    }
  }, 88123);

  const bark = mkCanvas(128, (ctx, r) => {
    ctx.fillStyle = '#806b5c'; ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 65; i++) {
      const x = r.range(0, 128);
      ctx.strokeStyle = r.next() > 0.45 ? 'rgba(38,28,26,0.42)' : 'rgba(205,192,180,0.22)';
      ctx.lineWidth = r.range(1.2, 3.8);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + r.range(-2.5, 2.5), 128); ctx.stroke();
    }
  }, 4419);
  bark.repeat.set(1, 5);

  const leaf = mkCanvas(256, (ctx, r) => {
    for (let i = 0; i < 190; i++) {
      const a = r.range(0, 6.283), d = Math.pow(r.next(), 0.62) * 86;
      const cx = 128 + Math.cos(a) * d, cy = 128 + Math.sin(a) * d * 0.92;
      const v = clamp(Math.floor(185 + ((128 - cy) / 128) * 46 + r.range(-22, 22)), 118, 252);
      ctx.fillStyle = `rgb(${Math.floor(v * 0.94)},${v},${Math.floor(v * 0.9)})`;
      ctx.beginPath(); ctx.ellipse(cx, cy, r.range(14, 36), r.range(8, 22), a + r.range(-0.4, 0.4), 0, 6.283); ctx.fill();
    }
    for (let i = 0; i < 110; i++) {
      const a = r.range(0, 6.283), d = r.range(62, 106), len = r.range(10, 26), v = r.int(205, 253);
      const cx = 128 + Math.cos(a) * d, cy = 128 + Math.sin(a) * d * 0.92;
      ctx.strokeStyle = `rgb(${Math.floor(v * 0.95)},${v},${Math.floor(v * 0.88)})`;
      ctx.lineWidth = r.range(3.2, 6); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke();
    }
  }, 77213, false);

  const tuft = mkCanvas(256, (ctx, r) => {
    for (let i = 0; i < 82; i++) {
      const bx = r.range(22, 234), h = r.range(88, 238), bend = r.range(-48, 48), s = r.range(0.72, 1.07);
      const g = ctx.createLinearGradient(bx, 256, bx + bend, 256 - h);
      g.addColorStop(0, `rgb(${Math.floor(105 * s)},${Math.floor(135 * s)},${Math.floor(110 * s)})`);
      g.addColorStop(0.55, `rgb(${Math.floor(165 * s)},${Math.floor(205 * s)},${Math.floor(132 * s)})`);
      g.addColorStop(1, `rgb(${Math.floor(225 * s)},${Math.floor(245 * s)},${Math.floor(155 * s)})`);
      ctx.strokeStyle = g; ctx.lineWidth = r.range(4.2, 8.7); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, 256); ctx.quadraticCurveTo(bx + bend * 0.45, 256 - h * 0.58, bx + bend, 256 - h); ctx.stroke();
      if (i % 10 === 0) {
        const p = r.next();
        ctx.fillStyle = p < 0.55 ? '#fffdf0' : p < 0.82 ? '#ffe57a' : '#cde0ff';
        ctx.beginPath(); ctx.arc(bx + bend, 256 - h, r.range(4.2, 6.7), 0, 6.283); ctx.fill();
      }
    }
  }, 99311, false);

  cached = { gravel, grass, cliff, bark, leaf, tuft };
  return cached;
}
