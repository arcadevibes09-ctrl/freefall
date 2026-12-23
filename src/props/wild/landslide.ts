import { Rng } from '../../core/rng';
import { merge, xform } from '../../gfx/geo';
import { rockPrism } from '../rocks/prism';
import type { WildProp } from './types';

export const landslide: WildProp = {
  id: 'landslide', act: 'jump', r: 1.12, h: 0.46, liftY: -0.04, mat: 'landslide',
  geo: () => {
    const rng = new Rng(51903);
    const parts = [
      xform(rockPrism(711, 2.0, 0.52, 0.85, 7, 3),  0.0, -0.14,  0.00,  0.06,  0.08,  0.02, 1, 1, 1, true),
      xform(rockPrism(712, 1.3, 0.48, 0.72, 6, 3), -1.1, -0.12,  0.15,  0.04,  0.60, -0.05, 1, 1, 1, true),
      xform(rockPrism(713, 1.3, 0.50, 0.75, 6, 3),  1.1, -0.12, -0.12, -0.05, -0.50,  0.06, 1, 1, 1, true),
    ];
    for (let i = 0; i < 10; i++) {
      const sx = rng.range(0.24, 0.58), sy = rng.range(0.22, 0.48);
      parts.push(xform(
        rockPrism(720 + i, sx, sy, sx * 0.9, 5, 2),
        rng.range(-1.7, 1.7), -0.06, rng.range(-1.15, 0.75),
        rng.range(-0.2, 0.2), rng.range(0, Math.PI), rng.range(-0.2, 0.2),
        1, 1, 1, true,
      ));
    }
    return merge(parts, true);
  },
};
