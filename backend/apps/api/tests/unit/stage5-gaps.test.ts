import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DeviceType, OrderStatus, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';

describe('Stage 5 Gaps: Clock-In Photo, Hourly Heatmap & History Filters', () => {
  let app: ReturnType<typeof import('../../src/app.js').createApp>;
  let prisma: typeof import('../../src/config/prisma.js').prisma;
  let tokens: typeof import('../../src/utils/auth-tokens.js');

  beforeAll(async () => {
    const [appMod, prismaMod, tokensMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
      import('../../src/utils/auth-tokens.js'),
    ]);
    app = appMod.createApp();
    prisma = prismaMod.prisma;
    tokens = tokensMod;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts compressed base64 checkin_photo_url on Counter Tablet clock-in and rejects invalid format', async () => {
    const deviceSecretHash = await bcrypt.hash('dev-secret', 4);
    const pinHash = await bcrypt.hash('1234', 4);

    vi.spyOn(prisma.registeredDevice, 'findUnique').mockResolvedValue({
      id: 'dev-1',
      restaurant_id: 'rest-1',
      device_name: 'Counter Tablet',
      device_type: DeviceType.COUNTER_TABLET,
      device_secret_hash: deviceSecretHash,
      is_active: true,
    } as never);
    vi.spyOn(prisma.registeredDevice, 'update').mockResolvedValue({} as never);

    vi.spyOn(prisma.staffUser, 'findFirst').mockResolvedValue({
      id: 'staff-1',
      restaurant_id: 'rest-1',
      full_name: 'Riya',
      role: Role.WAITER_CASHIER,
      pin_hash: pinHash,
      is_active: true,
      restaurant: { timezone: 'Asia/Kolkata' },
      shifts: [],
    } as never);

    vi.spyOn(prisma.attendanceLog, 'findUnique').mockResolvedValue(null);
    const createSpy = vi
      .spyOn(prisma.attendanceLog, 'create')
      .mockResolvedValue({
        id: 'att-1',
        status: 'PRESENT',
        minutes_late: 0,
        clock_in_at: new Date(),
        checkin_photo_url: 'data:image/jpeg;base64,/9j/4AAQ',
      } as never);

    const resOk = await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('X-Device-Token', 'dev-1.dev-secret')
      .send({
        staff_id: 'staff-1',
        pin: '1234',
        checkin_photo_url: 'data:image/jpeg;base64,/9j/4AAQ',
      });

    expect(resOk.status).toBe(201);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          checkin_photo_url: 'data:image/jpeg;base64,/9j/4AAQ',
        }),
      })
    );

    const resBad = await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('X-Device-Token', 'dev-1.dev-secret')
      .send({
        staff_id: 'staff-1',
        pin: '1234',
        checkin_photo_url: 'not-a-valid-image',
      });

    expect(resBad.status).toBe(400);
  });

  it('computes 24-hour local timezone hourly_heatmap on GET /api/v1/reports/sales', async () => {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'mgr-1',
      restaurant_id: 'rest-1',
      full_name: 'Owner',
      role: Role.OWNER,
      is_active: true,
    } as never);
    vi.spyOn(prisma.restaurant, 'findUniqueOrThrow').mockResolvedValue({
      timezone: 'Asia/Kolkata',
      currency_code: 'INR',
    } as never);

    // 07:30Z = 13:00 IST (hour 13)
    vi.spyOn(prisma.invoice, 'findMany').mockResolvedValue([
      { grand_total_minor: 35000, issued_at: new Date('2026-12-29T07:30:00Z') },
      { grand_total_minor: 15000, issued_at: new Date('2026-12-29T07:45:00Z') },
    ] as never);
    vi.spyOn(prisma.orderItem, 'findMany').mockResolvedValue([] as never);

    const token = tokens.signStaffPortalToken({
      staffId: 'mgr-1',
      restaurantId: 'rest-1',
      role: Role.OWNER,
    });

    const res = await request(app)
      .get('/api/v1/reports/sales?from=2026-12-29&to=2026-12-29')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.hourly_heatmap).toHaveLength(24);
    expect(res.body.hourly_heatmap[13]).toEqual({
      hour: 13,
      label: '13:00',
      invoice_count: 2,
      revenue_minor: 50000,
    });
  });

  it('applies status and discounted_or_voided_only filters on GET /api/v1/reports/history', async () => {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'mgr-1',
      restaurant_id: 'rest-1',
      full_name: 'Owner',
      role: Role.OWNER,
      is_active: true,
    } as never);
    vi.spyOn(prisma.restaurant, 'findUniqueOrThrow').mockResolvedValue({
      timezone: 'Asia/Kolkata',
    } as never);
    const orderSpy = vi
      .spyOn(prisma.order, 'findMany')
      .mockResolvedValue([] as never);

    const token = tokens.signStaffPortalToken({
      staffId: 'mgr-1',
      restaurantId: 'rest-1',
      role: Role.OWNER,
    });

    const res = await request(app)
      .get(
        `/api/v1/reports/history?status=${OrderStatus.SERVED_OR_PICKED_UP}&discounted_or_voided_only=true`
      )
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(orderSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: OrderStatus.SERVED_OR_PICKED_UP,
          OR: expect.any(Array),
        }),
      })
    );
  });
});
