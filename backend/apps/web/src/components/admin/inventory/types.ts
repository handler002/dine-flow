import type {
  InventoryBaseUnit,
  InventoryInputUnit,
  PurchasePaymentStatus,
  StockMovementType,
} from '@food-platform/shared';

export interface InventorySummaryDTO {
  total_materials: number;
  total_valuation_minor: number;
  low_stock_count: number;
  out_of_stock_count: number;
  expiring_soon_count: number;
  expired_batches_count: number;
  payables_minor: number;
  purchases_30d_minor: number;
  wastage_30d_minor: number;
}

export interface RawMaterialDTO {
  id: string;
  name: string;
  sku_code: string | null;
  category_name: string;
  base_unit: InventoryBaseUnit;
  default_display_unit: InventoryInputUnit;
  current_stock_base: number;
  minimum_threshold_base: number;
  avg_cost_per_base_minor: number;
  auto_86_on_zero: boolean;
  is_prep_item: boolean;
  prep_yield_base: number | null;
  formatted_stock: string;
  formatted_threshold: string;
  valuation_minor: number;
  is_low_stock: boolean;
  prep_sub_ingredients?: Array<{
    id: string;
    raw_material_id: string;
    quantity_base: number;
    display_unit: string;
    raw_material: {
      id: string;
      name: string;
      base_unit: InventoryBaseUnit;
      avg_cost_per_base_minor: number;
    };
  }>;
  _count?: {
    recipe_usages: number;
    batches: number;
  };
}

export interface SupplierDTO {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  gst_number: string | null;
  notes: string | null;
  purchase_count: number;
  total_purchases_minor: number;
  balance_payable_minor: number;
}

export interface PurchaseDTO {
  id: string;
  supplier_id: string;
  invoice_number: string;
  purchase_date: string;
  discount_minor: number;
  tax_total_minor: number;
  grand_total_minor: number;
  payment_status: PurchasePaymentStatus;
  paid_amount_minor: number;
  payment_method: string | null;
  notes: string | null;
  supplier: { id: string; name: string };
  recorded_by_staff?: { id: string; full_name: string } | null;
  items: Array<{
    id: string;
    raw_material_id: string;
    input_quantity: number;
    input_unit: string;
    base_quantity: number;
    unit_price_minor: number;
    tax_bps: number;
    line_total_minor: number;
    batch_number: string | null;
    expiry_date: string | null;
    raw_material: { id: string; name: string; base_unit: InventoryBaseUnit };
  }>;
}

export interface InventoryBatchDTO {
  id: string;
  raw_material_id: string;
  batch_number: string;
  initial_qty_base: number;
  remaining_qty_base: number;
  unit_cost_per_base_minor: number;
  received_at: string;
  expiry_date: string | null;
  is_expired_written_off: boolean;
  formatted_remaining: string;
  remaining_value_minor: number;
  status_flag: 'WRITTEN_OFF' | 'DEPLETED' | 'EXPIRED' | 'EXPIRING_SOON' | 'FRESH';
  raw_material: {
    id: string;
    name: string;
    base_unit: InventoryBaseUnit;
    category_name: string;
  };
}

export interface RecipeIngredientViewDTO {
  id: string;
  raw_material_id: string;
  raw_material_name: string;
  base_unit: InventoryBaseUnit;
  quantity_base: number;
  display_unit: InventoryInputUnit;
  formatted_quantity: string;
  estimated_cost_minor: number;
}

export interface MenuItemRecipeDTO {
  menu_item_id: string;
  name: string;
  category_name: string;
  selling_price_minor: number;
  cogs_minor: number;
  gross_profit_minor: number;
  margin_percent: number | null;
  ingredients: RecipeIngredientViewDTO[];
}

export interface ModifierOptionRecipeDTO {
  modifier_option_id: string;
  group_name: string;
  option_name: string;
  price_delta_minor: number;
  cogs_minor: number;
  ingredients: RecipeIngredientViewDTO[];
}

export interface PrepRecipeDTO {
  raw_material_id: string;
  name: string;
  base_unit: InventoryBaseUnit;
  default_display_unit: InventoryInputUnit;
  prep_yield_base: number | null;
  formatted_yield: string | null;
  batch_cost_minor: number;
  ingredients: RecipeIngredientViewDTO[];
}

export interface RecipesPayloadDTO {
  menu_items: MenuItemRecipeDTO[];
  modifier_options: ModifierOptionRecipeDTO[];
  prep_recipes: PrepRecipeDTO[];
}

export interface StockMovementDTO {
  id: string;
  raw_material_id: string;
  movement_type: StockMovementType;
  delta_base: number;
  balance_after_base: number;
  total_cost_minor: number;
  notes: string | null;
  created_at: string;
  formatted_delta: string;
  formatted_balance_after: string;
  raw_material: { id: string; name: string; base_unit: InventoryBaseUnit };
  batch?: { id: string; batch_number: string } | null;
  actor_staff?: { id: string; full_name: string } | null;
  order?: { id: string; order_number: string } | null;
  purchase?: { id: string; invoice_number: string } | null;
}
