// src/world/Facade.ts — Readable architectural surface kit (warm interior windows & hooded lanterns).
import { Builder } from './Builder';
import { HS } from '../core/Textures';
import type { MatName } from '../core/Textures';

export interface FacadeOpts {
  floors?: number;
  cols?: number;
  lit?: number;
  balcony?: number;
  door?: boolean;
  parapet?: boolean;
}

const R = Math.random;

export function bandsX(
  b: Builder,
  face: number,
  side: -1 | 1,
  z0: number,
  z1: number,
  yBase: number,
  h: number,
  maxFloors = 2,
): void {
  const len = Math.abs(z1 - z0);
  if (len < 0.4) return;
  const floors = Math.min(maxFloors, Math.max(0, Math.floor((h - 3.2) / 2.8)));
  const out = -side;
  for (let f = 1; f <= floors; f++) {
    b.box('concreteD', face + out * 0.04, yBase + 3.0 + (f - 1) * 2.8, (z0 + z1) / 2, 0.14, 0.09, len);
  }
}

export function windowsX(
  b: Builder,
  face: number,
  side: -1 | 1,
  z0: number,
  z1: number,
  yBase: number,
  h: number,
  o: FacadeOpts = {},
): void {
  const len = Math.abs(z1 - z0);
  if (len < 1.2) return;
  const cols = o.cols ?? Math.max(1, Math.floor(len / 2.6));
  const maxF = Math.max(1, Math.floor((h - 2.6) / 2.8));
  const floors = o.floors ?? Math.min(2, maxF);
  const litP = o.lit ?? 0.2;
  const balP = o.balcony ?? 0.12;
  for (let f = 0; f < floors; f++) {
    const sill = yBase + 0.95 + f * 2.8;
    if (sill > yBase + h - 1.6) break;
    for (let c = 0; c < cols; c++) {
      const wz = z0 + (c + 0.5) * (len / cols);
      b.sideWindow(face, side, sill, wz, R() < litP, f > 0 && R() < balP, R() < 0.15);
    }
  }
  bandsX(b, face, side, z0, z1, yBase, h, floors);
}

/** Central/end-wall window grid: uses soft warm interior amber light instead of harsh white/cyan squares. */
/** Central/end-wall window grid: backing strictly behind glass + raised perimeter jambs (zero Z-fighting). */
export function windowsZ(
  b: Builder,
  faceZ: number,
  facingSign: -1 | 1,
  x0: number,
  x1: number,
  yBase: number,
  h: number,
  o: FacadeOpts = {},
): void {
  const len = Math.abs(x1 - x0);
  if (len < 1.2) return;
  const cols = o.cols ?? Math.max(1, Math.floor(len / 2.6));
  const maxF = Math.max(1, Math.floor((h - 2.6) / 2.8));
  const floors = o.floors ?? Math.min(2, maxF);
  const litP = o.lit ?? 0.24;
  for (let f = 0; f < floors; f++) {
    const sill = yBase + 0.95 + f * 2.8;
    if (sill > yBase + h - 1.6) break;
    const yc = sill + HS.windowH / 2;
    for (let c = 0; c < cols; c++) {
      const wx = x0 + (c + 0.5) * (len / cols);
      const isLit = R() < litP;
      const mat: MatName = isLit ? (R() < 0.82 ? 'warmWin' : 'windowGlow') : 'windowDark';
      // Backing spans [0 .. 0.05]; glass sits cleanly proud at [0.06 .. 0.085]
      b.box('metal', wx, yc, faceZ + facingSign * 0.025, HS.windowW + 0.08, HS.windowH + 0.08, 0.05);
      b.box(mat, wx, yc, faceZ + facingSign * 0.072, HS.windowW - 0.08, HS.windowH - 0.08, 0.025);
      for (const s of [-1, 1]) {
        b.box('concreteD', wx + s * (HS.windowW * 0.5 + 0.02), yc, faceZ + facingSign * 0.06, 0.07, HS.windowH + 0.08, 0.12);
      }
      b.box('concreteD', wx, sill + HS.windowH + 0.06, faceZ + facingSign * 0.07, HS.windowW + 0.2, 0.08, 0.16);
      b.box('concreteD', wx, sill - 0.05, faceZ + facingSign * 0.08, HS.windowW + 0.2, 0.1, 0.18);
      if (isLit) {
        b.light(wx, yc, faceZ + facingSign * 0.42, 0xffb666, 2.4, 0);
      }
    }
  }
  for (let f = 1; f <= floors; f++) {
    const ly = yBase + 3.0 + (f - 1) * 2.8;
    if (ly < yBase + h - 0.4) {
      b.box('concreteD', (x0 + x1) / 2, ly, faceZ + facingSign * 0.04, len, 0.09, 0.14);
    }
  }
}


export function doorX(
  b: Builder,
  face: number,
  side: -1 | 1,
  z: number,
  yBase: number,
  o: { indoor?: boolean; light?: boolean } = {},
): void {
  const out = -side;
  const indoor = o.indoor ?? false;
  b.box('windowDark', face + out * 0.04, yBase + HS.doorH / 2, z, 0.08, HS.doorH - 0.04, HS.doorW - 0.08);
  b.box('wood', face + out * 0.07, yBase + HS.doorH / 2, z, 0.05, HS.doorH - 0.16, HS.doorW - 0.22);
  b.box('concreteD', face + out * 0.08, yBase + HS.doorH + 0.05, z, 0.14, 0.1, HS.doorW + 0.24);
  for (const s of [-1, 1]) {
    b.box('concreteD', face + out * 0.08, yBase + HS.doorH / 2, z + s * (HS.doorW / 2 + 0.05), 0.14, HS.doorH, 0.1);
  }
  if (!indoor) {
    b.box('concreteD', face + out * 0.3, yBase + HS.doorH + 0.18, z, 0.56, 0.07, HS.doorW + 0.44);
    b.box('concreteD', face + out * 0.16, yBase + 0.045, z, 0.32, 0.09, HS.doorW + 0.16);
  }
  if (o.light ?? true) {
    // Hooded recessed entry light tucked cleanly under the canopy/lintel
    b.box('metal', face + out * 0.14, yBase + HS.doorH + 0.14, z, 0.16, 0.06, 0.32);
    b.box(indoor ? 'warmLamp' : 'lampGlow', face + out * 0.14, yBase + HS.doorH + 0.10, z, 0.12, 0.04, 0.24);
    b.light(face + out * 0.34, yBase + HS.doorH - 0.1, z, indoor ? 0xffb45c : 0xa0d4f5, indoor ? 2.4 : 2.2, 0);
  }
}

export function shopfrontX(
  b: Builder,
  face: number,
  side: -1 | 1,
  z: number,
  yBase: number,
  w: number,
  sign: MatName = 'cyanGlow',
): void {
  const out = -side;
  const isWarm = sign === 'neonPink' || sign === 'warmLamp';
  b.box('windowDark', face + out * 0.04, yBase + 1.05, z, 0.08, 2.0, w);
  b.box('concreteD', face + out * 0.08, yBase + 2.12, z, 0.16, 0.12, w + 0.24);
  b.box('concreteD', face + out * 0.12, yBase + 0.06, z, 0.28, 0.12, w + 0.2);
  // Backing spans [0.01 .. 0.07]; emissive sign sits cleanly proud at [0.08 .. 0.11]
  b.box('metal', face + out * 0.04, yBase + 2.34, z, 0.06, 0.20, w * 0.68);
  b.box(sign, face + out * 0.095, yBase + 2.34, z, 0.03, 0.12, w * 0.62);
  b.light(face + out * 0.42, yBase + 1.85, z, isWarm ? 0xffb25e : 0x7bc2e6, 2.2, 0);
}


export function roofProp(b: Builder, x: number, y: number, z: number): void {
  const r = R();
  if (r < 0.38) b.box('metalPaint', x, y + 0.65, z, 1.25, 1.3, 1.25);
  else if (r < 0.72) b.box('metal', x, y + 0.42, z, 0.95, 0.84, 0.7);
  else b.box('metal', x, y + 1.15, z, 0.06, 2.3, 0.06);
}

export function facadeX(
  b: Builder,
  face: number,
  side: -1 | 1,
  z0: number,
  z1: number,
  yBase: number,
  h: number,
  o: FacadeOpts = {},
): void {
  windowsX(b, face, side, z0, z1, yBase, h, o);
  if (o.door) doorX(b, face, side, (z0 + z1) / 2, yBase);
  if (o.parapet ?? true) {
    b.box('concreteD', face + side * 0.12, yBase + h + 0.12, (z0 + z1) / 2, 0.38, 0.24, Math.abs(z1 - z0));
  }
  if (h > 6 && R() < 0.45) {
    roofProp(b, face + side * 0.28, yBase + h + 0.24, (z0 + z1) / 2 + (R() - 0.5) * Math.abs(z1 - z0) * 0.35);
  }
}
