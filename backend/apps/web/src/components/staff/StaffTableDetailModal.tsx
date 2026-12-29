'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  CreditCard,
  Merge,
  Percent,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  AuditReasonCode,
  DiscountType,
  formatMoney,
  OrderType,
  PaymentMethod,
  type PublicMenuItemDTO,
  type PublicMenuModifierGroupDTO,
  TableSessionStatus,
} from '@food-platform/shared';
import {
  ThermalReceiptPrint,
  type PrintableReceiptData,
} from '@/components/billing/ThermalReceiptPrint';
import { ManagerOverrideModal } from '@/components/staff/ManagerOverrideModal';
import { Badge, Button } from '@/components/ui';
import { Modal } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';

interface StaffSessionOrderItem {
  id: string;
  item_name_snapshot: string;
  quantity: number;
  kitchen_status: string;
  line_total_minor: number;
  cooking_note: string | null;
}

interface StaffSessionDetail {
  id: string;
  session_label: string;
  status: string;
  join_code_plain: string | null;
  subtotal_minor: number;
  discount_minor: number;
  tax_total_minor: number;
  final_total_minor: number;
  paid_total_minor: number;
  remaining_balance_minor: number;
  restaurant: {
    id: string;
    name: string;
    logo_url?: string | null;
    currency_code: string;
  };
  tables: Array<{ id: string; table_name: string; floor_name: string }>;
  orders: Array<{
    id: string;
    order_number: string;
    round_number: number | null;
    status: string;
    entered_by_staff: { full_name: string } | null;
    items: StaffSessionOrderItem[];
  }>;
}

export interface EmptyTableOption {
  id: string;
  table_name: string;
  floor_name: string;
}

type OverrideAction =
  | { kind: 'VOID_ITEM'; orderId: string; itemId: string; itemName: string }
  | { kind: 'DISCOUNT'; discountType: DiscountType; discountValue: number }
  | { kind: 'WRITE_OFF' }
  | { kind: 'UNPAID_TAB_VERBAL' };

interface VerbalCartLine {
  lineKey: string;
  menuItem: PublicMenuItemDTO;
  modifierOptionIds: string[];
  modifierSummary: string;
  unitPriceMinor: number;
  quantity: number;
}

export function StaffTableDetailModal({
  sessionId,
  staffSessionToken,
  emptyTables,
  onClose,
  onChanged,
}: {
  sessionId: string | null;
  staffSessionToken: string;
  emptyTables: EmptyTableOption[];
  onClose: () => void;
  onChanged: (bannerMsg: string) => void;
}) {
  const [session, setSession] = useState<StaffSessionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTool, setActiveTool] = useState<
    'overview' | 'billing' | 'verbal' | 'move' | 'merge'
  >('overview');

  // Verbal Order
  const [menuItems, setMenuItems] = useState<PublicMenuItemDTO[]>([]);
  const [menuSearch, setMenuSearch] = useState('');
  const [verbalLines, setVerbalLines] = useState<VerbalCartLine[]>([]);
  const [verbalNote, setVerbalNote] = useState('');
  const [verbalCustomItem, setVerbalCustomItem] =
    useState<PublicMenuItemDTO | null>(null);
  const [verbalSelectedOptions, setVerbalSelectedOptions] = useState<
    Record<string, string[]>
  >({});
  const [verbalCustomQty, setVerbalCustomQty] = useState(1);

  // Move & Merge
  const [targetTableId, setTargetTableId] = useState('');
  const [mergeTableIds, setMergeTableIds] = useState<string[]>([]);

  // Discount & Manager Override
  const [discountType, setDiscountType] = useState<DiscountType>(
    DiscountType.PERCENT
  );
  const [discountInput, setDiscountInput] = useState('10');
  const [overrideAction, setOverrideAction] = useState<OverrideAction | null>(
    null
  );

  // Split Payment & Printed Receipt
  const [paymentRows, setPaymentRows] = useState<
    Array<{ method: PaymentMethod; amountRupees: string }>
  >([{ method: PaymentMethod.CASH, amountRupees: '' }]);
  const [receiptContact, setReceiptContact] = useState('');
  const [finalReceipt, setFinalReceipt] =
    useState<PrintableReceiptData | null>(null);

  const loadSession = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ session: StaffSessionDetail }>(
        `/api/v1/sessions/${sessionId}`,
        { bearerToken: staffSessionToken }
      );
      setSession(res.session);
      setPaymentRows([
        {
          method: PaymentMethod.CASH,
          amountRupees: (
            res.session.remaining_balance_minor / 100
          ).toFixed(2),
        },
      ]);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not load table details.'
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId, staffSessionToken]);

  useEffect(() => {
    if (sessionId) {
      setActiveTool('overview');
      setVerbalLines([]);
      setVerbalCustomItem(null);
      setVerbalSelectedOptions({});
      setVerbalCustomQty(1);
      setVerbalNote('');
      setMergeTableIds([]);
      setFinalReceipt(null);
      setReceiptContact('');
      void loadSession();
    } else {
      setSession(null);
    }
  }, [sessionId, loadSession]);

  useEffect(() => {
    setTargetTableId((prev) =>
      prev && emptyTables.some((t) => t.id === prev)
        ? prev
        : emptyTables[0]?.id ?? ''
    );
  }, [emptyTables]);

  const openVerbalPicker = async () => {
    setActiveTool('verbal');
    if (menuItems.length > 0) return;
    try {
      const query = session?.restaurant?.id
        ? `?restaurant_id=${encodeURIComponent(session.restaurant.id)}`
        : '';
      const res = await apiRequest<{
        groups: Array<{
          categories: Array<{ items: PublicMenuItemDTO[] }>;
        }>;
      }>(`/api/v1/public/menu${query}`);
      setMenuItems(
        res.groups.flatMap((g) => g.categories.flatMap((c) => c.items))
      );
    } catch {
      setError('Could not load menu items for verbal order.');
    }
  };

  const openVerbalCustomPicker = (item: PublicMenuItemDTO) => {
    if (item.modifier_groups.length === 0) {
      // Plain item with no modifiers -> add immediately with 1 tap
      setVerbalLines((prev) => {
        const idx = prev.findIndex((l) => l.lineKey === item.id);
        if (idx >= 0) {
          return prev.map((l, i) =>
            i === idx ? { ...l, quantity: l.quantity + 1 } : l
          );
        }
        return [
          ...prev,
          {
            lineKey: item.id,
            menuItem: item,
            modifierOptionIds: [],
            modifierSummary: '',
            unitPriceMinor: item.base_price_minor,
            quantity: 1,
          },
        ];
      });
      return;
    }

    const defaults: Record<string, string[]> = {};
    for (const mg of item.modifier_groups) {
      if (mg.min_select >= 1) {
        const firstAvailable = mg.options.find((o) => o.is_in_stock);
        defaults[mg.id] = firstAvailable ? [firstAvailable.id] : [];
      } else {
        defaults[mg.id] = [];
      }
    }
    setVerbalSelectedOptions(defaults);
    setVerbalCustomQty(1);
    setVerbalCustomItem(item);
  };

  const toggleVerbalModifierOption = (
    group: PublicMenuModifierGroupDTO,
    optionId: string
  ) => {
    setVerbalSelectedOptions((prev) => {
      const current = prev[group.id] ?? [];
      if (group.max_select === 1) {
        if (current.includes(optionId) && group.min_select === 0) {
          return { ...prev, [group.id]: [] };
        }
        return { ...prev, [group.id]: [optionId] };
      }
      if (current.includes(optionId)) {
        return { ...prev, [group.id]: current.filter((x) => x !== optionId) };
      }
      if (current.length >= group.max_select) {
        return prev;
      }
      return { ...prev, [group.id]: [...current, optionId] };
    });
  };

  const isVerbalCustomValid = Boolean(
    verbalCustomItem &&
      verbalCustomItem.modifier_groups.every((mg) => {
        const count = (verbalSelectedOptions[mg.id] ?? []).length;
        return count >= mg.min_select && count <= mg.max_select;
      })
  );

  const verbalCustomUnitMinor = verbalCustomItem
    ? verbalCustomItem.base_price_minor +
      verbalCustomItem.modifier_groups.reduce((sum, mg) => {
        const picked = verbalSelectedOptions[mg.id] ?? [];
        return (
          sum +
          mg.options
            .filter((o) => picked.includes(o.id))
            .reduce((os, o) => os + o.price_delta_minor, 0)
        );
      }, 0)
    : 0;

  const confirmVerbalCustomItem = () => {
    if (!verbalCustomItem || !isVerbalCustomValid) return;

    const pickedIds: string[] = [];
    const summaryParts: string[] = [];
    for (const mg of verbalCustomItem.modifier_groups) {
      const ids = verbalSelectedOptions[mg.id] ?? [];
      const chosen = mg.options.filter((o) => ids.includes(o.id));
      for (const opt of chosen) {
        pickedIds.push(opt.id);
        summaryParts.push(opt.name);
      }
    }

    const sortedKey = `${verbalCustomItem.id}::${[...pickedIds].sort().join(',')}`;
    const summary = summaryParts.join(', ');

    setVerbalLines((prev) => {
      const idx = prev.findIndex((l) => l.lineKey === sortedKey);
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx ? { ...l, quantity: l.quantity + verbalCustomQty } : l
        );
      }
      return [
        ...prev,
        {
          lineKey: sortedKey,
          menuItem: verbalCustomItem,
          modifierOptionIds: pickedIds,
          modifierSummary: summary,
          unitPriceMinor: verbalCustomUnitMinor,
          quantity: verbalCustomQty,
        },
      ];
    });
    setVerbalCustomItem(null);
  };

  const submitVerbalOrder = async (overrideToken?: string) => {
    if (!session || verbalLines.length === 0) return;

    setBusy(true);
    setError(null);
    try {
      const attemptId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      await apiRequest('/api/v1/orders', {
        method: 'POST',
        bearerToken: staffSessionToken,
        overrideToken,
        body: {
          order_type: OrderType.DINE_IN,
          table_session_id: session.id,
          attempt_id: attemptId,
          items: verbalLines.map((line) => ({
            menu_item_id: line.menuItem.id,
            quantity: line.quantity,
            modifier_option_ids: line.modifierOptionIds,
            cooking_note: verbalNote.trim() || null,
          })),
        },
      });
      setVerbalLines([]);
      setVerbalCustomItem(null);
      setVerbalNote('');
      setActiveTool('overview');
      await loadSession();
      onChanged('Verbal order added and fired straight to Kitchen KDS!');
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        err.code === 'UNPAID_TAB_LIMIT_EXCEEDED' &&
        !overrideToken
      ) {
        setOverrideAction({ kind: 'UNPAID_TAB_VERBAL' });
        return;
      }
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to submit verbal order.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMoveTable = async () => {
    if (!session || !targetTableId) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/staff/sessions/${session.id}/move`, {
        method: 'POST',
        bearerToken: staffSessionToken,
        body: { target_table_id: targetTableId },
      });
      onClose();
      onChanged('Table session moved cleanly.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Move table failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMergeTables = async () => {
    if (!session || mergeTableIds.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/v1/staff/sessions/merge', {
        method: 'POST',
        bearerToken: staffSessionToken,
        body: {
          primary_session_id: session.id,
          table_ids: mergeTableIds,
        },
      });
      onClose();
      onChanged('Tables merged onto the same group tab.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Merge tables failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const executeOverrideAction = async ({
    overrideToken,
    reasonCode,
    reasonNote,
  }: {
    overrideToken: string;
    reasonCode: AuditReasonCode;
    reasonNote: string;
  }) => {
    if (!session || !overrideAction) return;

    if (overrideAction.kind === 'VOID_ITEM') {
      await apiRequest(
        `/api/v1/staff/orders/${overrideAction.orderId}/items/${overrideAction.itemId}/void`,
        {
          method: 'POST',
          bearerToken: staffSessionToken,
          overrideToken,
          body: { reason_code: reasonCode, reason_note: reasonNote || null },
        }
      );
      await loadSession();
      onChanged(`Voided ${overrideAction.itemName} (Audit Logged).`);
    } else if (overrideAction.kind === 'DISCOUNT') {
      await apiRequest(`/api/v1/staff/sessions/${session.id}/discount`, {
        method: 'POST',
        bearerToken: staffSessionToken,
        overrideToken,
        body: {
          discount_type: overrideAction.discountType,
          discount_value: overrideAction.discountValue,
          reason_code: reasonCode,
          reason_note: reasonNote || null,
        },
      });
      await loadSession();
      onChanged('Discount applied (Audit Logged).');
    } else if (overrideAction.kind === 'WRITE_OFF') {
      await apiRequest(`/api/v1/staff/sessions/${session.id}/write-off`, {
        method: 'POST',
        bearerToken: staffSessionToken,
        overrideToken,
        body: { reason_code: reasonCode, reason_note: reasonNote || null },
      });
      onClose();
      onChanged('Table written off & closed (Audit Logged).');
    } else if (overrideAction.kind === 'UNPAID_TAB_VERBAL') {
      await submitVerbalOrder(overrideToken);
    }
  };

  const handleRecordSplitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;

    const validPayments = paymentRows
      .map((r) => ({
        method: r.method,
        amount_minor: Math.round((Number(r.amountRupees) || 0) * 100),
      }))
      .filter((r) => r.amount_minor > 0);

    if (validPayments.length === 0) {
      setError('Enter at least one payment amount greater than 0.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{
        closed: boolean;
        remaining_balance_minor: number;
        invoice: {
          id: string;
          invoice_number: string;
          subtotal_minor: number;
          discount_minor: number;
          tax_breakdown: Array<{
            name: string;
            amount_minor?: number;
            amountMinor?: number;
          }>;
          grand_total_minor: number;
          issued_at: string;
        } | null;
      }>(`/api/v1/billing/sessions/${session.id}/record-payment`, {
        method: 'POST',
        bearerToken: staffSessionToken,
        body: {
          payments: validPayments,
          customer_contact_for_receipt: receiptContact.trim() || null,
        },
      });

      if (res.closed && res.invoice) {
        const activeItems = session.orders.flatMap((o) =>
          o.items
            .filter((i) => i.kitchen_status !== 'VOIDED')
            .map((i) => ({
              name: i.item_name_snapshot,
              quantity: i.quantity,
              lineTotalMinor: i.line_total_minor,
            }))
        );
        setFinalReceipt({
          restaurantName: session.restaurant.name,
          restaurantLogoUrl: session.restaurant.logo_url ?? null,
          invoiceNumber: res.invoice.invoice_number,
          issuedAt: res.invoice.issued_at,
          tableLabel: session.tables.map((t) => t.table_name).join(' + '),
          currencyCode: session.restaurant.currency_code,
          items: activeItems,
          subtotalMinor: res.invoice.subtotal_minor,
          discountMinor: res.invoice.discount_minor,
          taxBreakdown: (res.invoice.tax_breakdown ?? []).map((t) => ({
            name: t.name,
            amount_minor: t.amount_minor ?? t.amountMinor ?? 0,
          })),
          grandTotalMinor: res.invoice.grand_total_minor,
          payments: validPayments,
        });
        onChanged(
          `Paid & Table Reset! Issued Invoice ${res.invoice.invoice_number}`
        );
      } else {
        await loadSession();
        onChanged(
          `Partial payment recorded. Remaining: ${formatMoney(res.remaining_balance_minor, session.restaurant.currency_code)}`
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to record payment.'
      );
    } finally {
      setBusy(false);
    }
  };

  const currency = session?.restaurant?.currency_code || 'INR';
  const tableTitle = session
    ? `${session.tables.map((t) => t.table_name).join(' + ')} — ${session.session_label}`
    : 'Table Details';

  return (
    <>
      <Modal
        open={Boolean(sessionId)}
        onClose={onClose}
        title={tableTitle}
        subtitle={
          session?.join_code_plain
            ? `Friend Join Code: ${session.join_code_plain} · Status: ${session.status}`
            : session?.status
        }
        maxWidthClass="sm:max-w-2xl"
      >
        {error && (
          <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {finalReceipt ? (
          <div className="space-y-4">
            <div className="no-print flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              <span>
                Table closed &amp; reset to Empty! Tax Invoice{' '}
                <strong>{finalReceipt.invoiceNumber}</strong> generated.
              </span>
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print 80mm
              </Button>
            </div>
            <ThermalReceiptPrint receipt={finalReceipt} />
            <div className="no-print flex justify-end">
              <Button variant="outline" onClick={onClose}>
                Close Drawer
              </Button>
            </div>
          </div>
        ) : loading && !session ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Loading session details...
          </p>
        ) : session ? (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap gap-2 border-b border-slate-200 pb-3">
              <Button
                size="sm"
                variant={activeTool === 'overview' ? 'secondary' : 'outline'}
                onClick={() => setActiveTool('overview')}
              >
                Orders &amp; Voids
              </Button>
              <Button
                size="sm"
                variant={activeTool === 'billing' ? 'primary' : 'outline'}
                onClick={() => setActiveTool('billing')}
              >
                <CreditCard className="h-3.5 w-3.5" />
                Billing &amp; Split Pay
              </Button>
              {session.status === TableSessionStatus.OPEN && (
                <>
                  <Button
                    size="sm"
                    variant={activeTool === 'verbal' ? 'secondary' : 'outline'}
                    onClick={openVerbalPicker}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Verbal Order
                  </Button>
                  <Button
                    size="sm"
                    variant={activeTool === 'move' ? 'secondary' : 'outline'}
                    onClick={() => setActiveTool('move')}
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Move
                  </Button>
                  <Button
                    size="sm"
                    variant={activeTool === 'merge' ? 'secondary' : 'outline'}
                    onClick={() => setActiveTool('merge')}
                  >
                    <Merge className="h-3.5 w-3.5" />
                    Merge
                  </Button>
                </>
              )}
            </div>

            {activeTool === 'overview' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-3">
                  <div>
                    <span className="text-xs text-slate-500">
                      Balance Due
                    </span>
                    <p className="text-lg font-bold text-slate-900">
                      {formatMoney(session.remaining_balance_minor, currency)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setOverrideAction({ kind: 'WRITE_OFF' })}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Write-Off Table
                  </Button>
                </div>

                {session.orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-xl border border-slate-200 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between pb-2">
                      <span className="font-bold text-slate-900">
                        Round {ord.round_number ?? 1} ({ord.order_number})
                        {ord.entered_by_staff
                          ? ` · Waiter: ${ord.entered_by_staff.full_name}`
                          : ''}
                      </span>
                      <Badge variant="neutral">{ord.status}</Badge>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {ord.items.map((it) => {
                        const isVoided = it.kitchen_status === 'VOIDED';
                        return (
                          <li
                            key={it.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <span
                              className={
                                isVoided ? 'text-slate-400 line-through' : ''
                              }
                            >
                              {it.quantity}x {it.item_name_snapshot}{' '}
                              {it.cooking_note ? `(${it.cooking_note})` : ''}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-medium">
                                {formatMoney(it.line_total_minor, currency)}
                              </span>
                              {!isVoided && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOverrideAction({
                                      kind: 'VOID_ITEM',
                                      orderId: ord.id,
                                      itemId: it.id,
                                      itemName: it.item_name_snapshot,
                                    })
                                  }
                                  className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                                >
                                  Void
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {activeTool === 'billing' && (
              <div className="space-y-4">
                {/* Bill Breakdown */}
                <div className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span>{formatMoney(session.subtotal_minor, currency)}</span>
                  </div>
                  {session.discount_minor > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount</span>
                      <span>
                        -{formatMoney(session.discount_minor, currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Taxes</span>
                    <span>{formatMoney(session.tax_total_minor, currency)}</span>
                  </div>
                  {session.paid_total_minor > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Already Paid</span>
                      <span>
                        -{formatMoney(session.paid_total_minor, currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                    <span>Remaining Due</span>
                    <span>
                      {formatMoney(session.remaining_balance_minor, currency)}
                    </span>
                  </div>
                </div>

                {/* Manager-PIN Discount Controls */}
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 p-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Discount Type
                    </label>
                    <select
                      value={discountType}
                      onChange={(e) =>
                        setDiscountType(e.target.value as DiscountType)
                      }
                      className="mt-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value={DiscountType.PERCENT}>Percent (%)</option>
                      <option value={DiscountType.FLAT}>
                        Flat ({currency})
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Value
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      className="mt-1 w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const raw = Number(discountInput) || 0;
                      if (raw <= 0) return;
                      const val =
                        discountType === DiscountType.PERCENT
                          ? Math.round(raw * 100) // bps
                          : Math.round(raw * 100); // minor units
                      setOverrideAction({
                        kind: 'DISCOUNT',
                        discountType,
                        discountValue: val,
                      });
                    }}
                  >
                    <Percent className="h-3.5 w-3.5" />
                    Apply Discount (PIN)
                  </Button>
                </div>

                {/* Split Payment Form */}
                <form onSubmit={handleRecordSplitPayment} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">
                      Record Payment(s) — Split Tender Supported
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPaymentRows((prev) => [
                          ...prev,
                          { method: PaymentMethod.UPI_COUNTER_QR, amountRupees: '' },
                        ])
                      }
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      + Split Another Method
                    </button>
                  </div>

                  {paymentRows.map((row, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        value={row.method}
                        onChange={(e) =>
                          setPaymentRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    method: e.target.value as PaymentMethod,
                                  }
                                : r
                            )
                          )
                        }
                        className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value={PaymentMethod.CASH}>Cash</option>
                        <option value={PaymentMethod.UPI_COUNTER_QR}>
                          Counter UPI QR
                        </option>
                        <option value={PaymentMethod.CARD_POS_MACHINE}>
                          Card Machine
                        </option>
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.amountRupees}
                        onChange={(e) =>
                          setPaymentRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, amountRupees: e.target.value }
                                : r
                            )
                          )
                        }
                        placeholder="0.00"
                        className="w-32 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                      />
                      {paymentRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPaymentRows((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}

                  <input
                    type="text"
                    value={receiptContact}
                    onChange={(e) => setReceiptContact(e.target.value)}
                    placeholder="Customer email/phone for receipt (optional)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />

                  <Button type="submit" fullWidth isLoading={busy}>
                    Record Payment &amp; Issue Tax Invoice
                  </Button>
                </form>
              </div>
            )}

            {activeTool === 'verbal' && (
              <div className="space-y-3">
                {verbalCustomItem ? (
                  <div className="space-y-3 rounded-xl border border-brand/30 bg-slate-50 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          Customize: {verbalCustomItem.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          Base price{' '}
                          {formatMoney(
                            verbalCustomItem.base_price_minor,
                            currency
                          )}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setVerbalCustomItem(null)}
                      >
                        Back to Dishes
                      </Button>
                    </div>

                    <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
                      {verbalCustomItem.modifier_groups.map((mg) => {
                        const chosen = verbalSelectedOptions[mg.id] ?? [];
                        const isReq = mg.min_select >= 1;
                        return (
                          <div key={mg.id} className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-800">
                                {mg.name}
                              </span>
                              <Badge variant={isReq ? 'warning' : 'neutral'}>
                                {isReq
                                  ? `Required (${mg.min_select})`
                                  : `Optional (up to ${mg.max_select})`}
                              </Badge>
                            </div>
                            <div className="space-y-1">
                              {mg.options.map((opt) => {
                                const isChecked = chosen.includes(opt.id);
                                return (
                                  <label
                                    key={opt.id}
                                    className={[
                                      'flex cursor-pointer items-center justify-between rounded-lg border bg-white px-3 py-2 text-xs',
                                      !opt.is_in_stock
                                        ? 'cursor-not-allowed opacity-50'
                                        : isChecked
                                          ? 'border-brand bg-brand-soft/50'
                                          : 'border-slate-200',
                                    ].join(' ')}
                                  >
                                    <span className="flex items-center gap-2 font-medium text-slate-800">
                                      <input
                                        type={
                                          mg.max_select === 1
                                            ? 'radio'
                                            : 'checkbox'
                                        }
                                        name={`verbal-mg-${mg.id}`}
                                        disabled={!opt.is_in_stock}
                                        checked={isChecked}
                                        onChange={() =>
                                          toggleVerbalModifierOption(mg, opt.id)
                                        }
                                      />
                                      {opt.name}
                                      {!opt.is_in_stock && ' (Sold Out)'}
                                    </span>
                                    <span className="font-semibold text-slate-600">
                                      {opt.price_delta_minor > 0
                                        ? `+${formatMoney(opt.price_delta_minor, currency)}`
                                        : 'Included'}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setVerbalCustomQty((q) => Math.max(1, q - 1))
                          }
                        >
                          -
                        </Button>
                        <span className="w-6 text-center text-sm font-bold">
                          {verbalCustomQty}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setVerbalCustomQty((q) => Math.min(20, q + 1))
                          }
                        >
                          +
                        </Button>
                      </div>
                      <Button
                        size="sm"
                        disabled={!isVerbalCustomValid}
                        onClick={confirmVerbalCustomItem}
                      >
                        Add Item —{' '}
                        {formatMoney(
                          verbalCustomUnitMinor * verbalCustomQty,
                          currency
                        )}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={menuSearch}
                        onChange={(e) => setMenuSearch(e.target.value)}
                        placeholder="Search dish for guest without phone..."
                        className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
                      />
                    </div>

                    <div className="max-h-56 space-y-2 overflow-y-auto">
                      {menuItems
                        .filter(
                          (m) =>
                            m.is_in_stock &&
                            (!menuSearch.trim() ||
                              m.name
                                .toLowerCase()
                                .includes(menuSearch.toLowerCase()))
                        )
                        .map((item) => {
                          const hasModifiers = item.modifier_groups.length > 0;
                          const totalItemQty = verbalLines
                            .filter((l) => l.menuItem.id === item.id)
                            .reduce((s, l) => s + l.quantity, 0);

                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900">
                                  {item.name}
                                  {totalItemQty > 0 && (
                                    <span className="ml-1.5 text-xs font-bold text-brand">
                                      ({totalItemQty} added)
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {formatMoney(item.base_price_minor, currency)}
                                  {hasModifiers
                                    ? ' · Select portion / extras'
                                    : ''}
                                </p>
                              </div>
                              {hasModifiers ? (
                                <Button
                                  size="sm"
                                  onClick={() => openVerbalCustomPicker(item)}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  Select Options
                                </Button>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={totalItemQty === 0}
                                    onClick={() =>
                                      setVerbalLines((prev) =>
                                        prev
                                          .map((l) =>
                                            l.lineKey === item.id
                                              ? {
                                                  ...l,
                                                  quantity: l.quantity - 1,
                                                }
                                              : l
                                          )
                                          .filter((l) => l.quantity > 0)
                                      )
                                    }
                                  >
                                    -
                                  </Button>
                                  <span className="w-5 text-center font-bold">
                                    {totalItemQty}
                                  </span>
                                  <Button
                                    size="sm"
                                    onClick={() => openVerbalCustomPicker(item)}
                                  >
                                    +
                                  </Button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>

                    {verbalLines.length > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                          Selected Verbal Items
                        </p>
                        {verbalLines.map((line) => (
                          <div
                            key={line.lineKey}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900">
                                {line.quantity}x {line.menuItem.name}
                              </p>
                              {line.modifierSummary && (
                                <p className="text-slate-600">
                                  {line.modifierSummary}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">
                                {formatMoney(
                                  line.unitPriceMinor * line.quantity,
                                  currency
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setVerbalLines((prev) =>
                                    prev.filter(
                                      (x) => x.lineKey !== line.lineKey
                                    )
                                  )
                                }
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                aria-label={`Remove ${line.menuItem.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <input
                      type="text"
                      value={verbalNote}
                      onChange={(e) => setVerbalNote(e.target.value)}
                      placeholder="Optional kitchen note (e.g. No sugar in chai)"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />

                    <div className="flex justify-end">
                      <Button
                        isLoading={busy}
                        disabled={verbalLines.length === 0}
                        onClick={() => void submitVerbalOrder()}
                      >
                        Send Verbal Order to Kitchen
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTool === 'move' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Transfer all active orders, tickets, and running bill to an
                  empty table.
                </p>
                {emptyTables.length === 0 ? (
                  <p className="text-sm text-amber-700">
                    No empty tables available to move to.
                  </p>
                ) : (
                  <>
                    <select
                      value={targetTableId}
                      onChange={(e) => setTargetTableId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {emptyTables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.table_name} ({t.floor_name})
                        </option>
                      ))}
                    </select>
                    <Button isLoading={busy} onClick={handleMoveTable}>
                      Confirm Move Table
                    </Button>
                  </>
                )}
              </div>
            )}

            {activeTool === 'merge' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Link extra empty tables onto this session so scanning either
                  table QR joins the same group bill.
                </p>
                {emptyTables.length === 0 ? (
                  <p className="text-sm text-amber-700">
                    No empty tables available to merge.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {emptyTables.map((t) => {
                        const checked = mergeTableIds.includes(t.id);
                        return (
                          <label
                            key={t.id}
                            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setMergeTableIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== t.id)
                                    : [...prev, t.id]
                                )
                              }
                              className="rounded border-slate-300 text-brand"
                            />
                            {t.table_name} ({t.floor_name})
                          </label>
                        );
                      })}
                    </div>
                    <Button
                      isLoading={busy}
                      disabled={mergeTableIds.length === 0}
                      onClick={handleMergeTables}
                    >
                      Merge Selected Tables
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <ManagerOverrideModal
        open={Boolean(overrideAction)}
        title={
          overrideAction?.kind === 'VOID_ITEM'
            ? `Void "${overrideAction.itemName}"`
            : overrideAction?.kind === 'DISCOUNT'
              ? 'Authorize Manual Discount'
              : overrideAction?.kind === 'UNPAID_TAB_VERBAL'
                ? 'Override Unpaid Tab Cap'
                : 'Write-Off Unpaid Table'
        }
        staffToken={staffSessionToken}
        allowedReasons={
          overrideAction?.kind === 'WRITE_OFF'
            ? [AuditReasonCode.CUSTOMER_LEFT, AuditReasonCode.OTHER]
            : overrideAction?.kind === 'DISCOUNT'
              ? [
                  AuditReasonCode.VIP_STAFF_DISCOUNT,
                  AuditReasonCode.QUALITY_ISSUE,
                  AuditReasonCode.OTHER,
                ]
              : [
                  AuditReasonCode.SPILLED,
                  AuditReasonCode.QUALITY_ISSUE,
                  AuditReasonCode.WRONG_ENTRY,
                  AuditReasonCode.OUT_OF_STOCK,
                  AuditReasonCode.OTHER,
                ]
        }
        onClose={() => setOverrideAction(null)}
        onAuthorized={executeOverrideAction}
      />
    </>
  );
}
