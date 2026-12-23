import { topBest } from '../core/run';
import type { PathCard } from '../core/types';

// Set unlockDist: 0 on any card to test locked biomes immediately.
export const ALL_PATHS: PathCard[] = [
  { id: 'wild-alpine',        family: 'wild',   variant: 'alpine',       biomeIdx: 0, title: 'SUMMER ALPS',  subtitle: 'MOUNTAIN DESCENT',     accent: '#6ec498', unlockDist: 0 },
  { id: 'wild-golden',        family: 'wild',   variant: 'golden',       biomeIdx: 1, title: 'SHINKAI DUSK', subtitle: 'GOLDEN RIDGE RUN',     accent: '#f0b878', unlockDist: 150 },
  { id: 'wild-snow',          family: 'wild',   variant: 'snow',         biomeIdx: 2, title: 'MISTY CEDAR',  subtitle: 'FROST TRAIL DROP',     accent: '#a8d0ea', unlockDist: 250 },
  { id: 'street-twilight',    family: 'street', variant: 'twilight',                  title: 'NIGHT CITY',   subtitle: 'ROOFTOP PARKOUR',      accent: '#82b4dc', unlockDist: 350 },
  { id: 'stair-construction', family: 'stair',  variant: 'construction',              title: 'OLD SITE',     subtitle: 'RAW CONCRETE SHAFT',   accent: '#d8be8e', unlockDist: 450 },
  { id: 'stair-subway',       family: 'stair',  variant: 'subway',                    title: 'DEAD SUBWAY',  subtitle: 'TILED UNDERPASS',      accent: '#8cd4c4', unlockDist: 600 },
  { id: 'stair-concrete',     family: 'stair',  variant: 'concrete',                  title: 'COLD SLAB',    subtitle: 'BRUTALIST STAIRWELL',  accent: '#b4e4d2', unlockDist: 750 },
  { id: 'stair-plaster',      family: 'stair',  variant: 'plaster',                   title: 'OLD PLASTER',  subtitle: 'CREAKING WOOD STEPS',  accent: '#e8c488', unlockDist: 900 },
  { id: 'stair-brick',        family: 'stair',  variant: 'brick',                     title: 'DARK BRICK',   subtitle: 'CARPETED ABYSS',       accent: '#df8c62', unlockDist: 1050 },
  { id: 'stair-asylum',       family: 'stair',  variant: 'asylum',                    title: 'DARK ASYLUM',  subtitle: 'NOTHING ON YOUR SIDE', accent: '#78d8c8', unlockDist: 1200 },
];

export const isUnlocked = (c: PathCard) => c.unlockDist <= 0 || topBest() >= c.unlockDist;
