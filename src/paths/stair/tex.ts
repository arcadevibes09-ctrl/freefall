import * as THREE from 'three';
import { Rng } from '../../core/rng';

export type TexKind = 'plaster' | 'brick' | 'concrete' | 'panel' | 'carpet' | 'woodStep' | 'construction' | 'subwayTile';
export type RGB = [number, number, number];
export interface TexSpec { kind: TexKind; base: RGB; }

const S = 512;
const cl = (v: number) => Math.max(0, Math.min(255, v)) | 0;
const css = (c: RGB, k = 1, a = 1) => `rgba(${cl(c[0] * k)},${cl(c[1] * k)},${cl(c[2] * k)},${a})`;
type Ctx = CanvasRenderingContext2D;

function grain(ctx: Ctx, amt: number) {
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
}

function drips(ctx: Ctx, rng: Rng, n: number, col: string) {
  for (let i = 0; i < n; i++) {
    const x = rng.range(0, S), y = rng.range(0, S * 0.45), h = rng.range(80, 310);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, rng.range(3, 14), Math.min(h, S - y));
  }
}

/** Peeled outer-coat craters exposing rough dark masonry/aggregate underneath + ragged shadow lip. */
function peeledLayers(ctx: Ctx, rng: Rng, count: number, underCol: string) {
  for (let i = 0; i < count; i++) {
    const cx = rng.range(24, S - 24), cy = rng.range(24, S - 24);
    const rx = rng.range(18, 56), ry = rng.range(14, 46);
    const pts: [number, number][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * 6.283, jr = rng.range(0.68, 1.15);
      pts.push([cx + Math.cos(a) * rx * jr, cy + Math.sin(a) * ry * jr]);
    }
    ctx.save();
    ctx.beginPath(); pts.forEach(([x, y], j) => j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath();
    ctx.fillStyle = underCol; ctx.fill();
    ctx.clip();
    // Rough brick/aggregate courses inside the broken patch
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = cy - ry; y < cy + ry; y += 11) ctx.fillRect(cx - rx - 8, y, rx * 2 + 16, 1.8);
    for (let m = 0; m < 18; m++) {
      ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.22)' : 'rgba(210,195,175,0.12)';
      ctx.fillRect(cx + rng.range(-rx, rx), cy + rng.range(-ry, ry), rng.range(5, 14), rng.range(3, 8));
    }
    ctx.restore();
    // Crisp dark peel shadow + pale chipped outer paint lip
    ctx.beginPath(); pts.forEach(([x, y], j) => j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath();
    ctx.strokeStyle = 'rgba(8,6,5,0.62)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = 'rgba(235,230,220,0.16)'; ctx.lineWidth = 1; ctx.stroke();
  }
}

/** Floor moisture tide line, scuff marks & faint human chalk tallies/scratches. */
function humanWear(ctx: Ctx, rng: Rng) {
  const damp = ctx.createLinearGradient(0, S * 0.72, 0, S);
  damp.addColorStop(0, 'rgba(8,10,9,0)'); damp.addColorStop(1, 'rgba(6,8,7,0.52)');
  ctx.fillStyle = damp; ctx.fillRect(0, S * 0.72, S, S * 0.28);

  // Scratched hairline cracks
  ctx.strokeStyle = 'rgba(10,8,6,0.44)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < 8; i++) {
    let x = rng.range(16, S - 16), y = rng.range(0, S * 0.7);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 10; k++) { x += rng.range(-10, 10); y += rng.range(8, 22); ctx.lineTo(x, y); }
    ctx.stroke();
  }

  // Faint human chalk tally marks & hand scuffs
  if (rng.chance(0.85)) {
    const tx = rng.range(60, S - 120), ty = rng.range(160, 320);
    ctx.strokeStyle = 'rgba(215,212,198,0.22)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      ctx.beginPath(); ctx.moveTo(tx + k * 7, ty); ctx.lineTo(tx + k * 7 + rng.range(-1.5, 1.5), ty + 20); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(tx - 3, ty + 16); ctx.lineTo(tx + 26, ty + 3); ctx.stroke();
  }
}

export function makeStairTex(spec: TexSpec, rng: Rng): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d')!, b = spec.base;

  if (spec.kind === 'construction') {
    ctx.fillStyle = css(b); ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = css(b, rng.range(0.86, 1.10)); ctx.fillRect(0, i * 64, S, 62);
      ctx.fillStyle = 'rgba(12,10,8,0.44)'; ctx.fillRect(0, (i + 1) * 64 - 2.5, S, 2.5);
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(0, i * 64, S, 1.5);
    }
    peeledLayers(ctx, rng, 5, 'rgb(44,42,38)');
    drips(ctx, rng, 18, 'rgba(72,34,16,0.22)');
    drips(ctx, rng, 12, 'rgba(10,14,13,0.24)');
    ctx.fillStyle = 'rgba(10,8,6,0.62)';
    for (let r = 0; r < 4; r++) for (let col = 0; col < 4; col++) {
      ctx.beginPath(); ctx.arc((col + 0.5) * 128, (r + 0.5) * 128, 4.5, 0, 6.283); ctx.fill();
    }
    humanWear(ctx, rng); grain(ctx, 22);
  } else if (spec.kind === 'subwayTile') {
    ctx.fillStyle = 'rgb(24,29,28)'; ctx.fillRect(0, 0, S, S);
    const bh = S / 12, bw = S / 6;
    for (let r = 0; r < 12; r++) for (let col = -1; col <= 6; col++) {
      if (rng.chance(0.08)) continue; // Missing/smashed tiles exposing dark mortar bed
      ctx.fillStyle = css(b, rng.range(0.80, 1.12));
      ctx.fillRect(col * bw + (r % 2) * bw * 0.5 + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(col * bw + (r % 2) * bw * 0.5 + 2, r * bh + 2, bw - 4, 2);
    }
    peeledLayers(ctx, rng, 3, 'rgb(30,36,34)');
    drips(ctx, rng, 18, 'rgba(8,16,14,0.28)');
    humanWear(ctx, rng); grain(ctx, 16);
  } else if (spec.kind === 'plaster') {
    ctx.fillStyle = css(b); ctx.fillRect(0, 0, S, S);
    peeledLayers(ctx, rng, 7, 'rgb(66,46,38)');
    drips(ctx, rng, 14, 'rgba(34,24,14,0.18)');
    humanWear(ctx, rng); grain(ctx, 18);
  } else if (spec.kind === 'brick') {
    ctx.fillStyle = 'rgb(44,40,36)'; ctx.fillRect(0, 0, S, S);
    for (let r = 0; r < 8; r++) for (let col = -1; col < 5; col++) {
      const k = rng.range(0.76, 1.16);
      ctx.fillStyle = css([b[0] * k, b[1] * k * rng.range(0.9, 1.05), b[2] * k]);
      ctx.fillRect(col * 128 + (r % 2) * 64 + 3, r * 64 + 3, 122, 58);
    }
    peeledLayers(ctx, rng, 4, 'rgb(36,30,28)');
    drips(ctx, rng, 12, 'rgba(12,10,8,0.22)');
    humanWear(ctx, rng); grain(ctx, 24);
  } else if (spec.kind === 'woodStep') {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = css(b, rng.range(0.84, 1.12)); ctx.fillRect(0, i * 128, S, 128);
      for (let j = 0; j < 44; j++) {
        ctx.strokeStyle = `rgba(14,8,4,${rng.range(0.05, 0.14)})`; ctx.lineWidth = rng.range(0.6, 1.8);
        const y = i * 128 + rng.range(3, 125);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + rng.range(-3, 3)); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.52)'; ctx.fillRect(0, i * 128, S, 3);
    }
    grain(ctx, 14);
  } else if (spec.kind === 'carpet') {
    ctx.fillStyle = css(b); ctx.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 6) { ctx.fillStyle = x % 12 === 0 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.03)'; ctx.fillRect(x, 0, 3, S); }
    grain(ctx, 30);
  } else {
    ctx.fillStyle = css(b); ctx.fillRect(0, 0, S, S);
    peeledLayers(ctx, rng, 4, 'rgb(40,44,44)');
    ctx.strokeStyle = 'rgba(0,0,0,0.34)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(S, 1); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2);
    ctx.moveTo(1, 0); ctx.lineTo(1, S); ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S); ctx.stroke();
    humanWear(ctx, rng); grain(ctx, 20);
  }

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
