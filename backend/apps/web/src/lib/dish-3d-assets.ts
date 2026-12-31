import type { PublicMenuItemDTO } from '@food-platform/shared';

export type DishModelStatus = 'AVAILABLE' | 'COMING_SOON';

export interface ResolvedDishModelAsset {
  modelUrl: string | null;
  modelStatus: DishModelStatus;
  hasReal3D: boolean;
}

/**
 * Validates that a dish's 3D URL points to a genuine GLB/GLTF asset
 * (never a flat image, placeholder, or unsafe protocol).
 */
export function isValidGlbGltfUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('/')) {
    return /\.(glb|gltf)(\?.*)?$/i.test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      /\.(glb|gltf)$/i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Resolves per-dish 3D model availability strictly from that dish's own metadata.
 * Never falls back to a generic or mismatched 3D model.
 */
export function resolveDishModelAsset(
  item: Pick<PublicMenuItemDTO, 'model_3d_url' | 'model_status'> | null | undefined
): ResolvedDishModelAsset {
  if (item && isValidGlbGltfUrl(item.model_3d_url)) {
    return {
      modelUrl: item.model_3d_url.trim(),
      modelStatus: 'AVAILABLE',
      hasReal3D: true,
    };
  }

  return {
    modelUrl: null,
    modelStatus: 'COMING_SOON',
    hasReal3D: false,
  };
}
