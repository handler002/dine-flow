'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChefHat,
  Download,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { formatMoney, StockMovementType } from '@food-platform/shared';
import { Badge, Button } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';
import { getAdminSession } from '@/lib/admin-auth';
import { downloadProtectedCsv } from '@/lib/admin-csv';
import {
  AdjustmentModal,
  ProducePrepModal,
  PurchaseModal,
  RawMaterialModal,
  RecipeEditorModal,
  SupplierModal,
} from './InventoryModals';
import type {
  InventoryBatchDTO,
  InventorySummaryDTO,
  PurchaseDTO,
  RawMaterialDTO,
  RecipeIngredientViewDTO,
  RecipesPayloadDTO,
  StockMovementDTO,
  SupplierDTO,
} from './types';

type InventoryTab = 'MATERIALS' | 'PURCHASES' | 'RECIPES' | 'BATCHES' | 'LEDGER';
type RecipeSubTab = 'MENU_ITEMS' | 'MODIFIERS' | 'PREP';

export function InventoryWorkspace() {
  const [tab, setTab] = useState<InventoryTab>('MATERIALS');
  const [recipeSubTab, setRecipeSubTab] = useState<RecipeSubTab>('MENU_ITEMS');
  const [batchFilter, setBatchFilter] = useState<
    'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'ALL'
  >('ACTIVE');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [summary, setSummary] = useState<InventorySummaryDTO | null>(null);
  const [materials, setMaterials] = useState<RawMaterialDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [purchases, setPurchases] = useState<PurchaseDTO[]>([]);
  const [batches, setBatches] = useState<InventoryBatchDTO[]>([]);
  const [recipes, setRecipes] = useState<RecipesPayloadDTO | null>(null);
  const [movements, setMovements] = useState<StockMovementDTO[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('ALL');

  // Modals
  const [materialModalOpen, setMaterialModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<RawMaterialDTO | null>(
    null
  );
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [adjustingMaterial, setAdjustingMaterial] =
    useState<RawMaterialDTO | null>(null);
  const [producingPrep, setProducingPrep] = useState<RawMaterialDTO | null>(
    null
  );
  const [recipeTarget, setRecipeTarget] = useState<{
    kind: 'MENU_ITEM' | 'MODIFIER_OPTION' | 'PREP';
    id: string;
    title: string;
    sellingPriceMinor?: number;
    existingIngredients: RecipeIngredientViewDTO[];
  } | null>(null);

  const loadAll = useCallback(async () => {
    const session = getAdminSession();
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const [
        summaryRes,
        materialsRes,
        suppliersRes,
        purchasesRes,
        batchesRes,
        recipesRes,
        movementsRes,
      ] = await Promise.all([
        apiRequest<InventorySummaryDTO>('/api/v1/admin/inventory/summary', {
          bearerToken: session.accessToken,
        }),
        apiRequest<{ materials: RawMaterialDTO[] }>(
          '/api/v1/admin/inventory/raw-materials',
          { bearerToken: session.accessToken }
        ),
        apiRequest<{ suppliers: SupplierDTO[] }>(
          '/api/v1/admin/inventory/suppliers',
          { bearerToken: session.accessToken }
        ),
        apiRequest<{ purchases: PurchaseDTO[] }>(
          '/api/v1/admin/inventory/purchases',
          { bearerToken: session.accessToken }
        ),
        apiRequest<{ batches: InventoryBatchDTO[] }>(
          `/api/v1/admin/inventory/batches?filter=${batchFilter}`,
          { bearerToken: session.accessToken }
        ),
        apiRequest<RecipesPayloadDTO>('/api/v1/admin/inventory/recipes', {
          bearerToken: session.accessToken,
        }),
        apiRequest<{ movements: StockMovementDTO[] }>(
          '/api/v1/admin/inventory/movements',
          { bearerToken: session.accessToken }
        ),
      ]);

      setSummary(summaryRes);
      setMaterials(materialsRes.materials);
      setSuppliers(suppliersRes.suppliers);
      setPurchases(purchasesRes.purchases);
      setBatches(batchesRes.batches);
      setRecipes(recipesRes);
      setMovements(movementsRes.movements);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load inventory workspace.'
      );
    } finally {
      setLoading(false);
    }
  }, [batchFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleWriteOffBatch = async (batch: InventoryBatchDTO) => {
    const session = getAdminSession();
    if (!session) return;
    try {
      await apiRequest(`/api/v1/admin/inventory/batches/${batch.id}/write-off`, {
        method: 'POST',
        bearerToken: session.accessToken,
        body: { notes: `Expired write-off (${batch.batch_number})` },
      });
      showToast(`Wrote off expired batch ${batch.batch_number}.`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to write off batch.'
      );
    }
  };

  const handleSettleBalance = async (purchase: PurchaseDTO) => {
    const session = getAdminSession();
    if (!session) return;
    const balanceMinor = purchase.grand_total_minor - purchase.paid_amount_minor;
    if (balanceMinor <= 0) return;
    try {
      await apiRequest(
        `/api/v1/admin/inventory/purchases/${purchase.id}/payment`,
        {
          method: 'PATCH',
          bearerToken: session.accessToken,
          body: {
            paid_amount_minor: balanceMinor,
            payment_method: 'BANK_TRANSFER',
            notes: 'Settled from Inventory Workspace',
          },
        }
      );
      showToast(`Recorded full payment for ${purchase.invoice_number}.`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Payment update failed.'
      );
    }
  };

  const handleExportMovementsCsv = async () => {
    const session = getAdminSession();
    if (!session) return;
    try {
      await downloadProtectedCsv(
        '/api/v1/admin/inventory/movements?format=csv',
        'inventory-movements.csv',
        session.accessToken
      );
    } catch {
      setError('Failed to download CSV export.');
    }
  };

  const filteredMaterials = useMemo(() => {
    return materials.filter((m) => {
      if (lowStockOnly && !m.is_low_stock) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.category_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [materials, lowStockOnly, searchQuery]);

  const filteredMovements = useMemo(() => {
    if (ledgerTypeFilter === 'ALL') return movements;
    return movements.filter((m) => m.movement_type === ledgerTypeFilter);
  }, [movements, ledgerTypeFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Layer 2 Raw Material Inventory & Recipes
          </h1>
          <p className="text-sm text-slate-500">
            Automatic unit math (kg↔g, L↔ml), FIFO expiry batches, supplier payables, and real-time recipe COGS.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadAll()}
            disabled={loading}
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingMaterial(null);
              setMaterialModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add Material
          </Button>
          <Button
            size="sm"
            disabled={materials.length === 0 || suppliers.length === 0}
            onClick={() => setPurchaseModalOpen(true)}
          >
            <ShoppingCart className="h-4 w-4" /> Record Purchase
          </Button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {toast}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">
            Inventory Valuation
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">
            {formatMoney(summary?.total_valuation_minor ?? 0, 'INR')}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {summary?.total_materials ?? 0} active materials
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">
            Low / Out of Stock
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">
            {(summary?.low_stock_count ?? 0) + (summary?.out_of_stock_count ?? 0)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {summary?.out_of_stock_count ?? 0} zero stock
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">
            FIFO Expiry Alerts
          </p>
          <p className="mt-1 text-2xl font-extrabold text-rose-600">
            {(summary?.expired_batches_count ?? 0) +
              (summary?.expiring_soon_count ?? 0)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {summary?.expired_batches_count ?? 0} expired ·{' '}
            {summary?.expiring_soon_count ?? 0} within 7d
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">
            30-Day Wastage Cost
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">
            {formatMoney(summary?.wastage_30d_minor ?? 0, 'INR')}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Wastage, spoilage & expired
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">
            Supplier Payables
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">
            {formatMoney(summary?.payables_minor ?? 0, 'INR')}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            30d Spend: {formatMoney(summary?.purchases_30d_minor ?? 0, 'INR')}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            ['MATERIALS', 'Materials & Stock'],
            ['PURCHASES', 'Purchases & Suppliers'],
            ['RECIPES', 'Recipes & COGS'],
            ['BATCHES', 'Expiry Batches (FIFO)'],
            ['LEDGER', 'Stock Ledger'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
              tab === key
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: MATERIALS */}
      {tab === 'MATERIALS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search material or category..."
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Show Low / Out of Stock Only
            </label>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Material</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Current Stock</th>
                    <th className="px-4 py-3">Min Threshold</th>
                    <th className="px-4 py-3 text-right">Valuation</th>
                    <th className="px-4 py-3">Flags</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMaterials.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-sm text-slate-500"
                      >
                        <Package className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                        No raw materials yet. Click <strong>Add Material</strong>{' '}
                        above to get started.
                      </td>
                    </tr>
                  ) : (
                    filteredMaterials.map((mat) => (
                      <tr key={mat.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {mat.name}
                          </div>
                          {mat.sku_code && (
                            <div className="text-xs text-slate-400">
                              SKU: {mat.sku_code}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {mat.category_name}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {mat.formatted_stock}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {mat.formatted_threshold}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900">
                          {formatMoney(mat.valuation_minor, 'INR')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {mat.is_low_stock && (
                              <Badge variant="danger">Low Stock</Badge>
                            )}
                            {mat.auto_86_on_zero && (
                              <Badge variant="warning">Auto-86</Badge>
                            )}
                            {mat.is_prep_item && (
                              <Badge variant="info">Prep Sub-Recipe</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            {mat.is_prep_item && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setProducingPrep(mat)}
                              >
                                <ChefHat className="h-3.5 w-3.5" /> Produce
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setAdjustingMaterial(mat)}
                            >
                              Adjust / Audit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingMaterial(mat);
                                setMaterialModalOpen(true);
                              }}
                            >
                              Edit
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PURCHASES & SUPPLIERS */}
      {tab === 'PURCHASES' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Suppliers ({suppliers.length})
              </h2>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setSupplierModalOpen(true)}
              >
                <Plus className="h-4 w-4" /> Add Supplier
              </Button>
            </div>

            {suppliers.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">
                Add at least one supplier before recording purchases.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {suppliers.map((sup) => (
                  <div
                    key={sup.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {sup.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {sup.contact_person || 'No contact'} ·{' '}
                          {sup.phone || 'No phone'}
                        </p>
                      </div>
                      {sup.balance_payable_minor > 0 && (
                        <Badge variant="danger">
                          Due {formatMoney(sup.balance_payable_minor, 'INR')}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {sup.purchase_count} invoices · Total{' '}
                      {formatMoney(sup.total_purchases_minor, 'INR')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-base font-bold text-slate-900">
                Purchase Invoices
              </h2>
              <Button
                size="sm"
                disabled={materials.length === 0 || suppliers.length === 0}
                onClick={() => setPurchaseModalOpen(true)}
              >
                <Plus className="h-4 w-4" /> Record Purchase
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchases.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No purchases recorded yet.
                      </td>
                    </tr>
                  ) : (
                    purchases.map((p) => {
                      const due = p.grand_total_minor - p.paid_amount_minor;
                      return (
                        <tr key={p.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">
                              {p.invoice_number}
                            </p>
                            <p className="text-xs text-slate-500">
                              {new Date(p.purchase_date).toLocaleDateString(
                                'en-IN'
                              )}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {p.supplier.name}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {p.items
                              .map(
                                (it) =>
                                  `${it.raw_material.name} (${it.input_quantity} ${it.input_unit})`
                              )
                              .join(', ')}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-slate-900">
                            {formatMoney(p.grand_total_minor, 'INR')}
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                p.payment_status === 'PAID'
                                  ? 'success'
                                  : p.payment_status === 'PARTIAL'
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {p.payment_status}
                              {due > 0
                                ? ` (Due ${formatMoney(due, 'INR')})`
                                : ''}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {due > 0 && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void handleSettleBalance(p)}
                              >
                                Settle Due
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RECIPES & COGS */}
      {tab === 'RECIPES' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['MENU_ITEMS', 'Dishes / Menu Items'],
                ['MODIFIERS', 'Add-Ons & Size Modifiers'],
                ['PREP', 'Prep Sub-Recipes'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRecipeSubTab(k)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  recipeSubTab === k
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {recipeSubTab === 'MENU_ITEMS' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Dish</th>
                      <th className="px-4 py-3">Mapped Ingredients</th>
                      <th className="px-4 py-3 text-right">Selling</th>
                      <th className="px-4 py-3 text-right">Recipe COGS</th>
                      <th className="px-4 py-3 text-right">Margin</th>
                      <th className="px-4 py-3 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(recipes?.menu_items ?? []).map((item) => (
                      <tr key={item.menu_item_id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {item.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {item.category_name}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {item.ingredients.length === 0
                            ? 'No recipe mapped'
                            : item.ingredients
                                .map(
                                  (ing) =>
                                    `${ing.raw_material_name} (${ing.formatted_quantity})`
                                )
                                .join(', ')}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {formatMoney(item.selling_price_minor, 'INR')}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-700">
                          {item.ingredients.length > 0
                            ? formatMoney(item.cogs_minor, 'INR')
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {item.margin_percent !== null ? (
                            <Badge
                              variant={
                                item.margin_percent >= 60
                                  ? 'success'
                                  : item.margin_percent >= 35
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {formatMoney(item.gross_profit_minor, 'INR')} (
                              {item.margin_percent}%)
                            </Badge>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setRecipeTarget({
                                kind: 'MENU_ITEM',
                                id: item.menu_item_id,
                                title: item.name,
                                sellingPriceMinor: item.selling_price_minor,
                                existingIngredients: item.ingredients,
                              })
                            }
                          >
                            Edit Recipe
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {recipeSubTab === 'MODIFIERS' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Modifier Option</th>
                      <th className="px-4 py-3">Mapped Ingredients</th>
                      <th className="px-4 py-3 text-right">Add-On Price</th>
                      <th className="px-4 py-3 text-right">COGS</th>
                      <th className="px-4 py-3 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(recipes?.modifier_options ?? []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-sm text-slate-500"
                        >
                          No modifier options created yet in Menu Builder.
                        </td>
                      </tr>
                    ) : (
                      (recipes?.modifier_options ?? []).map((opt) => (
                        <tr key={opt.modifier_option_id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">
                              {opt.option_name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {opt.group_name}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {opt.ingredients.length === 0
                              ? 'No extra ingredients mapped'
                              : opt.ingredients
                                  .map(
                                    (i) =>
                                      `${i.raw_material_name} (${i.formatted_quantity})`
                                  )
                                  .join(', ')}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold">
                            +{formatMoney(opt.price_delta_minor, 'INR')}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold">
                            {opt.ingredients.length > 0
                              ? formatMoney(opt.cogs_minor, 'INR')
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setRecipeTarget({
                                  kind: 'MODIFIER_OPTION',
                                  id: opt.modifier_option_id,
                                  title: `${opt.group_name}: ${opt.option_name}`,
                                  sellingPriceMinor: opt.price_delta_minor,
                                  existingIngredients: opt.ingredients,
                                })
                              }
                            >
                              Edit Recipe
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {recipeSubTab === 'PREP' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Prep Item</th>
                      <th className="px-4 py-3">Batch Yield</th>
                      <th className="px-4 py-3">Sub-Ingredients</th>
                      <th className="px-4 py-3 text-right">Est. Batch Cost</th>
                      <th className="px-4 py-3 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(recipes?.prep_recipes ?? []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-sm text-slate-500"
                        >
                          No prep items yet. Mark a material as{' '}
                          <strong>In-house Prep Sub-Recipe</strong> when adding
                          it.
                        </td>
                      </tr>
                    ) : (
                      (recipes?.prep_recipes ?? []).map((prep) => (
                        <tr key={prep.raw_material_id}>
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {prep.name}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {prep.formatted_yield || 'Yield not set'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {prep.ingredients.length === 0
                              ? 'No ingredients mapped'
                              : prep.ingredients
                                  .map(
                                    (i) =>
                                      `${i.raw_material_name} (${i.formatted_quantity})`
                                  )
                                  .join(', ')}
                          </td>
                          <td className="px-4 py-3 text-right font-bold">
                            {formatMoney(prep.batch_cost_minor, 'INR')}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setRecipeTarget({
                                  kind: 'PREP',
                                  id: prep.raw_material_id,
                                  title: `${prep.name} Sub-Recipe`,
                                  existingIngredients: prep.ingredients,
                                })
                              }
                            >
                              Edit Sub-Recipe
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: FIFO EXPIRY BATCHES */}
      {tab === 'BATCHES' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['ACTIVE', 'Active Stock'],
                ['EXPIRING_SOON', 'Expiring Soon (7d)'],
                ['EXPIRED', 'Expired'],
                ['ALL', 'All History'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setBatchFilter(k)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  batchFilter === k
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Batch #</th>
                    <th className="px-4 py-3">Material</th>
                    <th className="px-4 py-3">Remaining</th>
                    <th className="px-4 py-3">Expiry Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Value</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batches.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No batches match this filter.
                      </td>
                    </tr>
                  ) : (
                    batches.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {b.batch_number}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {b.raw_material.name}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {b.formatted_remaining}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {b.expiry_date
                            ? new Date(b.expiry_date).toLocaleDateString('en-IN')
                            : 'No expiry'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              b.status_flag === 'EXPIRED'
                                ? 'danger'
                                : b.status_flag === 'EXPIRING_SOON'
                                  ? 'warning'
                                  : b.status_flag === 'FRESH'
                                    ? 'success'
                                    : 'neutral'
                            }
                          >
                            {b.status_flag.replace('_', ' ')}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {formatMoney(b.remaining_value_minor, 'INR')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!b.is_expired_written_off && b.remaining_qty_base > 0 && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void handleWriteOffBatch(b)}
                            >
                              <AlertTriangle className="h-3.5 w-3.5" /> Write Off
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: IMMUTABLE STOCK LEDGER */}
      {tab === 'LEDGER' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={ledgerTypeFilter}
              onChange={(e) => setLedgerTypeFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="ALL">All Movement Types</option>
              {Object.values(StockMovementType).map((mt) => (
                <option key={mt} value={mt}>
                  {mt}
                </option>
              ))}
            </select>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleExportMovementsCsv()}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Material</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Delta</th>
                    <th className="px-4 py-3">Balance After</th>
                    <th className="px-4 py-3 text-right">Cost</th>
                    <th className="px-4 py-3">Notes / Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMovements.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        <Trash2 className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                        No stock movements logged yet.
                      </td>
                    </tr>
                  ) : (
                    filteredMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {new Date(m.created_at).toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {m.raw_material.name}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              m.delta_base >= 0
                                ? 'success'
                                : m.movement_type === 'WASTAGE' ||
                                    m.movement_type === 'EXPIRED' ||
                                    m.movement_type === 'THEFT'
                                  ? 'danger'
                                  : 'neutral'
                            }
                          >
                            {m.movement_type}
                          </Badge>
                        </td>
                        <td
                          className={`px-4 py-3 font-semibold ${
                            m.delta_base >= 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {m.formatted_delta}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {m.formatted_balance_after}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {formatMoney(m.total_cost_minor, 'INR')}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {m.notes || '—'}
                          {m.order?.order_number
                            ? ` · #${m.order.order_number}`
                            : ''}
                          {m.batch?.batch_number
                            ? ` · Batch ${m.batch.batch_number}`
                            : ''}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <RawMaterialModal
        open={materialModalOpen}
        editing={editingMaterial}
        onClose={() => setMaterialModalOpen(false)}
        onSaved={() => {
          showToast(
            editingMaterial ? 'Raw material updated.' : 'Raw material added.'
          );
          void loadAll();
        }}
      />

      <SupplierModal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        onSaved={() => {
          showToast('Supplier added.');
          void loadAll();
        }}
      />

      <PurchaseModal
        open={purchaseModalOpen}
        materials={materials}
        suppliers={suppliers}
        onClose={() => setPurchaseModalOpen(false)}
        onSaved={() => {
          showToast('Purchase saved & FIFO batches created.');
          void loadAll();
        }}
      />

      <AdjustmentModal
        open={Boolean(adjustingMaterial)}
        material={adjustingMaterial}
        batches={batches}
        onClose={() => setAdjustingMaterial(null)}
        onSaved={() => {
          showToast('Stock adjustment logged.');
          void loadAll();
        }}
      />

      <RecipeEditorModal
        open={Boolean(recipeTarget)}
        target={recipeTarget}
        materials={materials}
        onClose={() => setRecipeTarget(null)}
        onSaved={() => {
          showToast('Recipe & COGS saved.');
          void loadAll();
        }}
      />

      <ProducePrepModal
        open={Boolean(producingPrep)}
        material={producingPrep}
        onClose={() => setProducingPrep(null)}
        onSaved={() => {
          showToast('Prep batch produced & raw ingredients deducted.');
          void loadAll();
        }}
      />
    </div>
  );
}
