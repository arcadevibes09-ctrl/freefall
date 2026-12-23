import { cedar } from './cedar';
import { pine } from './pine';
import { dead } from './dead';

export const TREES = { cedar, pine, dead } as const;
export type TreeId = keyof typeof TREES;
export type { TreeSpec } from './types';
