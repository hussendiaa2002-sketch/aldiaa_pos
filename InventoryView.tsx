import { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  PackagePlus,
  Barcode,
  Printer,
  X,
  RefreshCw,
  ArrowUpDown,
} from 'lucide-react';
import type { Product, ProductUnit, StockMovement, StoreSettings } from '../types';
import { generateRandomEan13 } from '../utils/barcode';
import { formatMoney } from '../utils/currency';
import { BarcodeSvg } from './BarcodeSvg';

interface InventoryViewProps {
  products: Product[];
  movements: StockMovement[];
  settings: StoreSettings;
  canManage?: boolean;
  onCreateProduct: (payload: Omit<Product, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdateProduct: (id: string, payload: Partial<Product>) => Promise<void>;
  onAdjustStock: (id: string, delta: number, reason: string) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
}

const UNITS: ProductUnit[] = ['حبة', 'عبوة', 'كجم', 'ربطة', 'كرتون', 'لتر'];
const DEFAULT_CATEGORIES = [
  'ألبان وأجبان',
  'مخبوزات',
  'مشروبات',
  'خضروات وفواكه',
  'معلبات وبقوليات',
  'منظفات وعناية',
  'لحوم ودواجن',
  'مجمدات',
  'حلويات ومقرمشات',
];

export function InventoryView({
  products,
  movements,
  settings,
  canManage = true,
  onCreateProduct,
  onUpdateProduct,
  onAdjustStock,
  onDeleteProduct,
}: InventoryViewProps) {
  const [subTab, setSubTab] = useState<'products' | 'movements'>('products');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('الكل');
  const [stockFilter, setStockFilter] = useState<'all' | 'ok' | 'low' | 'out'>('all');

  // Product Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formState, setFormState] = useState<{
    name: string;
    barcode: string;
    category: string;
    unit: ProductUnit;
    costPrice: string;
    price: string;
    stock: string;
    minStock: string;
    taxExempt: boolean;
  }>({
    name: '',
    barcode: '',
    category: 'ألبان وأجبان',
    unit: 'حبة',
    costPrice: '',
    price: '',
    stock: '0',
    minStock: '5',
    taxExempt: false,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Stock Adjustment Modal
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'remove'>('add');
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('توريد بضاعة جديدة');

  // Barcode Print Label Modal
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    products.forEach((p) => set.add(p.category));
    return ['الكل', ...Array.from(set)];
  }, [products]);

  const stats = useMemo(() => {
    const totalCostValue = products.reduce((sum, p) => sum + p.costPrice * p.stock, 0);
    const totalRetailValue = products.reduce((sum, p) => sum + p.price * p.stock, 0);
    const lowCount = products.filter((p) => p.stock > 0 && p.stock <= p.minStock).length;
    const outCount = products.filter((p) => p.stock <= 0).length;
    return {
      totalItems: products.length,
      totalCostValue,
      totalRetailValue,
      lowCount,
      outCount,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'الكل' && p.category !== categoryFilter) return false;
      if (stockFilter === 'out' && p.stock > 0) return false;
      if (stockFilter === 'low' && (p.stock <= 0 || p.stock > p.minStock)) return false;
      if (stockFilter === 'ok' && p.stock <= p.minStock) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, stockFilter]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setFormError(null);
    setFormState({
      name: '',
      barcode: generateRandomEan13(),
      category: 'معلبات وبقوليات',
      unit: 'حبة',
      costPrice: '',
      price: '',
      stock: '20',
      minStock: '5',
      taxExempt: false,
    });
    setFormOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setFormError(null);
    setFormState({
      name: p.name,
      barcode: p.barcode,
      category: p.category,
      unit: p.unit,
      costPrice: String(p.costPrice),
      price: String(p.price),
      stock: String(p.stock),
      minStock: String(p.minStock),
      taxExempt: p.taxExempt,
    });
    setFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        name: formState.name.trim(),
        barcode: formState.barcode.trim(),
        category: formState.category.trim() || 'أخرى',
        unit: formState.unit,
        costPrice: Math.max(0, Number(formState.costPrice) || 0),
        price: Math.max(0, Number(formState.price) || 0),
        stock: Math.max(0, Number(formState.stock) || 0),
        minStock: Math.max(0, Number(formState.minStock) || 0),
        taxExempt: formState.taxExempt,
      };
      if (editingProduct) {
        await onUpdateProduct(editingProduct.id, payload);
      } else {
        await onCreateProduct(payload);
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ بيانات المنتج');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const qty = Math.max(0, Number(adjustQty) || 0);
    if (qty <= 0) return;
    const delta = adjustMode === 'add' ? qty : -qty;
    await onAdjustStock(
      adjustTarget.id,
      delta,
      adjustReason.trim() || (adjustMode === 'add' ? 'توريد للمخزون' : 'تسوية / تالف')
    );
    setAdjustTarget(null);
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className={`grid grid-cols-2 ${canManage ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">إجمالي الأصناف المسجلة</div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {stats.totalItems}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">منتج نشط في قاعدة البيانات</div>
        </div>
        {canManage && (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">قيمة المخزون (بالتكلفة)</div>
            <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
              {formatMoney(stats.totalCostValue)}{' '}
              <span className="text-xs font-normal text-slate-500">{settings.currency}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              القيمة البيعية:{' '}
              <span className="font-mono-num font-medium text-slate-700">
                {formatMoney(stats.totalRetailValue)} {settings.currency}
              </span>
            </div>
          </div>
        )}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">أصناف منخفضة المخزون</div>
          <div className="font-mono-num text-2xl font-bold text-amber-700 mt-1">
            {stats.lowCount}
          </div>
          <div className="text-[11px] text-amber-700 mt-1">تحتاج إعادة طلب وتوريد</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">أصناف نفدت من الرفوف</div>
          <div className="font-mono-num text-2xl font-bold text-red-700 mt-1">
            {stats.outCount}
          </div>
          <div className="text-[11px] text-red-700 mt-1">الكمية المتوفرة 0</div>
        </div>
      </div>

      {/* Main Inventory Panel */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {canManage && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSubTab('products')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    subTab === 'products'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  قائمة المنتجات
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('movements')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    subTab === 'movements'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  حركة المخزون ({movements.length})
                </button>
              </div>
            )}

            {subTab === 'products' && (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="بحث بالاسم أو الباركود..."
                    className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg w-56 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'الكل' ? 'كل التصنيفات' : c}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'ok', label: 'متوفر' },
                      { id: 'low', label: 'منخفض' },
                      { id: 'out', label: 'نافد' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStockFilter(st.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        stockFilter === st.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {canManage ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              إضافة منتج جديد
            </button>
          ) : (
            <span className="text-[11px] font-medium text-slate-500">
              عرض الأسعار والرصيد (وضع القراءة فقط للكاشير)
            </span>
          )}
        </div>

        {/* Table Content */}
        {subTab === 'products' ? (
          <div className="overflow-x-auto">
            {filteredProducts.length === 0 ? (
              <div className="p-12 text-center text-slate-500">
                <p className="text-sm font-medium text-slate-700">لا توجد أصناف مطابقة للفلتر الحالي</p>
              </div>
            ) : (
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">الباركود</th>
                    <th className="py-3 px-4 font-semibold">المنتج والتصنيف</th>
                    <th className="py-3 px-4 font-semibold text-center">الوحدة</th>
                    {canManage && (
                      <th className="py-3 px-4 font-semibold text-center">سعر التكلفة</th>
                    )}
                    <th className="py-3 px-4 font-semibold text-center">سعر البيع</th>
                    <th className="py-3 px-4 font-semibold text-center">الرصيد المتاح</th>
                    <th className="py-3 px-4 font-semibold text-center">حالة المخزون</th>
                    <th className="py-3 px-4 font-semibold text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const isOut = p.stock <= 0;
                    const isLow = p.stock > 0 && p.stock <= p.minStock;
                    const margin =
                      p.price > 0 ? (((p.price - p.costPrice) / p.price) * 100).toFixed(0) : '0';

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono-num text-slate-700 whitespace-nowrap">
                          {p.barcode}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{p.name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {p.category}
                            {canManage ? ` · هامش ربح ${margin}%` : ''}
                            {p.taxExempt ? ' · معفى من الضريبة' : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-center text-slate-600">{p.unit}</td>
                        {canManage && (
                          <td className="py-3 px-4 text-center font-mono-num text-slate-600">
                            {formatMoney(p.costPrice)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-center font-mono-num font-bold text-slate-900">
                          {formatMoney(p.price)} {settings.currency}
                        </td>
                        <td className="py-3 px-4 text-center font-mono-num font-bold text-slate-900">
                          {p.stock}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold ${
                              isOut
                                ? 'text-red-700'
                                : isLow
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {isOut ? 'نافد (0)' : isLow ? `منخفض (≤${p.minStock})` : 'متوفر'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget(p);
                                  setAdjustMode('add');
                                  setAdjustQty('10');
                                  setAdjustReason('توريد بضاعة جديدة');
                                }}
                                title="توريد أو تعديل المخزون"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors"
                              >
                                <PackagePlus className="w-3.5 h-3.5" />
                                توريد
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setLabelProduct(p)}
                              title="طباعة ملصق الباركود"
                              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            >
                              <Barcode className="w-4 h-4" />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(p)}
                                  title="تعديل المنتج"
                                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onDeleteProduct(p.id)}
                                  title="حذف المنتج"
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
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
            {movements.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-sm">
                لا توجد حركات مخزون مسجلة بعد
              </div>
            ) : (
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">التاريخ والوقت</th>
                    <th className="py-3 px-4 font-semibold">المنتج</th>
                    <th className="py-3 px-4 font-semibold text-center">التغيير</th>
                    <th className="py-3 px-4 font-semibold text-center">الرصيد السابق</th>
                    <th className="py-3 px-4 font-semibold text-center">الرصيد الجديد</th>
                    <th className="py-3 px-4 font-semibold">السبب / المرجع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                        {new Date(m.createdAt).toLocaleString('ar-SA', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{m.productName}</div>
                        <div className="font-mono-num text-[11px] text-slate-400">{m.barcode}</div>
                      </td>
                      <td
                        className={`py-3 px-4 text-center font-mono-num font-bold ${
                          m.delta > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {m.delta > 0 ? `+${m.delta}` : m.delta}
                      </td>
                      <td className="py-3 px-4 text-center font-mono-num text-slate-600">
                        {m.previousStock}
                      </td>
                      <td className="py-3 px-4 text-center font-mono-num font-semibold text-slate-900">
                        {m.newStock}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{m.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveProduct}
            className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">
                {editingProduct ? 'تعديل بيانات المنتج' : 'إضافة منتج جديد للمخزون'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">اسم المنتج</label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                  placeholder="مثال: زيت دوار الشمس 1.5 لتر"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  رقم الباركود (EAN-13)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={formState.barcode}
                    onChange={(e) => setFormState((s) => ({ ...s, barcode: e.target.value }))}
                    className="flex-1 px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((s) => ({ ...s, barcode: generateRandomEan13() }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    توليد باركود
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">التصنيف</label>
                  <select
                    value={formState.category}
                    onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {DEFAULT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">الوحدة</label>
                  <select
                    value={formState.unit}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, unit: e.target.value as ProductUnit }))
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    سعر التكلفة ({settings.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formState.costPrice}
                    onChange={(e) => setFormState((s) => ({ ...s, costPrice: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    سعر البيع ({settings.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formState.price}
                    onChange={(e) => setFormState((s) => ({ ...s, price: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الرصيد المتاح بالمخزون
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={formState.stock}
                    onChange={(e) => setFormState((s) => ({ ...s, stock: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    حد التنبيه الأدنى
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={formState.minStock}
                    onChange={(e) => setFormState((s) => ({ ...s, minStock: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {settings.vatRate > 0 && (
                <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.taxExempt}
                    onChange={(e) => setFormState((s) => ({ ...s, taxExempt: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-medium text-slate-700">
                    منتج معفى من ضريبة القيمة المضافة (نسبة 0%)
                  </span>
                </label>
              )}

              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {formError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : editingProduct ? 'حفظ التعديلات' : 'إضافة المنتج'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmAdjust}
            className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">تحديث رصيد المخزون</h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div className="text-sm font-bold text-slate-900">{adjustTarget.name}</div>
                <div className="text-xs text-slate-500 mt-1">
                  الرصيد الحالي:{' '}
                  <span className="font-mono-num font-bold text-slate-900">
                    {adjustTarget.stock} {adjustTarget.unit}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('add');
                    setAdjustReason('توريد بضاعة جديدة');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                    adjustMode === 'add'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  + إضافة توريد
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('remove');
                    setAdjustReason('تسوية جرد / تالف');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                    adjustMode === 'remove'
                      ? 'bg-white text-red-700 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  - سحب / تالف
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الكمية ({adjustTarget.unit})
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">السبب / الملاحظة</label>
                <input
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
              >
                اعتماد الحركة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Barcode Label Modal */}
      {labelProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">ملصق باركود للرف / المنتج</h3>
              <button
                type="button"
                onClick={() => setLabelProduct(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 flex flex-col items-center justify-center bg-slate-100">
              <div
                id="printable-barcode"
                className="bg-white border border-slate-300 rounded-lg p-4 text-center w-64 shadow-sm"
              >
                <div className="text-[11px] font-semibold text-slate-500">{settings.storeName}</div>
                <div className="text-sm font-bold text-slate-900 mt-1 line-clamp-2">
                  {labelProduct.name}
                </div>
                <div className="my-3 flex justify-center">
                  <BarcodeSvg code={labelProduct.barcode} height={48} barWidth={1.6} />
                </div>
                <div className="text-lg font-mono-num font-extrabold text-slate-900">
                  {formatMoney(labelProduct.price)}{' '}
                  <span className="text-xs font-medium text-slate-600">{settings.currency}</span>
                </div>
                {settings.vatRate > 0 && settings.pricesIncludeVat && (
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    شامل ضريبة القيمة المضافة
                  </div>
                )}
              </div>
            </div>

            <div className="no-print flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setLabelProduct(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                <Printer className="w-4 h-4" />
                طباعة الملصق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
