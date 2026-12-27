import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const RUN_INTEGRATION = process.env.RUN_INTEGRATION_TESTS === 'true';

describe.skipIf(!RUN_INTEGRATION)(
  'Layer 2 Raw Material Inventory, FIFO Batches, Recipes, Cancel/Wastage & Auto-86',
  () => {
    let app: ReturnType<typeof import('../../src/app.js').createApp>;
    let prisma: typeof import('../../src/config/prisma.js').prisma;

    let restaurantId = '';
    let ownerToken = '';
    let deviceToken = '';
    let categoryId = '';
    let menuGroupId = '';
    let taxSlabId = '';
    let pizzaItemId = '';
    let cheeseId = '';
    let supplierId = '';
    let tableToken = '';

    beforeAll(async () => {
      const [{ createApp }, { prisma: prismaClient }] = await Promise.all([
        import('../../src/app.js'),
        import('../../src/config/prisma.js'),
      ]);
      app = createApp();
      prisma = prismaClient;

      const stale = await prisma.restaurant.findMany({
        where: { slug: { startsWith: 'qa-layer2-' } },
        select: { id: true },
      });
      for (const x of stale) {
        await prisma.stockMovement.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.inventoryBatch.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.purchaseItem.deleteMany({ where: { purchase: { restaurant_id: x.id } } }).catch(() => undefined);
        await prisma.purchase.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.recipeIngredient.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.rawMaterial.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.supplier.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.creditNote.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.payment.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.invoice.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.order.deleteMany({ where: { restaurant_id: x.id } }).catch(() => undefined);
        await prisma.restaurant.delete({ where: { id: x.id } }).catch(() => undefined);
      }

      const suffix = crypto.randomBytes(4).toString('hex');
      const regRes = await request(app)
        .post('/api/v1/auth/owner/register')
        .send({
          full_name: 'Layer2 QA Owner',
          email: `qa-layer2-${suffix}@example.com`,
          password: 'Password@123',
          restaurant_name: `QA Layer2 ${suffix}`,
          pin: '1111',
        });
      expect(regRes.status).toBe(201);
      ownerToken = regRes.body.access_token;
      restaurantId = regRes.body.restaurant.id;

      await prisma.operatingHour.deleteMany({ where: { restaurant_id: restaurantId } });
      await prisma.operatingHour.createMany({
        data: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          restaurant_id: restaurantId,
          day_of_week: day,
          open_time_minutes: 0,
          close_time_minutes: 1439,
          is_closed: false,
        })),
      });

      const devRes = await request(app)
        .post('/api/v1/auth/device/register')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ device_name: 'L2 Tablet', device_type: 'COUNTER_TABLET' });
      expect(devRes.status).toBe(201);
      deviceToken = devRes.body.device_token;

      const groupRes = await request(app)
        .post('/api/v1/admin/menu/groups')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Kitchen', sort_order: 1 });
      expect(groupRes.status).toBe(201);
      menuGroupId = groupRes.body.group.id;

      const catRes = await request(app)
        .post('/api/v1/admin/menu/categories')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          group_id: menuGroupId,
          name: 'Pizzas',
          sort_order: 1,
        });
      expect(catRes.status).toBe(201);
      categoryId = catRes.body.category.id;

      const itemRes = await request(app)
        .post('/api/v1/admin/menu/items')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          category_id: categoryId,
          name: 'Margherita Pizza',
          base_price_minor: 30000,
          dietary_type: 'VEG',
        });
      pizzaItemId = itemRes.body.item.id;

      const floorRes = await request(app)
        .post('/api/v1/admin/floors')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Main', sort_order: 1 });
      expect(floorRes.status).toBe(201);
      const tableRes = await request(app)
        .post('/api/v1/admin/tables')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          floor_zone_id: floorRes.body.floor.id,
          table_name: 'T1',
          seat_capacity: 4,
        });
      expect(tableRes.status).toBe(201);
      tableToken = tableRes.body.table.qr_token;
    });

    afterAll(async () => {
      if (restaurantId && prisma) {
        await prisma.stockMovement.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.inventoryBatch.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.purchaseItem.deleteMany({ where: { purchase: { restaurant_id: restaurantId } } }).catch(() => undefined);
        await prisma.purchase.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.recipeIngredient.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.rawMaterial.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.supplier.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.creditNote.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.payment.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.invoice.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.order.deleteMany({ where: { restaurant_id: restaurantId } }).catch(() => undefined);
        await prisma.restaurant.delete({ where: { id: restaurantId } }).catch(() => undefined);
      }
    });

    it('tracks unit conversions, unified purchase FIFO batches, order deduction, pre/post-cooking cancellation, COGS & auto-86', async () => {
      // 1. Add Mozzarella Cheese with 0.25 kg (250 g) opening stock @ ₹400/kg, auto-86 enabled
      const matRes = await request(app)
        .post('/api/v1/admin/inventory/raw-materials')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Mozzarella Cheese',
          category_name: 'Dairy',
          base_unit: 'GRAM',
          default_display_unit: 'kg',
          opening_stock_qty: 0.25,
          opening_stock_unit: 'kg',
          opening_unit_cost_minor: 40000,
          opening_expiry_date: '2026-12-28T23:59:59.000Z',
          minimum_threshold_qty: 0.5,
          minimum_threshold_unit: 'kg',
          auto_86_on_zero: true,
        });
      expect(matRes.status).toBe(201);
      cheeseId = matRes.body.material.id;
      expect(matRes.body.material.current_stock_base).toBe(250);

      // 2. Add Supplier & Purchase 0.25 kg (250 g) with later expiry
      const supRes = await request(app)
        .post('/api/v1/admin/inventory/suppliers')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Dairy Fresh Co' });
      expect(supRes.status).toBe(201);
      supplierId = supRes.body.supplier.id;

      const purRes = await request(app)
        .post('/api/v1/admin/inventory/purchases')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplier_id: supplierId,
          invoice_number: 'DF-1001',
          payment_status: 'PARTIAL',
          paid_amount_minor: 5000,
          payment_method: 'UPI',
          items: [
            {
              raw_material_id: cheeseId,
              quantity: 0.25,
              unit: 'kg',
              unit_price_minor: 50000,
              batch_number: 'BATCH-LATER',
              expiry_date: '2027-01-15T23:59:59.000Z',
            },
          ],
        });
      expect(purRes.status).toBe(201);
      expect(purRes.body.purchase.grand_total_minor).toBe(12500);

      const summary1 = await request(app)
        .get('/api/v1/admin/inventory/summary')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(summary1.status).toBe(200);
      expect(summary1.body.payables_minor).toBe(7500);

      // 3. Map Recipe: 1 Margherita Pizza uses 250 g Mozzarella Cheese
      const recRes = await request(app)
        .put(`/api/v1/admin/inventory/recipes/menu-item/${pizzaItemId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          ingredients: [
            { raw_material_id: cheeseId, quantity: 250, unit: 'g' },
          ],
        });
      expect(recRes.status).toBe(200);

      // 4. Guest places Dine-In Round 1 (WAITING_CONFIRMATION) -> Staff approves -> deducts 250 g FIFO from earliest batch
      const order1Res = await request(app)
        .post('/api/v1/orders')
        .send({
          order_type: 'DINE_IN',
          table_token: tableToken,
          device_token: 'guest-dev-l2-1',
          guest_name: 'Guest L2',
          attempt_id: crypto.randomUUID(),
          items: [{ menu_item_id: pizzaItemId, quantity: 1 }],
        });
      expect(order1Res.status).toBe(201);
      const order1Id = order1Res.body.order.id;

      const approve1 = await request(app)
        .post(`/api/v1/staff/orders/${order1Id}/approve`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-device-token', deviceToken);
      expect(approve1.status).toBe(200);

      // Opening batch (earlier expiry) should be drained to 0, leaving BATCH-LATER untouched (250 g)
      const batchesAfterOrder1 = await request(app)
        .get('/api/v1/admin/inventory/batches?filter=ACTIVE')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(batchesAfterOrder1.body.batches).toHaveLength(1);
      expect(batchesAfterOrder1.body.batches[0].batch_number).toBe('BATCH-LATER');
      expect(batchesAfterOrder1.body.batches[0].remaining_qty_base).toBe(250);

      // 5. Friend #2 joins same open table using 4-digit Join Code and places Order #2 (1 Pizza = remaining 250 g) -> hits 0 g -> Auto-86 flips Margherita Pizza Sold Out!
      const waiterOrderRes = await request(app)
        .post('/api/v1/orders')
        .send({
          order_type: 'DINE_IN',
          table_token: tableToken,
          device_token: 'guest-dev-l2-2',
          join_code: approve1.body.joinCodePlain,
          guest_name: 'Friend Two',
          attempt_id: crypto.randomUUID(),
          items: [{ menu_item_id: pizzaItemId, quantity: 1 }],
        });
      expect(waiterOrderRes.status).toBe(201);
      const order2Id = waiterOrderRes.body.order.id;

      const menuItemAfterZero = await prisma.menuItem.findUniqueOrThrow({
        where: { id: pizzaItemId },
        select: { is_in_stock: true },
      });
      expect(menuItemAfterZero.is_in_stock).toBe(false);

      // 6. Guest cancels Order #1 within 30s pre-cooking undo window -> CANCEL_RESTORE brings stock back to 250 g!
      const cancelPreCook = await request(app)
        .post(`/api/v1/orders/${order1Id}/cancel`)
        .send({
          device_token: 'guest-dev-l2-1',
          reason: 'Changed mind quickly',
        });
      expect(cancelPreCook.status).toBe(200);
      expect(cancelPreCook.body.mode).toBe('CANCELLED');

      const matsAfterRestore = await request(app)
        .get('/api/v1/admin/inventory/raw-materials')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(matsAfterRestore.body.materials[0].current_stock_base).toBe(250);

      // 7. Move Order #2 to COOKING, then guest requests cancel + Manager approves -> logs WASTAGE & keeps deducted!
      await prisma.order.update({
        where: { id: order2Id },
        data: { status: 'COOKING' },
      });
      const guestReqRes = await request(app)
        .post(`/api/v1/orders/${order2Id}/cancel`)
        .send({
          device_token: 'guest-dev-l2-2',
          reason: 'Taking too long',
        });
      expect(guestReqRes.status).toBe(200);
      expect(guestReqRes.body.mode).toBe('REQUEST_PENDING');

      const pinRes = await request(app)
        .post('/api/v1/auth/manager/verify-pin')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ pin: '1111' });
      expect(pinRes.status).toBe(200);

      const resolveRes = await request(app)
        .post(`/api/v1/staff/orders/${order2Id}/cancel-request/resolve`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-device-token', deviceToken)
        .set('x-override-token', pinRes.body.override_token)
        .send({ approve: true, reason_note: 'Burnt in oven' });
      expect(resolveRes.status).toBe(200);

      const wastageRes = await request(app)
        .get('/api/v1/admin/inventory/movements?movement_type=WASTAGE')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(wastageRes.status).toBe(200);
      expect(wastageRes.body.movements.length).toBeGreaterThanOrEqual(1);
    });
  }
);
