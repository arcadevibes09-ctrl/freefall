import * as THREE from 'three';
import { merge, xform } from '../../gfx/geo';

const ironMat = new THREE.MeshStandardMaterial({ color: 0x20252c, roughness: 0.80, metalness: 0.45 });
const steelMat = new THREE.MeshStandardMaterial({ color: 0x353c44, roughness: 0.68, metalness: 0.55 });
const bladeMat = new THREE.MeshStandardMaterial({ color: 0x52606b, roughness: 0.88, metalness: 0.14 });
const ochreMat = new THREE.MeshStandardMaterial({ color: 0x6b5c42, roughness: 0.86, metalness: 0.12 });
const plaqueMat = new THREE.MeshStandardMaterial({ color: 0x2a313a, roughness: 0.84, metalness: 0.18 });
const chalkMat = new THREE.MeshStandardMaterial({ color: 0x737d84, roughness: 0.92, metalness: 0.04 });

type Style = 'outdoor' | 'industrial' | 'indoor';
const cache = new Map<string, { a: THREE.BufferGeometry; b: THREE.BufferGeometry }>();

function getGeos(style: Style, dir: -1 | 1) {
  const key = `${style}_${dir}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let res: { a: THREE.BufferGeometry; b: THREE.BufferGeometry };
  if (style === 'industrial') {
    // Low bolted steel bracket + small weathered ochre directional tab (fire escape / construction)
    res = {
      a: merge([
        xform(new THREE.BoxGeometry(0.032, 0.84, 0.032), 0, 0.42, 0, 0.02, 0, -0.02),
        xform(new THREE.BoxGeometry(0.11, 0.025, 0.11), 0, 0.015, 0),
      ]),
      b: merge([
        xform(new THREE.BoxGeometry(0.22, 0.068, 0.02), dir * 0.10, 0.76, 0.012, 0, 0, dir * 0.03),
        xform(new THREE.BoxGeometry(0.065, 0.046, 0.02), dir * 0.22, 0.76, 0.012, 0, 0, 0.785),
      ]),
    };
  } else if (style === 'indoor') {
    // Slim conduit stem + compact matte corridor plaque with hairline chevron (parking / subway / house / atrium)
    res = {
      a: merge([
        xform(new THREE.CylinderGeometry(0.014, 0.016, 0.88, 6), 0, 0.44, 0),
        xform(new THREE.BoxGeometry(0.24, 0.10, 0.018), 0, 0.84, 0.01),
      ]),
      b: merge([
        xform(new THREE.BoxGeometry(0.09, 0.018, 0.01), dir * 0.02, 0.862, 0.022, 0, 0, -dir * 0.65),
        xform(new THREE.BoxGeometry(0.09, 0.018, 0.01), dir * 0.02, 0.818, 0.022, 0, 0, dir * 0.65),
      ]),
    };
  } else {
    // Slim weathered street iron post + Wild-style compact directional finger-blade (street / bridge / rooftop)
    res = {
      a: xform(new THREE.CylinderGeometry(0.018, 0.024, 0.94, 6), 0, 0.47, 0, 0.03, 0, -0.02),
      b: merge([
        xform(new THREE.BoxGeometry(0.26, 0.074, 0.022), dir * 0.12, 0.84, 0.01, 0, 0, 0.02),
        xform(new THREE.BoxGeometry(0.068, 0.052, 0.022), dir * 0.26, 0.84, 0.01, 0, 0, 0.785),
      ]),
    };
  }
  cache.set(key, res);
  return res;
}

export function buildCityTurnSign(dir: -1 | 1, zone = 'street'): THREE.Group {
  const style: Style =
    zone === 'fire' || zone === 'construction' ? 'industrial'
      : zone === 'parking' || zone === 'subway' || zone === 'house' || zone === 'atrium' ? 'indoor'
      : 'outdoor';
  const { a, b } = getGeos(style, dir);
  const g = new THREE.Group();
  g.add(
    new THREE.Mesh(a, style === 'industrial' ? steelMat : style === 'indoor' ? plaqueMat : ironMat),
    new THREE.Mesh(b, style === 'industrial' ? ochreMat : style === 'indoor' ? chalkMat : bladeMat),
  );
  return g;
}
