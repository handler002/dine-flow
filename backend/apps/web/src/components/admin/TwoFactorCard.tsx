'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import QRCode from 'qrcode';
import { Badge, Button } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';
import { getAdminSession } from '@/lib/admin-auth';

export function TwoFactorCard() {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [enableCode, setEnableCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');

  const loadStatus = useCallback(async () => {
    const session = getAdminSession();
    if (!session) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ two_factor_enabled: boolean }>(
        '/api/v1/auth/owner/2fa/status',
        { bearerToken: session.accessToken }
      );
      setEnabled(res.two_factor_enabled);
    } catch {
      // Ignore quietly on initial render
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const startSetup = async () => {
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{ secret: string; otpauth_url: string }>(
        '/api/v1/auth/owner/2fa/setup',
        { method: 'POST', bearerToken: session.accessToken }
      );
      const dataUrl = await QRCode.toDataURL(res.otpauth_url, {
        width: 180,
        margin: 1,
      });
      setSetupSecret(res.secret);
      setQrDataUrl(dataUrl);
      setEnableCode('');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to start 2FA setup.'
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/v1/auth/owner/2fa/enable', {
        method: 'POST',
        bearerToken: session.accessToken,
        body: { code: enableCode.trim() },
      });
      setEnabled(true);
      setSetupSecret(null);
      setQrDataUrl(null);
      setEnableCode('');
      setSuccess('Two-Factor Authentication is now enabled for your account.');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Invalid 6-digit authenticator code.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest('/api/v1/auth/owner/2fa/disable', {
        method: 'POST',
        bearerToken: session.accessToken,
        body: { password: disablePassword },
      });
      setEnabled(false);
      setDisablePassword('');
      setSuccess('Two-Factor Authentication disabled.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to disable 2FA.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {enabled ? (
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
          ) : (
            <ShieldOff className="h-5 w-5 text-slate-400" />
          )}
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-slate-900">
                Two-Factor Authentication (2FA)
              </h2>
              <Badge variant={enabled ? 'success' : 'neutral'}>
                {loading ? 'Checking...' : enabled ? 'Active' : 'Optional / Off'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              Protect your Owner/Manager login with Google Authenticator or Authy.
            </p>
          </div>
        </div>

        {!enabled && !setupSecret && !loading && (
          <Button size="sm" onClick={() => void startSetup()} isLoading={busy}>
            Enable Authenticator 2FA
          </Button>
        )}
      </div>

      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {success}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!enabled && setupSecret && qrDataUrl && (
        <form
          onSubmit={confirmEnable}
          className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-12"
        >
          <div className="flex flex-col items-center justify-center sm:col-span-4">
            <img
              src={qrDataUrl}
              alt="Scan with Authenticator app"
              className="h-40 w-40 rounded-lg border border-slate-200 bg-white p-1.5"
            />
          </div>
          <div className="space-y-3 sm:col-span-8">
            <p className="text-sm font-medium text-slate-800">
              1. Scan this QR code in Google Authenticator, Authy, or 1Password.
            </p>
            <p className="text-xs text-slate-600">
              Manual key:{' '}
              <code className="rounded bg-white px-2 py-0.5 font-mono text-xs text-slate-900 border border-slate-200">
                {setupSecret}
              </code>
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                2. Enter the 6-digit code shown in your app
              </label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={enableCode}
                  onChange={(e) => setEnableCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="h-10 w-36 rounded-xl border border-slate-300 bg-white px-3 text-center font-mono text-base tracking-widest"
                />
                <Button type="submit" isLoading={busy}>
                  Confirm &amp; Enable
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setSetupSecret(null);
                    setQrDataUrl(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}

      {enabled && (
        <form
          onSubmit={handleDisable}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
        >
          <div className="min-w-[220px] flex-1">
            <label className="block text-xs font-medium text-slate-600">
              Confirm Password to Disable 2FA
            </label>
            <input
              type="password"
              required
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              placeholder="Current login password"
              className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
          <Button type="submit" variant="danger" isLoading={busy}>
            Disable 2FA
          </Button>
        </form>
      )}
    </div>
  );
}
