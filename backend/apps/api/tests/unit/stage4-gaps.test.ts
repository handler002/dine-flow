import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  OrderItemKitchenStatus,
  OrderStatus,
  Role,
  TableSessionStatus,
} from '@prisma/client';

describe('Stage 4 Gaps: Session Tax Breakdown, Refunds & Credit Notes, and Audit Reports', () => {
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

  it('returns itemized tax_breakdown on GET /api/v1/sessions/:id', async () => {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'staff-1',
      restaurant_id: 'rest-1',
      full_name: 'Cashier',
      role: Role.WAITER_CASHIER,
      is_active: true,
    } as never);

    vi.spyOn(prisma.tableSession, 'findUnique').mockResolvedValue({
      id: 'sess-tax-1',
      restaurant_id: 'rest-1',
      session_label: 'Main Tab',
      status: TableSessionStatus.OPEN,
      join_code_plain: '4829',
      opened_at: new Date(),
      closed_at: null,
      subtotal_minor: 20000,
      discount_minor: 0,
      discount_type: 'NONE',
      discount_reason: null,
      tax_total_minor: 1000,
      final_total_minor: 21000,
      paid_total_minor: 0,
      restaurant: {
        id: 'rest-1',
        name: 'DevCafe',
        logo_url: null,
        currency_code: 'INR',
        tax_inclusive_pricing: false,
        tax_slabs: [
          {
            id: 'slab-5',
            name: 'GST 5%',
            total_rate_bps: 500,
            components: [
              { component_name: 'CGST', rate_bps: 250 },
              { component_name: 'SGST', rate_bps: 250 },
            ],
          },
        ],
      },
      tables: [
        {
          table: {
            id: 'tbl-5',
            table_name: 'Table 5',
            floor_zone: { id: 'fl-1', name: 'Main Hall' },
          },
        },
      ],
      participants: [],
      orders: [
        {
          id: 'ord-1',
          status: OrderStatus.COOKING,
          items: [
            {
              id: 'oi-1',
              tax_slab_name_snapshot: 'GST 5%',
              tax_rate_bps_snapshot: 500,
              line_total_minor: 20000,
              kitchen_status: OrderItemKitchenStatus.COOKING,
              modifiers: [],
            },
          ],
        },
      ],
      service_requests: [],
      invoices: [],
    } as never);

    const bearer = tokens.signStaffPortalToken({
      staffId: 'staff-1',
      restaurantId: 'rest-1',
      role: Role.WAITER_CASHIER,
    });

    const res = await request(app)
      .get('/api/v1/sessions/sess-tax-1')
      .set('Authorization', `Bearer ${bearer}`);

    expect(res.status).toBe(200);
    expect(res.body.session.tax_breakdown).toEqual([
      { name: 'CGST 2.5%', rateBps: 250, amountMinor: 500 },
      { name: 'SGST 2.5%', rateBps: 250, amountMinor: 500 },
    ]);
  });

  it('issues Credit Note via POST /api/v1/billing/invoices/:id/refund with Manager Override and validates max refundable', async () => {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'mgr-1',
      restaurant_id: 'rest-1',
      full_name: 'Owner',
      role: Role.OWNER,
      is_active: true,
    } as never);

    const staffToken = tokens.signStaffPortalToken({
      staffId: 'mgr-1',
      restaurantId: 'rest-1',
      role: Role.OWNER,
    });
    const overrideToken = tokens.signManagerOverrideToken({
      managerId: 'mgr-1',
      restaurantId: 'rest-1',
      role: Role.OWNER,
    });

    const creditNoteCreateSpy = vi.fn().mockResolvedValue({
      id: 'cn-1',
      credit_note_number: 'CN-2026-0001',
      refund_amount_minor: 10500,
    });
    const auditCreateSpy = vi.fn().mockResolvedValue({ id: 'aud-ref-1' });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: unknown) => {
      const fakeTx = {
        invoice: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'inv-1',
            restaurant_id: 'rest-1',
            subtotal_minor: 20000,
            grand_total_minor: 21000,
            restaurant: { fy_start_month: 4 },
            credit_notes: [],
          }),
        },
        invoiceSequence: {
          upsert: vi.fn().mockResolvedValue({ last_number: 0 }),
          update: vi.fn().mockResolvedValue({ last_number: 1 }),
        },
        $queryRaw: vi.fn().mockResolvedValue([{ last_number: 0 }]),
        creditNote: { create: creditNoteCreateSpy },
        auditLog: { create: auditCreateSpy },
      };
      return (cb as (tx: typeof fakeTx) => Promise<unknown>)(fakeTx);
    });

    const res = await request(app)
      .post('/api/v1/billing/invoices/inv-1/refund')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('X-Override-Token', overrideToken)
      .send({
        refund_amount_minor: 10500,
        refund_method: 'CASH',
        reason: 'Overcharged dessert',
      });

    expect(res.status).toBe(201);
    expect(res.body.credit_note.credit_note_number).toBe('CN-2026-0001');
    expect(creditNoteCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          refund_amount_minor: 10500,
          tax_reversed_minor: 500,
          refund_method: 'CASH',
        }),
      })
    );
    expect(auditCreateSpy).toHaveBeenCalled();

    // Reject refund exceeding remaining refundable balance
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: unknown) => {
      const fakeTx = {
        invoice: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'inv-1',
            restaurant_id: 'rest-1',
            subtotal_minor: 20000,
            grand_total_minor: 21000,
            restaurant: { fy_start_month: 4 },
            credit_notes: [{ refund_amount_minor: 15000 }],
          }),
        },
      };
      return (cb as (tx: typeof fakeTx) => Promise<unknown>)(fakeTx);
    });

    const overRes = await request(app)
      .post('/api/v1/billing/invoices/inv-1/refund')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('X-Override-Token', overrideToken)
      .send({
        refund_amount_minor: 7000,
        refund_method: 'CASH',
        reason: 'Duplicate refund test',
      });

    expect(overRes.status).toBe(400);
  });

  it('includes restaurant timezone on GET /api/v1/reports/audit-voids', async () => {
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
    vi.spyOn(prisma.auditLog, 'findMany').mockResolvedValue([] as never);

    const token = tokens.signStaffPortalToken({
      staffId: 'mgr-1',
      restaurantId: 'rest-1',
      role: Role.OWNER,
    });

    const res = await request(app)
      .get('/api/v1/reports/audit-voids')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.timezone).toBe('Asia/Kolkata');
  });
});
