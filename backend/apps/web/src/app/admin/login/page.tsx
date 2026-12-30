'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  getHomeRouteForPages,
  ownerLoginSchema,
  type PageKey,
} from '@food-platform/shared';
import { Button } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';
import { getEffectiveSessionPages, setAdminSession } from '@/lib/admin-auth';

interface LoginSuccessResponse {
  requires_two_factor?: false;
  access_token: string;
  restaurant_id: string;
  onboarding_completed: boolean;
  restaurant: {
    id: string;
    name: string;
    slug?: string;
    currency_code?: string;
    timezone?: string;
  };
  staff: {
    id: string;
    full_name: string;
    email: string | null;
    role: string;
    allowed_pages?: PageKey[];
  };
}

type LoginResponse =
  | LoginSuccessResponse
  | {
      requires_two_factor: true;
      two_factor_token: string;
      staff: {
        id: string;
        full_name: string;
        email: string | null;
        role: string;
      };
    };

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<{ email?: boolean; password?: boolean }>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const parsed = ownerLoginSchema.safeParse({ email, password });
  const fieldErrors: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '');
      if (!fieldErrors[key]) {
        fieldErrors[key] =
          key === 'password' && !password
            ? 'Password is required.'
            : issue.message;
      }
    }
  }

  const showEmailError = (touched.email || submitted) && fieldErrors.email;
  const showPasswordError =
    (touched.password || submitted) && fieldErrors.password;

  const completeLogin = (data: LoginSuccessResponse) => {
    const allowedPages: PageKey[] = getEffectiveSessionPages(data.staff);
    setAdminSession({
      accessToken: data.access_token,
      restaurantId: data.restaurant_id,
      onboardingCompleted: data.onboarding_completed,
      restaurant: data.restaurant,
      staff: {
        ...data.staff,
        allowed_pages: allowedPages,
      },
    });
    if (!data.onboarding_completed && data.staff.role === 'OWNER') {
      router.push('/admin/onboarding');
    } else {
      router.push(getHomeRouteForPages(allowedPages));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);

    if (!parsed.success) return;

    setLoading(true);
    try {
      const data = await apiRequest<LoginResponse>('/api/v1/auth/owner/login', {
        method: 'POST',
        body: parsed.data,
      });

      if (data.requires_two_factor) {
        setTwoFactorToken(data.two_factor_token);
        setTwoFactorCode('');
        return;
      }

      completeLogin(data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to reach server. Is apps/api running?');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorToken) return;
    setServerError(null);
    setLoading(true);
    try {
      const data = await apiRequest<LoginSuccessResponse>(
        '/api/v1/auth/owner/verify-2fa',
        {
          method: 'POST',
          body: {
            two_factor_token: twoFactorToken,
            code: twoFactorCode.trim(),
          },
        }
      );
      completeLogin(data);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Invalid 6-digit authenticator code.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-sm font-bold text-white">
            DF
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            {twoFactorToken ? 'Two-Factor Verification' : 'Owner & Manager Login'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {twoFactorToken
              ? 'Enter the 6-digit code from your Authenticator app.'
              : 'Sign in to manage your menu, tables, staff PINs, and reports.'}
          </p>
        </div>

        {serverError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {serverError}
          </div>
        )}

        {twoFactorToken ? (
          <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
            <div>
              <label
                htmlFor="login-2fa"
                className="block text-sm font-medium text-slate-700"
              >
                6-Digit Authenticator Code
              </label>
              <input
                id="login-2fa"
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
                value={twoFactorCode}
                onChange={(e) =>
                  setTwoFactorCode(e.target.value.replace(/\D/g, ''))
                }
                placeholder="123456"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
            </div>

            <Button type="submit" fullWidth size="lg" isLoading={loading}>
              Verify &amp; Sign In
            </Button>
            <Button
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => {
                setTwoFactorToken(null);
                setTwoFactorCode('');
                setServerError(null);
              }}
            >
              Back to Email &amp; Password
            </Button>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="login-email"
              className="block text-sm font-medium text-slate-700"
            >
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
              placeholder="owner@spicegarden.demo"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
            {showEmailError && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <Link
                href="/admin/forgot-password"
                className="text-xs font-semibold text-brand hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
              placeholder="Enter your password"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
            {showPasswordError && (
              <p className="mt-1 text-xs text-rose-600">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <Button type="submit" fullWidth size="lg" isLoading={loading}>
            Sign In
          </Button>
        </form>
        )}

        <p className="mt-6 text-center text-sm text-slate-600">
          Setting up a new restaurant?{' '}
          <Link
            href="/admin/register"
            className="font-semibold text-brand hover:underline"
          >
            Create Owner Account
          </Link>
        </p>
      </div>
    </div>
  );
}
