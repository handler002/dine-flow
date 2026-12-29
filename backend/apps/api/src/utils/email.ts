import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendEmailResult {
  sent: boolean;
  provider: 'brevo' | 'smtp' | 'resend' | 'none';
  error?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isEmailConfigured(): boolean {
  const hasBrevo = Boolean(env.BREVO_API_KEY);
  const hasResend = Boolean(env.RESEND_API_KEY);
  const hasSmtp = Boolean(env.SMTP_USER && env.SMTP_PASS);
  return hasBrevo || hasResend || hasSmtp;
}

export function buildPasswordResetEmailContent(params: {
  fullName: string;
  resetUrl: string;
  expiresMinutes: number;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.fullName || 'there');
  const safeUrl = escapeHtml(params.resetUrl);
  const subject = 'Reset your DineFlow Owner / Manager password';

  const text = [
    `Hi ${params.fullName || 'there'},`,
    '',
    `We received a request to reset your DineFlow password. This link expires in ${params.expiresMinutes} minutes:`,
    params.resetUrl,
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">
      <div style="margin-bottom:16px;">
        <span style="display:inline-block;padding:8px 12px;border-radius:8px;background:#ea580c;color:#ffffff;font-weight:700;font-size:14px;">DineFlow</span>
      </div>
      <h2 style="margin:0 0 12px;font-size:20px;">Reset your password</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#334155;">
        Hi ${safeName}, we received a request to reset your Owner / Manager password. Click the button below within <strong>${params.expiresMinutes} minutes</strong>:
      </p>
      <p style="margin:24px 0;">
        <a href="${safeUrl}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#ea580c;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;">
          Reset Password
        </a>
      </p>
      <p style="margin:0 0 8px;font-size:12px;color:#64748b;">
        Or copy and paste this URL into your browser:
      </p>
      <p style="margin:0 0 16px;font-size:12px;word-break:break-all;color:#0f172a;">
        <a href="${safeUrl}" style="color:#ea580c;">${safeUrl}</a>
      </p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;" />
      <p style="margin:0;font-size:12px;color:#94a3b8;">
        If you didn't request this reset, you can safely ignore this message.
      </p>
    </div>
  `.trim();

  return { subject, html, text };
}

export async function sendEmail(
  input: SendEmailInput
): Promise<SendEmailResult> {
  if (env.BREVO_API_KEY) {
    try {
      const senderEmail =
        env.EMAIL_FROM?.match(/<([^>]+)>/)?.[1] ||
        (env.EMAIL_FROM && env.EMAIL_FROM.includes('@')
          ? env.EMAIL_FROM
          : env.SMTP_USER) ||
        'no-reply@dineflow.app';
      const senderName =
        env.EMAIL_FROM?.replace(/<[^>]+>/, '').trim() || 'DineFlow';

      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': env.BREVO_API_KEY,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: input.to }],
          subject: input.subject,
          htmlContent: input.html,
          textContent: input.text,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const message = `Brevo HTTP ${res.status}: ${errBody}`;
        console.error(`[Email] ${message}`);
        return { sent: false, provider: 'brevo', error: message };
      }

      return { sent: true, provider: 'brevo' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Brevo network error';
      console.error(`[Email] Brevo send failed: ${message}`);
      return { sent: false, provider: 'brevo', error: message };
    }
  }

  if (env.RESEND_API_KEY) {
    try {
      const fromAddress =
        env.EMAIL_FROM &&
        !/@(gmail|yahoo|outlook|hotmail|live)\./i.test(env.EMAIL_FROM)
          ? env.EMAIL_FROM
          : 'DineFlow <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const message = `Resend HTTP ${res.status}: ${errBody}`;
        console.error(`[Email] ${message}`);
        return { sent: false, provider: 'resend', error: message };
      }

      return { sent: true, provider: 'resend' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Resend network error';
      console.error(`[Email] Resend send failed: ${message}`);
      return { sent: false, provider: 'resend', error: message };
    }
  }

  if (env.SMTP_USER && env.SMTP_PASS) {
    try {
      const port = env.SMTP_PORT || 465;
      const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST || 'smtp.gmail.com',
        port,
        secure: port === 465,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: {
          user: env.SMTP_USER.trim(),
          pass: env.SMTP_PASS.replace(/\s+/g, ''),
        },
      });

      const fromAddress =
        env.EMAIL_FROM || `DineFlow <${env.SMTP_USER}>`;

      await transporter.sendMail({
        from: fromAddress,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });

      return { sent: true, provider: 'smtp' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'SMTP error';
      console.error(`[Email] SMTP send failed: ${message}`);
      return { sent: false, provider: 'smtp', error: message };
    }
  }

  return { sent: false, provider: 'none' };
}
