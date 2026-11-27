import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  TrendingUp,
  Banknote,
  CreditCard,
  ReceiptText,
  FileSpreadsheet,
  CheckCircle2,
  WalletCards,
} from 'lucide-react';
import type { DebtRecord, Product, StoreSettings, TaxInvoice } from '../types';
import { formatMoney } from '../utils/currency';
import {
  exportAccountingReport,
  type ExportDataset,
  type ExportFormat,
} from '../utils/exportAccounting';

interface ReportsViewProps {
  invoices: TaxInvoice[];
  products: Product[];
  debts?: DebtRecord[];
  settings: StoreSettings;
}

const PERIOD_LABELS: Record<'today' | '7d' | '30d' | 'all', string> = {
  today: 'مبيعات اليوم',
  '7d': 'آخر 7 أيام',
  '30d': 'آخر 30 يوم',
  all: 'كل الفترات',
};

export function ReportsView({ invoices, products, debts = [], settings }: ReportsViewProps) {
  const [period, setPeriod] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('xlsx');
  const [exportSuccessMsg, setExportSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!exportSuccessMsg) return;
    const t = setTimeout(() => setExportSuccessMsg(null), 4000);
    return () => clearTimeout(t);
  }, [exportSuccessMsg]);

  const periodInvoices = useMemo(() => {
    const now = new Date();
    return invoices.filter((inv) => {
      if (period === 'all') return true;
      const d = new Date(inv.createdAt);
      if (period === 'today') {
        return (
          d.getFullYear() === now.getFullYear() &&
          d.getMonth() === now.getMonth() &&
          d.getDate() === now.getDate()
        );
      }
      const days = period === '7d' ? 7 : 30;
      const diffMs = now.getTime() - d.getTime();
      return diffMs <= days * 24 * 60 * 60 * 1000;
    });
  }, [invoices, period]);

  const metrics = useMemo(() => {
    const completed = periodInvoices.filter((i) => i.status === 'completed');
    const refunded = periodInvoices.filter((i) => i.status === 'refunded');

    let grossSales = 0;
    let netSalesBeforeTax = 0;
    let vatCollected = 0;
    let taxableSales = 0;
    let exemptSales = 0;
    let estimatedCost = 0;
    let cashTotal = 0;
    let cardTotal = 0;
    let debtTotal = 0;

    const productSalesMap = new Map<
      string,
      { name: string; barcode: string; qty: number; revenue: number }
    >();

    for (const inv of completed) {
      grossSales += inv.grandTotal;
      netSalesBeforeTax += inv.subtotalBeforeTax;
      vatCollected += inv.vatAmount;
      taxableSales += inv.taxableAmount;
      exemptSales += inv.exemptAmount;

      if (inv.paymentMethod === 'cash') {
        cashTotal += inv.grandTotal;
      } else if (inv.paymentMethod === 'card') {
        cardTotal += inv.grandTotal;
      } else if (inv.paymentMethod === 'debt') {
        const paidPortion = Math.max(0, inv.debtPaidAmount ?? inv.cashPaid);
        const unpaidPortion = inv.debtRemaining ?? Math.max(0, inv.grandTotal - paidPortion);
        cashTotal += paidPortion;
        debtTotal += unpaidPortion;
      } else {
        cashTotal += Math.max(0, inv.cashPaid - inv.changeDue);
        cardTotal += inv.cardPaid;
      }

      for (const item of inv.items) {
        estimatedCost += item.costPrice * item.quantity;
        const prev = productSalesMap.get(item.productId) || {
          name: item.name,
          barcode: item.barcode,
          qty: 0,
          revenue: 0,
        };
        prev.qty += item.quantity;
        prev.revenue += item.totalAmount;
        productSalesMap.set(item.productId, prev);
      }
    }

    const refundedTotal = refunded.reduce((sum, i) => sum + i.grandTotal, 0);
    const discountTotal = completed.reduce((sum, i) => sum + i.discountTotal, 0);
    const estimatedProfit = netSalesBeforeTax - estimatedCost;
    const averageInvoice = completed.length > 0 ? grossSales / completed.length : 0;

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return {
      completedCount: completed.length,
      refundedCount: refunded.length,
      refundedTotal,
      discountTotal,
      estimatedCost,
      averageInvoice,
      grossSales,
      netSalesBeforeTax,
      vatCollected,
      taxableSales,
      exemptSales,
      estimatedProfit,
      cashTotal,
      cardTotal,
      debtTotal,
      topProducts,
    };
  }, [periodInvoices]);

  const handleExport = (dataset: ExportDataset) => {
    const filename = exportAccountingReport({
      dataset,
      format: exportFormat,
      periodLabel: PERIOD_LABELS[period],
      invoices: periodInvoices,
      products,
      debts,
      settings,
    });
    setExportSuccessMsg(`تم تنزيل الملف المحاسبي: ${filename}`);
  };

  const cashPct =
    metrics.grossSales > 0 ? Math.round((metrics.cashTotal / metrics.grossSales) * 100) : 0;
  const cardPct =
    metrics.grossSales > 0 ? Math.round((metrics.cardTotal / metrics.grossSales) * 100) : 0;
  const debtPct =
    metrics.grossSales > 0 ? Math.round((metrics.debtTotal / metrics.grossSales) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Top Period Filter & Accounting Export Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'today', label: 'مبيعات اليوم' },
                { id: '7d', label: 'آخر 7 أيام' },
                { id: '30d', label: 'آخر 30 يوم' },
                { id: 'all', label: 'كل الفترات' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  period === p.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Format Toggle: Excel vs CSV */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setExportFormat('xlsx')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  exportFormat === 'xlsx'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => setExportFormat('csv')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  exportFormat === 'csv'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                CSV (.csv)
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleExport('sales')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تصدير المبيعات
            </button>
            <button
              type="button"
              onClick={() => handleExport('inventory')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تصدير المخزون
            </button>
            <button
              type="button"
              onClick={() => handleExport('all')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              تصدير الملف المحاسبي الشامل
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
          <span>
            تصدير المبيعات يشمل الفترة المحددة ({PERIOD_LABELS[period]}) · ملف Excel الشامل يتضمن أوراق عمل (ملخص المحاسبة، سجل الفواتير، مبيعات الأصناف، سجل الديون، وجرد المخزون)
          </span>
          {exportSuccessMsg && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              {exportSuccessMsg}
            </span>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            {settings.vatRate > 0 ? 'إجمالي المبيعات (شامل الضريبة)' : 'إجمالي المبيعات'}
          </div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {formatMoney(metrics.grossSales)}{' '}
            <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            من {metrics.completedCount} فاتورة مكتملة
          </div>
        </div>

        {settings.vatRate > 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">ضريبة القيمة المضافة المحصلة</div>
            <div className="font-mono-num text-2xl font-bold text-emerald-700 mt-1">
              {formatMoney(metrics.vatCollected)}{' '}
              <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">النسبة الأساسية {settings.vatRate}%</div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">متوسط قيمة الفاتورة</div>
            <div className="font-mono-num text-2xl font-bold text-emerald-700 mt-1">
              {formatMoney(metrics.averageInvoice)}{' '}
              <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">معدل الإنفاق لكل سلة</div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">صافي الربح التقديري</div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {formatMoney(metrics.estimatedProfit)}{' '}
            <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">صافي المبيعات مطروحاً منها التكلفة</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">المرتجعات والإشعارات الدائنة</div>
          <div className="font-mono-num text-2xl font-bold text-red-700 mt-1">
            {formatMoney(metrics.refundedTotal)}{' '}
            <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            عدد الفواتير المسترجعة: {metrics.refundedCount}
          </div>
        </div>
      </div>

      {/* Two-Column Breakdown: VAT / Profit Summary + Payment Methods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {settings.vatRate > 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <ReceiptText className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">ملخص الإقرار الضريبي للفترة</h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">المبيعات الخاضعة للنسبة الأساسية ({settings.vatRate}%)</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(metrics.taxableSales)} {settings.currency}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">المبيعات المعفاة من الضريبة (0%)</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(metrics.exemptSales)} {settings.currency}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">صافي المبيعات قبل الضريبة</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(metrics.netSalesBeforeTax)} {settings.currency}
                </span>
              </div>
              <div className="py-3 flex justify-between text-sm font-bold text-emerald-800 bg-emerald-50/70 px-3 rounded-lg mt-2">
                <span>إجمالي ضريبة القيمة المضافة المستحقة</span>
                <span className="font-mono-num">
                  {formatMoney(metrics.vatCollected)} {settings.currency}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <ReceiptText className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">ملخص المبيعات والتكلفة للفترة</h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">إجمالي المبيعات المحصلة</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(metrics.grossSales)} {settings.currency}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">إجمالي الخصومات الممنوحة</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(metrics.discountTotal)} {settings.currency}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">تكلفة البضاعة المباعة</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(metrics.estimatedCost)} {settings.currency}
                </span>
              </div>
              <div className="py-3 flex justify-between text-sm font-bold text-emerald-800 bg-emerald-50/70 px-3 rounded-lg mt-2">
                <span>صافي الربح التقديري</span>
                <span className="font-mono-num">
                  {formatMoney(metrics.estimatedProfit)} {settings.currency}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Payment Methods Split */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-bold text-slate-900">توزيع التحصيل حسب طريقة الدفع</h3>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  التحصيل النقدي (الصندوق)
                </span>
                <span className="font-mono-num font-bold text-slate-900">
                  {formatMoney(metrics.cashTotal)} {settings.currency} ({cashPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${cashPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <CreditCard className="w-4 h-4 text-slate-700" />
                  نقاط البيع والشبكة (مدى / بطاقات)
                </span>
                <span className="font-mono-num font-bold text-slate-900">
                  {formatMoney(metrics.cardTotal)} {settings.currency} ({cardPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-slate-800 rounded-full transition-all"
                  style={{ width: `${cardPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <WalletCards className="w-4 h-4 text-amber-600" />
                  البيع الآجل (رصيد الديون غير المسدد)
                </span>
                <span className="font-mono-num font-bold text-slate-900">
                  {formatMoney(metrics.debtTotal)} {settings.currency} ({debtPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full transition-all"
                  style={{ width: `${debtPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Top Selling Products */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">الأصناف الأكثر مبيعاً</h3>
        </div>
        {metrics.topProducts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            لا توجد مبيعات مسجلة في هذه الفترة
          </div>
        ) : (
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">#</th>
                <th className="py-2.5 px-4 font-semibold">المنتج</th>
                <th className="py-2.5 px-4 font-semibold">الباركود</th>
                <th className="py-2.5 px-4 font-semibold text-center">الكمية المباعة</th>
                <th className="py-2.5 px-4 font-semibold text-left">إجمالي المبيعات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metrics.topProducts.map((tp, idx) => (
                <tr key={tp.barcode} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono-num text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{tp.name}</td>
                  <td className="py-2.5 px-4 font-mono-num text-slate-500">{tp.barcode}</td>
                  <td className="py-2.5 px-4 text-center font-mono-num font-medium">{tp.qty}</td>
                  <td className="py-2.5 px-4 text-left font-mono-num font-bold text-slate-900">
                    {formatMoney(tp.revenue)} {settings.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
