import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Role } from '@food-platform/shared';

describe('Customer Feedback Report API & Aggregation', () => {
  let app: ReturnType<typeof import('../../src/app.js').createApp>;
  let prisma: typeof import('../../src/config/prisma.js').prisma;
  let getFeedbackReport: typeof import('../../src/modules/reports/reports.service.js').getFeedbackReport;
  let signStaffPortalToken: typeof import('../../src/utils/auth-tokens.js').signStaffPortalToken;

  beforeAll(async () => {
    const [appMod, prismaMod, reportsMod, tokensMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/prisma.js'),
      import('../../src/modules/reports/reports.service.js'),
      import('../../src/utils/auth-tokens.js'),
    ]);
    app = appMod.createApp();
    prisma = prismaMod.prisma;
    getFeedbackReport = reportsMod.getFeedbackReport;
    signStaffPortalToken = tokensMod.signStaffPortalToken;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes average stars, distribution, and source labels cleanly', async () => {
    vi.spyOn(prisma.restaurant, 'findUniqueOrThrow').mockResolvedValue({
      timezone: 'Asia/Kolkata',
      currency_code: 'INR',
    } as never);

    vi.spyOn(prisma.mealRating, 'findMany').mockResolvedValue([
      {
        id: 'r1',
        restaurant_id: 'rest-1',
        invoice_id: 'inv-1',
        stars: 5,
        comment: 'Loved the paneer tikka!',
        created_at: new Date('2026-12-29T08:00:00.000Z'),
        invoice: {
          id: 'inv-1',
          invoice_number: 'INV-2026-0001',
          grand_total_minor: 52500,
          customer_contact_for_receipt: 'guest@example.com',
          issued_at: new Date('2026-12-29T07:55:00.000Z'),
          table_session: {
            primary_table: { table_name: 'Table 1' },
            tables: [{ table: { table_name: 'Table 1' } }],
          },
          takeaway_order: null,
        },
      },
      {
        id: 'r2',
        restaurant_id: 'rest-1',
        invoice_id: 'inv-2',
        stars: 4,
        comment: null,
        created_at: new Date('2026-12-29T09:00:00.000Z'),
        invoice: {
          id: 'inv-2',
          invoice_number: 'INV-2026-0002',
          grand_total_minor: 21000,
          customer_contact_for_receipt: null,
          issued_at: new Date('2026-12-29T08:55:00.000Z'),
          table_session: null,
          takeaway_order: {
            pickup_token: '#T-101',
            customer_name: 'Aarav',
          },
        },
      },
    ] as never);

    const report = await getFeedbackReport('rest-1', '2026-12-29', '2026-12-29');

    expect(report.summary.total_ratings).toBe(2);
    expect(report.summary.average_stars).toBe(4.5);
    expect(report.summary.distribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 });
    expect(report.ratings[0].source_label).toBe('Table 1');
    expect(report.ratings[1].source_label).toBe('Takeaway #T-101');
  });

  it('returns zeroed summary when no ratings exist', async () => {
    vi.spyOn(prisma.restaurant, 'findUniqueOrThrow').mockResolvedValue({
      timezone: 'Asia/Kolkata',
      currency_code: 'INR',
    } as never);
    vi.spyOn(prisma.mealRating, 'findMany').mockResolvedValue([] as never);

    const report = await getFeedbackReport('rest-1', '2026-12-29', '2026-12-29');

    expect(report.summary.total_ratings).toBe(0);
    expect(report.summary.average_stars).toBe(0);
    expect(report.ratings).toEqual([]);
  });

  it('blocks unauthenticated requests and exports CSV for managers', async () => {
    const unauthRes = await request(app).get('/api/v1/reports/feedback');
    expect(unauthRes.status).toBe(401);

    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'owner-1',
      restaurant_id: 'rest-1',
      full_name: 'Owner',
      role: Role.OWNER,
      is_active: true,
      assigned_floor_ids: [],
      assigned_station_ids: [],
    } as never);

    vi.spyOn(prisma.restaurant, 'findUniqueOrThrow').mockResolvedValue({
      timezone: 'Asia/Kolkata',
      currency_code: 'INR',
    } as never);

    vi.spyOn(prisma.mealRating, 'findMany').mockResolvedValue([
      {
        id: 'r1',
        restaurant_id: 'rest-1',
        invoice_id: 'inv-1',
        stars: 5,
        comment: 'Great service, quick food!',
        created_at: new Date('2026-12-29T08:00:00.000Z'),
        invoice: {
          id: 'inv-1',
          invoice_number: 'INV-2026-0001',
          grand_total_minor: 52500,
          customer_contact_for_receipt: 'guest@example.com',
          issued_at: new Date('2026-12-29T07:55:00.000Z'),
          table_session: {
            primary_table: { table_name: 'Table 1' },
            tables: [{ table: { table_name: 'Table 1' } }],
          },
          takeaway_order: null,
        },
      },
    ] as never);

    const token = signStaffPortalToken({
      staffId: 'owner-1',
      restaurantId: 'rest-1',
      role: Role.OWNER,
    });

    const csvRes = await request(app)
      .get('/api/v1/reports/feedback?from=2026-12-29&to=2026-12-29&format=csv')
      .set('Authorization', `Bearer ${token}`);

    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Invoice Number');
    expect(csvRes.text).toContain('INV-2026-0001');
    expect(csvRes.text).toContain('"Great service, quick food!"');
  });
});
