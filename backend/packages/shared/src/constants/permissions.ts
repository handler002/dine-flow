import { Role } from './enums.js';

export const PageKey = {
  DASHBOARD: 'DASHBOARD',
  MENU: 'MENU',
  INVENTORY: 'INVENTORY',
  TABLES: 'TABLES',
  STAFF: 'STAFF',
  ATTENDANCE: 'ATTENDANCE',
  REPORTS: 'REPORTS',
  HISTORY: 'HISTORY',
  AUDIT: 'AUDIT',
  SETTINGS: 'SETTINGS',
  POS: 'POS',
  KDS: 'KDS',
} as const;

export type PageKey = (typeof PageKey)[keyof typeof PageKey];

export const ALL_PAGE_KEYS: readonly PageKey[] = [
  PageKey.DASHBOARD,
  PageKey.MENU,
  PageKey.INVENTORY,
  PageKey.TABLES,
  PageKey.REPORTS,
  PageKey.HISTORY,
  PageKey.AUDIT,
  PageKey.ATTENDANCE,
  PageKey.STAFF,
  PageKey.SETTINGS,
  PageKey.POS,
  PageKey.KDS,
];

/**
 * Hard-locked pages that can NEVER be delegated to non-OWNER accounts.
 * Prevents privilege escalation and unauthorized store/tax/device tampering.
 */
export const OWNER_ONLY_PAGES: readonly PageKey[] = [
  PageKey.STAFF,
  PageKey.SETTINGS,
];

const OWNER_ONLY_SET = new Set<string>(OWNER_ONLY_PAGES);
const ALL_PAGE_SET = new Set<string>(ALL_PAGE_KEYS);

export interface PageMeta {
  key: PageKey;
  label: string;
  href: string;
  group: 'ADMIN' | 'OPERATIONS';
  ownerOnly?: boolean;
}

export const PAGE_METADATA: readonly PageMeta[] = [
  { key: PageKey.DASHBOARD, label: 'Dashboard', href: '/admin', group: 'ADMIN' },
  { key: PageKey.MENU, label: 'Menu Builder', href: '/admin/menu', group: 'ADMIN' },
  { key: PageKey.INVENTORY, label: 'Inventory', href: '/admin/inventory', group: 'ADMIN' },
  { key: PageKey.TABLES, label: 'Tables & QR', href: '/admin/tables', group: 'ADMIN' },
  { key: PageKey.REPORTS, label: 'Reports', href: '/admin/reports', group: 'ADMIN' },
  { key: PageKey.HISTORY, label: 'Order History', href: '/admin/history', group: 'ADMIN' },
  { key: PageKey.AUDIT, label: 'Audit Logs', href: '/admin/audit', group: 'ADMIN' },
  { key: PageKey.ATTENDANCE, label: 'Attendance', href: '/admin/attendance', group: 'ADMIN' },
  {
    key: PageKey.STAFF,
    label: 'Staff & PINs',
    href: '/admin/staff',
    group: 'ADMIN',
    ownerOnly: true,
  },
  {
    key: PageKey.SETTINGS,
    label: 'Settings',
    href: '/admin/settings',
    group: 'ADMIN',
    ownerOnly: true,
  },
  { key: PageKey.POS, label: 'Staff Tablet & POS', href: '/staff', group: 'OPERATIONS' },
  { key: PageKey.KDS, label: 'Kitchen Display (KDS)', href: '/kds', group: 'OPERATIONS' },
];

export const DEFAULT_PAGES_BY_ROLE: Record<string, readonly PageKey[]> = {
  [Role.OWNER]: ALL_PAGE_KEYS,
  [Role.MANAGER]: [
    PageKey.DASHBOARD,
    PageKey.MENU,
    PageKey.INVENTORY,
    PageKey.TABLES,
    PageKey.REPORTS,
    PageKey.HISTORY,
    PageKey.AUDIT,
    PageKey.POS,
    PageKey.KDS,
  ],
  [Role.WAITER_CASHIER]: [PageKey.POS],
  [Role.KITCHEN]: [PageKey.KDS],
  [Role.RIDER]: [],
  [Role.REGIONAL_MANAGER]: [
    PageKey.DASHBOARD,
    PageKey.REPORTS,
    PageKey.HISTORY,
    PageKey.AUDIT,
  ],
  [Role.HQ_SPECIALIST]: [PageKey.DASHBOARD, PageKey.REPORTS],
};

/**
 * Resolves effective allowed pages for a staff member.
 * - OWNER always receives ALL_PAGE_KEYS (anti-lockout).
 * - Non-OWNER receives custom valid pages (if stored) or role defaults,
 *   with OWNER_ONLY_PAGES always stripped.
 */
export function resolveAllowedPages(
  role: string,
  customPages: unknown
): PageKey[] {
  if (role === Role.OWNER) {
    return [...ALL_PAGE_KEYS];
  }

  const defaults = DEFAULT_PAGES_BY_ROLE[role] ?? [];
  if (!Array.isArray(customPages)) {
    return defaults.filter((p) => !OWNER_ONLY_SET.has(p));
  }

  const seen = new Set<PageKey>();
  const resolved: PageKey[] = [];
  for (const raw of customPages) {
    if (
      typeof raw === 'string' &&
      ALL_PAGE_SET.has(raw) &&
      !OWNER_ONLY_SET.has(raw)
    ) {
      const key = raw as PageKey;
      if (!seen.has(key)) {
        seen.add(key);
        resolved.push(key);
      }
    }
  }

  return resolved;
}

/**
 * Strips OWNER_ONLY_PAGES and deduplicates before storing in DB for non-OWNER staff.
 */
export function sanitizeAssignablePages(pages: readonly PageKey[]): PageKey[] {
  const seen = new Set<PageKey>();
  const clean: PageKey[] = [];
  for (const key of pages) {
    if (ALL_PAGE_SET.has(key) && !OWNER_ONLY_SET.has(key) && !seen.has(key)) {
      seen.add(key);
      clean.push(key);
    }
  }
  return clean;
}

const ROUTE_PRIORITY: ReadonlyArray<{ key: PageKey; href: string }> = [
  { key: PageKey.DASHBOARD, href: '/admin' },
  { key: PageKey.MENU, href: '/admin/menu' },
  { key: PageKey.INVENTORY, href: '/admin/inventory' },
  { key: PageKey.TABLES, href: '/admin/tables' },
  { key: PageKey.REPORTS, href: '/admin/reports' },
  { key: PageKey.HISTORY, href: '/admin/history' },
  { key: PageKey.AUDIT, href: '/admin/audit' },
  { key: PageKey.ATTENDANCE, href: '/admin/attendance' },
  { key: PageKey.STAFF, href: '/admin/staff' },
  { key: PageKey.SETTINGS, href: '/admin/settings' },
  { key: PageKey.POS, href: '/staff' },
  { key: PageKey.KDS, href: '/kds' },
];

export function getHomeRouteForPages(allowedPages: readonly PageKey[]): string {
  const allowed = new Set<string>(allowedPages);
  for (const entry of ROUTE_PRIORITY) {
    if (allowed.has(entry.key)) return entry.href;
  }
  return '/admin/login';
}

export function getRequiredPageForPath(pathname: string): PageKey | null {
  if (pathname === '/admin' || pathname === '/admin/' || pathname.startsWith('/admin/dashboard')) {
    return PageKey.DASHBOARD;
  }
  if (pathname.startsWith('/admin/menu')) return PageKey.MENU;
  if (pathname.startsWith('/admin/inventory')) return PageKey.INVENTORY;
  if (pathname.startsWith('/admin/tables')) return PageKey.TABLES;
  if (pathname.startsWith('/admin/staff')) return PageKey.STAFF;
  if (pathname.startsWith('/admin/attendance')) return PageKey.ATTENDANCE;
  if (pathname.startsWith('/admin/reports')) return PageKey.REPORTS;
  if (pathname.startsWith('/admin/history')) return PageKey.HISTORY;
  if (pathname.startsWith('/admin/audit')) return PageKey.AUDIT;
  if (pathname.startsWith('/admin/settings')) return PageKey.SETTINGS;
  if (pathname.startsWith('/staff')) return PageKey.POS;
  if (pathname.startsWith('/kds')) return PageKey.KDS;
  return null;
}

export function canAccessPath(
  pathname: string,
  allowedPages: readonly PageKey[]
): boolean {
  const required = getRequiredPageForPath(pathname);
  if (!required) return true;
  return allowedPages.includes(required);
}
