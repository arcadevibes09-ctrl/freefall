import * as THREE from 'three';
import { Builder } from './Builder';
import type { Zone } from './Builder';
import * as S from './Sets';
import { buildTransition } from './Transitions';
import { cfg } from '../config';

const ALL_ZONES: Zone[] = [
  'street', 'cloudwall', 'leap', 'fire', 'house', 'parking',
  'subway', 'bridge', 'construction', 'atrium', 'canal',
];

/**
 * 11-zone sequencer with balanced turn tracking (`netTurn` strictly in [-1, 0, +1])
 * so longer turning routes never backtrack or clip earlier buildings.
 */
export class Level {
  readonly b = new Builder();
  private root = new THREE.Group();
  private groups: THREE.Group[] = [];
  private hist: Zone[] = [];
  private built = 0;
  private netTurn = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    this.b.pt(0, 0, 0, false, false, 1, 0);
    while (this.b.pts.length < cfg.aheadBuilt) this.gen();
  }

  get pts() { return this.b.pts; }

  update(i: number): void {
    for (let g = 0; g < 3 && this.b.pts.length - 1 - i < cfg.aheadBuilt; g++) {
      this.gen();
    }
  }

  private pickZone(): Zone {
    const tour: Zone[] = [
      'street', 'parking', 'cloudwall', 'leap', 'fire', 'canal',
      'bridge', 'subway', 'construction', 'atrium', 'house',
    ];
    if (this.built < tour.length) return tour[this.built];

    const recent = this.hist.slice(-5);
    const pool = ALL_ZONES.filter(z => !recent.includes(z));
    const list = pool.length ? pool : ALL_ZONES;
    return list[Math.floor(Math.random() * list.length)];
  }

  private nextTurn(): -1 | 1 {
    const t: -1 | 1 =
      this.netTurn === 0 ? (Math.random() < 0.5 ? -1 : 1) : (this.netTurn > 0 ? -1 : 1);
    this.netTurn += t;
    return t;
  }

  private gen(): void {
    const prev = this.hist[this.hist.length - 1];
    const zone = this.pickZone();
    const diff = THREE.MathUtils.clamp(this.b.totalDist / cfg.rampDist, 0, 1);

    if (prev) {
      buildTransition(this.b, prev, zone, diff);
    }

    if (zone === 'street') {
      S.street(this.b, this.nextTurn(), diff);
    } else if (zone === 'cloudwall') {
      S.cloudWall(this.b, diff);
    } else if (zone === 'fire') {
      S.fireEscape(this.b, this.nextTurn(), diff);
    } else if (zone === 'parking') {
      S.parking(this.b, this.nextTurn(), diff);
    } else if (zone === 'subway') {
      S.subway(this.b, this.nextTurn(), diff);
    } else if (zone === 'house') {
      S.house(this.b, diff);
    } else if (zone === 'bridge') {
      S.bridge(this.b, this.nextTurn(), diff);
    } else if (zone === 'construction') {
      S.construction(this.b, diff);
    } else if (zone === 'atrium') {
      S.atrium(this.b, diff);
    } else if (zone === 'canal') {
      S.canal(this.b, diff);
    } else {
      S.leap(this.b, this.nextTurn(), diff);
    }

    const grp = this.b.flush();
    this.root.add(grp);
    this.groups.push(grp);

    this.hist.push(zone);
    this.built++;

    while (this.groups.length > 8) {
      const old = this.groups.shift()!;
      this.root.remove(old);
      old.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
    }
  }
}
