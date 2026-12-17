import * as THREE from 'three';
import { Rng } from '../core/rng';

export type TexKind = 'plaster' | 'brick' | 'concrete' | 'panel' | 'carpet' | 'woodStep' | 'construction' | 'subwayTile';
export type RGB = [number, number, number];
export interface TexSpec { kind: TexKind; base: RGB; }

const S = 512;
const cl = (v: number) => Math.max(0, Math.min(255, v)) | 0;
const css = (c: RGB, k = 1, a = 1) => `rgba(${cl(c[0] * k)},${cl(c[1] * k)},${cl(c[2] * k)},${a})`;

type Ctx = CanvasRenderingContext2D;

function grain(ctx: Ctx, amt: number) {
  const img = ctx.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function blob(ctx: Ctx, x: number, y: number, r: number, c0: string, c1: string) {
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    const cx = x + ox, cy = y + oy;
    if (cx + r < 0 || cx - r > S || cy + r < 0 || cy - r > S) continue;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, c0); g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
}

function blotches(ctx: Ctx, rng: Rng, n: number, rMin: number, rMax: number, a: number) {
  for (let i = 0; i < n; i++) {
    const dark = rng.chance(0.55);
    blob(ctx, rng.range(0, S), rng.range(0, S), rng.range(rMin, rMax),
      dark ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.7})`,
      dark ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0)');
  }
}

function plaster(ctx: Ctx, rng: Rng, base: RGB) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, S, S);
  blotches(ctx, rng, 120, 30, 110, 0.10);
  blotches(ctx, rng, 400, 3, 14, 0.12);
  for (let i = 0; i < 12; i++) {
    const x = rng.range(0, S), w = rng.range(10, 40), y = rng.range(0, S - 120), h = rng.range(120, 380);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(30,20,10,0.14)'); g.addColorStop(1, 'rgba(30,20,10,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, Math.min(h, S - y));
  }
  grain(ctx, 22);
}

function brick(ctx: Ctx, rng: Rng, base: RGB) {
  ctx.fillStyle = css([50, 46, 42]); ctx.fillRect(0, 0, S, S);
  const rows = 8, bh = S / rows, bw = S / 4, gap = 4;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * bw / 2;
    for (let c = -1; c < 5; c++) {
      const k = rng.range(0.75, 1.15);
      ctx.fillStyle = css([base[0] * k, base[1] * k * rng.range(0.9, 1.05), base[2] * k]);
      ctx.fillRect(c * bw + off + gap / 2, r * bh + gap / 2, bw - gap, bh - gap);
    }
  }
  blotches(ctx, rng, 120, 15, 60, 0.10);
  grain(ctx, 30);
}

function concrete(ctx: Ctx, rng: Rng, base: RGB) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, S, S);
  blotches(ctx, rng, 140, 25, 100, 0.10);
  blotches(ctx, rng, 300, 2, 8, 0.2);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(S, 1); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2);
  ctx.moveTo(1, 0); ctx.lineTo(1, S); ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  for (const x of [S / 4, S * 0.75]) for (const y of [S / 4, S * 0.75]) {
    ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
  }
  grain(ctx, 26);
}

/** Raw old construction site board-formed concrete with formwork planks, damp leaks & rust streaks. */
function construction(ctx: Ctx, rng: Rng, base: RGB) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, S, S);
  const boards = 8, bh = S / boards;
  for (let i = 0; i < boards; i++) {
    const k = rng.range(0.84, 1.12);
    ctx.fillStyle = css(base, k);
    ctx.fillRect(0, i * bh, S, bh - 2);
    ctx.fillStyle = 'rgba(12,10,8,0.42)';
    ctx.fillRect(0, (i + 1) * bh - 2, S, 2.5);
  }
  blotches(ctx, rng, 150, 22, 95, 0.14);
  // Rust & damp water seepage streaks
  for (let i = 0; i < 16; i++) {
    const x = rng.range(0, S), w = rng.range(6, 26), y = rng.range(0, S * 0.5), h = rng.range(100, 340);
    const rust = rng.chance(0.45);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, rust ? 'rgba(84,38,18,0.24)' : 'rgba(18,22,20,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, Math.min(h, S - y));
  }
  // Recessed rebar tie pits
  ctx.fillStyle = 'rgba(10,8,6,0.65)';
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.beginPath();
      ctx.arc((c + 0.5) * (S / 4), (r + 0.5) * (S / 4), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  grain(ctx, 32);
}

/** Grimy abandoned subway rectangular tiles with dark grout, missing/chipped tiles & grime drips. */
function subwayTile(ctx: Ctx, rng: Rng, base: RGB) {
  ctx.fillStyle = 'rgba(22,26,25,1)';
  ctx.fillRect(0, 0, S, S);
  const rows = 12, cols = 6;
  const bh = S / rows, bw = S / cols, gap = 3;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let c = -1; c <= cols; c++) {
      if (rng.chance(0.05)) continue; // occasional missing/broken tile showing dark mortar
      const k = rng.range(0.76, 1.12);
      ctx.fillStyle = css([base[0] * k, base[1] * k, base[2] * k]);
      ctx.fillRect(c * bw + off + gap * 0.5, r * bh + gap * 0.5, bw - gap, bh - gap);
    }
  }
  blotches(ctx, rng, 130, 18, 85, 0.16);
  for (let i = 0; i < 18; i++) {
    const x = rng.range(0, S), w = rng.range(8, 30), y = rng.range(0, S * 0.4), h = rng.range(120, 360);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(12,20,16,0.34)');
    g.addColorStop(1, 'rgba(12,20,16,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, Math.min(h, S - y));
  }
  grain(ctx, 20);
}

function panel(ctx: Ctx, rng: Rng, base: RGB) {
  const w = 64;
  for (let i = 0; i < S / w; i++) {
    const k = rng.range(0.8, 1.15);
    ctx.fillStyle = css(base, k); ctx.fillRect(i * w, 0, w, S);
    for (let j = 0; j < 40; j++) {
      ctx.strokeStyle = `rgba(0,0,0,${rng.range(0.04, 0.12)})`; ctx.lineWidth = rng.range(0.5, 1.5);
      const x = i * w + rng.range(2, w - 2);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + rng.range(-3, 3), S); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(i * w, 0, 3, S);
  }
  blotches(ctx, rng, 60, 30, 90, 0.08);
  grain(ctx, 14);
}

function carpet(ctx: Ctx, rng: Rng, base: RGB) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, S, S);
  blotches(ctx, rng, 90, 20, 80, 0.12);
  grain(ctx, 48);
}

function woodStep(ctx: Ctx, rng: Rng, base: RGB) {
  const h = 128;
  for (let i = 0; i < S / h; i++) {
    ctx.fillStyle = css(base, rng.range(0.8, 1.15)); ctx.fillRect(0, i * h, S, h);
    for (let j = 0; j < 50; j++) {
      ctx.strokeStyle = `rgba(0,0,0,${rng.range(0.04, 0.14)})`; ctx.lineWidth = rng.range(0.5, 1.8);
      const y = i * h + rng.range(3, h - 3);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + rng.range(-4, 4)); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0, i * h, S, 3);
  }
  blotches(ctx, rng, 80, 20, 70, 0.12);
  grain(ctx, 14);
}

export function makeTexture(spec: TexSpec, rng: Rng): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  switch (spec.kind) {
    case 'plaster': plaster(ctx, rng, spec.base); break;
    case 'brick': brick(ctx, rng, spec.base); break;
    case 'concrete': concrete(ctx, rng, spec.base); break;
    case 'construction': construction(ctx, rng, spec.base); break;
    case 'subwayTile': subwayTile(ctx, rng, spec.base); break;
    case 'panel': panel(ctx, rng, spec.base); break;
    case 'carpet': carpet(ctx, rng, spec.base); break;
    case 'woodStep': woodStep(ctx, rng, spec.base); break;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Seamless 256x256 organic damp-puddle & surface-wear map (ported from Street Runner v2):
 * R = subtle mottled wear, G = warm/cool grime mix, B = broken thin water-film mask for stair treads.
 */
let _wetTex: THREE.CanvasTexture | null = null;
export function getWetPatchTex(): THREE.CanvasTexture {
  if (_wetTex) return _wetTex;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(62200);

  ctx.fillStyle = 'rgb(128,128,112)';
  ctx.fillRect(0, 0, s, s);

  for (let i = 0; i < 180; i++) {
    const x = rng.range(0, s), y = rng.range(0, s);
    const rx = rng.range(18, 56), ry = rng.range(8, 24);
    const ang = rng.range(-0.5, 0.5) + (rng.chance(0.25) ? Math.PI * 0.5 : 0);
    const rv = rng.int(86, 174);
    const gv = rng.int(84, 172);
    const bv = rng.chance(0.45) ? rng.int(165, 248) : rng.int(34, 110);
    const a = rng.range(0.08, 0.18);

    for (const ox of [-s, 0, s]) {
      for (const oy of [-s, 0, s]) {
        const px = x + ox, py = y + oy;
        if (px < -rx || px > s + rx || py < -rx || py > s + rx) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
        g.addColorStop(0, `rgba(${rv},${gv},${bv},${a})`);
        g.addColorStop(0.6, `rgba(${rv},${gv},${bv},${a * 0.5})`);
        g.addColorStop(1, `rgba(${rv},${gv},${bv},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _wetTex = new THREE.CanvasTexture(c);
  _wetTex.wrapS = _wetTex.wrapT = THREE.RepeatWrapping;
  _wetTex.anisotropy = 2;
  return _wetTex;
}
