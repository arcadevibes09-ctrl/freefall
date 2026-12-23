import { merge, xform } from '../../gfx/geo';
import { rockPrism } from './prism';

export const buildBoulder = (seed: number) => merge([
  xform(rockPrism(seed,     0.95, 1.35, 1.05, 6, 3),  0.00, -0.40,  0.00,  0.08,  0.3, -0.08, 1, 1, 1, true),
  xform(rockPrism(seed + 5, 0.58, 0.72, 0.62, 5, 2),  0.68, -0.35,  0.35, -0.10,  1.4,  0.16, 1, 1, 1, true),
  xform(rockPrism(seed + 9, 0.48, 0.58, 0.52, 5, 2), -0.56, -0.35, -0.28,  0.12, -0.8, -0.12, 1, 1, 1, true),
], true);
