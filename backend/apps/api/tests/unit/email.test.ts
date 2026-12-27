import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPasswordResetEmailContent,
  escapeHtml,
  sendEmail,
} from '../../src/utils/email.js';
import { env } from '../../src/config/env.js';

describe('Forgot Password Email Helper', () => {
  const origSmtpUser = env.SMTP_USER;
  const origSmtpPass = env.SMTP_PASS;
  const origResendKey = env.RESEND_API_KEY;
  const origEmailFrom = env.EMAIL_FROM;

  afterEach(() => {
    env.SMTP_USER = origSmtpUser;
    env.SMTP_PASS = origSmtpPass;
    env.RESEND_API_KEY = origResendKey;
    env.EMAIL_FROM = origEmailFrom;
    vi.restoreAllMocks();
  });

  it('escapes HTML entities in user display names and formats reset link safely', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
    );

    const content = buildPasswordResetEmailContent({
      fullName: 'Devesh <Owner>',
      resetUrl: 'https://dine-flow-lac.vercel.app/admin/reset-password?token=abc123',
      expiresMinutes: 15,
    });

    expect(content.html).toContain('Devesh &lt;Owner&gt;');
    expect(content.html).not.toContain('Devesh <Owner>');
    expect(content.html).toContain(
      'https://dine-flow-lac.vercel.app/admin/reset-password?token=abc123'
    );
    expect(content.text).toContain('15 minutes');
  });

  it('returns provider=none cleanly when no SMTP or Resend credentials are set', async () => {
    env.SMTP_USER = '';
    env.SMTP_PASS = '';
    env.RESEND_API_KEY = '';

    const result = await sendEmail({
      to: 'owner@example.com',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
    });

    expect(result).toEqual({ sent: false, provider: 'none' });
  });

  it('sends via Resend API when configured and surfaces HTTP errors cleanly', async () => {
    env.SMTP_USER = '';
    env.SMTP_PASS = '';
    env.RESEND_API_KEY = 're_test_key';
    env.EMAIL_FROM = '';

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'email_1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response('Domain not verified', { status: 403 }));

    const okRes = await sendEmail({
      to: 'owner@example.com',
      subject: 'Reset',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(okRes).toEqual({ sent: true, provider: 'resend' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const failRes = await sendEmail({
      to: 'owner@example.com',
      subject: 'Reset',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(failRes.sent).toBe(false);
    expect(failRes.provider).toBe('resend');
    expect(failRes.error).toContain('403');
  });
});
