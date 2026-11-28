import type * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type ModelKey =
  | 'cowboy'
  | 'loco_classic'
  | 'loco_streamliner'
  | 'ranch_barn'
  | 'water_tower'
  | 'saguaro_cactus'
  | 'sandstone_arch'
  | 'mesa_boulder'
  | 'desert_bush'
  | 'wood_crate'
  | 'signpost'
  | 'juniper_tree'
  | 'hay_bale'
  | 'water_trough'
  | 'cliff_outcrop'
  | 'telegraph_pole'
  | 'tumbleweed';

const MODEL_PATHS: Record<ModelKey, string> = {
  cowboy: './models/cowboy.glb',
  loco_classic: './models/loco_classic.glb',
  loco_streamliner: './models/loco_streamliner.glb',
  ranch_barn: './models/ranch_barn.glb',
  water_tower: './models/water_tower.glb',
  saguaro_cactus: './models/saguaro_cactus.glb',
  sandstone_arch: './models/sandstone_arch.glb',
  mesa_boulder: './models/mesa_boulder.glb',
  desert_bush: './models/desert_bush.glb',
  wood_crate: './models/wood_crate.glb',
  signpost: './models/signpost.glb',
  juniper_tree: './models/juniper_tree.glb',
  hay_bale: './models/hay_bale.glb',
  water_trough: './models/water_trough.glb',
  cliff_outcrop: './models/cliff_outcrop.glb',
  telegraph_pole: './models/telegraph_pole.glb',
  tumbleweed: './models/tumbleweed.glb',
};

const loadedTemplates = new Map<ModelKey, THREE.Group>();
let preloadPromise: Promise<void> | null = null;

/**
 * Preloads all Blender-sculpted `.glb` studio models in parallel before the 3D scene spawns.
 * Gracefully tolerates offline/missing files so procedural fallbacks still keep the game playable.
 */
export function preloadStudioModels(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  const loader = new GLTFLoader();

  const tasks = (Object.keys(MODEL_PATHS) as ModelKey[]).map(
    (key) =>
      new Promise<void>((resolve) => {
        loader.load(
          MODEL_PATHS[key],
          (gltf: GLTF) => {
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const mesh = obj as THREE.Mesh;
                mesh.castShadow = true;
                mesh.receiveShadow = true;
              }
            });
            loadedTemplates.set(key, gltf.scene);
            resolve();
          },
          undefined,
          () => {
            // Non-fatal fallback if a model asset is unavailable
            resolve();
          },
        );
      }),
  );

  preloadPromise = Promise.all(tasks).then(() => undefined);
  return preloadPromise;
}

export function getStudioModelClone(key: ModelKey): THREE.Group | null {
  const tpl = loadedTemplates.get(key);
  if (!tpl) return null;
  return tpl.clone(true);
}

/** Extracts the first Mesh geometry from a loaded `.glb` (ideal for single-material InstancedMesh) */
export function getStudioModelGeometry(key: ModelKey): THREE.BufferGeometry | null {
  const tpl = loadedTemplates.get(key);
  if (!tpl) return null;
  let found: THREE.BufferGeometry | null = null;
  tpl.traverse((obj) => {
    if (!found && (obj as THREE.Mesh).isMesh) {
      found = (obj as THREE.Mesh).geometry;
    }
  });
  return found;
}

/** Extracts all Mesh primitive parts `{ geometry, material }` from a loaded `.glb` for multi-material instancing! */
export function getStudioModelParts(
  key: ModelKey,
): { geometry: THREE.BufferGeometry; material: THREE.Material }[] {
  const tpl = loadedTemplates.get(key);
  if (!tpl) return [];
  const out: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  tpl.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat) {
        out.push({ geometry: m.geometry, material: mat });
      }
    }
  });
  return out;
}
