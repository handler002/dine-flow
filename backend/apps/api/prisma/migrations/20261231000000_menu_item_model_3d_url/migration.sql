-- Optional per-dish photorealistic GLB/GLTF 3D model URL for the 360-degree viewer
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "model_3d_url" TEXT;
