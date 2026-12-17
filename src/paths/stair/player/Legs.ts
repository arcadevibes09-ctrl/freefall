import * as THREE from 'three';
import { cfg, floorY, groundY, zAt, LEG } from '../config';

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();

// Two procedural legs with 2-bone IK. Feet are planted on real treads: each foot owns every
// other tread, stays put for one step, then swings two treads ahead while the other plants.
export class Legs {
  readonly group = new THREE.Group();
  private parts: { thigh: THREE.Mesh; shin: THREE.Mesh; foot: THREE.Mesh }[] = [];
  private cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  private box = new THREE.BoxGeometry(1, 1, 1);
  private pants = new THREE.MeshStandardMaterial({ color: 0x2a3040, roughness: 0.9 });
  private shoe = new THREE.MeshStandardMaterial({ color: 0x16130f, roughness: 0.7 });

  constructor(scene: THREE.Scene) {
    for (let j = 0; j < 2; j++) {
      const thigh = new THREE.Mesh(this.cyl, this.pants);
      const shin = new THREE.Mesh(this.cyl, this.pants);
      const foot = new THREE.Mesh(this.box, this.shoe);
      foot.scale.set(0.11, 0.08, 0.28);
      for (const m of [thigh, shin, foot]) { m.frustumCulled = false; this.group.add(m); }
      this.parts.push({ thigh, shin, foot });
    }
    scene.add(this.group);
  }

  // lift = jump height (m), crouch = how far the hips sink while ducking (m), tuck = 0..1 legs pulled up in the air
  update(t: number, lift = 0, crouch = 0, tuck = 0) {
    this.group.visible = cfg.legs;
    if (!cfg.legs) return;
    const tl = t + cfg.legsAhead; // legs are drawn slightly ahead of the camera so feet enter view

    for (let j = 0; j < 2; j++) {
      const side = j === 0 ? -1 : 1;
      const w = tl - (j - 0.5);
      const n = Math.floor(w / 2);
      const r = w - 2 * n;
      const m = j + 2 * n;

      let A: number, y: number;
      if (r < 1) { A = m + 0.5; y = groundY(m); }
      else {
        const s = r - 1, e = s * s * (3 - 2 * s);
        A = m + 0.5 + 2 * e;
        y = groundY(m) + (groundY(m + 2) - groundY(m)) * e + Math.sin(Math.PI * s) * 0.16;
      }

      const x = side * LEG.gap;
      const hip = new THREE.Vector3(x, floorY(tl) + LEG.hip + lift - crouch, zAt(tl));
      const foot = new THREE.Vector3(x, y, zAt(A));
      if (tuck > 0.001) { // in the air: lead knee up, trailing leg back
        const air = new THREE.Vector3(x, hip.y - (j === 0 ? 0.62 : 0.86), hip.z + (j === 0 ? -0.34 : 0.16));
        foot.lerp(air, tuck);
      }
      const knee = this.solve(hip, foot);

      const p = this.parts[j];
      this.limb(p.thigh, hip, knee, 0.16);
      this.limb(p.shin, knee, foot, 0.12);
      p.foot.position.set(foot.x, foot.y + 0.04, foot.z - 0.06);
    }
  }

  // 2-bone IK in the (z,y) plane; knee always bends toward the walking direction (-z)
  private solve(hip: THREE.Vector3, foot: THREE.Vector3): THREE.Vector3 {
    const a = LEG.thigh, b = LEG.shin;
    let dz = foot.z - hip.z, dy = foot.y - hip.y;
    const maxD = a + b - 0.002;
    let d = Math.hypot(dy, dz);
    if (d > maxD) { foot.y = hip.y + (dy / d) * maxD; foot.z = hip.z + (dz / d) * maxD; dy = foot.y - hip.y; dz = foot.z - hip.z; d = maxD; }
    d = Math.max(d, 0.15);
    const alpha = Math.acos(THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const base = Math.atan2(dy, dz);
    const c1 = base + alpha, c2 = base - alpha;
    const ang = hip.z + a * Math.cos(c1) < hip.z + a * Math.cos(c2) ? c1 : c2;
    return new THREE.Vector3(hip.x, hip.y + a * Math.sin(ang), hip.z + a * Math.cos(ang));
  }

  private limb(mesh: THREE.Mesh, p1: THREE.Vector3, p2: THREE.Vector3, thick: number) {
    tmp.subVectors(p2, p1);
    const len = tmp.length();
    mesh.position.copy(p1).addScaledVector(tmp, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, tmp.normalize());
    mesh.scale.set(thick, len, thick);
  }
}
