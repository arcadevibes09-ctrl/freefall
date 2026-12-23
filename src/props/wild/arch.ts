import { merge, xform } from '../../gfx/geo';
import { rockPrism } from '../rocks/prism';
import type { WildProp } from './types';

export const arch: WildProp = {
  id: 'arch', act: 'slide', r: 1.15, h: 1.45, liftY: 0.14, mat: 'rock',
  geo: () => merge([
    xform(rockPrism(801, 0.82, 3.65, 0.88, 6, 4), -2.25, -1.20,  0.00,  0.02,  0.2, -0.06, 1, 1, 1, true),
    xform(rockPrism(802, 0.82, 3.65, 0.88, 6, 4),  2.25, -1.20,  0.00, -0.02, -0.3,  0.06, 1, 1, 1, true),
    xform(rockPrism(803, 2.55, 0.68, 0.55, 6, 3),  0.00,  1.48,  0.00,  0.00,  0.0,  0.00, 1, 1, 1, true),
    xform(rockPrism(804, 1.15, 0.52, 0.48, 5, 2), -1.15,  1.58,  0.04,  0.00,  0.3,  0.06, 1, 1, 1, true),
    xform(rockPrism(805, 1.15, 0.52, 0.48, 5, 2),  1.15,  1.58, -0.04,  0.00, -0.3, -0.06, 1, 1, 1, true),
  ], true),
};
