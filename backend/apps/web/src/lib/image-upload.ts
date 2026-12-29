import { ApiClientError, apiRequest } from './api';

const TARGET_MAX_BYTES = 200 * 1024; // 200 KB PRD requirement

async function compressImageToDataUrl(
  file: File,
  maxWidth: number
): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = bitmapUrl;
    });

    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas compression unsupported.');

    ctx.drawImage(img, 0, 0, width, height);

    for (const mime of ['image/webp', 'image/jpeg'] as const) {
      for (const quality of [0.82, 0.65, 0.5]) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (!dataUrl.startsWith(`data:${mime};base64,`)) continue;
        const base64Len = dataUrl.split(',')[1]?.length ?? 0;
        const approxBytes = Math.floor((base64Len * 3) / 4);
        if (approxBytes <= TARGET_MAX_BYTES) {
          return dataUrl;
        }
      }
    }

    return canvas.toDataURL('image/jpeg', 0.45);
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Compresses the image below 200 KB on-device, uploads to Cloudinary when configured,
 * and seamlessly falls back to the built-in DineFlow media endpoint otherwise.
 */
export async function uploadCompressedAdminImage(params: {
  file: File;
  folder: 'menu' | 'logo' | 'attendance';
  bearerToken: string;
  maxWidth?: number;
}): Promise<string> {
  const { file, folder, bearerToken, maxWidth = 800 } = params;

  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Source image must be under 5 MB.');
  }

  const compressedDataUrl = await compressImageToDataUrl(file, maxWidth);

  try {
    const sig = await apiRequest<{
      api_key: string;
      timestamp: number;
      folder: string;
      signature: string;
      upload_url: string;
    }>('/api/v1/admin/media/sign', {
      method: 'POST',
      bearerToken,
      body: { folder },
    });

    const blob = await (await fetch(compressedDataUrl)).blob();
    const form = new FormData();
    form.append('file', blob, `${folder}.webp`);
    form.append('api_key', sig.api_key);
    form.append('timestamp', String(sig.timestamp));
    form.append('folder', sig.folder);
    form.append('signature', sig.signature);

    const uploadResp = await fetch(sig.upload_url, { method: 'POST', body: form });
    const uploadJson = (await uploadResp.json()) as { secure_url?: string };
    if (uploadResp.ok && uploadJson.secure_url) {
      return uploadJson.secure_url;
    }
  } catch (err) {
    // Only fall back automatically when Cloudinary isn't configured (503) or unavailable
    if (err instanceof ApiClientError && err.status !== 503) {
      throw err;
    }
  }

  const fallback = await apiRequest<{ url: string }>('/api/v1/admin/media/upload', {
    method: 'POST',
    bearerToken,
    body: { folder, data_url: compressedDataUrl },
  });

  return fallback.url;
}
