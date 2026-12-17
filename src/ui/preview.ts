import type { PathCard } from '../paths/catalog';

/** Live Nothing-styled animated card preview tailored to Wild, Stair, or Street worlds. */
export function startPreview(cv: HTMLCanvasElement, card: PathCard): () => void {
  const ctx = cv.getContext('2d')!;
  const W = cv.width, H = cv.height;
  const vx = W * 0.5, vy = H * 0.46;
  const [r, g, b] = card.tint;
  let t = Math.random() * 12;
  let raf = 0;

  const col = (a: number, lum = 1) =>
    `rgba(${(r * lum) | 0},${(g * lum) | 0},${(b * lum) | 0},${Math.min(1, Math.max(0, a))})`;

  const drawStair = () => {
    const fl = 1 - 0.18 * Math.max(0, Math.sin(t * 31) * Math.sin(t * 11.5));
    const hw = W * 0.5, top = H * 0.05, bot = H * 0.98;
    ctx.strokeStyle = col(0.36, fl); ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [x, y] of [[0, top], [W, top], [0, bot], [W, bot]]) {
      ctx.moveTo(x, y); ctx.lineTo(vx, vy);
    }
    ctx.stroke();

    const N = 14, ph = (t * 1.15) % 1;
    for (let i = N; i >= 0; i--) {
      const k = (i + ph) / N;
      const z = k * k;
      const y = vy + (bot - vy) * z;
      const x = hw * z;
      ctx.strokeStyle = col(0.16 + z * 0.72, fl);
      ctx.lineWidth = 0.6 + z * 1.5;
      ctx.beginPath(); ctx.moveTo(vx - x, y); ctx.lineTo(vx + x, y); ctx.stroke();
      if (i % 4 === 0) {
        const ly = vy - (vy - top) * z;
        ctx.fillStyle = col(0.85 * z + 0.1, fl);
        ctx.fillRect(vx - 6 * z - 1, ly, 12 * z + 2, 2 + 1.8 * z);
      }
    }
    if (card.variant === 'asylum' || card.variant === 'brick') {
      const gz = 0.56, gh = H * 0.28 * gz + 5, gy = vy + (bot - vy) * gz;
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      ctx.strokeStyle = col(0.45, fl);
      ctx.beginPath(); ctx.ellipse(vx + 12, gy - gh * 0.5, gh * 0.16, gh * 0.5, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
  };

  const drawWild = () => {
    const hor = H * 0.44;
    // Layered mountain ridges
    for (let layer = 0; layer < 3; layer++) {
      const base = hor - 6 + layer * 10;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) {
        const p = x * 0.028 + layer * 2.1 + t * (0.08 + layer * 0.04);
        const peak = Math.sin(p) * (16 - layer * 3) + Math.cos(p * 2.2) * 7;
        ctx.lineTo(x, base - Math.abs(peak));
      }
      ctx.lineTo(W, H);
      ctx.fillStyle = `rgba(0,0,0,${0.45 + layer * 0.18})`;
      ctx.fill();
      ctx.strokeStyle = col(0.32 + layer * 0.18);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Winding downhill trail lines rushing toward viewer
    const ph = (t * 1.4) % 1;
    for (let i = 12; i >= 0; i--) {
      const k = (i + ph) / 12;
      const z = k * k;
      const y = hor + (H - hor) * z;
      const sway = Math.sin(k * 5.2 - t * 1.6) * 26 * z;
      const w = 8 + 46 * z;
      ctx.strokeStyle = col(0.18 + z * 0.72);
      ctx.lineWidth = 0.7 + z * 1.6;
      ctx.beginPath();
      ctx.moveTo(vx + sway - w, y);
      ctx.lineTo(vx + sway + w, y);
      ctx.stroke();
    }
    // Sun disc
    ctx.fillStyle = col(0.82);
    ctx.beginPath(); ctx.arc(W * 0.74, H * 0.22, 9, 0, Math.PI * 2); ctx.fill();
  };

  const drawStreet = () => {
    const hor = H * 0.48;
    // Moon + twilight skyline silhouettes
    ctx.strokeStyle = col(0.85); ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.22, 11, 0, Math.PI * 2); ctx.stroke();

    for (let i = 0; i < 11; i++) {
      const bw = 16 + ((i * 13) % 14);
      const bh = 28 + ((i * 29) % 44);
      const bx = i * 20 - 6;
      ctx.fillStyle = '#080a0f';
      ctx.fillRect(bx, hor - bh, bw, bh + 8);
      ctx.strokeStyle = col(0.28);
      ctx.strokeRect(bx, hor - bh, bw, bh);
    }
    // Rooftop / alley vanishing corridor
    ctx.strokeStyle = col(0.45); ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(vx - 18, hor);
    ctx.moveTo(W, H); ctx.lineTo(vx + 18, hor);
    ctx.stroke();

    const ph = (t * 1.35) % 1;
    for (let i = 10; i >= 0; i--) {
      const k = (i + ph) / 10;
      const z = k * k;
      const y = hor + (H - hor) * z;
      const span = 18 + (W * 0.5 - 18) * z;
      ctx.strokeStyle = col(0.18 + z * 0.72);
      ctx.lineWidth = 0.7 + z * 1.5;
      ctx.beginPath(); ctx.moveTo(vx - span, y); ctx.lineTo(vx + span, y); ctx.stroke();
    }
  };

  const draw = () => {
    t += 0.016;
    ctx.fillStyle = '#020203';
    ctx.fillRect(0, 0, W, H);

    if (card.family === 'wild') drawWild();
    else if (card.family === 'street') drawStreet();
    else drawStair();

    const v = ctx.createRadialGradient(vx, H * 0.5, W * 0.18, vx, H * 0.5, W * 0.76);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.88)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    raf = requestAnimationFrame(draw);
  };
  draw();
  return () => cancelAnimationFrame(raf);
}
