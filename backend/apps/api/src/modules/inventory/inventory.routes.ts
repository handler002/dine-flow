import {
  createPurchaseSchema,
  createRawMaterialSchema,
  createSupplierSchema,
  PageKey,
  producePrepBatchSchema,
  recordPurchasePaymentSchema,
  stockAdjustmentSchema,
  StockMovementType,
  updateRawMaterialSchema,
  upsertRecipeSchema,
} from '@food-platform/shared';
import { StockMovementType as PrismaStockMovementType } from '@prisma/client';
import { Router } from 'express';
import { requireManager, requirePageAccess } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { buildCsv } from '../reports/reports.service.js';
import {
  adjustRawMaterialStock,
  createPurchase,
  createRawMaterial,
  createSupplier,
  getInventorySummary,
  listBatches,
  listPurchases,
  listRawMaterials,
  listRecipesAndCogs,
  listStockMovements,
  listSuppliers,
  producePrepBatch,
  recordPurchasePayment,
  updateRawMaterial,
  upsertMenuItemRecipe,
  upsertModifierOptionRecipe,
  upsertPrepRecipe,
  writeOffExpiredBatch,
} from './inventory.service.js';

export const adminInventoryRouter = Router();
adminInventoryRouter.use(requireManager, requirePageAccess(PageKey.INVENTORY));

adminInventoryRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const data = await getInventorySummary(req.staff!.restaurant_id);
    res.status(200).json(data);
  })
);

adminInventoryRouter.get(
  '/raw-materials',
  asyncHandler(async (req, res) => {
    const materials = await listRawMaterials(req.staff!.restaurant_id);
    res.status(200).json({ materials });
  })
);

adminInventoryRouter.post(
  '/raw-materials',
  asyncHandler(async (req, res) => {
    const input = createRawMaterialSchema.parse(req.body);
    const material = await createRawMaterial(
      req.staff!.restaurant_id,
      req.staff!.id,
      input
    );
    res.status(201).json({ material });
  })
);

adminInventoryRouter.patch(
  '/raw-materials/:id',
  asyncHandler(async (req, res) => {
    const input = updateRawMaterialSchema.parse(req.body);
    const material = await updateRawMaterial(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ material });
  })
);

adminInventoryRouter.post(
  '/raw-materials/:id/produce-prep',
  asyncHandler(async (req, res) => {
    const input = producePrepBatchSchema.parse(req.body);
    const data = await producePrepBatch(
      req.staff!.restaurant_id,
      req.staff!.id,
      String(req.params.id),
      input
    );
    res.status(201).json(data);
  })
);

adminInventoryRouter.get(
  '/suppliers',
  asyncHandler(async (req, res) => {
    const suppliers = await listSuppliers(req.staff!.restaurant_id);
    res.status(200).json({ suppliers });
  })
);

adminInventoryRouter.post(
  '/suppliers',
  asyncHandler(async (req, res) => {
    const input = createSupplierSchema.parse(req.body);
    const supplier = await createSupplier(req.staff!.restaurant_id, input);
    res.status(201).json({ supplier });
  })
);

adminInventoryRouter.get(
  '/purchases',
  asyncHandler(async (req, res) => {
    const purchases = await listPurchases(req.staff!.restaurant_id);
    res.status(200).json({ purchases });
  })
);

adminInventoryRouter.post(
  '/purchases',
  asyncHandler(async (req, res) => {
    const input = createPurchaseSchema.parse(req.body);
    const purchase = await createPurchase(
      req.staff!.restaurant_id,
      req.staff!.id,
      input
    );
    res.status(201).json({ purchase });
  })
);

adminInventoryRouter.patch(
  '/purchases/:id/payment',
  asyncHandler(async (req, res) => {
    const input = recordPurchasePaymentSchema.parse(req.body);
    const purchase = await recordPurchasePayment(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ purchase });
  })
);

adminInventoryRouter.get(
  '/recipes',
  asyncHandler(async (req, res) => {
    const data = await listRecipesAndCogs(req.staff!.restaurant_id);
    res.status(200).json(data);
  })
);

adminInventoryRouter.put(
  '/recipes/menu-item/:menuItemId',
  asyncHandler(async (req, res) => {
    const input = upsertRecipeSchema.parse(req.body);
    const data = await upsertMenuItemRecipe(
      req.staff!.restaurant_id,
      String(req.params.menuItemId),
      input.ingredients
    );
    res.status(200).json(data);
  })
);

adminInventoryRouter.put(
  '/recipes/modifier-option/:modifierOptionId',
  asyncHandler(async (req, res) => {
    const input = upsertRecipeSchema.parse(req.body);
    const data = await upsertModifierOptionRecipe(
      req.staff!.restaurant_id,
      String(req.params.modifierOptionId),
      input.ingredients
    );
    res.status(200).json(data);
  })
);

adminInventoryRouter.put(
  '/recipes/prep/:rawMaterialId',
  asyncHandler(async (req, res) => {
    const input = upsertRecipeSchema.parse(req.body);
    const data = await upsertPrepRecipe(
      req.staff!.restaurant_id,
      String(req.params.rawMaterialId),
      input.ingredients
    );
    res.status(200).json(data);
  })
);

adminInventoryRouter.get(
  '/batches',
  asyncHandler(async (req, res) => {
    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'ACTIVE';
    const filter =
      rawFilter === 'EXPIRING_SOON' ||
      rawFilter === 'EXPIRED' ||
      rawFilter === 'ALL'
        ? rawFilter
        : 'ACTIVE';
    const batches = await listBatches(req.staff!.restaurant_id, filter);
    res.status(200).json({ batches });
  })
);

adminInventoryRouter.post(
  '/batches/:id/write-off',
  asyncHandler(async (req, res) => {
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;
    const data = await writeOffExpiredBatch(
      req.staff!.restaurant_id,
      req.staff!.id,
      String(req.params.id),
      notes
    );
    res.status(200).json(data);
  })
);

adminInventoryRouter.post(
  '/adjustments',
  asyncHandler(async (req, res) => {
    const input = stockAdjustmentSchema.parse(req.body);
    const data = await adjustRawMaterialStock(
      req.staff!.restaurant_id,
      req.staff!.id,
      input
    );
    res.status(201).json(data);
  })
);

adminInventoryRouter.get(
  '/movements',
  asyncHandler(async (req, res) => {
    const rawMaterialId =
      typeof req.query.raw_material_id === 'string'
        ? req.query.raw_material_id
        : undefined;
    const mt =
      typeof req.query.movement_type === 'string' &&
      Object.values(StockMovementType).includes(
        req.query.movement_type as StockMovementType
      )
        ? (req.query.movement_type as PrismaStockMovementType)
        : undefined;
    const movements = await listStockMovements(req.staff!.restaurant_id, {
      rawMaterialId,
      movementType: mt,
    });

    if (req.query.format === 'csv') {
      const csv = buildCsv(
        [
          'Timestamp',
          'Material',
          'Movement Type',
          'Batch',
          'Delta',
          'Balance After',
          'Cost (INR)',
          'Notes',
          'Actor',
        ],
        movements.map((m) => [
          m.created_at.toISOString(),
          m.raw_material.name,
          m.movement_type,
          m.batch?.batch_number ?? '',
          m.formatted_delta,
          m.formatted_balance_after,
          (m.total_cost_minor / 100).toFixed(2),
          m.notes ?? '',
          m.actor_staff?.full_name ?? 'System',
        ])
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="inventory-movements.csv"'
      );
      res.status(200).send(csv);
      return;
    }

    res.status(200).json({ movements });
  })
);
