import { useMemo, useState } from 'react';
import { Search, Eye, RotateCcw, FileText, X } from 'lucide-react';
import type { PaymentMethod, StoreSettings, TaxInvoice } from '../types';
import { formatMoney } from '../utils/currency';

interface InvoicesViewProps {
  invoices: TaxInvoice[];
  settings: StoreSettings;
  canRefund?: boolean;
  onViewInvoice: (invoice: TaxInvoice) => void;
  onRefundInvoice: (invoiceId: string, reason: string) => Promise<void>;
}

export function InvoicesView({
  invoices,
  settings,
  canRefund = true,
  onViewInvoice,
  onRefundInvoice,
}: InvoicesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'refunded'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethod>('all');
  const [refundTarget, setRefundTarget] = useState<TaxInvoice | null>(null);
  const [refundReason, setRefundReason] = useState('استرجاع العميل للبضاعة');
  const [refunding, setRefunding] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (paymentFilter !== 'all' && inv.paymentMethod !== paymentFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.customerName && inv.customerName.toLowerCase().includes(q)) ||
        inv.cashierName.toLowerCase().includes(q)
      );
    });
  }, [invoices, search, statusFilter, paymentFilter]);

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    setRefunding(true);
    try {
      await onRefundInvoice(refundTarget.id, refundReason.trim() || 'مرتجع عميل');
      setRefundTarget(null);
    } finally {
      setRefunding(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برقم الفاتورة أو اسم العميل..."
                className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg w-64 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'completed', label: 'مكتملة' },
                  { id: 'refunded', label: 'مسترجعة' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    statusFilter === s.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentMethod)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">كل طرق الدفع</option>
              <option value="cash">نقدي</option>
              <option value="card">شبكة / بطاقة</option>
              <option value="split">دفع مقسم</option>
              <option value="debt">دين / آجل</option>
            </select>
          </div>

          <div className="text-xs text-slate-500">
            إجمالي النتائج: <span className="font-mono-num font-bold text-slate-900">{filtered.length}</span> فاتورة
          </div>
        </div>

        {/* Invoices Table */}
        <div className="overflow-x-auto">
          {filtered.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">لا توجد فواتير ضريبية مطابقة</p>
            </div>
          ) : (
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">رقم الفاتورة</th>
                  <th className="py-3 px-4 font-semibold">التاريخ والوقت</th>
                  <th className="py-3 px-4 font-semibold">العميل والكاشير</th>
                  <th className="py-3 px-4 font-semibold text-center">الأصناف</th>
                  <th className="py-3 px-4 font-semibold text-center">طريقة الدفع</th>
                  {settings.vatRate > 0 && (
                    <>
                      <th className="py-3 px-4 font-semibold text-center">قبل الضريبة</th>
                      <th className="py-3 px-4 font-semibold text-center">الضريبة</th>
                    </>
                  )}
                  <th className="py-3 px-4 font-semibold text-center">الإجمالي</th>
                  <th className="py-3 px-4 font-semibold text-center">الحالة</th>
                  <th className="py-3 px-4 font-semibold text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((inv) => {
                  const payText =
                    inv.paymentMethod === 'cash'
                      ? 'نقدي'
                      : inv.paymentMethod === 'card'
                        ? 'شبكة'
                        : inv.paymentMethod === 'debt'
                          ? 'دين / آجل'
                          : 'مقسم';

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                        {new Date(inv.createdAt).toLocaleString('ar-SA', {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {inv.customerName || 'عميل نقدي'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {inv.vatRate > 0
                            ? inv.type === 'standard'
                              ? 'ضريبية B2B · '
                              : 'ضريبية مبسطة · '
                            : ''}
                          {inv.cashierName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono-num text-slate-700">
                        {inv.items.length}
                      </td>
                      <td className="py-3 px-4 text-center text-slate-700">{payText}</td>
                      {settings.vatRate > 0 && (
                        <>
                          <td className="py-3 px-4 text-center font-mono-num text-slate-600">
                            {formatMoney(inv.subtotalBeforeTax)}
                          </td>
                          <td className="py-3 px-4 text-center font-mono-num text-slate-600">
                            {formatMoney(inv.vatAmount)}
                          </td>
                        </>
                      )}
                      <td className="py-3 px-4 text-center">
                        <div className="font-mono-num font-bold text-slate-900">
                          {formatMoney(inv.grandTotal)} {settings.currency}
                        </div>
                        {inv.paymentMethod === 'debt' &&
                          inv.status !== 'refunded' &&
                          (inv.debtRemaining ?? 0) > 0 && (
                            <div className="font-mono-num text-[11px] font-semibold text-red-700">
                              متبقي: {formatMoney(inv.debtRemaining ?? 0)}
                            </div>
                          )}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold ${
                            inv.status === 'refunded' ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {inv.status === 'refunded' ? 'مسترجعة' : 'مكتملة'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            عرض وطباعة
                          </button>
                          {canRefund && inv.status !== 'refunded' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundTarget(inv);
                                setRefundReason('استرجاع العميل للبضاعة');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-md transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              مرتجع
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Refund Confirmation Modal */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmRefund}
            className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">
                تأكيد استرجاع فاتورة <span className="font-mono-num">{refundTarget.invoiceNumber}</span>
              </h3>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <p className="text-xs text-slate-600 leading-relaxed">
                سيتم تسجيل الفاتورة كمسترجعة وإعادة جميع الكميات المباعة (
                <span className="font-mono-num font-bold">{refundTarget.items.length}</span> أصناف)
                تلقائياً إلى رصيد المخزون.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  سبب الاسترجاع
                </label>
                <input
                  type="text"
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={refunding}
                className="px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
              >
                {refunding ? 'جاري الاسترجاع...' : 'تأكيد المرتجع وإعادة المخزون'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
