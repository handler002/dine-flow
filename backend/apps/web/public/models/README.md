# Real 3D Dish Models (`.glb` / `.gltf`)

DineFlow uses **Three.js + `GLTFLoader` + `OrbitControls`** to render genuine 360° interactive 3D food models inside the customer menu preview modal.

- Dishes **with** a valid `model_3d_url` (`.glb` or `.gltf`) automatically show the **`3D`** badge and load the real interactive 360° WebGL viewer.
- Dishes **without** a `model_3d_url` honestly display their high-resolution 2D food photo (no fake CSS 3D tilt and no misleading `3D` badge).

## How to Attach Real Photorealistic 3D Food Models

1. Place optimized `.glb` files (recommended **< 3 MB each**, WebP textures, real-world food scale) inside this folder:
   - `crispy-corn.glb`
   - `paneer-tikka.glb`
   - `margherita-pizza.glb`
   - `burger.glb`
   - `sandwich.glb`
   - `french-fries.glb`
   - `dosa.glb`
   - `biryani.glb`
   *(Or host them on Cloudinary / Cloudflare R2 / S3 with CORS enabled.)*
2. Open **Admin → Menu Builder → Edit Dish**.
3. Paste the URL into **Real 3D Model URL (Optional — .glb / .gltf)**:
   - Local file: `/models/paneer-tikka.glb`
   - Hosted CDN: `https://your-cdn.com/models/paneer-tikka.glb`
4. Save the dish — customers immediately see the **`3D`** badge and can rotate 360°, pinch/scroll zoom, auto-rotate, and reset the view.

## Recommended Sources for Real Food GLB Models
- **Photogrammetry scans of your actual dishes:** Polycam, Luma AI, KIRI Engine (best authenticity).
- **Licensed / CC0 3D asset libraries:** Sketchfab (filter by downloadable GLTF/GLB + license), Poly Pizza, BlenderKit.
