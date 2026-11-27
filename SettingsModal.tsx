import { useEffect, useState } from 'react';
import { X, Save, RotateCcw, AlertTriangle } from 'lucide-react';
import type { StoreSettings } from '../types';

interface SettingsModalProps {
  isOpen: boolean;
  settings: StoreSettings;
  onClose: () => void;
  onSave: (next: StoreSettings) => Promise<void>;
  onResetSystem?: (scope: 'transactions' | 'all') => Promise<void>;
}

export function SettingsModal({
  isOpen,
  settings,
  onClose,
  onSave,
  onResetSystem,
}: SettingsModalProps) {
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [confirmResetScope, setConfirmResetScope] = useState<'transactions' | 'all' | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm(settings);
      setConfirmResetScope(null);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!onResetSystem || !confirmResetScope) return;
    setResetting(true);
    try {
      await onResetSystem(confirmResetScope);
      setConfirmResetScope(null);
      onClose();
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-settings-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <h2 id="store-settings-title" className="text-base font-bold text-slate-900">
            إعدادات المتجر والضريبة والفواتير
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">اسم السوبر ماركت</label>
              <input
                type="text"
                required
                value={form.storeName}
                onChange={(e) => setForm((s) => ({ ...s, storeName: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">اسم الفرع</label>
              <input
                type="text"
                value={form.branchName}
                onChange={(e) => setForm((s) => ({ ...s, branchName: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الرقم الضريبي للمنشأة (اختياري)
              </label>
              <input
                type="text"
                value={form.vatNumber}
                onChange={(e) => setForm((s) => ({ ...s, vatNumber: e.target.value }))}
                placeholder="يُترك فارغاً عند عدم تفعيل الضريبة"
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                السجل التجاري (اختياري)
              </label>
              <input
                type="text"
                value={form.commercialReg}
                onChange={(e) => setForm((s) => ({ ...s, commercialReg: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">العنوان</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">رقم الهاتف</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">العملة</label>
              <input
                type="text"
                required
                value={form.currency}
                onChange={(e) => setForm((s) => ({ ...s, currency: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                نسبة الضريبة (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="50"
                required
                value={form.vatRate}
                onChange={(e) =>
                  setForm((s) => ({ ...s, vatRate: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">اسم الكاشير</label>
              <input
                type="text"
                required
                value={form.cashierName}
                onChange={(e) => setForm((s) => ({ ...s, cashierName: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={form.pricesIncludeVat}
              onChange={(e) => setForm((s) => ({ ...s, pricesIncludeVat: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span className="text-xs font-medium text-slate-700">
              أسعار المنتجات المدخلة تشمل ضريبة القيمة المضافة
            </span>
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              رسالة تذييل الفاتورة الحرارية
            </label>
            <textarea
              rows={2}
              value={form.receiptFooter}
              onChange={(e) => setForm((s) => ({ ...s, receiptFooter: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {onResetSystem && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="text-xs font-bold text-slate-800">تنظيف وتصفير بيانات النظام</div>
              {confirmResetScope ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-red-900">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>
                      {confirmResetScope === 'transactions'
                        ? 'سيتم مسح جميع الفواتير وسجل الديون وحركات المخزون مع الإبقاء على المنتجات والإعدادات.'
                        : 'سيتم مسح جميع المنتجات والفواتير وسجل الديون وإعادة ضبط الإعدادات للبدء من الصفر.'}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmResetScope(null)}
                      disabled={resetting}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                    >
                      تراجع
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmReset()}
                      disabled={resetting}
                      className="px-3.5 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-md disabled:opacity-50"
                    >
                      {resetting ? 'جاري التنظيف...' : 'تأكيد المسح النهائي'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmResetScope('transactions')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    مسح الفواتير والديون فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetScope('all')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    تنظيف النظام بالكامل (بدء من الصفر)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
          </button>
        </div>
      </form>
    </div>
  );
}
