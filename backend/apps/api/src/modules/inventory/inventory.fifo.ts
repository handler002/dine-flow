import { computeStockValuationMinor } from '@food-platform/shared';
import { OrderItemKitchenStatus, Prisma, StockMovementType } from '@prisma/client';
import { menuCache } from '../../utils/menu-cache.js';

export interface StockChangeNotice {
  menuItemId: string;
  isInStock: boolean;
  stockCount: number | null;
}

interface DeductMaterialParams {
  restaurantId: string;
  rawMaterialId: string;
  qtyBase: number;
  movementType: StockMovementType;
  orderId?: string | null;
  orderItemId?: string | null;
  purchaseId?: string | null;
  batchId?: string | null;
  notes?: string | null;
  actorStaffId?: string | null;
}

/**
 * Atomically deducts raw material stock using FIFO batch ordering (earliest expiry first),
 * logs immutable stock_movements rows, and triggers auto-86 on dependent menu items when enabled.
 */
export async function deductMaterialFifoInTx(
  tx: Prisma.TransactionClient,
  params: DeductMaterialParams
): Promise<{ totalCostMinor: number; stockChanges: StockChangeNotice[] }> {
  const { restaurantId, rawMaterialId, qtyBase, movementType } = params;
  if (qtyBase <= 0) {
    return { totalCostMinor: 0, stockChanges: [] };
  }

  const material = await tx.rawMaterial.findFirst({
    where: { id: rawMaterialId, restaurant_id: restaurantId },
  });
  if (!material) {
    return { totalCostMinor: 0, stockChanges: [] };
  }

  // Lock active FIFO batches (soonest expiry first, nulls last, then oldest received)
  const activeBatches = params.batchId
    ? await tx.inventoryBatch.findMany({
        where: {
          id: params.batchId,
          restaurant_id: restaurantId,
          raw_material_id: rawMaterialId,
          remaining_qty_base: { gt: 0 },
        },
      })
    : await tx.$queryRaw<
        Array<{
          id: string;
          remaining_qty_base: number;
          unit_cost_per_base_minor: number;
        }>
      >`
        SELECT id, remaining_qty_base, unit_cost_per_base_minor
        FROM inventory_batches
        WHERE restaurant_id = ${restaurantId}
          AND raw_material_id = ${rawMaterialId}
          AND remaining_qty_base > 0
          AND is_expired_written_off = false
        ORDER BY expiry_date ASC NULLS LAST, received_at ASC
        FOR UPDATE
      `;

  let remainingToDeduct = qtyBase;
  let runningBalance = material.current_stock_base;
  let totalCostMinor = 0;

  for (const batch of activeBatches) {
    if (remainingToDeduct <= 0) break;
    const take = Math.min(batch.remaining_qty_base, remainingToDeduct);
    if (take <= 0) continue;

    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: { remaining_qty_base: { decrement: take } },
    });

    remainingToDeduct -= take;
    runningBalance -= take;
    const sliceCost = computeStockValuationMinor(
      take,
      batch.unit_cost_per_base_minor
    );
    totalCostMinor += sliceCost;

    await tx.stockMovement.create({
      data: {
        restaurant_id: restaurantId,
        raw_material_id: rawMaterialId,
        batch_id: batch.id,
        movement_type: movementType,
        delta_base: -take,
        balance_after_base: runningBalance,
        unit_cost_per_base_minor: batch.unit_cost_per_base_minor,
        total_cost_minor: sliceCost,
        order_id: params.orderId ?? null,
        order_item_id: params.orderItemId ?? null,
        purchase_id: params.purchaseId ?? null,
        notes: params.notes ?? null,
        actor_staff_id: params.actorStaffId ?? null,
      },
    });
  }

  // Fallback for uncovered remainder when unbatched stock is consumed mid-service
  if (remainingToDeduct > 0) {
    runningBalance -= remainingToDeduct;
    const fallbackCost = computeStockValuationMinor(
      remainingToDeduct,
      material.avg_cost_per_base_minor
    );
    totalCostMinor += fallbackCost;

    await tx.stockMovement.create({
      data: {
        restaurant_id: restaurantId,
        raw_material_id: rawMaterialId,
        batch_id: null,
        movement_type: movementType,
        delta_base: -remainingToDeduct,
        balance_after_base: runningBalance,
        unit_cost_per_base_minor: material.avg_cost_per_base_minor,
        total_cost_minor: fallbackCost,
        order_id: params.orderId ?? null,
        order_item_id: params.orderItemId ?? null,
        purchase_id: params.purchaseId ?? null,
        notes: params.notes ?? null,
        actor_staff_id: params.actorStaffId ?? null,
      },
    });
  }

  const updatedMaterial = await tx.rawMaterial.update({
    where: { id: rawMaterialId },
    data: { current_stock_base: runningBalance },
    select: { id: true, current_stock_base: true, auto_86_on_zero: true },
  });

  const stockChanges: StockChangeNotice[] = [];

  if (updatedMaterial.auto_86_on_zero && updatedMaterial.current_stock_base <= 0) {
    const dependentLinks = await tx.recipeIngredient.findMany({
      where: {
        restaurant_id: restaurantId,
        raw_material_id: rawMaterialId,
        menu_item_id: { not: null },
      },
      select: { menu_item_id: true },
    });

    const menuItemIds = Array.from(
      new Set(
        dependentLinks
          .map((d) => d.menu_item_id)
          .filter((id): id is string => Boolean(id))
      )
    );

    if (menuItemIds.length > 0) {
      const currentlyInStock = await tx.menuItem.findMany({
        where: { id: { in: menuItemIds }, is_in_stock: true },
        select: { id: true, stock_count: true },
      });

      if (currentlyInStock.length > 0) {
        await tx.menuItem.updateMany({
          where: { id: { in: currentlyInStock.map((m) => m.id) } },
          data: { is_in_stock: false },
        });
        menuCache.invalidate(restaurantId);

        for (const m of currentlyInStock) {
          stockChanges.push({
            menuItemId: m.id,
            isInStock: false,
            stockCount: m.stock_count,
          });
        }
      }
    }
  }

  return { totalCostMinor, stockChanges };
}

/**
 * Deducts mapped recipe ingredients (base dish + selected modifier options) when an order enters SENT_TO_KITCHEN.
 */
export async function deductOrderRecipesInTx(
  tx: Prisma.TransactionClient,
  restaurantId: string,
  orderId: string,
  actorStaffId?: string | null
): Promise<StockChangeNotice[]> {
  const orderItems = await tx.orderItem.findMany({
    where: {
      order_id: orderId,
      kitchen_status: { not: OrderItemKitchenStatus.VOIDED },
    },
    include: { modifiers: true },
  });
  if (orderItems.length === 0) return [];

  const menuItemIds = Array.from(new Set(orderItems.map((i) => i.menu_item_id)));
  const modifierOptionIds = Array.from(
    new Set(
      orderItems
        .flatMap((i) => i.modifiers.map((m) => m.modifier_option_id))
        .filter((id): id is string => Boolean(id))
    )
  );

  const [menuRecipes, modifierRecipes] = await Promise.all([
    tx.recipeIngredient.findMany({
      where: { restaurant_id: restaurantId, menu_item_id: { in: menuItemIds } },
    }),
    modifierOptionIds.length > 0
      ? tx.recipeIngredient.findMany({
          where: {
            restaurant_id: restaurantId,
            modifier_option_id: { in: modifierOptionIds },
          },
        })
      : Promise.resolve([]),
  ]);

  if (menuRecipes.length === 0 && modifierRecipes.length === 0) {
    return [];
  }

  const allChanges: StockChangeNotice[] = [];

  for (const item of orderItems) {
    const qtyByMaterial = new Map<string, number>();

    for (const r of menuRecipes) {
      if (r.menu_item_id === item.menu_item_id) {
        qtyByMaterial.set(
          r.raw_material_id,
          (qtyByMaterial.get(r.raw_material_id) ?? 0) + r.quantity_base * item.quantity
        );
      }
    }

    for (const mod of item.modifiers) {
      for (const r of modifierRecipes) {
        if (r.modifier_option_id === mod.modifier_option_id) {
          qtyByMaterial.set(
            r.raw_material_id,
            (qtyByMaterial.get(r.raw_material_id) ?? 0) + r.quantity_base * item.quantity
          );
        }
      }
    }

    for (const [rawMaterialId, qtyBase] of qtyByMaterial.entries()) {
      const { stockChanges } = await deductMaterialFifoInTx(tx, {
        restaurantId,
        rawMaterialId,
        qtyBase,
        movementType: StockMovementType.ORDER_DEDUCT,
        orderId,
        orderItemId: item.id,
        notes: `Kitchen ticket deduction (${item.item_name_snapshot} x${item.quantity})`,
        actorStaffId: actorStaffId ?? null,
      });
      allChanges.push(...stockChanges);
    }
  }

  return allChanges;
}

async function applyOrderReversalMovementsInTx(
  tx: Prisma.TransactionClient,
  restaurantId: string,
  movements: ReadonlyArray<{
    raw_material_id: string;
    batch_id: string | null;
    delta_base: number;
    unit_cost_per_base_minor: number;
    total_cost_minor: number;
    order_id: string | null;
    order_item_id: string | null;
  }>,
  mode: 'RESTORE' | 'WASTAGE',
  reasonNote: string,
  actorStaffId?: string | null
): Promise<void> {
  for (const mv of movements) {
    const restoreQty = Math.abs(mv.delta_base);
    if (restoreQty <= 0) continue;

    const material = await tx.rawMaterial.findUnique({
      where: { id: mv.raw_material_id },
      select: { id: true, current_stock_base: true },
    });
    if (!material) continue;

    if (mode === 'RESTORE') {
      if (mv.batch_id) {
        await tx.inventoryBatch.updateMany({
          where: { id: mv.batch_id },
          data: { remaining_qty_base: { increment: restoreQty } },
        });
      }

      const nextBalance = material.current_stock_base + restoreQty;
      await tx.rawMaterial.update({
        where: { id: material.id },
        data: { current_stock_base: nextBalance },
      });

      await tx.stockMovement.create({
        data: {
          restaurant_id: restaurantId,
          raw_material_id: mv.raw_material_id,
          batch_id: mv.batch_id,
          movement_type: StockMovementType.CANCEL_RESTORE,
          delta_base: restoreQty,
          balance_after_base: nextBalance,
          unit_cost_per_base_minor: mv.unit_cost_per_base_minor,
          total_cost_minor: mv.total_cost_minor,
          order_id: mv.order_id,
          order_item_id: mv.order_item_id,
          notes: reasonNote,
          actor_staff_id: actorStaffId ?? null,
        },
      });
    } else {
      // Cancelled/voided AFTER cooking began: restore + immediately reclassify as WASTAGE
      // so net stock stays deducted while Wastage Cost reports capture full ingredient loss.
      await tx.stockMovement.create({
        data: {
          restaurant_id: restaurantId,
          raw_material_id: mv.raw_material_id,
          batch_id: mv.batch_id,
          movement_type: StockMovementType.CANCEL_RESTORE,
          delta_base: restoreQty,
          balance_after_base: material.current_stock_base + restoreQty,
          unit_cost_per_base_minor: mv.unit_cost_per_base_minor,
          total_cost_minor: mv.total_cost_minor,
          order_id: mv.order_id,
          order_item_id: mv.order_item_id,
          notes: `Reclassified before wastage: ${reasonNote}`,
          actor_staff_id: actorStaffId ?? null,
        },
      });

      await tx.stockMovement.create({
        data: {
          restaurant_id: restaurantId,
          raw_material_id: mv.raw_material_id,
          batch_id: mv.batch_id,
          movement_type: StockMovementType.WASTAGE,
          delta_base: -restoreQty,
          balance_after_base: material.current_stock_base,
          unit_cost_per_base_minor: mv.unit_cost_per_base_minor,
          total_cost_minor: mv.total_cost_minor,
          order_id: mv.order_id,
          order_item_id: mv.order_item_id,
          notes: reasonNote,
          actor_staff_id: actorStaffId ?? null,
        },
      });
    }
  }
}

/**
 * Handles order-level inventory reversal on cancellation:
 * - Pre-cooking (`RESTORE`): restores deducted ingredients back to stock & batches.
 * - Cooking/post-cooking (`WASTAGE`): keeps stock deducted and logs WASTAGE cost.
 */
export async function restoreOrderRecipesInTx(
  tx: Prisma.TransactionClient,
  restaurantId: string,
  orderId: string,
  mode: 'RESTORE' | 'WASTAGE',
  reasonNote: string,
  actorStaffId?: string | null
): Promise<void> {
  const deductions = await tx.stockMovement.findMany({
    where: {
      restaurant_id: restaurantId,
      order_id: orderId,
      movement_type: StockMovementType.ORDER_DEDUCT,
    },
    orderBy: { created_at: 'asc' },
  });
  if (deductions.length === 0) return;

  // Exclude order_item_ids already voided/restored earlier
  const alreadyReversed = await tx.stockMovement.findMany({
    where: {
      restaurant_id: restaurantId,
      order_id: orderId,
      movement_type: StockMovementType.CANCEL_RESTORE,
    },
    select: { order_item_id: true },
  });

  const reversedItemIds = new Set(
    alreadyReversed
      .map((r) => r.order_item_id)
      .filter((id): id is string => Boolean(id))
  );

  // If the entire order had non-item-scoped or already all-reversed items, skip
  const pending = deductions.filter(
    (d) => !d.order_item_id || !reversedItemIds.has(d.order_item_id)
  );
  if (pending.length === 0) return;

  await applyOrderReversalMovementsInTx(
    tx,
    restaurantId,
    pending,
    mode,
    reasonNote,
    actorStaffId
  );
}

/**
 * Handles single order-item void inventory accounting (QUEUED -> RESTORE, COOKING+ -> WASTAGE).
 */
export async function voidOrderItemInventoryInTx(
  tx: Prisma.TransactionClient,
  restaurantId: string,
  orderItemId: string,
  wasQueuedBeforeVoid: boolean,
  reasonNote: string,
  actorStaffId?: string | null
): Promise<void> {
  const existingRestore = await tx.stockMovement.count({
    where: {
      restaurant_id: restaurantId,
      order_item_id: orderItemId,
      movement_type: StockMovementType.CANCEL_RESTORE,
    },
  });
  if (existingRestore > 0) return;

  const deductions = await tx.stockMovement.findMany({
    where: {
      restaurant_id: restaurantId,
      order_item_id: orderItemId,
      movement_type: StockMovementType.ORDER_DEDUCT,
    },
    orderBy: { created_at: 'asc' },
  });
  if (deductions.length === 0) return;

  await applyOrderReversalMovementsInTx(
    tx,
    restaurantId,
    deductions,
    wasQueuedBeforeVoid ? 'RESTORE' : 'WASTAGE',
    reasonNote,
    actorStaffId
  );
}
