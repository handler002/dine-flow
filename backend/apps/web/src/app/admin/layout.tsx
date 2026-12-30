'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  canAccessPath,
  getHomeRouteForPages,
  type PageKey,
} from '@food-platform/shared';
import { AdminSidebar } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';
import {
  clearAdminSession,
  getAdminSession,
  getEffectiveSessionPages,
  setAdminSession,
  type StoredAdminSession,
} from '@/lib/admin-auth';

const PUBLIC_ADMIN_ROUTES = [
  '/admin/login',
  '/admin/register',
  '/admin/forgot-password',
  '/admin/reset-password',
];

const STANDALONE_ADMIN_ROUTES = [...PUBLIC_ADMIN_ROUTES, '/admin/onboarding'];

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<StoredAdminSession | null>(null);
  const [allowedPages, setAllowedPages] = useState<PageKey[]>([]);
  const [checked, setChecked] = useState(false);

  const isPublicRoute = PUBLIC_ADMIN_ROUTES.some((route) =>
    pathname.startsWith(route)
  );
  const isStandalone = STANDALONE_ADMIN_ROUTES.some((route) =>
    pathname.startsWith(route)
  );

  useEffect(() => {
    const current = getAdminSession();
    setSession(current);

    if (!current && !isPublicRoute) {
      setChecked(true);
      router.replace('/admin/login');
      return;
    }

    if (!current) {
      setChecked(true);
      return;
    }

    const initialPages = getEffectiveSessionPages(current.staff);
    setAllowedPages(initialPages);
    setChecked(true);

    if (
      !current.onboardingCompleted &&
      !pathname.startsWith('/admin/onboarding') &&
      !isPublicRoute
    ) {
      router.replace('/admin/onboarding');
      return;
    }

    if (!isStandalone && !canAccessPath(pathname, initialPages)) {
      router.replace(getHomeRouteForPages(initialPages));
      return;
    }

    // Live-sync latest allowed_pages from backend so Owner changes apply immediately
    if (!isPublicRoute) {
      let cancelled = false;
      void apiRequest<{
        id: string;
        full_name: string;
        email: string | null;
        role: string;
        allowed_pages?: PageKey[];
        restaurant?: StoredAdminSession['restaurant'];
      }>('/api/v1/auth/me', { bearerToken: current.accessToken })
        .then((fresh) => {
          if (cancelled) return;
          const freshPages = getEffectiveSessionPages(fresh);
          const updated: StoredAdminSession = {
            ...current,
            restaurant: fresh.restaurant ?? current.restaurant,
            staff: {
              ...current.staff,
              full_name: fresh.full_name,
              email: fresh.email,
              role: fresh.role,
              allowed_pages: freshPages,
            },
          };
          setAdminSession(updated);
          setSession(updated);
          setAllowedPages(freshPages);

          if (!isStandalone && !canAccessPath(pathname, freshPages)) {
            router.replace(getHomeRouteForPages(freshPages));
          }
        })
        .catch((err) => {
          if (cancelled) return;
          if (err instanceof ApiClientError && err.status === 401) {
            clearAdminSession();
            router.replace('/admin/login');
          }
        });

      return () => {
        cancelled = true;
      };
    }
  }, [pathname, router, isPublicRoute, isStandalone]);

  if (isStandalone) {
    return <>{children}</>;
  }

  if (!checked || !session || !canAccessPath(pathname, allowedPages)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking access level...
      </div>
    );
  }

  return (
    <AdminSidebar
      restaurantName={session.restaurant?.name}
      logoUrl={session.restaurant?.logo_url}
      staffName={session.staff.full_name}
      staffRole={session.staff.role}
      allowedPages={allowedPages}
    >
      {children}
    </AdminSidebar>
  );
}

