'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui';

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onTokenDetected: (token: string) => void;
}

/**
 * Extracts a table QR token from either a full table URL (/t/<token>)
 * or a plain alphanumeric table token string.
 */
function extractTableToken(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  // Match /t/<token> inside full URLs or relative paths
  const pathMatch = trimmed.match(/\/t\/([A-Za-z0-9_-]{4,64})(?:[/?#]|$)/);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  // Fallback: raw opaque token QR code (alphanumeric / hyphen / underscore only)
  if (/^[A-Za-z0-9_-]{6,64}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Cross-browser live camera QR scanner modal (Android Chrome, iOS Safari, Desktop).
 * Uses getUserMedia + jsQR (works even where BarcodeDetector is unavailable).
 * Includes "Scan QR from Image" fallback and always stops camera tracks on close.
 */
export function QrScannerModal({
  open,
  onClose,
  onTokenDetected,
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const handledRef = useRef(false);
  const onTokenDetectedRef = useRef(onTokenDetected);

  useEffect(() => {
    onTokenDetectedRef.current = onTokenDetected;
  }, [onTokenDetected]);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );
  const [status, setStatus] = useState<
    'STARTING' | 'SCANNING' | 'DETECTED' | 'ERROR'
  >('STARTING');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanWarning, setScanWarning] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedValue = useCallback(
    (value: string) => {
      if (handledRef.current) return;
      const token = extractTableToken(value);
      if (!token) {
        setScanWarning('Not a valid table QR code. Please scan the sticker on your table.');
        return;
      }

      handledRef.current = true;
      stopCamera();
      setScanWarning(null);
      setStatus('DETECTED');
      setTimeout(() => {
        onTokenDetectedRef.current(token);
      }, 300);
    },
    [stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    handledRef.current = false;
    setScanWarning(null);
    setErrorMsg(null);
    setStatus('STARTING');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setStatus('ERROR');
      setErrorMsg(
        'Camera access is not available in this browser. Try opening over HTTPS or scan a QR photo below.'
      );
      return;
    }

    let cancelled = false;

    const scanFrame = () => {
      if (cancelled || handledRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (
        video &&
        canvas &&
        video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          const targetW = Math.min(video.videoWidth, 640);
          const scale = targetW / video.videoWidth;
          const targetH = Math.max(1, Math.floor(video.videoHeight * scale));
          canvas.width = targetW;
          canvas.height = targetH;
          ctx.drawImage(video, 0, 0, targetW, targetH);

          const imgData = ctx.getImageData(0, 0, targetW, targetH);
          const code = jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (code?.data) {
            handleDecodedValue(code.data);
            return;
          }
        }
      }

      rafRef.current = requestAnimationFrame(scanFrame);
    };

    void navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: facingMode } },
        audio: false,
      })
      .then(async (stream) => {
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        if (!cancelled) {
          setStatus('SCANNING');
          rafRef.current = requestAnimationFrame(scanFrame);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('ERROR');
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Please allow camera access in your browser settings or upload a QR photo.'
            : 'Could not start camera. You can upload a photo of the table QR sticker below.';
        setErrorMsg(msg);
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, facingMode, handleDecodedValue, stopCamera]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.floor(img.width * scale));
        canvas.height = Math.max(1, Math.floor(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (code?.data) {
          handleDecodedValue(code.data);
        } else {
          setScanWarning('No QR code found in this image. Please try a clearer photo.');
        }
      } finally {
        URL.revokeObjectURL(imgUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(imgUrl);
      setScanWarning('Could not read this image file.');
    };
    img.src = imgUrl;
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Scan Table QR Code"
    >
      <div
        className="df-handoff-in relative w-full max-w-md overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-orange-500/20 text-orange-400">
              <Camera className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">
                Scan Table QR Code
              </h2>
              <p className="text-[11px] text-slate-400">
                Point your camera at the QR sticker on your table
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR scanner"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="relative flex h-80 w-full items-center justify-center overflow-hidden bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={[
              'h-full w-full object-cover',
              status === 'ERROR' ? 'opacity-20' : 'opacity-100',
            ].join(' ')}
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Scanning Viewfinder Frame */}
          {(status === 'STARTING' || status === 'SCANNING') && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-52 w-52 rounded-2xl border-2 border-orange-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                <span className="absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-4 border-t-4 border-white" />
                <span className="absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-4 border-t-4 border-white" />
                <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-4 border-l-4 border-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-4 border-r-4 border-white" />
                {status === 'SCANNING' && (
                  <span className="absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.9)]" />
                )}
              </div>
            </div>
          )}

          {status === 'STARTING' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/60">
              <Loader2 className="h-7 w-7 animate-spin text-orange-400" />
              <p className="text-xs font-medium text-slate-200">
                Opening camera...
              </p>
            </div>
          )}

          {status === 'DETECTED' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-emerald-950/90">
              <CheckCircle2 className="h-12 w-12 text-emerald-400" />
              <p className="text-sm font-bold text-white">
                Table QR Detected! Opening menu...
              </p>
            </div>
          )}

          {status === 'ERROR' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertCircle className="h-9 w-9 text-amber-400" />
              <p className="text-xs leading-relaxed text-slate-200">
                {errorMsg}
              </p>
            </div>
          )}
        </div>

        {/* Warning + Bottom Controls */}
        <div className="space-y-3 border-t border-slate-800 bg-white p-4 text-slate-900">
          {scanWarning && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              {scanWarning}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <ImagePlus className="h-4 w-4 text-brand" />
              Scan from Photo
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
            </label>

            <div className="flex items-center gap-2">
              {status !== 'ERROR' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setFacingMode((m) =>
                      m === 'environment' ? 'user' : 'environment'
                    )
                  }
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Flip Camera
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
