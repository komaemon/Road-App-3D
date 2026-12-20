import * as THREE from 'three';
import type { CustomTextureKey, CustomTextureStatusMap } from '../types/config';

const TEXTURE_CANDIDATES: Record<CustomTextureKey, { stems: string[]; isColor: boolean }> = {
  asphaltAlbedo: { stems: ['asphalt_albedo', 'road_albedo'], isColor: true },
  asphaltNormal: { stems: ['asphalt_normal', 'road_normal'], isColor: false },
  asphaltRoughness: { stems: ['asphalt_roughness', 'road_roughness'], isColor: false },
  sidewalkAlbedo: { stems: ['sidewalk_albedo', 'pavement_albedo'], isColor: true },
};

const EXTENSIONS = ['webp', 'png'];

export type OptionalPropTextureKey =
  | 'concreteAlbedo'
  | 'planterAlbedo'
  | 'metalAlbedo'
  | 'galvanizedAlbedo'
  | 'soilAlbedo'
  | 'cubicleFront'
  | 'fabricAlbedo'
  | 'umbrellaAlbedo'
  | 'pedestrianHeadAlbedo'
  | 'pedestrianShoeAlbedo'
  | 'barkAlbedo';

const PROP_TEXTURE_CANDIDATES: Record<OptionalPropTextureKey, { stems: string[]; isColor: boolean }> = {
  concreteAlbedo: { stems: ['concrete_albedo', 'planter_concrete'], isColor: true },
  planterAlbedo: { stems: ['planter_albedo', 'flowerbed_albedo'], isColor: true },
  metalAlbedo: { stems: ['metal_albedo', 'signal_metal'], isColor: true },
  galvanizedAlbedo: { stems: ['galvanized_albedo', 'streetlight_metal'], isColor: true },
  soilAlbedo: { stems: ['soil_albedo', 'planter_soil'], isColor: true },
  cubicleFront: { stems: ['cubicle_front', 'cabinet_front'], isColor: true },
  fabricAlbedo: { stems: ['fabric_albedo', 'coat_fabric'], isColor: true },
  umbrellaAlbedo: { stems: ['umbrella_albedo'], isColor: true },
  pedestrianHeadAlbedo: { stems: ['pedestrian_head', 'hair_albedo'], isColor: true },
  pedestrianShoeAlbedo: { stems: ['pedestrian_shoe', 'shoe_albedo'], isColor: true },
  barkAlbedo: { stems: ['bark_albedo', 'tree_bark'], isColor: true },
};

export interface LoadedCustomTextures {
  textures: Partial<Record<CustomTextureKey, THREE.Texture>>;
  propTextures: Partial<Record<OptionalPropTextureKey, THREE.Texture>>;
  statuses: CustomTextureStatusMap;
  dispose: () => void;
}

/**
 * Safely fetches an image under `public/assets/` using `import.meta.env.BASE_URL`.
 * Verifies `content-type` starts with `image/` so SPA HTML fallbacks never decode as broken textures.
 */
async function tryLoadImageTexture(
  baseUrl: string,
  stem: string,
  ext: string,
  isColor: boolean,
  anisotropy: number,
): Promise<THREE.Texture | null> {
  const url = `${baseUrl}assets/${stem}.${ext}`;
  try {
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) return null;

    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    return await new Promise<THREE.Texture | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = Math.max(1, anisotropy);
        tex.needsUpdate = true;
        URL.revokeObjectURL(objUrl);
        resolve(tex);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(null);
      };
      img.src = objUrl;
    });
  } catch {
    return null;
  }
}

export async function preloadExternalTextures(
  anisotropy: number,
  onStatus?: (statuses: CustomTextureStatusMap) => void,
): Promise<LoadedCustomTextures> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

  const statuses: CustomTextureStatusMap = {
    asphaltAlbedo: 'loading',
    asphaltNormal: 'loading',
    asphaltRoughness: 'loading',
    sidewalkAlbedo: 'loading',
  };
  const textures: Partial<Record<CustomTextureKey, THREE.Texture>> = {};
  const propTextures: Partial<Record<OptionalPropTextureKey, THREE.Texture>> = {};

  onStatus?.({ ...statuses });

  await Promise.all([
    ...(Object.keys(TEXTURE_CANDIDATES) as CustomTextureKey[]).map(async (key) => {
      const meta = TEXTURE_CANDIDATES[key];
      let found: THREE.Texture | null = null;
      for (const stem of meta.stems) {
        for (const ext of EXTENSIONS) {
          found = await tryLoadImageTexture(normalizedBase, stem, ext, meta.isColor, anisotropy);
          if (found) break;
        }
        if (found) break;
      }
      if (found) {
        textures[key] = found;
        statuses[key] = 'loaded';
      } else {
        statuses[key] = 'fallback';
      }
      onStatus?.({ ...statuses });
    }),
    ...(Object.keys(PROP_TEXTURE_CANDIDATES) as OptionalPropTextureKey[]).map(async (key) => {
      const meta = PROP_TEXTURE_CANDIDATES[key];
      for (const stem of meta.stems) {
        for (const ext of EXTENSIONS) {
          const found = await tryLoadImageTexture(normalizedBase, stem, ext, meta.isColor, anisotropy);
          if (found) {
            propTextures[key] = found;
            return;
          }
        }
      }
    }),
  ]);

  return {
    textures,
    propTextures,
    statuses,
    dispose: () => {
      Object.values(textures).forEach((t) => t?.dispose());
      Object.values(propTextures).forEach((t) => t?.dispose());
    },
  };
}
