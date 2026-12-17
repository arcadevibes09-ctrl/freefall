import { Builder } from './Builder';
import type { Zone } from './Builder';
import { HS } from '../core/Textures';
import { roofProp, windowsZ } from './Facade';

const INDOOR = new Set<Zone>(['house', 'subway', 'parking', 'atrium']);
const HIGH_OUTDOOR = new Set<Zone>(['leap', 'fire', 'bridge', 'construction', 'cloudwall']);

const catOf = (z: Zone): 'in' | 'high' | 'low' =>
  INDOOR.has(z) ? 'in' : HIGH_OUTDOOR.has(z) ? 'high' : 'low';

export function buildTransition(b: Builder, from: Zone, to: Zone, diff = 0): void {
  const f = catOf(from);
  const t = catOf(to);

  if (to === 'subway') { subwayThreshold(b, to, true); return; }
  if (from === 'subway') { subwayThreshold(b, to, false); return; }

  if (f === 'in' && t === 'in') {
    serviceVestibule(b, to);
    return;
  }

  if (f === 'high' && t === 'in') {
    roofLanding(b, to, diff);
    return;
  }

  if (f === 'low' && t === 'in') {
    if (to === 'house' && Math.random() < 0.55) windowDive(b, to, diff);
    else shopfrontEntry(b, to);
    return;
  }

  if (f === 'in' && t === 'high') {
    if (to === 'fire' || to === 'cloudwall' || Math.random() < 0.55) balconyDrop(b, to, diff);
    else windowDive(b, to, diff);
    return;
  }

  if (f === 'in' && t === 'low') {
    if (Math.random() < 0.6) shopfrontEntry(b, to);
    else balconyDrop(b, to, diff);
    return;
  }

  if (f === 'high' && t === 'high') {
    if (Math.random() < 0.55) launchSlope(b, to, diff);
    else roofLanding(b, to, diff);
    return;
  }

  if (f === 'high' && t === 'low') {
    roofLanding(b, to, diff);
    return;
  }

  if (f === 'low' && t === 'high') {
    exteriorStairUp(b, to);
    return;
  }

  vaultFence(b, to, diff);
}

function roofLanding(b: Builder, nextZone: Zone, diff: number): void {
  b.tag = 'ROOF LANDING';
  const w = 3.2, hw = w / 2;
  const edgeL = 1.6, gap = 3.0 + diff * 2.2, drop = 1.8 + diff * 0.9, roofL = 5.4;
  const jagged = Math.random() < 0.42;

  b.box('concreteD', 0, -0.14, edgeL / 2, w, 0.28, edgeL);
  b.railZ('metal', hw - 0.06, 0, 0.05, edgeL - 0.22);
  b.railZ('metal', -(hw - 0.06), 0, 0.05, edgeL - 0.22);
  if (jagged) {
    b.brokenEdge(edgeL, w, 0, 1, 0.3, 'concreteD', { railSides: [-1, 1], rubble: true, dangle: true, marker: true });
  } else {
    b.box('concreteD', 0, 0.03, edgeL - 0.06, w, 0.08, 0.14);
  }

  const zR0 = edgeL + gap;
  const yR = -drop;
  const roofW = w + 3.2;
  b.box('concreteD', 0, yR - 0.5, zR0 + roofL / 2, roofW, 1.0, roofL);
  b.box('concrete', 0, yR - 6.5, zR0 + roofL / 2, roofW - 0.4, 11.0, roofL - 0.3);
  windowsZ(b, zR0, -1, -(roofW / 2 - 0.5), roofW / 2 - 0.5, yR - 6.0, 5.4, { floors: 2, cols: 2, lit: 0.2 });
  for (const s of [-1, 1]) {
    b.box('concreteD', s * (roofW / 2 - 0.14), yR + 0.3, zR0 + roofL / 2, 0.28, 0.6, roofL);
  }
  if (jagged && Math.random() < 0.6) {
    b.brokenEdge(zR0, roofW - 0.6, yR, -1, 0.42, 'concreteD', { rubble: true, dangle: false });
  }
  roofProp(b, hw + 0.7, yR, zR0 + 1.8);

  const landTarget = b.at(0, yR, zR0 + 1.3);
  b.run(edgeL, { sp: 1.12, d0: 0.15, d1: 0.8, leapTarget: landTarget });
  b.jump(gap, drop, 0.72 + diff * 0.36, { sp: 1.24 + diff * 0.2, target: landTarget });

  const bulkStart = 3.0;
  const bulkL = roofL - bulkStart;
  const bw = 2.6, bh = 2.85;
  b.doorArch(bulkStart, bw + 0.8, bh + 0.3, 'concreteD', 'amber');
  for (const s of [-1, 1]) {
    b.box('concrete', s * (bw / 2 + 0.18), bh / 2, bulkStart + bulkL / 2, 0.36, bh + 0.2, bulkL);
  }
  b.box('concreteD', 0, bh + 0.14, bulkStart + bulkL / 2, bw + 0.72, 0.28, bulkL + 0.1);
  b.fluoro(0, bh - 0.06, bulkStart + bulkL * 0.55);

  b.run(bulkStart, { sp: 1.06 });
  b.zone = nextZone;
  b.run(bulkL, { sp: 0.96 });

  const n = 6, sRun = n * HS.tread, sDrop = n * HS.rise;
  const ang = Math.atan2(HS.rise, HS.tread);
  const lenH = Math.hypot(sRun, sDrop);
  for (const s of [-1, 1]) {
    b.box('concrete', s * (bw / 2 + 0.18), -sDrop / 2 + bh / 2, sRun / 2, 0.36, bh + sDrop + 0.6, sRun + 0.04);
  }
  b.box('concreteD', 0, -sDrop / 2 + bh + 0.14, sRun / 2, bw + 0.72, 0.24, lenH + 0.3, ang);
  b.flight(n, bw, 'concrete', { rail: 'metal', sp: 0.94 });
}

function subwayThreshold(b: Builder, nextZone: Zone, entering: boolean): void {
  b.tag = entering ? 'SUBWAY ENTRANCE' : 'SUBWAY EXIT';
  const w = 3.2, hw = w / 2, H = 3.25, n = 8;
  const sRun = n * HS.tread, sH = n * HS.rise;
  const lenH = Math.hypot(sRun, sH);

  if (entering) {
    b.box('concrete', 0, -0.1, 1.5, w, 0.2, 3.0);
    for (const s of [-1, 1]) b.railZ('metal', s * (hw - 0.06), 0, 0.1, 2.9);
    b.box('metal', hw - 0.06, 1.4, 2.8, 0.08, 2.8, 0.08);
    b.box('metal', -(hw - 0.06), 1.4, 2.8, 0.08, 2.8, 0.08);
    b.box('metal', 0, 2.8, 2.8, w, 0.1, 0.1);
    b.exitSign(0, 2.55, 2.74);
    b.lamp(hw + 0.25, 0, 2.2);
    b.run(3.0, { sp: 1.02 });

    b.zone = nextZone;
    b.doorArch(0.14, w + 0.8, H + 0.4, 'concreteD', 'exit');
    const ang = Math.atan2(HS.rise, HS.tread);
    for (const s of [-1, 1]) b.box('tile', s * (hw + 0.18), -sH / 2 + H / 2, sRun / 2, 0.36, H + sH + 0.8, sRun + 0.04);
    b.box('concreteD', 0, -sH / 2 + H + 0.16, sRun / 2, w + 0.72, 0.24, lenH + 0.3, ang);
    b.fluoro(0, -sH * 0.5 + H - 0.04, sRun * 0.5);
    b.flight(n, w, 'tile', { rail: 'metal', sp: 0.94 });

    b.box('tile', 0, -0.08, 0.8, w, 0.16, 1.6);
    b.box('concreteD', 0, H + 0.12, 0.8, w + 0.6, 0.24, 1.6);
    for (const s of [-1, 1]) b.box('tile', s * (hw + 0.18), H / 2, 0.8, 0.36, H + 0.6, 1.6);
    b.run(1.6, { sp: 0.98 });
  } else {
    b.box('tile', 0, -0.08, 0.8, w, 0.16, 1.6);
    b.box('concreteD', 0, H + 0.12, 0.8, w + 0.6, 0.24, 1.6);
    for (const s of [-1, 1]) b.box('tile', s * (hw + 0.18), H / 2, 0.8, 0.36, H + 0.6, 1.6);
    b.doorArch(1.4, w + 0.8, H + 0.4, 'concreteD', 'exit');
    b.run(1.6, { sp: 0.96 });

    const angUp = -Math.atan2(HS.rise, HS.tread);
    for (const s of [-1, 1]) b.box('tile', s * (hw + 0.18), sH / 2 + H / 2, sRun / 2, 0.36, H + sH + 0.8, sRun + 0.04);
    b.box('concreteD', 0, sH / 2 + H + 0.16, sRun / 2, w + 0.72, 0.24, lenH + 0.3, angUp);
    b.fluoro(0, sH * 0.5 + H - 0.04, sRun * 0.5);
    b.flight(n, w, 'tile', { rise: -HS.rise, rail: 'metal', sp: 0.92 });

    b.zone = nextZone;
    b.box('concrete', 0, -0.1, 1.3, w, 0.2, 2.6);
    for (const s of [-1, 1]) b.railZ('metal', s * (hw - 0.06), 0, 0.1, 2.5);
    b.lamp(hw + 0.25, 0, 1.2);
    b.run(2.6, { sp: 1.02 });
  }
}

function shopfrontEntry(b: Builder, nextZone: Zone): void {
  b.tag = 'ENTRANCE';
  const w = 3.2, hw = w / 2, H = 3.1, L = 4.4;

  b.doorArch(0.25, 11.6, H + 1.8, 'concreteD', 'amber');
  b.box('concrete', 0, -0.1, L / 2, w, 0.2, L);
  b.box('concreteD', 0, H + 0.12, L / 2, w + 0.7, 0.24, L);
  for (const s of [-1, 1]) b.box('concrete', s * (hw + 0.18), H / 2, L / 2, 0.36, H + 0.6, L);
  b.fluoro(0, H - 0.04, L * 0.5);

  b.run(L * 0.5, { sp: 0.98 });
  b.zone = nextZone;
  b.doorArch(L * 0.5 - 0.25, 11.6, H + 1.4, 'concreteD', 'exit');
  b.run(L * 0.5, { sp: 0.98 });
}

function exteriorStairUp(b: Builder, nextZone: Zone): void {
  b.tag = 'OVERPASS STAIR';
  const w = 3.0, hw = w / 2, n = 8;
  const sRun = n * HS.tread, sH = n * HS.rise;

  b.box('concrete', 0, -0.14, 0.9, w, 0.28, 1.8);
  for (const s of [-1, 1]) b.railZ('metal', s * (hw - 0.06), 0, 0.1, 1.7);
  b.lamp(hw - 0.12, 0, 1.4);
  b.run(1.8, { sp: 1.0 });

  b.box('concreteD', 0, sH / 2 - 2.6, sRun / 2, w - 0.1, 5.0 + sH, sRun);
  b.flight(n, w, 'concrete', { rise: -HS.rise, rail: 'metal', sp: 0.94 });

  b.zone = nextZone;
  b.box('concreteD', 0, -0.14, 1.1, w, 0.28, 2.2);
  for (const s of [-1, 1]) b.railZ('metal', s * (hw - 0.06), 0, 0.1, 2.1);
  b.run(2.2, { sp: 1.04 });
}

function launchSlope(b: Builder, nextZone: Zone, diff: number): void {
  b.tag = 'LAUNCH SLOPE';
  const w = 3.2, hw = w / 2;
  const flatA = 2.0, rampL = 3.6, rampRise = 1.4;
  const gap = 4.4 + diff * 3.0, drop = 2.4 + diff * 1.1;
  const rampDiag = Math.hypot(rampL, rampRise);
  const rampAng = -Math.atan2(rampRise, rampL);

  b.box('concreteD', 0, -0.14, flatA / 2, w, 0.28, flatA);
  b.railZ('metal', hw - 0.06, 0, 0.05, flatA);
  b.railZ('metal', -(hw - 0.06), 0, 0.05, flatA);
  b.run(flatA, { sp: 1.14 });

  b.box('concrete', 0, rampRise / 2 - 0.14, rampL / 2, w, 0.28, rampDiag, rampAng);
  b.box('concreteD', 0, rampRise / 2 - 0.65, rampL / 2, w - 0.4, 0.9, rampL);
  for (const s of [-1, 1]) {
    b.box('metal', s * (hw - 0.05), rampRise / 2 + 0.45, rampL / 2, 0.08, 0.95, rampL);
  }
  if (Math.random() < 0.28) {
    b.brokenEdge(rampL, w, rampRise, 1, 0.28, 'concrete', { rubble: false, dangle: true, marker: true });
  } else {
    b.box('stripe', 0, rampRise + 0.015, rampL - 0.08, w - 0.4, 0.025, 0.1);
  }

  const landTarget = b.at(0, rampRise - drop, rampL + gap + 1.4);
  b.run(rampL, { dy: rampRise, sp: 1.28 + diff * 0.1, d0: 0.2, d1: 0.95, leapTarget: landTarget });
  b.jump(gap, drop, 0.98 + diff * 0.45, { sp: 1.34 + diff * 0.22, target: landTarget });
  b.zone = nextZone;
}

function windowDive(b: Builder, nextZone: Zone, diff: number): void {
  b.tag = 'WINDOW DIVE';
  const w = 3.4, wallZ = 2.6;
  const sillH = 0.72, topH = 3.35, winW = 2.2;
  const sideW = 4.7;
  const wallTop = 7.4;

  b.box('concrete', 0, -0.14, 1.3, w, 0.28, 2.6);

  for (const s of [-1, 1]) {
    b.box('wallA', s * (winW / 2 + sideW / 2), (wallTop - 2.0) / 2, wallZ, sideW, wallTop + 2.0, 0.55);
    b.box('wood', s * (winW / 2 - 0.04), (sillH + topH) / 2, wallZ, 0.08, topH - sillH, 0.64);
    b.box('wood', s * (winW / 2 + 0.32), (sillH + topH) / 2, wallZ - 0.34, 0.5, topH - sillH - 0.2, 0.06, 0, s * 0.45);
    b.box('windowDark', s * 3.55, 1.8, wallZ - 0.3, 1.1, 1.4, 0.06);
    b.box('concreteD', s * 3.55, 1.06, wallZ - 0.32, 1.26, 0.1, 0.14);
  }
  b.box('wallA', 0, sillH / 2 - 1.0, wallZ, winW, sillH + 2.0, 0.55);
  b.box('concreteD', 0, sillH + 0.03, wallZ, winW + 0.2, 0.1, 0.68);
  b.box('wallA', 0, (topH + wallTop) / 2, wallZ, winW, wallTop - topH, 0.55);
  b.box('concreteD', 0, topH - 0.04, wallZ, winW + 0.2, 0.12, 0.66);
  b.box('concreteD', 0, wallTop + 0.12, wallZ, winW + sideW * 2 + 0.2, 0.24, 0.68);
  windowsZ(b, wallZ - 0.28, -1, -5.0, 5.0, 3.6, 3.6, { floors: 1, cols: 3, lit: 0.2 });

  b.box('lampGlow', 0, topH + 0.14, wallZ - 0.32, 0.72, 0.07, 0.06);
  b.light(0, topH - 0.1, wallZ - 0.5, 0x8ad8ff, 1.8, 0.7, 0.22);

  b.box('concrete', 0, -0.14, wallZ + 1.3, w, 0.28, 2.6);

  b.run(1.1, { sp: 1.08 });
  b.jump(2.9 + diff * 0.4, 0, 1.18, { sw: [0.55, nextZone], sp: 1.22 + diff * 0.16 });
  b.run(Math.max(0.6, 1.0 - diff * 0.4), { sp: 1.04 });
}

function vaultFence(b: Builder, nextZone: Zone, diff: number): void {
  b.tag = 'FENCE VAULT';
  const w = 3.4, hw = w / 2, fenceZ = 2.6;

  b.box('concreteD', 0, -0.14, 2.6, w, 0.28, 5.2);
  b.railZ('metal', hw - 0.06, 0, 0.05, 5.15);
  b.railZ('metal', -(hw - 0.06), 0, 0.05, 5.15);

  b.box('stripe', 0, 0.92, fenceZ, w - 0.16, 0.06, 0.06);
  b.box('metal', 0, 0.48, fenceZ, w - 0.16, 0.05, 0.05);
  for (let x = -1.3; x <= 1.35; x += 0.65) {
    b.box('metal', x, 0.46, fenceZ, 0.05, 0.92, 0.05);
  }
  b.light(0, 1.08, fenceZ, 0x58c4ff, 1.2, 0.55, 0.18);

  const jDist = 2.6 + diff * 0.6;
  const pre = (5.2 - jDist) * 0.5;
  b.run(pre, { sp: 1.12 });
  b.jump(jDist, 0, 1.22 + diff * 0.12, { sw: [0.55, nextZone], sp: 1.24 + diff * 0.16 });
  b.run(pre, { sp: 1.06 });
}

function balconyDrop(b: Builder, nextZone: Zone, diff: number): void {
  b.tag = 'BALCONY DROP';
  const w = 3.2, hw = w / 2, balL = 2.8, gap = 3.0 + diff * 2.0, drop = 1.9 + diff * 0.9;

  b.doorArch(0.3, 11.6, 4.6, 'concrete', 'exit');
  b.box('concreteD', 0, -0.14, balL / 2, w, 0.28, balL);
  b.railZ('metal', hw - 0.06, 0, 0.35, balL - 0.2);
  b.railZ('metal', -(hw - 0.06), 0, 0.35, balL - 0.2);
  b.railX('metal', 0.92, hw - 0.06, 0, balL - 0.08);
  b.railX('metal', -(hw - 0.06), -0.82, 0, balL - 0.08);
  if (Math.random() < 0.42) {
    b.brokenEdge(balL, 2.0, 0, 1, 0.28, 'concreteD', { rubble: true, dangle: true, marker: true });
  }

  const landTarget = b.at(0, -drop, balL + gap + 1.1);
  b.run(balL, { sp: 1.06, d0: 0.1, d1: 0.85, leapTarget: landTarget });
  b.jump(gap, drop, 0.52 + diff * 0.32, { sp: 1.24 + diff * 0.2, target: landTarget });
  b.zone = nextZone;
}

function serviceVestibule(b: Builder, nextZone: Zone): void {
  b.tag = 'THRESHOLD';
  const w = 3.2, hw = w / 2, H = 3.1, L = 4.2;

  b.doorArch(0.25, 11.6, H + 1.6, 'concrete', 'amber');
  b.box('concrete', 0, -0.1, L / 2, w, 0.2, L);
  b.box('concreteD', 0, H + 0.12, L / 2, w + 0.7, 0.24, L);
  for (const s of [-1, 1]) {
    b.box('concrete', s * (hw + 0.18), H / 2, L / 2, 0.36, H + 0.6, L);
  }
  b.fluoro(0, H - 0.04, L * 0.5);
  b.doorArch(L - 0.25, 11.6, H + 1.6, 'concrete', 'exit');

  b.run(L * 0.5, { sp: 0.96 });
  b.zone = nextZone;
  b.run(L * 0.5, { sp: 0.98 });
}
