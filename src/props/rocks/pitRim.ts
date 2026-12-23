import { Rng } from '../../core/rng';
import { merge, xform } from '../../gfx/geo';
import { rockPrism } from './prism';

export function buildPitRim() {
  const rng = new Rng(44921);
  const parts = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rng.range(-0.11, 0.11);
    const r = rng.range(0.97, 1.07);
    parts.push(xform(
      rockPrism(950 + i, rng.range(0.30, 0.52), rng.range(0.18, 0.32), rng.range(0.24, 0.42), 6, 2),
      Math.cos(a) * r, -0.08, Math.sin(a) * r,
      rng.range(-0.09, 0.09), -a + rng.range(0, 0.5), rng.range(-0.09, 0.09),
      1, 1, 1, true,
    ));
  }
  return merge(parts, true);
}
