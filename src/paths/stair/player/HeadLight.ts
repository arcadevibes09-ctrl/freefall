import * as THREE from 'three';
import { cfg } from '../config';

export const expComp = () => Math.min(1.12 / Math.max(cfg.exposure, 0.1), 12);
const FEET = 0.012;

export class HeadLight {
  readonly light: THREE.PointLight;

  constructor(camera: THREE.Camera) {
    this.light = new THREE.PointLight(0xffe8c8, 0, 2.0, 2);
    this.light.position.set(0.1, -0.7, -0.7);
    this.light.visible = false;
    camera.add(this.light);
  }

  update() {
    const on = cfg.headlightIntensity > 0.01;
    this.light.visible = on;
    this.light.intensity = on ? cfg.headlightIntensity * FEET * expComp() : 0;
  }
}
