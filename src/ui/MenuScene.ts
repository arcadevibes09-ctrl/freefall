import * as THREE from 'three';
import { makeTexture } from '../paths/stair/world/textures';
import { Rng } from '../paths/stair/core/rng';

const STEP_DEPTH = 0.46;
const STEP_RISE = 0.23;
const HALF_W = 1.18;
const WALL_H = 3.25;
const STEP_POOL = 34;
const LAMP_EVERY = 7;

interface LampRig {
  group: THREE.Group;
  light: THREE.PointLight;
  bulbMat: THREE.MeshBasicMaterial;
  coneMat: THREE.MeshBasicMaterial;
}

/**
 * Real Three.js textured concrete ascending stairwell for the Splash & Select Menu.
 * Uses the game's actual procedural concrete/construction textures, bump maps,
 * real point-light pools, metallic handrails, volumetric lamp cones, and red portal haze.
 */
export class MenuScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;

  private steps: THREE.Mesh[] = [];
  private wallL: THREE.Mesh;
  private wallR: THREE.Mesh;
  private ceiling: THREE.Mesh;
  private railL: THREE.Mesh;
  private railR: THREE.Mesh;
  private portalGroup = new THREE.Group();
  private portalLight: THREE.PointLight;
  private portalGlowMat: THREE.MeshBasicMaterial;
  private lamps: LampRig[] = [];

  private textures: THREE.Texture[] = [];
  private materials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'ff-bg-webgl';
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 42);
    this.scene.background = new THREE.Color(0x010102);
    this.scene.fog = new THREE.FogExp2(0x010102, 0.135);

    const rng = new Rng(90421);
    const wallTex = makeTexture({ kind: 'construction', base: [108, 108, 104] }, rng);
    wallTex.repeat.set(9, 1.5);
    const stepTex = makeTexture({ kind: 'concrete', base: [92, 92, 90] }, rng);
    stepTex.repeat.set(1.5, 0.55);
    this.textures.push(wallTex, stepTex);

    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      bumpMap: wallTex,
      bumpScale: 0.42,
      roughness: 0.94,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0x09090b,
      roughness: 0.98,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const stepMat = new THREE.MeshStandardMaterial({
      map: stepTex,
      bumpMap: stepTex,
      bumpScale: 0.34,
      roughness: 0.72,
      metalness: 0.08,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d40,
      roughness: 0.34,
      metalness: 0.78,
    });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x111214,
      roughness: 0.65,
      metalness: 0.4,
      side: THREE.DoubleSide,
    });
    const cordMat = new THREE.MeshBasicMaterial({ color: 0x080809 });
    this.materials.push(wallMat, ceilMat, stepMat, railMat, shadeMat, cordMat);

    // Very dim cold ambient so walls fall into pure pitch-black away from lamps
    const hemi = new THREE.HemisphereLight(0x2d3238, 0x050506, 0.16);
    this.scene.add(hemi);

    // Ascending step geometry (solid riser + tread)
    const stepGeo = new THREE.BoxGeometry(HALF_W * 2 + 0.06, STEP_RISE + 0.28, STEP_DEPTH + 0.02);
    this.geometries.push(stepGeo);
    for (let i = 0; i < STEP_POOL; i++) {
      const m = new THREE.Mesh(stepGeo, stepMat);
      this.scene.add(m);
      this.steps.push(m);
    }

    // Sloped concrete side walls & ceiling running parallel to the ascending flight
    const slopeAngle = Math.atan2(STEP_RISE, STEP_DEPTH);
    const flightLen = 28;
    const wallGeo = new THREE.PlaneGeometry(flightLen, WALL_H + 1.2);
    const ceilGeo = new THREE.PlaneGeometry(HALF_W * 2 + 0.1, flightLen);
    this.geometries.push(wallGeo, ceilGeo);

    this.wallL = new THREE.Mesh(wallGeo, wallMat);
    this.wallL.rotation.order = 'YXZ';
    this.wallL.rotation.y = Math.PI / 2;
    this.wallL.rotation.z = -slopeAngle;

    this.wallR = new THREE.Mesh(wallGeo, wallMat);
    this.wallR.rotation.order = 'YXZ';
    this.wallR.rotation.y = -Math.PI / 2;
    this.wallR.rotation.z = slopeAngle;

    this.ceiling = new THREE.Mesh(ceilGeo, ceilMat);
    this.ceiling.rotation.order = 'YXZ';
    this.ceiling.rotation.x = Math.PI / 2 + slopeAngle;

    this.scene.add(this.wallL, this.wallR, this.ceiling);

    // Real 3D cylindrical metal handrails catching specular lamp highlights
    const railGeo = new THREE.CylinderGeometry(0.026, 0.026, flightLen, 10);
    railGeo.rotateX(Math.PI / 2);
    this.geometries.push(railGeo);

    this.railL = new THREE.Mesh(railGeo, railMat);
    this.railL.rotation.x = slopeAngle;
    this.railR = new THREE.Mesh(railGeo, railMat);
    this.railR.rotation.x = slopeAngle;
    this.scene.add(this.railL, this.railR);

    // 3 hanging industrial dome lamps with soft volumetric light cones & real point lights
    const cordGeo = new THREE.CylinderGeometry(0.008, 0.008, 1.4, 6);
    const shadeGeo = new THREE.SphereGeometry(0.16, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const bulbGeo = new THREE.SphereGeometry(0.055, 10, 8);
    const coneGeo = new THREE.ConeGeometry(0.95, 2.2, 20, 1, true);
    coneGeo.translate(0, -1.1, 0);
    this.geometries.push(cordGeo, shadeGeo, bulbGeo, coneGeo);

    const coneTex = this.makeConeGradientTex();
    this.textures.push(coneTex);

    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.y = 0.72;
      const shade = new THREE.Mesh(shadeGeo, shadeMat);
      shade.position.y = -0.02;

      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xf4f6f0, fog: false });
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.y = -0.01;

      const coneMat = new THREE.MeshBasicMaterial({
        map: coneTex,
        color: 0xdce4e0,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.y = 0.0;

      const light = new THREE.PointLight(0xeef2ea, 5.2, 7.6, 2.0);
      light.position.y = -0.18;

      g.add(cord, shade, bulb, cone, light);
      this.scene.add(g);
      this.materials.push(bulbMat, coneMat);
      this.lamps.push({ group: g, light, bulbMat, coneMat });
    }

    // Far crimson portal mist + hairline doorframe at top of the ascending flight
    const redMistTex = this.makeRedMistTex();
    this.textures.push(redMistTex);

    this.portalGlowMat = new THREE.MeshBasicMaterial({
      map: redMistTex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const mistPlaneGeo = new THREE.PlaneGeometry(2.3, 2.5);
    const mistPlane = new THREE.Mesh(mistPlaneGeo, this.portalGlowMat);
    mistPlane.position.set(0, 1.05, 0.04);

    // Subtle thin glowing red doorframe edges
    const frameMat = new THREE.MeshBasicMaterial({ color: 0x7c1014, fog: false });
    const postGeo = new THREE.BoxGeometry(0.032, 1.95, 0.03);
    const barGeo = new THREE.BoxGeometry(1.42, 0.032, 0.03);
    const leftPost = new THREE.Mesh(postGeo, frameMat);
    leftPost.position.set(-0.70, 0.98, 0.06);
    const rightPost = new THREE.Mesh(postGeo, frameMat);
    rightPost.position.set(0.70, 0.98, 0.06);
    const topBar = new THREE.Mesh(barGeo, frameMat);
    topBar.position.set(0, 1.94, 0.06);
    const botBar = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xb81a20, fog: false }));
    botBar.position.set(0, 0.02, 0.06);

    this.portalLight = new THREE.PointLight(0xc8161c, 5.8, 7.5, 1.7);
    this.portalLight.position.set(0, 0.72, 0.95);

    this.geometries.push(mistPlaneGeo, postGeo, barGeo);
    this.materials.push(this.portalGlowMat, frameMat);

    this.portalGroup.add(mistPlane, leftPost, rightPost, topBar, botBar, this.portalLight);
    this.scene.add(this.portalGroup);

    this.resize();
  }

  private makeConeGradientTex(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0.0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.35, 'rgba(230,235,235,0.35)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private makeRedMistTex(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    // Soft smoky red core + stronger floor glow just like reference
    const g = ctx.createRadialGradient(128, 170, 8, 128, 146, 118);
    g.addColorStop(0.0, 'rgba(225,26,32,0.78)');
    g.addColorStop(0.32, 'rgba(150,16,22,0.38)');
    g.addColorStop(0.68, 'rgba(72,6,10,0.12)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  resize(): void {
    if (this.disposed) return;
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Renders the ascending concrete staircase strictly locked to `climbSteps`:
   * Sliding forward climbs up the steps; sliding back steps down to that exact stair.
   */
  render(climbSteps: number, time: number, isSplash: boolean): void {
    if (this.disposed) return;

    // Camera physically climbs UP along the ascending stairwell
    const camY = climbSteps * STEP_RISE + 1.52;
    const camZ = -climbSteps * STEP_DEPTH + 1.55;
    this.camera.position.set(0, camY, camZ);
    this.camera.rotation.set(isSplash ? 0.24 : 0.21, 0, 0, 'YXZ');

    // Anchor pooled 3D steps to integer world step indices so there is ZERO sliding or drift!
    const baseStep = Math.floor(climbSteps) - 3;
    for (let i = 0; i < STEP_POOL; i++) {
      const k = baseStep + i;
      const m = this.steps[i];
      m.position.set(
        0,
        (k + 1) * STEP_RISE - (STEP_RISE + 0.28) * 0.5,
        -(k + 0.5) * STEP_DEPTH,
      );
    }

    // Anchor walls, ceiling & handrails to follow the visible flight while keeping texture locked in world space!
    const midK = climbSteps + 10;
    const midY = midK * STEP_RISE;
    const midZ = -midK * STEP_DEPTH;

    const wallTex = this.textures[0];
    const slopeLen = Math.hypot(STEP_DEPTH, STEP_RISE);
    wallTex.offset.x = (climbSteps * slopeLen) / 3.1;

    this.wallL.position.set(-HALF_W, midY + WALL_H * 0.5 - 0.1, midZ);
    this.wallR.position.set(HALF_W, midY + WALL_H * 0.5 - 0.1, midZ);
    this.ceiling.position.set(0, midY + WALL_H, midZ);

    this.railL.position.set(-(HALF_W - 0.11), midY + 0.88, midZ);
    this.railR.position.set(HALF_W - 0.11, midY + 0.88, midZ);

    // Anchor hanging lamps to exact world step multiples (every LAMP_EVERY steps)
    const firstLampK = Math.floor((climbSteps + 2) / LAMP_EVERY) * LAMP_EVERY + 4;
    const flicker = 0.94 + 0.06 * Math.sin(time * 23) * Math.sin(time * 7.7);

    for (let i = 0; i < this.lamps.length; i++) {
      const lk = firstLampK + i * LAMP_EVERY;
      const rig = this.lamps[i];
      rig.group.position.set(0, lk * STEP_RISE + WALL_H - 0.85, -lk * STEP_DEPTH);
      rig.light.intensity = (i === 0 ? 6.2 : 4.2) * flicker;
      rig.coneMat.opacity = (i === 0 ? 0.16 : 0.11) * flicker;
    }

    // Keep the crimson doorway floating at the top of the visible ascending flight
    const doorK = climbSteps + 21.5;
    const pulse = 0.88 + 0.12 * Math.sin(time * 1.6);
    this.portalGroup.position.set(0, doorK * STEP_RISE, -doorK * STEP_DEPTH);
    this.portalLight.intensity = 6.2 * pulse;
    this.portalGlowMat.opacity = 0.88 * pulse;

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.geometries.forEach(g => g.dispose());
    this.materials.forEach(m => m.dispose());
    this.textures.forEach(t => t.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
