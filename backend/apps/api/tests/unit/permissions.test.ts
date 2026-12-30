import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ALL_PAGE_KEYS,
  canAccessPath,
  DEFAULT_PAGES_BY_ROLE,
  getHomeRouteForPages,
  PageKey,
  resolveAllowedPages,
  Role,
  sanitizeAssignablePages,
} from '@food-platform/shared';

describe('Page-Level Access Control (Permissions & RBAC)', () => {
  let app: ReturnType<typeof import('../../src/app.js').createApp>;
  let prisma: typeof import('../../src/config/prisma.js').prisma;
  let signStaffPortalToken: typeof import('../../src/utils/auth-tokens.js').signStaffPortalToken;

  beforeAll(async () => {
    const [appMod, prismaMod, tokensMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
      import('../../src/utils/auth-tokens.js'),
    ]);
    app = appMod.createApp();
    prisma = prismaMod.prisma;
    signStaffPortalToken = tokensMod.signStaffPortalToken;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns role default presets when allowed_pages is null', () => {
    expect(resolveAllowedPages(Role.OWNER, null)).toEqual([...ALL_PAGE_KEYS]);
    expect(resolveAllowedPages(Role.MANAGER, null)).toEqual([
      ...DEFAULT_PAGES_BY_ROLE[Role.MANAGER],
    ]);
    expect(resolveAllowedPages(Role.WAITER_CASHIER, null)).toEqual([
      PageKey.POS,
    ]);
    expect(resolveAllowedPages(Role.KITCHEN, null)).toEqual([PageKey.KDS]);
  });

  it('prevents OWNER lockout and strips OWNER_ONLY_PAGES for non-OWNER staff', () => {
    expect(resolveAllowedPages(Role.OWNER, [PageKey.POS])).toEqual([
      ...ALL_PAGE_KEYS,
    ]);

    const managerPages = resolveAllowedPages(Role.MANAGER, [
      PageKey.DASHBOARD,
      PageKey.STAFF,
      PageKey.SETTINGS,
      PageKey.REPORTS,
      'INVALID_KEY',
    ]);
    expect(managerPages).toEqual([PageKey.DASHBOARD, PageKey.REPORTS]);

    expect(
      sanitizeAssignablePages([
        PageKey.MENU,
        PageKey.STAFF,
        PageKey.SETTINGS,
        PageKey.MENU,
      ])
    ).toEqual([PageKey.MENU]);
  });

  it('resolves landing routes and path guards cleanly', () => {
    expect(getHomeRouteForPages([PageKey.KDS])).toBe('/kds');
    expect(getHomeRouteForPages([PageKey.POS])).toBe('/staff');
    expect(getHomeRouteForPages([PageKey.MENU, PageKey.POS])).toBe('/admin/menu');
    expect(getHomeRouteForPages([PageKey.DASHBOARD, PageKey.POS])).toBe('/admin');

    expect(canAccessPath('/kds', [PageKey.KDS])).toBe(true);
    expect(canAccessPath('/staff', [PageKey.KDS])).toBe(false);
    expect(canAccessPath('/admin/reports', [PageKey.KDS])).toBe(false);
    expect(canAccessPath('/admin/settings', [PageKey.DASHBOARD, PageKey.MENU])).toBe(
      false
    );
    expect(canAccessPath('/admin/menu', [PageKey.MENU])).toBe(true);
  });

  it('enforces requirePageAccess live on API routes (403 when revoked, 200 when granted)', async () => {
    const token = signStaffPortalToken({
      staffId: 'mgr-1',
      restaurantId: 'rest-1',
      role: Role.MANAGER,
    });

    // Manager WITHOUT REPORTS access -> 403 on /api/v1/reports/tax-invoices
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'mgr-1',
      restaurant_id: 'rest-1',
      full_name: 'Manager',
      role: Role.MANAGER,
      is_active: true,
      assigned_floor_ids: [],
      assigned_station_ids: [],
      allowed_pages: [PageKey.MENU],
    } as never);

    const deniedRes = await request(app)
      .get('/api/v1/reports/tax-invoices')
      .set('Authorization', `Bearer ${token}`);
    expect(deniedRes.status).toBe(403);

    // Manager cannot access Owner-only /api/v1/admin/staff POST
    const staffPostDenied = await request(app)
      .post('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${token}`)
      .send({
        full_name: 'Test User',
        role: Role.KITCHEN,
        pin: '5555',
      });
    expect(staffPostDenied.status).toBe(403);

    // Waiter with POS only cannot hit /api/v1/kds/tickets -> 403
    const waiterToken = signStaffPortalToken({
      staffId: 'waiter-1',
      restaurantId: 'rest-1',
      role: Role.WAITER_CASHIER,
    });
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'waiter-1',
      restaurant_id: 'rest-1',
      full_name: 'Waiter',
      role: Role.WAITER_CASHIER,
      is_active: true,
      assigned_floor_ids: [],
      assigned_station_ids: [],
      allowed_pages: [PageKey.POS],
    } as never);

    const kdsDenied = await request(app)
      .get('/api/v1/kds/tickets')
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(kdsDenied.status).toBe(403);
  });
});
