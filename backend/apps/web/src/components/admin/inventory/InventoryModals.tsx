'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  ALLOWED_INPUT_UNITS_BY_BASE,
  computeCostPerBaseUnitMinor,
  computeStockValuationMinor,
  formatMoney,
  fromBaseQuantity,
  InventoryBaseUnit,
  type InventoryInputUnit,
  PurchasePaymentStatus,
  StockMovementType,
  toBaseQuantity,
} from '@food-platform/shared';
import { Button, Modal } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';
import { getAdminSession } from '@/lib/admin-auth';
import type {
  InventoryBatchDTO,
  RawMaterialDTO,
  RecipeIngredientViewDTO,
  SupplierDTO,
} from './types';

function unitsForBase(baseUnit: InventoryBaseUnit): readonly InventoryInputUnit[] {
  return ALLOWED_INPUT_UNITS_BY_BASE[baseUnit];
}

export function RawMaterialModal({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: RawMaterialDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [categoryName, setCategoryName] = useState('Dairy');
  const [baseUnit, setBaseUnit] = useState<InventoryBaseUnit>(
    InventoryBaseUnit.GRAM
  );
  const [displayUnit, setDisplayUnit] = useState<InventoryInputUnit>('kg');
  const [openingQty, setOpeningQty] = useState('0');
  const [openingUnit, setOpeningUnit] = useState<InventoryInputUnit>('kg');
  const [openingUnitCostRs, setOpeningUnitCostRs] = useState('0');
  const [openingExpiry, setOpeningExpiry] = useState('');
  const [minThresholdQty, setMinThresholdQty] = useState('1');
  const [minThresholdUnit, setMinThresholdUnit] =
    useState<InventoryInputUnit>('kg');
  const [auto86, setAuto86] = useState(false);
  const [isPrepItem, setIsPrepItem] = useState(false);
  const [prepYieldQty, setPrepYieldQty] = useState('5');
  const [prepYieldUnit, setPrepYieldUnit] = useState<InventoryInputUnit>('l');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setName(editing.name);
      setSkuCode(editing.sku_code ?? '');
      setCategoryName(editing.category_name);
      setBaseUnit(editing.base_unit);
      setDisplayUnit(editing.default_display_unit);
      setMinThresholdQty(
        String(
          fromBaseQuantity(
            editing.minimum_threshold_base,
            editing.default_display_unit
          )
        )
      );
      setMinThresholdUnit(editing.default_display_unit);
      setAuto86(editing.auto_86_on_zero);
      setIsPrepItem(editing.is_prep_item);
      setPrepYieldQty(
        editing.prep_yield_base
          ? String(
              fromBaseQuantity(
                editing.prep_yield_base,
                editing.default_display_unit
              )
            )
          : '1'
      );
      setPrepYieldUnit(editing.default_display_unit);
    } else {
      setName('');
      setSkuCode('');
      setCategoryName('General');
      setBaseUnit(InventoryBaseUnit.GRAM);
      setDisplayUnit('kg');
      setOpeningQty('0');
      setOpeningUnit('kg');
      setOpeningUnitCostRs('0');
      setOpeningExpiry('');
      setMinThresholdQty('1');
      setMinThresholdUnit('kg');
      setAuto86(false);
      setIsPrepItem(false);
      setPrepYieldQty('5');
      setPrepYieldUnit('kg');
    }
  }, [open, editing]);

  const compatibleUnits = unitsForBase(baseUnit);

  const handleBaseUnitChange = (next: InventoryBaseUnit) => {
    setBaseUnit(next);
    const preferred: InventoryInputUnit =
      next === InventoryBaseUnit.GRAM
        ? 'kg'
        : next === InventoryBaseUnit.MILLILITER
          ? 'l'
          : 'pcs';
    setDisplayUnit(preferred);
    setOpeningUnit(preferred);
    setMinThresholdUnit(preferred);
    setPrepYieldUnit(preferred);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;

    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await apiRequest(`/api/v1/admin/inventory/raw-materials/${editing.id}`, {
          method: 'PATCH',
          bearerToken: session.accessToken,
          body: {
            name: name.trim(),
            sku_code: skuCode.trim() || null,
            category_name: categoryName.trim() || 'General',
            default_display_unit: displayUnit,
            minimum_threshold_qty: Number(minThresholdQty) || 0,
            minimum_threshold_unit: minThresholdUnit,
            auto_86_on_zero: auto86,
            is_prep_item: isPrepItem,
            prep_yield_qty: isPrepItem ? Number(prepYieldQty) || 1 : null,
            prep_yield_unit: isPrepItem ? prepYieldUnit : null,
          },
        });
      } else {
        const openingNum = Number(openingQty) || 0;
        const unitCostMinor = Math.round((Number(openingUnitCostRs) || 0) * 100);
        await apiRequest('/api/v1/admin/inventory/raw-materials', {
          method: 'POST',
          bearerToken: session.accessToken,
          body: {
            name: name.trim(),
            sku_code: skuCode.trim() || null,
            category_name: categoryName.trim() || 'General',
            base_unit: baseUnit,
            default_display_unit: displayUnit,
            opening_stock_qty: openingNum,
            opening_stock_unit: openingUnit,
            opening_unit_cost_minor: unitCostMinor,
            opening_expiry_date: openingExpiry
              ? new Date(`${openingExpiry}T23:59:59Z`).toISOString()
              : null,
            minimum_threshold_qty: Number(minThresholdQty) || 0,
            minimum_threshold_unit: minThresholdUnit,
            auto_86_on_zero: auto86,
            is_prep_item: isPrepItem,
            prep_yield_qty: isPrepItem ? Number(prepYieldQty) || 1 : null,
            prep_yield_unit: isPrepItem ? prepYieldUnit : null,
          },
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to save material.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${editing.name}` : 'Add Raw Material / Prep Item'}
      subtitle="Stored internally in exact base units (g / ml / pcs) with automatic conversions."
      maxWidthClass="sm:max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Material Name *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Mozzarella Cheese"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Category
            </label>
            <input
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              placeholder="e.g. Dairy, Produce, Dry Goods"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Base Unit Family
            </label>
            <select
              disabled={Boolean(editing)}
              value={baseUnit}
              onChange={(e) =>
                handleBaseUnitChange(e.target.value as InventoryBaseUnit)
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm disabled:bg-slate-100"
            >
              <option value={InventoryBaseUnit.GRAM}>Weight (g / kg)</option>
              <option value={InventoryBaseUnit.MILLILITER}>
                Volume (ml / L)
              </option>
              <option value={InventoryBaseUnit.PIECE}>
                Count (pcs / dozen)
              </option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Default Unit
            </label>
            <select
              value={displayUnit}
              onChange={(e) =>
                setDisplayUnit(e.target.value as InventoryInputUnit)
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              {compatibleUnits.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              SKU / Code
            </label>
            <input
              value={skuCode}
              onChange={(e) => setSkuCode(e.target.value)}
              placeholder="Optional"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>

        {!editing && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
            <p className="text-xs font-semibold text-slate-700">
              Opening Stock & Valuation
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <label className="text-xs text-slate-600">Opening Qty</label>
                <div className="mt-1 flex gap-1">
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={openingQty}
                    onChange={(e) => setOpeningQty(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
                  />
                  <select
                    value={openingUnit}
                    onChange={(e) =>
                      setOpeningUnit(e.target.value as InventoryInputUnit)
                    }
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                  >
                    {compatibleUnits.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-600">
                  Cost per {openingUnit} (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={openingUnitCostRs}
                  onChange={(e) => setOpeningUnitCostRs(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-slate-600">Expiry Date</label>
                <input
                  type="date"
                  value={openingExpiry}
                  onChange={(e) => setOpeningExpiry(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
                />
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Low-Stock Alert Threshold
            </label>
            <div className="mt-1 flex gap-1.5">
              <input
                type="number"
                min="0"
                step="0.01"
                value={minThresholdQty}
                onChange={(e) => setMinThresholdQty(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
              <select
                value={minThresholdUnit}
                onChange={(e) =>
                  setMinThresholdUnit(e.target.value as InventoryInputUnit)
                }
                className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
              >
                {compatibleUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={auto86}
                onChange={(e) => setAuto86(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Auto-mark dependent dishes Sold Out at 0 stock
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isPrepItem}
                onChange={(e) => setIsPrepItem(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              In-house Prep Sub-Recipe (e.g. Sauce / Dough batch)
            </label>
          </div>
        </div>

        {isPrepItem && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <label className="text-xs font-semibold text-amber-900">
              Standard Batch Yield (per 1x Prep Production)
            </label>
            <div className="mt-1.5 flex max-w-xs gap-2">
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={prepYieldQty}
                onChange={(e) => setPrepYieldQty(e.target.value)}
                className="h-9 w-full rounded-lg border border-amber-300 bg-white px-3 text-sm"
              />
              <select
                value={prepYieldUnit}
                onChange={(e) =>
                  setPrepYieldUnit(e.target.value as InventoryInputUnit)
                }
                className="h-9 rounded-lg border border-amber-300 bg-white px-2 text-sm"
              >
                {compatibleUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Material'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SupplierModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setContactPerson('');
    setPhone('');
    setGstNumber('');
    setError(null);
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest('/api/v1/admin/inventory/suppliers', {
        method: 'POST',
        bearerToken: session.accessToken,
        body: {
          name: name.trim(),
          contact_person: contactPerson.trim() || null,
          phone: phone.trim() || null,
          gst_number: gstNumber.trim() || null,
        },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save supplier.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Supplier">
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
        <div>
          <label className="text-xs font-semibold text-slate-600">
            Supplier Name *
          </label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Metro Wholesale Foods"
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Contact Person
            </label>
            <input
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-600">
            GST Number
          </label>
          <input
            value={gstNumber}
            onChange={(e) => setGstNumber(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save Supplier'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface PurchaseRowDraft {
  raw_material_id: string;
  quantity: string;
  unit: InventoryInputUnit;
  unit_price_rs: string;
  tax_percent: string;
  batch_number: string;
  expiry_date: string;
}

export function PurchaseModal({
  open,
  materials,
  suppliers,
  onClose,
  onSaved,
}: {
  open: boolean;
  materials: RawMaterialDTO[];
  suppliers: SupplierDTO[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [discountRs, setDiscountRs] = useState('0');
  const [paymentStatus, setPaymentStatus] = useState<PurchasePaymentStatus>(
    PurchasePaymentStatus.PAID
  );
  const [paidAmountRs, setPaidAmountRs] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('BANK_TRANSFER');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<PurchaseRowDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSupplierId(suppliers[0]?.id ?? '');
    setInvoiceNo(`INV-${Date.now().toString().slice(-5)}`);
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setDiscountRs('0');
    setPaymentStatus(PurchasePaymentStatus.PAID);
    setPaidAmountRs('0');
    setPaymentMethod('BANK_TRANSFER');
    setNotes('');
    const firstMat = materials[0];
    setRows(
      firstMat
        ? [
            {
              raw_material_id: firstMat.id,
              quantity: '1',
              unit: firstMat.default_display_unit,
              unit_price_rs: '0',
              tax_percent: '0',
              batch_number: '',
              expiry_date: '',
            },
          ]
        : []
    );
  }, [open, materials, suppliers]);

  const materialMap = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );

  const computedTotalMinor = useMemo(() => {
    let sub = 0;
    for (const r of rows) {
      const q = Number(r.quantity) || 0;
      const pMinor = Math.round((Number(r.unit_price_rs) || 0) * 100);
      const taxBps = Math.round((Number(r.tax_percent) || 0) * 100);
      const pre = Math.round(q * pMinor);
      sub += pre + Math.round((pre * taxBps) / 10000);
    }
    const discMinor = Math.round((Number(discountRs) || 0) * 100);
    return Math.max(0, sub - discMinor);
  }, [rows, discountRs]);

  const updateRow = (idx: number, patch: Partial<PurchaseRowDraft>) => {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.raw_material_id) {
          const mat = materialMap.get(patch.raw_material_id);
          if (mat) next.unit = mat.default_display_unit;
        }
        return next;
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest('/api/v1/admin/inventory/purchases', {
        method: 'POST',
        bearerToken: session.accessToken,
        body: {
          supplier_id: supplierId,
          invoice_number: invoiceNo.trim(),
          purchase_date: new Date(`${purchaseDate}T12:00:00Z`).toISOString(),
          discount_minor: Math.round((Number(discountRs) || 0) * 100),
          payment_status: paymentStatus,
          paid_amount_minor:
            paymentStatus === PurchasePaymentStatus.PARTIAL
              ? Math.round((Number(paidAmountRs) || 0) * 100)
              : paymentStatus === PurchasePaymentStatus.PAID
                ? computedTotalMinor
                : 0,
          payment_method:
            paymentStatus === PurchasePaymentStatus.CREDIT ? null : paymentMethod,
          notes: notes.trim() || null,
          items: rows.map((r) => ({
            raw_material_id: r.raw_material_id,
            quantity: Number(r.quantity) || 0,
            unit: r.unit,
            unit_price_minor: Math.round((Number(r.unit_price_rs) || 0) * 100),
            tax_bps: Math.round((Number(r.tax_percent) || 0) * 100),
            batch_number: r.batch_number.trim() || null,
            expiry_date: r.expiry_date
              ? new Date(`${r.expiry_date}T23:59:59Z`).toISOString()
              : null,
          })),
        },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to log purchase.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Purchase + FIFO Expiry Batches"
      subtitle="Single entry updates raw stock, weighted average cost, supplier balance, and FIFO batches."
      maxWidthClass="sm:max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Supplier *
            </label>
            <select
              required
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Supplier Invoice No. *
            </label>
            <input
              required
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Purchase Date *
            </label>
            <input
              required
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-600">
              Purchased Line Items
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                const firstMat = materials[0];
                if (!firstMat) return;
                setRows((prev) => [
                  ...prev,
                  {
                    raw_material_id: firstMat.id,
                    quantity: '1',
                    unit: firstMat.default_display_unit,
                    unit_price_rs: '0',
                    tax_percent: '0',
                    batch_number: '',
                    expiry_date: '',
                  },
                ]);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add Row
            </Button>
          </div>

          {rows.map((row, idx) => {
            const mat = materialMap.get(row.raw_material_id);
            const compatUnits = mat
              ? unitsForBase(mat.base_unit)
              : (['kg', 'g'] as const);
            return (
              <div
                key={idx}
                className="grid gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-3">
                  <label className="text-[11px] font-medium text-slate-500">
                    Material
                  </label>
                  <select
                    value={row.raw_material_id}
                    onChange={(e) =>
                      updateRow(idx, { raw_material_id: e.target.value })
                    }
                    className="mt-0.5 h-9 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                  >
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="text-[11px] font-medium text-slate-500">
                    Qty & Unit
                  </label>
                  <div className="mt-0.5 flex gap-1">
                    <input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={row.quantity}
                      onChange={(e) => updateRow(idx, { quantity: e.target.value })}
                      className="h-9 w-full rounded border border-slate-300 px-2 text-xs"
                    />
                    <select
                      value={row.unit}
                      onChange={(e) =>
                        updateRow(idx, {
                          unit: e.target.value as InventoryInputUnit,
                        })
                      }
                      className="h-9 rounded border border-slate-300 bg-white px-1.5 text-xs"
                    >
                      {compatUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-slate-500">
                    ₹/{row.unit}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.unit_price_rs}
                    onChange={(e) =>
                      updateRow(idx, { unit_price_rs: e.target.value })
                    }
                    className="mt-0.5 h-9 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>

                <div className="sm:col-span-1">
                  <label className="text-[11px] font-medium text-slate-500">
                    Tax%
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    value={row.tax_percent}
                    onChange={(e) =>
                      updateRow(idx, { tax_percent: e.target.value })
                    }
                    className="mt-0.5 h-9 w-full rounded border border-slate-300 px-1.5 text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-slate-500">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={row.expiry_date}
                    onChange={(e) =>
                      updateRow(idx, { expiry_date: e.target.value })
                    }
                    className="mt-0.5 h-9 w-full rounded border border-slate-300 px-1.5 text-xs"
                  />
                </div>

                <div className="flex items-end justify-end sm:col-span-1">
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Discount (₹)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={discountRs}
              onChange={(e) => setDiscountRs(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Payment Status
            </label>
            <select
              value={paymentStatus}
              onChange={(e) =>
                setPaymentStatus(e.target.value as PurchasePaymentStatus)
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              <option value={PurchasePaymentStatus.PAID}>Paid</option>
              <option value={PurchasePaymentStatus.PARTIAL}>Partial</option>
              <option value={PurchasePaymentStatus.CREDIT}>Credit (Unpaid)</option>
            </select>
          </div>
          {paymentStatus === PurchasePaymentStatus.PARTIAL && (
            <div>
              <label className="text-xs font-semibold text-slate-600">
                Paid Now (₹)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={paidAmountRs}
                onChange={(e) => setPaidAmountRs(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          )}
          {paymentStatus !== PurchasePaymentStatus.CREDIT && (
            <div>
              <label className="text-xs font-semibold text-slate-600">
                Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
              >
                <option value="BANK_TRANSFER">Bank / NEFT</option>
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
          <span className="text-xs font-medium text-slate-300">
            Invoice Grand Total
          </span>
          <span className="text-lg font-extrabold">
            {formatMoney(computedTotalMinor, 'INR')}
          </span>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || rows.length === 0}>
            {saving ? 'Saving...' : 'Save Purchase & Create Batches'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function AdjustmentModal({
  open,
  material,
  batches,
  onClose,
  onSaved,
}: {
  open: boolean;
  material: RawMaterialDTO | null;
  batches: InventoryBatchDTO[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [movementType, setMovementType] = useState<StockMovementType>(
    StockMovementType.WASTAGE
  );
  const [quantity, setQuantity] = useState('0');
  const [unit, setUnit] = useState<InventoryInputUnit>('g');
  const [batchId, setBatchId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !material) return;
    setError(null);
    setMovementType(StockMovementType.WASTAGE);
    setQuantity('0');
    setUnit(material.default_display_unit);
    setBatchId('');
    setNotes('');
  }, [open, material]);

  if (!material) return null;

  const compatUnits = unitsForBase(material.base_unit);
  const materialBatches = batches.filter(
    (b) => b.raw_material_id === material.id && b.remaining_qty_base > 0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest('/api/v1/admin/inventory/adjustments', {
        method: 'POST',
        bearerToken: session.accessToken,
        body: {
          raw_material_id: material.id,
          movement_type: movementType,
          quantity: Number(quantity) || 0,
          unit,
          batch_id: batchId || null,
          notes: notes.trim() || undefined,
        },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to adjust stock.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Adjust Stock — ${material.name}`}
      subtitle="Current stock is read-only. Every adjustment writes an immutable ledger entry."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-semibold text-slate-500">
            Current Stock (Read-Only)
          </p>
          <p className="mt-0.5 text-lg font-extrabold text-slate-900">
            {material.formatted_stock}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Adjustment Reason *
            </label>
            <select
              value={movementType}
              onChange={(e) =>
                setMovementType(e.target.value as StockMovementType)
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              <option value={StockMovementType.WASTAGE}>Kitchen Wastage</option>
              <option value={StockMovementType.SPOILAGE}>Spoilage / Damaged</option>
              <option value={StockMovementType.EXPIRED}>Expired Write-Off</option>
              <option value={StockMovementType.STAFF_MEAL}>Staff Meal</option>
              <option value={StockMovementType.THEFT}>
                Theft / Shrinkage (Notes required)
              </option>
              <option value={StockMovementType.PHYSICAL_AUDIT}>
                Physical Audit Count (Notes required)
              </option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-600">
              {movementType === StockMovementType.PHYSICAL_AUDIT
                ? 'Actual Counted Stock *'
                : 'Quantity Deducted *'}
            </label>
            <div className="mt-1 flex gap-1.5">
              <input
                type="number"
                min="0"
                step="0.001"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as InventoryInputUnit)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
              >
                {compatUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {materialBatches.length > 0 && (
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Specific FIFO Batch (Optional)
            </label>
            <select
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              <option value="">Auto FIFO (Earliest expiry first)</option>
              {materialBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batch_number} · {b.formatted_remaining}
                  {b.expiry_date
                    ? ` (Exp ${new Date(b.expiry_date).toLocaleDateString('en-IN')})`
                    : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="text-xs font-semibold text-slate-600">
            Notes{' '}
            {movementType === StockMovementType.THEFT ||
            movementType === StockMovementType.PHYSICAL_AUDIT
              ? '(Mandatory)'
              : '(Recommended)'}
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason, batch details, or audit findings..."
            className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Recording...' : 'Record Adjustment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface RecipeDraftLine {
  raw_material_id: string;
  quantity: string;
  unit: InventoryInputUnit;
}

export function RecipeEditorModal({
  open,
  target,
  materials,
  onClose,
  onSaved,
}: {
  open: boolean;
  target: {
    kind: 'MENU_ITEM' | 'MODIFIER_OPTION' | 'PREP';
    id: string;
    title: string;
    sellingPriceMinor?: number;
    existingIngredients: RecipeIngredientViewDTO[];
  } | null;
  materials: RawMaterialDTO[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lines, setLines] = useState<RecipeDraftLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableMaterials = useMemo(
    () =>
      target?.kind === 'PREP'
        ? materials.filter((m) => m.id !== target.id)
        : materials,
    [materials, target]
  );

  const materialMap = useMemo(
    () => new Map(availableMaterials.map((m) => [m.id, m])),
    [availableMaterials]
  );

  useEffect(() => {
    if (!open || !target) return;
    setError(null);
    setLines(
      target.existingIngredients.map((ing) => ({
        raw_material_id: ing.raw_material_id,
        quantity: String(fromBaseQuantity(ing.quantity_base, ing.display_unit)),
        unit: ing.display_unit,
      }))
    );
  }, [open, target]);

  const previewCostMinor = useMemo(() => {
    return lines.reduce((sum, l) => {
      const mat = materialMap.get(l.raw_material_id);
      if (!mat) return sum;
      try {
        const qtyBase = toBaseQuantity(
          Number(l.quantity) || 0,
          l.unit,
          mat.base_unit
        );
        return (
          sum + computeStockValuationMinor(qtyBase, mat.avg_cost_per_base_minor)
        );
      } catch {
        return sum;
      }
    }, 0);
  }, [lines, materialMap]);

  if (!target) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setSaving(true);
    setError(null);
    try {
      const endpoint =
        target.kind === 'MENU_ITEM'
          ? `/api/v1/admin/inventory/recipes/menu-item/${target.id}`
          : target.kind === 'MODIFIER_OPTION'
            ? `/api/v1/admin/inventory/recipes/modifier-option/${target.id}`
            : `/api/v1/admin/inventory/recipes/prep/${target.id}`;

      await apiRequest(endpoint, {
        method: 'PUT',
        bearerToken: session.accessToken,
        body: {
          ingredients: lines.map((l) => ({
            raw_material_id: l.raw_material_id,
            quantity: Number(l.quantity) || 0,
            unit: l.unit,
          })),
        },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save recipe.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Recipe & COGS — ${target.title}`}
      subtitle="Add exact ingredient quantities (e.g. 120 g Cheese). Orders deduct stock automatically."
      maxWidthClass="sm:max-w-2xl"
    >
      <form onSubmit={handleSave} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-600">
              Ingredients ({lines.length})
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={availableMaterials.length === 0}
              onClick={() => {
                const first = availableMaterials[0];
                if (!first) return;
                const defaultRecipeUnit: InventoryInputUnit =
                  first.base_unit === InventoryBaseUnit.GRAM
                    ? 'g'
                    : first.base_unit === InventoryBaseUnit.MILLILITER
                      ? 'ml'
                      : 'pcs';
                setLines((prev) => [
                  ...prev,
                  {
                    raw_material_id: first.id,
                    quantity: '50',
                    unit: defaultRecipeUnit,
                  },
                ]);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add Ingredient
            </Button>
          </div>

          {lines.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No ingredients mapped yet. Click Add Ingredient to connect raw stock.
            </p>
          ) : (
            lines.map((line, idx) => {
              const mat = materialMap.get(line.raw_material_id);
              const compatUnits = mat
                ? unitsForBase(mat.base_unit)
                : (['g', 'kg'] as const);
              return (
                <div
                  key={idx}
                  className="grid gap-2 rounded-lg border border-slate-200 bg-white p-2 sm:grid-cols-12"
                >
                  <div className="sm:col-span-6">
                    <select
                      value={line.raw_material_id}
                      onChange={(e) => {
                        const nextMat = materialMap.get(e.target.value);
                        const fallbackUnit: InventoryInputUnit = nextMat
                          ? nextMat.base_unit === InventoryBaseUnit.GRAM
                            ? 'g'
                            : nextMat.base_unit === InventoryBaseUnit.MILLILITER
                              ? 'ml'
                              : 'pcs'
                          : 'g';
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  raw_material_id: e.target.value,
                                  unit: fallbackUnit,
                                }
                              : r
                          )
                        );
                      }}
                      className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                    >
                      {availableMaterials.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.formatted_stock})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, quantity: e.target.value } : r
                          )
                        )
                      }
                      className="h-9 w-full rounded border border-slate-300 px-2 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <select
                      value={line.unit}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, unit: e.target.value as InventoryInputUnit }
                              : r
                          )
                        )
                      }
                      className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                    >
                      {compatUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-4 py-3 text-white">
          <div>
            <p className="text-xs text-slate-300">Estimated Ingredient COGS</p>
            <p className="text-lg font-extrabold">
              {formatMoney(previewCostMinor, 'INR')}
            </p>
          </div>
          {target.sellingPriceMinor !== undefined &&
            target.sellingPriceMinor > 0 && (
              <div className="text-right">
                <p className="text-xs text-slate-300">
                  Selling {formatMoney(target.sellingPriceMinor, 'INR')} · Gross Margin
                </p>
                <p className="text-lg font-extrabold text-emerald-400">
                  {formatMoney(
                    target.sellingPriceMinor - previewCostMinor,
                    'INR'
                  )}{' '}
                  (
                  {(
                    ((target.sellingPriceMinor - previewCostMinor) /
                      target.sellingPriceMinor) *
                    100
                  ).toFixed(1)}
                  %)
                </p>
              </div>
            )}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving Recipe...' : 'Save Recipe'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ProducePrepModal({
  open,
  material,
  onClose,
  onSaved,
}: {
  open: boolean;
  material: RawMaterialDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [multiplier, setMultiplier] = useState('1');
  const [expiryDate, setExpiryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMultiplier('1');
    setExpiryDate('');
    setNotes('');
    setError(null);
  }, [open]);

  if (!material) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/admin/inventory/raw-materials/${material.id}/produce-prep`,
        {
          method: 'POST',
          bearerToken: session.accessToken,
          body: {
            batch_multiplier: Number(multiplier) || 1,
            expiry_date: expiryDate
              ? new Date(`${expiryDate}T23:59:59Z`).toISOString()
              : null,
            notes: notes.trim() || null,
          },
        }
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to produce prep batch.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Produce Prep Batch — ${material.name}`}
      subtitle="Deducts raw sub-ingredients via FIFO and logs a fresh prep batch."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Batch Multiplier (1x ={' '}
              {material.prep_yield_base ?? 0} {material.base_unit.toLowerCase()})
            </label>
            <input
              type="number"
              min="0.1"
              step="0.5"
              value={multiplier}
              onChange={(e) => setMultiplier(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Batch Expiry Date (Optional)
            </label>
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-600">Notes</label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Morning kitchen prep batch"
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Producing...' : 'Produce Prep Batch'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
