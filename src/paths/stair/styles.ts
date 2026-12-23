import { WALL_PROPS, type PropSpec } from '../../props/stair';
import type { TexSpec } from './tex';

export interface StyleDef { id: string; label: string; wall: TexSpec; ceil: TexSpec; step: TexSpec; fog: number; light: number; propMax: number; props: PropSpec[]; }
const P = WALL_PROPS;
export const STYLES: StyleDef[] = [
  { id: 'construction', label: 'OLD SITE', wall: { kind: 'construction', base: [108, 106, 98] }, ceil: { kind: 'construction', base: [42, 44, 42] }, step: { kind: 'concrete', base: [88, 90, 86] }, fog: 0x040505, light: 0xe6c896, propMax: 4, props: [P.pipe, P.crack, P.stain, P.vent, P.sw, P.spall, P.flyer, P.fuse] },
  { id: 'subway', label: 'DEAD SUBWAY', wall: { kind: 'subwayTile', base: [98, 116, 110] }, ceil: { kind: 'concrete', base: [36, 44, 44] }, step: { kind: 'concrete', base: [76, 84, 86] }, fog: 0x020506, light: 0x9ce2d2, propMax: 4, props: [P.pipe, P.vent, P.stain, P.crack, P.sw, P.spall, P.flyer, P.fuse] },
  { id: 'concrete', label: 'COLD SLAB', wall: { kind: 'concrete', base: [120, 128, 124] }, ceil: { kind: 'concrete', base: [46, 52, 50] }, step: { kind: 'concrete', base: [92, 98, 94] }, fog: 0x020405, light: 0xbfffe8, propMax: 4, props: [P.pipe, P.vent, P.stain, P.crack, P.sw, P.spall, P.flyer, P.fuse] },
  { id: 'plaster', label: 'OLD PLASTER', wall: { kind: 'plaster', base: [158, 144, 118] }, ceil: { kind: 'plaster', base: [56, 50, 44] }, step: { kind: 'woodStep', base: [102, 70, 44] }, fog: 0x050402, light: 0xffd9a0, propMax: 4, props: [P.frame, P.sw, P.stain, P.crack, P.pipe, P.shelf, P.clock, P.spall, P.flyer] },
  { id: 'brick', label: 'DARK BRICK', wall: { kind: 'brick', base: [126, 66, 46] }, ceil: { kind: 'plaster', base: [46, 40, 38] }, step: { kind: 'carpet', base: [78, 56, 44] }, fog: 0x050202, light: 0xffc27a, propMax: 4, props: [P.frame, P.sw, P.shelf, P.clock, P.stain, P.pipe, P.spall, P.flyer, P.fuse] },
  { id: 'asylum', label: 'DARK ASYLUM', wall: { kind: 'plaster', base: [42, 70, 76] }, ceil: { kind: 'concrete', base: [26, 36, 38] }, step: { kind: 'concrete', base: [40, 48, 48] }, fog: 0x020608, light: 0x9ef5e4, propMax: 4, props: [P.pipe, P.vent, P.crack, P.stain, P.sw, P.spall, P.flyer, P.fuse] },
];
export const styleById = (id: string) => STYLES.find(s => s.id === id);
