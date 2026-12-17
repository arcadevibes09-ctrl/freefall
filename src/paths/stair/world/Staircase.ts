import * as THREE from 'three';
import { STAIR, SLOPE, CHUNK_LEN, STEP_LEN, FAR, LAND, cfg, widthAt, TurnKind } from '../config';
import { Rng } from '../core/rng';
import { StyleDef } from './styles';
import { PropKit } from './props';
import { makeTexture, getWetPatchTex } from './textures';

export const U_TURN = {
  gap: 0.28,
  depth: 2.45,
};

export const SQ_TURN = {
  depth: 2.55,
};

interface Chunk {
  index: number;
  group: THREE.Group;
  bulb: THREE.Object3D;
  bulbMaterial: THREE.MeshBasicMaterial;
  bulbWorld: THREE.Vector3;
  hasLamp: boolean;
  dead: boolean;
  afterDark: boolean;
  side: -1 | 1;
  lampNo: number;
  isEnd: boolean;
  isFlat: boolean;
  lightScale: number;
  nextFlicker: number;
  flickerUntil: number;
}

const smooth = (a: number, b: number, x: number) => {
  const v = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return v * v * (3 - 2 * v);
};

function quadGeometry(points: THREE.Vector3[], uMax = 1, vMax = 1) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(points.flatMap(p => [p.x, p.y, p.z]));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const uv = new Float32Array([0, 0, 0, vMax, uMax, vMax, uMax, 0]);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

function patchWetTreads(mat: THREE.MeshStandardMaterial, lightHex: number): void {
  const wetTex = getWetPatchTex();
  const tint = new THREE.Color(lightHex).multiplyScalar(0.18);
  mat.customProgramCacheKey = () => `wetTread_${lightHex}`;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uWet = { value: wetTex };
    sh.uniforms.uSheenTint = { value: tint };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTWP; varying vec3 vTWN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTWN = normalize(mat3(modelMatrix) * normal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTWP; varying vec3 vTWN;
        uniform sampler2D uWet;
        uniform vec3 uSheenTint;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float tUp = smoothstep(0.84, 0.97, vTWN.y);
        vec3 wt = texture2D(uWet, vTWP.xz * 0.42).rgb;
        float centerWear = exp(-vTWP.x * vTWP.x * 2.8) * 0.22;
        float tWet = smoothstep(0.36, 0.72, wt.b) * tUp;
        diffuseColor.rgb *= (1.0 - centerWear * tUp) * mix(1.0, 0.72, tWet * 0.65);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(0.54, 0.16, tWet), tUp);`)
      .replace('#include <opaque_fragment>', `
        if (tWet > 0.01) {
          vec3 wV = normalize(cameraPosition - vTWP);
          float fres = pow(1.0 - max(dot(normalize(vTWN), wV), 0.0), 3.6);
          outgoingLight += uSheenTint * fres * tWet * 0.34;
        }
        #include <opaque_fragment>`);
  };
  mat.needsUpdate = true;
}

export class Staircase {
  readonly root = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private lastChunk = 9999;
  private turnDir: -1 | 1 = 1;
  private turnType: TurnKind = 'U';
  private flatRunLen = 0; // extended flat hallway metres before the turn
  private salt = 0;
  private baseDist = 0;
  private diffNow = 0;
  private holes = new Set<number>();
  private chunkLit: boolean[] = [];
  private afterDarkFlags: boolean[] = [];
  private platformMood: 'lit' | 'dim' = 'lit';
  private flatMarks: { index: number; hasLamp: boolean; dead: boolean; afterDark: boolean; isEnd: boolean; isFlat: boolean; side: -1 | 1; pos: THREE.Vector3 }[] = [];
  private clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private cmats!: { wall: THREE.MeshStandardMaterial; ceil: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial; rail: THREE.MeshStandardMaterial };
  private warm = new THREE.Group();
  private style!: StyleDef;
  private seed = 1;
  private kit!: PropKit;
  private textures: THREE.Texture[] = [];
  private wallTexRef: THREE.Texture | null = null;
  private stepTexRef: THREE.Texture | null = null;
  private mats!: {
    wall: THREE.MeshStandardMaterial;
    ceil: THREE.MeshStandardMaterial;
    step: THREE.MeshStandardMaterial;
    rail: THREE.MeshStandardMaterial;
    trim: THREE.MeshStandardMaterial;
    cord: THREE.MeshBasicMaterial;
  };

  private stepGeo = new THREE.BoxGeometry(STAIR.width, STAIR.stepThickness, STAIR.depth);
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private railGeo = new THREE.CylinderGeometry(0.022, 0.022, CHUNK_LEN, 8).rotateX(Math.PI / 2);
  private shadeGeo = new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  private lampMat = new THREE.MeshBasicMaterial({ color: 0x0b0a09, side: THREE.DoubleSide });
  private bulbGeo = new THREE.SphereGeometry(0.052, 12, 10);

  get wallTexture(): THREE.Texture | null { return this.wallTexRef; }
  get stepTexture(): THREE.Texture | null { return this.stepTexRef; }
  get stepMaterial(): THREE.MeshStandardMaterial | null { return this.mats?.step ?? null; }
  get trimMaterial(): THREE.MeshStandardMaterial | null { return this.mats?.trim ?? null; }
  litMask(): boolean[] { return this.chunkLit; }

  setStyle(style: StyleDef, seed: number) {
    this.clear();
    this.disposeStyle();
    this.style = style;
    this.seed = seed;
    const rng = new Rng(seed);
    this.kit = new PropKit(seed);

    const tile = CHUNK_LEN / 3;
    const wallTex = makeTexture(style.wall, rng);
    wallTex.repeat.set(3, STAIR.height / tile);
    this.wallTexRef = wallTex;

    const ceilTex = makeTexture(style.ceil, rng);
    ceilTex.repeat.set(STAIR.width / tile, 3);
    const stepTex = makeTexture(style.step, rng);
    stepTex.repeat.set(1.6, 0.55);
    this.stepTexRef = stepTex;
    this.textures = [wallTex, ceilTex, stepTex];

    const standard = (map: THREE.Texture, bumpScale: number, roughness: number) =>
      new THREE.MeshStandardMaterial({
        map, bumpMap: map, bumpScale, roughness, metalness: 0.0, side: THREE.DoubleSide,
      });

    const stepMat = standard(stepTex, 0.36, 0.90);
    patchWetTreads(stepMat, style.light);

    this.mats = {
      wall: (() => {
        const m = standard(wallTex, 0.45, 0.97);
        m.emissive = new THREE.Color(style.light);
        m.emissiveIntensity = cfg.wallGlow * 0.45;
        m.emissiveMap = wallTex;
        return m;
      })(),
      ceil: (() => {
        const m = standard(ceilTex, 0.28, 0.98);
        m.emissive = new THREE.Color(style.light);
        m.emissiveIntensity = cfg.wallGlow * 0.30;
        m.emissiveMap = ceilTex;
        return m;
      })(),
      step: stepMat,
      rail: new THREE.MeshStandardMaterial({ color: 0x30251d, roughness: 0.46, metalness: 0.16 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x5c5144, roughness: 0.84 }),
      cord: new THREE.MeshBasicMaterial({ color: 0x090807 }),
    };

    const clip = <T extends THREE.Material>(m: T) => {
      const c = m.clone() as T;
      c.clippingPlanes = [this.clipPlane];
      return c;
    };
    this.cmats = {
      wall: clip(this.mats.wall), ceil: clip(this.mats.ceil),
      trim: clip(this.mats.trim), rail: clip(this.mats.rail),
    };
    this.root.remove(this.warm);
    this.warm = new THREE.Group();
    for (const m of Object.values(this.cmats)) {
      const w = new THREE.Mesh(this.boxGeo, m);
      w.scale.setScalar(0.001);
      w.position.set(0, -50, 0);
      w.frustumCulled = false;
      this.warm.add(w);
    }
    this.root.add(this.warm);
  }

  private clear() {
    for (const chunk of this.chunks.values()) {
      this.root.remove(chunk.group);
      chunk.bulbMaterial.dispose();
    }
    this.chunks.clear();
    this.flatMarks = [];
  }

  private disposeStyle() {
    if (!this.kit) return;
    this.kit.dispose();
    this.textures.forEach(texture => texture.dispose());
    if (this.mats) Object.values(this.mats).forEach(material => material.dispose());
    if (this.cmats) Object.values(this.cmats).forEach(material => material.dispose());
  }

  /**
   * Strict lighting guard:
   * - Never allows more than `maxDark` consecutive dark chunks so you never run in the dark for long.
   * - Entry chunk (`0`) and pre-turn chunk (`n - 1`) are ALWAYS lit—zero turns in the dark!
   */
  private planLighting() {
    const n = Math.max(1, this.lastChunk);
    const maxDark = Math.max(0, Math.min(2, Math.round(cfg.maxDarkChunks)));
    const lit = new Array<boolean>(n).fill(true);
    const afterDark = new Array<boolean>(n).fill(false);
    const rng = new Rng(this.seed * 131 + this.salt * 31 + 17);

    // Platforms are ALWAYS visible ('lit' or eerie 'dim', never pitch-black 'dark')
    this.platformMood = rng.next() < 0.62 ? 'lit' : 'dim';

    if (maxDark > 0 && n > 3) {
      let i = 1;
      while (i < n - 1) {
        const litLen = rng.int(2, 3);
        i += litLen;
        if (i >= n - 1) break;

        const darkMaxHere = Math.min(maxDark, (n - 1) - i);
        const darkLen = rng.int(1, Math.max(1, darkMaxHere));
        for (let k = 0; k < darkLen && i < n - 1; k++, i++) lit[i] = false;
        if (i < n) afterDark[i] = true;
      }
    }

    lit[0] = true;
    lit[n - 1] = true; // guaranteed lit approach into every turn / flat hallway!
    this.chunkLit = lit;
    this.afterDarkFlags = afterDark;
  }

  beginSegment(o: { lastChunk: number; dir: -1 | 1; turnKind?: TurnKind; flatLen?: number; salt: number; baseDist: number }) {
    this.clear();
    this.lastChunk = o.lastChunk;
    this.turnDir = o.dir;
    this.turnType = o.turnKind ?? 'U';
    this.flatRunLen = Math.max(0, o.flatLen ?? 0);
    this.salt = o.salt;
    this.baseDist = o.baseDist;
    this.holes = new Set();
    this.clipPlane.constant = this.landT * STAIR.depth;
    this.planLighting();
  }

  setHoles(h: Set<number>) { this.holes = h; }

  get dir() { return this.turnDir; }
  get turnKind(): TurnKind { return this.turnType; }
  get flatLen() { return this.flatRunLen; }
  get dim() { return 1 - 0.28 * this.diffNow; }
  get landT() { return this.lastChunk * STAIR.stepsPerChunk; }
  get turnBaseT() { return this.landT + this.flatRunLen / STAIR.depth; }
  get doorT() { return this.turnBaseT + LAND.doorC; }

  get wallT() {
    if (this.turnType === 'U') return this.turnBaseT + U_TURN.depth / STAIR.depth;
    return this.turnBaseT + SQ_TURN.depth / STAIR.depth;
  }

  get turnStartT() {
    if (this.turnType === 'U') return this.turnBaseT;
    return this.turnBaseT + 0.6;
  }

  get exitPos(): THREE.Vector3 {
    const D = STAIR.depth, R = STAIR.rise, W = STAIR.width;
    if (this.turnType === 'U') {
      return new THREE.Vector3(this.turnDir * (W + U_TURN.gap), -this.landT * R, -(this.landT * D + this.flatRunLen));
    }
    return new THREE.Vector3(this.turnDir * LAND.doorHalf, -this.landT * R, -this.doorT * D);
  }

  get exitYaw(): number {
    return this.turnType === 'U' ? -this.turnDir * Math.PI : -this.turnDir * (Math.PI / 2);
  }

  setFrame(m: THREE.Matrix4 | null) {
    this.root.matrixAutoUpdate = !m;
    if (m) this.root.matrix.copy(m); else this.root.matrix.identity();
    this.root.matrixWorldNeedsUpdate = true;
  }

  marks() {
    const out: { index: number; hasLamp: boolean; dead: boolean; afterDark: boolean; isEnd: boolean; isFlat: boolean; side: -1 | 1; pos: THREE.Vector3 }[] = [];
    for (const c of this.chunks.values()) {
      out.push({
        index: c.index,
        hasLamp: c.hasLamp,
        dead: c.dead,
        afterDark: c.afterDark,
        isEnd: c.isEnd,
        isFlat: c.isFlat,
        side: c.side,
        pos: c.bulbWorld,
      });
    }
    for (const fm of this.flatMarks) out.push(fm);
    return out;
  }

  update(t: number, lights: THREE.SpotLight[], maxBuild = 99) {
    const n = STAIR.stepsPerChunk;
    const currentChunk = Math.floor(t / n);

    const hi = Math.min(currentChunk + STAIR.chunksAhead, this.lastChunk);
    let built = 0;
    for (let i = Math.max(0, currentChunk - STAIR.chunksBehind); i <= hi; i++) {
      if (!this.chunks.has(i)) {
        if (built++ >= maxBuild) break;
        const chunk = this.build(i);
        this.chunks.set(i, chunk);
        this.root.add(chunk.group);
      }
    }

    for (const [index, chunk] of this.chunks) {
      if (index < currentChunk - STAIR.chunksBehind ||
          index > currentChunk + STAIR.chunksAhead || index > this.lastChunk) {
        this.root.remove(chunk.group);
        chunk.bulbMaterial.dispose();
        this.chunks.delete(index);
      }
    }

    this.root.updateMatrixWorld(true);
    const cameraZ = -t * STAIR.depth;
    const now = performance.now() * 0.001;
    this.diffNow = THREE.MathUtils.clamp((this.baseDist + t * STAIR.depth) / cfg.diffDist, 0, 1);
    const dim = 1 - 0.28 * this.diffNow;

    const candidates: { chunk: Chunk; dist: number; level: number }[] = [];
    for (const [, chunk] of this.chunks) {
      if (!chunk.hasLamp) continue;
      const d = Math.abs(cameraZ - chunk.bulbWorld.z);
      const env = chunk.dead ? 0 : (1 - smooth(FAR.mid, FAR.far, d)) * chunk.lightScale;
      const level = env * this.flicker(chunk, now);

      chunk.bulbMaterial.color.setHex(this.style.light)
        .multiplyScalar(chunk.dead ? 0.025 : (0.18 + level * 1.85) * dim);

      if (!chunk.dead && level > 0.01) {
        candidates.push({ chunk, dist: d, level });
      }
    }

    candidates.sort((a, b) => a.dist - b.dist);

    lights.forEach((light, slot) => {
      const pick = candidates[slot];
      light.visible = true;
      light.userData.assigned = !!pick;
      if (!pick) { light.intensity = 0; return; }

      const { chunk, level } = pick;
      chunk.bulb.getWorldPosition(light.position);
      light.position.y -= 0.06;
      light.position.addScaledVector(
        new THREE.Vector3(-chunk.side, 0, 0).transformDirection(this.root.matrixWorld),
        0.14,
      );
      light.target.position.set(light.position.x - chunk.side * 0.25, light.position.y - 1, light.position.z);
      light.color.setHex(this.style.light);
      light.intensity = cfg.farLight * (chunk.isEnd ? 3.2 : 3.8) * level * dim;
      light.distance = chunk.isEnd ? 8.8 : 6.8;
      light.angle = chunk.isEnd ? 1.22 : 1.02;
      light.penumbra = 1;
      light.decay = 2;
    });
  }

  private flicker(chunk: Chunk, now: number) {
    if (now >= chunk.nextFlicker) {
      chunk.flickerUntil = now + 0.12 + Math.random() * 0.50;
      chunk.nextFlicker = chunk.flickerUntil + 1.5 + Math.random() * 6;
    }
    if (now < chunk.flickerUntil) {
      const s = Math.sin(now * 61 + chunk.index * 13.1) * Math.sin(now * 37 + chunk.index * 7.7);
      if (s > 0.35) return 1;
      return Math.random() < 0.5 ? 0.08 : 0.35;
    }
    return 1 - 0.04 * Math.abs(Math.sin(now * 47 + chunk.index));
  }

  private makeWallGeometry(side: -1 | 1, w0: number, w1: number, s0 = 0, s1 = 1) {
    const xa = side * THREE.MathUtils.lerp(w0, w1, s0) / 2;
    const xb = side * THREE.MathUtils.lerp(w0, w1, s1) / 2;
    return quadGeometry([
      new THREE.Vector3(xa, 0, -CHUNK_LEN * s0),
      new THREE.Vector3(xa, STAIR.height, -CHUNK_LEN * s0),
      new THREE.Vector3(xb, STAIR.height, -CHUNK_LEN * s1),
      new THREE.Vector3(xb, 0, -CHUNK_LEN * s1),
    ]);
  }

  private makeCeilingGeometry(w0: number, w1: number) {
    return quadGeometry([
      new THREE.Vector3(-w0 / 2, STAIR.height, 0),
      new THREE.Vector3(w0 / 2, STAIR.height, 0),
      new THREE.Vector3(w1 / 2, STAIR.height, -CHUNK_LEN),
      new THREE.Vector3(-w1 / 2, STAIR.height, -CHUNK_LEN),
    ]);
  }

  /** Builds the extended flat hallway (`z = 0 .. -flatLen`) before a turn platform, with wall sconces & ghost marks. */
  private addFlatHallway(group: THREE.Group, index: number, FL: number, Hc: number, bot: number) {
    if (FL <= 0.05) return;
    const W = STAIR.width;
    const uOf = (len: number) => len / CHUNK_LEN;
    const vOf = (h: number) => h / STAIR.height;

    // Flat floor slab
    const floor = new THREE.Mesh(this.boxGeo, this.mats.step);
    floor.scale.set(W + 0.12, STAIR.stepThickness, FL + 0.18);
    floor.position.set(0, -STAIR.stepThickness / 2, -(FL - 0.04) * 0.5);
    group.add(floor);

    // Side walls & ceiling
    for (const side of [-1, 1] as const) {
      const x = side * W / 2;
      group.add(new THREE.Mesh(quadGeometry([
        new THREE.Vector3(x, bot, 0.08), new THREE.Vector3(x, Hc, 0.08),
        new THREE.Vector3(x, Hc, -FL),   new THREE.Vector3(x, bot, -FL),
      ], uOf(FL), vOf(Hc - bot)), this.mats.wall));

      const base = new THREE.Mesh(this.boxGeo, this.mats.trim);
      base.scale.set(0.05, 0.16, FL); base.position.set(x, 0.07, -FL * 0.5);
      const dado = new THREE.Mesh(this.boxGeo, this.mats.trim);
      dado.scale.set(0.04, 0.07, FL); dado.position.set(x - side * 0.01, 1.05, -FL * 0.5);
      group.add(base, dado);
    }

    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(-W / 2, Hc, 0.08), new THREE.Vector3(W / 2, Hc, 0.08),
      new THREE.Vector3(W / 2, Hc, -FL),   new THREE.Vector3(-W / 2, Hc, -FL),
    ], W / CHUNK_LEN, (FL / CHUNK_LEN) * 3), this.mats.ceil));

    // Add evenly spaced wall sconces along the flat corridor + register flat ghost spawn marks!
    const lampCount = Math.max(1, Math.floor(FL / 4.8));
    this.flatMarks = [];
    for (let k = 0; k < lampCount; k++) {
      const zLoc = -((k + 0.5) / lampCount) * FL;
      const side: -1 | 1 = k % 2 === 0 ? 1 : -1;
      const wx = side * W / 2;
      const ly = STAIR.height - 0.52;

      const plate = new THREE.Mesh(this.boxGeo, this.lampMat);
      plate.scale.set(0.03, 0.14, 0.09); plate.position.set(wx - side * 0.015, ly, zLoc);
      const arm = new THREE.Mesh(this.boxGeo, this.lampMat);
      arm.scale.set(0.20, 0.022, 0.022); arm.position.set(wx - side * 0.10, ly + 0.02, zLoc);
      const shade = new THREE.Mesh(this.shadeGeo, this.lampMat);
      shade.position.set(wx - side * 0.20, ly, zLoc);
      const bm = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.style.light).multiplyScalar(1.4), fog: false });
      const bulb = new THREE.Mesh(this.bulbGeo, bm);
      bulb.position.set(wx - side * 0.20, ly - 0.02, zLoc);
      group.add(plate, arm, shade, bulb);

      const worldPos = new THREE.Vector3(
        wx - side * 0.20,
        group.position.y + ly - 0.02,
        group.position.z + zLoc,
      );
      this.flatMarks.push({
        index: index * 10 + 1 + k,
        hasLamp: true,
        dead: false,
        afterDark: false,
        isEnd: false,
        isFlat: true,
        side,
        pos: worldPos,
      });
    }
  }

  private build(index: number): Chunk {
    if (index === this.lastChunk) {
      return this.turnType === 'U' ? this.buildUTurn(index) : this.buildSquareTurn(index);
    }

    const { depth: D, rise: R, width: W, stepsPerChunk: N } = STAIR;
    const clipped = index === this.lastChunk - 1;
    const M = clipped ? this.cmats : { wall: this.mats.wall, ceil: this.mats.ceil, trim: this.mats.trim, rail: this.mats.rail };
    const group = new THREE.Group();
    group.position.set(0, -index * N * R, -index * N * D);

    if (index === 0) {
      const collarW = W + 0.14;
      const topPilL = new THREE.Mesh(this.boxGeo, this.mats.trim);
      topPilL.scale.set(0.08, STAIR.height + 0.4, 0.10);
      topPilL.position.set(-W / 2 - 0.02, STAIR.height * 0.5 - 0.2, 0.02);
      const topPilR = new THREE.Mesh(this.boxGeo, this.mats.trim);
      topPilR.scale.set(0.08, STAIR.height + 0.4, 0.10);
      topPilR.position.set(W / 2 + 0.02, STAIR.height * 0.5 - 0.2, 0.02);
      const topLintel = new THREE.Mesh(this.boxGeo, this.mats.trim);
      topLintel.scale.set(collarW, 0.12, 0.12);
      topLintel.position.set(0, STAIR.height - 0.18, 0.02);
      group.add(topPilL, topPilR, topLintel);
    }

    const wearRng = new Rng(this.seed * 313 + index * 997 + this.salt);
    for (let k = 0; k < N; k++) {
      const absoluteStep = index * N + k;
      if (this.holes.has(absoluteStep)) continue;
      const treadWidth = clipped ? W : widthAt(this.baseDist + absoluteStep * STEP_LEN);
      const tread = new THREE.Mesh(this.stepGeo, this.mats.step);

      const sagY = wearRng.range(-0.009, 0.004);
      const tiltZ = wearRng.range(-0.010, 0.010);
      const tiltX = wearRng.range(-0.008, 0.008);
      const shiftX = wearRng.range(-0.012, 0.012);

      tread.scale.set((treadWidth / W) * wearRng.range(0.99, 1.01), 1, wearRng.range(0.98, 1.03));
      tread.position.set(shiftX, -(k + 1) * R - STAIR.stepThickness / 2 + sagY, -(k + 0.5) * D);
      tread.rotation.set(tiltX, 0, tiltZ);
      group.add(tread);

      if (!wearRng.chance(0.12)) {
        const nosing = new THREE.Mesh(this.boxGeo, this.mats.trim);
        nosing.scale.set(treadWidth * wearRng.range(0.88, 1.0), 0.024, 0.036);
        nosing.position.set(wearRng.range(-0.04, 0.04), -(k + 1) * R - 0.012 + sagY, -(k + 1) * D + 0.018);
        nosing.rotation.z = tiltZ;
        group.add(nosing);
      }
    }

    const slope = new THREE.Group();
    slope.position.set(0, -0.5 * R, 0);
    slope.rotation.x = -SLOPE;
    group.add(slope);

    const startDistance = index * N * STEP_LEN;
    const w0 = index === 0 ? W : widthAt(this.baseDist + startDistance);
    const w1 = clipped ? W : widthAt(this.baseDist + startDistance + CHUNK_LEN);

    const left = new THREE.Mesh(this.makeWallGeometry(-1, w0, w1), M.wall);
    const right = new THREE.Mesh(this.makeWallGeometry(1, w0, w1), M.wall);
    const ceiling = new THREE.Mesh(this.makeCeilingGeometry(w0, w1), M.ceil);
    slope.add(left, right, ceiling);

    for (const side of [-1, 1] as const) {
      const len = CHUNK_LEN;
      const base = new THREE.Mesh(this.boxGeo, M.trim);
      base.scale.set(0.045, 0.16, len);
      base.position.set(side * (w0 + w1) / 4, 0.025, -len / 2);
      slope.add(base);

      const crown = new THREE.Mesh(this.boxGeo, M.trim);
      crown.scale.set(0.11, 0.075, len);
      crown.rotation.z = side * Math.PI / 4;
      crown.position.set(side * ((w0 + w1) / 4 - 0.035), STAIR.height - 0.035, -len / 2);
      slope.add(crown);

      const dado = new THREE.Mesh(this.boxGeo, M.trim);
      dado.scale.set(0.035, 0.07, len);
      dado.position.set(side * ((w0 + w1) / 4 - 0.01), 1.05, -len / 2);
      slope.add(dado);
    }

    const rail = new THREE.Mesh(this.railGeo, M.rail);
    rail.position.set(w0 / 2 - 0.075, 0.92, -CHUNK_LEN / 2);
    slope.add(rail);

    const isLit = this.chunkLit[index] ?? true;
    const afterDark = this.afterDarkFlags[index] ?? false;
    const dead = !isLit;
    const hasLamp = isLit || ((index + this.salt) % 2 === 0);
    const lampNo = index;
    const side: -1 | 1 = index % 2 === 0 ? 1 : -1;

    const bulbMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.style.light).multiplyScalar(0.1),
      fog: false,
    });
    let bulb: THREE.Object3D = new THREE.Object3D();
    bulb.position.set(0, STAIR.height - 0.55, -CHUNK_LEN / 2);
    slope.add(bulb);

    if (hasLamp) {
      const wallX = side * (w0 + w1) / 4;
      const lampX = wallX - side * 0.20;
      const lampY = STAIR.height - 0.55;
      const lampZ = -CHUNK_LEN / 2;

      const plate = new THREE.Mesh(this.boxGeo, this.lampMat);
      plate.scale.set(0.03, 0.14, 0.09); plate.position.set(wallX - side * 0.015, lampY, lampZ);
      const arm = new THREE.Mesh(this.boxGeo, this.lampMat);
      arm.scale.set(0.20, 0.022, 0.022); arm.position.set(wallX - side * 0.10, lampY + 0.02, lampZ);
      const shade = new THREE.Mesh(this.shadeGeo, this.lampMat);
      shade.position.set(lampX, lampY, lampZ);
      const bulbMesh = new THREE.Mesh(this.bulbGeo, bulbMaterial);
      bulbMesh.position.set(lampX, lampY - 0.02, lampZ);

      slope.add(plate, arm, shade, bulbMesh);
      bulb = bulbMesh;
    }

    const bulbWorld = new THREE.Vector3();
    bulb.getWorldPosition(bulbWorld);

    const rng = new Rng(this.seed * 7919 + (index + 100) * 104729 + this.salt);
    for (const propSide of ['left', 'right'] as const) {
      const pool = this.style.props.filter(p => p.side === 'both' || p.side === propSide);
      if (!pool.length) continue;
      const count = rng.int(0, this.style.propMax);
      for (let i = 0; i < count; i++) {
        const spec = rng.weighted(pool);
        const distance = rng.range(spec.margin, CHUNK_LEN - spec.margin);
        if (clipped && distance > CHUNK_LEN - 2.3) continue;

        const localWidth = THREE.MathUtils.lerp(w0, w1, distance / CHUNK_LEN);
        const holder = new THREE.Group();
        holder.add(spec.make(rng, this.kit));
        holder.position.set(
          propSide === 'left' ? -localWidth / 2 + 0.006 : localWidth / 2 - 0.006,
          rng.range(spec.y[0], spec.y[1]),
          -distance,
        );
        holder.rotation.y = propSide === 'left' ? Math.PI / 2 : -Math.PI / 2;
        slope.add(holder);
      }
    }

    const now = performance.now() * 0.001;
    return {
      index, group, bulb, bulbMaterial, bulbWorld,
      hasLamp, dead, afterDark, side, lampNo, isEnd: false, isFlat: false,
      lightScale: 1.0,
      nextFlicker: now + Math.random() * 5,
      flickerUntil: 0,
    };
  }

  // ================================================================= 1. BIG 180° SWITCHBACK (+ OPTIONAL FLAT HALLWAY)
    // ================================================================= 1. BIG 180° SWITCHBACK (+ OPTIONAL FLAT HALLWAY)
  private buildUTurn(index: number): Chunk {
    const { depth: D, rise: R, width: W, stepsPerChunk: N } = STAIR;
    const tL = index * N;
    const d = this.turnDir;
    const GAP = U_TURN.gap;
    const UL = U_TURN.depth;
    const FL = this.flatRunLen;
    const group = new THREE.Group();
    group.position.set(0, -tL * R, -tL * D);

    const Hc = STAIR.height / Math.cos(SLOPE) - 0.5 * R;
    const Hd = STAIR.height * Math.cos(SLOPE) - 0.5 * R;
    const bot = -0.55;
    const vOf = (h: number) => h / STAIR.height;
    const uOf = (len: number) => len / CHUNK_LEN;

    this.addFlatHallway(group, index, FL, Hc, bot);

    const xMin = d > 0 ? -W / 2 : -(1.5 * W + GAP);
    const xMax = d > 0 ? (1.5 * W + GAP) : W / 2;
    const totW = xMax - xMin;
    const xMid = (xMin + xMax) * 0.5;
    const z0 = -FL;
    const zBack = -(FL + UL);

    const deck = new THREE.Mesh(this.boxGeo, this.mats.step);
    deck.scale.set(totW + 0.14, STAIR.stepThickness, UL + 0.35);
    deck.position.set(xMid, -STAIR.stepThickness * 0.5 - 0.01, z0 - (UL - 0.12) * 0.5);
    group.add(deck);

    const thresh = new THREE.Mesh(this.boxGeo, this.mats.trim);
    thresh.scale.set(totW, 0.032, 0.06);
    thresh.position.set(xMid, -0.012, z0);
    group.add(thresh);

    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(xMin, bot, zBack), new THREE.Vector3(xMin, Hc, zBack),
      new THREE.Vector3(xMax, Hc, zBack),  new THREE.Vector3(xMax, bot, zBack),
    ], uOf(totW) * 1.4, vOf(Hc - bot)), this.mats.wall));

    const xInOuter = -d * W / 2;
    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(xInOuter, bot, z0 + 0.18), new THREE.Vector3(xInOuter, Hc, z0 + 0.18),
      new THREE.Vector3(xInOuter, Hc, zBack),      new THREE.Vector3(xInOuter, bot, zBack),
    ], uOf(UL), vOf(Hc - bot)), this.mats.wall));

    const xOutOuter = d * (1.5 * W + GAP);
    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(xOutOuter, bot, z0 + 0.18), new THREE.Vector3(xOutOuter, Hc, z0 + 0.18),
      new THREE.Vector3(xOutOuter, Hc, zBack),      new THREE.Vector3(xOutOuter, bot, zBack),
    ], uOf(UL), vOf(Hc - bot)), this.mats.wall));

    const spMid = d * (W / 2 + GAP * 0.5);
    const spine = new THREE.Mesh(this.boxGeo, this.mats.wall);
    spine.scale.set(GAP + 0.04, Hc - bot, 0.42);
    spine.position.set(spMid, (Hc + bot) * 0.5, z0 - 0.14);
    group.add(spine);

    for (const px of [xMin + 0.04, xMax - 0.04]) {
      for (const pz of [z0 - 0.02, zBack + 0.04]) {
        const pil = new THREE.Mesh(this.boxGeo, this.mats.trim);
        pil.scale.set(0.09, Hc, 0.09);
        pil.position.set(px, Hc * 0.5, pz);
        group.add(pil);
      }
    }
    const spineCap = new THREE.Mesh(this.boxGeo, this.mats.trim);
    spineCap.scale.set(GAP + 0.08, Hc, 0.08);
    spineCap.position.set(spMid, Hc * 0.5, z0 - 0.34);
    group.add(spineCap);

    const xOutA = d * (W / 2 + GAP);
    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(xOutA, Hd, z0),     new THREE.Vector3(xOutA, Hc, z0),
      new THREE.Vector3(xOutOuter, Hc, z0), new THREE.Vector3(xOutOuter, Hd, z0),
    ], uOf(W), vOf(Hc - Hd)), this.mats.wall));

    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(xMin, Hc, z0 + 0.18), new THREE.Vector3(xMax, Hc, z0 + 0.18),
      new THREE.Vector3(xMax, Hc, zBack),     new THREE.Vector3(xMin, Hc, zBack),
    ], totW / CHUNK_LEN, (UL / CHUNK_LEN) * 3), this.mats.ceil));

    const backBase = new THREE.Mesh(this.boxGeo, this.mats.trim);
    backBase.scale.set(totW, 0.16, 0.05); backBase.position.set(xMid, 0.07, zBack + 0.025);
    const backDado = new THREE.Mesh(this.boxGeo, this.mats.trim);
    backDado.scale.set(totW, 0.07, 0.04); backDado.position.set(xMid, 1.05, zBack + 0.02);
    const backCrown = new THREE.Mesh(this.boxGeo, this.mats.trim);
    backCrown.scale.set(totW, 0.09, 0.09); backCrown.position.set(xMid, Hc - 0.04, zBack + 0.04);
    group.add(backBase, backDado, backCrown);

    for (const sx of [xInOuter, xOutOuter]) {
      const sb = new THREE.Mesh(this.boxGeo, this.mats.trim);
      sb.scale.set(0.05, 0.16, UL); sb.position.set(sx, 0.07, z0 - UL * 0.5);
      const sd = new THREE.Mesh(this.boxGeo, this.mats.trim);
      sd.scale.set(0.04, 0.07, UL); sd.position.set(sx, 1.05, z0 - UL * 0.5);
      group.add(sb, sd);
    }

    const lightScale = this.platformMood === 'lit' ? 1.0 : 0.65;
    const bulbMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.style.light).multiplyScalar(0.1), fog: false,
    });
    const lampX = xMid, lampY = STAIR.height - 0.50, lampZ = zBack + 0.22;
    const plate = new THREE.Mesh(this.boxGeo, this.lampMat);
    plate.scale.set(0.09, 0.14, 0.03); plate.position.set(lampX, lampY, zBack + 0.015);
    const arm = new THREE.Mesh(this.boxGeo, this.lampMat);
    arm.scale.set(0.022, 0.022, 0.20); arm.position.set(lampX, lampY + 0.02, zBack + 0.10);
    const shade = new THREE.Mesh(this.shadeGeo, this.lampMat);
    shade.position.set(lampX, lampY, lampZ);
    const bulb = new THREE.Mesh(this.bulbGeo, bulbMaterial);
    bulb.position.set(lampX, lampY - 0.02, lampZ);
    group.add(plate, arm, shade, bulb);

    const bulbWorld = new THREE.Vector3();
    bulb.getWorldPosition(bulbWorld);
    const now = performance.now() * 0.001;
    return {
      index, group, bulb, bulbMaterial, bulbWorld,
      hasLamp: true, dead: false, afterDark: false, side: d, lampNo: 1000 + d, isEnd: true, isFlat: false,
      lightScale,
      nextFlicker: now + 3 + Math.random() * 5,
      flickerUntil: 0,
    };
  }

  // ================================================================= 2. SQUARE 90° PLATFORM (+ OPTIONAL FLAT HALLWAY)
  private buildSquareTurn(index: number): Chunk {
    const { depth: D, rise: R, width: W, stepsPerChunk: N } = STAIR;
    const tL = index * N;
    const FL = this.flatRunLen;
    const group = new THREE.Group();
    group.position.set(0, -tL * R, -tL * D);

    const Hc = STAIR.height / Math.cos(SLOPE) - 0.5 * R;
    const Hd = STAIR.height * Math.cos(SLOPE) - 0.5 * R;
    const bot = -0.55;
    const vOf = (h: number) => h / STAIR.height;
    const uOf = (len: number) => len / CHUNK_LEN;

    this.addFlatHallway(group, index, FL, Hc, bot);

    const dc = FL + LAND.doorC * D;
    const dh = LAND.doorHalf;
    const d0 = dc - dh;
    const d1 = dc + dh;
    const LL = FL + SQ_TURN.depth;
    const z0 = -FL;

    const deck = new THREE.Mesh(this.boxGeo, this.mats.step);
    deck.scale.set(W + 0.14, STAIR.stepThickness, SQ_TURN.depth + 0.35);
    deck.position.set(0, -STAIR.stepThickness * 0.5 - 0.01, z0 - (SQ_TURN.depth - 0.12) * 0.5);
    group.add(deck);

    const thresh = new THREE.Mesh(this.boxGeo, this.mats.trim);
    thresh.scale.set(W, 0.032, 0.06);
    thresh.position.set(0, -0.012, z0);
    group.add(thresh);

    const strip = (side: -1 | 1, za: number, zb: number, y0: number, y1: number) => {
      const x = side * W / 2;
      group.add(new THREE.Mesh(quadGeometry([
        new THREE.Vector3(x, y0, -za), new THREE.Vector3(x, y1, -za),
        new THREE.Vector3(x, y1, -zb), new THREE.Vector3(x, y0, -zb),
      ], uOf(zb - za), vOf(y1 - y0)), this.mats.wall));
    };

    for (const side of [-1, 1] as const) {
      if (side === this.turnDir) {
        strip(side, FL - 0.18, d0, bot, Hc);
        strip(side, d1, LL, bot, Hc);
        strip(side, d0, d1, Hd, Hc);
      } else {
        strip(side, FL - 0.18, LL, bot, Hc);
      }
    }

    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(-W / 2, bot, -LL), new THREE.Vector3(-W / 2, Hc, -LL),
      new THREE.Vector3(W / 2, Hc, -LL),   new THREE.Vector3(W / 2, bot, -LL),
    ], uOf(W), vOf(Hc - bot)), this.mats.wall));

    group.add(new THREE.Mesh(quadGeometry([
      new THREE.Vector3(-W / 2, Hc, z0 + 0.18), new THREE.Vector3(W / 2, Hc, z0 + 0.18),
      new THREE.Vector3(W / 2, Hc, -LL),        new THREE.Vector3(-W / 2, Hc, -LL),
    ], W / CHUNK_LEN, (SQ_TURN.depth / CHUNK_LEN) * 3), this.mats.ceil));

    for (const sx of [-W / 2, W / 2]) {
      for (const pz of [z0 - 0.02, -LL + 0.04]) {
        const pil = new THREE.Mesh(this.boxGeo, this.mats.trim);
        pil.scale.set(0.09, Hc, 0.09);
        pil.position.set(sx, Hc * 0.5, pz);
        group.add(pil);
      }
    }
    const backBase = new THREE.Mesh(this.boxGeo, this.mats.trim);
    backBase.scale.set(W, 0.16, 0.05); backBase.position.set(0, 0.07, -LL + 0.025);
    const backDado = new THREE.Mesh(this.boxGeo, this.mats.trim);
    backDado.scale.set(W, 0.07, 0.04); backDado.position.set(0, 1.05, -LL + 0.02);
    group.add(backBase, backDado);

    const trimSeg = (side: -1 | 1, za: number, zb: number) => {
      const len = zb - za, zc = -(za + zb) / 2, x = side * W / 2;
      if (len < 0.04) return;
      const base = new THREE.Mesh(this.boxGeo, this.mats.trim);
      base.scale.set(0.045, 0.16, len); base.position.set(x, 0.07, zc);
      const dado = new THREE.Mesh(this.boxGeo, this.mats.trim);
      dado.scale.set(0.035, 0.07, len); dado.position.set(x - side * 0.01, 1.05, zc);
      group.add(base, dado);
    };
    for (const side of [-1, 1] as const) {
      if (side === this.turnDir) { trimSeg(side, FL, d0); trimSeg(side, d1, LL); }
      else trimSeg(side, FL, LL);
    }

    const lightScale = this.platformMood === 'lit' ? 1.0 : 0.65;
    const side: -1 | 1 = (-this.turnDir) as -1 | 1;
    const bulbMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.style.light).multiplyScalar(0.1), fog: false,
    });
    const lampX = side * (W / 2 - 0.20), lampY = STAIR.height - 0.50, lampZ = -dc;
    const plate = new THREE.Mesh(this.boxGeo, this.lampMat);
    plate.scale.set(0.03, 0.14, 0.09); plate.position.set(side * (W / 2 - 0.015), lampY, lampZ);
    const arm = new THREE.Mesh(this.boxGeo, this.lampMat);
    arm.scale.set(0.20, 0.022, 0.022); arm.position.set(side * (W / 2 - 0.10), lampY + 0.02, lampZ);
    const shade = new THREE.Mesh(this.shadeGeo, this.lampMat);
    shade.position.set(lampX, lampY, lampZ);
    const bulb = new THREE.Mesh(this.bulbGeo, bulbMaterial);
    bulb.position.set(lampX, lampY - 0.02, lampZ);
    group.add(plate, arm, shade, bulb);

    const bulbWorld = new THREE.Vector3();
    bulb.getWorldPosition(bulbWorld);
    const now = performance.now() * 0.001;
    return {
      index, group, bulb, bulbMaterial, bulbWorld,
      hasLamp: true, dead: false, afterDark: false, side, lampNo: 1000 + this.turnDir, isEnd: true, isFlat: false,
      lightScale,
      nextFlicker: now + 3 + Math.random() * 5,
      flickerUntil: 0,
    };
  }



  // ================================================================= 2. SQUARE 90° PLATFORM (+ OPTIONAL FLAT HALLWAY)
  
}
