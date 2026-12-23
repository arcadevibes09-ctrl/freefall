import * as THREE from 'three';
import { Rng } from '../core/rng';

export function blotchTex(seed: number, bg: string, dk: string, streaks = false, sz = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = sz;
  const ctx = c.getContext('2d')!, rng = new Rng(seed);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, sz, sz);
  for (let i = 0; i < 80; i++) {
    const x = rng.range(0, sz), y = rng.range(0, sz), r = rng.range(sz * 0.04, sz * 0.18);
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, dk); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (streaks) {
    ctx.strokeStyle = 'rgba(10,5,4,0.42)';
    for (let i = 0; i < 24; i++) {
      ctx.lineWidth = rng.range(0.8, 2.2);
      const x = rng.range(0, sz);
      ctx.beginPath(); ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + rng.range(-8, 8), sz * 0.35, x + rng.range(-8, 8), sz * 0.7, x + rng.range(-4, 4), sz);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let _wet: THREE.CanvasTexture | null = null;
/** Shared organic brushstroke & puddle mask (used by both Street and Stair). */
export function wetPatchTex(): THREE.CanvasTexture {
  if (_wet) return _wet;
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d')!, rng = new Rng(62200);
  ctx.fillStyle = 'rgb(128,128,116)'; ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 185; i++) {
    const x = rng.range(0, s), y = rng.range(0, s), rx = rng.range(18, 56), ry = rng.range(8, 24);
    const ang = rng.range(-0.5, 0.5) + (rng.chance(0.25) ? Math.PI * 0.5 : 0);
    const rv = rng.int(84, 176), gv = rng.int(78, 182), bv = rng.chance(0.45) ? rng.int(165, 248) : rng.int(34, 110);
    const a = rng.range(0.08, 0.18);
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      const px = x + ox, py = y + oy;
      if (px < -rx || px > s + rx || py < -rx || py > s + rx) continue;
      ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      g.addColorStop(0, `rgba(${rv},${gv},${bv},${a})`);
      g.addColorStop(0.6, `rgba(${rv},${gv},${bv},${a * 0.5})`);
      g.addColorStop(1, `rgba(${rv},${gv},${bv},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.283); ctx.fill(); ctx.restore();
    }
  }
  _wet = new THREE.CanvasTexture(c);
  _wet.wrapS = _wet.wrapT = THREE.RepeatWrapping;
  _wet.anisotropy = 2;
  return _wet;
}
