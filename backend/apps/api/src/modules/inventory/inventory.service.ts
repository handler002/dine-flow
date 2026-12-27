import {
  ApiErrorCode,
  computeCostPerBaseUnitMinor,
  computeStockValuationMinor,
  formatBaseQuantity,
  InventoryBaseUnit,
  InventoryInputUnit,
  isUnitCompatibleWithBase,
  PurchasePaymentStatus,
  StockMovementType,
  toBaseQuantity,
} from '@food-platform/shared';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/app-error.js';
import { broadcastStockChanges } from '../../utils/stock-deduction.js';
import { deductMaterialFifoInTx, type StockChangeNotice } from './inventory.fifo.js';

const DEFAULT_DISPLAY_BY_BASE: Record<InventoryBaseUnit, InventoryInputUnit> = {
  [InventoryBaseUnit.GRAM]: 'kg',
  [InventoryBaseUnit.MILLILITER]: 'l',
  [InventoryBaseUnit.PIECE]: 'pcs',
};

const EXPIRING_SOON_DAYS = 7;

function ensureCompatibleUnit(
  unit: InventoryInputUnit,
  baseUnit: InventoryBaseUnit,
  fieldLabel = 'unit'
): void {
  if (!isUnitCompatibleWithBase(unit, baseUnit)) {
    throw new AppError(
      400,
      ApiErrorCode.VALIDATION_ERROR,
      `Invalid ${fieldLabel} "${unit}" for material base unit ${baseUnit}.`
    );
  }
}

export async function getInventorySummary(restaurantId: string) {
  const now = new Date();
  const soonDeadline = new Date(
    now.getTime() + EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000
  );
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [materials, activeBatches, purchases, wastageMovements] =
    await Promise.all([
      prisma.rawMaterial.findMany({
        where: { restaurant_id: restaurantId, is_active: true },
        select: {
          id: true,
          current_stock_base: true,
          minimum_threshold_base: true,
          avg_cost_per_base_minor: true,
        },
      }),
      prisma.inventoryBatch.findMany({
        where: {
          restaurant_id: restaurantId,
          remaining_qty_base: { gt: 0 },
          is_expired_written_off: false,
        },
        select: {
          id: true,
          expiry_date: true,
        },
      }),
      prisma.purchase.findMany({
        where: { restaurant_id: restaurantId },
        select: {
          grand_total_minor: true,
          paid_amount_minor: true,
          purchase_date: true,
        },
      }),
      prisma.stockMovement.aggregate({
        where: {
          restaurant_id: restaurantId,
          movement_type: {
            in: [
              StockMovementType.WASTAGE,
              StockMovementType.SPOILAGE,
              StockMovementType.EXPIRED,
              StockMovementType.THEFT,
            ],
          },
          created_at: { gte: thirtyDaysAgo },
        },
        _sum: { total_cost_minor: true },
      }),
    ]);

  let totalValuationMinor = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const mat of materials) {
    if (mat.current_stock_base > 0) {
      totalValuationMinor += computeStockValuationMinor(
        mat.current_stock_base,
        mat.avg_cost_per_base_minor
      );
    }
    if (mat.current_stock_base <= 0) {
      outOfStockCount += 1;
    } else if (
      mat.minimum_threshold_base > 0 &&
      mat.current_stock_base <= mat.minimum_threshold_base
    ) {
      lowStockCount += 1;
    }
  }

  let expiredBatchesCount = 0;
  let expiringSoonBatchesCount = 0;
  for (const batch of activeBatches) {
    if (!batch.expiry_date) continue;
    if (batch.expiry_date < now) {
      expiredBatchesCount += 1;
    } else if (batch.expiry_date <= soonDeadline) {
      expiringSoonBatchesCount += 1;
    }
  }

  let payablesMinor = 0;
  let purchases30dMinor = 0;
  for (const p of purchases) {
    payablesMinor += Math.max(0, p.grand_total_minor - p.paid_amount_minor);
    if (p.purchase_date >= thirtyDaysAgo) {
      purchases30dMinor += p.grand_total_minor;
    }
  }

  return {
    total_materials: materials.length,
    total_valuation_minor: totalValuationMinor,
    low_stock_count: lowStockCount,
    out_of_stock_count: outOfStockCount,
    expiring_soon_count: expiringSoonBatchesCount,
    expired_batches_count: expiredBatchesCount,
    payables_minor: payablesMinor,
    purchases_30d_minor: purchases30dMinor,
    wastage_30d_minor: wastageMovements._sum.total_cost_minor ?? 0,
  };
}

export async function listRawMaterials(restaurantId: string) {
  const materials = await prisma.rawMaterial.findMany({
    where: { restaurant_id: restaurantId, is_active: true },
    orderBy: [{ category_name: 'asc' }, { name: 'asc' }],
    include: {
      prep_sub_ingredients: {
        include: {
          raw_material: {
            select: {
              id: true,
              name: true,
              base_unit: true,
              avg_cost_per_base_minor: true,
            },
          },
        },
      },
      _count: {
        select: {
          recipe_usages: true,
          batches: {
            where: { remaining_qty_base: { gt: 0 }, is_expired_written_off: false },
          },
        },
      },
    },
  });

  return materials.map((mat) => ({
    ...mat,
    formatted_stock: formatBaseQuantity(
      mat.current_stock_base,
      mat.base_unit as InventoryBaseUnit
    ),
    formatted_threshold: formatBaseQuantity(
      mat.minimum_threshold_base,
      mat.base_unit as InventoryBaseUnit
    ),
    valuation_minor:
      mat.current_stock_base > 0
        ? computeStockValuationMinor(
            mat.current_stock_base,
            mat.avg_cost_per_base_minor
          )
        : 0,
    is_low_stock:
      mat.current_stock_base <= 0 ||
      (mat.minimum_threshold_base > 0 &&
        mat.current_stock_base <= mat.minimum_threshold_base),
  }));
}

export async function createRawMaterial(
  restaurantId: string,
  staffId: string,
  input: {
    name: string;
    sku_code?: string | null;
    category_name: string;
    base_unit: InventoryBaseUnit;
    default_display_unit?: InventoryInputUnit;
    opening_stock_qty: number;
    opening_stock_unit?: InventoryInputUnit;
    opening_unit_cost_minor: number;
    opening_expiry_date?: string | null;
    minimum_threshold_qty: number;
    minimum_threshold_unit?: InventoryInputUnit;
    auto_86_on_zero: boolean;
    is_prep_item: boolean;
    prep_yield_qty?: number | null;
    prep_yield_unit?: InventoryInputUnit | null;
  }
) {
  const defaultUnit =
    input.default_display_unit ?? DEFAULT_DISPLAY_BY_BASE[input.base_unit];
  ensureCompatibleUnit(defaultUnit, input.base_unit, 'default_display_unit');

  const openingUnit = input.opening_stock_unit ?? defaultUnit;
  ensureCompatibleUnit(openingUnit, input.base_unit, 'opening_stock_unit');

  const thresholdUnit = input.minimum_threshold_unit ?? defaultUnit;
  ensureCompatibleUnit(
    thresholdUnit,
    input.base_unit,
    'minimum_threshold_unit'
  );

  const openingBase = toBaseQuantity(
    input.opening_stock_qty,
    openingUnit,
    input.base_unit
  );
  const thresholdBase = toBaseQuantity(
    input.minimum_threshold_qty,
    thresholdUnit,
    input.base_unit
  );

  let prepYieldBase: number | null = null;
  if (input.is_prep_item && input.prep_yield_qty) {
    const pyUnit = input.prep_yield_unit ?? defaultUnit;
    ensureCompatibleUnit(pyUnit, input.base_unit, 'prep_yield_unit');
    prepYieldBase = toBaseQuantity(input.prep_yield_qty, pyUnit, input.base_unit);
  }

  const openingCostPerBase =
    openingBase > 0
      ? computeCostPerBaseUnitMinor(
          input.opening_unit_cost_minor,
          openingUnit,
          input.base_unit
        )
      : 0;

  try {
    return await prisma.$transaction(async (tx) => {
      const material = await tx.rawMaterial.create({
        data: {
          restaurant_id: restaurantId,
          name: input.name,
          sku_code: input.sku_code ?? null,
          category_name: input.category_name,
          base_unit: input.base_unit,
          default_display_unit: defaultUnit,
          current_stock_base: openingBase,
          minimum_threshold_base: thresholdBase,
          avg_cost_per_base_minor: openingCostPerBase,
          auto_86_on_zero: input.auto_86_on_zero,
          is_prep_item: input.is_prep_item,
          prep_yield_base: prepYieldBase,
        },
      });

      if (openingBase > 0) {
        const openingValMinor = computeStockValuationMinor(
          openingBase,
          openingCostPerBase
        );
        const batch = await tx.inventoryBatch.create({
          data: {
            restaurant_id: restaurantId,
            raw_material_id: material.id,
            batch_number: `OPEN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
            initial_qty_base: openingBase,
            remaining_qty_base: openingBase,
            unit_cost_per_base_minor: openingCostPerBase,
            expiry_date: input.opening_expiry_date
              ? new Date(input.opening_expiry_date)
              : null,
          },
        });

        await tx.stockMovement.create({
          data: {
            restaurant_id: restaurantId,
            raw_material_id: material.id,
            batch_id: batch.id,
            movement_type: StockMovementType.OPENING,
            delta_base: openingBase,
            balance_after_base: openingBase,
            unit_cost_per_base_minor: openingCostPerBase,
            total_cost_minor: openingValMinor,
            notes: `Opening stock (${input.opening_stock_qty} ${openingUnit})`,
            actor_staff_id: staffId,
          },
        });
      }

      return material;
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      throw new AppError(
        409,
        ApiErrorCode.VALIDATION_ERROR,
        `A raw material named "${input.name}" already exists.`
      );
    }
    throw err;
  }
}

export async function updateRawMaterial(
  restaurantId: string,
  id: string,
  input: {
    name?: string;
    sku_code?: string | null;
    category_name?: string;
    default_display_unit?: InventoryInputUnit;
    minimum_threshold_qty?: number;
    minimum_threshold_unit?: InventoryInputUnit;
    auto_86_on_zero?: boolean;
    is_prep_item?: boolean;
    prep_yield_qty?: number | null;
    prep_yield_unit?: InventoryInputUnit | null;
    is_active?: boolean;
  }
) {
  const existing = await prisma.rawMaterial.findFirst({
    where: { id, restaurant_id: restaurantId },
  });
  if (!existing) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Raw material not found.');
  }

  const baseUnit = existing.base_unit as InventoryBaseUnit;
  if (input.default_display_unit) {
    ensureCompatibleUnit(input.default_display_unit, baseUnit, 'default_display_unit');
  }

  let nextThresholdBase: number | undefined;
  if (input.minimum_threshold_qty !== undefined) {
    const tUnit =
      input.minimum_threshold_unit ??
      (input.default_display_unit ??
        (existing.default_display_unit as InventoryInputUnit));
    ensureCompatibleUnit(tUnit, baseUnit, 'minimum_threshold_unit');
    nextThresholdBase = toBaseQuantity(input.minimum_threshold_qty, tUnit, baseUnit);
  }

  let nextPrepYieldBase: number | null | undefined;
  if (input.prep_yield_qty !== undefined) {
    if (input.prep_yield_qty === null) {
      nextPrepYieldBase = null;
    } else {
      const pyUnit =
        input.prep_yield_unit ??
        (existing.default_display_unit as InventoryInputUnit);
      ensureCompatibleUnit(pyUnit, baseUnit, 'prep_yield_unit');
      nextPrepYieldBase = toBaseQuantity(input.prep_yield_qty, pyUnit, baseUnit);
    }
  }

  return prisma.rawMaterial.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.sku_code !== undefined ? { sku_code: input.sku_code } : {}),
      ...(input.category_name !== undefined
        ? { category_name: input.category_name }
        : {}),
      ...(input.default_display_unit !== undefined
        ? { default_display_unit: input.default_display_unit }
        : {}),
      ...(nextThresholdBase !== undefined
        ? { minimum_threshold_base: nextThresholdBase }
        : {}),
      ...(input.auto_86_on_zero !== undefined
        ? { auto_86_on_zero: input.auto_86_on_zero }
        : {}),
      ...(input.is_prep_item !== undefined
        ? { is_prep_item: input.is_prep_item }
        : {}),
      ...(nextPrepYieldBase !== undefined
        ? { prep_yield_base: nextPrepYieldBase }
        : {}),
      ...(input.is_active !== undefined ? { is_active: input.is_active } : {}),
    },
  });
}

export async function listSuppliers(restaurantId: string) {
  const suppliers = await prisma.supplier.findMany({
    where: { restaurant_id: restaurantId, is_active: true },
    orderBy: { name: 'asc' },
    include: {
      purchases: {
        select: { grand_total_minor: true, paid_amount_minor: true },
      },
    },
  });

  return suppliers.map((s) => {
    const totalPurchasesMinor = s.purchases.reduce(
      (sum, p) => sum + p.grand_total_minor,
      0
    );
    const totalPaidMinor = s.purchases.reduce(
      (sum, p) => sum + p.paid_amount_minor,
      0
    );
    return {
      id: s.id,
      name: s.name,
      contact_person: s.contact_person,
      phone: s.phone,
      email: s.email,
      gst_number: s.gst_number,
      notes: s.notes,
      purchase_count: s.purchases.length,
      total_purchases_minor: totalPurchasesMinor,
      balance_payable_minor: Math.max(0, totalPurchasesMinor - totalPaidMinor),
    };
  });
}

export async function createSupplier(
  restaurantId: string,
  input: {
    name: string;
    contact_person?: string | null;
    phone?: string | null;
    email?: string | null;
    gst_number?: string | null;
    notes?: string | null;
  }
) {
  return prisma.supplier.create({
    data: {
      restaurant_id: restaurantId,
      name: input.name,
      contact_person: input.contact_person || null,
      phone: input.phone || null,
      email: input.email || null,
      gst_number: input.gst_number || null,
      notes: input.notes || null,
    },
  });
}

export async function listPurchases(restaurantId: string) {
  return prisma.purchase.findMany({
    where: { restaurant_id: restaurantId },
    orderBy: [{ purchase_date: 'desc' }, { created_at: 'desc' }],
    take: 100,
    include: {
      supplier: { select: { id: true, name: true } },
      recorded_by_staff: { select: { id: true, full_name: true } },
      items: {
        include: {
          raw_material: { select: { id: true, name: true, base_unit: true } },
        },
      },
    },
  });
}

export async function createPurchase(
  restaurantId: string,
  staffId: string,
  input: {
    supplier_id: string;
    invoice_number: string;
    purchase_date?: string;
    discount_minor: number;
    payment_status: PurchasePaymentStatus;
    paid_amount_minor: number;
    payment_method?: string | null;
    notes?: string | null;
    items: Array<{
      raw_material_id: string;
      quantity: number;
      unit: InventoryInputUnit;
      unit_price_minor: number;
      tax_bps: number;
      batch_number?: string | null;
      expiry_date?: string | null;
    }>;
  }
) {
  const supplier = await prisma.supplier.findFirst({
    where: { id: input.supplier_id, restaurant_id: restaurantId, is_active: true },
  });
  if (!supplier) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Supplier not found.');
  }

  const purchaseDate = input.purchase_date
    ? new Date(input.purchase_date)
    : new Date();
  const dateStamp = purchaseDate.toISOString().slice(0, 10).replace(/-/g, '');

  return prisma.$transaction(async (tx) => {
    const materialIds = Array.from(
      new Set(input.items.map((item) => item.raw_material_id))
    );
    const materials = await tx.rawMaterial.findMany({
      where: {
        id: { in: materialIds },
        restaurant_id: restaurantId,
        is_active: true,
      },
    });
    const materialMap = new Map(materials.map((m) => [m.id, m]));

    let linesSubtotalMinor = 0;
    let linesTaxMinor = 0;

    const preparedLines = input.items.map((item, idx) => {
      const mat = materialMap.get(item.raw_material_id);
      if (!mat) {
        throw new AppError(
          404,
          ApiErrorCode.NOT_FOUND,
          'Referenced raw material not found.'
        );
      }
      const baseUnit = mat.base_unit as InventoryBaseUnit;
      ensureCompatibleUnit(item.unit, baseUnit, `items[${idx}].unit`);

      const baseQty = toBaseQuantity(item.quantity, item.unit, baseUnit);
      if (baseQty <= 0) {
        throw new AppError(
          400,
          ApiErrorCode.VALIDATION_ERROR,
          `Converted quantity must be > 0 for ${mat.name}.`
        );
      }

      const preTaxLineMinor = Math.round(item.quantity * item.unit_price_minor);
      const lineTaxMinor = Math.round((preTaxLineMinor * item.tax_bps) / 10000);
      const lineTotalMinor = preTaxLineMinor + lineTaxMinor;
      linesSubtotalMinor += preTaxLineMinor;
      linesTaxMinor += lineTaxMinor;

      const effectiveCostPerBase = lineTotalMinor / baseQty;
      const autoBatchNumber =
        item.batch_number?.trim() ||
        `B-${dateStamp}-${String(idx + 1).padStart(2, '0')}`;

      return {
        mat,
        inputQuantity: item.quantity,
        inputUnit: item.unit,
        baseQty,
        unitPriceMinor: item.unit_price_minor,
        taxBps: item.tax_bps,
        lineTotalMinor,
        effectiveCostPerBase,
        batchNumber: autoBatchNumber,
        expiryDate: item.expiry_date ? new Date(item.expiry_date) : null,
      };
    });

    const grandTotalMinor = Math.max(
      0,
      linesSubtotalMinor + linesTaxMinor - input.discount_minor
    );
    const paidAmountMinor =
      input.payment_status === PurchasePaymentStatus.PAID
        ? grandTotalMinor
        : input.payment_status === PurchasePaymentStatus.CREDIT
          ? 0
          : Math.min(grandTotalMinor, input.paid_amount_minor);

    const purchase = await tx.purchase.create({
      data: {
        restaurant_id: restaurantId,
        supplier_id: input.supplier_id,
        invoice_number: input.invoice_number,
        purchase_date: purchaseDate,
        discount_minor: input.discount_minor,
        tax_total_minor: linesTaxMinor,
        grand_total_minor: grandTotalMinor,
        payment_status: input.payment_status,
        paid_amount_minor: paidAmountMinor,
        payment_method: input.payment_method ?? null,
        notes: input.notes ?? null,
        recorded_by_staff_id: staffId,
      },
    });

    for (const line of preparedLines) {
      const purchaseItem = await tx.purchaseItem.create({
        data: {
          purchase_id: purchase.id,
          raw_material_id: line.mat.id,
          input_quantity: line.inputQuantity,
          input_unit: line.inputUnit,
          base_quantity: line.baseQty,
          unit_price_minor: line.unitPriceMinor,
          tax_bps: line.taxBps,
          line_total_minor: line.lineTotalMinor,
          batch_number: line.batchNumber,
          expiry_date: line.expiryDate,
        },
      });

      const batch = await tx.inventoryBatch.create({
        data: {
          restaurant_id: restaurantId,
          raw_material_id: line.mat.id,
          purchase_item_id: purchaseItem.id,
          batch_number: line.batchNumber,
          initial_qty_base: line.baseQty,
          remaining_qty_base: line.baseQty,
          unit_cost_per_base_minor: line.effectiveCostPerBase,
          received_at: purchaseDate,
          expiry_date: line.expiryDate,
        },
      });

      const currentMat = await tx.rawMaterial.findUniqueOrThrow({
        where: { id: line.mat.id },
      });

      const oldPositiveQty = Math.max(0, currentMat.current_stock_base);
      const oldValuation = oldPositiveQty * currentMat.avg_cost_per_base_minor;
      const newStockBase = currentMat.current_stock_base + line.baseQty;
      const nextAvgCost =
        oldPositiveQty + line.baseQty > 0
          ? (oldValuation + line.lineTotalMinor) /
            (oldPositiveQty + line.baseQty)
          : line.effectiveCostPerBase;

      await tx.rawMaterial.update({
        where: { id: line.mat.id },
        data: {
          current_stock_base: newStockBase,
          avg_cost_per_base_minor: nextAvgCost,
        },
      });

      await tx.stockMovement.create({
        data: {
          restaurant_id: restaurantId,
          raw_material_id: line.mat.id,
          batch_id: batch.id,
          movement_type: StockMovementType.PURCHASE,
          delta_base: line.baseQty,
          balance_after_base: newStockBase,
          unit_cost_per_base_minor: line.effectiveCostPerBase,
          total_cost_minor: line.lineTotalMinor,
          purchase_id: purchase.id,
          notes: `Purchase #${input.invoice_number} (${line.inputQuantity} ${line.inputUnit})`,
          actor_staff_id: staffId,
        },
      });
    }

    return tx.purchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: {
        supplier: { select: { id: true, name: true } },
        items: {
          include: {
            raw_material: { select: { id: true, name: true, base_unit: true } },
          },
        },
      },
    });
  });
}

export async function recordPurchasePayment(
  restaurantId: string,
  purchaseId: string,
  input: {
    paid_amount_minor: number;
    payment_method: string;
    notes?: string | null;
  }
) {
  const purchase = await prisma.purchase.findFirst({
    where: { id: purchaseId, restaurant_id: restaurantId },
  });
  if (!purchase) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Purchase not found.');
  }

  const nextPaid = Math.min(
    purchase.grand_total_minor,
    purchase.paid_amount_minor + input.paid_amount_minor
  );
  const nextStatus =
    nextPaid >= purchase.grand_total_minor
      ? PurchasePaymentStatus.PAID
      : nextPaid > 0
        ? PurchasePaymentStatus.PARTIAL
        : PurchasePaymentStatus.CREDIT;

  return prisma.purchase.update({
    where: { id: purchase.id },
    data: {
      paid_amount_minor: nextPaid,
      payment_status: nextStatus,
      payment_method: input.payment_method,
      ...(input.notes
        ? {
            notes: purchase.notes
              ? `${purchase.notes} | Payment: ${input.notes}`
              : input.notes,
          }
        : {}),
    },
  });
}

/**
 * Computes effective cost per base unit for any raw material, falling back
 * to sub-recipe ingredients if a prep item hasn't been produced/priced yet.
 */
async function buildEffectiveMaterialCostMap(
  restaurantId: string
): Promise<Map<string, number>> {
  const [materials, prepRecipes] = await Promise.all([
    prisma.rawMaterial.findMany({
      where: { restaurant_id: restaurantId, is_active: true },
      select: {
        id: true,
        avg_cost_per_base_minor: true,
        is_prep_item: true,
        prep_yield_base: true,
      },
    }),
    prisma.recipeIngredient.findMany({
      where: { restaurant_id: restaurantId, parent_prep_material_id: { not: null } },
    }),
  ]);

  const costMap = new Map<string, number>();
  for (const m of materials) {
    costMap.set(m.id, m.avg_cost_per_base_minor);
  }

  for (const m of materials) {
    if (!m.is_prep_item || (costMap.get(m.id) ?? 0) > 0) continue;
    const yieldBase = m.prep_yield_base ?? 0;
    if (yieldBase <= 0) continue;

    const children = prepRecipes.filter((r) => r.parent_prep_material_id === m.id);
    if (children.length === 0) continue;

    const batchCost = children.reduce(
      (sum, child) => sum + child.quantity_base * (costMap.get(child.raw_material_id) ?? 0),
      0
    );
    costMap.set(m.id, batchCost / yieldBase);
  }

  return costMap;
}

export async function listRecipesAndCogs(restaurantId: string) {
  const [menuItems, modifierGroups, prepMaterials, allRecipes, effectiveCosts] =
    await Promise.all([
      prisma.menuItem.findMany({
        where: { restaurant_id: restaurantId, is_active: true },
        orderBy: [{ category: { sort_order: 'asc' } }, { name: 'asc' }],
        include: {
          category: { select: { id: true, name: true } },
        },
      }),
      prisma.modifierGroup.findMany({
        where: { restaurant_id: restaurantId, is_active: true },
        include: {
          options: { orderBy: { sort_order: 'asc' } },
        },
      }),
      prisma.rawMaterial.findMany({
        where: { restaurant_id: restaurantId, is_active: true, is_prep_item: true },
        orderBy: { name: 'asc' },
      }),
      prisma.recipeIngredient.findMany({
        where: { restaurant_id: restaurantId },
        include: {
          raw_material: {
            select: {
              id: true,
              name: true,
              base_unit: true,
              avg_cost_per_base_minor: true,
              current_stock_base: true,
            },
          },
        },
      }),
      buildEffectiveMaterialCostMap(restaurantId),
    ]);

  const enrichIngredients = (
    rows: typeof allRecipes
  ) =>
    rows.map((r) => {
      const unitCost = effectiveCosts.get(r.raw_material_id) ?? 0;
      const lineCogsMinor = computeStockValuationMinor(r.quantity_base, unitCost);
      return {
        id: r.id,
        raw_material_id: r.raw_material_id,
        raw_material_name: r.raw_material.name,
        base_unit: r.raw_material.base_unit,
        quantity_base: r.quantity_base,
        display_unit: r.display_unit,
        formatted_quantity: formatBaseQuantity(
          r.quantity_base,
          r.raw_material.base_unit as InventoryBaseUnit
        ),
        estimated_cost_minor: lineCogsMinor,
      };
    });

  const menuItemRecipes = menuItems.map((item) => {
    const ingredients = enrichIngredients(
      allRecipes.filter((r) => r.menu_item_id === item.id)
    );
    const cogsMinor = ingredients.reduce(
      (sum, ing) => sum + ing.estimated_cost_minor,
      0
    );
    const grossProfitMinor = item.base_price_minor - cogsMinor;
    const marginPercent =
      item.base_price_minor > 0 && ingredients.length > 0
        ? Number(((grossProfitMinor / item.base_price_minor) * 100).toFixed(1))
        : null;

    return {
      menu_item_id: item.id,
      name: item.name,
      category_name: item.category.name,
      selling_price_minor: item.base_price_minor,
      cogs_minor: cogsMinor,
      gross_profit_minor: grossProfitMinor,
      margin_percent: marginPercent,
      ingredients,
    };
  });

  const modifierOptionRecipes = modifierGroups.flatMap((grp) =>
    grp.options.map((opt) => {
      const ingredients = enrichIngredients(
        allRecipes.filter((r) => r.modifier_option_id === opt.id)
      );
      const cogsMinor = ingredients.reduce(
        (sum, ing) => sum + ing.estimated_cost_minor,
        0
      );
      return {
        modifier_option_id: opt.id,
        group_name: grp.name,
        option_name: opt.name,
        price_delta_minor: opt.price_delta_minor,
        cogs_minor: cogsMinor,
        ingredients,
      };
    })
  );

  const prepRecipes = prepMaterials.map((prep) => {
    const ingredients = enrichIngredients(
      allRecipes.filter((r) => r.parent_prep_material_id === prep.id)
    );
    const batchCostMinor = ingredients.reduce(
      (sum, ing) => sum + ing.estimated_cost_minor,
      0
    );
    return {
      raw_material_id: prep.id,
      name: prep.name,
      base_unit: prep.base_unit,
      default_display_unit: prep.default_display_unit,
      prep_yield_base: prep.prep_yield_base,
      formatted_yield: prep.prep_yield_base
        ? formatBaseQuantity(
            prep.prep_yield_base,
            prep.base_unit as InventoryBaseUnit
          )
        : null,
      batch_cost_minor: batchCostMinor,
      ingredients,
    };
  });

  return {
    menu_items: menuItemRecipes,
    modifier_options: modifierOptionRecipes,
    prep_recipes: prepRecipes,
  };
}

async function resolveAndReplaceRecipeLines(
  restaurantId: string,
  targetFilter:
    | { menu_item_id: string }
    | { modifier_option_id: string }
    | { parent_prep_material_id: string },
  ingredients: Array<{
    raw_material_id: string;
    quantity: number;
    unit: InventoryInputUnit;
  }>
) {
  const uniqueIds = Array.from(
    new Set(ingredients.map((i) => i.raw_material_id))
  );

  if (
    'parent_prep_material_id' in targetFilter &&
    uniqueIds.includes(targetFilter.parent_prep_material_id)
  ) {
    throw new AppError(
      400,
      ApiErrorCode.VALIDATION_ERROR,
      'A prep sub-recipe cannot include itself as an ingredient.'
    );
  }

  const materials =
    uniqueIds.length > 0
      ? await prisma.rawMaterial.findMany({
          where: {
            id: { in: uniqueIds },
            restaurant_id: restaurantId,
            is_active: true,
          },
        })
      : [];

  const materialMap = new Map(materials.map((m) => [m.id, m]));

  const rows = ingredients.map((line, idx) => {
    const mat = materialMap.get(line.raw_material_id);
    if (!mat) {
      throw new AppError(
        404,
        ApiErrorCode.NOT_FOUND,
        `Ingredient #${idx + 1} raw material not found.`
      );
    }
    const baseUnit = mat.base_unit as InventoryBaseUnit;
    ensureCompatibleUnit(line.unit, baseUnit, `ingredients[${idx}].unit`);
    const qtyBase = toBaseQuantity(line.quantity, line.unit, baseUnit);
    if (qtyBase <= 0) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        `Quantity for ${mat.name} must convert to > 0 ${baseUnit}.`
      );
    }
    return {
      restaurant_id: restaurantId,
      ...targetFilter,
      raw_material_id: mat.id,
      quantity_base: qtyBase,
      display_unit: line.unit,
    };
  });

  await prisma.$transaction(async (tx) => {
    await tx.recipeIngredient.deleteMany({
      where: { restaurant_id: restaurantId, ...targetFilter },
    });
    if (rows.length > 0) {
      await tx.recipeIngredient.createMany({ data: rows });
    }
  });

  return { updated_count: rows.length };
}

export async function upsertMenuItemRecipe(
  restaurantId: string,
  menuItemId: string,
  ingredients: Array<{
    raw_material_id: string;
    quantity: number;
    unit: InventoryInputUnit;
  }>
) {
  const item = await prisma.menuItem.findFirst({
    where: { id: menuItemId, restaurant_id: restaurantId },
    select: { id: true },
  });
  if (!item) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Menu item not found.');
  }
  return resolveAndReplaceRecipeLines(
    restaurantId,
    { menu_item_id: menuItemId },
    ingredients
  );
}

export async function upsertModifierOptionRecipe(
  restaurantId: string,
  modifierOptionId: string,
  ingredients: Array<{
    raw_material_id: string;
    quantity: number;
    unit: InventoryInputUnit;
  }>
) {
  const option = await prisma.modifierOption.findFirst({
    where: {
      id: modifierOptionId,
      modifier_group: { restaurant_id: restaurantId },
    },
    select: { id: true },
  });
  if (!option) {
    throw new AppError(
      404,
      ApiErrorCode.NOT_FOUND,
      'Modifier option not found.'
    );
  }
  return resolveAndReplaceRecipeLines(
    restaurantId,
    { modifier_option_id: modifierOptionId },
    ingredients
  );
}

export async function upsertPrepRecipe(
  restaurantId: string,
  prepMaterialId: string,
  ingredients: Array<{
    raw_material_id: string;
    quantity: number;
    unit: InventoryInputUnit;
  }>
) {
  const prep = await prisma.rawMaterial.findFirst({
    where: {
      id: prepMaterialId,
      restaurant_id: restaurantId,
      is_prep_item: true,
    },
    select: { id: true },
  });
  if (!prep) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Prep sub-recipe material not found.');
  }
  return resolveAndReplaceRecipeLines(
    restaurantId,
    { parent_prep_material_id: prepMaterialId },
    ingredients
  );
}

export async function producePrepBatch(
  restaurantId: string,
  staffId: string,
  prepMaterialId: string,
  input: {
    batch_multiplier: number;
    batch_number?: string | null;
    expiry_date?: string | null;
    notes?: string | null;
  }
) {
  const stockChanges: StockChangeNotice[] = [];

  const result = await prisma.$transaction(async (tx) => {
    const prep = await tx.rawMaterial.findFirst({
      where: {
        id: prepMaterialId,
        restaurant_id: restaurantId,
        is_prep_item: true,
        is_active: true,
      },
      include: {
        prep_sub_ingredients: true,
      },
    });

    if (!prep) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Prep item not found.');
    }
    if (!prep.prep_yield_base || prep.prep_yield_base <= 0) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Configure prep_yield_qty on this prep item before producing a batch.'
      );
    }
    if (prep.prep_sub_ingredients.length === 0) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Add at least one raw ingredient to this prep sub-recipe first.'
      );
    }

    const producedQtyBase = Math.round(
      prep.prep_yield_base * input.batch_multiplier
    );
    if (producedQtyBase <= 0) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Produced batch quantity must be positive.'
      );
    }

    let totalProductionCostMinor = 0;

    for (const sub of prep.prep_sub_ingredients) {
      const consumeBase = Math.round(sub.quantity_base * input.batch_multiplier);
      const { totalCostMinor, stockChanges: subChanges } =
        await deductMaterialFifoInTx(tx, {
          restaurantId,
          rawMaterialId: sub.raw_material_id,
          qtyBase: consumeBase,
          movementType: StockMovementType.PREP_CONSUME,
          notes: `Used for prep batch: ${prep.name} (x${input.batch_multiplier})`,
          actorStaffId: staffId,
        });
      totalProductionCostMinor += totalCostMinor;
      stockChanges.push(...subChanges);
    }

    const unitCostPerBase = totalProductionCostMinor / producedQtyBase;
    const oldPositiveQty = Math.max(0, prep.current_stock_base);
    const oldVal = oldPositiveQty * prep.avg_cost_per_base_minor;
    const nextStockBase = prep.current_stock_base + producedQtyBase;
    const nextAvgCost =
      oldPositiveQty + producedQtyBase > 0
        ? (oldVal + totalProductionCostMinor) /
          (oldPositiveQty + producedQtyBase)
        : unitCostPerBase;

    const batchNo =
      input.batch_number?.trim() ||
      `PREP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 900 + 100)}`;

    const batch = await tx.inventoryBatch.create({
      data: {
        restaurant_id: restaurantId,
        raw_material_id: prep.id,
        batch_number: batchNo,
        initial_qty_base: producedQtyBase,
        remaining_qty_base: producedQtyBase,
        unit_cost_per_base_minor: unitCostPerBase,
        expiry_date: input.expiry_date ? new Date(input.expiry_date) : null,
      },
    });

    await tx.rawMaterial.update({
      where: { id: prep.id },
      data: {
        current_stock_base: nextStockBase,
        avg_cost_per_base_minor: nextAvgCost,
      },
    });

    await tx.stockMovement.create({
      data: {
        restaurant_id: restaurantId,
        raw_material_id: prep.id,
        batch_id: batch.id,
        movement_type: StockMovementType.PREP_PRODUCTION,
        delta_base: producedQtyBase,
        balance_after_base: nextStockBase,
        unit_cost_per_base_minor: unitCostPerBase,
        total_cost_minor: totalProductionCostMinor,
        notes: input.notes ?? `Produced ${input.batch_multiplier}x prep batch`,
        actor_staff_id: staffId,
      },
    });

    return {
      batch,
      produced_qty_base: producedQtyBase,
      total_production_cost_minor: totalProductionCostMinor,
    };
  });

  broadcastStockChanges(restaurantId, stockChanges);
  return result;
}

export async function listBatches(
  restaurantId: string,
  filter: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'ALL' = 'ACTIVE'
) {
  const now = new Date();
  const soonDeadline = new Date(
    now.getTime() + EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000
  );

  const batches = await prisma.inventoryBatch.findMany({
    where: {
      restaurant_id: restaurantId,
      ...(filter !== 'ALL' ? { remaining_qty_base: { gt: 0 }, is_expired_written_off: false } : {}),
      ...(filter === 'EXPIRED' ? { expiry_date: { lt: now } } : {}),
      ...(filter === 'EXPIRING_SOON'
        ? { expiry_date: { gte: now, lte: soonDeadline } }
        : {}),
    },
    orderBy: [{ expiry_date: 'asc' }, { received_at: 'asc' }],
    take: 150,
    include: {
      raw_material: {
        select: { id: true, name: true, base_unit: true, category_name: true },
      },
    },
  });

  return batches.map((b) => {
    const baseUnit = b.raw_material.base_unit as InventoryBaseUnit;
    const isExpired = Boolean(b.expiry_date && b.expiry_date < now);
    const isExpiringSoon = Boolean(
      b.expiry_date && b.expiry_date >= now && b.expiry_date <= soonDeadline
    );
    return {
      ...b,
      formatted_remaining: formatBaseQuantity(b.remaining_qty_base, baseUnit),
      remaining_value_minor: computeStockValuationMinor(
        b.remaining_qty_base,
        b.unit_cost_per_base_minor
      ),
      status_flag: b.is_expired_written_off
        ? 'WRITTEN_OFF'
        : b.remaining_qty_base <= 0
          ? 'DEPLETED'
          : isExpired
            ? 'EXPIRED'
            : isExpiringSoon
              ? 'EXPIRING_SOON'
              : 'FRESH',
    };
  });
}

export async function writeOffExpiredBatch(
  restaurantId: string,
  staffId: string,
  batchId: string,
  notes?: string
) {
  const stockChanges: StockChangeNotice[] = [];

  const result = await prisma.$transaction(async (tx) => {
    const batch = await tx.inventoryBatch.findFirst({
      where: { id: batchId, restaurant_id: restaurantId },
      include: { raw_material: true },
    });
    if (!batch) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Batch not found.');
    }
    if (batch.is_expired_written_off || batch.remaining_qty_base <= 0) {
      throw new AppError(
        409,
        ApiErrorCode.INVALID_STATE_TRANSITION,
        'Batch has already been depleted or written off.'
      );
    }

    const qty = batch.remaining_qty_base;
    const { totalCostMinor, stockChanges: changes } =
      await deductMaterialFifoInTx(tx, {
        restaurantId,
        rawMaterialId: batch.raw_material_id,
        qtyBase: qty,
        movementType: StockMovementType.EXPIRED,
        batchId: batch.id,
        notes:
          notes?.trim() ||
          `Expired batch ${batch.batch_number} write-off`,
        actorStaffId: staffId,
      });

    stockChanges.push(...changes);

    const updatedBatch = await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: {
        remaining_qty_base: 0,
        is_expired_written_off: true,
      },
    });

    return { batch: updatedBatch, written_off_cost_minor: totalCostMinor };
  });

  broadcastStockChanges(restaurantId, stockChanges);
  return result;
}

export async function adjustRawMaterialStock(
  restaurantId: string,
  staffId: string,
  input: {
    raw_material_id: string;
    movement_type:
      | typeof StockMovementType.WASTAGE
      | typeof StockMovementType.SPOILAGE
      | typeof StockMovementType.EXPIRED
      | typeof StockMovementType.STAFF_MEAL
      | typeof StockMovementType.THEFT
      | typeof StockMovementType.PHYSICAL_AUDIT;
    quantity: number;
    unit: InventoryInputUnit;
    batch_id?: string | null;
    notes?: string;
  }
) {
  const stockChanges: StockChangeNotice[] = [];

  const result = await prisma.$transaction(async (tx) => {
    const material = await tx.rawMaterial.findFirst({
      where: { id: input.raw_material_id, restaurant_id: restaurantId },
    });
    if (!material) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Raw material not found.');
    }

    const baseUnit = material.base_unit as InventoryBaseUnit;
    ensureCompatibleUnit(input.unit, baseUnit, 'unit');
    const convertedBase = toBaseQuantity(input.quantity, input.unit, baseUnit);

    if (input.movement_type === StockMovementType.PHYSICAL_AUDIT) {
      const delta = convertedBase - material.current_stock_base;
      if (delta === 0) {
        return {
          raw_material_id: material.id,
          delta_base: 0,
          balance_after_base: material.current_stock_base,
        };
      }

      if (delta < 0) {
        const { stockChanges: changes } = await deductMaterialFifoInTx(tx, {
          restaurantId,
          rawMaterialId: material.id,
          qtyBase: Math.abs(delta),
          movementType: StockMovementType.PHYSICAL_AUDIT,
          batchId: input.batch_id ?? null,
          notes: `Physical audit count = ${input.quantity} ${input.unit}. ${input.notes ?? ''}`.trim(),
          actorStaffId: staffId,
        });
        stockChanges.push(...changes);
      } else {
        const costMinor = computeStockValuationMinor(
          delta,
          material.avg_cost_per_base_minor
        );
        await tx.inventoryBatch.create({
          data: {
            restaurant_id: restaurantId,
            raw_material_id: material.id,
            batch_number: `AUDIT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
            initial_qty_base: delta,
            remaining_qty_base: delta,
            unit_cost_per_base_minor: material.avg_cost_per_base_minor,
          },
        });
        await tx.rawMaterial.update({
          where: { id: material.id },
          data: { current_stock_base: convertedBase },
        });
        await tx.stockMovement.create({
          data: {
            restaurant_id: restaurantId,
            raw_material_id: material.id,
            movement_type: StockMovementType.PHYSICAL_AUDIT,
            delta_base: delta,
            balance_after_base: convertedBase,
            unit_cost_per_base_minor: material.avg_cost_per_base_minor,
            total_cost_minor: costMinor,
            notes: `Physical audit surplus = ${input.quantity} ${input.unit}. ${input.notes ?? ''}`.trim(),
            actor_staff_id: staffId,
          },
        });
      }

      return {
        raw_material_id: material.id,
        delta_base: delta,
        balance_after_base: convertedBase,
      };
    }

    // Deduction adjustment (WASTAGE / SPOILAGE / EXPIRED / STAFF_MEAL / THEFT)
    if (convertedBase <= 0) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Deduction quantity must be positive.'
      );
    }

    const { stockChanges: changes } = await deductMaterialFifoInTx(tx, {
      restaurantId,
      rawMaterialId: material.id,
      qtyBase: convertedBase,
      movementType: input.movement_type,
      batchId: input.batch_id ?? null,
      notes: input.notes ?? `${input.movement_type} adjustment`,
      actorStaffId: staffId,
    });
    stockChanges.push(...changes);

    const updated = await tx.rawMaterial.findUniqueOrThrow({
      where: { id: material.id },
      select: { current_stock_base: true },
    });

    return {
      raw_material_id: material.id,
      delta_base: -convertedBase,
      balance_after_base: updated.current_stock_base,
    };
  });

  broadcastStockChanges(restaurantId, stockChanges);
  return result;
}

export async function listStockMovements(
  restaurantId: string,
  filters: {
    rawMaterialId?: string;
    movementType?: StockMovementType;
    limit?: number;
  }
) {
  const movements = await prisma.stockMovement.findMany({
    where: {
      restaurant_id: restaurantId,
      ...(filters.rawMaterialId ? { raw_material_id: filters.rawMaterialId } : {}),
      ...(filters.movementType ? { movement_type: filters.movementType } : {}),
    },
    orderBy: { created_at: 'desc' },
    take: Math.min(250, filters.limit ?? 100),
    include: {
      raw_material: { select: { id: true, name: true, base_unit: true } },
      batch: { select: { id: true, batch_number: true } },
      actor_staff: { select: { id: true, full_name: true } },
      order: { select: { id: true, order_number: true } },
      purchase: { select: { id: true, invoice_number: true } },
    },
  });

  return movements.map((m) => ({
    ...m,
    formatted_delta: `${m.delta_base >= 0 ? '+' : ''}${formatBaseQuantity(
      m.delta_base,
      m.raw_material.base_unit as InventoryBaseUnit
    )}`,
    formatted_balance_after: formatBaseQuantity(
      m.balance_after_base,
      m.raw_material.base_unit as InventoryBaseUnit
    ),
  }));
}
