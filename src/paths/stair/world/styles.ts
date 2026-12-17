import { PROPS, PropSpec } from './props';
import { TexSpec } from './textures';

export interface StyleDef {
  id: string;
  label: string;
  wall: TexSpec;
  ceil: TexSpec;
  step: TexSpec;
  fog: number;
  light: number;
  propMax: number;
  props: PropSpec[];
}

const P = PROPS;

export const STYLES: StyleDef[] = [
  {
    id: 'construction', label: 'Old Construction',
    wall: { kind: 'construction', base: [122, 120, 112] },
    ceil: { kind: 'construction', base: [92, 94, 90] },
    step: { kind: 'concrete', base: [96, 98, 94] },
    fog: 0x050606, light: 0xe6c896, propMax: 2,
    props: [P.pipe, P.crack, P.stain, P.vent, P.sw],
  },
  {
    id: 'subway', label: 'Abandoned Subway',
    wall: { kind: 'subwayTile', base: [116, 134, 128] },
    ceil: { kind: 'concrete', base: [78, 88, 86] },
    step: { kind: 'concrete', base: [82, 90, 92] },
    fog: 0x030708, light: 0x9ce2d2, propMax: 2,
    props: [P.pipe, P.vent, P.stain, P.crack, P.sw],
  },
  {
    id: 'concrete', label: 'Cold Concrete',
    wall: { kind: 'concrete', base: [142, 152, 146] },
    ceil: { kind: 'concrete', base: [114, 122, 118] },
    step: { kind: 'concrete', base: [104, 110, 106] },
    fog: 0x020606, light: 0xbfffe8, propMax: 2,
    props: [P.pipe, P.vent, P.stain, P.crack, P.sw],
  },
  {
    id: 'plaster', label: 'Old Plaster',
    wall: { kind: 'plaster', base: [188, 172, 142] },
    ceil: { kind: 'plaster', base: [158, 148, 130] },
    step: { kind: 'woodStep', base: [112, 78, 48] },
    fog: 0x070503, light: 0xffd9a0, propMax: 2,
    props: [P.frame, P.sw, P.stain, P.crack, P.pipe, P.shelf, P.clock],
  },
  {
    id: 'brick', label: 'Dark Brick',
    wall: { kind: 'brick', base: [142, 76, 54] },
    ceil: { kind: 'plaster', base: [122, 112, 100] },
    step: { kind: 'carpet', base: [84, 62, 48] },
    fog: 0x070302, light: 0xffc27a, propMax: 2,
    props: [P.frame, P.sw, P.shelf, P.clock, P.stain, P.pipe],
  },
  {
    id: 'asylum', label: 'Dark Asylum',
    wall: { kind: 'plaster', base: [45, 74, 80] },
    ceil: { kind: 'concrete', base: [158, 166, 166] },
    step: { kind: 'concrete', base: [34, 40, 40] },
    fog: 0x030a0d, light: 0xa8ffea, propMax: 3,
    props: [P.pipe, P.vent, P.crack, P.stain, P.sw],
  },
];

export const styleById = (id: string) => STYLES.find(s => s.id === id);
