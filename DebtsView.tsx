import { useMemo, useState } from 'react';
import {
  Search,
  Wallet,
  Eye,
  Plus,
  X,
  CheckCircle2,
  Users,
  FileText,
  Phone,
  Calendar,
} from 'lucide-react';
import type { DebtRecord, StoreSettings, TaxInvoice } from '../types';
import { formatMoney } from '../utils/currency';

interface DebtsViewProps {
  debts: DebtRecord[];
  invoices: TaxInvoice[];
  settings: StoreSettings;
  canCreateManual?: boolean;
  canCollect?: boolean;
  onPayDebt: (
    debtId: string,
    payload: { amount: number; method: 'cash' | 'card'; note?: string }
  ) => Promise<void>;
  onCreateManualDebt: (payload: {
    customerName: string;
    customerPhone?: string;
    totalAmount: number;
    dueDate?: string;
    note?: string;
  }) => Promise<void>;
  onViewInvoice: (invoice: TaxInvoice) => void;
}

export function DebtsView({
  debts,
  invoices,
  settings,
  canCreateManual = true,
  canCollect = true,
  onPayDebt,
  onCreateManualDebt,
  onViewInvoice,
}: DebtsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'partial' | 'paid'>('all');
  const [viewMode, setViewMode] = useState<'records' | 'customers'>('records');

  // Pay Debt Modal
  const [payTarget, setPayTarget] = useState<DebtRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'card'>('cash');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  // Manual Debt Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualDueDate, setManualDueDate] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [creatingManual, setCreatingManual] = useState(false);

  const stats = useMemo(() => {
    const active = debts.filter((d) => d.status !== 'cancelled');
    const totalRemaining = active.reduce((s, d) => s + d.remainingAmount, 0);
    const totalPaid = active.reduce((s, d) => s + d.paidAmount, 0);
    const openCount = active.filter((d) => d.status === 'open' || d.status === 'partial').length;
    const uniqueDebtors = new Set(
      active
        .filter((d) => d.remainingAmount > 0)
        .map((d) => d.customerName.trim().toLowerCase())
    ).size;

    return { totalRemaining, totalPaid, openCount, uniqueDebtors };
  }, [debts]);

  const filteredDebts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return debts.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.customerName.toLowerCase().includes(q) ||
        d.invoiceNumber.toLowerCase().includes(q) ||
        (d.customerPhone && d.customerPhone.includes(q))
      );
    });
  }, [debts, search, statusFilter]);

  const customerSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        customerName: string;
        customerPhone?: string;
        recordsCount: number;
        totalAmount: number;
        paidAmount: number;
        remainingAmount: number;
        lastDate: string;
      }
    >();

    const q = search.trim().toLowerCase();
    for (const d of debts) {
      if (d.status === 'cancelled') continue;
      if (
        q &&
        !d.customerName.toLowerCase().includes(q) &&
        !(d.customerPhone && d.customerPhone.includes(q))
      ) {
        continue;
      }
      const key = d.customerName.trim().toLowerCase();
      const prev = map.get(key) || {
        customerName: d.customerName,
        customerPhone: d.customerPhone,
        recordsCount: 0,
        totalAmount: 0,
        paidAmount: 0,
        remainingAmount: 0,
        lastDate: d.createdAt,
      };
      prev.recordsCount += 1;
      prev.totalAmount += d.totalAmount;
      prev.paidAmount += d.paidAmount;
      prev.remainingAmount += d.remainingAmount;
      if (!prev.customerPhone && d.customerPhone) prev.customerPhone = d.customerPhone;
      if (d.createdAt > prev.lastDate) prev.lastDate = d.createdAt;
      map.set(key, prev);
    }

    return Array.from(map.values()).sort((a, b) => b.remainingAmount - a.remainingAmount);
  }, [debts, search]);

  const openPayModal = (debt: DebtRecord) => {
    setPayTarget(debt);
    setPayAmount(String(debt.remainingAmount));
    setPayMethod('cash');
    setPayNote('');
    setPayError(null);
  };

  const handleConfirmPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setPayError(null);
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayError('أدخل مبلغ تسديد أكبر من صفر');
      return;
    }
    setPaying(true);
    try {
      await onPayDebt(payTarget.id, {
        amount,
        method: payMethod,
        note: payNote.trim() || undefined,
      });
      setPayTarget(null);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'تعذر تسجيل الدفعة');
    } finally {
      setPaying(false);
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const amount = Number(manualAmount);
    if (!manualName.trim() || !Number.isFinite(amount) || amount <= 0) {
      setManualError('يرجى إدخال اسم العميل ومبلغ صحيح أكبر من صفر');
      return;
    }
    setCreatingManual(true);
    try {
      await onCreateManualDebt({
        customerName: manualName.trim(),
        customerPhone: manualPhone.trim() || undefined,
        totalAmount: amount,
        dueDate: manualDueDate || undefined,
        note: manualNote.trim() || undefined,
      });
      setManualOpen(false);
      setManualName('');
      setManualPhone('');
      setManualAmount('');
      setManualDueDate('');
      setManualNote('');
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'تعذر إضافة الدين');
    } finally {
      setCreatingManual(false);
    }
  };

  const statusMeta = (status: DebtRecord['status']) => {
    if (status === 'paid') return { label: 'مسدد بالكامل', cls: 'text-emerald-700' };
    if (status === 'partial') return { label: 'مسدد جزئياً', cls: 'text-amber-700' };
    if (status === 'cancelled') return { label: 'ملغى (مرتجع)', cls: 'text-slate-500' };
    return { label: 'غير مسدد', cls: 'text-red-700' };
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">إجمالي الديون المتبقية</div>
          <div className="font-mono-num text-2xl font-bold text-red-700 mt-1">
            {formatMoney(stats.totalRemaining)}{' '}
            <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">مبالغ قيد التحصيل في ذمة العملاء</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">المبالغ المسددة من الديون</div>
          <div className="font-mono-num text-2xl font-bold text-emerald-700 mt-1">
            {formatMoney(stats.totalPaid)}{' '}
            <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">إجمالي الدفعات المستلمة</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">فواتير دين مفتوحة</div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {stats.openCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">غير مسددة أو مسددة جزئياً</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">العملاء المدينون النشطون</div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {stats.uniqueDebtors}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">عملاء عليهم رصيد متبقي</div>
        </div>
      </div>

      {/* Main Ledger Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* View Mode Toggle */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('records')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  viewMode === 'records'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                سجل فواتير الدين
              </button>
              <button
                type="button"
                onClick={() => setViewMode('customers')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  viewMode === 'customers'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                ملخص العملاء
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم العميل أو الهاتف أو رقم الفاتورة..."
                className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg w-64 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {viewMode === 'records' && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'الكل' },
                    { id: 'open', label: 'غير مسدد' },
                    { id: 'partial', label: 'جزئي' },
                    { id: 'paid', label: 'مسدد' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStatusFilter(s.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                      statusFilter === s.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {canCreateManual && (
            <button
              type="button"
              onClick={() => {
                setManualError(null);
                setManualOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              تسجيل دين يدوي
            </button>
          )}
        </div>

        {viewMode === 'records' ? (
          <div className="overflow-x-auto">
            {filteredDebts.length === 0 ? (
              <div className="p-12 text-center text-slate-500">
                <Wallet className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">لا توجد سجلات ديون مطابقة</p>
                <p className="text-xs text-slate-500 mt-1">
                  يمكنك إصدار فاتورة دين من شاشة الكاشير أو تسجيل رصيد دين يدوي من الأعلى.
                </p>
              </div>
            ) : (
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">المرجع / الفاتورة</th>
                    <th className="py-3 px-4 font-semibold">العميل</th>
                    <th className="py-3 px-4 font-semibold">التاريخ والاستحقاق</th>
                    <th className="py-3 px-4 font-semibold text-center">إجمالي الدين</th>
                    <th className="py-3 px-4 font-semibold text-center">المدفوع</th>
                    <th className="py-3 px-4 font-semibold text-center">المتبقي</th>
                    <th className="py-3 px-4 font-semibold text-center">الحالة</th>
                    <th className="py-3 px-4 font-semibold text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDebts.map((debt) => {
                    const st = statusMeta(debt.status);
                    const linkedInvoice = debt.invoiceId
                      ? invoices.find((i) => i.id === debt.invoiceId)
                      : undefined;
                    const canPay = debt.status === 'open' || debt.status === 'partial';

                    return (
                      <tr key={debt.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                          {debt.invoiceNumber}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{debt.customerName}</div>
                          {debt.customerPhone && (
                            <div className="inline-flex items-center gap-1 text-[11px] font-mono-num text-slate-500 mt-0.5">
                              <Phone className="w-3 h-3" />
                              {debt.customerPhone}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          <div className="font-mono-num">
                            {new Date(debt.createdAt).toLocaleDateString('ar-IQ', {
                              year: 'numeric',
                              month: '2-digit',
                              day: '2-digit',
                            })}
                          </div>
                          {debt.dueDate && (
                            <div className="inline-flex items-center gap-1 text-[11px] text-amber-700 mt-0.5">
                              <Calendar className="w-3 h-3" />
                              استحقاق: {debt.dueDate}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center font-mono-num font-medium text-slate-800">
                          {formatMoney(debt.totalAmount)} {settings.currency}
                        </td>
                        <td className="py-3 px-4 text-center font-mono-num text-emerald-700 font-semibold">
                          {formatMoney(debt.paidAmount)}
                        </td>
                        <td className="py-3 px-4 text-center font-mono-num font-bold text-red-700">
                          {formatMoney(debt.remainingAmount)} {settings.currency}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <span className={`text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canPay && canCollect ? (
                              <button
                                type="button"
                                onClick={() => openPayModal(debt)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                                تسديد دفعة
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openPayModal(debt)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                              >
                                سجل الدفعات ({debt.payments.length})
                              </button>
                            )}
                            {linkedInvoice && (
                              <button
                                type="button"
                                onClick={() => onViewInvoice(linkedInvoice)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                الفاتورة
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
        ) : (
          <div className="overflow-x-auto">
            {customerSummaries.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-sm">
                لا توجد حسابات عملاء مسجلة
              </div>
            ) : (
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">اسم العميل</th>
                    <th className="py-3 px-4 font-semibold">الهاتف</th>
                    <th className="py-3 px-4 font-semibold text-center">عدد السجلات</th>
                    <th className="py-3 px-4 font-semibold text-center">إجمالي المبالغ</th>
                    <th className="py-3 px-4 font-semibold text-center">المسدد</th>
                    <th className="py-3 px-4 font-semibold text-left">الرصيد المتبقي بذمته</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customerSummaries.map((c) => (
                    <tr
                      key={c.customerName}
                      onClick={() => {
                        setSearch(c.customerName);
                        setViewMode('records');
                      }}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900">{c.customerName}</td>
                      <td className="py-3 px-4 font-mono-num text-slate-600">
                        {c.customerPhone || '—'}
                      </td>
                      <td className="py-3 px-4 text-center font-mono-num">{c.recordsCount}</td>
                      <td className="py-3 px-4 text-center font-mono-num">
                        {formatMoney(c.totalAmount)} {settings.currency}
                      </td>
                      <td className="py-3 px-4 text-center font-mono-num text-emerald-700 font-semibold">
                        {formatMoney(c.paidAmount)} {settings.currency}
                      </td>
                      <td className="py-3 px-4 text-left font-mono-num font-bold text-red-700">
                        {formatMoney(c.remainingAmount)} {settings.currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Pay Debt Modal */}
      {payTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {payTarget.remainingAmount > 0 ? 'تسديد دفعة من الدين' : 'تفاصيل وسجل الدفعات'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {payTarget.customerName} · <span className="font-mono-num">{payTarget.invoiceNumber}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
              {/* Balance Summary */}
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3 text-center text-xs">
                <div>
                  <div className="text-slate-500">إجمالي الفاتورة</div>
                  <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                    {formatMoney(payTarget.totalAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">المدفوع</div>
                  <div className="font-mono-num font-bold text-emerald-700 mt-0.5">
                    {formatMoney(payTarget.paidAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">المتبقي</div>
                  <div className="font-mono-num font-bold text-red-700 mt-0.5">
                    {formatMoney(payTarget.remainingAmount)}
                  </div>
                </div>
              </div>

              {canCollect && (payTarget.status === 'open' || payTarget.status === 'partial') && (
                <form onSubmit={handleConfirmPay} className="space-y-3 border-b border-slate-200 pb-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        مبلغ التسديد ({settings.currency})
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          max={payTarget.remainingAmount}
                          required
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono-num font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => setPayAmount(String(payTarget.remainingAmount))}
                          className="px-2.5 py-2 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg whitespace-nowrap"
                        >
                          كامل المبلغ
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        طريقة الاستلام
                      </label>
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as 'cash' | 'card')}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="cash">نقدي (الصندوق)</option>
                        <option value="card">شبكة / بطاقة</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ملاحظة (اختياري)
                    </label>
                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="مثال: دفعة شهرية"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {payError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      {payError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={paying}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {paying ? 'جاري تسجيل الدفعة...' : 'تأكيد استلام الدفعة'}
                  </button>
                </form>
              )}

              {/* Payment History */}
              <div>
                <div className="text-xs font-bold text-slate-700 mb-2">
                  سجل الدفعات ({payTarget.payments.length})
                </div>
                {payTarget.payments.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد دفعات مسجلة حتى الآن.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden text-xs">
                    {payTarget.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between px-3 py-2 bg-white">
                        <div>
                          <div className="font-mono-num font-bold text-emerald-700">
                            +{formatMoney(p.amount)} {settings.currency}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {p.method === 'cash' ? 'نقدي' : 'شبكة'}
                            {p.note ? ` · ${p.note}` : ''}
                          </div>
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {new Date(p.createdAt).toLocaleString('ar-IQ', {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Debt Modal */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateManual}
            className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">تسجيل دين يدوي جديد</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">اسم العميل</label>
                <input
                  type="text"
                  required
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="مثال: علي محمد العزاوي"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    رقم الهاتف (اختياري)
                  </label>
                  <input
                    type="text"
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    placeholder="0770-000-0000"
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    مبلغ الدين ({settings.currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  تاريخ الاستحقاق (اختياري)
                </label>
                <input
                  type="date"
                  value={manualDueDate}
                  onChange={(e) => setManualDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ملاحظة (اختياري)
                </label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="مثال: رصيد مرحل من الدفتر"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              {manualError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {manualError}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creatingManual}
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
              >
                {creatingManual ? 'جاري الحفظ...' : 'حفظ في سجل الديون'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
