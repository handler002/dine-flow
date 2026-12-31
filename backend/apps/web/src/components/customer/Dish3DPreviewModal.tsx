'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Box,
  Clock,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatMoney, type PublicMenuItemDTO } from '@food-platform/shared';
import { Badge, Button, DietaryIndicator } from '@/components/ui';

export interface Dish3DPreviewModalProps {
  open: boolean;
  item: PublicMenuItemDTO | null;
  currency: string;
  canAdd: boolean;
  onClose: () => void;
  onCustomizeAndAdd: () => void;
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

/**
 * Genuine Interactive 360° GLB/GLTF 3D Food Viewer powered by Three.js.
 * - Lazy-imports Three.js, GLTFLoader, OrbitControls, and RoomEnvironment ONLY
 *   when a dish actually has a real .glb/.gltf model_3d_url.
 * - Full GPU resource disposal when modal closes.
 * - Honest high-resolution food photo fallback when no 3D model exists, WebGL is
 *   unavailable, or loading fails (never fakes 3D with a flat image).
 */
export function Dish3DPreviewModal({
  open,
  item,
  currency,
  canAdd,
  onClose,
  onCustomizeAndAdd,
}: Dish3DPreviewModalProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<{
    autoRotate: boolean;
    reset: () => void;
    object: { position: { length: () => number; multiplyScalar: (s: number) => void } };
    target: { clone: () => { x: number; y: number; z: number } };
    update: () => void;
  } | null>(null);
  const zoomFnRef = useRef<((factor: number) => void) | null>(null);
  const resetFnRef = useRef<(() => void) | null>(null);

  const [autoRotate, setAutoRotate] = useState(true);
  const [loadState, setLoadState] = useState<
    'IDLE' | 'LOADING' | 'READY' | 'NO_MODEL' | 'NO_WEBGL' | 'ERROR'
  >('IDLE');
  const [loadProgress, setLoadProgress] = useState(0);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const modelUrl = item?.model_3d_url?.trim() || null;

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Keep OrbitControls autoRotate synced with UI toggle
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  // Initialize Three.js WebGL scene ONLY when opening a dish with a real .glb/.gltf model
  useEffect(() => {
    if (!open || !item) return;

    if (!modelUrl) {
      setLoadState('NO_MODEL');
      setErrorDetail(null);
      return;
    }

    if (!isWebGLAvailable()) {
      setLoadState('NO_WEBGL');
      setErrorDetail('WebGL is not supported on this browser or device.');
      return;
    }

    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let cleanupScene: (() => void) | null = null;

    setLoadState('LOADING');
    setLoadProgress(0);
    setErrorDetail(null);
    setAutoRotate(true);

    void (async () => {
      try {
        const [THREE, { GLTFLoader }, { OrbitControls }, { RoomEnvironment }] =
          await Promise.all([
            import('three'),
            import('three/examples/jsm/loaders/GLTFLoader.js'),
            import('three/examples/jsm/controls/OrbitControls.js'),
            import('three/examples/jsm/environments/RoomEnvironment.js'),
          ]);

        if (disposed) return;

        const width = container.clientWidth || 480;
        const height = container.clientHeight || 360;

        // Warm studio scene matching DineFlow's restaurant aesthetic
        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#f8fafc');

        const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 100);
        const defaultCameraPos = new THREE.Vector3(0, 1.35, 3.1);
        camera.position.copy(defaultCameraPos);

        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          powerPreference: 'high-performance',
          alpha: false,
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        // Studio environment map (IBL) for photorealistic glaze/oil/ceramic reflections
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envTarget = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envTarget.texture;
        roomEnv.dispose();
        pmrem.dispose();

        // Warm restaurant key + fill + rim lighting
        const hemiLight = new THREE.HemisphereLight('#fffaf0', '#cbd5e1', 0.9);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight('#fff5e6', 2.0);
        keyLight.position.set(3.5, 5.5, 4.0);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 16;
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.radius = 4;
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight('#e2e8f0', 0.75);
        fillLight.position.set(-4.0, 2.5, -2.5);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight('#ffedd5', 0.85);
        rimLight.position.set(0, 3.0, -4.5);
        scene.add(rimLight);

        // Soft studio shadow-receiving ground plane
        const shadowGeo = new THREE.CircleGeometry(2.6, 64);
        const shadowMat = new THREE.ShadowMaterial({ opacity: 0.18 });
        const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.y = -0.01;
        shadowPlane.receiveShadow = true;
        scene.add(shadowPlane);

        // Orbit Controls (full 360° desktop mouse + Android/iOS touch + scroll/pinch zoom)
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.enablePan = false;
        controls.minDistance = 1.15;
        controls.maxDistance = 6.0;
        controls.maxPolarAngle = Math.PI * 0.49; // Prevent clipping under the table
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.6;
        controls.target.set(0, 0.28, 0);
        controls.update();

        controlsRef.current = controls;

        // Explicit zoom helper for +/- buttons
        zoomFnRef.current = (factor: number) => {
          const offset = camera.position.clone().sub(controls.target);
          const nextLen = Math.max(
            controls.minDistance,
            Math.min(controls.maxDistance, offset.length() * factor)
          );
          offset.setLength(nextLen);
          camera.position.copy(controls.target).add(offset);
          controls.update();
        };

        let resetCamPos = defaultCameraPos.clone();
        let resetTarget = new THREE.Vector3(0, 0.28, 0);

        resetFnRef.current = () => {
          camera.position.copy(resetCamPos);
          controls.target.copy(resetTarget);
          controls.update();
        };

        let loadedRoot: InstanceType<typeof THREE.Object3D> | null = null;

        // Dispose everything safely when modal closes
        cleanupScene = () => {
          cancelAnimationFrame(rafId);
          resizeObserver?.disconnect();
          controls.dispose();
          controlsRef.current = null;
          zoomFnRef.current = null;
          resetFnRef.current = null;

          const disposeObject = (obj: InstanceType<typeof THREE.Object3D>) => {
            obj.traverse((child) => {
              const mesh = child as InstanceType<typeof THREE.Mesh>;
              if (mesh.geometry) mesh.geometry.dispose();
              if (mesh.material) {
                const mats = Array.isArray(mesh.material)
                  ? mesh.material
                  : [mesh.material];
                for (const mat of mats) {
                  for (const val of Object.values(mat)) {
                    if (
                      val &&
                      typeof val === 'object' &&
                      'isTexture' in val &&
                      typeof (val as { dispose: () => void }).dispose === 'function'
                    ) {
                      (val as { dispose: () => void }).dispose();
                    }
                  }
                  mat.dispose();
                }
              }
            });
          };

          if (loadedRoot) disposeObject(loadedRoot);
          shadowGeo.dispose();
          shadowMat.dispose();
          envTarget.dispose();
          renderer.dispose();
          if (renderer.domElement.parentNode === container) {
            container.removeChild(renderer.domElement);
          }
        };

        // Load real GLB/GLTF model
        const loader = new GLTFLoader();
        loader.setCrossOrigin('anonymous');

        loader.load(
          modelUrl,
          (gltf) => {
            if (disposed) return;

            loadedRoot = gltf.scene;

            // Enable realistic cast/receive shadows on all food meshes
            loadedRoot.traverse((child) => {
              const mesh = child as InstanceType<typeof THREE.Mesh>;
              if (mesh.isMesh) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
              }
            });

            // Auto-normalize scale & center on table surface
            const box = new THREE.Box3().setFromObject(loadedRoot);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const targetSize = 1.65;
            const scale = targetSize / maxDim;

            loadedRoot.scale.setScalar(scale);
            loadedRoot.position.set(
              -center.x * scale,
              -box.min.y * scale,
              -center.z * scale
            );
            scene.add(loadedRoot);

            // Re-frame camera nicely around normalized dish height
            const fittedHeight = Math.max(0.25, size.y * scale);
            resetTarget = new THREE.Vector3(0, fittedHeight * 0.42, 0);
            resetCamPos = new THREE.Vector3(
              0,
              Math.max(1.0, fittedHeight * 1.15),
              2.9
            );
            camera.position.copy(resetCamPos);
            controls.target.copy(resetTarget);
            controls.update();

            setLoadProgress(100);
            setLoadState('READY');
          },
          (event) => {
            if (disposed || !event.total) return;
            setLoadProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
          },
          () => {
            if (disposed) return;
            setLoadState('ERROR');
            setErrorDetail('Could not load this 3D dish model. Showing high-res photo instead.');
          }
        );

        // Keep canvas sharp on window/modal resize
        resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry || disposed) return;
          const w = Math.max(1, Math.floor(entry.contentRect.width));
          const h = Math.max(1, Math.floor(entry.contentRect.height));
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        });
        resizeObserver.observe(container);

        // Render loop
        const renderLoop = () => {
          if (disposed) return;
          rafId = requestAnimationFrame(renderLoop);
          controls.update();
          renderer.render(scene, camera);
        };
        renderLoop();
      } catch {
        if (!disposed) {
          setLoadState('ERROR');
          setErrorDetail('3D viewer failed to initialize. Showing photo preview.');
        }
      }
    })();

    return () => {
      disposed = true;
      cleanupScene?.();
    };
  }, [open, item, modelUrl]);

  const handleReset = useCallback(() => {
    resetFnRef.current?.();
  }, []);

  if (!open || !item) return null;

  const isReal3DActive = loadState === 'READY';
  const showPhotoFallback =
    loadState === 'NO_MODEL' || loadState === 'NO_WEBGL' || loadState === 'ERROR';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={
        modelUrl ? `360° 3D view of ${item.name}` : `Photo preview of ${item.name}`
      }
    >
      <div
        className="df-handoff-in relative flex w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span
              className={[
                'inline-flex h-8 w-8 items-center justify-center rounded-xl',
                modelUrl && !showPhotoFallback
                  ? 'bg-brand-soft text-brand'
                  : 'bg-slate-100 text-slate-600',
              ].join(' ')}
            >
              {modelUrl && !showPhotoFallback ? (
                <Box className="h-4 w-4" />
              ) : (
                <ImageIcon className="h-4 w-4" />
              )}
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {modelUrl && !showPhotoFallback
                  ? 'Interactive 360° 3D Dish'
                  : 'Dish Photo Preview'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {modelUrl && !showPhotoFallback
                  ? 'Drag to rotate 360° · Scroll or pinch to zoom'
                  : 'High-resolution photo (3D model not uploaded yet)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dish preview"
            className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Viewing Stage */}
        <div className="relative h-80 w-full overflow-hidden bg-slate-50 sm:h-96">
          {/* WebGL mount container (kept mounted while loading real GLB/GLTF) */}
          {modelUrl && !showPhotoFallback && (
            <div
              ref={mountRef}
              className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
            />
          )}

          {/* Loading overlay */}
          {loadState === 'LOADING' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-50/95">
              <Loader2 className="h-8 w-8 animate-spin text-brand" />
              <div className="text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Loading 3D dish model...
                </p>
                <p className="text-xs text-slate-500">
                  {loadProgress > 0 ? `${loadProgress}% loaded` : 'Preparing WebGL studio'}
                </p>
              </div>
              {loadProgress > 0 && (
                <div className="h-1.5 w-44 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-brand transition-all duration-150"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Honest High-Res Photo Fallback (when no GLB exists, WebGL unavailable, or load failed) */}
          {showPhotoFallback && (
            <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-b from-orange-50/50 to-slate-100">
              {item.image_url ? (
                <img
                  src={item.image_url}
                  alt={item.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-slate-400">
                  <ImageIcon className="h-10 w-10" />
                  <p className="text-xs font-medium">No photo available</p>
                </div>
              )}
              {errorDetail && (
                <div className="absolute inset-x-3 top-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/95 px-3 py-2 text-xs font-medium text-amber-800 shadow-sm backdrop-blur">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorDetail}</span>
                </div>
              )}
            </div>
          )}

          {/* Live 3D Instruction Badge */}
          {isReal3DActive && (
            <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3 py-1 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur">
              <Box className="h-3.5 w-3.5 text-brand" />
              Drag to rotate 360°
            </div>
          )}

          {/* Real 3D Camera Controls */}
          {isReal3DActive && (
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-lg backdrop-blur">
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                title={autoRotate ? 'Pause auto-rotation' : 'Start auto-rotation'}
              >
                {autoRotate ? (
                  <Pause className="h-3.5 w-3.5 text-brand" />
                ) : (
                  <Play className="h-3.5 w-3.5 text-emerald-600" />
                )}
                {autoRotate ? 'Pause' : 'Auto Rotate'}
              </button>
              <span className="h-4 w-px bg-slate-200" />
              <button
                type="button"
                onClick={() => zoomFnRef.current?.(0.82)}
                aria-label="Zoom in"
                title="Zoom in"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => zoomFnRef.current?.(1.22)}
                aria-label="Zoom out"
                title="Zoom out"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="h-4 w-px bg-slate-200" />
              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset camera view"
                title="Reset camera view"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Dish Details & Action */}
        <div className="space-y-3 border-t border-slate-100 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DietaryIndicator dietaryType={item.dietary_type} showLabel />
                {item.is_bestseller && <Badge variant="brand">Bestseller</Badge>}
                {!item.is_in_stock && <Badge variant="danger">Sold Out</Badge>}
              </div>
              <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                {item.name}
              </h3>
              {item.description && (
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {item.description}
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />~{item.prep_time_minutes} mins
                </span>
                {item.allergen_tags.length > 0 && (
                  <span className="text-amber-700">
                    Allergens: {item.allergen_tags.join(', ')}
                  </span>
                )}
              </div>
            </div>
            <p className="shrink-0 text-lg font-extrabold text-slate-900">
              {formatMoney(item.base_price_minor, currency)}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button
              disabled={!canAdd || !item.is_in_stock}
              onClick={() => {
                onClose();
                onCustomizeAndAdd();
              }}
            >
              <Plus className="h-4 w-4" />
              {!item.is_in_stock ? 'Sold Out' : 'Customize & Add to Cart'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
