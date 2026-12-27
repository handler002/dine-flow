import { z } from 'zod';
import {
  InventoryBaseUnit,
  InventoryInputUnit,
  PurchasePaymentStatus,
  StockMovementType,
} from '../constants/enums.js';
import { isUnitCompatibleWithBase } from '../utils/inventory-units.js';

const inputUnitEnum = z.enum([
  InventoryInputUnit.G,
  InventoryInputUnit.KG,
  InventoryInputUnit.ML,
  InventoryInputUnit.L,
  InventoryInputUnit.PCS,
  InventoryInputUnit.DOZEN,
]);

const baseUnitEnum = z.enum([
  InventoryBaseUnit.GRAM,
  InventoryBaseUnit.MILLILITER,
  InventoryBaseUnit.PIECE,
]);

export const createRawMaterialSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    sku_code: z.string().trim().max(40).nullable().optional(),
    category_name: z.string().trim().min(1).max(80).default('General'),
    base_unit: baseUnitEnum,
    default_display_unit: inputUnitEnum.optional(),
    opening_stock_qty: z.number().min(0).default(0),
    opening_stock_unit: inputUnitEnum.optional(),
    opening_unit_cost_minor: z.number().int().min(0).default(0),
    opening_expiry_date: z.string().datetime().nullable().optional(),
    minimum_threshold_qty: z.number().min(0).default(0),
    minimum_threshold_unit: inputUnitEnum.optional(),
    auto_86_on_zero: z.boolean().default(false),
    is_prep_item: z.boolean().default(false),
    prep_yield_qty: z.number().positive().nullable().optional(),
    prep_yield_unit: inputUnitEnum.nullable().optional(),
  })
  .superRefine((val, ctx) => {
    const checkUnit = (unit: InventoryInputUnit | undefined, path: string) => {
      if (unit && !isUnitCompatibleWithBase(unit, val.base_unit)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [path],
          message: `Unit "${unit}" does not match base unit "${val.base_unit}".`,
        });
      }
    };
    checkUnit(val.default_display_unit, 'default_display_unit');
    checkUnit(val.opening_stock_unit, 'opening_stock_unit');
    checkUnit(val.minimum_threshold_unit, 'minimum_threshold_unit');
    if (val.prep_yield_unit) {
      checkUnit(val.prep_yield_unit, 'prep_yield_unit');
    }
    if (val.opening_stock_qty > 0 && val.opening_unit_cost_minor <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['opening_unit_cost_minor'],
        message:
          'Opening unit cost is required when opening stock is greater than 0.',
      });
    }
  });

export const updateRawMaterialSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  sku_code: z.string().trim().max(40).nullable().optional(),
  category_name: z.string().trim().min(1).max(80).optional(),
  default_display_unit: inputUnitEnum.optional(),
  minimum_threshold_qty: z.number().min(0).optional(),
  minimum_threshold_unit: inputUnitEnum.optional(),
  auto_86_on_zero: z.boolean().optional(),
  is_prep_item: z.boolean().optional(),
  prep_yield_qty: z.number().positive().nullable().optional(),
  prep_yield_unit: inputUnitEnum.nullable().optional(),
  is_active: z.boolean().optional(),
});

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contact_person: z.string().trim().max(100).nullable().optional(),
  phone: z.string().trim().max(25).nullable().optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  gst_number: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});

export const updateSupplierSchema = createSupplierSchema.partial().extend({
  is_active: z.boolean().optional(),
});

export const purchaseLineInputSchema = z.object({
  raw_material_id: z.string().min(1),
  quantity: z.number().positive(),
  unit: inputUnitEnum,
  unit_price_minor: z.number().int().min(0),
  tax_bps: z.number().int().min(0).max(5000).default(0),
  batch_number: z.string().trim().max(60).nullable().optional(),
  expiry_date: z.string().datetime().nullable().optional(),
});

export const createPurchaseSchema = z
  .object({
    supplier_id: z.string().min(1),
    invoice_number: z.string().trim().min(1).max(80),
    purchase_date: z.string().datetime().optional(),
    discount_minor: z.number().int().min(0).default(0),
    payment_status: z.enum([
      PurchasePaymentStatus.PAID,
      PurchasePaymentStatus.PARTIAL,
      PurchasePaymentStatus.CREDIT,
    ]),
    paid_amount_minor: z.number().int().min(0).default(0),
    payment_method: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    items: z.array(purchaseLineInputSchema).min(1),
  })
  .superRefine((val, ctx) => {
    if (
      val.payment_status === PurchasePaymentStatus.PARTIAL &&
      val.paid_amount_minor <= 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paid_amount_minor'],
        message: 'Paid amount must be greater than 0 for PARTIAL payment.',
      });
    }
  });

export const recordPurchasePaymentSchema = z.object({
  paid_amount_minor: z.number().int().positive(),
  payment_method: z.string().trim().min(1).max(40).default('BANK_TRANSFER'),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const recipeIngredientLineSchema = z.object({
  raw_material_id: z.string().min(1),
  quantity: z.number().positive(),
  unit: inputUnitEnum,
});

export const upsertRecipeSchema = z.object({
  ingredients: z.array(recipeIngredientLineSchema),
});

export const producePrepBatchSchema = z.object({
  batch_multiplier: z.number().positive().default(1),
  batch_number: z.string().trim().max(60).nullable().optional(),
  expiry_date: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const manualAdjustmentTypeEnum = z.enum([
  StockMovementType.WASTAGE,
  StockMovementType.SPOILAGE,
  StockMovementType.EXPIRED,
  StockMovementType.STAFF_MEAL,
  StockMovementType.THEFT,
  StockMovementType.PHYSICAL_AUDIT,
]);

export const stockAdjustmentSchema = z
  .object({
    raw_material_id: z.string().min(1),
    movement_type: manualAdjustmentTypeEnum,
    quantity: z.number().min(0),
    unit: inputUnitEnum,
    batch_id: z.string().nullable().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.movement_type !== StockMovementType.PHYSICAL_AUDIT &&
      val.quantity <= 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'Adjustment quantity must be greater than 0.',
      });
    }
    if (
      (val.movement_type === StockMovementType.THEFT ||
        val.movement_type === StockMovementType.PHYSICAL_AUDIT) &&
      (!val.notes || val.notes.trim().length < 3)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message:
          'Mandatory notes (min 3 characters) are required for Theft and Physical Audit adjustments.',
      });
    }
  });
