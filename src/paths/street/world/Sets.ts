import { Builder } from './Builder';
import { HS } from '../core/Textures';
import type { MatName } from '../core/Textures';
import { bandsX, doorX, roofProp, shopfrontX, windowsX, windowsZ } from './Facade';

const WALLS: MatName[] = ['wallA', 'wallB', 'wallC', 'brick'];
const CAR_PAINTS: MatName[] = ['carPaint', 'carPaintB', 'carPaintC'];
const pick = <T,>(arr: readonly T[]) => arr[(Math.random() * arr.length) | 0];

// ================================================================= 1. STREET
export function street(b: Builder, turnDir: -1 | 1 = -1, diff = 0): void {
  b.zone = 'street';
  b.surface = 'asphalt';
  b.tag = 'ALLEY';
  const w = 3.0, hw = w / 2;
  let lampSide = Math.random() < 0.5 ? 1 : -1;

  const dressWalls = (len: number, drop: number) => {
    const tallSide: -1 | 1 = Math.random() < 0.5 ? 1 : -1;
    for (const side of [-1, 1] as const) {
      const h = side === tallSide ? (10.0 + Math.random() * 5.0) : (6.2 + Math.random() * 3.5);
      const lean = side * 0.012;
      const topY = h - 2.0;
      b.box(pick(WALLS), side * (hw + 0.2), h / 2 - 2.0 - drop * 0.5, len / 2, 0.32, h + drop, len + 0.04, 0, 0, lean);
      b.box('concreteD', side * (hw + 0.22), topY + 0.12, len / 2, 0.42, 0.24, len + 0.04);
      if (Math.random() < 0.4) roofProp(b, side * (hw + 0.35), topY + 0.24, len * 0.5);

      const floors = Math.min(2, Math.max(1, Math.floor((h - 2.4) / 2.7)));
      const cols = Math.max(1, Math.floor(len / 2.4));
      for (let f = 0; f < floors; f++) {
        for (let c = 0; c < cols; c++) {
          if (Math.random() < 0.38) continue;
          const wz = 1.1 + c * 2.4 + Math.random() * 0.25;
          if (wz > len - 0.6) continue;
          const wy = 1.3 + f * 2.7 - (wz / Math.max(1, len)) * drop;
          b.sideWindow(side * hw, side, wy, wz, Math.random() < 0.16, f >= 1 && Math.random() < 0.22, Math.random() < 0.2);
        }
      }

      if (drop === 0 && len >= 2.6) {
        if (side === tallSide && Math.random() < 0.52) {
          b.eaveOverhang(side * hw, side, 3.3 + Math.random() * 1.4, len * 0.5, len * 0.68);
        }
        if (side !== tallSide && Math.random() < 0.42) {
          b.yagiAntenna(side * hw, side, topY - 0.5, len * 0.45);
        }
        if (Math.random() < 0.45) {
          doorX(b, side * hw, side, len * 0.5, 0, { light: Math.random() < 0.35 });
        }
        if (Math.random() < 0.36) {
          b.wallLamp(side * hw, side, 2.7 + Math.random() * 0.6, len * 0.25, Math.random() < 0.65);
        }
      }
      if (Math.random() < 0.65) {
        b.pipe(side * (hw - 0.07), -2.0, 0.4 + Math.random() * Math.max(0.2, len - 0.8), 7 + Math.random() * 4);
      }
    }
  };

  const cornerPlaza = (t: -1 | 1) => {
    b.box('asphalt', 0, -0.08, hw, w, 0.16, w);
    b.box(pick(WALLS), 0, 4.6, w + 0.18, w + 0.72, 12.5, 0.36);
    b.box('concreteD', 0, 10.95, w + 0.18, w + 0.8, 0.24, 0.46);
    windowsZ(b, w, -1, -hw + 0.25, hw - 0.25, 0.3, 10.0, { floors: 2, cols: 2, lit: 0.16 });

    b.box(pick(WALLS), t * (hw + 0.18), 4.6, hw, 0.36, 12.5, w + 0.36);
    b.box('concreteD', t * (hw + 0.18), 10.95, hw, 0.46, 0.24, w + 0.44);
    b.wallLamp(t * hw, t, 2.8, w - 0.65, true);
    b.arcTurn(t, hw, 0.86);
  };

  const runSegment = (strips: number) => {
    for (let s = 0; s < strips; s++) {
      const withVault = Math.random() < 0.18 + diff * 0.5;
      const flat = withVault ? 4.4 : 2.8 + (Math.random() < 0.4 ? 1.0 : 0);
      b.box('asphalt', 0, -0.08, flat / 2, w, 0.16, flat);
      dressWalls(flat, 0);

      if (Math.random() < 0.82) {
        const wy1 = 4.2 + Math.random() * 2.2;
        const wy2 = 3.8 + Math.random() * 2.2;
        b.wire(-hw, wy1, 0.25, hw, wy2, flat - 0.25, 0.42);
        if (Math.random() < 0.45) {
          const dx = (Math.random() < 0.5 ? -1 : 1) * (0.65 + Math.random() * 0.45);
          b.dangleWire(dx, (wy1 + wy2) * 0.5 - 0.25, flat * 0.5, 0.9 + Math.random() * 0.8, Math.random() < 0.55);
        }
      }
      if (Math.random() < 0.34) {
        b.box('concreteD', 0, 5.2, flat * 0.5, w + 0.8, 0.6, 1.3);
      }
      if (s % 2 === 0) {
        lampSide *= -1;
        b.lamp(lampSide * (hw - 0.14), 0, flat * 0.35);
      }

      if (withVault) {
        const jDist = 2.4 + diff * 0.8;
        const pre = (flat - jDist) * 0.5;
        b.barrier(flat * 0.5, w, 0.52);
        b.run(pre, { sp: 1.06 });
        b.jump(jDist, 0, 0.88 + diff * 0.22, { sp: 1.26 + diff * 0.18 });
        b.run(pre, { sp: 1.04 });
      } else {
        b.run(flat, { sp: 1.04 });
      }

      const n = 4 + (Math.random() < 0.35 ? 2 : 0);
      const drop = n * HS.rise, stairL = n * HS.tread;
      dressWalls(stairL, drop);
      b.flight(n, w, 'concrete', { sp: 0.94 });
    }
  };

  runSegment(2);
  if (Math.random() < 0.65) {
    const chic: -1 | 1 = -turnDir as -1 | 1;
    cornerPlaza(chic);
    runSegment(1);
    cornerPlaza(-chic as -1 | 1);
  }
  runSegment(2);
  cornerPlaza(turnDir);
  runSegment(2);
}

// ================================================================= 2. FIRE ESCAPE
// ================================================================= 2. FIRE ESCAPE
export function fireEscape(b: Builder, turnDir: -1 | 1 = 1, diff = 0): void {
  b.zone = 'fire';
  b.surface = 'metal';
  b.tag = 'FIRE ESCAPE';
  const w = 1.9, hw = w / 2, wallX = hw + 0.25;
  const wSide: -1 | 1 = -turnDir as -1 | 1;
  const openSide: -1 | 1 = turnDir;

  const buildWing = (flights: number, pd: number, allowGap: boolean) => {
    const nStep = 5;
    const gapSteps = allowGap && Math.random() < 0.6 + diff * 0.35 ? 3 + Math.round(diff * 3) : 0;
    const stepL = nStep * HS.tread;
    const gapL = gapSteps * HS.tread;
    const stepDrop = nStep * HS.rise;
    const gapDrop = gapSteps * HS.rise + (gapSteps > 0 ? 1.5 : 0);
    const totL = pd + flights * (stepL + pd) + gapL;
    const totDrop = flights * stepDrop + gapDrop;

    b.box('brick', wSide * (wallX + 0.4), 2.5 - totDrop / 2, totL / 2, 0.8, 24 + totDrop, totL);
    b.box('concreteD', wSide * (wallX + 0.4), 14.62, totL / 2, 0.92, 0.24, totL);
    bandsX(b, wSide * wallX, wSide, 0, totL, -totDrop * 0.5, 10, 2);

    for (let z = 1.6; z < totL - 1.2; z += 3.2) {
      const wy = -(z / totL) * totDrop;
      b.sideWindow(wSide * wallX, wSide, wy + 1.1, z, Math.random() < 0.22);
      b.sideWindow(wSide * wallX, wSide, wy + 4.1, z, Math.random() < 0.14);
      if (Math.random() < 0.45) b.yagiAntenna(wSide * wallX, wSide, wy + 3.4 + Math.random() * 2.5, z + 0.8);
      if (Math.random() < 0.4) b.wallLamp(wSide * wallX, wSide, wy + 2.55, z + 1.4, true);
      if (Math.random() < 0.38) b.wire(wSide * wallX, wy + 5.2, z, openSide * 10.5, wy - 4.0, z + 4.5, 0.35);
    }
    b.box('asphalt', openSide * 7, -14.5 - totDrop * 0.4, totL / 2, 26, 0.25, totL + 10);

    const platform = () => {
      b.box('metal', 0, -0.06, pd / 2, w + 0.2, 0.12, pd);
      if (Math.random() < 0.65) b.underSlabAC(wSide * 0.45, -0.12, pd * 0.5, wSide);
      b.railZ('metalPaint', openSide * (hw + 0.05), 0, 0.05, pd - 0.05);
      b.box('metal', wSide * 0.2, -0.45, pd / 2, 1.4, 0.09, 0.09, 0, 0, wSide * 0.62);
      b.exitSign(wSide * (wallX - 0.06), 2.15, pd * 0.5, true);
      b.run(pd, { sp: 0.98, d0: 0.2, d1: 0.26 });
    };

    platform();
    for (let f = 0; f < flights; f++) {
      b.flight(nStep, w, 'metal', { rail: 'metalPaint', railSides: [openSide], stringers: true, sp: 1.0 });
      if (f === 0 && gapSteps > 0) {
        if (Math.random() < 0.5) {
          b.brokenEdge(0, w, 0, 1, 0.18, 'metal', { railSides: [openSide], rubble: false, dangle: true });
        }
        b.jump(gapL, gapDrop, 0.48 + diff * 0.32, { sp: 1.22 + diff * 0.2 });
      }
      platform();
    }
  };

  buildWing(2, 2.2, true);

  b.box('metal', 0, -0.06, hw, w + 0.2, 0.12, w + 0.2);
  b.railX('metalPaint', -hw, hw, 0, w - 0.04);
  b.railZ('metalPaint', openSide * (hw + 0.05), 0, 0.05, w - 0.04);
  b.arcTurn(turnDir, hw, 0.84);

  buildWing(2, 2.2, true);
}

// ================================================================= 3. PARKING
export function parking(b: Builder, turnDir: -1 | 1 = -1, diff = 0): void {
  b.zone = 'parking';
  b.surface = 'asphalt';
  b.tag = 'PARKING DECK';
  const w = 8.4, hw = w / 2, ceil = 3.25;

  const ramp = (bays: number, dropPerBay: number, phase: number) => {
    const bayL = 6.0;
    const len = bays * bayL;
    const drop = bays * dropPerBay;
    const ang = Math.atan2(drop, len);
    const lenH = Math.hypot(len, drop);
    const yMid = -drop / 2;

    b.box('asphalt', 0, yMid - 0.08, len / 2, w, 0.16, lenH, ang);
    b.box('concreteD', 0, yMid + ceil, len / 2, w + 0.8, 0.24, lenH, ang);
    for (const s of [-1, 1]) {
      b.box('concrete', s * (hw + 0.2), yMid + 1.65, len / 2, 0.4, 5.2, lenH, ang);
      b.box('stripe', s * 1.48, yMid + 0.015, len / 2, 0.06, 0.02, lenH, ang);
    }

    for (let i = 0; i <= bays; i++) {
      const pz = Math.min(len - 0.4, i * bayL + 0.6);
      const cy = -(pz / len) * drop;
      for (const s of [-1, 1]) {
        b.box('concreteD', s * (hw - 0.28), cy + ceil / 2, pz, 0.36, ceil, 0.36);
      }
      b.box('concreteD', 0, cy + ceil - 0.18, pz, w, 0.26, 0.32);
    }

    for (let i = 0; i < bays; i++) {
      const bz = i * bayL + 3.6;
      const by = -(bz / len) * drop;
      b.fluoro(0, by + ceil - 0.28, bz);

      for (const side of [-1, 1] as const) {
        if ((i + phase + (side > 0 ? 1 : 0)) % 3 === 0 && Math.random() < 0.7) continue;
        b.box('concreteD', side * 2.68, by + 0.05, bz + 2.34, 1.5, 0.1, 0.16, ang);
        b.car(side * 2.68, by, bz, ang, Math.random() < 0.45, pick(CAR_PAINTS));
      }
    }
    b.run(len, { dy: -drop, sp: 1.08 });
  };

  ramp(3, 0.52, 0);

  b.box('asphalt', 0, -0.08, hw, w, 0.16, w);
  b.box('concreteD', 0, ceil, hw, w + 0.8, 0.24, w + 0.8);
  b.box('concrete', 0, 1.65, w + 0.2, w + 0.8, 5.2, 0.4);
  b.box('concrete', turnDir * (hw + 0.2), 1.65, hw, 0.4, 5.2, w + 0.4);
  b.box('stripe', 0, 1.4, w - 0.02, 2.8, 0.12, 0.06);
  b.fluoro(0, ceil - 0.16, hw);
  b.arcTurn(turnDir, hw, 0.88);

  const hasBarrier = diff > 0.15 && Math.random() < 0.45 + diff * 0.45;
  const deckL = hasBarrier ? 6.0 : 4.2;
  b.box('asphalt', 0, -0.08, deckL / 2, w, 0.16, deckL);
  b.box('concreteD', 0, ceil, deckL / 2, w + 0.8, 0.24, deckL);
  for (const s of [-1, 1]) {
    b.box('concrete', s * (hw + 0.2), 1.65, deckL / 2, 0.4, 5.2, deckL);
    b.box('stripe', s * 1.48, 0.015, deckL / 2, 0.06, 0.02, deckL);
  }
  b.fluoro(0, ceil - 0.14, deckL * 0.5);
  if (hasBarrier) {
    const jDist = 2.5 + diff * 0.7;
    const pre = (deckL - jDist) * 0.5;
    b.barrier(deckL * 0.5, 3.4, 0.46);
    b.run(pre, { sp: 1.06 });
    b.jump(jDist, 0, 0.74, { sp: 1.24 + diff * 0.16 });
    b.run(pre, { sp: 1.06 });
  } else {
    b.run(deckL, { sp: 1.04 });
  }

  ramp(3, 0.48, 1);
}

// ================================================================= 4. SUBWAY
export function subway(b: Builder, turnDir: -1 | 1 = 1, diff = 0): void {
  b.zone = 'subway';
  b.surface = 'tile';
  b.tag = 'SUBWAY';
  const w = 3.4, hw = w / 2, H = 3.25, n = 9;
  const run = n * HS.tread, drop = n * HS.rise;

  const hall = (len: number, platformStyle = false, withHurdle = false) => {
    b.box('tile', 0, -0.08, len / 2, w, 0.16, len);
    b.box('concreteD', 0, H + 0.12, len / 2, w + 0.6, 0.24, len);
    for (const s of [-1, 1] as const) {
      b.box('tile', s * (hw + 0.18), H / 2, len / 2, 0.36, H + 0.6, len);
      b.box('wallB', s * (hw - 0.02), 0.55, len / 2, 0.05, 1.1, len);
      b.box('concreteD', s * (hw - 0.03), 1.12, len / 2, 0.07, 0.06, len);
      b.exitSign(s * (hw - 0.04), 2.42, len * 0.5, true);
    }
    for (let z = 1.6; z < len - 0.6; z += 3.2) {
      for (const s of [-1, 1]) b.box('concreteD', s * (hw - 0.12), H / 2, z, 0.24, H, 0.28);
      b.box('concreteD', 0, H - 0.08, z, w, 0.18, 0.26);
    }
    b.fluoro(0, H - 0.16, len / 2);
    if (platformStyle) {
      b.box('stripe', hw - 0.2, 0.012, len / 2, 0.1, 0.02, len);
      b.box('banner', hw - 0.05, 1.68, len * 0.5, 0.04, 0.9, 1.1);
      b.box('clothB', -(hw - 0.05), 1.68, len * 0.5, 0.04, 0.85, 0.95);
      b.box('metal', hw - 0.36, 0.42, len * 0.5, 0.46, 0.06, 1.7);
      b.box('metal', hw - 0.36, 0.21, len * 0.5 - 0.65, 0.07, 0.42, 0.07);
      b.box('metal', hw - 0.36, 0.21, len * 0.5 + 0.65, 0.07, 0.42, 0.07);
    }
    if (withHurdle && len >= 5.6) {
      const jDist = 2.5 + diff * 0.6;
      const pre = (len - jDist) * 0.5;
      b.barrier(len * 0.5, w - 0.4, 0.44);
      b.run(pre, { sp: 1.04 });
      b.jump(jDist, 0, 0.72, { sp: 1.24 + diff * 0.16 });
      b.run(pre, { sp: 1.04 });
    } else {
      b.run(len, { sp: 1.0 });
    }
  };

  const enclosedFlight = () => {
    const ang = Math.atan2(HS.rise, HS.tread);
    const lenH = Math.hypot(run, drop);
    for (const s of [-1, 1]) b.box('tile', s * (hw + 0.18), -drop / 2 + H / 2, run / 2, 0.36, H + drop + 0.8, run + 0.04);
    b.box('concreteD', 0, -drop / 2 + H + 0.16, run / 2, w + 0.7, 0.24, lenH + 0.3, ang);
    b.fluoro(0, -drop * 0.5 + H - 0.04, run * 0.5);
    b.flight(n, w, 'tile', { rail: 'metal', sp: 0.95 });
  };

  const hasHurdle = diff > 0.2 && Math.random() < 0.35 + diff * 0.5;
  hall(3.2, false, false);
  enclosedFlight();
  hall(hasHurdle ? 6.2 : 4.8, true, hasHurdle);

  b.box('tile', 0, -0.08, hw, w, 0.16, w);
  b.box('concreteD', 0, H + 0.12, hw, w + 0.72, 0.24, w + 0.72);
  b.box('tile', 0, H / 2, w + 0.18, w + 0.72, H + 0.6, 0.36);
  b.box('tile', turnDir * (hw + 0.18), H / 2, hw, 0.36, H + 0.6, w + 0.36);
  b.exitSign(0, 2.42, w - 0.04, false);
  b.fluoro(0, H - 0.14, hw);
  b.arcTurn(turnDir, hw, 0.86);

  hall(4.4, false, false);
  enclosedFlight();
  hall(3.8, true, false);
}

// ================================================================= 5. HOUSE
export function house(b: Builder, diff = 0): void {
  b.zone = 'house';
  b.surface = 'wood';
  b.tag = 'APARTMENT';
  const w = 2.6, hw = w / 2, H = 2.9, n = 9;
  const run = n * HS.tread, drop = n * HS.rise;
  const wallMat: MatName = Math.random() < 0.5 ? 'wallA' : 'wallB';

  const landing = (len: number, picture = false) => {
    b.box('wood', 0, -0.08, len / 2, w, 0.16, len);
    b.box('concreteD', 0, H + 0.1, len / 2, w + 0.6, 0.2, len);
    for (const s of [-1, 1]) {
      b.box(wallMat, s * (hw + 0.16), H / 2, len / 2, 0.32, H + 0.6, len);
      b.box('wood', s * (hw - 0.02), 0.07, len / 2, 0.04, 0.14, len);
    }
    const dSide: -1 | 1 = Math.random() < 0.5 ? 1 : -1;
    doorX(b, dSide * hw, dSide, len * 0.52, 0, { indoor: true, light: true });
    b.box('clothA', dSide * (hw - 0.32), 0.01, len * 0.52, 0.46, 0.02, 0.76);

    b.wallLamp(-dSide * hw, -dSide as -1 | 1, H - 0.35, len * 0.45, true);
    if (picture) {
      b.box(Math.random() < 0.5 ? 'clothB' : 'clothC', -dSide * (hw - 0.02), 1.55, len * 0.5, 0.04, 0.72, 0.52);
    }
    b.run(len, { sp: 0.98 });
  };

  const cornerHall = (t: -1 | 1) => {
    b.box('wood', 0, -0.08, hw, w, 0.16, w);
    b.box('concreteD', 0, H + 0.1, hw, w + 0.64, 0.2, w + 0.64);
    b.box(wallMat, 0, H / 2, w + 0.16, w + 0.64, H + 0.6, 0.32);
    b.box(wallMat, t * (hw + 0.16), H / 2, hw, 0.32, H + 0.6, w + 0.32);
    b.box('warmLamp', 0, H - 0.08, hw, 0.18, 0.1, 0.18);
    b.light(0, H - 0.2, hw, 0xffe4b8, 1.8, 0.65, 0.22);
    b.arcTurn(t, hw, 0.85);
  };

  const woodFlight = () => {
    const ang = Math.atan2(HS.rise, HS.tread);
    const lenH = Math.hypot(run, drop);
    b.doorArch(0.12, w + 0.7, H + 0.25, 'concreteD', 'amber');
    for (const s of [-1, 1]) b.box(wallMat, s * (hw + 0.16), -drop / 2 + H / 2, run / 2, 0.32, H + drop + 0.8, run + 0.04);
    b.box('concreteD', 0, -drop / 2 + H + 0.14, run / 2, w + 0.65, 0.2, lenH + 0.3, ang);
    b.flight(n, w, 'wood', { rail: 'metal', stringers: true, sp: 0.94 });
  };

  const t: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
  landing(2.8, false);
  woodFlight();
  cornerHall(t);
  landing(4.6 + (diff > 0.3 ? 1.2 : 0), true);
  cornerHall(-t as -1 | 1);
  woodFlight();
  landing(3.2, true);
  woodFlight();
  landing(2.6, false);
}

// ================================================================= 6. ROOFTOP LEAP (deep fog drops + jagged broken roof edges!)
// ================================================================= 6. ROOFTOP LEAP
export function leap(b: Builder, turnDir: -1 | 1 = -1, diff = 0.2): void {
  b.zone = 'leap';
  b.surface = 'roof';
  b.tag = 'ROOFTOP';
  const hw = 3.2, w = hw * 2;
  const runA = 6.8;
  const gap1 = 4.4 + diff * 3.2;
  // High drop (3.8..5.2m) so Roof 2 sits hidden inside the fog until you dive down into it
  const drop1 = 3.8 + diff * 1.4;
  const apex1 = 0.88 + diff * 0.42;
  const landD = 8.4;

  const break1 = Math.random() < 0.48;
  const break2 = Math.random() < 0.42;

  b.box('concreteD', 0, -0.14, runA / 2, w, 0.28, runA);
  b.box('brick', 0, -7.2, runA / 2, w + 0.4, 14, runA);
  for (const s of [-1, 1] as const) {
    b.box('concreteD', s * (hw - 0.12), 0.22, runA / 2, 0.24, 0.44, runA);
    windowsX(b, s * (hw + 0.2), -s as -1 | 1, 0.8, runA - 0.8, -6.5, 6.2, { floors: 2, lit: 0.16 });
  }
  b.railZ('metal', hw - 0.12, 0.44, 0.1, runA - 0.25);
  b.railZ('metal', -(hw - 0.12), 0.44, 0.1, runA - 0.25);
  if (break1) {
    b.brokenEdge(runA, w - 0.4, 0, 1, 0.34, 'concreteD', { railSides: [-1, 1], rubble: true, dangle: true, marker: true });
  } else {
    b.box('concreteD', 0, 0.04, runA - 0.08, w - 0.3, 0.1, 0.16);
  }

  b.box('metal', -hw + 0.15, 3.8, runA - 1.2, 0.08, 7.6, 0.08);
  b.box('metal', hw - 0.15, 3.2, runA - 0.4, 0.08, 6.4, 0.08);
  b.wire(-hw + 0.15, 6.8, runA - 1.2, hw - 0.15, 5.9, runA - 0.4, 0.75);
  b.dangleWire(-0.3, 5.6, runA - 0.8, 1.45, false);
  b.yagiAntenna(hw - 0.15, 1, 4.8, runA - 0.4);
  roofProp(b, 2.15, 0, 3.0);
  roofProp(b, -2.25, 0, 4.4);

  const zL0 = runA + gap1;
  const zMid = zL0 + landD / 2;
  b.box('concreteD', 0, -drop1 - 0.14, zMid, w, 0.28, landD);
  b.box('brick', 0, -drop1 - 7.2, zMid, w + 0.4, 14, landD);
  windowsZ(b, zL0, -1, -hw + 0.4, hw - 0.4, -drop1 - 6.2, 5.8, { floors: 2, cols: 2, lit: 0.18 });
  b.box('concreteD', turnDir * (hw - 0.12), -drop1 + 0.22, zMid, 0.24, 0.44, landD);
  b.box('concreteD', 0, -drop1 + 0.22, zL0 + landD - 0.12, w, 0.44, 0.24);
  if (break1 && Math.random() < 0.65) {
    b.brokenEdge(zL0, w - 0.5, -drop1, -1, 0.34, 'concreteD', { railSides: [turnDir], rubble: true, dangle: false });
  }
  b.railZ('metal', turnDir * (hw - 0.12), -drop1 + 0.44, zL0 + 0.25, zL0 + landD - 0.1);
  b.railX('metal', -hw + 0.12, hw - 0.12, -drop1 + 0.44, zL0 + landD - 0.12);
  b.lamp(turnDir * 2.1, -drop1, zL0 + 1.2);
  b.banner(turnDir * 2.0, -drop1, zL0 + landD - 1.6);

  const landTarget1 = b.at(0, -drop1, zL0 + 1.4);
  b.run(runA, { sp: 1.15, d0: 0.15, d1: 0.9, leapTarget: landTarget1 });
  b.jump(gap1, drop1, apex1, { sp: 1.28 + diff * 0.22, target: landTarget1 });

  b.run(landD - hw - 1.8, { sp: 1.08 });
  b.arcTurn(turnDir, 1.8, 0.88);
  const edgeRun = hw - 1.8;
  if (break2) {
    b.brokenEdge(edgeRun, w - 1.0, 0, 1, 0.32, 'concreteD', { rubble: true, dangle: true, marker: true });
  }

  const gap2 = 4.4 + diff * 3.0;
  const drop2 = 2.8 + diff * 1.4;
  const land3 = 8.4;
  const z3 = edgeRun + gap2;
  b.box('concreteD', 0, -drop2 - 0.14, z3 + land3 / 2, w, 0.28, land3);
  b.box('wallB', 0, -drop2 - 7.2, z3 + land3 / 2, w + 0.4, 14, land3);
  windowsZ(b, z3, -1, -hw + 0.4, hw - 0.4, -drop2 - 6.2, 5.8, { floors: 2, cols: 2, lit: 0.18 });
  for (const s of [-1, 1]) {
    b.box('concreteD', s * (hw - 0.12), -drop2 + 0.22, z3 + land3 / 2, 0.24, 0.44, land3);
    b.railZ('metal', s * (hw - 0.12), -drop2 + 0.44, z3 + 0.3, z3 + land3 - 0.1);
  }
  if (break2 && Math.random() < 0.65) {
    b.brokenEdge(z3, w - 0.5, -drop2, -1, 0.34, 'concreteD', { railSides: [-1, 1], rubble: true, dangle: false });
  }
  b.lamp(-2.1, -drop2, z3 + 1.0);
  roofProp(b, 2.1, -drop2, z3 + land3 - 2.2);

  const landTarget2 = b.at(0, -drop2, z3 + 1.4);
  b.run(edgeRun, { sp: 1.16, d0: 0.3, d1: 0.9, leapTarget: landTarget2 });
  b.jump(gap2, drop2, 0.92 + diff * 0.45, { sp: 1.32 + diff * 0.22, target: landTarget2 });

  if (diff > 0.25 && Math.random() < 0.4 + diff * 0.45) {
    const jDist = 2.6 + diff * 0.6;
    b.barrier(land3 * 0.5, w - 1.4, 0.52);
    b.run(land3 * 0.5 - jDist * 0.5, { sp: 1.08 });
    b.jump(jDist, 0, 0.88 + diff * 0.2, { sp: 1.26 + diff * 0.16 });
    b.run(land3 * 0.5 - jDist * 0.5, { sp: 1.08 });
  } else {
    b.run(land3, { sp: 1.06, d0: 0.15, d1: 0.0 });
  }
}


// ================================================================= 7. SKYWALK BRIDGE
// ================================================================= 7. SKYWALK BRIDGE
export function bridge(b: Builder, turnDir: -1 | 1 = 1, diff = 0): void {
  b.zone = 'bridge';
  b.surface = 'metal';
  b.tag = 'SKYWALK';
  const w = 3.2, hw = w / 2, H = 3.2;

  const span = (L: number, withVault: boolean, withChains: boolean, brokenStart = false) => {
    b.box('concreteD', 0, -0.14, L / 2, w, 0.28, L);
    if (brokenStart) {
      b.brokenEdge(0, w - 0.2, 0, -1, 0.32, 'concreteD', { railSides: [-1, 1], rubble: true, dangle: false });
    }
    for (const s of [-1, 1]) {
      b.box('concrete', s * (hw - 0.08), 0.35, L / 2, 0.16, 0.7, L);
      b.box('metal', s * (hw - 0.05), H, L / 2, 0.12, 0.14, L);
      b.box('metal', s * (hw - 0.2), -0.36, L / 2, 0.16, 0.22, L);
    }
    b.box('concreteD', 0, -5.4, L * 0.5, w + 0.2, 10.2, 0.65);

    if (withChains) {
      b.megaChain(-16, 13.5, L * 0.35, 16, 5.0, L * 0.65, 10);
      b.megaChain(18, 16.5, L * 0.72, -16, 6.2, L * 0.92, 10);
    }

    for (let z = 1.5; z < L; z += 3.0) {
      for (const s of [-1, 1]) {
        b.box('metal', s * (hw - 0.06), H / 2, z, 0.12, H, 0.12);
        if (Math.random() < 0.58) {
          b.box('glass', s * (hw - 0.04), 1.65, z + 1.5, 0.05, 1.8, 2.75);
        }
      }
      b.box('metal', 0, H, z, w, 0.14, 0.14);
      b.box('metal', 0, -0.35, z, w + 0.3, 0.18, 0.16);
      if (z % 6 === 1.5) {
        b.box('tubeGlow', 0, H - 0.08, z, 1.5, 0.06, 0.08);
        b.light(0, H - 0.22, z, 0xc8eeff, 1.8, 0.72, 0.2);
      } else if (Math.random() < 0.6) {
        b.lamp((Math.random() < 0.5 ? 1 : -1) * (hw - 0.22), 0, z);
      }
    }
    b.box('asphalt', 0, -10.5, L / 2, 36, 0.25, 10);
    b.box('concreteD', 0, -10.1, L / 2, 36, 0.55, 0.4);
    for (const hx of [-10, -3, 4, 11]) {
      b.box('tailGlow', hx, -10.0, L * 0.44, 0.42, 0.1, 0.1);
      b.box('lampGlow', hx + 2.5, -10.0, L * 0.58, 0.42, 0.1, 0.1);
    }

    if (withVault && L >= 8.2) {
      const vz = L * 0.52;
      const jDist = 2.6 + diff * 0.7;
      b.barrier(vz, w, 0.52);
      b.run(vz - jDist * 0.5, { sp: 1.12 });
      b.jump(jDist, 0, 0.85 + diff * 0.2, { sp: 1.24 + diff * 0.16 });
      b.run(L - (vz + jDist * 0.5), { sp: 1.12 });
    } else {
      b.run(L, { sp: 1.12 });
    }
  };

  span(12.0, Math.random() < 0.35 + diff * 0.45, true, false);

  b.box('concreteD', 0, -0.14, hw, w, 0.28, w);
  b.box('concreteD', 0, -5.4, hw, w, 10.2, w);
  b.box('concrete', 0, 0.35, w - 0.08, w, 0.7, 0.16);
  b.box('concrete', turnDir * (hw - 0.08), 0.35, hw, 0.16, 0.7, w);
  b.railX('metal', -hw + 0.06, hw - 0.06, 0.7, w - 0.06);
  b.railZ('metal', turnDir * (hw - 0.06), 0.7, 0.06, w - 0.06);
  b.box('metal', 0, H, hw, w, 0.16, w);
  b.box('tubeGlow', 0, H - 0.1, hw, 1.4, 0.06, 0.1);
  b.arcTurn(turnDir, hw, 0.86);

  const hasBreak = diff > 0.18;
  const jagged = hasBreak && Math.random() < 0.55;
  if (hasBreak) {
    const gap = 3.8 + diff * 2.8;
    const drop = 3.2 + diff * 1.2;
    if (jagged) {
      b.brokenEdge(0, w - 0.2, 0, 1, 0.32, 'concreteD', { railSides: [-1, 1], rubble: true, dangle: true, marker: true });
    }
    b.jump(gap, drop, 0.88 + diff * 0.42, { sp: 1.28 + diff * 0.22 });
  }
  span(12.0, Math.random() < 0.35 + diff * 0.45, false, jagged);
}


// ================================================================= 8. CONSTRUCTION SCAFFOLD
// ================================================================= 8. CONSTRUCTION SCAFFOLD
export function construction(b: Builder, diff = 0): void {
  b.zone = 'construction';
  b.surface = 'wood';
  b.tag = 'SCAFFOLD';
  const deckW = 5.4, hw = deckW / 2;
  const L1 = 5.5, L2 = 5.5;

  b.box('concrete', 0, -0.15, L1 / 2, deckW, 0.3, L1);
  b.box('concreteD', 0, -6.5, L1 / 2, deckW - 0.4, 12.4, L1);
  b.box('concreteD', 0, -0.28, L1 - 0.03, deckW, 0.34, 0.08);
  for (const rx of [-2.3, -1.75, -1.25, 1.25, 1.75, 2.3]) {
    b.box('metal', rx, 0.3, L1 + 0.02, 0.04, 0.6, 0.04);
  }

  const braceDiag = Math.hypot(3.5, 3.2);
  const braceAng = Math.atan2(3.2, 3.5);
  for (const s of [-1, 1]) {
    for (const z of [1.0, 4.5]) b.box('scaffold', s * (hw - 0.2), 2.4, z, 0.1, 4.8, 0.1);
    b.box('scaffold', s * (hw - 0.2), 3.6, L1 / 2, 0.08, 0.08, L1);
    b.box('scaffold', s * (hw - 0.2), 1.9, 2.75, 0.05, 0.05, braceDiag, braceAng);
    b.box('scaffold', s * (hw - 0.2), 1.9, 2.75, 0.05, 0.05, braceDiag, -braceAng);
  }
  b.box('orangeGlow', hw - 0.35, 2.8, 2.6, 0.2, 0.2, 0.14);
  b.light(hw - 0.5, 2.7, 2.6, 0x66ccff, 2.2, 0.8, 0.24);
  b.run(L1, { sp: 1.06 });

  const catwalk = (len: number, brokenStart = false) => {
    b.box('plank', 0, -0.08, len / 2, 1.9, 0.16, len);
    if (brokenStart) {
      b.brokenEdge(0, 1.9, 0, -1, 0.18, 'plank', { railSides: [-1, 1], rubble: false, dangle: false });
    }
    b.box('clothB', 0, -1.15, len / 2, 2.5, 0.05, len * 0.85);
    for (const s of [-1, 1]) {
      b.box('scaffold', s * 1.0, -0.22, len / 2, 0.1, 0.2, len);
      b.railZ('scaffold', s * 0.96, 0, 0.05, len - 0.05);
      b.box('concreteD', s * 3.5, 0.5, len / 2, 0.9, 18, 0.9);
    }
    b.box('scaffold', 0, 3.8, len * 0.5, 6.4, 0.12, 0.12);
    b.dangleWire(1.3, 3.8, len * 0.5, 1.6, true);
    b.box('orangeGlow', 0, 3.65, len * 0.5, 0.3, 0.14, 0.14);
    b.light(0, 3.4, len * 0.5, 0x66ccff, 2.2, 0.8, 0.24);
    b.run(len, { sp: 1.1, d0: 0.4, d1: 0.45 });
  };

  const turnNode = (t: -1 | 1) => {
    const pw = 3.0, phw = pw / 2;
    b.box('concrete', 0, -0.15, phw, pw, 0.3, pw);
    b.box('concreteD', 0, -6.5, phw, pw - 0.3, 12.4, pw - 0.3);
    b.railX('scaffold', -phw + 0.08, phw - 0.08, 0, pw - 0.08);
    b.railZ('scaffold', t * (phw - 0.08), 0, 0.08, pw - 0.08);
    b.arcTurn(t, phw, 0.86);
  };

  const t: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
  catwalk(6.4, false);
  turnNode(t);
  catwalk(4.8, false);
  turnNode(-t as -1 | 1);
  const hasGap = diff > 0.16;
  const jagged = hasGap && Math.random() < 0.35;
  if (hasGap) {
    const gap = 3.2 + diff * 2.2;
    const drop = 3.0 + diff * 1.1;
    if (jagged) {
      b.brokenEdge(0, 1.9, 0, 1, 0.18, 'plank', { railSides: [-1, 1], rubble: false, dangle: true, marker: true });
    }
    b.jump(gap, drop, 0.85 + diff * 0.36, { sp: 1.26 + diff * 0.2 });
  }
  catwalk(5.2, jagged);

  b.box('concrete', 0, -0.15, L2 / 2, deckW, 0.3, L2);
  b.box('concreteD', 0, -6.5, L2 / 2, deckW - 0.4, 12.4, L2);
  b.railZ('scaffold', hw - 0.1, 0, 0.1, L2 - 0.1);
  b.railZ('scaffold', -(hw - 0.1), 0, 0.1, L2 - 0.1);
  b.run(L2, { sp: 1.04 });
  b.flight(6, 3.0, 'concrete', { rail: 'scaffold', sp: 0.94 });
}


// ================================================================= 9. ABANDONED MALL ATRIUM
export function atrium(b: Builder, diff = 0): void {
  b.zone = 'atrium';
  b.surface = 'tile';
  b.tag = 'ATRIUM';
  const W = 11.4, hw = W / 2, H = 6.8;
  const topL = 5.4, n1 = 12, midL = 5.6, n2 = 10, botL = 5.4;
  const s1L = n1 * HS.tread, d1 = n1 * HS.rise;
  const s2L = n2 * HS.tread, d2 = n2 * HS.rise;
  const totDrop = d1 + d2;
  const totL = topL + s1L + midL + s2L + botL;

  for (let z = 1.5; z < totL; z += 3.4) {
    b.box('metal', 0, H, z, W + 0.6, 0.32, 0.22);
    for (const s of [-1, 1]) {
      b.box('concreteD', s * (hw - 0.14), H / 2 - totDrop * 0.5, z, 0.28, H + totDrop, 0.32);
    }
  }
  for (const s of [-1, 1] as const) {
    b.box('wallB', s * (hw + 0.25), H / 2 - totDrop * 0.4, totL / 2, 0.5, H + totDrop + 2, totL);
    b.box('marble', s * (hw - 1.3), 2.8, totL / 2, 2.6, 0.24, totL);
    b.railZ('metal', s * (hw - 2.55), 2.92, 0.1, totL - 0.1);
    const signMat: MatName = s > 0 ? 'neonPink' : 'cyanGlow';
    for (let z = 3.2; z < totL - 2.4; z += 5.8) {
      shopfrontX(b, s * hw, s, z, 2.92, 3.0, signMat);
    }
    shopfrontX(b, s * hw, s, topL + s1L + midL * 0.5, -d1, 3.0, s > 0 ? 'cyanGlow' : 'neonPink');
    shopfrontX(b, s * hw, s, totL - botL * 0.5, -totDrop, 3.0, signMat);
  }

  const escalator = (steps: number) => {
    const sL = steps * HS.tread, dr = steps * HS.rise;
    const ang = Math.atan2(HS.rise, HS.tread);
    const diagL = Math.hypot(sL, dr);
    for (const s of [-1, 1]) {
      b.box('metal', s * 2.1, -dr / 2 + 0.45, sL / 2, 0.42, 1.15, diagL + 0.4, ang);
      b.box('glass', s * 2.1, -dr / 2 + 1.0, sL / 2, 0.08, 0.55, diagL, ang);
      b.box('concreteD', s * 3.8, -dr / 2 - 0.2, sL / 2, 3.0, 0.4, diagL, ang);
    }
    b.flight(steps, 3.4, 'marble', { rail: 'metal', sp: 0.96 });
  };

  b.box('marble', 0, -0.14, topL / 2, W, 0.28, topL);
  b.run(topL, { sp: 1.06 });

  escalator(n1);

  b.box('marble', 0, -0.14, midL / 2, W, 0.28, midL);
  b.fluoro(0, H - 0.5, midL * 0.5);
  if (diff > 0.18 && Math.random() < 0.45 + diff * 0.45) {
    const jDist = 2.5 + diff * 0.6;
    const pre = (midL - jDist) * 0.5;
    b.barrier(midL * 0.5, 3.4, 0.5);
    b.run(pre, { sp: 1.08 });
    b.jump(jDist, 0, 0.86 + diff * 0.2, { sp: 1.26 + diff * 0.16 });
    b.run(pre, { sp: 1.08 });
  } else {
    b.run(midL, { sp: 1.06 });
  }

  escalator(n2);

  b.box('marble', 0, -0.14, botL / 2, W, 0.28, botL);
  b.fluoro(0, H - 0.5, botL * 0.5);
  b.run(botL, { sp: 1.06 });
}

// ================================================================= 10. SUNKEN STORM CANAL
export function canal(b: Builder, diff = 0): void {
  b.zone = 'canal';
  b.surface = 'concrete';
  b.tag = 'STORM CANAL';
  const walkW = 3.0, hw = walkW / 2;
  const L1 = 8.4, n = 8, Lmid = 2.4, bridgeSpan = 7.6, L2 = 10.2;
  const stairL = n * HS.tread, drop = n * HS.rise;
  const bank1Len = L1 + stairL + Lmid;
  const tot1 = bank1Len + walkW;

  b.box('water', 5.3, -2.2 - drop * 0.5, tot1 / 2, bridgeSpan, 0.2, tot1 + 4);
  b.box('concreteD', 9.5, 1.5 - drop * 0.5, (bank1Len - 1.0) / 2, 0.8, 9.5 + drop, bank1Len + 1.0);
  b.box('concrete', 9.5, 6.38, (bank1Len - 1.0) / 2, 0.95, 0.26, bank1Len + 1.0);

  b.box('concrete', -(hw + 0.4), 2.5 - drop * 0.5, tot1 / 2, 0.8, 11 + drop, tot1 + 2);
  b.box('concreteD', -(hw + 0.4), 8.12, tot1 / 2, 0.95, 0.26, tot1 + 2);
  for (let z = 2.6; z < tot1 - 2; z += 5.4) {
    const wy = -(Math.max(0, z - L1) / Math.max(1, stairL + Lmid)) * drop;
    b.lamp(-(hw - 0.12), wy, z);
    b.pipe(-(hw - 0.08), wy - 2.0, z + 1.8, 7.5);
    if (Math.random() < 0.45) b.wallLamp(-hw, -1, wy + 2.4, z + 2.6, true);
  }
  b.box('concreteD', 3.4, 4.6, L1 * 0.65, 13.0, 0.9, 3.2);
  b.box('metal', 3.4, 5.2, L1 * 0.65 - 1.55, 13.0, 0.35, 0.12);
  b.dangleWire(3.2, 4.15, L1 * 0.65 - 1.4, 1.7, false);

  b.box('concrete', 0, -0.25, L1 / 2, walkW, 0.5, L1);
  b.box('concreteD', 0, -1.6, L1 / 2, walkW, 2.2, L1);
  b.railZ('metal', hw - 0.06, 0, 0.1, L1 - 0.1);
  if (diff > 0.16 && Math.random() < 0.35 + diff * 0.45) {
    const jDist = 2.5 + diff * 0.6;
    b.barrier(L1 * 0.5, walkW, 0.5);
    b.run(L1 * 0.5 - jDist * 0.5, { sp: 1.06 });
    b.jump(jDist, 0, 0.86 + diff * 0.2, { sp: 1.24 + diff * 0.16 });
    b.run(L1 * 0.5 - jDist * 0.5, { sp: 1.06 });
  } else {
    b.run(L1, { sp: 1.06 });
  }

  b.flight(n, walkW, 'concrete', { rail: 'metal', railSides: [1], sp: 0.96 });

  b.box('concrete', 0, -0.25, Lmid / 2, walkW, 0.5, Lmid);
  b.box('concreteD', 0, -1.6, Lmid / 2, walkW, 2.2, Lmid);
  b.railZ('metal', hw - 0.06, 0, 0.1, Lmid - 0.1);
  b.run(Lmid, { sp: 1.04 });

  b.box('concrete', 0, -0.25, hw, walkW, 0.5, walkW);
  b.box('concreteD', 0, -1.6, hw, walkW, 2.2, walkW);
  b.railX('metal', -hw + 0.06, hw - 0.06, 0, walkW - 0.06);
  b.arcTurn(-1, hw, 0.86);

  b.box('concreteD', 0, -0.18, bridgeSpan / 2, walkW, 0.36, bridgeSpan);
  for (const s of [-1, 1]) b.railZ('metal', s * (hw - 0.06), 0, 0.05, bridgeSpan - 0.05);
  b.lamp(hw - 0.15, 0, bridgeSpan * 0.5);
  b.run(bridgeSpan, { sp: 1.08 });

  b.box('concrete', 0, -0.25, hw, walkW, 0.5, walkW);
  b.box('concreteD', 0, -1.6, hw, walkW, 2.2, walkW);
  b.railX('metal', -hw + 0.06, hw - 0.06, 0, walkW - 0.06);
  b.arcTurn(1, hw, 0.86);

  b.box('water', -5.3, -2.2, L2 / 2, bridgeSpan, 0.2, L2 + 2);
  b.box('concreteD', -9.5, 1.5, (L2 + 0.2) / 2, 0.8, 9.5, L2 - 0.2);
  b.box('concrete', hw + 0.4, 2.5, (L2 - walkW) / 2, 0.8, 11, L2 + walkW);
  b.box('concreteD', hw + 0.4, 8.12, (L2 - walkW) / 2, 0.95, 0.26, L2 + walkW);
  b.lamp(hw - 0.12, 0, L2 * 0.35);
  b.lamp(hw - 0.12, 0, L2 * 0.78);
  b.box('concrete', 0, -0.25, L2 / 2, walkW, 0.5, L2);
  b.box('concreteD', 0, -1.6, L2 / 2, walkW, 2.2, L2);
  b.railZ('metal', -(hw - 0.06), 0, 0.1, L2 - 0.1);
  b.run(L2, { sp: 1.06 });
}

// ================================================================= 11. INFINITE WALL & CLOUD LEDGE
// Fractured broken slab gaps dropping into mist, concrete seam ribs, rubble chips & under-ledge details!
// ================================================================= 11. INFINITE WALL & CLOUD LEDGE
export function cloudWall(b: Builder, diff = 0): void {
  b.zone = 'cloudwall';
  b.surface = 'concrete';
  b.tag = 'CLOUD LEDGE';

  const w = 2.6, hw = w / 2;
  const r = 1.6;
  const wallT = 3.2;
  const wallH = 144;
  const wSide: -1 | 1 = Math.random() < 0.5 ? -1 : 1;

  const ledge = (len: number) => {
    b.box('concrete', 0, -0.46, len / 2, w, 0.92, len);
    b.box('concreteD', -wSide * (hw - 0.07), 0.035, len / 2, 0.14, 0.07, len);
    for (let z = 1.6; z < len - 0.8; z += 3.4) {
      b.box('concreteD', 0, 0.008, z, w - 0.18, 0.014, 0.05);
      b.box('concreteD', wSide * 0.2, -1.35, z, w - 0.3, 0.42, 0.44, 0, 0, wSide * 0.55);
      if (Math.random() < 0.38) b.underSlabAC(-wSide * 0.5, -0.92, z + 1.2, wSide);
    }
  };

  const sheerWall = (z0: number, z1: number, withAperture = false) => {
    const len = z1 - z0;
    const zm = (z0 + z1) / 2;
    const faceX = wSide * hw;
    b.box('concreteD', wSide * (hw + wallT / 2), 18, zm, wallT, wallH, len);
    for (let z = z0 + 2.2; z < z1 - 1.2; z += 4.6) {
      b.box('concrete', faceX + wSide * 0.06, 18, z, 0.18, wallH, 0.32);
      if (Math.random() < 0.5) b.pipe(faceX - wSide * 0.08, -14, z + 0.8, 36);
      if (Math.random() < 0.45) b.box('metal', faceX - wSide * 0.55, 11.5 + Math.random() * 14, z, 1.1, 0.18, 2.6);
      if (Math.random() < 0.35) b.eaveOverhang(faceX, wSide, 4.2 + Math.random() * 2.2, z + 1.0, 2.2 + Math.random() * 1.4);
      if (Math.random() < 0.35) b.yagiAntenna(faceX, wSide, 5.8 + Math.random() * 3.0, z + 2.0);
    }
    if (withAperture) {
      const az = z0 + len * 0.55;
      const ay = 4.2;
      b.box('concreteD', faceX - wSide * 0.06, ay, az, 0.16, 1.9, 1.5);
      b.box('warmWin', faceX - wSide * 0.09, ay, az, 0.08, 1.45, 1.15);
      b.light(faceX - wSide * 0.45, ay, az, 0xffd28c, 2.0, 1.1, 0.28);
    }
  };

  const cornerPad = (t: -1 | 1) => {
    const cx = -t * (r - hw) / 2;
    b.box('concrete', cx, -0.46, (r + hw) / 2, r + hw, 0.92, r + hw);
  };

  const zigZagStep = (
    approachL: number,
    outA: number,
    gap: number,
    drop: number,
    outB: number,
    isFirst: boolean,
    withBreak: boolean,
  ) => {
    const outTot = outA + gap + outB;

    sheerWall(isFirst ? -0.5 : -(r - hw), approachL + r + hw + wallT, false);
    ledge(approachL);
    b.run(approachL, { sp: 1.06, d0: 0.25, d1: 0.55 });

    cornerPad(wSide);
    b.arcTurn(wSide, r, 0.85);

    sheerWall(-(r + hw + wallT), outTot + (r - hw), true);
    ledge(outA);
    if (withBreak) {
      b.brokenEdge(outA, w, 0, 1, 0.65, 'concrete', { rubble: true, dangle: true, marker: true });
      b.brokenEdge(outA + gap, w, -drop, -1, 0.65, 'concrete', { rubble: true, dangle: false });
    }

    const target = b.at(0, -drop, outA + gap + 1.1);
    b.run(outA, { sp: 1.12, d0: 0.45, d1: 0.9, leapTarget: target });
    b.jump(gap, drop, 0.72 + diff * 0.4, { sp: 1.26 + diff * 0.2, target });

    ledge(outB);
    b.run(outB, { sp: 1.06, d0: 0.65, d1: 0.5 });

    const outTurn: -1 | 1 = -wSide as -1 | 1;
    cornerPad(outTurn);
    b.arcTurn(outTurn, r, 0.83);
  };

  // Only one of the two cloud-ledge gaps gets fractured; the other stays a crisp monumental cut
  const breakFirst = Math.random() < 0.5;
  zigZagStep(9.5, 3.2, 3.2 + diff * 2.2, 3.6 + diff * 1.1, 3.4, true, breakFirst);
  zigZagStep(8.5, 3.0, 2.8 + diff * 2.0, 2.4 + diff * 0.9, 3.2, false, !breakFirst && Math.random() < 0.6);

  const exitL = 8.0;
  sheerWall(-(r - hw), exitL + 0.5, false);
  ledge(exitL);
  b.run(exitL, { sp: 1.05, d0: 0.4, d1: 0.2 });
}

