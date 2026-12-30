import crypto from 'node:crypto';
import { ApiErrorCode, PageKey } from '@food-platform/shared';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { requireManager, requirePageAccess } from '../../middleware/auth.js';
import { AppError } from '../../utils/app-error.js';
import { asyncHandler } from '../../utils/async-handler.js';

const MAX_UPLOAD_BYTES = 260 * 1024; // 260 KB compressed dish/logo limit

const signUploadSchema = z.object({
  folder: z.enum(['menu', 'logo', 'attendance']).default('menu'),
});

const directUploadSchema = z.object({
  folder: z.enum(['menu', 'logo', 'attendance']).default('menu'),
  data_url: z.string().min(20).max(400_000),
});

export const adminMediaRouter = Router();

adminMediaRouter.post(
  '/sign',
  requireManager,
  requirePageAccess(PageKey.MENU, PageKey.SETTINGS, PageKey.ATTENDANCE),
  asyncHandler(async (req, res) => {
    if (
      !env.CLOUDINARY_CLOUD_NAME ||
      !env.CLOUDINARY_API_KEY ||
      !env.CLOUDINARY_API_SECRET
    ) {
      throw new AppError(
        503,
        'MEDIA_NOT_CONFIGURED',
        'Cloudinary upload credentials are not configured on the server.'
      );
    }

    const { folder } = signUploadSchema.parse(req.body ?? {});
    const timestamp = Math.floor(Date.now() / 1000);
    const targetFolder = `food-platform/${req.staff!.restaurant_id}/${folder}`;

    // Cloudinary signature: SHA-1 of sorted query params + api_secret
    const paramsToSign = `folder=${targetFolder}&timestamp=${timestamp}`;
    const signature = crypto
      .createHash('sha1')
      .update(`${paramsToSign}${env.CLOUDINARY_API_SECRET}`)
      .digest('hex');

    res.status(200).json({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      timestamp,
      folder: targetFolder,
      signature,
      upload_url: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    });
  })
);

adminMediaRouter.post(
  '/upload',
  requireManager,
  requirePageAccess(PageKey.MENU, PageKey.SETTINGS, PageKey.ATTENDANCE),
  asyncHandler(async (req, res) => {
    const { folder, data_url } = directUploadSchema.parse(req.body ?? {});
    const match = data_url.match(
      /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/
    );
    if (!match) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Only compressed PNG, JPEG, or WebP images are supported.'
      );
    }

    const mimeType = match[1];
    const base64Data = match[2];
    const byteSize = Buffer.byteLength(base64Data, 'base64');
    if (byteSize <= 0 || byteSize > MAX_UPLOAD_BYTES) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Compressed image must be 250 KB or smaller.'
      );
    }

    const saved = await prisma.uploadedMedia.create({
      data: {
        restaurant_id: req.staff!.restaurant_id,
        folder,
        mime_type: mimeType,
        data_base64: base64Data,
        size_bytes: byteSize,
      },
      select: { id: true, mime_type: true, size_bytes: true },
    });

    const host = req.get('host');
    const origin = host ? `${req.protocol}://${host}` : '';

    res.status(201).json({
      id: saved.id,
      url: `${origin}/api/v1/public/media/${saved.id}`,
      mime_type: saved.mime_type,
      size_bytes: saved.size_bytes,
    });
  })
);

export const publicMediaRouter = Router();

publicMediaRouter.get(
  '/media/:id',
  asyncHandler(async (req, res) => {
    const media = await prisma.uploadedMedia.findUnique({
      where: { id: String(req.params.id) },
      select: { mime_type: true, data_base64: true },
    });
    if (!media) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Image not found.' } });
      return;
    }

    const buf = Buffer.from(media.data_base64, 'base64');
    res.setHeader('Content-Type', media.mime_type);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).send(buf);
  })
);
