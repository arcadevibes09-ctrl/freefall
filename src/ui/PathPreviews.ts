import * as THREE from 'three';
import { ALL_PATHS, type PathCard } from '../paths/catalog';

// Wild real engine imports
import { BIOMES, cfg as wildCfg } from '../paths/wild/config';
import { setMountainSeed, sampleMountain } from '../paths/wild/world/MountainField';
import { ChunkManager } from '../paths/wild/world/ChunkManager';
import { WaterSystem } from '../paths/wild/world/WaterSystem';
import { Vista } from '../paths/wild/world/Vista';
import { Atmosphere as WildAtmosphere } from '../paths/wild/world/Atmosphere';
import { PostProcess } from '../paths/wild/core/PostProcess';

// Street real engine imports
import { cfg as streetCfg } from '../paths/street/config';
import { Post as StreetPost } from '../paths/street/core/Post';
import { U as StreetU } from '../paths/street/core/Textures';
import { Level as StreetLevel } from '../paths/street/world/Level';
import { Atmosphere as StreetAtmosphere } from '../paths/street/world/Atmosphere';
import { Clouds as StreetClouds } from '../paths/street/world/Clouds';

// Stair real engine imports
import { cfg as stairCfg, STAIR } from '../paths/stair/config';
import { Post as StairPost } from '../paths/stair/core/Post';
import { Staircase } from '../paths/stair/world/Staircase';
import { STYLES, styleById } from '../paths/stair/world/styles';

const W = 320;
const H = 450;

const previewCache = new Map<string, string>();
let running = false;

const nextTick = () => new Promise<void>(resolve => setTimeout(resolve, 20));

export function getCachedPreview(pathId: string): string | undefined {
  return previewCache.get(pathId);
}

/**
 * Renders the genuine first-frame 3D still of every Wild, Street, and Stair path
 * using one temporary offscreen WebGLRenderer, then frees all GPU resources cleanly.
 */
export async function captureRealPathPreviews(
  onCaptured: (pathId: string, dataUrl: string) => void,
): Promise<void> {
  if (previewCache.size >= ALL_PATHS.length) {
    for (const [id, url] of previewCache) onCaptured(id, url);
    return;
  }
  if (running) return;
  running = true;

  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.localClippingEnabled = true;

    const wildCards = ALL_PATHS.filter(c => c.family === 'wild' && !previewCache.has(c.id));
    const streetCards = ALL_PATHS.filter(c => c.family === 'street' && !previewCache.has(c.id));
    const stairCards = ALL_PATHS.filter(c => c.family === 'stair' && !previewCache.has(c.id));

    // 1. REAL WILD STILLS (reuses 1 engine across all 3 biomes)
    if (wildCards.length > 0) {
      await captureWildGroup(renderer, wildCards, onCaptured);
    }

    // 2. REAL STREET STILL
    if (streetCards.length > 0) {
      await nextTick();
      await captureStreetGroup(renderer, streetCards, onCaptured);
    }

    // 3. REAL STAIR STILLS (reuses 1 Staircase across all 6 hallway styles)
    if (stairCards.length > 0) {
      await nextTick();
      await captureStairGroup(renderer, stairCards, onCaptured);
    }
  } catch (err) {
    console.warn('[PathPreviews] capture error:', err);
  } finally {
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
    running = false;
  }
}

async function captureWildGroup(
  renderer: THREE.WebGLRenderer,
  cards: PathCard[],
  onCaptured: (id: string, url: string) => void,
): Promise<void> {
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(wildCfg.fov + 10, W / H, 0.12, 680);
  scene.add(camera);

  const firstBiome = BIOMES[cards[0].biomeIdx ?? 0] ?? BIOMES[0];
  const post = new PostProcess(renderer);
  const vista = new Vista(scene, firstBiome);
  const atmosphere = new WildAtmosphere(scene, firstBiome);
  const water = new WaterSystem(scene, firstBiome);
  const chunks = new ChunkManager(scene, firstBiome);

  post.resize(W, H, 1);
  water.resize(H, 1);

  for (const card of cards) {
    const biome = BIOMES[card.biomeIdx ?? 0] ?? BIOMES[0];
    setMountainSeed(1400 + (card.biomeIdx ?? 0) * 97);
    vista.setBiome(biome);
    atmosphere.setBiome(biome);
    water.setBiome(biome);
    chunks.setBiome(biome);
    chunks.sync(0, 0);
    chunks.update(0.4);

    const g = sampleMountain(0, -1.5);
    camera.position.set(0, g.y + wildCfg.eye + 0.15, -1.5);
    camera.rotation.set(-0.34, 0, 0, 'YXZ');

    vista.update(camera.position, 0.4);
    atmosphere.update(camera.position, 0.4);
    water.update(camera.position, 0);

    post.render(renderer, scene, camera);
    const url = renderer.domElement.toDataURL('image/jpeg', 0.86);
    previewCache.set(card.id, url);
    onCaptured(card.id, url);
    await nextTick();
  }

  chunks.clearAll();
}

async function captureStreetGroup(
  renderer: THREE.WebGLRenderer,
  cards: PathCard[],
  onCaptured: (id: string, url: string) => void,
): Promise<void> {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(streetCfg.fov + 12, W / H, 0.14, 340);
  scene.add(camera);

  const hemi = new THREE.HemisphereLight(0x6f7c8a, 0x0c0f14, 0.54);
  const dir = new THREE.DirectionalLight(0xcfe0ee, 0.58);
  dir.position.set(22, 34, 16);
  scene.add(hemi, dir, dir.target);

  const post = new StreetPost(renderer);
  post.setSize(W, H);

  const atmos = new StreetAtmosphere(scene, hemi, dir);
  const clouds = new StreetClouds(scene);
  const level = new StreetLevel(scene);
  level.update(0);

  const p0 = level.pts[0]?.p ?? new THREE.Vector3(0, 60, 0);
  const pAhead = level.pts[Math.min(8, level.pts.length - 1)]?.p ?? new THREE.Vector3(0, 60, -10);
  const dx = pAhead.x - p0.x;
  const dz = pAhead.z - p0.z;
  const heading = Math.atan2(dx, -dz);

  camera.position.set(p0.x, p0.y + streetCfg.eye, p0.z);
  camera.rotation.set(-0.08, -heading, 0, 'YXZ');
  dir.target.position.copy(p0);
  dir.position.copy(p0).add(new THREE.Vector3(26, 32, 18));

  // Light nearest fixtures so the preview has authentic warm twilight street glow
  const spots = level.b.lightSpots
    .slice()
    .sort((a, b) => a.p.distanceToSquared(p0) - b.p.distanceToSquared(p0))
    .slice(0, 3);
  for (const s of spots) {
    const pl = new THREE.PointLight(s.color, s.intensity, 16, 1.7);
    pl.position.copy(s.p);
    scene.add(pl);
  }

  StreetU.uTime.value = 1.5;
  StreetU.uCamPos.value.copy(camera.position);
  atmos.update(level.pts[0]?.zone ?? 'street', 0.016, camera.position, p0.y, heading, 0, false);
  renderer.toneMappingExposure = atmos.exposure;
  clouds.update(0.016, p0, heading, level.pts[0]?.zone ?? 'street', p0.y);

  post.render(scene, camera, atmos.grade, 0.22, true, 0.08, 0, 1.5);
  const url = renderer.domElement.toDataURL('image/jpeg', 0.86);

  for (const card of cards) {
    previewCache.set(card.id, url);
    onCaptured(card.id, url);
  }

  // Dispose geometries only (keep shared Street textures/materials in M intact!)
  scene.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}

async function captureStairGroup(
  renderer: THREE.WebGLRenderer,
  cards: PathCard[],
  onCaptured: (id: string, url: string) => void,
): Promise<void> {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(stairCfg.fov + 12, W / H, 0.16, 68);
  const post = new StairPost(renderer);
  post.setSize(W, H);

  const hemi = new THREE.HemisphereLight(0x8898a2, 0x141518, (stairCfg.ambient + stairCfg.wallGlow) * (1 - stairCfg.darkness * 0.4));
  scene.add(camera, hemi);

  const mkSpot = () => {
    const l = new THREE.SpotLight(0xffffff, 0, 14, Math.PI / 2.3, 0.5, 1.8);
    l.target.position.set(0, -10, 0);
    scene.add(l, l.target);
    return l;
  };
  const lights = [mkSpot(), mkSpot(), mkSpot(), mkSpot()];

  const stairs = new Staircase();
  scene.add(stairs.root);

  camera.position.set(0, -0.5 * STAIR.rise + stairCfg.eye, -0.1);
  camera.rotation.set(stairCfg.pitch, 0, 0, 'YXZ');

  renderer.toneMappingExposure = stairCfg.exposure * (1 - stairCfg.darkness * 0.45);

  for (const card of cards) {
    const style = styleById(card.variant) ?? STYLES[0];
    stairs.setStyle(style, 4123);
    stairs.beginSegment({ lastChunk: 6, dir: 1, turnKind: 'U', flatLen: 0, salt: 1, baseDist: 0 });
    stairs.update(0, lights);

    scene.background = new THREE.Color(style.fog);
    scene.fog = new THREE.FogExp2(style.fog, stairCfg.fogDensity);
    for (const l of lights) {
      l.color.setHex(style.light);
      if (l.userData.assigned) l.intensity *= (1 - stairCfg.darkness * 0.45) * stairs.dim;
      else l.intensity = 0;
    }

    post.render(scene, camera, stairCfg.vignette, stairCfg.vrWarp, 0, 1.0);
    const url = renderer.domElement.toDataURL('image/jpeg', 0.86);
    previewCache.set(card.id, url);
    onCaptured(card.id, url);
    await nextTick();
  }
}
