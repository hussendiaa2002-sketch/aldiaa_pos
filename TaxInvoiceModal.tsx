import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, X, FileText, Receipt } from 'lucide-react';
import type { StoreSettings, TaxInvoice } from '../types';
import { formatMoney } from '../utils/currency';

interface TaxInvoiceModalProps {
  invoice: TaxInvoice | null;
  settings: StoreSettings;
  onClose: () => void;
}

export function TaxInvoiceModal({ invoice, settings, onClose }: TaxInvoiceModalProps) {
  const [format, setFormat] = useState<'thermal' | 'a4'>('thermal');

  if (!invoice) return null;

  const formattedDate = new Date(invoice.createdAt).toLocaleString('ar-SA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const paymentLabel =
    invoice.paymentMethod === 'cash'
      ? 'نقدي'
      : invoice.paymentMethod === 'card'
        ? 'شبكة / بطاقة'
        : invoice.paymentMethod === 'debt'
          ? 'دين / آجل'
          : 'دفع مقسم (نقدي + شبكة)';

  const isDebt = invoice.paymentMethod === 'debt';
  const debtPaid = invoice.debtPaidAmount ?? invoice.cashPaid;
  const debtRemaining =
    invoice.debtRemaining ?? Math.max(0, Number((invoice.grandTotal - debtPaid).toFixed(2)));

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 overflow-y-auto backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tax-invoice-modal-title"
    >
      <div className="w-full max-w-3xl rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto">
        {/* Top Controls Bar (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-3">
            <h2 id="tax-invoice-modal-title" className="text-base font-bold text-slate-900">
              {invoice.vatRate > 0 ? 'معاينة الفاتورة الضريبية' : 'معاينة الفاتورة'} —{' '}
              <span className="font-mono-num">{invoice.invoiceNumber}</span>
            </h2>
            {invoice.status === 'refunded' && (
              <span className="text-xs font-semibold text-red-700">
                (فاتورة مسترجعة)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-200/80 rounded-lg">
              <button
                type="button"
                onClick={() => setFormat('thermal')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  format === 'thermal'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                إيصال حراري 80mm
              </button>
              <button
                type="button"
                onClick={() => setFormat('a4')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  format === 'a4'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                فاتورة A4
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              طباعة الفاتورة
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Area */}
        <div className="p-6 bg-slate-100 max-h-[78vh] overflow-y-auto flex justify-center">
          {format === 'thermal' ? (
            <div
              id="printable-invoice"
              className="w-full max-w-[340px] bg-white border border-slate-300 rounded-md p-5 text-slate-900 shadow-sm text-xs leading-relaxed"
            >
              <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3">
                <h3 className="text-base font-bold text-slate-900">{settings.storeName}</h3>
                {settings.branchName && <p className="text-slate-600 mt-0.5">{settings.branchName}</p>}
                {settings.address && <p className="text-slate-600">{settings.address}</p>}
                {settings.phone && (
                  <p className="text-slate-600 font-mono-num mt-0.5">هاتف: {settings.phone}</p>
                )}
                <div className="mt-2 pt-2 border-t border-dotted border-slate-300">
                  <p className="font-bold text-sm">
                    {isDebt
                      ? invoice.vatRate > 0
                        ? 'فاتورة ضريبية — دين (آجل)'
                        : 'فاتورة دين (آجل)'
                      : invoice.vatRate > 0
                        ? invoice.type === 'standard'
                          ? 'فاتورة ضريبية'
                          : 'فاتورة ضريبية مبسطة'
                        : 'فاتورة مبيعات'}
                  </p>
                  {invoice.vatRate > 0 && settings.vatNumber && (
                    <p className="text-[11px] text-slate-700 mt-0.5">
                      الرقم الضريبي: <span className="font-mono-num font-semibold">{settings.vatNumber}</span>
                    </p>
                  )}
                  {settings.commercialReg && (
                    <p className="text-[11px] text-slate-700">
                      السجل التجاري: <span className="font-mono-num">{settings.commercialReg}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1 border-b border-dashed border-slate-300 pb-2.5 mb-2.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-600">رقم الفاتورة:</span>
                  <span className="font-mono-num font-semibold">{invoice.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">التاريخ والوقت:</span>
                  <span className="font-mono-num">{formattedDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">الكاشير:</span>
                  <span>{invoice.cashierName}</span>
                </div>
                {invoice.customerName && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">العميل:</span>
                    <span className="font-medium">{invoice.customerName}</span>
                  </div>
                )}
                {invoice.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">هاتف العميل:</span>
                    <span className="font-mono-num">{invoice.customerPhone}</span>
                  </div>
                )}
                {invoice.debtDueDate && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">تاريخ الاستحقاق:</span>
                    <span className="font-mono-num font-medium">{invoice.debtDueDate}</span>
                  </div>
                )}
                {invoice.customerVatNumber && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">الرقم الضريبي للعميل:</span>
                    <span className="font-mono-num">{invoice.customerVatNumber}</span>
                  </div>
                )}
              </div>

              <table className="w-full text-[11px] border-b border-dashed border-slate-300 mb-3">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-1.5 text-right font-semibold">الصنف</th>
                    <th className="py-1.5 text-center font-semibold">الكمية</th>
                    <th className="py-1.5 text-center font-semibold">السعر</th>
                    <th className="py-1.5 text-left font-semibold">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dotted divide-slate-200">
                  {invoice.items.map((item, idx) => (
                    <tr key={`${item.productId}-${idx}`}>
                      <td className="py-1.5 pr-0.5 text-right font-medium text-slate-900">
                        <div>{item.name}</div>
                        {item.discountAmount > 0 && (
                          <div className="text-[10px] text-slate-500">
                            خصم: {formatMoney(item.discountAmount)} {settings.currency}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 text-center font-mono-num">{item.quantity}</td>
                      <td className="py-1.5 text-center font-mono-num">{formatMoney(item.unitPrice)}</td>
                      <td className="py-1.5 text-left font-mono-num font-semibold">
                        {formatMoney(item.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="space-y-1.5 text-[11px] border-b border-dashed border-slate-300 pb-3 mb-3">
                {invoice.vatRate > 0 ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-600">المجموع الخاضع للضريبة (قبل الضريبة):</span>
                      <span className="font-mono-num">{formatMoney(invoice.taxableAmount)} {settings.currency}</span>
                    </div>
                    {invoice.exemptAmount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">مبيعات معفاة من الضريبة:</span>
                        <span className="font-mono-num">{formatMoney(invoice.exemptAmount)} {settings.currency}</span>
                      </div>
                    )}
                    {invoice.discountTotal > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>إجمالي الخصم:</span>
                        <span className="font-mono-num">-{formatMoney(invoice.discountTotal)} {settings.currency}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">ضريبة القيمة المضافة ({invoice.vatRate}%):</span>
                      <span className="font-mono-num">{formatMoney(invoice.vatAmount)} {settings.currency}</span>
                    </div>
                  </>
                ) : (
                  invoice.discountTotal > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>إجمالي الخصم:</span>
                      <span className="font-mono-num">-{formatMoney(invoice.discountTotal)} {settings.currency}</span>
                    </div>
                  )
                )}
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                  <span>{invoice.vatRate > 0 ? 'الإجمالي شامل الضريبة:' : 'الإجمالي المستحق:'}</span>
                  <span className="font-mono-num">{formatMoney(invoice.grandTotal)} {settings.currency}</span>
                </div>
              </div>

              <div className="space-y-1 text-[11px] border-b border-dashed border-slate-300 pb-3 mb-4">
                <div className="flex justify-between">
                  <span className="text-slate-600">طريقة الدفع:</span>
                  <span className="font-medium">{paymentLabel}</span>
                </div>
                {isDebt ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-600">المدفوع (إجمالي الدفعات):</span>
                      <span className="font-mono-num">{formatMoney(debtPaid)} {settings.currency}</span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>المتبقي ديناً بذمة العميل:</span>
                      <span className="font-mono-num">{formatMoney(debtRemaining)} {settings.currency}</span>
                    </div>
                  </>
                ) : (
                  <>
                    {invoice.cashPaid > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">المدفوع نقداً:</span>
                        <span className="font-mono-num">{formatMoney(invoice.cashPaid)} {settings.currency}</span>
                      </div>
                    )}
                    {invoice.cardPaid > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">المدفوع شبكة:</span>
                        <span className="font-mono-num">{formatMoney(invoice.cardPaid)} {settings.currency}</span>
                      </div>
                    )}
                    {invoice.changeDue > 0 && (
                      <div className="flex justify-between font-semibold">
                        <span className="text-slate-700">الباقي للعميل:</span>
                        <span className="font-mono-num">{formatMoney(invoice.changeDue)} {settings.currency}</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-col items-center gap-2 text-center">
                <QRCodeSVG value={invoice.qrCodeData} size={126} level="M" includeMargin={false} />
                <p className="text-[10px] text-slate-500">
                  {invoice.vatRate > 0
                    ? 'رمز الاستجابة السريعة للفاتورة الضريبية الإلكترونية'
                    : 'رمز التحقق الرقمي للفاتورة'}
                </p>
                <p className="text-[11px] text-slate-700 mt-1">{settings.receiptFooter}</p>
              </div>
            </div>
          ) : (
            <div
              id="printable-invoice"
              className="w-full max-w-[740px] bg-white border border-slate-300 rounded-md p-8 text-slate-900 shadow-sm text-sm"
            >
              {/* A4 Header */}
              <div className="flex items-start justify-between border-b border-slate-200 pb-6 mb-6">
                <div>
                  <h3 className="text-xl font-bold text-slate-900">{settings.storeName}</h3>
                  {settings.branchName && <p className="text-slate-600 mt-1">{settings.branchName}</p>}
                  {(settings.address || settings.phone) && (
                    <p className="text-slate-600 text-xs mt-0.5">
                      {[settings.address, settings.phone ? `هاتف: ${settings.phone}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  <div className="mt-3 text-xs text-slate-700 space-y-0.5">
                    {invoice.vatRate > 0 && settings.vatNumber && (
                      <div>
                        رقم التسجيل الضريبي: <span className="font-mono-num font-semibold">{settings.vatNumber}</span>
                      </div>
                    )}
                    {settings.commercialReg && (
                      <div>
                        السجل التجاري: <span className="font-mono-num">{settings.commercialReg}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="text-left">
                    <div className="text-lg font-bold text-slate-900">
                      {isDebt
                        ? invoice.vatRate > 0
                          ? 'فاتورة ضريبية — دين (آجل)'
                          : 'فاتورة دين (آجل)'
                        : invoice.vatRate > 0
                          ? invoice.type === 'standard'
                            ? 'فاتورة ضريبية'
                            : 'فاتورة ضريبية مبسطة'
                          : 'فاتورة مبيعات'}
                    </div>
                    <div className="font-mono-num text-sm font-semibold text-emerald-700 mt-0.5">
                      {invoice.invoiceNumber}
                    </div>
                  </div>
                  <QRCodeSVG value={invoice.qrCodeData} size={96} level="M" />
                </div>
              </div>

              {/* Invoice Metadata */}
              <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4 mb-6 text-xs">
                <div className="space-y-1.5">
                  <div>
                    <span className="text-slate-500">تاريخ الإصدار: </span>
                    <span className="font-mono-num font-medium">{formattedDate}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">أمين الصندوق: </span>
                    <span className="font-medium">{invoice.cashierName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">حالة الفاتورة: </span>
                    <span className="font-semibold">
                      {invoice.status === 'refunded' ? 'مسترجعة (إشعار دائن)' : 'مكتملة ومسجلة'}
                    </span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div>
                    <span className="text-slate-500">اسم العميل: </span>
                    <span className="font-medium">{invoice.customerName || 'عميل نقدي (مستهلك)'}</span>
                  </div>
                  {invoice.customerPhone && (
                    <div>
                      <span className="text-slate-500">رقم الهاتف: </span>
                      <span className="font-mono-num font-medium">{invoice.customerPhone}</span>
                    </div>
                  )}
                  {invoice.debtDueDate && (
                    <div>
                      <span className="text-slate-500">تاريخ الاستحقاق: </span>
                      <span className="font-mono-num font-medium">{invoice.debtDueDate}</span>
                    </div>
                  )}
                  {invoice.customerVatNumber && (
                    <div>
                      <span className="text-slate-500">الرقم الضريبي للعميل: </span>
                      <span className="font-mono-num font-medium">{invoice.customerVatNumber}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-slate-500">طريقة السداد: </span>
                    <span className="font-medium">{paymentLabel}</span>
                  </div>
                </div>
              </div>

              {/* Line Items Table */}
              <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden mb-6">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3 text-right font-semibold">#</th>
                    <th className="py-2.5 px-3 text-right font-semibold">المنتج والباركود</th>
                    <th className="py-2.5 px-3 text-center font-semibold">الوحدة</th>
                    <th className="py-2.5 px-3 text-center font-semibold">الكمية</th>
                    <th className="py-2.5 px-3 text-center font-semibold">سعر الوحدة</th>
                    <th className="py-2.5 px-3 text-center font-semibold">الخصم</th>
                    {invoice.vatRate > 0 && (
                      <>
                        <th className="py-2.5 px-3 text-center font-semibold">المبلغ قبل الضريبة</th>
                        <th className="py-2.5 px-3 text-center font-semibold">الضريبة</th>
                      </>
                    )}
                    <th className="py-2.5 px-3 text-left font-semibold">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {invoice.items.map((item, idx) => (
                    <tr key={`${item.productId}-${idx}`}>
                      <td className="py-2.5 px-3 font-mono-num text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="font-mono-num text-[11px] text-slate-500">{item.barcode}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{item.unit}</td>
                      <td className="py-2.5 px-3 text-center font-mono-num">{item.quantity}</td>
                      <td className="py-2.5 px-3 text-center font-mono-num">{formatMoney(item.unitPrice)}</td>
                      <td className="py-2.5 px-3 text-center font-mono-num">{formatMoney(item.discountAmount)}</td>
                      {invoice.vatRate > 0 && (
                        <>
                          <td className="py-2.5 px-3 text-center font-mono-num">{formatMoney(item.netAmount)}</td>
                          <td className="py-2.5 px-3 text-center font-mono-num">
                            {item.taxExempt ? 'معفى' : formatMoney(item.taxAmount)}
                          </td>
                        </>
                      )}
                      <td className="py-2.5 px-3 text-left font-mono-num font-semibold">
                        {formatMoney(item.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals Summary */}
              <div className="flex justify-end">
                <div className="w-full max-w-xs space-y-2 text-xs border border-slate-200 rounded-lg p-4 bg-slate-50">
                  {invoice.vatRate > 0 ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-600">الإجمالي غير شامل الضريبة:</span>
                        <span className="font-mono-num">{formatMoney(invoice.subtotalBeforeTax)} {settings.currency}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">إجمالي الخصومات:</span>
                        <span className="font-mono-num">{formatMoney(invoice.discountTotal)} {settings.currency}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">ضريبة القيمة المضافة ({invoice.vatRate}%):</span>
                        <span className="font-mono-num">{formatMoney(invoice.vatAmount)} {settings.currency}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between">
                      <span className="text-slate-600">إجمالي الخصومات:</span>
                      <span className="font-mono-num">{formatMoney(invoice.discountTotal)} {settings.currency}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-300">
                    <span>{invoice.vatRate > 0 ? 'المستحق شامل الضريبة:' : 'الإجمالي المستحق:'}</span>
                    <span className="font-mono-num">{formatMoney(invoice.grandTotal)} {settings.currency}</span>
                  </div>
                  {isDebt && (
                    <>
                      <div className="flex justify-between pt-1.5 border-t border-slate-200">
                        <span className="text-slate-600">المدفوع (إجمالي الدفعات):</span>
                        <span className="font-mono-num font-semibold text-emerald-700">
                          {formatMoney(debtPaid)} {settings.currency}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-red-700">
                        <span>المتبقي ديناً بذمة العميل:</span>
                        <span className="font-mono-num">
                          {formatMoney(debtRemaining)} {settings.currency}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <p className="mt-8 pt-4 border-t border-slate-200 text-center text-xs text-slate-500">
                {settings.receiptFooter}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
