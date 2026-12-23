import * as THREE from 'three';

export const SUN = {
  dir:  { value: new THREE.Vector3(0.56, 0.62, -0.55).normalize() },
  col:  { value: new THREE.Color(0xfff4d9) },
  fog:  { value: new THREE.Color(0xa6cbe3) },
  fogS: { value: new THREE.Color(0xf0ebd8) },
  fogD: { value: 0.0024 },
  time: { value: 0 },
};
