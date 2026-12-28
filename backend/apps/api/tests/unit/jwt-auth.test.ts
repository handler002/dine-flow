import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Role } from '@food-platform/shared';

describe('JWT Authorization & RBAC Middleware Verification', () => {
  let app: ReturnType<typeof import('../../src/app.js').createApp>;
  let prisma: typeof import('../../src/config/prisma.js').prisma;
  let env: typeof import('../../src/config/env.js').env;
  let tokens: typeof import('../../src/utils/auth-tokens.js');

  beforeAll(async () => {
    const [appMod, prismaMod, envMod, tokensMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
      import('../../src/config/env.js'),
      import('../../src/utils/auth-tokens.js'),
    ]);
    app = appMod.createApp();
    prisma = prismaMod.prisma;
    env = envMod.env;
    tokens = tokensMod;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects missing, malformed, wrong-secret, expired, and alg=none JWTs with 401', async () => {
    const noToken = await request(app).get('/api/v1/auth/me');
    expect(noToken.status).toBe(401);

    const wrongSecret = jwt.sign(
      {
        sub: 'staff_1',
        restaurant_id: 'rest_1',
        role: Role.OWNER,
        token_kind: 'STAFF_PORTAL',
      },
      'wrong-secret-key-at-least-16-chars',
      { expiresIn: '1h' }
    );
    const wrongRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${wrongSecret}`);
    expect(wrongRes.status).toBe(401);

    const expired = jwt.sign(
      {
        sub: 'staff_1',
        restaurant_id: 'rest_1',
        role: Role.OWNER,
        token_kind: 'STAFF_PORTAL',
      },
      env.JWT_SECRET,
      { expiresIn: '-10s' }
    );
    const expRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expired}`);
    expect(expRes.status).toBe(401);

    const algNone =
      'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJzdGFmZl8xIiwicm9sZSI6Ik9XTkVSIiwidG9rZW5fa2luZCI6IlNUQUZGX1BPUlRBTCJ9.';
    const noneRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${algNone}`);
    expect(noneRes.status).toBe(401);
  });

  it('blocks GUEST_SESSION and MANAGER_OVERRIDE tokens from being used as Bearer staff auth', async () => {
    const guestJwt = tokens.signGuestSessionToken({
      deviceToken: 'guest_dev_1',
      restaurantId: 'rest_1',
      tableSessionId: 'sess_1',
    });
    const guestOnAdmin = await request(app)
      .get('/api/v1/admin/inventory/summary')
      .set('Authorization', `Bearer ${guestJwt}`);
    expect(guestOnAdmin.status).toBe(401);

    const overrideJwt = tokens.signManagerOverrideToken({
      managerId: 'mgr_1',
      restaurantId: 'rest_1',
      role: Role.OWNER,
    });
    const overrideOnAdmin = await request(app)
      .get('/api/v1/admin/inventory/summary')
      .set('Authorization', `Bearer ${overrideJwt}`);
    expect(overrideOnAdmin.status).toBe(401);
  });

  it('enforces RBAC roles (KITCHEN/WAITER blocked from Admin) and immediate revocation for inactive staff', async () => {
    vi.spyOn(prisma.registeredDevice, 'findUnique').mockResolvedValue({
      is_active: true,
      restaurant_id: 'rest_1',
    } as never);

    vi.spyOn(prisma.staffUser, 'findUnique')
      .mockResolvedValueOnce({
        id: 'waiter_1',
        restaurant_id: 'rest_1',
        role: 'WAITER_CASHIER',
        full_name: 'Waiter One',
        assigned_station_ids: null,
        assigned_floor_ids: null,
        is_active: true,
      } as never)
      .mockResolvedValueOnce({
        id: 'kitchen_1',
        restaurant_id: 'rest_1',
        role: 'KITCHEN',
        full_name: 'Chef One',
        assigned_station_ids: null,
        assigned_floor_ids: null,
        is_active: true,
      } as never)
      .mockResolvedValueOnce({
        id: 'owner_disabled',
        restaurant_id: 'rest_1',
        role: 'OWNER',
        full_name: 'Disabled Owner',
        assigned_station_ids: null,
        assigned_floor_ids: null,
        is_active: false,
      } as never);

    const waiterJwt = tokens.signStaffPinSessionToken({
      staffId: 'waiter_1',
      restaurantId: 'rest_1',
      role: Role.WAITER_CASHIER,
      deviceId: 'dev_1',
    });
    const waiterOnAdmin = await request(app)
      .get('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${waiterJwt}`);
    expect(waiterOnAdmin.status).toBe(403);

    const kitchenJwt = tokens.signStaffPinSessionToken({
      staffId: 'kitchen_1',
      restaurantId: 'rest_1',
      role: Role.KITCHEN,
      deviceId: 'dev_2',
    });
    const kitchenOnFloor = await request(app)
      .get('/api/v1/staff/floor-overview')
      .set('Authorization', `Bearer ${kitchenJwt}`);
    expect(kitchenOnFloor.status).toBe(403);

    const disabledOwnerJwt = tokens.signStaffPortalToken({
      staffId: 'owner_disabled',
      restaurantId: 'rest_1',
      role: Role.OWNER,
    });
    const disabledRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${disabledOwnerJwt}`);
    expect(disabledRes.status).toBe(401);
  });

  it('rejects cross-restaurant MANAGER_OVERRIDE tokens with 403', async () => {
    vi.spyOn(prisma.registeredDevice, 'findUnique').mockResolvedValueOnce({
      is_active: true,
      restaurant_id: 'rest_A',
    } as never);

    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValueOnce({
      id: 'waiter_1',
      restaurant_id: 'rest_A',
      role: 'WAITER_CASHIER',
      full_name: 'Waiter A',
      assigned_station_ids: null,
      assigned_floor_ids: null,
      is_active: true,
    } as never);

    const waiterA = tokens.signStaffPinSessionToken({
      staffId: 'waiter_1',
      restaurantId: 'rest_A',
      role: Role.WAITER_CASHIER,
      deviceId: 'dev_a',
    });
    const foreignManagerOverride = tokens.signManagerOverrideToken({
      managerId: 'mgr_B',
      restaurantId: 'rest_B',
      role: Role.OWNER,
    });

    const res = await request(app)
      .post('/api/v1/billing/invoices/inv_1/refund')
      .set('Authorization', `Bearer ${waiterA}`)
      .set('X-Override-Token', foreignManagerOverride)
      .send({ amount_minor: 100, method: 'CASH', reason_code: 'OTHER' });

    expect(res.status).toBe(403);
    expect(res.body?.error?.code).toBe('MANAGER_PIN_REQUIRED');
  });

  it('rejects active staff STAFF_PIN_SESSION immediately once its terminal device is deactivated', async () => {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValueOnce({
      id: 'waiter_1',
      restaurant_id: 'rest_1',
      role: 'WAITER_CASHIER',
      full_name: 'Waiter One',
      assigned_station_ids: null,
      assigned_floor_ids: null,
      is_active: true,
    } as never);

    vi.spyOn(prisma.registeredDevice, 'findUnique').mockResolvedValueOnce({
      is_active: false,
      restaurant_id: 'rest_1',
    } as never);

    const revokedDevicePinJwt = tokens.signStaffPinSessionToken({
      staffId: 'waiter_1',
      restaurantId: 'rest_1',
      role: Role.WAITER_CASHIER,
      deviceId: 'dev_revoked',
    });

    const res = await request(app)
      .get('/api/v1/staff/floor-overview')
      .set('Authorization', `Bearer ${revokedDevicePinJwt}`);

    expect(res.status).toBe(401);
  });
});
