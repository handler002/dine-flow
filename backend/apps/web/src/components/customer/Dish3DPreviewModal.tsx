'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { resolveDishModelAsset } from '@/lib/dish-3d-assets';

export interface Dish3DPreviewModalProps {
  open: boolean;
  item: PublicMenuItemDTO | null;
  currency: string;
  canAdd: boolean;
  onClose: () => void;
  onCustomizeAndAdd: () => void;
}

type CameraPreset = 'HERO' | 'TOP' | 'SIDE' | 'CLOSE';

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
 * Premium Automotive-Style 360° Interactive GLB/GLTF Food Configurator.
 * - Lazy-loads Three.js + GLTFLoader + OrbitControls + RoomEnvironment IBL
 *   only when a dish has its own genuine .glb/.gltf model_3d_url.
 * - Dark showroom turntable studio with centered model pivot, smooth damped
 *   camera angle presets (Hero / Top / Side / Close-Up), auto-rotate toggle,
 *   pinch/scroll zoom, and full GPU resource disposal on close.
 * - Never fakes 3D with a flat 2D image; shows an honest high-res photo with
 *   "3D model coming soon" whenever no real GLB/GLTF model is assigned.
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
  const autoRotateRef = useRef(true);
  const controlsRef = useRef<{ autoRotate: boolean } | null>(null);
  const zoomFnRef = useRef<((factor: number) => void) | null>(null);
  const presetFnRef = useRef<((preset: CameraPreset) => void) | null>(null);

  const [autoRotate, setAutoRotate] = useState(true);
  const [activePreset, setActivePreset] = useState<CameraPreset>('HERO');
  const [loadState, setLoadState] = useState<
    'IDLE' | 'LOADING' | 'READY' | 'COMING_SOON' | 'NO_WEBGL' | 'ERROR'
  >('IDLE');
  const [loadProgress, setLoadProgress] = useState(0);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const asset = useMemo(() => resolveDishModelAsset(item), [item]);
  const modelUrl = asset.modelUrl;

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const itemId = item?.id ?? null;

  useEffect(() => {
    if (!open || !itemId) return;

    if (!modelUrl) {
      setLoadState('COMING_SOON');
      setErrorDetail(null);
      return;
    }

    if (!isWebGLAvailable()) {
      setLoadState('NO_WEBGL');
      setErrorDetail('WebGL is unavailable on this device. Showing high-res photo instead.');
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
    setActivePreset('HERO');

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

        const width = container.clientWidth || 560;
        const height = container.clientHeight || 400;

        // Showroom dark neutral studio scene (automotive configurator feel)
        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#0b1120');
        scene.fog = new THREE.Fog('#0b1120', 6.5, 14);

        const camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 100);
        camera.position.set(2.15, 1.35, 2.35);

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
        renderer.toneMappingExposure = 1.12;
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        // HDR-style studio environment lighting via RoomEnvironment + PMREM
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envTarget = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envTarget.texture;
        roomEnv.dispose();
        pmrem.dispose();

        // Automotive 3-point + soft dome lighting
        const hemiLight = new THREE.HemisphereLight('#f8fafc', '#1e293b', 0.65);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight('#fff8ee', 2.4);
        keyLight.position.set(3.8, 5.5, 3.6);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 16;
        keyLight.shadow.bias = -0.0004;
        keyLight.shadow.radius = 4;
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight('#fb923c', 0.9);
        rimLight.position.set(-4.0, 2.8, -3.5);
        scene.add(rimLight);

        const fillLight = new THREE.DirectionalLight('#cbd5e1', 0.85);
        fillLight.position.set(-3.2, 2.0, 3.0);
        scene.add(fillLight);

        // Showroom circular turntable plinth + subtle degree ring
        const floorGeo = new THREE.CircleGeometry(10, 64);
        const floorMat = new THREE.MeshStandardMaterial({
          color: '#0f172a',
          roughness: 0.72,
          metalness: 0.25,
        });
        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.y = -0.06;
        floorMesh.receiveShadow = true;
        scene.add(floorMesh);

        const plinthGeo = new THREE.CylinderGeometry(1.18, 1.24, 0.06, 64);
        const plinthMat = new THREE.MeshStandardMaterial({
          color: '#1e293b',
          roughness: 0.35,
          metalness: 0.45,
        });
        const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
        plinthMesh.position.y = -0.03;
        plinthMesh.receiveShadow = true;
        scene.add(plinthMesh);

        const ringGeo = new THREE.RingGeometry(1.19, 1.215, 96);
        const ringMat = new THREE.MeshBasicMaterial({
          color: '#f97316',
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = -Math.PI / 2;
        ringMesh.position.y = 0.002;
        scene.add(ringMesh);

        const outerRingGeo = new THREE.RingGeometry(1.42, 1.43, 96);
        const outerRingMat = new THREE.MeshBasicMaterial({
          color: '#64748b',
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
        });
        const outerRingMesh = new THREE.Mesh(outerRingGeo, outerRingMat);
        outerRingMesh.rotation.x = -Math.PI / 2;
        outerRingMesh.position.y = -0.055;
        scene.add(outerRingMesh);

        // OrbitControls rotating strictly around the centered dish pivot
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.065;
        controls.enablePan = false;
        controls.minDistance = 1.1;
        controls.maxDistance = 5.6;
        controls.minPolarAngle = 0.12;
        controls.maxPolarAngle = Math.PI * 0.48;
        controls.autoRotate = autoRotateRef.current;
        controls.autoRotateSpeed = 1.35;
        controls.target.set(0, 0.25, 0);
        controls.update();

        controlsRef.current = controls;

        // Smooth camera transition targets (cleared on user drag or arrival)
        let lerpCamGoal: InstanceType<typeof THREE.Vector3> | null = null;
        let lerpTargetGoal: InstanceType<typeof THREE.Vector3> | null = null;
        let fittedCenterY = 0.25;

        const cancelTransition = () => {
          lerpCamGoal = null;
          lerpTargetGoal = null;
        };
        controls.addEventListener('start', cancelTransition);

        const computePresetVectors = (preset: CameraPreset) => {
          const target = new THREE.Vector3(0, fittedCenterY, 0);
          if (preset === 'TOP') {
            return { pos: new THREE.Vector3(0.01, 3.15, 0.55), target };
          }
          if (preset === 'SIDE') {
            return { pos: new THREE.Vector3(2.95, Math.max(0.45, fittedCenterY + 0.1), 0.01), target };
          }
          if (preset === 'CLOSE') {
            return { pos: new THREE.Vector3(1.15, Math.max(0.65, fittedCenterY + 0.38), 1.18), target };
          }
          return { pos: new THREE.Vector3(1.95, Math.max(1.15, fittedCenterY + 0.85), 2.15), target };
        };

        presetFnRef.current = (preset: CameraPreset) => {
          const { pos, target } = computePresetVectors(preset);
          lerpCamGoal = pos;
          lerpTargetGoal = target;
        };

        zoomFnRef.current = (factor: number) => {
          cancelTransition();
          const offset = camera.position.clone().sub(controls.target);
          const nextLen = Math.max(
            controls.minDistance,
            Math.min(controls.maxDistance, offset.length() * factor)
          );
          offset.setLength(nextLen);
          camera.position.copy(controls.target).add(offset);
          controls.update();
        };

        let pivotGroup: InstanceType<typeof THREE.Group> | null = null;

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

        cleanupScene = () => {
          cancelAnimationFrame(rafId);
          resizeObserver?.disconnect();
          controls.removeEventListener('start', cancelTransition);
          controls.dispose();
          controlsRef.current = null;
          zoomFnRef.current = null;
          presetFnRef.current = null;

          if (pivotGroup) disposeObject(pivotGroup);
          floorGeo.dispose();
          floorMat.dispose();
          plinthGeo.dispose();
          plinthMat.dispose();
          ringGeo.dispose();
          ringMat.dispose();
          outerRingGeo.dispose();
          outerRingMat.dispose();
          envTarget.dispose();
          renderer.dispose();
          if (renderer.domElement.parentNode === container) {
            container.removeChild(renderer.domElement);
          }
        };

        // Load genuine GLB/GLTF food model and mount on centered turntable pivot
        const loader = new GLTFLoader();
        loader.setCrossOrigin('anonymous');

        loader.load(
          modelUrl,
          (gltf) => {
            if (disposed) {
              disposeObject(gltf.scene);
              return;
            }

            const model = gltf.scene;
            model.traverse((child) => {
              const mesh = child as InstanceType<typeof THREE.Mesh>;
              if (mesh.isMesh) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
              }
            });

            // Compute bounds and normalize inside a centered pivot group at (0,0,0)
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const scale = 1.65 / maxDim;

            model.scale.setScalar(scale);
            model.position.set(
              -center.x * scale,
              -box.min.y * scale,
              -center.z * scale
            );

            pivotGroup = new THREE.Group();
            pivotGroup.add(model);
            scene.add(pivotGroup);

            const fittedHeight = Math.max(0.25, size.y * scale);
            fittedCenterY = fittedHeight * 0.42;

            const hero = computePresetVectors('HERO');
            camera.position.copy(hero.pos);
            controls.target.copy(hero.target);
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
            setErrorDetail('Could not load 3D model file. Displaying high-resolution photo.');
          }
        );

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

        const renderLoop = () => {
          if (disposed) return;
          rafId = requestAnimationFrame(renderLoop);

          if (lerpCamGoal && lerpTargetGoal) {
            camera.position.lerp(lerpCamGoal, 0.09);
            controls.target.lerp(lerpTargetGoal, 0.09);
            if (
              camera.position.distanceTo(lerpCamGoal) < 0.015 &&
              controls.target.distanceTo(lerpTargetGoal) < 0.015
            ) {
              camera.position.copy(lerpCamGoal);
              controls.target.copy(lerpTargetGoal);
              cancelTransition();
            }
          }

          controls.update();
          renderer.render(scene, camera);
        };
        renderLoop();
      } catch {
        if (!disposed) {
          setLoadState('ERROR');
          setErrorDetail('3D engine failed to start. Showing dish photo instead.');
        }
      }
    })();

    return () => {
      disposed = true;
      cleanupScene?.();
    };
  }, [open, itemId, modelUrl]);

  const handleSelectPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset);
    presetFnRef.current?.(preset);
  }, []);

  if (!open || !item) return null;

  const isReal3DActive = loadState === 'READY';
  const showFallbackPhoto =
    loadState === 'COMING_SOON' || loadState === 'NO_WEBGL' || loadState === 'ERROR';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={
        modelUrl ? `360° 3D configurator for ${item.name}` : `${item.name} preview`
      }
    >
      <div
        className="df-handoff-in relative flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Showroom Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span
              className={[
                'inline-flex h-8 w-8 items-center justify-center rounded-xl',
                modelUrl && !showFallbackPhoto
                  ? 'bg-orange-500/20 text-orange-400'
                  : 'bg-slate-800 text-slate-300',
              ].join(' ')}
            >
              {modelUrl && !showFallbackPhoto ? (
                <Box className="h-4 w-4" />
              ) : (
                <ImageIcon className="h-4 w-4" />
              )}
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  {modelUrl && !showFallbackPhoto
                    ? '360° Studio Dish Viewer'
                    : 'Dish Photo Preview'}
                </h2>
                {isReal3DActive && (
                  <span className="rounded-full border border-orange-400/40 bg-orange-500/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-orange-300">
                    360° 3D
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {modelUrl && !showFallbackPhoto
                  ? 'Drag to rotate · Scroll or pinch to zoom · Select camera angles below'
                  : '3D model coming soon — showing high-resolution dish photography'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dish viewer"
            className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main Showroom Viewing Stage */}
        <div className="relative h-80 w-full overflow-hidden bg-[radial-gradient(circle_at_50%_40%,#1e293b_0%,#0b1120_75%)] sm:h-[26rem]">
          {modelUrl && !showFallbackPhoto && (
            <div
              ref={mountRef}
              className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
            />
          )}

          {/* Loading State */}
          {loadState === 'LOADING' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90">
              <Loader2 className="h-9 w-9 animate-spin text-orange-400" />
              <div className="text-center">
                <p className="text-sm font-semibold text-white">
                  Loading 360° 3D model...
                </p>
                <p className="text-xs text-slate-400">
                  {loadProgress > 0
                    ? `${loadProgress}% downloaded`
                    : 'Initializing showroom studio lighting'}
                </p>
              </div>
              {loadProgress > 0 && (
                <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-orange-500 transition-all duration-150"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Honest Fallback Photo when no real GLB/GLTF exists or WebGL fails */}
          {showFallbackPhoto && (
            <div className="relative flex h-full w-full items-center justify-center bg-slate-900">
              {item.image_url ? (
                <img
                  src={item.image_url}
                  alt={item.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-slate-500">
                  <ImageIcon className="h-12 w-12" />
                  <p className="text-xs font-medium">No photo uploaded yet</p>
                </div>
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/80 to-transparent" />
              <div className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-slate-600/80 bg-slate-950/80 px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur">
                <ImageIcon className="h-3.5 w-3.5 text-orange-400" />
                3D model coming soon
              </div>
              {errorDetail && (
                <div className="absolute inset-x-4 bottom-4 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/85 px-3 py-2 text-xs text-amber-200 backdrop-blur">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorDetail}</span>
                </div>
              )}
            </div>
          )}

          {/* Real 3D Top-Left Hint + Top-Right Camera Angle Presets */}
          {isReal3DActive && (
            <>
              <div className="pointer-events-none absolute left-4 top-3.5 inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/75 px-3 py-1 text-[11px] font-medium text-slate-200 backdrop-blur">
                <Box className="h-3.5 w-3.5 text-orange-400" />
                Drag to rotate 360°
              </div>

              <div className="absolute right-4 top-3.5 hidden items-center gap-1 rounded-full border border-slate-700/80 bg-slate-950/75 p-1 backdrop-blur sm:flex">
                {(
                  [
                    { id: 'HERO', label: 'Hero' },
                    { id: 'TOP', label: 'Top' },
                    { id: 'SIDE', label: 'Side' },
                    { id: 'CLOSE', label: 'Close-Up' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={[
                      'rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
                      activePreset === preset.id
                        ? 'bg-orange-500 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white',
                    ].join(' ')}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Bottom Showroom Controls Bar */}
              <div className="absolute bottom-3.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-slate-700/80 bg-slate-950/85 px-2.5 py-1.5 shadow-xl backdrop-blur">
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-100 hover:bg-slate-800"
                  title={autoRotate ? 'Pause auto-rotation' : 'Resume auto-rotation'}
                >
                  {autoRotate ? (
                    <Pause className="h-3.5 w-3.5 text-orange-400" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  {autoRotate ? 'Pause' : 'Auto 360°'}
                </button>
                <span className="h-4 w-px bg-slate-700" />
                <button
                  type="button"
                  onClick={() => zoomFnRef.current?.(0.8)}
                  aria-label="Zoom in"
                  title="Zoom in"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => zoomFnRef.current?.(1.24)}
                  aria-label="Zoom out"
                  title="Zoom out"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="h-4 w-px bg-slate-700" />
                <button
                  type="button"
                  onClick={() => handleSelectPreset('HERO')}
                  aria-label="Reset camera view"
                  title="Reset view"
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              </div>
            </>
          )}
        </div>

        {/* Dish Spec Panel (Below Viewer) */}
        <div className="space-y-3 border-t border-slate-800 bg-white p-5 text-slate-900">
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
            <p className="shrink-0 text-xl font-extrabold text-slate-900">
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
