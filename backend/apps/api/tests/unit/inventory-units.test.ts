import { describe, expect, it } from 'vitest';
import {
  computeCostPerBaseUnitMinor,
  computeStockValuationMinor,
  createRawMaterialSchema,
  formatBaseQuantity,
  fromBaseQuantity,
  InventoryBaseUnit,
  stockAdjustmentSchema,
  StockMovementType,
  toBaseQuantity,
} from '@food-platform/shared';

describe('Layer 2 Inventory Unit Conversions & Validation', () => {
  it('converts weight, volume, and count units into exact base integers', () => {
    expect(toBaseQuantity(10, 'kg', InventoryBaseUnit.GRAM)).toBe(10000);
    expect(toBaseQuantity(0.125, 'kg', InventoryBaseUnit.GRAM)).toBe(125);
    expect(toBaseQuantity(2.5, 'l', InventoryBaseUnit.MILLILITER)).toBe(2500);
    expect(toBaseQuantity(3, 'dozen', InventoryBaseUnit.PIECE)).toBe(36);
    expect(fromBaseQuantity(1500, 'kg')).toBe(1.5);
  });

  it('rejects incompatible measurement units', () => {
    expect(() =>
      toBaseQuantity(5, 'l', InventoryBaseUnit.GRAM)
    ).toThrow(/incompatible/i);
    expect(() =>
      computeCostPerBaseUnitMinor(40000, 'pcs', InventoryBaseUnit.MILLILITER)
    ).toThrow(/incompatible/i);
  });

  it('computes fractional paise-per-gram cost and stock valuation without truncation loss', () => {
    // ₹35.00/kg flour = 3500 paise / 1000 g = 3.5 paise/g
    const perGram = computeCostPerBaseUnitMinor(
      3500,
      'kg',
      InventoryBaseUnit.GRAM
    );
    expect(perGram).toBeCloseTo(3.5, 6);
    // 250 g of flour = 875 paise = ₹8.75
    expect(computeStockValuationMinor(250, perGram)).toBe(875);
  });

  it('formats quantities cleanly across small and large scales', () => {
    expect(formatBaseQuantity(10000, InventoryBaseUnit.GRAM)).toContain('10 kg');
    expect(formatBaseQuantity(250, InventoryBaseUnit.GRAM)).toBe('250 g');
    expect(formatBaseQuantity(2500, InventoryBaseUnit.MILLILITER)).toContain('2.5 L');
  });

  it('enforces opening unit cost when opening stock > 0 and mandatory notes for Theft/Audit', () => {
    const missingCost = createRawMaterialSchema.safeParse({
      name: 'Butter',
      base_unit: InventoryBaseUnit.GRAM,
      opening_stock_qty: 2,
      opening_stock_unit: 'kg',
      opening_unit_cost_minor: 0,
    });
    expect(missingCost.success).toBe(false);

    const theftNoNote = stockAdjustmentSchema.safeParse({
      raw_material_id: 'mat1',
      movement_type: StockMovementType.THEFT,
      quantity: 1,
      unit: 'kg',
      notes: '',
    });
    expect(theftNoNote.success).toBe(false);

    const auditValid = stockAdjustmentSchema.safeParse({
      raw_material_id: 'mat1',
      movement_type: StockMovementType.PHYSICAL_AUDIT,
      quantity: 4.5,
      unit: 'kg',
      notes: 'Night closing physical weigh-in',
    });
    expect(auditValid.success).toBe(true);
  });
});
