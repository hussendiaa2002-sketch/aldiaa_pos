import { useEffect, useState } from 'react';
import {
  Banknote,
  CreditCard,
  Split,
  WalletCards,
  X,
  CheckCircle2,
  Building2,
  User,
} from 'lucide-react';
import type { InvoiceType, PaymentMethod, StoreSettings } from '../types';
import { formatMoney, getCashDenominations } from '../utils/currency';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  grandTotal: number;
  vatAmount: number;
  subtotalBeforeTax: number;
  settings: StoreSettings;
  knownCustomers?: Array<{ name: string; phone?: string }>;
  canCreateDebt?: boolean;
  submitting: boolean;
  error: string | null;
  onConfirm: (payload: {
    paymentMethod: PaymentMethod;
    cashPaid: number;
    cardPaid: number;
    type: InvoiceType;
    customerName?: string;
    customerPhone?: string;
    customerVatNumber?: string;
    debtDueDate?: string;
    debtNote?: string;
  }) => void;
}

export function CheckoutModal({
  isOpen,
  onClose,
  grandTotal,
  vatAmount,
  subtotalBeforeTax,
  settings,
  knownCustomers = [],
  canCreateDebt = true,
  submitting,
  error,
  onConfirm,
}: CheckoutModalProps) {
  const cashShortcuts = getCashDenominations(settings.currency);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashInput, setCashInput] = useState<string>('');
  const [cardInput, setCardInput] = useState<string>('');
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('simplified');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerVatNumber, setCustomerVatNumber] = useState('');
  const [debtDueDate, setDebtDueDate] = useState('');
  const [debtNote, setDebtNote] = useState('');

  useEffect(() => {
    if (isOpen) {
      setPaymentMethod('cash');
      setCashInput(String(Math.round(grandTotal * 100) / 100));
      setCardInput('0');
      setInvoiceType('simplified');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerVatNumber('');
      setDebtDueDate('');
      setDebtNote('');
    }
  }, [isOpen, grandTotal]);

  if (!isOpen) return null;

  const isDebt = paymentMethod === 'debt';
  const cashNum = paymentMethod === 'card' ? 0 : Math.max(0, Number(cashInput) || 0);
  const cardNum =
    paymentMethod === 'cash' || isDebt
      ? 0
      : paymentMethod === 'card'
        ? grandTotal
        : Math.max(0, Number(cardInput) || 0);

  const totalPaid = cashNum + cardNum;
  const remaining = Math.max(0, Number((grandTotal - totalPaid).toFixed(2)));
  const changeDue =
    paymentMethod === 'card' || isDebt
      ? 0
      : Math.max(0, Number((totalPaid - grandTotal).toFixed(2)));

  const debtOverpaid = isDebt && cashNum > grandTotal + 0.01;
  const canConfirm = isDebt
    ? customerName.trim().length > 0 && !debtOverpaid && !submitting
    : totalPaid + 0.01 >= grandTotal && !submitting;

  const handleMethodChange = (method: PaymentMethod) => {
    setPaymentMethod(method);
    const roundedTotal = Math.round(grandTotal * 100) / 100;
    if (method === 'cash') {
      setCashInput(String(roundedTotal));
      setCardInput('0');
    } else if (method === 'card') {
      setCashInput('0');
      setCardInput(String(roundedTotal));
    } else if (method === 'debt') {
      setCashInput('0');
      setCardInput('0');
    } else {
      const half = Number((grandTotal / 2).toFixed(2));
      setCashInput(String(half));
      setCardInput(String(Number((grandTotal - half).toFixed(2))));
    }
  };

  const handleCustomerNameChange = (val: string) => {
    setCustomerName(val);
    if (!customerPhone) {
      const matched = knownCustomers.find(
        (c) => c.name.trim().toLowerCase() === val.trim().toLowerCase()
      );
      if (matched?.phone) {
        setCustomerPhone(matched.phone);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    onConfirm({
      paymentMethod,
      cashPaid: cashNum,
      cardPaid: cardNum,
      type: invoiceType,
      customerName: customerName.trim() || undefined,
      customerPhone: isDebt ? customerPhone.trim() || undefined : undefined,
      customerVatNumber: customerVatNumber.trim() || undefined,
      debtDueDate: isDebt ? debtDueDate.trim() || undefined : undefined,
      debtNote: isDebt ? debtNote.trim() || undefined : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2 id="checkout-modal-title" className="text-lg font-bold text-slate-900">
              {isDebt
                ? 'إصدار فاتورة دين (آجل)'
                : settings.vatRate > 0
                  ? 'إتمام الدفع وإصدار الفاتورة الضريبية'
                  : 'إتمام الدفع وإصدار الفاتورة'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isDebt
                ? 'تُقيد الفاتورة في سجل الديون مع خصم الأصناف من المخزون'
                : 'حدد طريقة السداد لطباعة الإيصال وتحديث المخزون'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Amount Due Summary */}
          <div className="rounded-lg bg-slate-900 text-white p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-300">المبلغ المستحق للفاتورة</div>
              <div className="font-mono-num text-3xl font-bold mt-1">
                {formatMoney(grandTotal)}{' '}
                <span className="text-base font-normal text-slate-300">{settings.currency}</span>
              </div>
            </div>
            {settings.vatRate > 0 && (
              <div className="text-left text-xs text-slate-300 space-y-1">
                <div>
                  قبل الضريبة:{' '}
                  <span className="font-mono-num font-medium text-white">
                    {formatMoney(subtotalBeforeTax)}
                  </span>
                </div>
                <div>
                  الضريبة ({settings.vatRate}%):{' '}
                  <span className="font-mono-num font-medium text-emerald-400">
                    {formatMoney(vatAmount)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Invoice Type (only when VAT is active) */}
          {settings.vatRate > 0 && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  نوع الفاتورة الضريبية
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setInvoiceType('simplified')}
                    className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold transition-colors ${
                      invoiceType === 'simplified'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <User className="w-4 h-4" />
                    فاتورة ضريبية مبسطة (أفراد)
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceType('standard')}
                    className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold transition-colors ${
                      invoiceType === 'standard'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    فاتورة ضريبية (منشآت B2B)
                  </button>
                </div>
              </div>

              {invoiceType === 'standard' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      اسم العميل / المنشأة
                    </label>
                    <input
                      type="text"
                      required
                      list="known-debt-customers"
                      value={customerName}
                      onChange={(e) => handleCustomerNameChange(e.target.value)}
                      placeholder="مثال: شركة التوريدات الغذائية"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      الرقم الضريبي للعميل (15 رقم)
                    </label>
                    <input
                      type="text"
                      required
                      value={customerVatNumber}
                      onChange={(e) => setCustomerVatNumber(e.target.value)}
                      placeholder="300000000000003"
                      className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {/* Payment Method */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">طريقة الدفع</label>
            <div className={`grid grid-cols-2 ${canCreateDebt ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2`}>
              <button
                type="button"
                onClick={() => handleMethodChange('cash')}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  paymentMethod === 'cash'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Banknote className="w-4 h-4 shrink-0" />
                نقدي
              </button>
              <button
                type="button"
                onClick={() => handleMethodChange('card')}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  paymentMethod === 'card'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                شبكة / بطاقة
              </button>
              <button
                type="button"
                onClick={() => handleMethodChange('split')}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  paymentMethod === 'split'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Split className="w-4 h-4 shrink-0" />
                مقسم
              </button>
              {canCreateDebt && (
                <button
                  type="button"
                  onClick={() => handleMethodChange('debt')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                    paymentMethod === 'debt'
                      ? 'border-amber-600 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <WalletCards className="w-4 h-4 shrink-0" />
                  دين / آجل
                </button>
              )}
            </div>
          </div>

          {/* Customer Info (Optional for cash/card when VAT=0, Required & Expanded for Debt) */}
          <datalist id="known-debt-customers">
            {knownCustomers.map((c) => (
              <option key={c.name} value={c.name} />
            ))}
          </datalist>

          {isDebt ? (
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/60 space-y-3">
              <div className="text-xs font-bold text-amber-900">بيانات العميل لفاتورة الدين</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!(settings.vatRate > 0 && invoiceType === 'standard') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      اسم العميل (مطلوب)
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      list="known-debt-customers"
                      value={customerName}
                      onChange={(e) => handleCustomerNameChange(e.target.value)}
                      placeholder="مثال: حسين الجبوري"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    رقم الهاتف (اختياري)
                  </label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="0770-000-0000"
                    className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    تاريخ الاستحقاق (اختياري)
                  </label>
                  <input
                    type="date"
                    value={debtDueDate}
                    onChange={(e) => setDebtDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ملاحظة على الدين (اختياري)
                  </label>
                  <input
                    type="text"
                    value={debtNote}
                    onChange={(e) => setDebtNote(e.target.value)}
                    placeholder="مثال: سداد نهاية الشهر"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
            </div>
          ) : (
            settings.vatRate === 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم العميل (اختياري)
                </label>
                <input
                  type="text"
                  list="known-debt-customers"
                  value={customerName}
                  onChange={(e) => handleCustomerNameChange(e.target.value)}
                  placeholder="عميل نقدي"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )
          )}

          {/* Cash / Card Inputs */}
          {paymentMethod !== 'card' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isDebt
                      ? `الدفعة المقدمة نقداً — اختياري (${settings.currency})`
                      : `المبلغ المستلم نقداً (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max={isDebt ? grandTotal : undefined}
                    autoFocus={!isDebt}
                    value={cashInput}
                    onChange={(e) => setCashInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-base font-mono-num font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                {paymentMethod === 'split' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      المبلغ عبر الشبكة ({settings.currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={cardInput}
                      onChange={(e) => setCardInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-base font-mono-num font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}
              </div>

              {/* Quick Cash Denominations */}
              <div className="flex flex-wrap items-center gap-2">
                {isDebt ? (
                  <button
                    type="button"
                    onClick={() => setCashInput('0')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                  >
                    بدون دفعة (0)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCashInput(String(Math.round(grandTotal * 100) / 100))}
                    className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                  >
                    مطابق ({formatMoney(grandTotal)})
                  </button>
                )}
                {cashShortcuts
                  .filter((amt) => !isDebt || amt < grandTotal)
                  .map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setCashInput(String(amt))}
                      className="px-3 py-1.5 text-xs font-mono-num font-semibold rounded-md border border-slate-200 bg-white hover:border-emerald-500 hover:bg-emerald-50 text-slate-800"
                    >
                      {formatMoney(amt)} {settings.currency}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Change / Remaining feedback */}
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
            {isDebt ? (
              debtOverpaid ? (
                <>
                  <span className="font-medium text-red-700">
                    الدفعة المقدمة تتجاوز إجمالي الفاتورة
                  </span>
                  <span className="font-mono-num text-sm font-bold text-red-700">
                    الحد الأقصى {formatMoney(grandTotal)} {settings.currency}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-medium text-amber-900">
                    المبلغ المتبقي ديناً على العميل:
                  </span>
                  <span className="font-mono-num text-lg font-bold text-red-700">
                    {formatMoney(remaining)} {settings.currency}
                  </span>
                </>
              )
            ) : remaining > 0 ? (
              <>
                <span className="font-medium text-red-700">المبلغ المتبقي غير مسدد:</span>
                <span className="font-mono-num text-lg font-bold text-red-700">
                  {formatMoney(remaining)} {settings.currency}
                </span>
              </>
            ) : (
              <>
                <span className="font-medium text-slate-700">الباقي للعميل (الفكة):</span>
                <span className="font-mono-num text-lg font-bold text-emerald-700">
                  {formatMoney(changeDue)} {settings.currency}
                </span>
              </>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
              {error}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className={`inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white rounded-lg transition-colors disabled:bg-slate-300 disabled:cursor-not-allowed ${
              isDebt ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            {submitting
              ? 'جاري حفظ الفاتورة...'
              : isDebt
                ? 'تأكيد وتسجيل فاتورة الدين'
                : settings.vatRate > 0
                  ? 'تأكيد وإصدار الفاتورة الضريبية'
                  : 'تأكيد وإصدار الفاتورة'}
          </button>
        </div>
      </form>
    </div>
  );
}
