'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/ui';
import { getAdminSession, type StoredAdminSession } from '@/lib/admin-auth';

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
    setChecked(true);

    if (!current && !isPublicRoute) {
      router.replace('/admin/login');
      return;
    }

    if (
      current &&
      !current.onboardingCompleted &&
      !pathname.startsWith('/admin/onboarding') &&
      !isPublicRoute
    ) {
      router.replace('/admin/onboarding');
    }
  }, [pathname, router, isPublicRoute]);

  if (isStandalone) {
    return <>{children}</>;
  }

  if (!checked || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking session...
      </div>
    );
  }

  return (
    <AdminSidebar
      restaurantName={session.restaurant?.name}
      staffName={session.staff.full_name}
    >
      {children}
    </AdminSidebar>
  );
}
