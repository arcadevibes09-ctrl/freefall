import { log } from './log';
import { landslide } from './landslide';
import { arch } from './arch';
import { hangTree } from './hangTree';
export { buildPost } from './post';
export { buildGrass } from './grass';
export type { WildProp } from './types';

export const WILD_PROPS = { log, landslide, arch, hangTree } as const;
export type WildPropId = keyof typeof WILD_PROPS;
