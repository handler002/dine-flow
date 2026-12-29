'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Clock,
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

/**
 * Interactive Live 3D Visual Dish Previewer.
 * Uses hardware-accelerated CSS 3D transforms, multi-layer translateZ depth,
 * pointer/touch drag orbit, dynamic specular lighting sheen, auto-spin turntable, and zoom.
 */
export function Dish3DPreviewModal({
  open,
  item,
  currency,
  canAdd,
  onClose,
  onCustomizeAndAdd,
}: Dish3DPreviewModalProps) {
  const [rotX, setRotX] = useState(8);
  const [rotY, setRotY] = useState(-10);
  const [zoom, setZoom] = useState(1);
  const [autoSpin, setAutoSpin] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const dragStartRef = useRef<{
    x: number;
    y: number;
    rotX: number;
    rotY: number;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  // Reset view whenever a new dish opens
  useEffect(() => {
    if (!open) return;
    setRotX(8);
    setRotY(-10);
    setZoom(1);
    setAutoSpin(true);
    setIsDragging(false);
    startTimeRef.current = performance.now();
  }, [open, item?.id]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Smooth gentle turntable sway/orbit when auto-spin is active
  useEffect(() => {
    if (!open || !autoSpin || isDragging) return;

    const animate = (now: number) => {
      const elapsed = (now - startTimeRef.current) / 1000;
      setRotY(Math.sin(elapsed * 0.85) * 26);
      setRotX(8 + Math.cos(elapsed * 0.65) * 9);
      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [open, autoSpin, isDragging]);

  if (!open || !item || !item.image_url) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setAutoSpin(false);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      rotX,
      rotY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const nextY = Math.max(-42, Math.min(42, dragStartRef.current.rotY + dx * 0.35));
    const nextX = Math.max(-32, Math.min(32, dragStartRef.current.rotX - dy * 0.3));
    setRotY(nextY);
    setRotX(nextX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleReset = () => {
    setRotX(8);
    setRotY(-10);
    setZoom(1);
    startTimeRef.current = performance.now();
    setAutoSpin(true);
  };

  // Specular highlight position tracks tilt angle
  const sheenX = 50 + rotY * 1.4;
  const sheenY = 50 - rotX * 1.4;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`3D preview of ${item.name}`}
    >
      <div
        className="relative flex w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <Box className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Live 3D View</h2>
              <p className="text-[11px] text-slate-400">
                Drag or swipe to rotate the dish
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D preview"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Interactive 3D Stage */}
        <div
          className={[
            'relative flex h-80 touch-none select-none items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_35%,#334155_0%,#0f172a_65%,#020617_100%)] sm:h-96',
            isDragging ? 'cursor-grabbing' : 'cursor-grab',
          ].join(' ')}
          style={{ perspective: '1100px' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Floating ambient spotlight behind the plate */}
          <div
            className="pointer-events-none absolute h-56 w-56 rounded-full bg-amber-400/15 blur-3xl transition-transform duration-150"
            style={{
              transform: `translate(${rotY * 1.2}px, ${-rotX * 1.2}px)`,
            }}
          />

          {/* 3D Layered Object */}
          <div
            className="relative h-60 w-60 sm:h-64 sm:w-64"
            style={{
              transformStyle: 'preserve-3d',
              transform: `scale(${zoom}) rotateX(${rotX}deg) rotateY(${rotY}deg)`,
              transition: isDragging ? 'none' : 'transform 120ms ease-out',
            }}
          >
            {/* Bottom 3D Plate Drop Shadow */}
            <div
              className="pointer-events-none absolute inset-4 rounded-full bg-black/60 blur-2xl"
              style={{ transform: 'translateZ(-50px) translateY(22px)' }}
            />

            {/* Back Extruded Ceramic Rim Layer */}
            <div
              className="pointer-events-none absolute inset-0 rounded-[2rem] border border-slate-600/70 bg-gradient-to-br from-slate-700 via-slate-800 to-slate-950 shadow-2xl"
              style={{ transform: 'translateZ(-18px)' }}
            />

            {/* Mid Metallic Ring Layer */}
            <div
              className="pointer-events-none absolute inset-1.5 rounded-[1.75rem] border border-amber-300/25 bg-slate-900"
              style={{ transform: 'translateZ(-6px)' }}
            />

            {/* Primary Dish Image Surface */}
            <div
              className="absolute inset-2 overflow-hidden rounded-[1.5rem] border border-white/15 bg-slate-800 shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
              style={{ transform: 'translateZ(10px)' }}
            >
              <img
                src={item.image_url}
                alt={item.name}
                draggable={false}
                className="h-full w-full object-cover"
              />
              {/* Dynamic Specular Lighting Sheen */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `radial-gradient(circle at ${sheenX}% ${sheenY}%, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.06) 35%, transparent 65%)`,
                }}
              />
              {/* Soft bottom vignette for contrast */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/80 to-transparent" />
            </div>

            {/* Floating Z-Layer: Dietary & Bestseller Chips */}
            <div
              className="pointer-events-none absolute left-4 top-4 flex items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur"
              style={{ transform: 'translateZ(38px)' }}
            >
              <DietaryIndicator dietaryType={item.dietary_type} />
              <span>{item.is_bestseller ? 'Bestseller' : 'Fresh'}</span>
            </div>

            {/* Floating Z-Layer: Price Tag */}
            <div
              className="pointer-events-none absolute bottom-4 right-4 rounded-full border border-amber-300/40 bg-amber-400 px-3 py-1 text-xs font-extrabold text-slate-950 shadow-xl"
              style={{ transform: 'translateZ(44px)' }}
            >
              {formatMoney(item.base_price_minor, currency)}
            </div>

            {/* Floating Z-Layer: Prep Time */}
            <div
              className="pointer-events-none absolute bottom-4 left-4 inline-flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/75 px-2.5 py-1 text-[11px] font-medium text-slate-100 shadow-lg backdrop-blur"
              style={{ transform: 'translateZ(34px)' }}
            >
              <Clock className="h-3 w-3 text-amber-400" />~
              {item.prep_time_minutes}m
            </div>
          </div>

          {/* 3D Angle Readout */}
          <div className="pointer-events-none absolute left-4 top-3 rounded-full border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 font-mono text-[10px] text-slate-300">
            3D · {Math.round(rotY)}° / {Math.round(rotX)}°
          </div>

          {/* Interactive Controls Bar */}
          <div
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-slate-700/80 bg-slate-950/85 px-2.5 py-1.5 shadow-xl backdrop-blur"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                startTimeRef.current = performance.now();
                setAutoSpin((s) => !s);
              }}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              title={autoSpin ? 'Pause 3D rotation' : 'Resume 3D rotation'}
            >
              {autoSpin ? (
                <Pause className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Play className="h-3.5 w-3.5 text-emerald-400" />
              )}
              {autoSpin ? 'Pause' : 'Spin'}
            </button>
            <span className="h-4 w-px bg-slate-700" />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-9 text-center font-mono text-[11px] text-slate-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.45, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <span className="h-4 w-px bg-slate-700" />
            <button
              type="button"
              onClick={handleReset}
              aria-label="Reset 3D view"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              title="Reset view"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Dish Details & Action */}
        <div className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DietaryIndicator dietaryType={item.dietary_type} />
                {!item.is_in_stock && <Badge variant="danger">Sold Out</Badge>}
              </div>
              <h3 className="mt-1 text-lg font-bold text-white">{item.name}</h3>
              {item.description && (
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {item.description}
                </p>
              )}
              {item.allergen_tags.length > 0 && (
                <p className="mt-1.5 text-[11px] text-amber-300/90">
                  Allergens: {item.allergen_tags.join(', ')}
                </p>
              )}
            </div>
            <p className="shrink-0 text-lg font-extrabold text-amber-400">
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
              {!item.is_in_stock ? 'Sold Out' : 'Customize & Add'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
