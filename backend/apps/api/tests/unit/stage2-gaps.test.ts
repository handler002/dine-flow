import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { evaluateStoreAvailability } from '../../src/utils/store-status.js';
import { realtimeBus } from '../../src/utils/realtime.js';

describe('Stage 2 Gaps: Next-Open Label & Stale Table Claim', () => {
  let app: ReturnType<typeof import('../../src/app.js').createApp>;
  let prisma: typeof import('../../src/config/prisma.js').prisma;

  beforeAll(async () => {
    const [appMod, prismaMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
    ]);
    app = appMod.createApp();
    prisma = prismaMod.prisma;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes human-readable next_open_label when closed in store timezone', () => {
    // 2026-12-29 is Tuesday (day_of_week = 2). 04:00Z = 09:30 AM IST.
    const morningIst = new Date('2026-12-29T04:00:00Z');
    const availabilityToday = evaluateStoreAvailability(
      {
        timezone: 'Asia/Kolkata',
        is_paused: false,
        pause_message: null,
        pause_until: null,
      },
      [
        {
          day_of_week: 2,
          open_time_minutes: 11 * 60,
          close_time_minutes: 23 * 60,
          is_closed: false,
        },
        {
          day_of_week: 3,
          open_time_minutes: 10 * 60,
          close_time_minutes: 22 * 60,
          is_closed: false,
        },
      ],
      morningIst
    );

    expect(availabilityToday.is_open_now).toBe(false);
    expect(availabilityToday.next_open_label).toBe('Opens today at 11:00 AM');

    // Late night: 18:10Z = 23:40 IST (after Tuesday close), should look ahead to Wednesday (tomorrow)
    const lateNightIst = new Date('2026-12-29T18:10:00Z');
    const availabilityTomorrow = evaluateStoreAvailability(
      {
        timezone: 'Asia/Kolkata',
        is_paused: false,
        pause_message: null,
        pause_until: null,
      },
      [
        {
          day_of_week: 2,
          open_time_minutes: 11 * 60,
          close_time_minutes: 23 * 60,
          is_closed: false,
        },
        {
          day_of_week: 3,
          open_time_minutes: 10 * 60 + 30,
          close_time_minutes: 22 * 60,
          is_closed: false,
        },
      ],
      lateNightIst
    );

    expect(availabilityTomorrow.is_open_now).toBe(false);
    expect(availabilityTomorrow.next_open_label).toBe(
      'Opens tomorrow at 10:30 AM'
    );
  });

  it('creates a staff service alert on POST /api/v1/public/table/:qr_token/stale-claim and deduplicates recent repeats', async () => {
    const staleOpenedAt = new Date(Date.now() - 60 * 60 * 1000);
    vi.spyOn(prisma.restaurantTable, 'findFirst').mockResolvedValue({
      id: 'tbl-5',
      qr_token: 'tok-5',
      is_active: true,
      session_links: [
        {
          table_session: {
            id: 'sess-stale',
            restaurant_id: 'rest-1',
            primary_table_id: 'tbl-5',
            status: 'OPEN',
            opened_at: staleOpenedAt,
          },
        },
      ],
    } as never);

    vi.spyOn(prisma.serviceRequest, 'findFirst')
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ id: 'sr-1' } as never);

    const createSpy = vi
      .spyOn(prisma.serviceRequest, 'create')
      .mockResolvedValue({ id: 'sr-1' } as never);
    const publishSpy = vi.spyOn(realtimeBus, 'publish');

    const firstRes = await request(app).post(
      '/api/v1/public/table/tok-5/stale-claim'
    );
    expect(firstRes.status).toBe(200);
    expect(firstRes.body.notified).toBe(true);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledWith(
      'table:service_alert',
      expect.objectContaining({
        restaurantId: 'rest-1',
        tableSessionId: 'sess-stale',
        requestId: 'sr-1',
      })
    );

    const secondRes = await request(app).post(
      '/api/v1/public/table/tok-5/stale-claim'
    );
    expect(secondRes.status).toBe(200);
    expect(secondRes.body.notified).toBe(true);
    expect(createSpy).toHaveBeenCalledTimes(1);
  });
});
