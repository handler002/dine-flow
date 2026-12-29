'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, Info, Printer, RefreshCw, RotateCcw, Star } from 'lucide-react';
import { formatMoney } from '@food-platform/shared';
import { Badge, Button, Modal } from '@/components/ui';
import { ApiClientError, apiRequest } from '@/lib/api';
import { getAdminSession } from '@/lib/admin-auth';
import {
  daysAgoIsoDate,
  downloadProtectedCsv,
  todayIsoDate,
} from '@/lib/admin-csv';

export type ReportTab =
  | 'DAILY_CLOSING'
  | 'SALES'
  | 'AUDIT_VOIDS'
  | 'TAX_INVOICES'
  | 'FEEDBACK';

interface DailyClosingPayload {
  date: string;
  currency_code: string;
  totals: {
    invoice_count: number;
    gross_subtotal_minor: number;
    discount_total_minor: number;
    grand_total_minor: number;
    refunds_minor: number;
    net_revenue_minor: number;
    dine_in_revenue_minor: number;
    takeaway_revenue_minor: number;
  };
  payment_breakdown: Record<string, number>;
  cash_drawer_shifts: Array<{
    id: string;
    opening_float_minor: number;
    expected_cash_minor: number | null;
    actual_counted_cash_minor: number | null;
    variance_minor: number | null;
    status: string;
  }>;
  audit_red_flags_count: number;
  items_to_review: {
    served_orders_missing_invoice: number;
    idle_open_tables_over_90m: number;
    cash_drawer_variance_count: number;
  };
}

interface SalesPayload {
  from: string;
  to: string;
  currency_code: string;
  invoice_count: number;
  total_revenue_minor: number;
  average_bill_minor: number;
  hourly_heatmap?: Array<{
    hour: number;
    label: string;
    invoice_count: number;
    revenue_minor: number;
  }>;
  top_items: Array<{
    menu_item_id: string;
    name: string;
    quantity: number;
    revenue_minor: number;
  }>;
}

interface MenuPerfPayload {
  currency_code: string;
  items: Array<{
    menu_item_id: string;
    name: string;
    category_name: string;
    dietary_type: string;
    quantity_sold: number;
    gross_revenue_minor: number;
    revenue_share_percent: number;
    unit_cogs_minor?: number | null;
    total_cogs_minor?: number | null;
    gross_profit_minor?: number | null;
    margin_percent?: number | null;
  }>;
}

interface AuditVoidsPayload {
  timezone?: string;
  logs: Array<{
    id: string;
    created_at: string;
    action_type: string;
    entity_type: string;
    reason_code: string;
    reason_note: string | null;
    monetary_impact_minor: number;
    actor_type: string;
    actor_staff?: { id: string; full_name: string } | null;
    approver_manager?: { id: string; full_name: string } | null;
  }>;
}

interface TaxInvoicesPayload {
  invoices: Array<{
    id: string;
    invoice_number: string;
    issued_at: string;
    subtotal_minor: number;
    discount_minor: number;
    grand_total_minor: number;
    tax_breakdown_json?: Array<{
      name: string;
      rateBps?: number;
      amountMinor?: number;
      amount_minor?: number;
    }> | null;
    payments: Array<{ method: string; amount_minor: number }>;
    credit_notes?: Array<{
      id: string;
      credit_note_number: string;
      refund_amount_minor: number;
    }>;
  }>;
  credit_notes: Array<{
    id: string;
    credit_note_number: string;
    refund_amount_minor: number;
    refund_method: string;
    reason?: string;
    reason_note?: string | null;
    created_at: string;
    original_invoice: { invoice_number: string };
  }>;
}

interface FeedbackPayload {
  from: string;
  to: string;
  currency_code: string;
  summary: {
    total_ratings: number;
    average_stars: number;
    distribution: Record<string, number>;
  };
  ratings: Array<{
    id: string;
    invoice_id: string;
    invoice_number: string;
    grand_total_minor: number;
    source_label: string;
    customer_name: string | null;
    customer_contact: string | null;
    stars: number;
    comment: string | null;
    created_at: string;
  }>;
}

function MetricTooltip({ text }: { text: string }) {
  return (
    <span
      title={text}
      aria-label={text}
      className="inline-flex cursor-help items-center text-slate-400 hover:text-slate-600"
    >
      <Info className="h-3.5 w-3.5" />
    </span>
  );
}

export function ReportsWorkspace({
  initialTab = 'DAILY_CLOSING',
}: {
  initialTab?: ReportTab;
}) {
  const [activeTab, setActiveTab] = useState<ReportTab>(initialTab);
  const [fromDate, setFromDate] = useState(() => daysAgoIsoDate(0));
  const [toDate, setToDate] = useState(() => todayIsoDate());
  const [periodPreset, setPeriodPreset] = useState<
    'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH' | 'CUSTOM'
  >('TODAY');

  const applyPreset = (
    preset: 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH'
  ) => {
    setPeriodPreset(preset);
    if (preset === 'TODAY') {
      const today = todayIsoDate();
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'YESTERDAY') {
      const y = daysAgoIsoDate(1);
      setFromDate(y);
      setToDate(y);
    } else if (preset === 'WEEK') {
      setFromDate(daysAgoIsoDate(6));
      setToDate(todayIsoDate());
    } else if (preset === 'MONTH') {
      setFromDate(daysAgoIsoDate(29));
      setToDate(todayIsoDate());
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    if (tabParam === 'feedback') setActiveTab('FEEDBACK');
    else if (tabParam === 'sales') setActiveTab('SALES');
    else if (tabParam === 'audit-voids') setActiveTab('AUDIT_VOIDS');
    else if (tabParam === 'tax-invoices') setActiveTab('TAX_INVOICES');
    else if (tabParam === 'daily-closing') setActiveTab('DAILY_CLOSING');
  }, []);

  const [dailyClosing, setDailyClosing] = useState<DailyClosingPayload | null>(
    null
  );
  const [sales, setSales] = useState<SalesPayload | null>(null);
  const [menuPerf, setMenuPerf] = useState<MenuPerfPayload | null>(null);
  const [auditVoids, setAuditVoids] = useState<AuditVoidsPayload | null>(null);
  const [taxInvoices, setTaxInvoices] = useState<TaxInvoicesPayload | null>(
    null
  );
  const [feedback, setFeedback] = useState<FeedbackPayload | null>(null);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Refund / Credit Note Modal (TAX_INVOICES tab)
  const [refundTarget, setRefundTarget] = useState<{
    invoiceId: string;
    invoiceNumber: string;
    maxRefundableMinor: number;
  } | null>(null);
  const [refundAmountRupees, setRefundAmountRupees] = useState('');
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'GATEWAY_REVERSAL'>(
    'CASH'
  );
  const [refundReason, setRefundReason] = useState('');
  const [refundManagerPin, setRefundManagerPin] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = getAdminSession();
    if (!session || !refundTarget) return;

    const amountMinor = Math.round((Number(refundAmountRupees) || 0) * 100);
    if (
      amountMinor <= 0 ||
      amountMinor > refundTarget.maxRefundableMinor
    ) {
      setRefundError(
        `Enter an amount between 0.01 and ${(refundTarget.maxRefundableMinor / 100).toFixed(2)}.`
      );
      return;
    }
    if (refundReason.trim().length < 3) {
      setRefundError('Enter a refund reason (min 3 characters).');
      return;
    }
    if (!/^\d{4}$/.test(refundManagerPin)) {
      setRefundError('Enter your 4-digit Manager Override PIN.');
      return;
    }

    setRefundBusy(true);
    setRefundError(null);
    try {
      const pinRes = await apiRequest<{ override_token: string }>(
        '/api/v1/auth/manager/verify-pin',
        {
          method: 'POST',
          bearerToken: session.accessToken,
          body: { pin: refundManagerPin },
        }
      );

      const res = await apiRequest<{
        credit_note: { credit_note_number: string };
      }>(`/api/v1/billing/invoices/${refundTarget.invoiceId}/refund`, {
        method: 'POST',
        bearerToken: session.accessToken,
        overrideToken: pinRes.override_token,
        body: {
          refund_amount_minor: amountMinor,
          refund_method: refundMethod,
          reason: refundReason.trim(),
        },
      });

      setNotice(
        `Issued Credit Note ${res.credit_note.credit_note_number} for ${refundTarget.invoiceNumber}.`
      );
      setRefundTarget(null);
      setRefundManagerPin('');
      setRefundReason('');
      await loadTab();
    } catch (err) {
      setRefundError(
        err instanceof ApiClientError ? err.message : 'Failed to issue refund.'
      );
    } finally {
      setRefundBusy(false);
    }
  };

  const loadTab = useCallback(async () => {
    const session = getAdminSession();
    if (!session) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'DAILY_CLOSING') {
        const res = await apiRequest<DailyClosingPayload>(
          `/api/v1/reports/daily-closing?date=${toDate}`,
          { bearerToken: session.accessToken }
        );
        setDailyClosing(res);
      } else if (activeTab === 'SALES') {
        const [salesRes, menuRes] = await Promise.all([
          apiRequest<SalesPayload>(
            `/api/v1/reports/sales?from=${fromDate}&to=${toDate}`,
            { bearerToken: session.accessToken }
          ),
          apiRequest<MenuPerfPayload>(
            `/api/v1/reports/menu?from=${fromDate}&to=${toDate}`,
            { bearerToken: session.accessToken }
          ),
        ]);
        setSales(salesRes);
        setMenuPerf(menuRes);
      } else if (activeTab === 'AUDIT_VOIDS') {
        const res = await apiRequest<AuditVoidsPayload>(
          `/api/v1/reports/audit-voids?from=${fromDate}&to=${toDate}`,
          { bearerToken: session.accessToken }
        );
        setAuditVoids(res);
      } else if (activeTab === 'TAX_INVOICES') {
        const res = await apiRequest<TaxInvoicesPayload>(
          `/api/v1/reports/tax-invoices?from=${fromDate}&to=${toDate}`,
          { bearerToken: session.accessToken }
        );
        setTaxInvoices(res);
      } else if (activeTab === 'FEEDBACK') {
        const res = await apiRequest<FeedbackPayload>(
          `/api/v1/reports/feedback?from=${fromDate}&to=${toDate}`,
          { bearerToken: session.accessToken }
        );
        setFeedback(res);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'API offline — connect backend to load report metrics.'
      );
    } finally {
      setLoading(false);
    }
  }, [activeTab, fromDate, toDate]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const handleExportCsv = async (
    kind: 'menu' | 'audit-voids' | 'tax-invoices' | 'feedback'
  ) => {
    const session = getAdminSession();
    if (!session) return;
    setExporting(true);
    try {
      await downloadProtectedCsv(
        `/api/v1/reports/${kind}?from=${fromDate}&to=${toDate}&format=csv`,
        `${kind}-${fromDate}-to-${toDate}.csv`,
        session.accessToken
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not export CSV report.'
      );
    } finally {
      setExporting(false);
    }
  };

  const currency =
    dailyClosing?.currency_code ||
    sales?.currency_code ||
    menuPerf?.currency_code ||
    feedback?.currency_code ||
    'INR';

  const rowCountForCurrentCsv =
    activeTab === 'SALES'
      ? menuPerf?.items.length ?? 0
      : activeTab === 'AUDIT_VOIDS'
        ? auditVoids?.logs.length ?? 0
        : activeTab === 'TAX_INVOICES'
          ? taxInvoices?.invoices.length ?? 0
          : activeTab === 'FEEDBACK'
            ? feedback?.ratings.length ?? 0
            : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Financial Reports &amp; Audits
          </h1>
          <p className="text-sm text-slate-500">
            Daily Closing cash vs digital breakdown, item velocity, void audit
            trail, and GST tax ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['TODAY', 'YESTERDAY', 'WEEK', 'MONTH'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => applyPreset(preset)}
              className={[
                'rounded-lg border px-2.5 py-1 text-xs font-semibold',
                periodPreset === preset
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              ].join(' ')}
            >
              {preset === 'TODAY'
                ? 'Today'
                : preset === 'YESTERDAY'
                  ? 'Yesterday'
                  : preset === 'WEEK'
                    ? '7 Days'
                    : '30 Days'}
            </button>
          ))}
          {activeTab !== 'DAILY_CLOSING' && (
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPeriodPreset('CUSTOM');
                setFromDate(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
            />
          )}
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setPeriodPreset('CUSTOM');
              setToDate(e.target.value);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
          />
          <Button
            variant="outline"
            size="sm"
            isLoading={loading}
            onClick={() => void loadTab()}
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="h-4 w-4" />
            Print / PDF
          </Button>
          {activeTab !== 'DAILY_CLOSING' && (
            <Button
              size="sm"
              disabled={exporting || rowCountForCurrentCsv === 0}
              isLoading={exporting}
              onClick={() =>
                void handleExportCsv(
                  activeTab === 'SALES'
                    ? 'menu'
                    : activeTab === 'AUDIT_VOIDS'
                      ? 'audit-voids'
                      : activeTab === 'FEEDBACK'
                        ? 'feedback'
                        : 'tax-invoices'
                )
              }
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          )}
        </div>
      </div>

      {/* Scrollable Tabs on Mobile (390px safe) */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: 'DAILY_CLOSING' as const, label: 'Daily Closing' },
          { id: 'SALES' as const, label: 'Sales & Item Velocity' },
          { id: 'AUDIT_VOIDS' as const, label: 'Audit & Voids' },
          { id: 'TAX_INVOICES' as const, label: 'Tax & Invoices' },
          { id: 'FEEDBACK' as const, label: 'Customer Feedback' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={[
              'shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors',
              activeTab === tab.id
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            ].join(' ')}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {error}
        </div>
      )}

      {activeTab === 'DAILY_CLOSING' && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <span>Net Revenue</span>
                <MetricTooltip text="Settled Invoice Grand Totals minus Credit Note Refunds issued on this date." />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {formatMoney(
                  dailyClosing?.totals.net_revenue_minor ?? 0,
                  currency
                )}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {dailyClosing?.totals.invoice_count ?? 0} settled invoices
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <span>Dine-In vs Takeaway</span>
                <MetricTooltip text="Split between Table Sessions and Self-Pickup orders invoiced on this date." />
              </div>
              <p className="mt-2 text-sm font-bold text-slate-900">
                Dine-In:{' '}
                {formatMoney(
                  dailyClosing?.totals.dine_in_revenue_minor ?? 0,
                  currency
                )}
              </p>
              <p className="mt-0.5 text-sm font-bold text-sky-700">
                Takeaway:{' '}
                {formatMoney(
                  dailyClosing?.totals.takeaway_revenue_minor ?? 0,
                  currency
                )}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <span>Discounts &amp; Refunds</span>
                <MetricTooltip text="Manager-authorized bill discounts plus post-settlement cash or digital refunds." />
              </div>
              <p className="mt-2 text-sm font-bold text-amber-700">
                Discounts:{' '}
                {formatMoney(
                  dailyClosing?.totals.discount_total_minor ?? 0,
                  currency
                )}
              </p>
              <p className="mt-0.5 text-sm font-bold text-rose-700">
                Refunds:{' '}
                {formatMoney(dailyClosing?.totals.refunds_minor ?? 0, currency)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <span>Exceptions to Review</span>
                <MetricTooltip text="Flags served orders missing an invoice, idle tables > 90m, or non-zero drawer variance." />
              </div>
              <p className="mt-2 text-sm text-slate-700">
                Missing Invoices:{' '}
                <strong>
                  {dailyClosing?.items_to_review.served_orders_missing_invoice ??
                    0}
                </strong>
              </p>
              <p className="mt-0.5 text-sm text-slate-700">
                Drawer Variance Shifts:{' '}
                <strong>
                  {dailyClosing?.items_to_review.cash_drawer_variance_count ??
                    0}
                </strong>
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">
              Payment Method Breakdown
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {Object.entries(
                dailyClosing?.payment_breakdown || {
                  CASH: 0,
                  UPI_ONLINE: 0,
                  CARD_ONLINE: 0,
                  CARD_POS_MACHINE: 0,
                  UPI_COUNTER_QR: 0,
                }
              ).map(([method, amountMinor]) => (
                <div
                  key={method}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-3"
                >
                  <p className="text-xs font-semibold text-slate-500">
                    {method.replace(/_/g, ' ')}
                  </p>
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(amountMinor, currency)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'SALES' && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Total Revenue
              </p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900">
                {formatMoney(sales?.total_revenue_minor ?? 0, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Invoices Settled
              </p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900">
                {sales?.invoice_count ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Average Bill Value
              </p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900">
                {formatMoney(sales?.average_bill_minor ?? 0, currency)}
              </p>
            </div>
          </div>

          {sales?.hourly_heatmap && sales.hourly_heatmap.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-bold text-slate-900">
                    Hourly Sales Heatmap
                  </h2>
                  <MetricTooltip text="Settled invoice revenue grouped by local hour of day in store timezone." />
                </div>
                <span className="text-xs text-slate-500">
                  Peak hour highlights rush periods
                </span>
              </div>
              <div className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-12">
                {sales.hourly_heatmap.map((bucket) => {
                  const maxRev = Math.max(
                    1,
                    ...sales.hourly_heatmap!.map((b) => b.revenue_minor)
                  );
                  const intensity = bucket.revenue_minor / maxRev;
                  return (
                    <div
                      key={bucket.hour}
                      title={`${bucket.label} · ${bucket.invoice_count} bill(s) · ${formatMoney(bucket.revenue_minor, currency)}`}
                      className={[
                        'rounded-xl border p-2 text-center',
                        bucket.revenue_minor === 0
                          ? 'border-slate-100 bg-slate-50 text-slate-400'
                          : intensity >= 0.65
                            ? 'border-orange-300 bg-orange-100 text-orange-950'
                            : intensity >= 0.3
                              ? 'border-amber-200 bg-amber-50 text-amber-900'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-900',
                      ].join(' ')}
                    >
                      <p className="font-mono text-[10px] font-semibold">
                        {bucket.label.slice(0, 2)}h
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold">
                        {bucket.invoice_count}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Dish Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Dietary</th>
                    <th className="px-4 py-3 text-right">Qty Sold</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">COGS</th>
                    <th className="px-4 py-3 text-right">Margin</th>
                    <th className="px-4 py-3 text-right">Share %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!menuPerf?.items.length ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No item sales found for the selected range.
                      </td>
                    </tr>
                  ) : (
                    menuPerf.items.map((item) => (
                      <tr key={item.menu_item_id}>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {item.name}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.category_name}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="neutral">
                            {item.dietary_type === 'NON_VEG'
                              ? 'Non-Veg'
                              : item.dietary_type}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {item.quantity_sold}
                        </td>
                        <td className="px-4 py-3 text-right font-bold">
                          {formatMoney(item.gross_revenue_minor, currency)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {item.total_cogs_minor !== null &&
                          item.total_cogs_minor !== undefined
                            ? formatMoney(item.total_cogs_minor, currency)
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                          {item.margin_percent !== null &&
                          item.margin_percent !== undefined
                            ? `${item.margin_percent}%`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {item.revenue_share_percent}%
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

      {activeTab === 'AUDIT_VOIDS' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Staff / Approver</th>
                  <th className="px-4 py-3 text-right">Monetary Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!auditVoids?.logs.length ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-sm text-slate-500"
                    >
                      No voids, discounts, write-offs, or audit logs in this
                      window.
                    </td>
                  </tr>
                ) : (
                  auditVoids.logs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        <div>
                          {new Date(log.created_at).toLocaleString('en-IN', {
                            timeZone: auditVoids.timezone || 'Asia/Kolkata',
                          })}{' '}
                          <span className="text-[10px] font-medium text-slate-400">
                            (Local)
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {new Date(log.created_at)
                            .toISOString()
                            .replace('T', ' ')
                            .slice(0, 19)}{' '}
                          UTC
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="danger">
                          {log.action_type.replace(/_/g, ' ')}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <span className="font-semibold">{log.reason_code}</span>
                        {log.reason_note ? ` — ${log.reason_note}` : ''}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {log.actor_staff?.full_name || log.actor_type}
                        {log.approver_manager
                          ? ` (Approved: ${log.approver_manager.full_name})`
                          : ''}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-rose-700">
                        {formatMoney(log.monetary_impact_minor, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'TAX_INVOICES' && (() => {
        const invoicesList = taxInvoices?.invoices ?? [];
        const totalBeforeTaxMinor = invoicesList.reduce(
          (s, i) => s + i.subtotal_minor,
          0
        );
        const componentTotals = new Map<string, number>();
        let totalTaxMinor = 0;
        for (const inv of invoicesList) {
          const components = inv.tax_breakdown_json ?? [];
          if (components.length > 0) {
            for (const c of components) {
              const amt = c.amountMinor ?? c.amount_minor ?? 0;
              totalTaxMinor += amt;
              componentTotals.set(
                c.name,
                (componentTotals.get(c.name) ?? 0) + amt
              );
            }
          } else {
            const diff = Math.max(
              0,
              inv.grand_total_minor + inv.discount_minor - inv.subtotal_minor
            );
            totalTaxMinor += diff;
          }
        }
        const totalRefundedMinor = (taxInvoices?.credit_notes ?? []).reduce(
          (s, cn) => s + cn.refund_amount_minor,
          0
        );

        return (
        <div className="space-y-4">
          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
              {notice}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Sales Before Tax
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">
                {formatMoney(totalBeforeTaxMinor, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Tax Collected (Components)
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">
                {formatMoney(totalTaxMinor, currency)}
              </p>
              {componentTotals.size > 0 && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {Array.from(componentTotals.entries())
                    .map(([k, v]) => `${k}: ${formatMoney(v, currency)}`)
                    .join(' · ')}
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Credit Notes / Refunds
              </p>
              <p className="mt-1 text-xl font-extrabold text-rose-700">
                {formatMoney(totalRefundedMinor, currency)}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Invoice #</th>
                    <th className="px-4 py-3">Issued</th>
                    <th className="px-4 py-3 text-right">Subtotal</th>
                    <th className="px-4 py-3 text-right">Tax Breakdown</th>
                    <th className="px-4 py-3 text-right">Discount</th>
                    <th className="px-4 py-3 text-right">Grand Total</th>
                    <th className="px-4 py-3">Payments</th>
                    <th className="px-4 py-3 text-right">Refund</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!taxInvoices?.invoices.length ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No tax invoices issued in the selected date range.
                      </td>
                    </tr>
                  ) : (
                    taxInvoices.invoices.map((inv) => {
                      const refundedMinor = (inv.credit_notes ?? []).reduce(
                        (sum, cn) => sum + cn.refund_amount_minor,
                        0
                      );
                      const refundableMinor = Math.max(
                        0,
                        inv.grand_total_minor - refundedMinor
                      );

                      return (
                        <tr key={inv.id}>
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {inv.invoice_number}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {new Date(inv.issued_at).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {formatMoney(inv.subtotal_minor, currency)}
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-slate-600">
                            {inv.tax_breakdown_json?.length
                              ? inv.tax_breakdown_json
                                  .map(
                                    (c) =>
                                      `${c.name}: ${formatMoney(c.amountMinor ?? c.amount_minor ?? 0, currency)}`
                                  )
                                  .join(', ')
                              : formatMoney(
                                  Math.max(
                                    0,
                                    inv.grand_total_minor +
                                      inv.discount_minor -
                                      inv.subtotal_minor
                                  ),
                                  currency
                                )}
                          </td>
                          <td className="px-4 py-3 text-right text-amber-700">
                            {formatMoney(inv.discount_minor, currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold">
                            {formatMoney(inv.grand_total_minor, currency)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {inv.payments
                              .map(
                                (p) =>
                                  `${p.method}: ${formatMoney(p.amount_minor, currency)}`
                              )
                              .join(', ') || '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {refundableMinor > 0 ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setRefundError(null);
                                  setRefundReason('');
                                  setRefundManagerPin('');
                                  setRefundAmountRupees(
                                    (refundableMinor / 100).toFixed(2)
                                  );
                                  setRefundTarget({
                                    invoiceId: inv.id,
                                    invoiceNumber: inv.invoice_number,
                                    maxRefundableMinor: refundableMinor,
                                  });
                                }}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Refund
                              </Button>
                            ) : (
                              <Badge variant="neutral">Refunded</Badge>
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

          {taxInvoices?.credit_notes.length ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4">
              <h3 className="text-sm font-bold text-rose-900">
                Credit Notes / Refunds ({taxInvoices.credit_notes.length})
              </h3>
              <ul className="mt-2 space-y-1 text-xs text-rose-800">
                {taxInvoices.credit_notes.map((cn) => (
                  <li key={cn.id}>
                    <strong>{cn.credit_note_number}</strong> (for{' '}
                    {cn.original_invoice.invoice_number}) —{' '}
                    {formatMoney(cn.refund_amount_minor, currency)} via{' '}
                    {cn.refund_method}
                    {cn.reason || cn.reason_note
                      ? ` (${cn.reason || cn.reason_note})`
                      : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        );
      })()}

      {activeTab === 'FEEDBACK' && (
        <div className="space-y-4">
          {/* Summary KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Average Rating</span>
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {feedback?.summary.total_ratings
                  ? `${feedback.summary.average_stars.toFixed(2)} / 5`
                  : '—'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Total Ratings
              </p>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {feedback?.summary.total_ratings ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                5-Star Reviews
              </p>
              <p className="mt-2 text-2xl font-extrabold text-emerald-700">
                {feedback?.summary.distribution?.['5'] ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Low Ratings (1–2★)
              </p>
              <p className="mt-2 text-2xl font-extrabold text-rose-700">
                {(feedback?.summary.distribution?.['1'] ?? 0) +
                  (feedback?.summary.distribution?.['2'] ?? 0)}
              </p>
            </div>
          </div>

          {/* Star Distribution */}
          {feedback?.summary.total_ratings ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900">
                Rating Breakdown
              </h3>
              <div className="mt-3 space-y-2">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count =
                    feedback.summary.distribution?.[String(star)] ?? 0;
                  const pct = Math.round(
                    (count / feedback.summary.total_ratings) * 100
                  );
                  return (
                    <div
                      key={star}
                      className="flex items-center gap-3 text-xs text-slate-700"
                    >
                      <span className="w-8 font-semibold">{star}★</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-amber-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-16 text-right font-medium text-slate-500">
                        {count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Feedback Entries Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Invoice / Source</th>
                    <th className="px-4 py-3">Rating</th>
                    <th className="px-4 py-3">Comment</th>
                    <th className="px-4 py-3">Receipt Contact</th>
                    <th className="px-4 py-3 text-right">Bill Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!feedback?.ratings.length ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No customer ratings submitted in the selected date
                        range.
                      </td>
                    </tr>
                  ) : (
                    feedback.ratings.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {new Date(item.created_at).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {item.invoice_number}
                          </div>
                          <div className="text-xs text-slate-500">
                            {item.source_label}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={[
                                  'h-4 w-4',
                                  s <= item.stars
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-200',
                                ].join(' ')}
                              />
                            ))}
                          </div>
                        </td>
                        <td className="max-w-xs px-4 py-3 text-xs text-slate-700">
                          {item.comment || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {item.customer_contact || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900">
                          {formatMoney(item.grand_total_minor, currency)}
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

      {/* Issue Refund / Credit Note Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Issue Refund — ${refundTarget?.invoiceNumber ?? ''}`}
        subtitle={
          refundTarget
            ? `Creates an official Credit Note (CN-...) referencing this invoice. Max refundable: ${formatMoney(refundTarget.maxRefundableMinor, currency)}`
            : undefined
        }
      >
        <form onSubmit={handleSubmitRefund} className="space-y-4">
          {refundError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {refundError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Refund Amount
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={
                  refundTarget
                    ? (refundTarget.maxRefundableMinor / 100).toFixed(2)
                    : undefined
                }
                value={refundAmountRupees}
                onChange={(e) => setRefundAmountRupees(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Refund Method
              </label>
              <select
                value={refundMethod}
                onChange={(e) =>
                  setRefundMethod(
                    e.target.value as 'CASH' | 'GATEWAY_REVERSAL'
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="CASH">Cash Refund from Drawer</option>
                <option value="GATEWAY_REVERSAL">
                  Online Gateway Reversal
                </option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Reason *
            </label>
            <input
              type="text"
              maxLength={200}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="e.g. Overcharged extra cold coffee / spoiled parcel"
              required
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Manager 4-Digit Override PIN *
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={refundManagerPin}
              onChange={(e) =>
                setRefundManagerPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              placeholder="••••"
              required
              className="mt-1 w-32 rounded-xl border border-slate-300 px-3 py-2 font-mono text-base tracking-widest"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRefundTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" isLoading={refundBusy}>
              Approve &amp; Issue Credit Note
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
