import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Role } from '@food-platform/shared';
import { env } from '../../src/config/env.js';
import { sendEmail } from '../../src/utils/email.js';
import {
  buildTotpOtpAuthUrl,
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
} from '../../src/utils/totp.js';

describe('Stage 1 Gaps: TOTP 2FA, Brevo Email & Hosted Media Fallback', () => {
  let app: ReturnType<typeof import('../../src/app.js').createApp>;
  let prisma: typeof import('../../src/config/prisma.js').prisma;
  let tokens: typeof import('../../src/utils/auth-tokens.js');

  const origBrevo = env.BREVO_API_KEY;
  const origResend = env.RESEND_API_KEY;

  beforeAll(async () => {
    const [appMod, prismaMod, tokensMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
      import('../../src/utils/auth-tokens.js'),
    ]);
    app = appMod.createApp();
    prisma = prismaMod.prisma;
    tokens = tokensMod;
  });

  afterEach(() => {
    env.BREVO_API_KEY = origBrevo;
    env.RESEND_API_KEY = origResend;
    vi.restoreAllMocks();
  });

  it('generates and verifies 6-digit RFC 6238 TOTP codes with +-1 step skew tolerance', () => {
    const secret = generateBase32Secret();
    expect(secret.length).toBeGreaterThanOrEqual(24);

    const url = buildTotpOtpAuthUrl({
      email: 'owner@devcafe.in',
      issuer: 'DineFlow',
      secret,
    });
    expect(url).toContain('otpauth://totp/DineFlow%3Aowner%40devcafe.in');
    expect(url).toContain(`secret=${secret}`);

    const now = 1_735_000_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 29_000)).toBe(true);
    expect(verifyTotpCode(secret, '000000', now + 120_000)).toBe(false);
  });

  it('blocks TWO_FACTOR_CHALLENGE JWT from accessing protected staff/admin endpoints', async () => {
    const challengeJwt = tokens.signTwoFactorChallengeToken({
      staffId: 'owner_1',
      restaurantId: 'rest_1',
      role: Role.OWNER,
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${challengeJwt}`);
    expect(res.status).toBe(401);
  });

  it('sends transactional email via Brevo HTTPS API when BREVO_API_KEY is set', async () => {
    env.BREVO_API_KEY = 'xkeysib-test-key';
    env.RESEND_API_KEY = '';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: '<msg1>' }), { status: 201 })
      );

    const res = await sendEmail({
      to: 'manager@example.com',
      subject: 'Reset Password',
      html: '<p>Hello</p>',
      text: 'Hello',
    });

    expect(res).toEqual({ sent: true, provider: 'brevo' });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/smtp/email',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('validates compressed image upload and serves public media with cross-origin policy header', async () => {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'mgr_1',
      restaurant_id: 'rest_1',
      role: 'OWNER',
      full_name: 'Owner',
      assigned_station_ids: null,
      assigned_floor_ids: null,
      is_active: true,
    } as never);

    vi.spyOn(prisma.uploadedMedia, 'create').mockResolvedValueOnce({
      id: 'media_123',
      mime_type: 'image/png',
      size_bytes: 68,
    } as never);

    vi.spyOn(prisma.uploadedMedia, 'findUnique').mockResolvedValueOnce({
      mime_type: 'image/png',
      data_base64:
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    } as never);

    const ownerJwt = tokens.signStaffPortalToken({
      staffId: 'mgr_1',
      restaurantId: 'rest_1',
      role: Role.OWNER,
    });

    const badUpload = await request(app)
      .post('/api/v1/admin/media/upload')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ folder: 'menu', data_url: 'data:text/plain;base64,aGVsbG8=' });
    expect(badUpload.status).toBe(400);

    const goodUpload = await request(app)
      .post('/api/v1/admin/media/upload')
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        folder: 'menu',
        data_url:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      });
    expect(goodUpload.status).toBe(201);
    expect(goodUpload.body.url).toContain('/api/v1/public/media/media_123');

    const fetchImg = await request(app).get('/api/v1/public/media/media_123');
    expect(fetchImg.status).toBe(200);
    expect(fetchImg.headers['content-type']).toContain('image/png');
    expect(fetchImg.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });
});
