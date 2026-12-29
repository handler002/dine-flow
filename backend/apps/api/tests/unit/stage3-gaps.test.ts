import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OrderItemKitchenStatus, OrderStatus, Role } from '@prisma/client';
import { realtimeBus } from '../../src/utils/realtime.js';

describe('Stage 3 Gaps: Partial Out-of-Stock Rejection & Approval', () => {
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

  function mockWaiterStaff() {
    vi.spyOn(prisma.staffUser, 'findUnique').mockResolvedValue({
      id: 'staff-waiter-1',
      restaurant_id: 'rest-1',
      full_name: 'Waiter One',
      role: Role.WAITER_CASHIER,
      is_active: true,
    } as never);
    return tokens.signStaffPortalToken({
      staffId: 'staff-waiter-1',
      restaurantId: 'rest-1',
      role: Role.WAITER_CASHIER,
    });
  }

  it('drops one out-of-stock item from WAITING_CONFIRMATION order and recomputes totals', async () => {
    const bearer = mockWaiterStaff();

    const itemUpdateSpy = vi.fn().mockResolvedValue({ id: 'oi-2' });
    const orderUpdateSpy = vi.fn().mockResolvedValue({
      id: 'ord-1',
      table_session_id: 'sess-1',
      subtotal_minor: 20000,
      tax_total_minor: 1000,
      grand_total_minor: 21000,
      items: [
        {
          id: 'oi-1',
          menu_item_id: 'm-1',
          item_name_snapshot: 'Paneer Burger',
          line_total_minor: 20000,
          kitchen_status: OrderItemKitchenStatus.QUEUED,
          modifiers: [],
        },
      ],
    });
    const auditCreateSpy = vi.fn().mockResolvedValue({ id: 'aud-1' });
    const sessionUpdateSpy = vi.fn().mockResolvedValue({
      id: 'sess-1',
      subtotal_minor: 20000,
      discount_minor: 0,
      tax_total_minor: 1000,
      final_total_minor: 21000,
    });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: unknown) => {
      const fakeTx = {
        order: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ord-1',
            restaurant_id: 'rest-1',
            table_session_id: 'sess-1',
            status: OrderStatus.WAITING_CONFIRMATION,
            items: [
              {
                id: 'oi-1',
                menu_item_id: 'm-1',
                item_name_snapshot: 'Paneer Burger',
                tax_slab_name_snapshot: 'GST 5%',
                tax_rate_bps_snapshot: 500,
                line_total_minor: 20000,
                kitchen_status: OrderItemKitchenStatus.QUEUED,
              },
              {
                id: 'oi-2',
                menu_item_id: 'm-2',
                item_name_snapshot: 'Coke Can',
                tax_slab_name_snapshot: 'GST 5%',
                tax_rate_bps_snapshot: 500,
                line_total_minor: 6000,
                kitchen_status: OrderItemKitchenStatus.QUEUED,
              },
            ],
            restaurant: {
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
          }),
          update: orderUpdateSpy,
        },
        orderItem: { update: itemUpdateSpy },
        auditLog: { create: auditCreateSpy },
        tableSession: {
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: 'sess-1',
            discount_minor: 0,
            restaurant: {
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
            orders: [
              {
                items: [
                  {
                    id: 'oi-1',
                    tax_slab_name_snapshot: 'GST 5%',
                    tax_rate_bps_snapshot: 500,
                    line_total_minor: 20000,
                    kitchen_status: OrderItemKitchenStatus.QUEUED,
                  },
                ],
              },
            ],
          }),
          update: sessionUpdateSpy,
        },
      };
      return (cb as (tx: typeof fakeTx) => Promise<unknown>)(fakeTx);
    });

    const publishSpy = vi.spyOn(realtimeBus, 'publish');

    const res = await request(app)
      .post('/api/v1/staff/orders/ord-1/items/oi-2/remove-unavailable')
      .set('Authorization', `Bearer ${bearer}`)
      .send({ reason: 'Ran out of Coke' });

    expect(res.status).toBe(200);
    expect(itemUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'oi-2' },
        data: expect.objectContaining({
          kitchen_status: OrderItemKitchenStatus.VOIDED,
          void_reason: 'Ran out of Coke',
        }),
      })
    );
    expect(orderUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal_minor: 20000,
          tax_total_minor: 1000,
          grand_total_minor: 21000,
        }),
      })
    );
    expect(auditCreateSpy).toHaveBeenCalled();
    expect(publishSpy).toHaveBeenCalledWith('session:updated', {
      restaurantId: 'rest-1',
      tableSessionId: 'sess-1',
    });
  });

  it('refuses to drop the last remaining item on a pending approval order', async () => {
    const bearer = mockWaiterStaff();

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: unknown) => {
      const fakeTx = {
        order: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ord-single',
            restaurant_id: 'rest-1',
            status: OrderStatus.WAITING_CONFIRMATION,
            items: [
              {
                id: 'oi-only',
                kitchen_status: OrderItemKitchenStatus.QUEUED,
              },
            ],
            restaurant: { tax_inclusive_pricing: false, tax_slabs: [] },
          }),
        },
      };
      return (cb as (tx: typeof fakeTx) => Promise<unknown>)(fakeTx);
    });

    const res = await request(app)
      .post('/api/v1/staff/orders/ord-single/items/oi-only/remove-unavailable')
      .set('Authorization', `Bearer ${bearer}`)
      .send({});

    expect(res.status).toBe(409);
  });
});
