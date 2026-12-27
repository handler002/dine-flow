import { InventoryBaseUnit, InventoryInputUnit } from '../constants/enums.js';

export const UNIT_CONVERSION_MAP: Record<
  InventoryInputUnit,
  { baseUnit: InventoryBaseUnit; multiplier: number; label: string }
> = {
  g: { baseUnit: InventoryBaseUnit.GRAM, multiplier: 1, label: 'g' },
  kg: { baseUnit: InventoryBaseUnit.GRAM, multiplier: 1000, label: 'kg' },
  ml: { baseUnit: InventoryBaseUnit.MILLILITER, multiplier: 1, label: 'ml' },
  l: { baseUnit: InventoryBaseUnit.MILLILITER, multiplier: 1000, label: 'L' },
  pcs: { baseUnit: InventoryBaseUnit.PIECE, multiplier: 1, label: 'pcs' },
  dozen: { baseUnit: InventoryBaseUnit.PIECE, multiplier: 12, label: 'dozen' },
};

export const ALLOWED_INPUT_UNITS_BY_BASE: Record<
  InventoryBaseUnit,
  readonly InventoryInputUnit[]
> = {
  [InventoryBaseUnit.GRAM]: ['g', 'kg'],
  [InventoryBaseUnit.MILLILITER]: ['ml', 'l'],
  [InventoryBaseUnit.PIECE]: ['pcs', 'dozen'],
};

export const BASE_UNIT_SHORT_LABEL: Record<InventoryBaseUnit, string> = {
  [InventoryBaseUnit.GRAM]: 'g',
  [InventoryBaseUnit.MILLILITER]: 'ml',
  [InventoryBaseUnit.PIECE]: 'pcs',
};

/**
 * Checks whether an input unit (`kg`, `g`, `l`, `ml`, `pcs`, `dozen`) belongs to a material's base unit family.
 */
export function isUnitCompatibleWithBase(
  unit: InventoryInputUnit,
  expectedBaseUnit: InventoryBaseUnit
): boolean {
  return UNIT_CONVERSION_MAP[unit].baseUnit === expectedBaseUnit;
}

/**
 * Converts a purchase or recipe quantity into integer base units (`g`, `ml`, `pcs`).
 */
export function toBaseQuantity(
  quantity: number,
  unit: InventoryInputUnit,
  expectedBaseUnit?: InventoryBaseUnit
): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error('Quantity must be a non-negative finite number.');
  }
  const spec = UNIT_CONVERSION_MAP[unit];
  if (expectedBaseUnit && spec.baseUnit !== expectedBaseUnit) {
    throw new Error(
      `Unit "${unit}" is incompatible with base unit "${expectedBaseUnit}".`
    );
  }
  return Math.round(quantity * spec.multiplier);
}

/**
 * Converts integer base units back into the requested display unit.
 */
export function fromBaseQuantity(
  baseQty: number,
  unit: InventoryInputUnit
): number {
  const spec = UNIT_CONVERSION_MAP[unit];
  return Number((baseQty / spec.multiplier).toFixed(3));
}

/**
 * Converts a price per input unit (in minor currency units, e.g. paise/kg)
 * into exact floating-point minor currency per 1 base unit (e.g. paise/g).
 */
export function computeCostPerBaseUnitMinor(
  unitPriceMinor: number,
  inputUnit: InventoryInputUnit,
  expectedBaseUnit?: InventoryBaseUnit
): number {
  if (!Number.isFinite(unitPriceMinor) || unitPriceMinor < 0) {
    throw new Error('Unit price must be non-negative.');
  }
  const spec = UNIT_CONVERSION_MAP[inputUnit];
  if (expectedBaseUnit && spec.baseUnit !== expectedBaseUnit) {
    throw new Error(
      `Unit "${inputUnit}" is incompatible with base unit "${expectedBaseUnit}".`
    );
  }
  return unitPriceMinor / spec.multiplier;
}

/**
 * Computes integer minor currency value for a quantity of base units.
 */
export function computeStockValuationMinor(
  baseQty: number,
  costPerBaseUnitMinor: number
): number {
  if (!Number.isFinite(baseQty) || !Number.isFinite(costPerBaseUnitMinor)) {
    return 0;
  }
  return Math.round(baseQty * costPerBaseUnitMinor);
}

/**
 * Formats base stock cleanly for display, showing larger units (`kg`, `L`) when >= 1,000.
 */
export function formatBaseQuantity(
  baseQty: number,
  baseUnit: InventoryBaseUnit
): string {
  const abs = Math.abs(baseQty);
  if (baseUnit === InventoryBaseUnit.GRAM) {
    if (abs >= 1000) {
      return `${Number((baseQty / 1000).toFixed(2))} kg (${baseQty.toLocaleString('en-IN')} g)`;
    }
    return `${baseQty.toLocaleString('en-IN')} g`;
  }
  if (baseUnit === InventoryBaseUnit.MILLILITER) {
    if (abs >= 1000) {
      return `${Number((baseQty / 1000).toFixed(2))} L (${baseQty.toLocaleString('en-IN')} ml)`;
    }
    return `${baseQty.toLocaleString('en-IN')} ml`;
  }
  return `${baseQty.toLocaleString('en-IN')} pcs`;
}
