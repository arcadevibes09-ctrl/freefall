import * as THREE from 'three';
import { clamp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { inst } from '../../gfx/inst';
import { wetPatchTex } from '../../gfx/tex2d';
import { PropKit } from '../../props/stair';
import { CHUNK_LEN, LAND, SC, SLOPE, SQ_TURN, STAIR, STEP_LEN, U_TURN, widthAt, type TurnKind } from './config';
import type { StyleDef } from './styles';
import { makeStairTex } from './tex';

export interface LampMark { index: number; hasLamp: boolean; dead: boolean; afterDark: boolean; isEnd: boolean; isFlat: boolean; side: -1 | 1; pos: THREE.Vector3; }
interface Chunk { index: number; group: THREE.Group; bulb: THREE.Object3D; bulbMat: THREE.MeshBasicMaterial; bulbW: THREE.Vector3; hasLamp: boolean; dead: boolean; afterDark: boolean; side: -1 | 1; isEnd: boolean; isFlat: boolean; lightSc: number; nextFl: number; flUntil: number; }

const Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const m4 = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
  E.set(rx, ry, rz, 'YXZ'); Q.setFromEuler(E); P.set(x, y, z); S.set(sx, sy, sz); return new THREE.Matrix4().compose(P, Q, S);
};

function quad(pts: THREE.Vector3[], u = 1, v = 1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap(p => [p.x, p.y, p.z]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, v, u, v, u, 0], 2));
  return g;
}

function patchWet(mat: THREE.MeshStandardMaterial, hex: number) {
  const wt = wetPatchTex(), tint = new THREE.Color(hex).multiplyScalar(0.18);
  mat.customProgramCacheKey = () => `stairWet_${hex}`;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uWet = { value: wt }; sh.uniforms.uTint = { value: tint };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTWP, vTWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTWP=(modelMatrix*vec4(transformed,1.)).xyz; vTWN=normalize(mat3(modelMatrix)*normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTWP, vTWN; uniform sampler2D uWet; uniform vec3 uTint;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat tUp=smoothstep(0.84,0.97,vTWN.y); float tWet=smoothstep(0.36,0.72,texture2D(uWet,vTWP.xz*0.42).b)*tUp; diffuseColor.rgb*=(1.-exp(-vTWP.x*vTWP.x*2.8)*0.22*tUp)*mix(1.,0.72,tWet*0.65);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,mix(0.54,0.16,tWet),tUp);')
      .replace('#include <opaque_fragment>', 'if(tWet>0.01){ float f=pow(1.-max(dot(normalize(vTWN),normalize(cameraPosition-vTWP)),0.),3.6); outgoingLight+=uTint*f*tWet*0.34; }\n#include <opaque_fragment>');
  };
  mat.needsUpdate = true;
}

export class Flight {
  readonly root = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private lastChunk = 9999; private turnDir: -1 | 1 = 1; private turnType: TurnKind = 'U';
  private flatRun = 0; private salt = 0; private baseDist = 0; private diffNow = 0;
  private holes = new Set<number>(); private lit: boolean[] = []; private afterD: boolean[] = [];
  private mood: 'lit' | 'dim' = 'lit'; private flatMarks: LampMark[] = [];
  private style!: StyleDef; private seed = 1; private kit!: PropKit; private texs: THREE.Texture[] = [];
  private mats!: {
    wall: THREE.MeshStandardMaterial; ceil: THREE.MeshStandardMaterial; step: THREE.MeshStandardMaterial;
    rail: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial; steel: THREE.MeshStandardMaterial;
    glow: THREE.MeshBasicMaterial;
  };
  private stepGeo = new THREE.BoxGeometry(STAIR.width, STAIR.thick, STAIR.depth);
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private railGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 8).rotateX(Math.PI / 2);
  private shadeGeo = new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  private lampMat = new THREE.MeshBasicMaterial({ color: 0x0b0a09, side: THREE.DoubleSide });
  private bulbGeo = new THREE.SphereGeometry(0.052, 10, 8);

  get stepMat() { return this.mats?.step ?? null; }
  get trimMat() { return this.mats?.trim ?? null; }
  get dir() { return this.turnDir; }
  get turnKind() { return this.turnType; }
  get flatLen() { return this.flatRun; }
  get dim() { return 1 - 0.28 * this.diffNow; }
  get landT() { return this.lastChunk * STAIR.perChunk; }
  get turnBaseT() { return this.landT + this.flatRun / STAIR.depth; }
  get doorT() { return this.turnBaseT + LAND.doorC; }
  get wallT() { return this.turnBaseT + (this.turnType === 'U' ? U_TURN.depth : SQ_TURN.depth) / STAIR.depth; }
  get turnStartT() { return this.turnType === 'U' ? this.turnBaseT : this.turnBaseT + 0.6; }
  get exitPos() {
    return this.turnType === 'U'
      ? new THREE.Vector3(this.turnDir * (STAIR.width + U_TURN.gap), -this.landT * STAIR.rise, -(this.landT * STAIR.depth + this.flatRun))
      : new THREE.Vector3(this.turnDir * LAND.doorHalf, -this.landT * STAIR.rise, -this.doorT * STAIR.depth);
  }
  get exitYaw() { return this.turnType === 'U' ? -this.turnDir * Math.PI : -this.turnDir * (Math.PI / 2); }
  litMask() { return this.lit; }
  setHoles(h: Set<number>) { this.holes = h; }

  setStyle(st: StyleDef, seed: number) {
    this.clear(); this.disposeStyle(); this.style = st; this.seed = seed;
    const rng = new Rng(seed); this.kit = new PropKit(seed); const tile = CHUNK_LEN / 3;
    const wT = makeStairTex(st.wall, rng); wT.repeat.set(3, STAIR.height / tile);
    const cT = makeStairTex(st.ceil, rng); cT.repeat.set(STAIR.width / tile, 3);
    const sT = makeStairTex(st.step, rng); sT.repeat.set(1.6, 0.55); this.texs = [wT, cT, sT];
    const std = (m: THREE.Texture, bs: number, r: number) => new THREE.MeshStandardMaterial({ map: m, bumpMap: m, bumpScale: bs, roughness: r, side: THREE.DoubleSide });
    const step = std(sT, 0.36, 0.9); patchWet(step, st.light);
    const wall = std(wT, 0.45, 0.97); wall.emissive = new THREE.Color(st.light); wall.emissiveIntensity = SC.wallGlow * 0.24; wall.emissiveMap = wT;
    const ceil = std(cT, 0.28, 0.99); ceil.color.setHex(0x6e7276);
    this.mats = {
      wall, ceil, step,
      rail: new THREE.MeshStandardMaterial({ color: 0x3a2e26, roughness: 0.44, metalness: 0.22 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x766c60, roughness: 0.72 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.45, metalness: 0.68 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(st.light).multiplyScalar(1.35), fog: false }),
    };
  }

  private clear() {
    for (const c of this.chunks.values()) {
      this.root.remove(c.group); c.bulbMat.dispose();
      c.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.own) m.geometry.dispose(); });
    }
    this.chunks.clear(); this.flatMarks = [];
  }
  private disposeStyle() {
    this.kit?.dispose(); this.texs.forEach(t => t.dispose()); this.texs = [];
    if (this.mats) Object.values(this.mats).forEach(m => m.dispose());
  }

  begin(o: { lastChunk: number; dir: -1 | 1; turnKind?: TurnKind; flatLen?: number; salt: number; baseDist: number }) {
    this.clear(); this.lastChunk = o.lastChunk; this.turnDir = o.dir; this.turnType = o.turnKind ?? 'U';
    this.flatRun = Math.max(0, o.flatLen ?? 0); this.salt = o.salt; this.baseDist = o.baseDist; this.holes = new Set();
    const n = Math.max(1, this.lastChunk), lit = new Array<boolean>(n).fill(true), af = new Array<boolean>(n).fill(false), rng = new Rng(this.seed * 131 + this.salt * 31 + 17);
    this.mood = rng.chance(0.62) ? 'lit' : 'dim';
    if (SC.maxDark > 0 && n > 3) {
      let i = 1;
      while (i < n - 1) { i += rng.int(2, 3); if (i >= n - 1) break; const len = rng.int(1, Math.min(SC.maxDark, n - 1 - i)); for (let k = 0; k < len && i < n - 1; k++, i++) lit[i] = false; if (i < n) af[i] = true; }
    }
    lit[0] = lit[n - 1] = true; this.lit = lit; this.afterD = af;
  }

  setFrame(m: THREE.Matrix4 | null) { this.root.matrixAutoUpdate = !m; if (m) this.root.matrix.copy(m); else this.root.matrix.identity(); this.root.matrixWorldNeedsUpdate = true; }

  marks(): LampMark[] {
    const out: LampMark[] = [];
    for (const c of this.chunks.values()) out.push({ index: c.index, hasLamp: c.hasLamp, dead: c.dead, afterDark: c.afterDark, isEnd: c.isEnd, isFlat: c.isFlat, side: c.side, pos: c.bulbW });
    return out.concat(this.flatMarks);
  }

  update(t: number, lights: THREE.SpotLight[], maxBuild = 99) {
    const cur = Math.floor(t / STAIR.perChunk), hi = Math.min(cur + STAIR.ahead, this.lastChunk);
    for (let i = Math.max(0, cur - STAIR.behind), b = 0; i <= hi; i++) if (!this.chunks.has(i)) { if (b++ >= maxBuild) break; const c = this.build(i); this.chunks.set(i, c); this.root.add(c.group); }
    for (const [i, c] of this.chunks) if (i < cur - STAIR.behind || i > cur + STAIR.ahead || i > this.lastChunk) {
      this.root.remove(c.group); c.bulbMat.dispose(); c.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.own) m.geometry.dispose(); }); this.chunks.delete(i);
    }
    this.root.updateMatrixWorld(true);
    const camZ = -t * STAIR.depth, now = performance.now() * 0.001;
    this.diffNow = clamp((this.baseDist + t * STAIR.depth) / SC.diffDist, 0, 1);
    const dim = this.dim, cands: { c: Chunk; d: number; lv: number }[] = [];
    for (const c of this.chunks.values()) {
      if (!c.hasLamp) continue;
      const d = Math.abs(camZ - c.bulbW.z), env = c.dead ? 0 : (1 - smooth(12, 26, d)) * c.lightSc;
      if (now >= c.nextFl) { c.flUntil = now + 0.12 + Math.random() * 0.5; c.nextFl = c.flUntil + 1.5 + Math.random() * 6; }
      const fl = now < c.flUntil ? (Math.sin(now * 61 + c.index * 13.1) * Math.sin(now * 37 + c.index * 7.7) > 0.35 ? 1 : Math.random() < 0.5 ? 0.08 : 0.35) : 1 - 0.04 * Math.abs(Math.sin(now * 47 + c.index));
      const lv = env * fl;
      c.bulbMat.color.setHex(this.style.light).multiplyScalar(c.dead ? 0.025 : (0.35 + lv * 3.6) * dim);
      if (!c.dead && lv > 0.01) cands.push({ c, d, lv });
    }
    cands.sort((a, b) => a.d - b.d);
    lights.forEach((l, i) => {
      const p = cands[i]; l.visible = true; l.userData.assigned = !!p;
      if (!p) { l.intensity = 0; return; }
      p.c.bulb.getWorldPosition(l.position); l.position.y -= 0.06;
      l.position.addScaledVector(new THREE.Vector3(-p.c.side, 0, 0).transformDirection(this.root.matrixWorld), 0.14);
      l.target.position.set(l.position.x - p.c.side * 0.25, l.position.y - 1, l.position.z);
      l.color.setHex(this.style.light); l.intensity = SC.farLight * (p.c.isEnd ? 3.4 : 3.8) * p.lv * dim;
      l.distance = p.c.isEnd ? 9.5 : 6.8; l.angle = p.c.isEnd ? 1.18 : 0.92; l.penumbra = 1; l.decay = 2;
    });
  }

  private addQuad(g: THREE.Group, pts: THREE.Vector3[], mat: THREE.Material, u = 1, v = 1) { const m = new THREE.Mesh(quad(pts, u, v), mat); m.userData.own = true; g.add(m); }
  private addBox(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(this.boxGeo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); if (rx || ry || rz) m.rotation.set(rx, ry, rz, 'YXZ'); g.add(m); return m;
  }

  /** Architectural portal & angled bulkhead soffit sealing the displacement wedge into the next descending flight. */
  private addJunctionPortal(parent: THREE.Group, cx: number, cz: number, yaw: number, W: number, Hd: number, Hc: number) {
    const p = new THREE.Group();
    p.position.set(cx, 0, cz);
    p.rotation.y = yaw;

    // 1. Concrete bulkhead face + deep chamfered ceiling soffit bridging Hc down to Hd (kills the black wedge void!)
    const hDiff = Math.max(0.2, Hc - Hd);
    this.addBox(p, this.mats.wall, 0, Hd + hDiff * 0.5, 0.08, W + 0.08, hDiff, 0.24);
    this.addBox(p, this.mats.trim, 0, Hd + 0.04, 0.14, W + 0.12, 0.09, 0.34);

    // 2. Heavy dark steel I-beam lintel + recessed concrete side jamb pilasters framing the drop
    this.addBox(p, this.mats.steel, 0, Hd - 0.03, 0.02, W + 0.14, 0.11, 0.14);
    for (const s of [-1, 1]) {
      this.addBox(p, this.mats.trim, s * (W * 0.5 - 0.02), Hc * 0.5, 0.04, 0.13, Hc, 0.16);
      this.addBox(p, this.mats.steel, s * (W * 0.5 - 0.08), Hd * 0.5, 0.04, 0.035, Hd, 0.08);
    }

    // 3. Recessed industrial caged bulkhead light bar centered on the lintel (guides eye into the turn)
    this.addBox(p, this.mats.steel, 0, Hd + 0.16, 0.21, 0.56, 0.11, 0.06);
    this.addBox(p, this.mats.glow, 0, Hd + 0.16, 0.235, 0.44, 0.045, 0.025);

    // 4. Tactile brushed-steel threshold plate at the top lip of the outgoing descent
    this.addBox(p, this.mats.steel, 0, 0.012, 0.05, W - 0.06, 0.024, 0.14);
    parent.add(p);
  }

  private addFlat(g: THREE.Group, idx: number, FL: number, Hc: number, bot: number) {
    if (FL <= 0.05) return;
    const W = STAIR.width, u = FL / CHUNK_LEN, v = (Hc - bot) / STAIR.height;
    this.addBox(g, this.mats.step, 0, -STAIR.thick / 2, -(FL - 0.04) * 0.5, W + 0.12, STAIR.thick, FL + 0.18);
    for (const s of [-1, 1] as const) {
      const x = s * W / 2;
      this.addQuad(g, [new THREE.Vector3(x, bot, 0.08), new THREE.Vector3(x, Hc, 0.08), new THREE.Vector3(x, Hc, -FL), new THREE.Vector3(x, bot, -FL)], this.mats.wall, u, v);
      this.addBox(g, this.mats.trim, x, 0.07, -FL * 0.5, 0.05, 0.16, FL);
      this.addBox(g, this.mats.trim, x - s * 0.01, 1.05, -FL * 0.5, 0.04, 0.07, FL);
    }
    this.addQuad(g, [new THREE.Vector3(-W / 2, Hc, 0.08), new THREE.Vector3(W / 2, Hc, 0.08), new THREE.Vector3(W / 2, Hc, -FL), new THREE.Vector3(-W / 2, Hc, -FL)], this.mats.ceil, W / CHUNK_LEN, u * 3);
    const cnt = Math.max(1, Math.floor(FL / 4.8)); this.flatMarks = [];
    for (let k = 0; k < cnt; k++) {
      const z = -((k + 0.5) / cnt) * FL, side: -1 | 1 = k % 2 ? -1 : 1, wx = side * W / 2, ly = STAIR.height - 0.52;
      this.addBox(g, this.lampMat, wx - side * 0.015, ly, z, 0.03, 0.14, 0.09);
      this.addBox(g, this.lampMat, wx - side * 0.1, ly + 0.02, z, 0.2, 0.022, 0.022);
      const sh = new THREE.Mesh(this.shadeGeo, this.lampMat); sh.position.set(wx - side * 0.2, ly, z);
      const b = new THREE.Mesh(this.bulbGeo, this.mats.glow); b.position.set(wx - side * 0.2, ly - 0.02, z); g.add(sh, b);
      this.flatMarks.push({ index: idx * 10 + 1 + k, hasLamp: true, dead: false, afterDark: false, isEnd: false, isFlat: true, side, pos: new THREE.Vector3(wx - side * 0.2, g.position.y + ly - 0.02, g.position.z + z) });
    }
  }

  private build(index: number): Chunk {
    if (index === this.lastChunk) return this.turnType === 'U' ? this.buildU(index) : this.buildL(index);
    const { depth: D, rise: R, width: W, perChunk: N } = STAIR, isLast = index === this.lastChunk - 1;
    const g = new THREE.Group(); g.position.set(0, -index * N * R, -index * N * D);
    const wRng = new Rng(this.seed * 313 + index * 997 + this.salt), tM: THREE.Matrix4[] = [], nM: THREE.Matrix4[] = [];
    for (let k = 0; k < N; k++) {
      const abs = index * N + k; if (this.holes.has(abs)) continue;
      const tw = isLast ? W : widthAt(this.baseDist + abs * STEP_LEN), sy = wRng.range(-0.009, 0.004), tz = wRng.range(-0.01, 0.01);
      tM.push(m4(wRng.range(-0.012, 0.012), -(k + 1) * R - STAIR.thick / 2 + sy, -(k + 0.5) * D, wRng.range(-0.008, 0.008), 0, tz, (tw / W) * wRng.range(0.99, 1.01), 1, wRng.range(0.98, 1.03)));
      if (!wRng.chance(0.12)) nM.push(m4(wRng.range(-0.04, 0.04), -(k + 1) * R - 0.012 + sy, -(k + 1) * D + 0.018, 0, 0, tz, tw * wRng.range(0.88, 1), 0.024, 0.036));
    }
    if (tM.length) g.add(inst(this.stepGeo, this.mats.step, tM));
    if (nM.length) g.add(inst(this.boxGeo, this.mats.trim, nM));

    const slope = new THREE.Group(); slope.position.y = -0.5 * R; slope.rotation.x = -SLOPE; g.add(slope);
    const w0 = index === 0 ? W : widthAt(this.baseDist + index * N * STEP_LEN), w1 = isLast ? W : widthAt(this.baseDist + (index + 1) * N * STEP_LEN);

    // Exact analytical vertical cut on the final sloped chunk (replaces broken world-space clippingPlanes!)
    const zTopEnd = isLast ? STAIR.height * Math.tan(SLOPE) - CHUNK_LEN : -CHUNK_LEN;
    const lenAt = (y: number) => isLast ? Math.max(0.2, CHUNK_LEN - y * Math.tan(SLOPE)) : CHUNK_LEN;

    for (const s of [-1, 1] as const) {
      this.addQuad(slope, [new THREE.Vector3(s * w0 / 2, 0, 0), new THREE.Vector3(s * w0 / 2, STAIR.height, 0), new THREE.Vector3(s * w1 / 2, STAIR.height, zTopEnd), new THREE.Vector3(s * w1 / 2, 0, -CHUNK_LEN)], this.mats.wall);
      const lBase = lenAt(0.03), lDado = lenAt(1.05), lCrown = lenAt(STAIR.height - 0.04);
      this.addBox(slope, this.mats.trim, s * (w0 + w1) / 4, 0.025, -lBase * 0.5, 0.05, 0.16, lBase);
      this.addBox(slope, this.mats.trim, s * ((w0 + w1) / 4 - 0.01), 1.05, -lDado * 0.5, 0.035, 0.065, lDado);
      this.addBox(slope, this.mats.trim, s * ((w0 + w1) / 4 - 0.03), STAIR.height - 0.035, -lCrown * 0.5, 0.09, 0.07, lCrown);
    }
    this.addQuad(slope, [new THREE.Vector3(-w0 / 2, STAIR.height, 0), new THREE.Vector3(w0 / 2, STAIR.height, 0), new THREE.Vector3(w1 / 2, STAIR.height, zTopEnd), new THREE.Vector3(-w1 / 2, STAIR.height, zTopEnd)], this.mats.ceil);
    const lRail = lenAt(0.92), rail = new THREE.Mesh(this.railGeo, this.mats.rail);
    rail.scale.set(1, 1, lRail); rail.position.set(w0 / 2 - 0.075, 0.92, -lRail * 0.5); slope.add(rail);

    const isLit = this.lit[index] ?? true, dead = !isLit, hasLamp = isLit || ((index + this.salt) % 2 === 0), side: -1 | 1 = index % 2 ? -1 : 1;
    const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.style.light).multiplyScalar(0.1), fog: false });
    let bulb: THREE.Object3D = new THREE.Object3D(); bulb.position.set(0, STAIR.height - 0.55, -CHUNK_LEN / 2); slope.add(bulb);
    if (hasLamp) {
      const wx = side * (w0 + w1) / 4, lx = wx - side * 0.2, ly = STAIR.height - 0.55, lz = isLast ? -Math.min(CHUNK_LEN * 0.5, lenAt(ly) - 0.45) : -CHUNK_LEN * 0.5;
      this.addBox(slope, this.lampMat, wx - side * 0.015, ly, lz, 0.03, 0.14, 0.09);
      this.addBox(slope, this.lampMat, wx - side * 0.1, ly + 0.02, lz, 0.2, 0.022, 0.022);
      const sh = new THREE.Mesh(this.shadeGeo, this.lampMat); sh.position.set(lx, ly, lz);
      const bm = new THREE.Mesh(this.bulbGeo, bulbMat); bm.position.set(lx, ly - 0.02, lz); slope.add(sh, bm); bulb = bm;
    }

    const pRng = new Rng(this.seed * 7919 + (index + 100) * 104729 + this.salt);
    for (const ps of ['left', 'right'] as const) {
      const pool = this.style.props.filter(p => p.side === 'both' || p.side === ps); if (!pool.length) continue;
      for (let i = 0, n = pRng.int(0, this.style.propMax); i < n; i++) {
        const sp = pRng.weighted(pool), dist = pRng.range(sp.margin, CHUNK_LEN - sp.margin); if (isLast && dist > CHUNK_LEN - 2.4) continue;
        const lw = THREE.MathUtils.lerp(w0, w1, dist / CHUNK_LEN), h = new THREE.Group(); h.add(sp.make(pRng, this.kit));
        h.position.set(ps === 'left' ? -lw / 2 + 0.006 : lw / 2 - 0.006, pRng.range(sp.y[0], sp.y[1]), -dist); h.rotation.y = ps === 'left' ? Math.PI / 2 : -Math.PI / 2; slope.add(h);
      }
    }
    const bulbW = new THREE.Vector3(); bulb.getWorldPosition(bulbW);
    return { index, group: g, bulb, bulbMat, bulbW, hasLamp, dead, afterDark: this.afterD[index] ?? false, side, isEnd: false, isFlat: false, lightSc: 1, nextFl: performance.now() * 0.001 + Math.random() * 5, flUntil: 0 };
  }

  private buildU(index: number): Chunk {
    const { depth: D, rise: R, width: W, perChunk: N } = STAIR, tL = index * N, d = this.turnDir, FL = this.flatRun, UL = U_TURN.depth, GAP = U_TURN.gap;
    const g = new THREE.Group(); g.position.set(0, -tL * R, -tL * D);
    const Hc = STAIR.height / Math.cos(SLOPE) - 0.5 * R, Hd = STAIR.height * Math.cos(SLOPE) - 0.5 * R, bot = -0.55;
    this.addFlat(g, index, FL, Hc, bot);
    const xMin = d > 0 ? -W / 2 : -(1.5 * W + GAP), xMax = d > 0 ? 1.5 * W + GAP : W / 2, totW = xMax - xMin, xMid = (xMin + xMax) * 0.5, z0 = -FL, zB = -(FL + UL);

    this.addBox(g, this.mats.step, xMid, -STAIR.thick * 0.5 - 0.01, z0 - (UL - 0.12) * 0.5, totW + 0.14, STAIR.thick, UL + 0.35);
    // Central stairwell core spine + steel safety rail around the divider
    const spX = d * (W / 2 + GAP * 0.5);
    this.addBox(g, this.mats.wall, spX, (Hc + bot) * 0.5, z0 - 0.14, GAP + 0.04, Hc - bot, 0.44);
    this.addBox(g, this.mats.trim, spX, Hc * 0.5, z0 - 0.36, GAP + 0.12, Hc, 0.10);
    this.addBox(g, this.mats.steel, spX, 0.96, z0 - 0.44, GAP + 0.24, 0.045, 0.045);
    this.addBox(g, this.mats.steel, spX, 0.52, z0 - 0.44, GAP + 0.24, 0.03, 0.03);

    this.addQuad(g, [new THREE.Vector3(xMin, bot, zB), new THREE.Vector3(xMin, Hc, zB), new THREE.Vector3(xMax, Hc, zB), new THREE.Vector3(xMax, bot, zB)], this.mats.wall, (totW / CHUNK_LEN) * 1.4, (Hc - bot) / STAIR.height);
    for (const sx of [-d * W / 2, d * (1.5 * W + GAP)]) this.addQuad(g, [new THREE.Vector3(sx, bot, z0 + 0.18), new THREE.Vector3(sx, Hc, z0 + 0.18), new THREE.Vector3(sx, Hc, zB), new THREE.Vector3(sx, bot, zB)], this.mats.wall, UL / CHUNK_LEN, (Hc - bot) / STAIR.height);
    this.addQuad(g, [new THREE.Vector3(xMin, Hc, z0 + 0.18), new THREE.Vector3(xMax, Hc, z0 + 0.18), new THREE.Vector3(xMax, Hc, zB), new THREE.Vector3(xMin, Hc, zB)], this.mats.ceil, totW / CHUNK_LEN, (UL / CHUNK_LEN) * 3);

    // Structural ceiling cross-beam + baseboards + dado rails + outgoing bulkhead portal
    this.addBox(g, this.mats.trim, xMid, Hc - 0.12, z0 - UL * 0.5, totW, 0.22, 0.24);
    this.addBox(g, this.mats.trim, xMid, 0.07, zB + 0.025, totW, 0.16, 0.05);
    this.addBox(g, this.mats.trim, xMid, 1.05, zB + 0.02, totW, 0.07, 0.04);
    this.addJunctionPortal(g, d * (W + GAP), z0, Math.PI, W, Hd, Hc);

    const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.style.light).multiplyScalar(0.1), fog: false });
    const ly = STAIR.height - 0.5, lz = zB + 0.22;
    this.addBox(g, this.lampMat, xMid, ly, zB + 0.015, 0.09, 0.14, 0.03);
    this.addBox(g, this.lampMat, xMid, ly + 0.02, zB + 0.1, 0.022, 0.022, 0.2);
    const sh = new THREE.Mesh(this.shadeGeo, this.lampMat); sh.position.set(xMid, ly, lz);
    const bulb = new THREE.Mesh(this.bulbGeo, bulbMat); bulb.position.set(xMid, ly - 0.02, lz); g.add(sh, bulb);
    const bulbW = new THREE.Vector3(); bulb.getWorldPosition(bulbW);
    return { index, group: g, bulb, bulbMat, bulbW, hasLamp: true, dead: false, afterDark: false, side: d, isEnd: true, isFlat: false, lightSc: this.mood === 'lit' ? 1 : 0.72, nextFl: performance.now() * 0.001 + 3 + Math.random() * 5, flUntil: 0 };
  }

  private buildL(index: number): Chunk {
    const { depth: D, rise: R, width: W, perChunk: N } = STAIR, tL = index * N, FL = this.flatRun, LL = FL + SQ_TURN.depth, dc = FL + LAND.doorC * D, dh = LAND.doorHalf;
    const g = new THREE.Group(); g.position.set(0, -tL * R, -tL * D);
    const Hc = STAIR.height / Math.cos(SLOPE) - 0.5 * R, Hd = STAIR.height * Math.cos(SLOPE) - 0.5 * R, bot = -0.55;
    this.addFlat(g, index, FL, Hc, bot);
    this.addBox(g, this.mats.step, 0, -STAIR.thick * 0.5 - 0.01, -FL - (SQ_TURN.depth - 0.12) * 0.5, W + 0.14, STAIR.thick, SQ_TURN.depth + 0.35);

    const strip = (s: -1 | 1, a: number, b: number, y0: number, y1: number) => this.addQuad(g, [new THREE.Vector3(s * W / 2, y0, -a), new THREE.Vector3(s * W / 2, y1, -a), new THREE.Vector3(s * W / 2, y1, -b), new THREE.Vector3(s * W / 2, y0, -b)], this.mats.wall, (b - a) / CHUNK_LEN, (y1 - y0) / STAIR.height);
    for (const s of [-1, 1] as const) {
      if (s === this.turnDir) { strip(s, FL - 0.18, dc - dh, bot, Hc); strip(s, dc + dh, LL, bot, Hc); }
      else strip(s, FL - 0.18, LL, bot, Hc);
    }
    this.addQuad(g, [new THREE.Vector3(-W / 2, bot, -LL), new THREE.Vector3(-W / 2, Hc, -LL), new THREE.Vector3(W / 2, Hc, -LL), new THREE.Vector3(W / 2, bot, -LL)], this.mats.wall);
    this.addQuad(g, [new THREE.Vector3(-W / 2, Hc, -FL + 0.18), new THREE.Vector3(W / 2, Hc, -FL + 0.18), new THREE.Vector3(W / 2, Hc, -LL), new THREE.Vector3(-W / 2, Hc, -LL)], this.mats.ceil, W / CHUNK_LEN, (SQ_TURN.depth / CHUNK_LEN) * 3);

    // Corner concrete pilasters, ceiling beam, trim & angled 90-deg bulkhead portal into the next flight
    this.addBox(g, this.mats.trim, 0, Hc - 0.12, -dc, W, 0.22, 0.22);
    this.addBox(g, this.mats.trim, 0, 0.07, -LL + 0.025, W, 0.16, 0.05);
    this.addBox(g, this.mats.trim, 0, 1.05, -LL + 0.02, W, 0.07, 0.04);
    this.addJunctionPortal(g, this.turnDir * W * 0.5, -dc, -this.turnDir * (Math.PI / 2), W, Hd, Hc);

    const side = (-this.turnDir) as -1 | 1, lx = side * (W / 2 - 0.2), ly = STAIR.height - 0.5, lz = -dc;
    const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.style.light).multiplyScalar(0.1), fog: false });
    this.addBox(g, this.lampMat, side * (W / 2 - 0.015), ly, lz, 0.03, 0.14, 0.09);
    this.addBox(g, this.lampMat, side * (W / 2 - 0.1), ly + 0.02, lz, 0.2, 0.022, 0.022);
    const sh = new THREE.Mesh(this.shadeGeo, this.lampMat); sh.position.set(lx, ly, lz);
    const bulb = new THREE.Mesh(this.bulbGeo, bulbMat); bulb.position.set(lx, ly - 0.02, lz); g.add(sh, bulb);
    const bulbW = new THREE.Vector3(); bulb.getWorldPosition(bulbW);
    return { index, group: g, bulb, bulbMat, bulbW, hasLamp: true, dead: false, afterDark: false, side, isEnd: true, isFlat: false, lightSc: this.mood === 'lit' ? 1 : 0.72, nextFl: performance.now() * 0.001 + 3 + Math.random() * 5, flUntil: 0 };
  }

  dispose() { this.clear(); this.disposeStyle(); [this.stepGeo, this.boxGeo, this.railGeo, this.shadeGeo, this.bulbGeo].forEach(g => g.dispose()); this.lampMat.dispose(); }
}
