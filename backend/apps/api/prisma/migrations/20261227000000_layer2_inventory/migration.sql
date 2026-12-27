-- CreateEnum
CREATE TYPE "InventoryBaseUnit" AS ENUM ('GRAM', 'MILLILITER', 'PIECE');

-- CreateEnum
CREATE TYPE "PurchasePaymentStatus" AS ENUM ('PAID', 'PARTIAL', 'CREDIT');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING', 'PURCHASE', 'ORDER_DEDUCT', 'CANCEL_RESTORE', 'WASTAGE', 'SPOILAGE', 'EXPIRED', 'STAFF_MEAL', 'THEFT', 'PHYSICAL_AUDIT', 'PREP_PRODUCTION', 'PREP_CONSUME');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditEntityType" ADD VALUE 'RAW_MATERIAL';
ALTER TYPE "AuditEntityType" ADD VALUE 'PURCHASE';

-- CreateTable
CREATE TABLE "raw_materials" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku_code" TEXT,
    "category_name" TEXT NOT NULL DEFAULT 'General',
    "base_unit" "InventoryBaseUnit" NOT NULL,
    "default_display_unit" TEXT NOT NULL DEFAULT 'g',
    "current_stock_base" INTEGER NOT NULL DEFAULT 0,
    "minimum_threshold_base" INTEGER NOT NULL DEFAULT 0,
    "avg_cost_per_base_minor" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "auto_86_on_zero" BOOLEAN NOT NULL DEFAULT false,
    "is_prep_item" BOOLEAN NOT NULL DEFAULT false,
    "prep_yield_base" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "raw_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "gst_number" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchases" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "purchase_date" TIMESTAMPTZ(6) NOT NULL,
    "discount_minor" INTEGER NOT NULL DEFAULT 0,
    "tax_total_minor" INTEGER NOT NULL DEFAULT 0,
    "grand_total_minor" INTEGER NOT NULL,
    "payment_status" "PurchasePaymentStatus" NOT NULL DEFAULT 'PAID',
    "paid_amount_minor" INTEGER NOT NULL DEFAULT 0,
    "payment_method" TEXT,
    "notes" TEXT,
    "recorded_by_staff_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_items" (
    "id" TEXT NOT NULL,
    "purchase_id" TEXT NOT NULL,
    "raw_material_id" TEXT NOT NULL,
    "input_quantity" DOUBLE PRECISION NOT NULL,
    "input_unit" TEXT NOT NULL,
    "base_quantity" INTEGER NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,
    "tax_bps" INTEGER NOT NULL DEFAULT 0,
    "line_total_minor" INTEGER NOT NULL,
    "batch_number" TEXT,
    "expiry_date" TIMESTAMPTZ(6),

    CONSTRAINT "purchase_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_batches" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "raw_material_id" TEXT NOT NULL,
    "purchase_item_id" TEXT,
    "batch_number" TEXT NOT NULL,
    "initial_qty_base" INTEGER NOT NULL,
    "remaining_qty_base" INTEGER NOT NULL,
    "unit_cost_per_base_minor" DOUBLE PRECISION NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiry_date" TIMESTAMPTZ(6),
    "is_expired_written_off" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_ingredients" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "menu_item_id" TEXT,
    "modifier_option_id" TEXT,
    "parent_prep_material_id" TEXT,
    "raw_material_id" TEXT NOT NULL,
    "quantity_base" INTEGER NOT NULL,
    "display_unit" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "raw_material_id" TEXT NOT NULL,
    "batch_id" TEXT,
    "movement_type" "StockMovementType" NOT NULL,
    "delta_base" INTEGER NOT NULL,
    "balance_after_base" INTEGER NOT NULL,
    "unit_cost_per_base_minor" DOUBLE PRECISION NOT NULL,
    "total_cost_minor" INTEGER NOT NULL,
    "order_id" TEXT,
    "order_item_id" TEXT,
    "purchase_id" TEXT,
    "notes" TEXT,
    "actor_staff_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "raw_materials_restaurant_id_is_active_idx" ON "raw_materials"("restaurant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "raw_materials_restaurant_id_name_key" ON "raw_materials"("restaurant_id", "name");

-- CreateIndex
CREATE INDEX "suppliers_restaurant_id_is_active_idx" ON "suppliers"("restaurant_id", "is_active");

-- CreateIndex
CREATE INDEX "purchases_restaurant_id_purchase_date_idx" ON "purchases"("restaurant_id", "purchase_date");

-- CreateIndex
CREATE INDEX "purchases_supplier_id_idx" ON "purchases"("supplier_id");

-- CreateIndex
CREATE INDEX "purchase_items_purchase_id_idx" ON "purchase_items"("purchase_id");

-- CreateIndex
CREATE INDEX "purchase_items_raw_material_id_idx" ON "purchase_items"("raw_material_id");

-- CreateIndex
CREATE INDEX "inventory_batches_restaurant_id_raw_material_id_remaining_q_idx" ON "inventory_batches"("restaurant_id", "raw_material_id", "remaining_qty_base");

-- CreateIndex
CREATE INDEX "inventory_batches_restaurant_id_expiry_date_idx" ON "inventory_batches"("restaurant_id", "expiry_date");

-- CreateIndex
CREATE INDEX "recipe_ingredients_restaurant_id_menu_item_id_idx" ON "recipe_ingredients"("restaurant_id", "menu_item_id");

-- CreateIndex
CREATE INDEX "recipe_ingredients_restaurant_id_modifier_option_id_idx" ON "recipe_ingredients"("restaurant_id", "modifier_option_id");

-- CreateIndex
CREATE INDEX "recipe_ingredients_restaurant_id_parent_prep_material_id_idx" ON "recipe_ingredients"("restaurant_id", "parent_prep_material_id");

-- CreateIndex
CREATE INDEX "recipe_ingredients_raw_material_id_idx" ON "recipe_ingredients"("raw_material_id");

-- CreateIndex
CREATE INDEX "stock_movements_restaurant_id_created_at_idx" ON "stock_movements"("restaurant_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_raw_material_id_created_at_idx" ON "stock_movements"("raw_material_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_order_id_idx" ON "stock_movements"("order_id");

-- AddForeignKey
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_recorded_by_staff_id_fkey" FOREIGN KEY ("recorded_by_staff_id") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_raw_material_id_fkey" FOREIGN KEY ("raw_material_id") REFERENCES "raw_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_raw_material_id_fkey" FOREIGN KEY ("raw_material_id") REFERENCES "raw_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_purchase_item_id_fkey" FOREIGN KEY ("purchase_item_id") REFERENCES "purchase_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_modifier_option_id_fkey" FOREIGN KEY ("modifier_option_id") REFERENCES "modifier_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_parent_prep_material_id_fkey" FOREIGN KEY ("parent_prep_material_id") REFERENCES "raw_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_raw_material_id_fkey" FOREIGN KEY ("raw_material_id") REFERENCES "raw_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_raw_material_id_fkey" FOREIGN KEY ("raw_material_id") REFERENCES "raw_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "inventory_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_staff_id_fkey" FOREIGN KEY ("actor_staff_id") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
