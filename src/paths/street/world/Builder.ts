import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, HS } from '../core/Textures';
import type { MatName } from '../core/Textures';
import { getCarParts } from './CarMesh';


export type Zone =
  | 'house'
  | 'street'
  | 'fire'
  | 'parking'
  | 'subway'
  | 'leap'
  | 'bridge'
  | 'construction'
  | 'atrium'
  | 'canal'
  | 'cloudwall';

export type SurfaceMat = 'concrete' | 'asphalt' | 'metal' | 'tile' | 'wood' | 'roof';

export interface LightSpot {
  p: THREE.Vector3;
  color: number;
  intensity: number;
}

export interface PathPt {
  p: THREE.Vector3;
  air: boolean;
  st: boolean;
  zone: Zone;
  mat: SurfaceMat;
  sp: number;
  danger: number;
  leapTarget: THREE.Vector3 | null;
  tag: string;
}

interface PendingBox {
  mat: THREE.Material;
  geo: THREE.BufferGeometry;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  half: THREE.Vector3;
}

const V = THREE.Vector3;
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _invQ = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _tmp = new THREE.Vector3();
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

function normalizeGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') g.deleteAttribute(key);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  return g;
}

export class Builder {
  c = new V(0, 60, 0);
  a = 0;
  zone: Zone = 'street';
  surface: SurfaceMat = 'asphalt';
  tag = 'STREET';
  pts: PathPt[] = [];
  lightSpots: LightSpot[] = [];
  totalDist = 0;

  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private pendingBoxes: PendingBox[] = [];
  private flushPtStart = 0;

  dir() { return new V(Math.sin(this.a), 0, -Math.cos(this.a)); }
  left() { return new V(-Math.cos(this.a), 0, -Math.sin(this.a)); }

  at(x: number, y: number, z: number): THREE.Vector3 {
    const v = this.c.clone()
      .addScaledVector(this.left(), x)
      .addScaledVector(this.dir(), z);
    v.y += y;
    return v;
  }

  box(
    m: MatName,
    x: number, y: number, z: number,
    w: number, h: number, l: number,
    rx = 0, ry = 0, rz = 0,
  ): this {
    const mat = M[m];
    const wp = this.at(x, y, z);
    _e.set(rx, Math.PI - this.a + ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _s.set(w, h, l);
    _p.copy(wp);
    _m.compose(_p, _q, _s);

    const g = normalizeGeo(UNIT_BOX);
    g.applyMatrix4(_m);
    this.pendingBoxes.push({
      mat,
      geo: g,
      p: wp,
      q: _q.clone(),
      half: new V(Math.abs(w) * 0.5, Math.abs(h) * 0.5, Math.abs(l) * 0.5),
    });
    return this;
  }

  geo(m: MatName, raw: THREE.BufferGeometry, x = 0, y = 0, z = 0): this {
    const mat = M[m];
    const g = normalizeGeo(raw);
    raw.dispose();
    const wp = this.at(x, y, z);
    const rot = new THREE.Matrix4().makeRotationY(Math.PI - this.a);
    const tr = new THREE.Matrix4().makeTranslation(wp.x, wp.y, wp.z);
    g.applyMatrix4(rot);
    g.applyMatrix4(tr);
    let b = this.buckets.get(mat);
    if (!b) { b = []; this.buckets.set(mat, b); }
    b.push(g);
    return this;
  }

  /** Registers a real dynamic light source (no floating billboard sprite dots). */
  light(
    x: number,
    y: number,
    z: number,
    color: number,
    intensity = 2.6,
    _haloScale = 0,
    _haloOpacity = 0,
  ): this {
    const p = this.at(x, y, z);
    this.lightSpots.push({ p, color, intensity });
    while (this.lightSpots.length > 64) this.lightSpots.shift();
    return this;
  }

  private hitsCorridor(box: PendingBox, samples: THREE.Vector3[]): boolean {
    if (box.half.y < 0.14 || (box.half.x < 0.08 && box.half.z < 0.08)) return false;
    _invQ.copy(box.q).invert();
    const r = 0.44;
    const hx = box.half.x + r;
    const hy = box.half.y + 0.1;
    const hz = box.half.z + r;

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      for (let k = 0; k < 2; k++) {
        const dy = k === 0 ? 0.88 : 1.52;
        _tmp.set(s.x - box.p.x, s.y + dy - box.p.y, s.z - box.p.z).applyQuaternion(_invQ);
        if (Math.abs(_tmp.x) < hx && Math.abs(_tmp.y) < hy && Math.abs(_tmp.z) < hz) {
          return true;
        }
      }
    }
    return false;
  }

  flush(): THREE.Group {
    const startIdx = Math.max(0, this.flushPtStart - 28);
    const samples: THREE.Vector3[] = [];
    for (let i = startIdx; i < this.pts.length; i++) {
      const a = this.pts[i].p;
      samples.push(a);
      if (i + 1 < this.pts.length) {
        const b = this.pts[i + 1].p;
        samples.push(new V((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5));
      }
    }
    this.flushPtStart = this.pts.length;

    for (const pb of this.pendingBoxes) {
      if (this.hitsCorridor(pb, samples)) {
        pb.geo.dispose();
        continue;
      }
      let arr = this.buckets.get(pb.mat);
      if (!arr) { arr = []; this.buckets.set(pb.mat, arr); }
      arr.push(pb.geo);
    }
    this.pendingBoxes = [];

    const grp = new THREE.Group();
    for (const [mat, geos] of this.buckets) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      for (const x of geos) x.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.matrixAutoUpdate = false;
      grp.add(mesh);
    }
    this.buckets.clear();
    return grp;
  }

  // ---------------------------------------------------------------- path helpers
  pt(
    x: number, y: number, z: number,
    air = false, st = false, sp = 1, danger = 0,
    leapTarget: THREE.Vector3 | null = null,
  ): void {
    const p = this.at(x, y, z);
    if (this.pts.length) {
      this.totalDist += p.distanceTo(this.pts[this.pts.length - 1].p);
    }
    this.pts.push({
      p,
      air,
      st,
      zone: this.zone,
      mat: this.surface,
      sp,
      danger,
      leapTarget,
      tag: this.tag,
    });
  }

  move(z: number, dy = 0): void {
    this.c.copy(this.at(0, dy, z));
  }

  arcTurn(turnDir: -1 | 1, r: number, sp = 0.88): void {
    const segs = 8;
    for (let i = 1; i <= segs; i++) {
      const th = (i / segs) * (Math.PI / 2);
      const lx = -turnDir * r * (1 - Math.cos(th));
      const lz = r * Math.sin(th);
      this.pt(lx, 0, lz, false, false, sp, 0);
    }
    this.c.copy(this.at(-turnDir * r, 0, r));
    this.a += turnDir * (Math.PI / 2);
  }

  run(
    len: number,
    o: { x0?: number; x1?: number; dy?: number; sp?: number; d0?: number; d1?: number; leapTarget?: THREE.Vector3 | null } = {},
  ): void {
    const x0 = o.x0 ?? 0, x1 = o.x1 ?? x0, dy = o.dy ?? 0, sp = o.sp ?? 1;
    const d0 = o.d0 ?? 0, d1 = o.d1 ?? d0;
    const n = Math.max(1, Math.ceil(len / 0.85));
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const su = u * u * (3 - 2 * u);
      this.pt(x0 + (x1 - x0) * su, dy * u, len * u, false, false, sp, d0 + (d1 - d0) * u, o.leapTarget ?? null);
    }
    this.move(len, dy);
  }

  jump(
    gap: number,
    drop: number,
    apex: number,
    o: { sw?: [number, Zone]; sp?: number; target?: THREE.Vector3 | null } = {},
  ): void {
    const sp = o.sp ?? (1.26 + Math.min(0.28, gap * 0.032));
    const yEnd = -drop;
    const yPeak = Math.max(0, yEnd) + Math.max(0.26, apex);
    const g = 17.5;
    const v0 = Math.sqrt(2 * g * yPeak);
    const tUp = v0 / g;
    const tDown = Math.sqrt(Math.max(0.001, (2 * (yPeak - yEnd)) / g));
    const T = tUp + tDown;
    const target = o.target ?? this.at(0, yEnd, gap + 1.3);

    const segs = 22;
    for (let k = 1; k <= segs; k++) {
      const u = k / segs;
      const t = u * T;
      if (o.sw && u >= o.sw[0]) this.zone = o.sw[1];
      this.pt(0, v0 * t - 0.5 * g * t * t, gap * u, true, false, sp, 1.0, target);
    }
    this.move(gap, yEnd);
  }

  /** Low charcoal curb/step barrier with matte cap and recessed blue light strip. */
  barrier(z: number, w: number, h = 0.5): void {
    const bw = Math.max(1.3, w - 0.36);
    this.box('concreteD', 0, h * 0.48, z, bw, h * 0.96, 0.42);
    this.box('concreteD', 0, h + 0.015, z, bw + 0.04, 0.035, 0.46);
    this.box('stripe', 0, h - 0.04, z - 0.215, bw - 0.08, 0.032, 0.025);
    this.light(0, h - 0.14, z - 0.65, 0x3a9ce0, 0.9, 0);
  }

  flight(
    n: number,
    w: number,
    mat: MatName,
    o: {
      rise?: number;
      tread?: number;
      rail?: MatName;
      railSides?: number[];
      stringers?: boolean;
      sp?: number;
    } = {},
  ): void {
    const rise = o.rise ?? HS.rise;
    const tread = o.tread ?? HS.tread;
    const th = Math.abs(rise) + 0.04;
    const ang = Math.atan2(rise, tread);
    const len = n * Math.hypot(tread, rise);
    const ym = (-rise * n) / 2 + rise / 2;
    const zm = (n * tread) / 2;
    const sp = o.sp ?? (rise > 0 ? 0.94 : 0.9);

    for (let i = 0; i < n; i++) {
      const sy = -rise * i;
      const sz = (i + 0.5) * tread;
      this.box(mat, 0, sy - th / 2, sz, w, th, tread);
      this.pt(0, sy, sz, false, true, sp, 0);
    }

    if (o.stringers) {
      for (const s of [-1, 1]) {
        this.box('metal', s * (w / 2 + 0.03), ym - 0.14, zm, 0.07, 0.28, len, ang);
      }
    }
    if (o.rail) {
      for (const s of o.railSides ?? [-1, 1]) {
        const rx = s * (w / 2 - 0.05);
        this.box(o.rail, rx, ym + HS.railH, zm, HS.railW, HS.railW, len, ang);
        this.box(o.rail, rx, ym + HS.railH * 0.55, zm, HS.railW * 0.65, HS.railW * 0.65, len, ang);
        for (let i = 0; i < n; i += 3) {
          this.box(o.rail, rx, -rise * i + HS.railH / 2, (i + 0.5) * tread, HS.railW * 0.8, HS.railH, HS.railW * 0.8);
        }
      }
    }
    this.move(n * tread, -rise * n);
  }

  // ---------------------------------------------------------------- Broken Edge & Debris Kit
  brokenEdge(
    z: number,
    w: number,
    y = 0,
    dirSign: 1 | -1 = 1,
    thick = 0.34,
    mat: MatName = 'concreteD',
    o: { railSides?: (-1 | 1)[]; rubble?: boolean; dangle?: boolean; marker?: boolean } = {},
  ): void {
    const hw = w / 2;
    const pieces = Math.max(2, Math.min(3, Math.round(w / 1.2)));
    const slotW = w / pieces;
    const tiltIdx = Math.floor(Math.random() * pieces);

    for (let i = 0; i < pieces; i++) {
      if (pieces >= 3 && i === (tiltIdx + 1) % pieces && Math.random() < 0.55) continue;
      const cx = -hw + (i + 0.5) * slotW + (Math.random() - 0.5) * 0.16;
      const tw = slotW * (0.52 + Math.random() * 0.34);
      const tl = 0.2 + Math.random() * 0.52;
      const th = thick * (0.55 + Math.random() * 0.4);
      const isTilted = i === tiltIdx;
      const rx = isTilted ? dirSign * (0.2 + Math.random() * 0.18) : (Math.random() - 0.5) * 0.06;
      const ry = (Math.random() - 0.5) * 0.18;
      const dropY = isTilted ? -0.08 : -0.02;

      this.box(
        Math.random() < 0.45 ? 'concrete' : mat,
        cx,
        y - th * 0.5 + dropY,
        z + dirSign * (tl * 0.42),
        tw,
        th,
        tl,
        rx,
        ry,
        (Math.random() - 0.5) * 0.08,
      );
    }

    const rods = Math.max(2, Math.round(w * 0.85));
    for (let i = 0; i < rods; i++) {
      const rxPos = (Math.random() - 0.5) * (w - 0.4);
      const rodLen = 0.3 + Math.random() * 0.65;
      const ryOff = -0.08 - Math.random() * Math.max(0.12, thick * 0.55);
      const bendDown = dirSign * (0.1 + Math.random() * 0.3);
      const bendSide = (Math.random() - 0.5) * 0.28;
      this.box('metal', rxPos, y + ryOff, z + dirSign * (rodLen * 0.46), 0.03, 0.03, rodLen, bendDown, bendSide);
    }

    const beamSide: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
    if (Math.random() < 0.65) {
      const beamLen = 0.55 + Math.random() * 0.5;
      this.box(
        'metal',
        beamSide * (hw * 0.52),
        y - thick - 0.06,
        z + dirSign * (beamLen * 0.42),
        0.14,
        0.16,
        beamLen,
        dirSign * 0.08,
        beamSide * 0.05,
      );
    }

    if (o.railSides) {
      for (const s of o.railSides) {
        if (Math.random() < 0.4) continue;
        const rl = 0.34 + Math.random() * 0.42;
        this.box(
          'metal',
          s * (hw - 0.08),
          y + HS.railH - 0.14,
          z + dirSign * (rl * 0.42),
          HS.railW,
          HS.railW,
          rl,
          dirSign * (0.24 + Math.random() * 0.2),
          s * 0.14,
        );
      }
    }

    if (o.dangle ?? Math.random() < 0.45) {
      const dx = -beamSide * (hw * (0.35 + Math.random() * 0.4));
      this.dangleWire(dx, y - thick * 0.5, z + dirSign * 0.24, 1.2 + Math.random() * 1.4, false);
    }

    if (o.marker) {
      const ms = -beamSide;
      this.box('stripe', ms * (hw - 0.42), y + 0.015, z - dirSign * 0.14, 0.48, 0.025, 0.06);
      this.light(ms * (hw - 0.42), y + 0.14, z - dirSign * 0.14, 0x3a9ce0, 0.9, 0);
    }

    if (o.rubble ?? true) {
      this.rubble(z - dirSign * 0.75, w, y, 2);
    }
  }

  rubble(zCenter: number, w: number, y = 0, count = 3): void {
    const hw = w / 2;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const rx = side * (0.5 + Math.random() * Math.max(0.2, hw - 0.7));
      const rz = zCenter + (Math.random() - 0.5) * 1.3;
      const cw = 0.12 + Math.random() * 0.18;
      const ch = 0.06 + Math.random() * 0.09;
      const cl = 0.12 + Math.random() * 0.2;
      this.box(
        Math.random() < 0.5 ? 'concrete' : 'concreteD',
        rx,
        y + ch * 0.45,
        rz,
        cw,
        ch,
        cl,
        (Math.random() - 0.5) * 0.18,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.18,
      );
    }
  }

  // ---------------------------------------------------------------- Architectural Lighting & Asymmetric Kit
  wallLamp(faceX: number, side: -1 | 1, y: number, z: number, warm = true): void {
    const out = -side;
    const mat: MatName = warm ? 'warmLamp' : 'lampGlow';
    const col = warm ? 0xffae4a : 0x9cd4f5;
    this.box('metal', faceX + out * 0.10, y + 0.08, z, 0.20, 0.05, 0.14);
    this.box('metal', faceX + out * 0.22, y + 0.09, z, 0.22, 0.09, 0.22);
    this.box(mat, faceX + out * 0.22, y + 0.005, z, 0.16, 0.08, 0.16);
    this.light(faceX + out * 0.42, y - 0.28, z, col, warm ? 3.8 : 2.6, 0);
  }

  yagiAntenna(faceX: number, side: -1 | 1, y: number, z: number): void {
    const out = -side;
    const tilt = (Math.random() - 0.5) * 0.22;
    this.box('metal', faceX + out * 0.85, y, z, 1.7, 0.035, 0.035, 0, 0, tilt);
    for (let i = 0; i < 4; i++) {
      const dist = 0.5 + i * 0.34;
      const span = 0.95 - i * 0.16;
      this.box('metal', faceX + out * dist, y + dist * Math.sin(tilt) * out, z, 0.025, 0.025, span);
    }
  }

  dangleWire(x: number, yTop: number, z: number, dropLen: number, withBox = false): void {
    this.box('metal', x, yTop - dropLen / 2, z, 0.022, dropLen, 0.022);
    if (withBox) {
      this.box('concreteD', x, yTop - dropLen - 0.22, z, 0.38, 0.44, 0.26, 0, (Math.random() - 0.5) * 0.4);
    }
  }

  underSlabAC(x: number, yUnder: number, z: number, side: -1 | 1): void {
    const out = -side;
    this.box('metalPaint', x, yUnder - 0.34, z, 0.52, 0.44, 0.72);
    this.box('windowDark', x + out * 0.27, yUnder - 0.34, z, 0.03, 0.3, 0.48);
    this.box('metal', x, yUnder - 0.06, z - 0.28, 0.46, 0.14, 0.04);
    this.box('metal', x, yUnder - 0.06, z + 0.28, 0.46, 0.14, 0.04);
    this.box('metal', x - out * 0.35, yUnder - 0.48, z + 0.12, 0.42, 0.04, 0.04, 0, 0, side * 0.38);
  }

  eaveOverhang(faceX: number, side: -1 | 1, y: number, z: number, len: number): void {
    const out = -side;
    const depth = 0.65 + Math.random() * 0.4;
    this.box('metal', faceX + out * (depth / 2), y, z, depth, 0.08, len, 0, 0, -side * 0.24);
    for (const s of [-1, 1]) {
      this.box('metal', faceX + out * (depth * 0.35), y - 0.22, z + s * (len * 0.38), depth * 0.7, 0.05, 0.05, 0, 0, side * 0.6);
    }
  }

  megaChain(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, links = 8): void {
    const p1 = new THREE.Vector3(x1, y1, z1);
    const p2 = new THREE.Vector3(x2, y2, z2);
    const delta = p2.clone().sub(p1);
    const step = delta.length() / links;
    const dir = delta.clone().normalize();
    const yaw = Math.atan2(dir.x, dir.z);
    const pitch = -Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));

    for (let i = 0; i < links; i++) {
      const t = (i + 0.5) / links;
      const pos = p1.clone().lerp(p2, t);
      const roll = i % 2 === 0 ? 0.15 : Math.PI / 2 + 0.15;
      const linkLen = step * 1.18;
      const ringW = 0.72;
      const bar = 0.16;

      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
      const addBar = (lx: number, ly: number, lz: number, bw: number, bh: number, bl: number) => {
        const off = new THREE.Vector3(lx, ly, lz).applyQuaternion(q);
        const wp = this.at(pos.x + off.x, pos.y + off.y, pos.z + off.z);
        const g = normalizeGeo(UNIT_BOX);
        const mq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI - this.a, 0, 'YXZ')).multiply(q);
        _m.compose(wp, mq, _s.set(bw, bh, bl));
        g.applyMatrix4(_m);
        const mat = M.concreteD;
        let b = this.buckets.get(mat);
        if (!b) { b = []; this.buckets.set(mat, b); }
        b.push(g);
      };
      addBar(ringW / 2, 0, 0, bar, bar, linkLen);
      addBar(-ringW / 2, 0, 0, bar, bar, linkLen);
      addBar(0, 0, linkLen / 2, ringW + bar, bar, bar);
      addBar(0, 0, -linkLen / 2, ringW + bar, bar, bar);
    }
  }

  // ---------------------------------------------------------------- reusable props
  railZ(mat: MatName, x: number, y: number, z0: number, z1: number): void {
    const len = Math.abs(z1 - z0);
    if (len < 0.2) return;
    const zm = (z0 + z1) / 2;
    this.box(mat, x, y + HS.railH, zm, HS.railW, HS.railW, len);
    this.box(mat, x, y + HS.railH * 0.55, zm, HS.railW * 0.65, HS.railW * 0.65, len);
    const posts = Math.max(2, Math.round(len / 1.1));
    for (let i = 0; i <= posts; i++) {
      this.box(mat, x, y + HS.railH / 2, z0 + ((z1 - z0) * i) / posts, HS.railW, HS.railH, HS.railW);
    }
  }

  railX(mat: MatName, x0: number, x1: number, y: number, z: number): void {
    const len = Math.abs(x1 - x0);
    if (len < 0.2) return;
    const xm = (x0 + x1) / 2;
    this.box(mat, xm, y + HS.railH, z, len, HS.railW, HS.railW);
    this.box(mat, xm, y + HS.railH * 0.55, z, len, HS.railW * 0.65, HS.railW * 0.65);
    const posts = Math.max(2, Math.round(len / 0.9));
    for (let i = 0; i <= posts; i++) {
      this.box(mat, x0 + ((x1 - x0) * i) / posts, y + HS.railH / 2, z, HS.railW, HS.railH, HS.railW);
    }
  }

  /** Recessed window with 3D jambs & backing plate strictly behind the glass (zero Z-fighting). */
  sideWindow(faceX: number, side: -1 | 1, ySill: number, z: number, lit: boolean, balcony = false, shutter = false): void {
    const out = -side;
    const isWarm = Math.random() < 0.72;
    const mat: MatName = lit ? (isWarm ? 'warmWin' : 'windowGlow') : 'windowDark';
    const yc = ySill + HS.windowH / 2;

    this.box('metal', faceX + out * 0.025, yc, z, 0.05, HS.windowH + 0.08, HS.windowW + 0.08);
    this.box(mat, faceX + out * 0.072, yc, z, 0.025, HS.windowH - 0.08, HS.windowW - 0.08);
    for (const s of [-1, 1]) {
      this.box('concreteD', faceX + out * 0.06, yc, z + s * (HS.windowW * 0.5 + 0.02), 0.12, HS.windowH + 0.08, 0.07);
    }
    this.box('concreteD', faceX + out * 0.07, ySill + HS.windowH + 0.06, z, 0.16, 0.08, HS.windowW + 0.2);
    this.box('concreteD', faceX + out * 0.08, ySill - 0.05, z, 0.18, 0.08, HS.windowW + 0.2);
    if (lit && ySill < 3.4) {
      this.light(faceX + out * 0.42, yc, z, isWarm ? 0xffb25e : 0x7cb8de, isWarm ? 2.6 : 1.8, 0);
    }
    if (balcony && ySill >= 3.2) {
      this.box('metal', faceX + out * 0.34, ySill - 0.12, z, 0.58, 0.06, 1.2);
    }
    if (shutter) {
      this.box('wood', faceX + out * 0.09, yc, z + 0.52, 0.04, HS.windowH, 0.42);
    }
  }

  lamp(x: number, y: number, z: number, warm = false): void {
    const arm = x >= 0 ? -1 : 1;
    const hx = x + arm * 0.44;
    const hy = y + HS.lampH - 0.04;
    this.box('metal', x, y + HS.lampH / 2, z, 0.07, HS.lampH, 0.07);
    this.box('metal', x + arm * 0.22, y + HS.lampH - 0.03, z, 0.48, 0.06, 0.06);
    this.box('metal', hx, hy - 0.02, z, 0.26, 0.08, 0.20);
    this.box(warm ? 'warmLamp' : 'lampGlow', hx, hy - 0.09, z, 0.18, 0.06, 0.14);
    this.light(hx, hy - 0.34, z, warm ? 0xffb255 : 0x9cd4f5, warm ? 3.6 : 2.8, 0);
  }

  fluoro(x: number, y: number, z: number, alongZ = false): void {
    this.box('metal', x, y + 0.035, z, alongZ ? 0.14 : 1.34, 0.04, alongZ ? 1.34 : 0.14);
    this.box('tubeGlow', x, y, z, alongZ ? 0.10 : 1.26, 0.04, alongZ ? 1.26 : 0.10);
    this.light(x, y - 0.28, z, 0xcce6fa, 2.8, 0);
  }

  exitSign(x: number, y: number, z: number, sideWall = false): void {
    this.box('metal', x, y, z, sideWall ? 0.07 : 0.48, 0.22, sideWall ? 0.48 : 0.07);
    this.box('exitSign', x, y, z, sideWall ? 0.095 : 0.40, 0.14, sideWall ? 0.40 : 0.095);
    this.light(x, y - 0.12, z, 0x5cc4d4, 1.5, 0);
  }

  doorArch(z: number, wallW: number, wallH: number, mat: MatName, glow: 'amber' | 'exit' | 'none' = 'amber'): void {
    const hw = 2.1, hh = 2.55;
    const sw = Math.max(0.32, (wallW - hw) / 2);
    for (const s of [-1, 1]) {
      this.box(mat, s * (hw / 2 + sw / 2), wallH / 2 - 0.3, z, sw, wallH + 0.6, 0.32);
    }
    const topH = Math.max(0.35, wallH - hh);
    this.box(mat, 0, hh + topH / 2, z, hw, topH, 0.32);
    this.box('concreteD', 0, hh + 0.04, z, hw + 0.24, 0.12, 0.4);
    if (glow === 'amber') {
      this.box('metal', 0, hh + 0.20, z - 0.20, hw * 0.46, 0.06, 0.10);
      this.box('warmLamp', 0, hh + 0.15, z - 0.20, hw * 0.40, 0.05, 0.07);
      this.light(0, hh - 0.08, z - 0.36, 0xffb45c, 2.8, 0);
    } else if (glow === 'exit') {
      this.exitSign(0, hh + 0.18, z - 0.2);
    }
  }

  wire(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, sag = 0.45): void {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3(
        x1 + (x2 - x1) * t,
        y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * sag,
        z1 + (z2 - z1) * t,
      ));
    }
    this.geo('metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.018, 4));
  }

  laundry(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): void {
    this.wire(x1, y1, z1, x2, y2, z2, 0.35);
    const cloths: MatName[] = ['clothA', 'clothB', 'clothC'];
    const n = 2 + ((Math.random() * 2) | 0);
    for (let i = 0; i < n; i++) {
      const t = 0.24 + Math.random() * 0.52;
      const mat = cloths[(Math.random() * cloths.length) | 0];
      this.box(
        mat,
        x1 + (x2 - x1) * t,
        y1 + (y2 - y1) * t - 0.42,
        z1 + (z2 - z1) * t,
        0.44 + Math.random() * 0.24,
        0.52 + Math.random() * 0.26,
        0.03,
        0,
        (Math.random() - 0.5) * 0.5,
      );
    }
  }

  pipe(x: number, yBase: number, z: number, h: number): void {
    this.geo('metal', new THREE.CylinderGeometry(0.055, 0.055, h, 6), x, yBase + h / 2, z);
  }

  banner(x: number, y: number, z: number): void {
    this.box('metal', x - 0.5, y + 1.3, z, 0.05, 2.6, 0.05);
    this.box('metal', x + 0.5, y + 1.3, z, 0.05, 2.6, 0.05);
    this.box('banner', x, y + 1.7, z, 1.0, 1.6, 0.04);
  }

   /** Places the sculpted fastback coupe flush on flat decks or sloped parking ramps. */
  car(
    x: number,
    y: number,
    z: number,
    pitch = 0,
    facingBack = false,
    paint: MatName = 'carPaint',
  ): void {
    const wp = this.at(x, y, z);
    const mFace = new THREE.Matrix4().makeRotationY(facingBack ? Math.PI : 0);
    const mPitch = new THREE.Matrix4().makeRotationX(pitch);
    const mWorld = new THREE.Matrix4().makeTranslation(wp.x, wp.y, wp.z)
      .multiply(new THREE.Matrix4().makeRotationY(Math.PI - this.a));
    const mTotal = mWorld.multiply(mPitch).multiply(mFace);

    for (const part of getCarParts()) {
      const mat = M[part.mat === 'paint' ? paint : part.mat];
      const g = part.geo.clone();
      g.applyMatrix4(mTotal);
      let b = this.buckets.get(mat);
      if (!b) { b = []; this.buckets.set(mat, b); }
      b.push(g);
    }

    // Subtle practical taillight / headlight wash on the end facing the runner
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const lzLight = facingBack ? 2.25 : -2.25;
    const lyLight = 0.62;
    this.light(
      x,
      y + lyLight * cp - lzLight * sp,
      z + lyLight * sp + lzLight * cp,
      facingBack ? 0x9cd4f5 : 0xd9483b,
      1.05,
      0,
    );
  }

}
