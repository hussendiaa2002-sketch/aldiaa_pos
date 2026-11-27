import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ScanBarcode,
  Camera,
  Search,
  Plus,
  Minus,
  Trash2,
  PauseCircle,
  PlayCircle,
  Volume2,
  VolumeX,
  CreditCard,
  AlertTriangle,
  Percent,
  ShoppingCart,
  History,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  CartItem,
  DebtRecord,
  HeldCart,
  InvoiceType,
  PaymentMethod,
  Product,
  StoreSettings,
  TaxInvoice,
} from '../types';
import { playErrorBeep, playScanBeep } from '../utils/sound';
import { formatMoney } from '../utils/currency';
import { CameraScannerModal } from './CameraScannerModal';
import { CheckoutModal } from './CheckoutModal';

interface PosTerminalProps {
  products: Product[];
  invoices: TaxInvoice[];
  debts?: DebtRecord[];
  heldCarts?: HeldCart[];
  settings: StoreSettings;
  canApplyDiscount?: boolean;
  canCreateDebt?: boolean;
  onHoldCart?: (held: HeldCart) => Promise<void>;
  onDeleteHeldCart?: (id: string) => Promise<void>;
  onCompleteSale: (payload: {
    items: Array<{ productId: string; quantity: number; discountPercent: number }>;
    globalDiscountAmount: number;
    paymentMethod: PaymentMethod;
    cashPaid: number;
    cardPaid: number;
    type: InvoiceType;
    customerName?: string;
    customerPhone?: string;
    customerVatNumber?: string;
    debtDueDate?: string;
    debtNote?: string;
  }) => Promise<TaxInvoice>;
  onInvoiceIssued: (invoice: TaxInvoice) => void;
}

export function PosTerminal({
  products,
  invoices,
  debts = [],
  heldCarts: externalHeldCarts,
  settings,
  canApplyDiscount = true,
  canCreateDebt = true,
  onHoldCart,
  onDeleteHeldCart,
  onCompleteSale,
  onInvoiceIssued,
}: PosTerminalProps) {
  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [localHeldCarts, setLocalHeldCarts] = useState<HeldCart[]>([]);
  const heldCarts = externalHeldCarts ?? localHeldCarts;
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);
  const [quickRepeatOpen, setQuickRepeatOpen] = useState(true);
  const [discountMode, setDiscountMode] = useState<'fixed' | 'percent'>('fixed');
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scannerStatusMsg, setScannerStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => set.add(p.category));
    return ['الكل', ...Array.from(set)];
  }, [products]);

  const recentlySoldProducts = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ product: Product; lastQty: number }> = [];
    const productMap = new Map(products.map((p) => [p.id, p]));

    for (const inv of invoices) {
      if (inv.status === 'refunded') continue;
      for (const item of inv.items) {
        if (seen.has(item.productId)) continue;
        const liveProduct = productMap.get(item.productId);
        if (!liveProduct) continue;
        seen.add(item.productId);
        list.push({ product: liveProduct, lastQty: item.quantity });
        if (list.length >= 10) return list;
      }
    }
    return list;
  }, [invoices, products]);

  const knownCustomers = useMemo(() => {
    const map = new Map<string, { name: string; phone?: string }>();
    for (const d of debts) {
      const key = d.customerName.trim().toLowerCase();
      if (!key) continue;
      if (!map.has(key)) {
        map.set(key, { name: d.customerName.trim(), phone: d.customerPhone });
      }
    }
    for (const inv of invoices) {
      if (!inv.customerName) continue;
      const key = inv.customerName.trim().toLowerCase();
      if (!key) continue;
      if (!map.has(key)) {
        map.set(key, { name: inv.customerName.trim(), phone: inv.customerPhone });
      }
    }
    return Array.from(map.values());
  }, [debts, invoices]);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setScannerStatusMsg({ type, text });
  }, []);

  useEffect(() => {
    if (!scannerStatusMsg) return;
    const t = setTimeout(() => setScannerStatusMsg(null), 3000);
    return () => clearTimeout(t);
  }, [scannerStatusMsg]);

  const addProductToCart = useCallback(
    (product: Product, qtyToAdd = 1) => {
      if (product.stock <= 0) {
        playErrorBeep(soundEnabled);
        showToast('error', `المنتج "${product.name}" نفد من المخزون`);
        return;
      }

      setCart((prev) => {
        const existing = prev.find((c) => c.productId === product.id);
        const currentQty = existing ? existing.quantity : 0;
        if (currentQty + qtyToAdd > product.stock) {
          playErrorBeep(soundEnabled);
          showToast(
            'error',
            `الكمية المطلوبة تتجاوز المتاح في المخزون (${product.stock} ${product.unit})`
          );
          return prev;
        }
        playScanBeep(soundEnabled);
        showToast('success', `تمت إضافة: ${product.name}`);
        if (existing) {
          return prev.map((c) =>
            c.productId === product.id
              ? { ...c, quantity: Number((c.quantity + qtyToAdd).toFixed(3)) }
              : c
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            barcode: product.barcode,
            name: product.name,
            unit: product.unit,
            unitPrice: product.price,
            costPrice: product.costPrice,
            quantity: qtyToAdd,
            discountPercent: 0,
            taxExempt: product.taxExempt,
          },
        ];
      });
    },
    [soundEnabled, showToast]
  );

  const handleBarcodeLookup = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const exact = products.find((p) => p.barcode === code);
      if (exact) {
        addProductToCart(exact, 1);
        setBarcodeInput('');
        return;
      }

      // If single name match, add it too
      const nameMatches = products.filter(
        (p) => p.name.includes(code) || p.barcode.includes(code)
      );
      if (nameMatches.length === 1) {
        addProductToCart(nameMatches[0], 1);
        setBarcodeInput('');
        return;
      }

      playErrorBeep(soundEnabled);
      showToast('error', `لم يتم العثور على منتج بالباركود: ${code}`);
    },
    [products, addProductToCart, soundEnabled, showToast]
  );

  // Global keyboard shortcuts (F2 focus barcode, F9 checkout) + USB hardware wedge scanner capture
  useEffect(() => {
    let wedgeBuffer = '';
    let lastKeyTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        if (cart.length > 0 && !checkoutOpen && !cameraOpen) {
          setCheckoutError(null);
          setCheckoutOpen(true);
        }
        return;
      }

      // Hardware barcode scanner wedge capture when focus is outside input fields
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isInput || checkoutOpen || cameraOpen) return;

      const now = Date.now();
      if (now - lastKeyTime > 85) {
        wedgeBuffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter' && wedgeBuffer.length >= 4) {
        e.preventDefault();
        handleBarcodeLookup(wedgeBuffer);
        wedgeBuffer = '';
        return;
      }

      if (e.key.length === 1 && /^[0-9A-Za-z-]$/.test(e.key)) {
        wedgeBuffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cart.length, checkoutOpen, cameraOpen, handleBarcodeLookup]);

  const filteredProducts = useMemo(() => {
    const q = barcodeInput.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = selectedCategory === 'الكل' || p.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.includes(q) || p.category.includes(q);
    });
  }, [products, selectedCategory, barcodeInput]);

  const updateCartQuantity = (productId: string, nextQty: number) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;

    if (nextQty <= 0) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }

    if (nextQty > prod.stock) {
      playErrorBeep(soundEnabled);
      showToast('error', `الحد الأقصى المتوفر في المخزون هو ${prod.stock} ${prod.unit}`);
      return;
    }

    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, quantity: Number(nextQty.toFixed(3)) }
          : item
      )
    );
  };

  const updateLineDiscount = (productId: string, discountPct: number) => {
    const clamped = Math.min(100, Math.max(0, discountPct));
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, discountPercent: clamped } : item
      )
    );
  };

  // Accurate Tax & Total Calculations
  const totals = useMemo(() => {
    let rawGross = 0;
    let lineDiscountSum = 0;

    const lineBases = cart.map((item) => {
      const gross = item.unitPrice * item.quantity;
      const lineDisc = Number(((gross * item.discountPercent) / 100).toFixed(2));
      const netLineAfterDisc = Math.max(0, gross - lineDisc);
      rawGross += netLineAfterDisc;
      lineDiscountSum += lineDisc;
      return { item, netLineAfterDisc };
    });

    const parsedDiscountVal = Math.max(0, Number(discountInput) || 0);
    const globalDiscount =
      discountMode === 'percent'
        ? Math.min(rawGross, Number(((rawGross * Math.min(100, parsedDiscountVal)) / 100).toFixed(2)))
        : Math.min(rawGross, parsedDiscountVal);

    let subtotalBeforeTax = 0;
    let vatAmount = 0;
    let grandTotal = 0;

    for (const { item, netLineAfterDisc } of lineBases) {
      const share = rawGross > 0 ? netLineAfterDisc / rawGross : 0;
      const allocatedGlobalDisc = globalDiscount * share;
      const finalBase = Math.max(0, netLineAfterDisc - allocatedGlobalDisc);

      if (item.taxExempt || settings.vatRate === 0) {
        subtotalBeforeTax += finalBase;
        grandTotal += finalBase;
      } else if (settings.pricesIncludeVat) {
        const net = finalBase / (1 + settings.vatRate / 100);
        const tax = finalBase - net;
        subtotalBeforeTax += net;
        vatAmount += tax;
        grandTotal += finalBase;
      } else {
        const tax = (finalBase * settings.vatRate) / 100;
        subtotalBeforeTax += finalBase;
        vatAmount += tax;
        grandTotal += finalBase + tax;
      }
    }

    return {
      subtotalBeforeTax: Number(subtotalBeforeTax.toFixed(2)),
      discountTotal: Number((lineDiscountSum + globalDiscount).toFixed(2)),
      globalDiscount: Number(globalDiscount.toFixed(2)),
      vatAmount: Number(vatAmount.toFixed(2)),
      grandTotal: Number(grandTotal.toFixed(2)),
      itemCount: cart.reduce((acc, c) => acc + c.quantity, 0),
    };
  }, [cart, discountInput, discountMode, settings.vatRate, settings.pricesIncludeVat]);

  const handleHoldCart = async () => {
    if (cart.length === 0) return;
    const held: HeldCart = {
      id: `hold-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      label: `فاتورة معلقة #${heldCarts.length + 1}`,
      createdAt: new Date().toISOString(),
      items: cart,
      discountAmount: totals.globalDiscount,
    };
    try {
      if (onHoldCart) {
        await onHoldCart(held);
      } else {
        setLocalHeldCarts((prev) => [held, ...prev]);
      }
      setCart([]);
      setDiscountInput('0');
      showToast('success', 'تم تعليق الفاتورة وحفظها بنجاح — يمكنك استرجاعها لاحقاً');
    } catch {
      showToast('error', 'تعذر حفظ الفاتورة المعلقة');
    }
  };

  const handleRestoreHeld = async (held: HeldCart) => {
    try {
      if (cart.length > 0) {
        const currentHeld: HeldCart = {
          id: `hold-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          label: `فاتورة معلقة #${heldCarts.length + 1}`,
          createdAt: new Date().toISOString(),
          items: cart,
          discountAmount: totals.globalDiscount,
        };
        if (onHoldCart) {
          await onHoldCart(currentHeld);
        } else {
          setLocalHeldCarts((prev) => [currentHeld, ...prev.filter((h) => h.id !== held.id)]);
        }
      }
      if (onDeleteHeldCart) {
        await onDeleteHeldCart(held.id);
      } else if (cart.length === 0) {
        setLocalHeldCarts((prev) => prev.filter((h) => h.id !== held.id));
      }
      setCart(held.items);
      setDiscountMode('fixed');
      setDiscountInput(String(held.discountAmount));
      setShowHeldDrawer(false);
    } catch {
      showToast('error', 'تعذر استرجاع الفاتورة المعلقة');
    }
  };

  const handleRemoveHeld = async (id: string) => {
    try {
      if (onDeleteHeldCart) {
        await onDeleteHeldCart(id);
      } else {
        setLocalHeldCarts((prev) => prev.filter((x) => x.id !== id));
      }
    } catch {
      showToast('error', 'تعذر حذف الفاتورة المعلقة');
    }
  };

  const handleConfirmCheckout = async (payload: {
    paymentMethod: PaymentMethod;
    cashPaid: number;
    cardPaid: number;
    type: InvoiceType;
    customerName?: string;
    customerPhone?: string;
    customerVatNumber?: string;
    debtDueDate?: string;
    debtNote?: string;
  }) => {
    setSubmitting(true);
    setCheckoutError(null);
    try {
      const invoice = await onCompleteSale({
        items: cart.map((c) => ({
          productId: c.productId,
          quantity: c.quantity,
          discountPercent: c.discountPercent,
        })),
        globalDiscountAmount: totals.globalDiscount,
        ...payload,
      });
      setCart([]);
      setDiscountInput('0');
      setCheckoutOpen(false);
      onInvoiceIssued(invoice);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'حدث خطأ أثناء إصدار الفاتورة');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full min-h-0">
      {/* Right Column (in RTL): Barcode Scanner + Quick-Pick Product Catalog */}
      <div className="lg:col-span-7 flex flex-col min-h-0 gap-4">
        {/* Scanner & Search Toolbar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBarcodeLookup(barcodeInput);
            }}
            className="flex flex-wrap sm:flex-nowrap items-center gap-2.5"
          >
            <div className="relative flex-1 min-w-[220px]">
              <ScanBarcode className="w-5 h-5 text-emerald-600 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                autoFocus
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="امسح الباركود أو ابحث باسم المنتج... (F2)"
                className="w-full pr-11 pl-9 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              />
              {barcodeInput && (
                <button
                  type="button"
                  onClick={() => setBarcodeInput('')}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-700"
                >
                  مسح
                </button>
              )}
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-4 h-4" />
              إدخال
            </button>

            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4" />
              كاميرا الباركود
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? 'كتم صوت القارئ' : 'تفعيل صوت القارئ'}
              className="p-2.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
              aria-label={soundEnabled ? 'كتم صوت القارئ' : 'تفعيل صوت القارئ'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </form>

          {/* Scanner Status Toast / Category Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategory === cat
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {scannerStatusMsg && (
              <div
                className={`text-xs font-medium px-3 py-1.5 rounded-md border ${
                  scannerStatusMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {scannerStatusMsg.text}
              </div>
            )}
          </div>
        </div>

        {/* Quick Repeat Strip: Recently Sold Products */}
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <History className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900 whitespace-nowrap">
                التكرار السريع
              </span>
              <span className="text-[11px] text-slate-500 truncate">
                · آخر المنتجات المباعة (انقر للإضافة الفورية)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setQuickRepeatOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              {quickRepeatOpen ? (
                <>
                  إخفاء
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  عرض ({recentlySoldProducts.length})
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>

          {quickRepeatOpen && (
            <div className="mt-2.5">
              {recentlySoldProducts.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">
                  لا توجد مبيعات سابقة بعد — ستظهر آخر المنتجات المباعة هنا للتكرار السريع بنقرة واحدة.
                </p>
              ) : (
                <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
                  {recentlySoldProducts.map(({ product, lastQty }) => {
                    const outOfStock = product.stock <= 0;
                    return (
                      <button
                        key={product.id}
                        type="button"
                        disabled={outOfStock}
                        onClick={() => addProductToCart(product, 1)}
                        className={`shrink-0 w-44 text-right rounded-lg border px-3 py-2 transition-colors flex flex-col justify-between ${
                          outOfStock
                            ? 'border-slate-200 bg-slate-50 opacity-55 cursor-not-allowed'
                            : 'border-slate-200 bg-slate-50/70 hover:border-emerald-500 hover:bg-emerald-50/60'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {product.name}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono-num font-bold text-slate-800">
                            {formatMoney(product.price)} {settings.currency}
                          </span>
                          <span
                            className={`font-medium whitespace-nowrap ${
                              outOfStock ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {outOfStock ? 'نافد' : `+ إضافة (آخر بيع: ${lastQty})`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Product Quick-Pick Grid */}
        <div className="flex-1 bg-white border border-slate-200 rounded-xl p-4 overflow-y-auto min-h-[300px]">
          {filteredProducts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 text-slate-500">
              <Search className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">لا توجد منتجات مطابقة للبحث</p>
              <p className="text-xs text-slate-500 mt-1">
                جرّب البحث باسم آخر أو امسح باركود منتج مسجل في المخزون
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((product) => {
                const outOfStock = product.stock <= 0;
                const lowStock = product.stock > 0 && product.stock <= product.minStock;
                const inCart = cart.find((c) => c.productId === product.id);

                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => addProductToCart(product, 1)}
                    className={`group text-right flex flex-col justify-between p-3.5 rounded-xl border transition-colors ${
                      outOfStock
                        ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                        : inCart
                          ? 'border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50'
                          : 'border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-1.5">
                        <span className="truncate">{product.category}</span>
                        {inCart && (
                          <span className="font-mono-num font-bold text-emerald-700 shrink-0">
                            في السلة: {inCart.quantity}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2 min-h-[2.5rem]">
                        {product.name}
                      </h3>
                      <div className="font-mono-num text-[11px] text-slate-400 mt-1">
                        {product.barcode}
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-end justify-between gap-2">
                      <div>
                        <span className="font-mono-num text-base font-bold text-slate-900">
                          {formatMoney(product.price)}
                        </span>{' '}
                        <span className="text-[11px] text-slate-500">
                          {settings.currency}/{product.unit}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          outOfStock
                            ? 'text-red-600'
                            : lowStock
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {outOfStock ? 'نافد' : `متاح: ${product.stock}`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Left Column (in RTL): Active Cart & Tax Summary */}
      <div className="lg:col-span-5 flex flex-col min-h-0 bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Cart Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-bold text-slate-900">
              فاتورة البيع الحالية
              {cart.length > 0 && (
                <span className="text-xs font-normal text-slate-500 mr-2">
                  ({cart.length} صنف · {totals.itemCount} وحدة)
                </span>
              )}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            {heldCarts.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHeldDrawer((s) => !s)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 transition-colors whitespace-nowrap"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                معلقة ({heldCarts.length})
              </button>
            )}
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => void handleHoldCart()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              تعليق
            </button>
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => {
                setCart([]);
                setDiscountInput('0');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-200 rounded-md hover:bg-red-50 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              إفراغ
            </button>
          </div>
        </div>

        {/* Held Carts Restore Drawer */}
        {showHeldDrawer && heldCarts.length > 0 && (
          <div className="border-b border-amber-200 bg-amber-50/70 p-3 space-y-2">
            <div className="text-xs font-bold text-amber-900">الفواتير المعلقة:</div>
            {heldCarts.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">{h.label}</div>
                  <div className="text-slate-500">
                    {h.items.length} أصناف ·{' '}
                    {new Date(h.createdAt).toLocaleTimeString('ar-SA', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRestoreHeld(h)}
                    className="px-2.5 py-1 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                  >
                    استرجاع
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveHeld(h.id)}
                    className="text-slate-400 hover:text-red-600 p-1"
                    aria-label="حذف الفاتورة المعلقة"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Cart Line Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 min-h-[240px]">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-slate-500">
              <ScanBarcode className="w-10 h-10 text-slate-300 mb-3" />
              <p className="text-sm font-semibold text-slate-700">السلة فارغة</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                امسح باركود المنتج باستخدام القارئ أو الكاميرا، أو اضغط على أي صنف من القائمة لإضافته.
              </p>
            </div>
          ) : (
            cart.map((item) => {
              const lineGross = item.unitPrice * item.quantity;
              const lineDisc = (lineGross * item.discountPercent) / 100;
              const lineFinal = lineGross - lineDisc;
              const prod = products.find((p) => p.id === item.productId);
              const lowAfterSale = prod ? prod.stock - item.quantity <= prod.minStock : false;

              return (
                <div key={item.productId} className="p-3.5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {item.name}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                        <span className="font-mono-num">{formatMoney(item.unitPrice)} {settings.currency}</span>
                        <span>/ {item.unit}</span>
                        {item.taxExempt && <span className="text-amber-700">· معفى من الضريبة</span>}
                        {lowAfterSale && (
                          <span className="inline-flex items-center gap-0.5 text-amber-700">
                            · <AlertTriangle className="w-3 h-3" /> مخزون منخفض
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateCartQuantity(item.productId, 0)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
                      aria-label={`إزالة ${item.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    {/* Quantity Controls */}
                    <div className="flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          updateCartQuantity(
                            item.productId,
                            item.unit === 'كجم' ? item.quantity - 0.5 : item.quantity - 1
                          )
                        }
                        className="p-1.5 px-2.5 text-slate-700 hover:bg-slate-100 transition-colors"
                        aria-label="إنقاص الكمية"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step={item.unit === 'كجم' ? '0.05' : '1'}
                        min="0.05"
                        value={item.quantity}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (!Number.isNaN(val)) {
                            updateCartQuantity(item.productId, val);
                          }
                        }}
                        className="w-14 text-center text-xs font-mono-num font-bold text-slate-900 border-x border-slate-200 py-1 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateCartQuantity(
                            item.productId,
                            item.unit === 'كجم' ? item.quantity + 0.5 : item.quantity + 1
                          )
                        }
                        className="p-1.5 px-2.5 text-slate-700 hover:bg-slate-100 transition-colors"
                        aria-label="زيادة الكمية"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Line Discount % */}
                    {canApplyDiscount && (
                      <div className="flex items-center gap-1 text-xs text-slate-600">
                        <Percent className="w-3 h-3 text-slate-400" />
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={item.discountPercent || ''}
                          placeholder="خصم%"
                          onChange={(e) =>
                            updateLineDiscount(item.productId, Number(e.target.value) || 0)
                          }
                          className="w-14 px-2 py-1 text-xs font-mono-num text-center bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    )}

                    {/* Line Total */}
                    <div className="font-mono-num text-sm font-bold text-slate-900">
                      {formatMoney(lineFinal)} {settings.currency}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Cart Footer: Global Discount + Tax Breakdown + Checkout CTA */}
        <div className="border-t border-slate-200 bg-slate-50 p-4 space-y-3">
          {/* Global Discount Row */}
          {canApplyDiscount ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">خصم إضافي على الفاتورة:</span>
              <div className="flex items-center gap-1.5">
                <div className="flex p-0.5 bg-slate-200 rounded-md">
                  <button
                    type="button"
                    onClick={() => setDiscountMode('fixed')}
                    className={`px-2 py-1 rounded text-[11px] font-medium ${
                      discountMode === 'fixed' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {settings.currency}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountMode('percent')}
                    className={`px-2 py-1 rounded text-[11px] font-medium ${
                      discountMode === 'percent' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    %
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-24 px-2.5 py-1 text-xs font-mono-num font-semibold text-left bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>الخصم على الفاتورة:</span>
              <span>متاح بصلاحية المدير فقط</span>
            </div>
          )}

          {/* Tax & Total Breakdown */}
          <div className="space-y-1.5 pt-2 border-t border-slate-200 text-xs">
            {(settings.vatRate > 0 || totals.discountTotal > 0) && (
              <div className="flex justify-between text-slate-600">
                <span>{settings.vatRate > 0 ? 'المجموع قبل الضريبة:' : 'المجموع الفرعي:'}</span>
                <span className="font-mono-num">
                  {formatMoney(totals.subtotalBeforeTax + (settings.vatRate === 0 ? totals.discountTotal : 0))}{' '}
                  {settings.currency}
                </span>
              </div>
            )}
            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>إجمالي الخصومات:</span>
                <span className="font-mono-num">
                  -{formatMoney(totals.discountTotal)} {settings.currency}
                </span>
              </div>
            )}
            {settings.vatRate > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>
                  ضريبة القيمة المضافة ({settings.vatRate}%)
                  {settings.pricesIncludeVat ? ' (مشمولة)' : ''}:
                </span>
                <span className="font-mono-num">
                  {formatMoney(totals.vatAmount)} {settings.currency}
                </span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-300">
              <span className="text-sm font-bold text-slate-900">الإجمالي المستحق:</span>
              <span className="font-mono-num text-2xl font-extrabold text-slate-900">
                {formatMoney(totals.grandTotal)}{' '}
                <span className="text-xs font-semibold text-slate-500">{settings.currency}</span>
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => {
              setCheckoutError(null);
              setCheckoutOpen(true);
            }}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
          >
            <CreditCard className="w-4 h-4" />
            إتمام الدفع وإصدار الفاتورة (F9)
          </button>
        </div>
      </div>

      {/* Camera Barcode Scanner Modal */}
      <CameraScannerModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={(code) => handleBarcodeLookup(code)}
        sampleProducts={products}
      />

      {/* Checkout Modal */}
      <CheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        grandTotal={totals.grandTotal}
        vatAmount={totals.vatAmount}
        subtotalBeforeTax={totals.subtotalBeforeTax}
        settings={settings}
        knownCustomers={knownCustomers}
        canCreateDebt={canCreateDebt}
        submitting={submitting}
        error={checkoutError}
        onConfirm={handleConfirmCheckout}
      />
    </div>
  );
}
