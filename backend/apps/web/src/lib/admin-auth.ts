import { resolveAllowedPages, type PageKey } from '@food-platform/shared';

export interface StoredAdminSession {
  accessToken: string;
  restaurantId: string;
  onboardingCompleted: boolean;
  staff: {
    id: string;
    full_name: string;
    email: string | null;
    role: string;
    allowed_pages?: PageKey[];
  };
  restaurant?: {
    id: string;
    name: string;
    slug?: string;
    logo_url?: string | null;
    currency_code?: string;
    timezone?: string;
  };
}

export function getEffectiveSessionPages(staff: {
  role: string;
  allowed_pages?: string[] | null;
}): PageKey[] {
  return resolveAllowedPages(staff.role, staff.allowed_pages);
}

const ADMIN_SESSION_KEY = 'dineflow_admin_session';
const DEVICE_TOKEN_KEY = 'dineflow_registered_device_token';
const DEVICE_META_KEY = 'dineflow_registered_device_meta';

function isJwtExpired(token: string): boolean {
  try {
    const part = token.split('.')[1];
    if (!part) return false;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const payload = JSON.parse(json) as { exp?: unknown };
    return typeof payload.exp === 'number' && Date.now() >= payload.exp * 1000;
  } catch {
    return false;
  }
}

export function getAdminSession(): StoredAdminSession | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(ADMIN_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredAdminSession;
    if (!parsed?.accessToken || isJwtExpired(parsed.accessToken)) {
      window.localStorage.removeItem(ADMIN_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setAdminSession(session: StoredAdminSession): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
}

export function updateAdminSessionOnboarding(completed: boolean): void {
  const existing = getAdminSession();
  if (!existing) return;
  setAdminSession({ ...existing, onboardingCompleted: completed });
}

export function clearAdminSession(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ADMIN_SESSION_KEY);
}

export function getRegisteredDeviceToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(DEVICE_TOKEN_KEY);
}

export function getRegisteredDeviceMeta(): {
  id: string;
  device_name: string;
  device_type: string;
} | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(DEVICE_META_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setRegisteredDevice(
  deviceToken: string,
  meta: { id: string; device_name: string; device_type: string }
): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(DEVICE_TOKEN_KEY, deviceToken);
  window.localStorage.setItem(DEVICE_META_KEY, JSON.stringify(meta));
}

export function clearRegisteredDevice(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(DEVICE_TOKEN_KEY);
  window.localStorage.removeItem(DEVICE_META_KEY);
}
