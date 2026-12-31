'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Heart, Search, X } from 'lucide-react';

/* =========================================================
 * 1. SEARCH EXPAND
 * Compact search icon/pill that expands smoothly on focus/click.
 * ========================================================= */
export function SearchExpand({
  value,
  onChange,
  placeholder = 'Search dishes...',
  className = '',
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(Boolean(value));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (value) setExpanded(true);
  }, [value]);

  const open = () => {
    setExpanded(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div
      className={[
        'relative flex items-center overflow-hidden rounded-full border transition-all duration-300 ease-out',
        expanded
          ? 'w-full border-brand bg-white shadow-sm ring-2 ring-brand/15'
          : 'w-40 cursor-pointer border-slate-200 bg-slate-50 hover:border-slate-300 sm:w-44',
        className,
      ].join(' ')}
      onClick={() => {
        if (!expanded) open();
      }}
    >
      <Search
        className={[
          'pointer-events-none ml-3 h-4 w-4 shrink-0 transition-colors',
          expanded ? 'text-brand' : 'text-slate-400',
        ].join(' ')}
      />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onFocus={() => setExpanded(true)}
        onBlur={() => {
          if (!value.trim()) setExpanded(false);
        }}
        onChange={(e) => onChange(e.target.value)}
        placeholder={expanded ? placeholder : 'Search...'}
        className="w-full bg-transparent py-2 pl-2 pr-8 text-sm text-slate-900 outline-none placeholder:text-slate-400"
      />
      {value && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange('');
            inputRef.current?.focus();
          }}
          aria-label="Clear search"
          className="absolute right-2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/* =========================================================
 * 2. SKELETON HANDOFF
 * Smooth shimmer placeholders that crossfade cleanly into real content.
 * ========================================================= */
export function SkeletonBox({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`df-skeleton rounded-xl ${className}`} />;
}

export function SkeletonHandoff({
  loading,
  skeleton,
  children,
  className = '',
}: {
  loading: boolean;
  skeleton: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  if (loading) return <div className={className}>{skeleton}</div>;
  return <div className={`df-handoff-in ${className}`}>{children}</div>;
}

/* =========================================================
 * 3. TAB PILL GLIDE
 * Sliding active pill that smoothly glides between tabs/stations.
 * ========================================================= */
export interface GlideTabItem<T extends string> {
  id: T;
  label: string;
}

export function TabPillGlide<T extends string>({
  tabs,
  activeId,
  onChange,
  variant = 'light',
  className = '',
}: {
  tabs: ReadonlyArray<GlideTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  variant?: 'light' | 'dark';
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });
  const [ready, setReady] = useState(false);

  const measure = useCallback(() => {
    const activeBtn = btnRefs.current[activeId];
    const container = containerRef.current;
    if (!activeBtn || !container) return;
    setPillStyle({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
    });
    setReady(true);
  }, [activeId]);

  useLayoutEffect(() => {
    measure();
  }, [measure, tabs.length]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  const isDark = variant === 'dark';

  return (
    <div
      ref={containerRef}
      className={[
        'relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1',
        isDark
          ? 'border border-slate-800 bg-slate-900/90'
          : 'border border-slate-200 bg-slate-100/90',
        className,
      ].join(' ')}
    >
      {ready && pillStyle.width > 0 && (
        <span
          aria-hidden="true"
          className={[
            'pointer-events-none absolute bottom-1 top-1 rounded-xl shadow-sm transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            isDark ? 'bg-brand' : 'bg-slate-900',
          ].join(' ')}
          style={{
            left: pillStyle.left,
            width: pillStyle.width,
          }}
        />
      )}
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              btnRefs.current[tab.id] = el;
            }}
            type="button"
            onClick={() => onChange(tab.id)}
            className={[
              'relative z-10 shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm',
              active
                ? 'text-white'
                : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900',
            ].join(' ')}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/* =========================================================
 * 4. TOGGLE SQUASH
 * Tactile spring squash-and-stretch toggle switch.
 * ========================================================= */
export function ToggleSquash({
  checked,
  onChange,
  label,
  activeColor = 'bg-brand',
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  activeColor?: string;
  disabled?: boolean;
}) {
  const [animKey, setAnimKey] = useState(0);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        setAnimKey((k) => k + 1);
        onChange(!checked);
      }}
      className={[
        'inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50',
        checked
          ? 'border-slate-300 bg-white text-slate-900 shadow-sm'
          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
      ].join(' ')}
    >
      <span
        className={[
          'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200',
          checked ? activeColor : 'bg-slate-300',
        ].join(' ')}
      >
        <span
          key={animKey}
          className={[
            'h-3 w-3 rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]',
            checked ? 'translate-x-3' : 'translate-x-0',
            animKey > 0 ? 'df-squash-active' : '',
          ].join(' ')}
        />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}

/* =========================================================
 * 5. ORIGIN-AWARE MENU
 * Popover menu anchored with CSS transform-origin to its trigger button.
 * ========================================================= */
export function OriginAwareMenu({
  trigger,
  align = 'right',
  children,
}: {
  trigger: (args: { open: boolean; toggle: () => void }) => React.ReactNode;
  align?: 'left' | 'right';
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          className={[
            'df-origin-menu absolute z-40 mt-2 min-w-[210px] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl',
            align === 'right'
              ? 'right-0 origin-top-right'
              : 'left-0 origin-top-left',
          ].join(' ')}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/* =========================================================
 * 6. MAGNETIC BUTTON
 * Subtle cursor-tracking magnetic attraction on desktop pointers.
 * ========================================================= */
export function MagneticWrap({
  children,
  strength = 0.18,
  className = '',
}: {
  children: React.ReactNode;
  strength?: number;
  className?: string;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    setOffset({
      x: Math.max(-8, Math.min(8, dx * strength)),
      y: Math.max(-6, Math.min(6, dy * strength)),
    });
  };

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      onPointerLeave={() => setOffset({ x: 0, y: 0 })}
      className={className}
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
        transition:
          offset.x === 0 && offset.y === 0
            ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)'
            : 'transform 90ms ease-out',
      }}
    >
      {children}
    </div>
  );
}

/* =========================================================
 * 7. VELOCITY TILT
 * Subtle 3D tilt responding to pointer velocity across cards.
 * ========================================================= */
export function VelocityTiltCard({
  children,
  className = '',
  maxTilt = 7,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const lastRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const now = performance.now();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;

    let velocityBoost = 1;
    if (lastRef.current) {
      const dt = Math.max(8, now - lastRef.current.t);
      const speed = Math.hypot(
        e.clientX - lastRef.current.x,
        e.clientY - lastRef.current.y
      ) / dt;
      velocityBoost = Math.min(1.5, 1 + speed * 0.35);
    }
    lastRef.current = { x: e.clientX, y: e.clientY, t: now };

    setTilt({
      rx: Math.max(-maxTilt, Math.min(maxTilt, -ny * maxTilt * 2 * velocityBoost)),
      ry: Math.max(-maxTilt, Math.min(maxTilt, nx * maxTilt * 2 * velocityBoost)),
    });
  };

  const reset = () => {
    lastRef.current = null;
    setTilt({ rx: 0, ry: 0 });
  };

  return (
    <div style={{ perspective: '900px' }} className="h-full">
      <div
        ref={cardRef}
        onPointerMove={handleMove}
        onPointerLeave={reset}
        className={`h-full will-change-transform ${className}`}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transition:
            tilt.rx === 0 && tilt.ry === 0
              ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'transform 110ms ease-out',
        }}
      >
        {children}
      </div>
    </div>
  );
}

/* =========================================================
 * 8. HOLD TO CONFIRM
 * Press-and-hold fill button protecting destructive actions from mis-taps.
 * ========================================================= */
export function HoldToConfirmButton({
  label,
  holdingLabel = 'Keep holding...',
  doneLabel = 'Confirmed',
  durationMs = 1100,
  disabled = false,
  onConfirm,
  className = '',
}: {
  label: string;
  holdingLabel?: string;
  doneLabel?: string;
  durationMs?: number;
  disabled?: boolean;
  onConfirm: () => void | Promise<void>;
  className?: string;
}) {
  const [progress, setProgress] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const stop = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (!confirmed) setProgress(0);
  };

  useEffect(() => () => stop(), []);

  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || confirmed) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = performance.now();

    const tick = (now: number) => {
      const pct = Math.min(1, (now - startRef.current) / durationMs);
      setProgress(pct);
      if (pct >= 1) {
        rafRef.current = null;
        setConfirmed(true);
        void Promise.resolve(onConfirm()).finally(() => {
          setTimeout(() => {
            setConfirmed(false);
            setProgress(0);
          }, 900);
        });
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      className={[
        'relative inline-flex h-10 select-none items-center justify-center gap-2 overflow-hidden rounded-xl border border-rose-300 bg-rose-50 px-4 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 bg-rose-600 transition-[width] duration-75 ease-linear"
        style={{ width: `${Math.round(progress * 100)}%` }}
      />
      <span
        className={[
          'relative z-10 inline-flex items-center gap-1.5 transition-colors',
          progress > 0.45 || confirmed ? 'text-white' : 'text-rose-700',
        ].join(' ')}
      >
        {confirmed ? (
          <>
            <Check className="h-4 w-4" />
            {doneLabel}
          </>
        ) : progress > 0 ? (
          holdingLabel
        ) : (
          label
        )}
      </span>
    </button>
  );
}

/* =========================================================
 * 9. LIQUID HEART
 * Bouncy liquid-fill favorite button with expanding ring burst.
 * ========================================================= */
export function LiquidHeartButton({
  active,
  onToggle,
  itemName,
}: {
  active: boolean;
  onToggle: () => void;
  itemName: string;
}) {
  const [burstKey, setBurstKey] = useState(0);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!active) setBurstKey((k) => k + 1);
        onToggle();
      }}
      aria-label={
        active
          ? `Remove ${itemName} from favorites`
          : `Save ${itemName} to favorites`
      }
      aria-pressed={active}
      className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white/95 shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-50"
    >
      {burstKey > 0 && active && (
        <span
          key={burstKey}
          aria-hidden="true"
          className="df-heart-ring pointer-events-none absolute inset-0 rounded-full border-2 border-rose-400"
        />
      )}
      <Heart
        key={active ? `on-${burstKey}` : 'off'}
        className={[
          'h-4 w-4 transition-colors duration-200',
          active
            ? 'df-heart-pop fill-rose-500 text-rose-500'
            : 'text-slate-400 hover:text-rose-400',
        ].join(' ')}
      />
    </button>
  );
}
