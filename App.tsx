import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ShoppingBag,
  Package,
  FileSpreadsheet,
  BarChart3,
  WalletCards,
  Settings,
  Menu,
  X,
  AlertCircle,
  RefreshCw,
  Users,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  adjustProductStockDoc,
  completeSaleTransaction,
  createManualDebtDoc,
  createProductDoc,
  createStaffAccount,
  DEFAULT_STORE_SETTINGS,
  deleteHeldCartDoc,
  deleteProductDoc,
  deleteStaffAccount,
  ensureStoreDoc,
  payDebtTransaction,
  refundInvoiceTransaction,
  resetStoreSystem,
  saveHeldCartDoc,
  saveStoreSettingsDoc,
  subscribeToStoreData,
  updateProductDoc,
  updateStaffAccount,
  type StaffWithHash,
} from './services/posFirestore';
import type {
  CashierPermissions,
  DebtRecord,
  HeldCart,
  InvoiceType,
  PaymentMethod,
  Product,
  StockMovement,
  StoreSettings,
  TaxInvoice,
  UserAccount,
  UserRole,
  WorkspaceTab,
} from './types';
import { PosTerminal } from './components/PosTerminal';
import { InventoryView } from './components/InventoryView';
import { InvoicesView } from './components/InvoicesView';
import { DebtsView } from './components/DebtsView';
import { ReportsView } from './components/ReportsView';
import { AccountsView } from './components/AccountsView';
import { TaxInvoiceModal } from './components/TaxInvoiceModal';
import { SettingsModal } from './components/SettingsModal';
import { AuthGate } from './components/AuthGate';

function rethrowReadableError(err: unknown, fallback: string): never {
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message) as { error?: string };
      if (parsed?.error) {
        if (
          parsed.error.includes('permission') ||
          parsed.error.includes('PERMISSION_DENIED')
        ) {
          throw new Error('تعذر تنفيذ العملية بسبب صلاحيات قاعدة البيانات السحابية.');
        }
        throw new Error(parsed.error);
      }
    } catch (inner) {
      if (inner instanceof Error && inner !== err && inner.message !== err.message) {
        if (err.message.startsWith('{')) {
          throw inner;
        }
      }
    }
    throw err;
  }
  throw new Error(fallback);
}

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null);

  const [storeLoading, setStoreLoading] = useState(false);
  const [staffLoaded, setStaffLoaded] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('pos');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [staffList, setStaffList] = useState<StaffWithHash[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [invoices, setInvoices] = useState<TaxInvoice[]>([]);
  const [debts, setDebts] = useState<DebtRecord[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const [invoiceSeq, setInvoiceSeq] = useState(0);
  const [settings, setSettings] = useState<StoreSettings>({ ...DEFAULT_STORE_SETTINGS });

  const [activeInvoicePreview, setActiveInvoicePreview] = useState<TaxInvoice | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const clearStoreState = useCallback(() => {
    setStaffList([]);
    setProducts([]);
    setInvoices([]);
    setDebts([]);
    setMovements([]);
    setHeldCarts([]);
    setInvoiceSeq(0);
    setSettings({ ...DEFAULT_STORE_SETTINGS });
    setStaffLoaded(false);
    setCurrentUser(null);
    setSettingsOpen(false);
    setActiveInvoicePreview(null);
    setActiveTab('pos');
  }, []);

  // 1. Firebase Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified === false) {
        setGoogleAuthError('يرجى استخدام حساب Google موثّق البريد الإلكتروني للمتابعة.');
        setFirebaseUser(null);
        clearStoreState();
        setFirebaseAuthReady(true);
        void signOut(auth);
        return;
      }

      setFirebaseUser(user);
      setFirebaseAuthReady(true);
      if (!user) {
        clearStoreState();
      }
    });
    return () => unsub();
  }, [clearStoreState]);

  // 2. Store Firestore bootstrap & real-time subscriptions once authenticated
  useEffect(() => {
    if (!firebaseUser) return;

    let active = true;
    let unsubStore: (() => void) | null = null;

    setStoreLoading(true);
    setStaffLoaded(false);
    setStoreError(null);

    const initStore = async () => {
      try {
        const seq = await ensureStoreDoc(firebaseUser.uid);
        if (!active) return;
        setInvoiceSeq(seq);

        unsubStore = subscribeToStoreData(firebaseUser.uid, {
          onSettings: (nextSettings, nextSeq) => {
            if (!active) return;
            setSettings(nextSettings);
            setInvoiceSeq(nextSeq);
          },
          onStaff: (nextStaff) => {
            if (!active) return;
            setStaffList(nextStaff);
            setStaffLoaded(true);
          },
          onProducts: (nextProducts) => {
            if (!active) return;
            setProducts(nextProducts);
          },
          onInvoices: (nextInvoices) => {
            if (!active) return;
            setInvoices(nextInvoices);
          },
          onDebts: (nextDebts) => {
            if (!active) return;
            setDebts(nextDebts);
          },
          onMovements: (nextMovements) => {
            if (!active) return;
            setMovements(nextMovements);
          },
          onHeldCarts: (nextHeldCarts) => {
            if (!active) return;
            setHeldCarts(nextHeldCarts);
          },
        });
      } catch (err) {
        if (!active) return;
        let msg = 'تعذر تحميل بيانات المتجر من قاعدة البيانات السحابية';
        if (err instanceof Error) {
          try {
            const parsed = JSON.parse(err.message) as { error?: string };
            if (parsed?.error) msg = parsed.error;
          } catch {
            msg = err.message || msg;
          }
        }
        setStoreError(msg);
      } finally {
        if (active) {
          setStoreLoading(false);
        }
      }
    };

    void initStore();

    return () => {
      active = false;
      if (unsubStore) unsubStore();
    };
  }, [firebaseUser, retryKey]);

  // Keep active staff session synchronized with Firestore staff changes
  useEffect(() => {
    if (!currentUser || !staffLoaded) return;
    const matched = staffList.find((u) => u.id === currentUser.id);
    if (!matched || !matched.active) {
      setCurrentUser(null);
      setSettingsOpen(false);
      setActiveInvoicePreview(null);
      setActiveTab('pos');
      setSessionNotice('تم إيقاف أو حذف هذا الحساب من قبل المدير.');
      return;
    }

    const permsChanged =
      JSON.stringify(matched.permissions) !== JSON.stringify(currentUser.permissions);
    if (
      matched.displayName !== currentUser.displayName ||
      matched.role !== currentUser.role ||
      permsChanged
    ) {
      setCurrentUser({
        id: matched.id,
        username: matched.username,
        displayName: matched.displayName,
        role: matched.role,
        active: matched.active,
        permissions: matched.permissions,
        createdAt: matched.createdAt,
        updatedAt: matched.updatedAt,
        lastLoginAt: matched.lastLoginAt,
      });
    }
  }, [staffList, staffLoaded, currentUser]);

  const handleGoogleSignIn = async () => {
    setGoogleAuthError(null);
    setSessionNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        throw new Error('تم إغلاق نافذة تسجيل الدخول قبل الإتمام.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error('تم حظر نافذة تسجيل الدخول المنبثقة — يرجى السماح للنوافذ المنبثقة.');
      }
      throw new Error('تعذر إتمام تسجيل الدخول عبر Google.');
    }
  };

  const handleGoogleSignOut = async () => {
    setSessionNotice(null);
    setGoogleAuthError(null);
    clearStoreState();
    await signOut(auth);
  };

  const handleStaffAuthenticated = (user: UserAccount) => {
    setSessionNotice(null);
    setCurrentUser(user);
    setActiveTab('pos');
  };

  const handleStaffLogout = () => {
    setCurrentUser(null);
    setSettingsOpen(false);
    setActiveInvoicePreview(null);
    setActiveTab('pos');
    setSessionNotice(null);
  };

  const isManager = currentUser?.role === 'manager';
  const permissions = currentUser?.permissions;

  const canViewInventory = isManager || Boolean(permissions?.canViewInventory);
  const canViewInvoices = isManager || Boolean(permissions?.canViewInvoices);
  const canViewDebts = isManager || Boolean(permissions?.canViewDebts);
  const canApplyDiscount = isManager || Boolean(permissions?.canApplyDiscount);
  const canCreateDebt = isManager || Boolean(permissions?.canCreateDebt);
  const canRefund = isManager || Boolean(permissions?.canRefund);
  const canCollectDebt = isManager || Boolean(permissions?.canCollectDebt);

  // Public staff list without password hashes for AccountsView
  const publicUsers = useMemo<UserAccount[]>(
    () =>
      staffList.map(({ passwordHash: _ignored, ...rest }) => rest),
    [staffList]
  );

  // Strip wholesale cost prices for cashier role
  const visibleProducts = useMemo(
    () =>
      isManager ? products : products.map((p) => ({ ...p, costPrice: 0 })),
    [products, isManager]
  );

  const visibleInvoices = useMemo(
    () =>
      isManager
        ? invoices
        : invoices.map((inv) => ({
            ...inv,
            items: inv.items.map((item) => ({ ...item, costPrice: 0 })),
          })),
    [invoices, isManager]
  );

  const lowStockAlertCount = useMemo(
    () => products.filter((p) => p.stock <= p.minStock).length,
    [products]
  );

  const openDebtsCount = useMemo(
    () => debts.filter((d) => d.status === 'open' || d.status === 'partial').length,
    [debts]
  );

  const navItems = useMemo(() => {
    const items: Array<{
      id: WorkspaceTab;
      label: string;
      icon: typeof ShoppingBag;
      count?: number;
    }> = [{ id: 'pos', label: 'نقطة البيع (الكاشير)', icon: ShoppingBag }];

    if (canViewInventory) {
      items.push({
        id: 'inventory',
        label: isManager ? 'المخزون والمنتجات' : 'الأسعار والمخزون',
        icon: Package,
        count: lowStockAlertCount > 0 ? lowStockAlertCount : undefined,
      });
    }

    if (canViewInvoices) {
      items.push({
        id: 'invoices',
        label: settings.vatRate > 0 ? 'الفواتير الضريبية' : 'سجل الفواتير',
        icon: FileSpreadsheet,
      });
    }

    if (canViewDebts) {
      items.push({
        id: 'debts',
        label: 'سجل الديون',
        icon: WalletCards,
        count: openDebtsCount > 0 ? openDebtsCount : undefined,
      });
    }

    if (isManager) {
      items.push({
        id: 'reports',
        label: settings.vatRate > 0 ? 'التقارير والضريبة' : 'التقارير والمبيعات',
        icon: BarChart3,
      });
      items.push({
        id: 'accounts',
        label: 'الحسابات والصلاحيات',
        icon: Users,
      });
    }

    return items;
  }, [
    canViewInventory,
    canViewInvoices,
    canViewDebts,
    isManager,
    lowStockAlertCount,
    openDebtsCount,
    settings.vatRate,
  ]);

  useEffect(() => {
    if (!navItems.some((item) => item.id === activeTab)) {
      setActiveTab('pos');
    }
  }, [navItems, activeTab]);

  // Firestore Mutations
  const handleCompleteSale = async (payload: {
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
  }): Promise<TaxInvoice> => {
    if (!firebaseUser || !currentUser) {
      throw new Error('انتهت الجلسة — يرجى تسجيل الدخول مجدداً');
    }
    try {
      return await completeSaleTransaction(
        firebaseUser.uid,
        currentUser,
        settings,
        invoiceSeq,
        products,
        payload
      );
    } catch (err) {
      rethrowReadableError(err, 'فشل إتمام عملية البيع');
    }
  };

  const handleCreateProduct = async (payload: Omit<Product, 'id' | 'updatedAt'>) => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await createProductDoc(firebaseUser.uid, payload, products);
    } catch (err) {
      rethrowReadableError(err, 'تعذر إضافة المنتج');
    }
  };

  const handleUpdateProduct = async (id: string, payload: Partial<Product>) => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await updateProductDoc(firebaseUser.uid, id, payload, products);
    } catch (err) {
      rethrowReadableError(err, 'تعذر تحديث المنتج');
    }
  };

  const handleAdjustStock = async (id: string, delta: number, reason: string) => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await adjustProductStockDoc(firebaseUser.uid, id, delta, reason, products);
    } catch (err) {
      rethrowReadableError(err, 'تعذر تعديل المخزون');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    if (!firebaseUser || !isManager) return;
    try {
      await deleteProductDoc(firebaseUser.uid, id);
    } catch (err) {
      rethrowReadableError(err, 'تعذر حذف المنتج');
    }
  };

  const handleRefundInvoice = async (invoiceId: string, reason: string) => {
    if (!firebaseUser || !currentUser) {
      throw new Error('انتهت الجلسة — يرجى تسجيل الدخول مجدداً');
    }
    try {
      await refundInvoiceTransaction(
        firebaseUser.uid,
        currentUser,
        invoiceId,
        reason,
        invoices,
        products,
        debts
      );
    } catch (err) {
      rethrowReadableError(err, 'تعذر استرجاع الفاتورة');
    }
  };

  const handlePayDebt = async (
    debtId: string,
    payload: { amount: number; method: 'cash' | 'card'; note?: string }
  ) => {
    if (!firebaseUser || !currentUser) {
      throw new Error('انتهت الجلسة — يرجى تسجيل الدخول مجدداً');
    }
    try {
      await payDebtTransaction(
        firebaseUser.uid,
        currentUser,
        debtId,
        payload,
        debts,
        invoices
      );
    } catch (err) {
      rethrowReadableError(err, 'تعذر تسجيل الدفعة');
    }
  };

  const handleCreateManualDebt = async (payload: {
    customerName: string;
    customerPhone?: string;
    totalAmount: number;
    dueDate?: string;
    note?: string;
  }) => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await createManualDebtDoc(firebaseUser.uid, payload);
    } catch (err) {
      rethrowReadableError(err, 'تعذر إضافة الدين');
    }
  };

  const handleSaveSettings = async (next: StoreSettings) => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await saveStoreSettingsDoc(firebaseUser.uid, next);
    } catch (err) {
      rethrowReadableError(err, 'تعذر حفظ الإعدادات');
    }
  };

  const handleResetSystem = async (scope: 'transactions' | 'all') => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await resetStoreSystem(firebaseUser.uid, scope);
      setActiveInvoicePreview(null);
    } catch (err) {
      rethrowReadableError(err, 'تعذر تنظيف بيانات النظام');
    }
  };

  const handleCreateUser = async (payload: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    active: boolean;
    permissions: CashierPermissions;
  }) => {
    if (!firebaseUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await createStaffAccount(firebaseUser.uid, payload, staffList);
    } catch (err) {
      rethrowReadableError(err, 'تعذر إنشاء الحساب');
    }
  };

  const handleUpdateUser = async (
    id: string,
    payload: {
      displayName?: string;
      password?: string;
      role?: UserRole;
      active?: boolean;
      permissions?: CashierPermissions;
    }
  ) => {
    if (!firebaseUser || !currentUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await updateStaffAccount(
        firebaseUser.uid,
        id,
        currentUser.id,
        payload,
        staffList
      );
    } catch (err) {
      rethrowReadableError(err, 'تعذر تحديث الحساب');
    }
  };

  const handleDeleteUser = async (id: string) => {
    if (!firebaseUser || !currentUser || !isManager) {
      throw new Error('هذه العملية متاحة للمدير المتحكم فقط');
    }
    try {
      await deleteStaffAccount(firebaseUser.uid, id, currentUser.id, staffList);
    } catch (err) {
      rethrowReadableError(err, 'تعذر حذف الحساب');
    }
  };

  const handleHoldCart = async (held: HeldCart) => {
    if (!firebaseUser) return;
    try {
      await saveHeldCartDoc(firebaseUser.uid, held);
    } catch (err) {
      rethrowReadableError(err, 'تعذر حفظ الفاتورة المعلقة');
    }
  };

  const handleDeleteHeldCart = async (cartId: string) => {
    if (!firebaseUser) return;
    try {
      await deleteHeldCartDoc(firebaseUser.uid, cartId);
    } catch (err) {
      rethrowReadableError(err, 'تعذر حذف الفاتورة المعلقة');
    }
  };

  if (!firebaseAuthReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 space-y-3 animate-pulse">
          <div className="h-6 bg-slate-200 rounded w-1/2 mx-auto" />
          <div className="h-10 bg-slate-100 rounded" />
          <div className="h-10 bg-slate-100 rounded" />
          <div className="h-10 bg-slate-200 rounded" />
        </div>
      </div>
    );
  }

  if (storeError && firebaseUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-red-200 rounded-xl p-8 text-center max-w-md w-full">
          <AlertCircle className="w-8 h-8 text-red-600 mx-auto mb-2" />
          <h2 className="text-base font-bold text-slate-900">تعذر الاتصال بقاعدة البيانات</h2>
          <p className="text-xs text-slate-600 mt-1">{storeError}</p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRetryKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              إعادة المحاولة
            </button>
            <button
              type="button"
              onClick={() => void handleGoogleSignOut()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <LogOut className="w-3.5 h-3.5" />
              تبديل الحساب
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !currentUser) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        staffLoading={Boolean(firebaseUser) && (storeLoading || !staffLoaded)}
        staffList={staffList}
        storeName={settings.storeName}
        sessionNotice={sessionNotice}
        googleAuthError={googleAuthError}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={handleGoogleSignOut}
        onStaffAuthenticated={handleStaffAuthenticated}
      />
    );
  }

  const activeTitle =
    navItems.find((item) => item.id === activeTab)?.label || 'نقطة البيع';

  return (
    <div className="min-h-screen lg:h-screen flex bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 bg-white border-l border-slate-200">
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
            الضياء POS
          </div>
          <div className="text-xs text-slate-500 mt-0.5 truncate">{settings.storeName}</div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-slate-500'}`} />
                  {item.label}
                </span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono-num text-xs font-bold ${
                      active ? 'text-amber-300' : 'text-amber-700'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-2.5">
          {/* Active User Summary */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 truncate">
                {currentUser.displayName}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-bold shrink-0 ${
                  isManager ? 'text-emerald-700' : 'text-sky-700'
                }`}
              >
                {isManager ? (
                  <>
                    <ShieldCheck className="w-3 h-3" />
                    المدير المتحكم
                  </>
                ) : (
                  <>
                    <UserCheck className="w-3 h-3" />
                    كاشير موظف
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={handleStaffLogout}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              تسجيل الخروج / تبديل الحساب
            </button>
          </div>

          <div className="space-y-1">
            <div className="font-medium text-slate-800 truncate">
              {settings.branchName || settings.storeName}
            </div>
            {settings.vatRate > 0 && settings.vatNumber ? (
              <div>
                الرقم الضريبي: <span className="font-mono-num">{settings.vatNumber}</span>
              </div>
            ) : settings.commercialReg ? (
              <div>
                السجل التجاري: <span className="font-mono-num">{settings.commercialReg}</span>
              </div>
            ) : null}
            <div>اختصار: F2 للباركود · F9 للدفع</div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white h-full flex flex-col border-l border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-base font-extrabold text-slate-900">الضياء POS</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.count !== undefined && (
                      <span className="font-mono-num text-xs font-bold">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleStaffLogout();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                تسجيل الخروج
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-screen">
        {/* Top Bar (Clean 3-Zone Contract) */}
        <header className="no-print flex items-center justify-between gap-4 px-5 py-3 bg-white border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="فتح القائمة"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base font-bold text-slate-900 truncate">{activeTitle}</h1>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
              {isManager ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <UserCheck className="w-3.5 h-3.5 text-sky-600" />
              )}
              {currentUser.displayName} ({isManager ? 'المدير المتحكم' : 'كاشير'})
            </span>
            <span aria-hidden="true">·</span>
            <span>العملة: {settings.currency}</span>
            {settings.vatRate > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>الضريبة: {settings.vatRate}%</span>
              </>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {isManager && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" />
                إعدادات المتجر
              </button>
            )}
            <button
              type="button"
              onClick={handleStaffLogout}
              className="lg:hidden inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              title="تسجيل الخروج"
            >
              <LogOut className="w-3.5 h-3.5" />
              خروج
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-5 overflow-y-auto min-h-0">
          {storeLoading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse"
                  />
                ))}
              </div>
              <div className="h-96 rounded-xl bg-white border border-slate-200 animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'pos' && (
                <PosTerminal
                  products={visibleProducts}
                  invoices={visibleInvoices}
                  debts={debts}
                  heldCarts={heldCarts}
                  settings={settings}
                  canApplyDiscount={canApplyDiscount}
                  canCreateDebt={canCreateDebt}
                  onHoldCart={handleHoldCart}
                  onDeleteHeldCart={handleDeleteHeldCart}
                  onCompleteSale={handleCompleteSale}
                  onInvoiceIssued={(inv) => setActiveInvoicePreview(inv)}
                />
              )}
              {activeTab === 'inventory' && canViewInventory && (
                <InventoryView
                  products={visibleProducts}
                  movements={movements}
                  settings={settings}
                  canManage={isManager}
                  onCreateProduct={handleCreateProduct}
                  onUpdateProduct={handleUpdateProduct}
                  onAdjustStock={handleAdjustStock}
                  onDeleteProduct={handleDeleteProduct}
                />
              )}
              {activeTab === 'invoices' && canViewInvoices && (
                <InvoicesView
                  invoices={visibleInvoices}
                  settings={settings}
                  canRefund={canRefund}
                  onViewInvoice={(inv) => setActiveInvoicePreview(inv)}
                  onRefundInvoice={handleRefundInvoice}
                />
              )}
              {activeTab === 'debts' && canViewDebts && (
                <DebtsView
                  debts={debts}
                  invoices={visibleInvoices}
                  settings={settings}
                  canCreateManual={isManager}
                  canCollect={canCollectDebt}
                  onPayDebt={handlePayDebt}
                  onCreateManualDebt={handleCreateManualDebt}
                  onViewInvoice={(inv) => setActiveInvoicePreview(inv)}
                />
              )}
              {activeTab === 'reports' && isManager && (
                <ReportsView
                  invoices={invoices}
                  products={products}
                  debts={debts}
                  settings={settings}
                />
              )}
              {activeTab === 'accounts' && isManager && (
                <AccountsView
                  currentUser={currentUser}
                  users={publicUsers}
                  onCreateUser={handleCreateUser}
                  onUpdateUser={handleUpdateUser}
                  onDeleteUser={handleDeleteUser}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Tax Invoice Print & Preview Modal */}
      <TaxInvoiceModal
        invoice={activeInvoicePreview}
        settings={settings}
        onClose={() => setActiveInvoicePreview(null)}
      />

      {/* Store & Tax Settings Modal (Manager only) */}
      {isManager && (
        <SettingsModal
          isOpen={settingsOpen}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSave={handleSaveSettings}
          onResetSystem={handleResetSystem}
        />
      )}
    </div>
  );
}
