import { merge, xform } from '../../gfx/geo';
import { rockPrism } from './prism';

export const buildCrag = (seed: number) => merge([
  xform(rockPrism(seed + 1, 3.6, 5.4, 3.2, 7, 4),  0.0, -2.2,  0.0,  0.04,  0.2, -0.04, 1, 1, 1, true),
  xform(rockPrism(seed + 2, 2.5, 3.8, 2.4, 6, 3),  2.3, -2.2,  1.0, -0.04,  1.1,  0.08, 1, 1, 1, true),
  xform(rockPrism(seed + 3, 2.2, 3.4, 2.1, 6, 3), -2.0, -2.2, -0.9,  0.05, -0.9, -0.06, 1, 1, 1, true),
], true);
