import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  CashierPermissions,
  DebtPayment,
  DebtRecord,
  HeldCart,
  InvoiceLineItem,
  InvoiceType,
  PaymentMethod,
  Product,
  ProductUnit,
  StockMovement,
  StoreSettings,
  TaxInvoice,
  UserAccount,
  UserRole,
} from '../types';
import { hashPin, verifyPin } from '../utils/cryptoClient';
import { generateZatcaQrBase64 } from '../utils/zatca';

export interface StaffWithHash extends UserAccount {
  passwordHash: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'متجري',
  branchName: 'الفرع الرئيسي',
  vatNumber: '',
  commercialReg: '',
  address: '',
  phone: '',
  currency: 'د.ع',
  vatRate: 0,
  pricesIncludeVat: false,
  cashierName: 'الكاشير الرئيسي',
  receiptFooter: 'شكراً لتسوقكم معنا',
};

const DEFAULT_MANAGER_PERMISSIONS: CashierPermissions = {
  canApplyDiscount: true,
  canCreateDebt: true,
  canViewInvoices: true,
  canRefund: true,
  canViewInventory: true,
  canViewDebts: true,
  canCollectDebt: true,
};

const DEFAULT_CASHIER_PERMISSIONS: CashierPermissions = {
  canApplyDiscount: true,
  canCreateDebt: true,
  canViewInvoices: true,
  canRefund: false,
  canViewInventory: true,
  canViewDebts: true,
  canCollectDebt: true,
};

const VALID_UNITS: ProductUnit[] = ['حبة', 'كجم', 'كرتون', 'عبوة', 'ربطة', 'لتر'];

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return new Date().toISOString();
}

function normalizePermissions(
  role: UserRole,
  input?: Partial<CashierPermissions>
): CashierPermissions {
  if (role === 'manager') {
    return { ...DEFAULT_MANAGER_PERMISSIONS };
  }
  return {
    canApplyDiscount: input?.canApplyDiscount ?? DEFAULT_CASHIER_PERMISSIONS.canApplyDiscount,
    canCreateDebt: input?.canCreateDebt ?? DEFAULT_CASHIER_PERMISSIONS.canCreateDebt,
    canViewInvoices: input?.canViewInvoices ?? DEFAULT_CASHIER_PERMISSIONS.canViewInvoices,
    canRefund: input?.canRefund ?? DEFAULT_CASHIER_PERMISSIONS.canRefund,
    canViewInventory: input?.canViewInventory ?? DEFAULT_CASHIER_PERMISSIONS.canViewInventory,
    canViewDebts: input?.canViewDebts ?? DEFAULT_CASHIER_PERMISSIONS.canViewDebts,
    canCollectDebt: input?.canCollectDebt ?? DEFAULT_CASHIER_PERMISSIONS.canCollectDebt,
  };
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export async function ensureStoreDoc(storeId: string): Promise<number> {
  const path = `stores/${storeId}`;
  const storeRef = doc(db, 'stores', storeId);
  try {
    const snap = await getDoc(storeRef);
    if (snap.exists()) {
      const data = snap.data();
      return typeof data.invoiceSeq === 'number' ? data.invoiceSeq : 0;
    }
    await setDoc(storeRef, {
      ownerUid: storeId,
      storeName: DEFAULT_STORE_SETTINGS.storeName,
      branchName: DEFAULT_STORE_SETTINGS.branchName,
      vatNumber: '',
      commercialReg: '',
      address: '',
      phone: '',
      currency: DEFAULT_STORE_SETTINGS.currency,
      vatRate: DEFAULT_STORE_SETTINGS.vatRate,
      pricesIncludeVat: DEFAULT_STORE_SETTINGS.pricesIncludeVat,
      cashierName: DEFAULT_STORE_SETTINGS.cashierName,
      receiptFooter: DEFAULT_STORE_SETTINGS.receiptFooter,
      invoiceSeq: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 0;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface StoreListenersCallbacks {
  onSettings: (settings: StoreSettings, invoiceSeq: number) => void;
  onStaff: (staff: StaffWithHash[]) => void;
  onProducts: (products: Product[]) => void;
  onInvoices: (invoices: TaxInvoice[]) => void;
  onDebts: (debts: DebtRecord[]) => void;
  onMovements: (movements: StockMovement[]) => void;
  onHeldCarts: (heldCarts: HeldCart[]) => void;
}

export function subscribeToStoreData(
  storeId: string,
  cb: StoreListenersCallbacks
): () => void {
  const unsubs: Unsubscribe[] = [];

  // 1. Store settings doc
  const storePath = `stores/${storeId}`;
  unsubs.push(
    onSnapshot(
      doc(db, 'stores', storeId),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        cb.onSettings(
          {
            storeName: String(d.storeName ?? DEFAULT_STORE_SETTINGS.storeName),
            branchName: String(d.branchName ?? ''),
            vatNumber: String(d.vatNumber ?? ''),
            commercialReg: String(d.commercialReg ?? ''),
            address: String(d.address ?? ''),
            phone: String(d.phone ?? ''),
            currency: String(d.currency ?? DEFAULT_STORE_SETTINGS.currency),
            vatRate: Number(d.vatRate ?? 0),
            pricesIncludeVat: Boolean(d.pricesIncludeVat),
            cashierName: String(d.cashierName ?? DEFAULT_STORE_SETTINGS.cashierName),
            receiptFooter: String(d.receiptFooter ?? DEFAULT_STORE_SETTINGS.receiptFooter),
          },
          typeof d.invoiceSeq === 'number' ? d.invoiceSeq : 0
        );
      },
      (err) => handleFirestoreError(err, OperationType.GET, storePath)
    )
  );

  // 2. Staff accounts
  const staffPath = `stores/${storeId}/staff`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'stores', storeId, 'staff'), where('ownerUid', '==', storeId)),
      (snap) => {
        const list: StaffWithHash[] = snap.docs
          .map((d) => {
            const raw = d.data();
            const role: UserRole = raw.role === 'manager' ? 'manager' : 'cashier';
            return {
              id: d.id,
              username: String(raw.username ?? ''),
              displayName: String(raw.displayName ?? ''),
              role,
              active: raw.active !== false,
              permissions: normalizePermissions(role, raw.permissions),
              passwordHash: String(raw.passwordHash ?? ''),
              lastLoginAt: typeof raw.lastLoginAt === 'string' ? raw.lastLoginAt : undefined,
              createdAt: toIso(raw.createdAt),
              updatedAt: toIso(raw.updatedAt),
            };
          })
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        cb.onStaff(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, staffPath)
    )
  );

  // 3. Products
  const productsPath = `stores/${storeId}/products`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'stores', storeId, 'products'), where('ownerUid', '==', storeId)),
      (snap) => {
        const list: Product[] = snap.docs
          .map((d) => {
            const raw = d.data();
            const unit = VALID_UNITS.includes(raw.unit) ? (raw.unit as ProductUnit) : 'حبة';
            return {
              id: d.id,
              barcode: String(raw.barcode ?? ''),
              name: String(raw.name ?? ''),
              category: String(raw.category ?? 'أخرى'),
              unit,
              costPrice: Number(raw.costPrice ?? 0),
              price: Number(raw.price ?? 0),
              stock: Number(raw.stock ?? 0),
              minStock: Number(raw.minStock ?? 5),
              taxExempt: Boolean(raw.taxExempt),
              updatedAt: toIso(raw.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        cb.onProducts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, productsPath)
    )
  );

  // 4. Invoices
  const invoicesPath = `stores/${storeId}/invoices`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'stores', storeId, 'invoices'), where('ownerUid', '==', storeId)),
      (snap) => {
        const list: TaxInvoice[] = snap.docs
          .map((d): TaxInvoice => {
            const raw = d.data();
            const invoiceType: InvoiceType = raw.type === 'standard' ? 'standard' : 'simplified';
            const invoiceStatus: TaxInvoice['status'] =
              raw.status === 'refunded' ? 'refunded' : 'completed';
            const cashierRole: UserRole | undefined =
              raw.cashierRole === 'manager' || raw.cashierRole === 'cashier'
                ? raw.cashierRole
                : undefined;
            return {
              id: d.id,
              invoiceNumber: String(raw.invoiceNumber ?? ''),
              type: invoiceType,
              status: invoiceStatus,
              createdAt: toIso(raw.createdAt),
              cashierName: String(raw.cashierName ?? ''),
              cashierId: typeof raw.cashierId === 'string' ? raw.cashierId : undefined,
              cashierRole,
              customerName: typeof raw.customerName === 'string' ? raw.customerName : undefined,
              customerPhone: typeof raw.customerPhone === 'string' ? raw.customerPhone : undefined,
              customerVatNumber:
                typeof raw.customerVatNumber === 'string' ? raw.customerVatNumber : undefined,
              items: Array.isArray(raw.items) ? (raw.items as InvoiceLineItem[]) : [],
              subtotalBeforeTax: Number(raw.subtotalBeforeTax ?? 0),
              discountTotal: Number(raw.discountTotal ?? 0),
              taxableAmount: Number(raw.taxableAmount ?? 0),
              exemptAmount: Number(raw.exemptAmount ?? 0),
              vatRate: Number(raw.vatRate ?? 0),
              vatAmount: Number(raw.vatAmount ?? 0),
              grandTotal: Number(raw.grandTotal ?? 0),
              paymentMethod: (raw.paymentMethod as PaymentMethod) || 'cash',
              cashPaid: Number(raw.cashPaid ?? 0),
              cardPaid: Number(raw.cardPaid ?? 0),
              changeDue: Number(raw.changeDue ?? 0),
              debtDueDate: typeof raw.debtDueDate === 'string' ? raw.debtDueDate : undefined,
              debtPaidAmount:
                typeof raw.debtPaidAmount === 'number' ? raw.debtPaidAmount : undefined,
              debtRemaining:
                typeof raw.debtRemaining === 'number' ? raw.debtRemaining : undefined,
              qrCodeData: String(raw.qrCodeData ?? ''),
              refundedAt: typeof raw.refundedAt === 'string' ? raw.refundedAt : undefined,
              refundReason: typeof raw.refundReason === 'string' ? raw.refundReason : undefined,
              refundedBy: typeof raw.refundedBy === 'string' ? raw.refundedBy : undefined,
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        cb.onInvoices(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, invoicesPath)
    )
  );

  // 5. Debts
  const debtsPath = `stores/${storeId}/debts`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'stores', storeId, 'debts'), where('ownerUid', '==', storeId)),
      (snap) => {
        const list: DebtRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              invoiceId: String(raw.invoiceId ?? ''),
              invoiceNumber: String(raw.invoiceNumber ?? ''),
              customerName: String(raw.customerName ?? ''),
              customerPhone: typeof raw.customerPhone === 'string' ? raw.customerPhone : undefined,
              totalAmount: Number(raw.totalAmount ?? 0),
              paidAmount: Number(raw.paidAmount ?? 0),
              remainingAmount: Number(raw.remainingAmount ?? 0),
              status: (raw.status as DebtRecord['status']) || 'open',
              dueDate: typeof raw.dueDate === 'string' ? raw.dueDate : undefined,
              note: typeof raw.note === 'string' ? raw.note : undefined,
              payments: Array.isArray(raw.payments) ? (raw.payments as DebtPayment[]) : [],
              createdAt: toIso(raw.createdAt),
              updatedAt: toIso(raw.updatedAt),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        cb.onDebts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, debtsPath)
    )
  );

  // 6. Stock Movements
  const movementsPath = `stores/${storeId}/movements`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'stores', storeId, 'movements'), where('ownerUid', '==', storeId)),
      (snap) => {
        const list: StockMovement[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              productId: String(raw.productId ?? ''),
              productName: String(raw.productName ?? ''),
              barcode: String(raw.barcode ?? ''),
              delta: Number(raw.delta ?? 0),
              previousStock: Number(raw.previousStock ?? 0),
              newStock: Number(raw.newStock ?? 0),
              reason: String(raw.reason ?? ''),
              createdAt: toIso(raw.createdAt),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 400);
        cb.onMovements(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, movementsPath)
    )
  );

  // 7. Held Carts
  const heldPath = `stores/${storeId}/heldCarts`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'stores', storeId, 'heldCarts'), where('ownerUid', '==', storeId)),
      (snap) => {
        const list: HeldCart[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              label: String(raw.label ?? ''),
              createdAt: toIso(raw.createdAt),
              items: Array.isArray(raw.items) ? raw.items : [],
              discountAmount: Number(raw.discountAmount ?? 0),
              note: typeof raw.note === 'string' ? raw.note : undefined,
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        cb.onHeldCarts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, heldPath)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

// =====================================================================
// Staff Authentication & Management
// =====================================================================

export async function claimInitialManager(
  storeId: string,
  params: { username: string; displayName: string; password: string },
  existingStaff: StaffWithHash[]
): Promise<UserAccount> {
  if (existingStaff.some((u) => u.role === 'manager')) {
    throw new Error('تم إعداد حساب المدير مسبقاً');
  }

  const username = clampStr(params.username, 32).toLowerCase();
  const displayName = clampStr(params.displayName, 80);
  if (!username || username.length < 2 || !/^[a-zA-Z0-9_.\-]+$/.test(username)) {
    throw new Error('اسم المستخدم يجب أن يتكون من أحرف إنجليزية أو أرقام (حرفين على الأقل)');
  }
  if (!displayName) {
    throw new Error('يرجى إدخال اسم المدير');
  }
  if (params.password.length < 4) {
    throw new Error('كلمة المرور يجب أن تتكون من 4 أحرف أو أرقام على الأقل');
  }

  const passwordHash = await hashPin(params.password);
  const id = `usr-mgr-${Date.now()}`;
  const path = `stores/${storeId}/staff/${id}`;
  const nowIso = new Date().toISOString();

  try {
    await setDoc(doc(db, 'stores', storeId, 'staff', id), {
      ownerUid: storeId,
      username,
      displayName,
      role: 'manager',
      active: true,
      passwordHash,
      permissions: { ...DEFAULT_MANAGER_PERMISSIONS },
      lastLoginAt: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id,
    username,
    displayName,
    role: 'manager',
    active: true,
    permissions: { ...DEFAULT_MANAGER_PERMISSIONS },
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };
}

export async function authenticateStaff(
  storeId: string,
  params: { username: string; password: string; expectedRole?: UserRole },
  staffList: StaffWithHash[]
): Promise<UserAccount> {
  const usernameInput = params.username.trim().toLowerCase();
  if (!usernameInput || !params.password) {
    throw new Error('يرجى إدخال اسم المستخدم وكلمة المرور');
  }

  const target = staffList.find((u) => u.username.toLowerCase() === usernameInput);
  if (!target) {
    throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
  }

  const valid = await verifyPin(params.password, target.passwordHash);
  if (!valid) {
    throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
  }

  if (!target.active) {
    throw new Error('تم تعطيل هذا الحساب من قبل المدير');
  }

  if (params.expectedRole && target.role !== params.expectedRole) {
    throw new Error(
      params.expectedRole === 'manager'
        ? 'هذا الحساب تابع لموظف كاشير وليس حساب مدير'
        : 'هذا الحساب تابع للمدير — يرجى تسجيل الدخول من تبويب المدير'
    );
  }

  const nowIso = new Date().toISOString();
  const path = `stores/${storeId}/staff/${target.id}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'staff', target.id), {
      lastLoginAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    id: target.id,
    username: target.username,
    displayName: target.displayName,
    role: target.role,
    active: target.active,
    permissions: target.permissions,
    createdAt: target.createdAt,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };
}

export async function createStaffAccount(
  storeId: string,
  payload: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    active: boolean;
    permissions: CashierPermissions;
  },
  existingStaff: StaffWithHash[]
): Promise<void> {
  const username = clampStr(payload.username, 32).toLowerCase();
  const displayName = clampStr(payload.displayName, 80);

  if (!username || username.length < 2 || !/^[a-zA-Z0-9_.\-]+$/.test(username)) {
    throw new Error('اسم المستخدم يجب أن يكون بأحرف إنجليزية أو أرقام (2-32 حرفاً)');
  }
  if (!displayName) {
    throw new Error('يرجى إدخال الاسم الكامل للمستخدم');
  }
  if (payload.password.length < 4) {
    throw new Error('كلمة المرور يجب أن لا تقل عن 4 أحرف أو أرقام');
  }
  if (existingStaff.some((u) => u.username.toLowerCase() === username)) {
    throw new Error('اسم المستخدم مسجل مسبقاً لحساب آخر');
  }

  const passwordHash = await hashPin(payload.password);
  const id = `usr-${payload.role === 'manager' ? 'mgr' : 'csh'}-${Date.now()}`;
  const path = `stores/${storeId}/staff/${id}`;

  try {
    await setDoc(doc(db, 'stores', storeId, 'staff', id), {
      ownerUid: storeId,
      username,
      displayName,
      role: payload.role,
      active: payload.active,
      passwordHash,
      permissions: normalizePermissions(payload.role, payload.permissions),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStaffAccount(
  storeId: string,
  staffId: string,
  currentActorId: string,
  payload: {
    displayName?: string;
    password?: string;
    role?: UserRole;
    active?: boolean;
    permissions?: CashierPermissions;
  },
  existingStaff: StaffWithHash[]
): Promise<void> {
  const target = existingStaff.find((u) => u.id === staffId);
  if (!target) {
    throw new Error('الحساب غير موجود');
  }

  const isSelf = currentActorId === target.id;
  const nextDisplayName =
    payload.displayName !== undefined
      ? clampStr(payload.displayName, 80)
      : target.displayName;
  if (!nextDisplayName) {
    throw new Error('الاسم الكامل مطلوب');
  }

  const nextActive = payload.active !== undefined ? payload.active : target.active;
  if (isSelf && !nextActive) {
    throw new Error('لا يمكنك تعطيل حسابك الشخصي أثناء تسجيل الدخول');
  }

  const nextRole: UserRole = payload.role ?? target.role;
  if (isSelf && nextRole !== 'manager') {
    throw new Error('لا يمكنك خفض صلاحية حسابك الشخصي');
  }

  if (target.role === 'manager' && (!nextActive || nextRole !== 'manager')) {
    const hasOtherManager = existingStaff.some(
      (u) => u.id !== target.id && u.role === 'manager' && u.active
    );
    if (!hasOtherManager) {
      throw new Error('يجب وجود حساب مدير نشط واحد على الأقل في النظام');
    }
  }

  const updates: Record<string, unknown> = {
    displayName: nextDisplayName,
    role: nextRole,
    active: nextActive,
    permissions: normalizePermissions(nextRole, payload.permissions ?? target.permissions),
    updatedAt: serverTimestamp(),
  };

  if (payload.password && payload.password.length > 0) {
    if (payload.password.length < 4) {
      throw new Error('كلمة المرور يجب أن لا تقل عن 4 أحرف أو أرقام');
    }
    updates.passwordHash = await hashPin(payload.password);
  }

  const path = `stores/${storeId}/staff/${staffId}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'staff', staffId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStaffAccount(
  storeId: string,
  staffId: string,
  currentActorId: string,
  existingStaff: StaffWithHash[]
): Promise<void> {
  const target = existingStaff.find((u) => u.id === staffId);
  if (!target) {
    throw new Error('الحساب غير موجود');
  }
  if (currentActorId === target.id) {
    throw new Error('لا يمكنك حذف حسابك الشخصي أثناء الجلسة');
  }
  if (target.role === 'manager') {
    const hasOtherManager = existingStaff.some(
      (u) => u.id !== target.id && u.role === 'manager' && u.active
    );
    if (!hasOtherManager) {
      throw new Error('لا يمكن حذف حساب المدير الوحيد في النظام');
    }
  }

  const path = `stores/${storeId}/staff/${staffId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'staff', staffId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =====================================================================
// Products & Inventory
// =====================================================================

export async function createProductDoc(
  storeId: string,
  payload: Omit<Product, 'id' | 'updatedAt'>,
  existingProducts: Product[]
): Promise<void> {
  const name = clampStr(payload.name, 150);
  const barcode = clampStr(payload.barcode, 64);
  if (!name || !barcode) {
    throw new Error('اسم المنتج والباركود حقول مطلوبة');
  }
  if (existingProducts.some((p) => p.barcode === barcode)) {
    throw new Error('رقم الباركود مسجل مسبقاً لمنتج آخر');
  }

  const unit = VALID_UNITS.includes(payload.unit) ? payload.unit : 'حبة';
  const initialStock = Math.max(0, Number(payload.stock ?? 0));
  const id = `prd-${Date.now()}`;
  const path = `stores/${storeId}/products/${id}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId, 'products', id), {
      ownerUid: storeId,
      barcode,
      name,
      category: clampStr(payload.category || 'أخرى', 80) || 'أخرى',
      unit,
      costPrice: Math.max(0, Number(payload.costPrice ?? 0)),
      price: Math.max(0, Number(payload.price ?? 0)),
      stock: initialStock,
      minStock: Math.max(0, Number(payload.minStock ?? 5)),
      taxExempt: Boolean(payload.taxExempt),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (initialStock > 0) {
      const movId = `mov-${Date.now()}`;
      batch.set(doc(db, 'stores', storeId, 'movements', movId), {
        ownerUid: storeId,
        productId: id,
        productName: name,
        barcode,
        delta: initialStock,
        previousStock: 0,
        newStock: initialStock,
        reason: 'رصيد افتتاحي — منتج جديد',
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateProductDoc(
  storeId: string,
  id: string,
  payload: Partial<Product>,
  existingProducts: Product[]
): Promise<void> {
  const prev = existingProducts.find((p) => p.id === id);
  if (!prev) {
    throw new Error('المنتج غير موجود');
  }

  const barcode = clampStr(payload.barcode ?? prev.barcode, 64);
  if (existingProducts.some((p) => p.id !== id && p.barcode === barcode)) {
    throw new Error('رقم الباركود مستخدم بالفعل لمنتج آخر');
  }

  const nextName = payload.name !== undefined ? clampStr(payload.name, 150) : prev.name;
  const nextCategory =
    payload.category !== undefined ? clampStr(payload.category, 80) || 'أخرى' : prev.category;
  const nextUnit = payload.unit && VALID_UNITS.includes(payload.unit) ? payload.unit : prev.unit;
  const nextCostPrice =
    payload.costPrice !== undefined ? Math.max(0, Number(payload.costPrice)) : prev.costPrice;
  const nextPrice = payload.price !== undefined ? Math.max(0, Number(payload.price)) : prev.price;
  const nextStock = payload.stock !== undefined ? Math.max(0, Number(payload.stock)) : prev.stock;
  const nextMinStock =
    payload.minStock !== undefined ? Math.max(0, Number(payload.minStock)) : prev.minStock;
  const nextTaxExempt =
    payload.taxExempt !== undefined ? Boolean(payload.taxExempt) : prev.taxExempt;

  const path = `stores/${storeId}/products/${id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'products', id), {
      name: nextName,
      barcode,
      category: nextCategory,
      unit: nextUnit,
      costPrice: nextCostPrice,
      price: nextPrice,
      stock: nextStock,
      minStock: nextMinStock,
      taxExempt: nextTaxExempt,
      updatedAt: serverTimestamp(),
    });

    if (nextStock !== prev.stock) {
      const movId = `mov-${Date.now()}`;
      batch.set(doc(db, 'stores', storeId, 'movements', movId), {
        ownerUid: storeId,
        productId: id,
        productName: nextName,
        barcode,
        delta: Number((nextStock - prev.stock).toFixed(3)),
        previousStock: prev.stock,
        newStock: nextStock,
        reason: 'تعديل يدوي لبيانات المنتج',
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adjustProductStockDoc(
  storeId: string,
  id: string,
  delta: number,
  reason: string,
  existingProducts: Product[]
): Promise<void> {
  const prev = existingProducts.find((p) => p.id === id);
  if (!prev) {
    throw new Error('المنتج غير موجود');
  }
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('قيمة التعديل غير صالحة');
  }

  const newStock = Math.max(0, Number((prev.stock + delta).toFixed(3)));
  const cleanReason = clampStr(reason || 'تعديل مخزون', 200) || 'تعديل مخزون';
  const path = `stores/${storeId}/products/${id}`;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'products', id), {
      stock: newStock,
      updatedAt: serverTimestamp(),
    });

    const movId = `mov-${Date.now()}`;
    batch.set(doc(db, 'stores', storeId, 'movements', movId), {
      ownerUid: storeId,
      productId: prev.id,
      productName: prev.name,
      barcode: prev.barcode,
      delta: Number((newStock - prev.stock).toFixed(3)),
      previousStock: prev.stock,
      newStock,
      reason: cleanReason,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProductDoc(storeId: string, id: string): Promise<void> {
  const path = `stores/${storeId}/products/${id}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'products', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =====================================================================
// Invoices, Checkout & Refunds
// =====================================================================

export async function completeSaleTransaction(
  storeId: string,
  actor: UserAccount,
  settings: StoreSettings,
  currentInvoiceSeq: number,
  products: Product[],
  body: {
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
  }
): Promise<TaxInvoice> {
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new Error('السلة فارغة — أضف منتجات أولاً');
  }
  if (body.items.length > 100) {
    throw new Error('الحد الأقصى للأصناف في الفاتورة الواحدة هو 100 صنف');
  }

  if (actor.role === 'cashier') {
    const hasLineDisc = body.items.some((i) => Number(i.discountPercent ?? 0) > 0);
    const hasGlobalDisc = Number(body.globalDiscountAmount ?? 0) > 0;
    if ((hasLineDisc || hasGlobalDisc) && !actor.permissions.canApplyDiscount) {
      throw new Error('ليست لديك صلاحية منح خصومات — يتطلب صلاحية المدير');
    }
    if (body.paymentMethod === 'debt' && !actor.permissions.canCreateDebt) {
      throw new Error('ليست لديك صلاحية البيع بالدين — يتطلب صلاحية المدير');
    }
  }

  for (const reqItem of body.items) {
    const product = products.find((p) => p.id === reqItem.productId);
    if (!product) {
      throw new Error('أحد المنتجات غير موجود في قاعدة البيانات');
    }
    const qty = Number(reqItem.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(`الكمية غير صالحة للمنتج: ${product.name}`);
    }
    if (product.stock < qty) {
      throw new Error(`المخزون غير كافٍ للمنتج "${product.name}" (المتوفر: ${product.stock})`);
    }
  }

  const vatRate = settings.vatRate;
  const pricesIncludeVat = settings.pricesIncludeVat;
  const lineItems: InvoiceLineItem[] = [];
  let rawGrossTotal = 0;
  let lineDiscountSum = 0;

  for (const reqItem of body.items) {
    const product = products.find((p) => p.id === reqItem.productId)!;
    const qty = Number(reqItem.quantity);
    const discPct = Math.min(100, Math.max(0, Number(reqItem.discountPercent ?? 0)));
    const grossLine = product.price * qty;
    const lineDiscount = Number(((grossLine * discPct) / 100).toFixed(2));
    const afterLineDiscount = Math.max(0, grossLine - lineDiscount);

    rawGrossTotal += afterLineDiscount;
    lineDiscountSum += lineDiscount;

    lineItems.push({
      productId: product.id,
      barcode: product.barcode,
      name: product.name,
      unit: product.unit,
      quantity: qty,
      unitPrice: product.price,
      costPrice: product.costPrice,
      discountAmount: lineDiscount,
      taxExempt: product.taxExempt,
      netAmount: afterLineDiscount,
      taxAmount: 0,
      totalAmount: afterLineDiscount,
    });
  }

  const globalDiscount = Math.min(
    rawGrossTotal,
    Math.max(0, Number(body.globalDiscountAmount ?? 0))
  );

  let subtotalBeforeTax = 0;
  let taxableAmount = 0;
  let exemptAmount = 0;
  let vatAmount = 0;
  let grandTotal = 0;

  for (const item of lineItems) {
    const share = rawGrossTotal > 0 ? item.totalAmount / rawGrossTotal : 0;
    const extraDiscount = Number((globalDiscount * share).toFixed(2));
    const discountedBase = Math.max(0, item.totalAmount - extraDiscount);
    item.discountAmount = Number((item.discountAmount + extraDiscount).toFixed(2));

    if (item.taxExempt || vatRate === 0) {
      item.netAmount = Number(discountedBase.toFixed(2));
      item.taxAmount = 0;
      item.totalAmount = item.netAmount;
      exemptAmount += item.netAmount;
      subtotalBeforeTax += item.netAmount;
      grandTotal += item.totalAmount;
    } else if (pricesIncludeVat) {
      const totalLine = Number(discountedBase.toFixed(2));
      const netLine = Number((totalLine / (1 + vatRate / 100)).toFixed(2));
      const taxLine = Number((totalLine - netLine).toFixed(2));
      item.netAmount = netLine;
      item.taxAmount = taxLine;
      item.totalAmount = totalLine;
      taxableAmount += netLine;
      subtotalBeforeTax += netLine;
      vatAmount += taxLine;
      grandTotal += totalLine;
    } else {
      const netLine = Number(discountedBase.toFixed(2));
      const taxLine = Number(((netLine * vatRate) / 100).toFixed(2));
      const totalLine = Number((netLine + taxLine).toFixed(2));
      item.netAmount = netLine;
      item.taxAmount = taxLine;
      item.totalAmount = totalLine;
      taxableAmount += netLine;
      subtotalBeforeTax += netLine;
      vatAmount += taxLine;
      grandTotal += totalLine;
    }
  }

  subtotalBeforeTax = Number(subtotalBeforeTax.toFixed(2));
  taxableAmount = Number(taxableAmount.toFixed(2));
  exemptAmount = Number(exemptAmount.toFixed(2));
  vatAmount = Number(vatAmount.toFixed(2));
  grandTotal = Number(grandTotal.toFixed(2));
  const discountTotal = Number((lineDiscountSum + globalDiscount).toFixed(2));

  const paymentMethod: PaymentMethod = body.paymentMethod || 'cash';
  const isDebt = paymentMethod === 'debt';
  const customerNameClean = clampStr(body.customerName, 120);

  if (isDebt && !customerNameClean) {
    throw new Error('يرجى إدخال اسم العميل لتسجيل فاتورة الدين');
  }

  const cashPaid =
    paymentMethod === 'card'
      ? 0
      : Math.max(0, Number(body.cashPaid ?? (isDebt ? 0 : grandTotal)));
  const cardPaid =
    paymentMethod === 'cash' || isDebt
      ? 0
      : Math.max(0, Number(body.cardPaid ?? (paymentMethod === 'card' ? grandTotal : 0)));
  const totalPaid = Number((cashPaid + cardPaid).toFixed(2));

  if (!isDebt && totalPaid + 0.01 < grandTotal) {
    throw new Error('المبلغ المدفوع أقل من إجمالي الفاتورة');
  }
  if (isDebt && totalPaid > grandTotal + 0.01) {
    throw new Error('الدفعة المقدمة لا يمكن أن تتجاوز إجمالي فاتورة الدين');
  }

  const changeDue =
    paymentMethod === 'card' || isDebt
      ? 0
      : Math.max(0, Number((totalPaid - grandTotal).toFixed(2)));
  const debtPaidAmount = isDebt ? totalPaid : undefined;
  const debtRemaining = isDebt
    ? Math.max(0, Number((grandTotal - totalPaid).toFixed(2)))
    : undefined;

  const now = new Date();
  const isoNow = now.toISOString();
  const nextSeq = currentInvoiceSeq + 1;
  const invoiceNumber = `INV-${now.getFullYear()}-${String(nextSeq).padStart(4, '0')}`;
  const invoiceId = `inv-${Date.now()}`;
  const qrCodeData = generateZatcaQrBase64({
    sellerName: settings.storeName,
    vatNumber: settings.vatNumber || settings.commercialReg,
    timestamp: isoNow,
    totalWithVat: grandTotal,
    vatTotal: vatAmount,
  }).slice(0, 1024);

  const invoicePayload = stripUndefined({
    ownerUid: storeId,
    invoiceNumber,
    type: body.type === 'standard' ? 'standard' : 'simplified',
    status: 'completed',
    cashierName: clampStr(actor.displayName, 80) || 'كاشير',
    cashierId: clampStr(actor.id, 128),
    cashierRole: actor.role,
    customerName: customerNameClean || undefined,
    customerPhone: clampStr(body.customerPhone, 40) || undefined,
    customerVatNumber: clampStr(body.customerVatNumber, 40) || undefined,
    items: lineItems,
    subtotalBeforeTax,
    discountTotal,
    taxableAmount,
    exemptAmount,
    vatRate,
    vatAmount,
    grandTotal,
    paymentMethod,
    cashPaid,
    cardPaid,
    changeDue,
    debtDueDate: isDebt ? clampStr(body.debtDueDate, 32) || undefined : undefined,
    debtPaidAmount,
    debtRemaining,
    qrCodeData,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const path = `stores/${storeId}/invoices/${invoiceId}`;
  try {
    const batch = writeBatch(db);

    batch.update(doc(db, 'stores', storeId), {
      invoiceSeq: nextSeq,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'stores', storeId, 'invoices', invoiceId), invoicePayload);

    lineItems.forEach((item, idx) => {
      const prevProd = products.find((p) => p.id === item.productId);
      if (prevProd) {
        const newStock = Math.max(0, Number((prevProd.stock - item.quantity).toFixed(3)));
        batch.update(doc(db, 'stores', storeId, 'products', prevProd.id), {
          stock: newStock,
          updatedAt: serverTimestamp(),
        });

        const movId = `mov-${Date.now()}-${idx}`;
        batch.set(doc(db, 'stores', storeId, 'movements', movId), {
          ownerUid: storeId,
          productId: prevProd.id,
          productName: prevProd.name,
          barcode: prevProd.barcode,
          delta: -item.quantity,
          previousStock: prevProd.stock,
          newStock,
          reason: clampStr(
            `${isDebt ? 'بيع دين' : 'بيع'} (${actor.displayName}) — فاتورة ${invoiceNumber}`,
            200
          ),
          createdAt: serverTimestamp(),
        });
      }
    });

    if (isDebt) {
      const debtId = `debt-${Date.now()}`;
      const remainingAmt = debtRemaining ?? grandTotal;
      const debtPayload = stripUndefined({
        ownerUid: storeId,
        invoiceId,
        invoiceNumber,
        customerName: customerNameClean,
        customerPhone: clampStr(body.customerPhone, 40) || undefined,
        totalAmount: grandTotal,
        paidAmount: totalPaid,
        remainingAmount: remainingAmt,
        status: remainingAmt <= 0 ? 'paid' : totalPaid > 0 ? 'partial' : 'open',
        dueDate: clampStr(body.debtDueDate, 32) || undefined,
        note: clampStr(body.debtNote, 300) || undefined,
        payments:
          totalPaid > 0
            ? [
                {
                  id: `dpay-${Date.now()}`,
                  amount: totalPaid,
                  method: 'cash',
                  note: 'دفعة مقدمة عند الإصدار',
                  receivedBy: clampStr(actor.displayName, 80),
                  createdAt: isoNow,
                },
              ]
            : [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'stores', storeId, 'debts', debtId), debtPayload);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    id: invoiceId,
    invoiceNumber,
    type: body.type === 'standard' ? 'standard' : 'simplified',
    status: 'completed',
    createdAt: isoNow,
    cashierName: actor.displayName,
    cashierId: actor.id,
    cashierRole: actor.role,
    customerName: customerNameClean || undefined,
    customerPhone: clampStr(body.customerPhone, 40) || undefined,
    customerVatNumber: clampStr(body.customerVatNumber, 40) || undefined,
    items: lineItems,
    subtotalBeforeTax,
    discountTotal,
    taxableAmount,
    exemptAmount,
    vatRate,
    vatAmount,
    grandTotal,
    paymentMethod,
    cashPaid,
    cardPaid,
    changeDue,
    debtDueDate: isDebt ? clampStr(body.debtDueDate, 32) || undefined : undefined,
    debtPaidAmount,
    debtRemaining,
    qrCodeData,
  };
}

export async function refundInvoiceTransaction(
  storeId: string,
  actor: UserAccount,
  invoiceId: string,
  reason: string,
  invoices: TaxInvoice[],
  products: Product[],
  debts: DebtRecord[]
): Promise<void> {
  if (actor.role !== 'manager' && !actor.permissions.canRefund) {
    throw new Error('استرجاع الفواتير متاح للمدير أو من لديه صلاحية المرتجع');
  }

  const inv = invoices.find((i) => i.id === invoiceId);
  if (!inv) {
    throw new Error('الفاتورة غير موجودة');
  }
  if (inv.status === 'refunded') {
    throw new Error('تم استرجاع هذه الفاتورة مسبقاً');
  }

  const nowIso = new Date().toISOString();
  const cleanReason = clampStr(reason || 'مرتجع عميل', 200) || 'مرتجع عميل';
  const path = `stores/${storeId}/invoices/${invoiceId}`;

  try {
    const batch = writeBatch(db);

    batch.update(doc(db, 'stores', storeId, 'invoices', invoiceId), {
      status: 'refunded',
      refundedAt: nowIso,
      refundReason: cleanReason,
      refundedBy: clampStr(actor.displayName, 80),
      updatedAt: serverTimestamp(),
    });

    inv.items.forEach((item, idx) => {
      const prevProd = products.find((p) => p.id === item.productId);
      if (prevProd) {
        const newStock = Number((prevProd.stock + item.quantity).toFixed(3));
        batch.update(doc(db, 'stores', storeId, 'products', prevProd.id), {
          stock: newStock,
          updatedAt: serverTimestamp(),
        });

        const movId = `mov-${Date.now()}-${idx}`;
        batch.set(doc(db, 'stores', storeId, 'movements', movId), {
          ownerUid: storeId,
          productId: prevProd.id,
          productName: prevProd.name,
          barcode: prevProd.barcode,
          delta: item.quantity,
          previousStock: prevProd.stock,
          newStock,
          reason: clampStr(`مرتجع (${actor.displayName}) — فاتورة ${inv.invoiceNumber}`, 200),
          createdAt: serverTimestamp(),
        });
      }
    });

    const linkedDebt = debts.find(
      (d) => d.invoiceId === inv.id && d.status !== 'paid' && d.status !== 'cancelled'
    );
    if (linkedDebt) {
      batch.update(doc(db, 'stores', storeId, 'debts', linkedDebt.id), {
        status: 'cancelled',
        remainingAmount: 0,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =====================================================================
// Debts
// =====================================================================

export async function payDebtTransaction(
  storeId: string,
  actor: UserAccount,
  debtId: string,
  payload: { amount: number; method: 'cash' | 'card'; note?: string },
  debts: DebtRecord[],
  invoices: TaxInvoice[]
): Promise<void> {
  if (actor.role !== 'manager' && !actor.permissions.canCollectDebt) {
    throw new Error('ليست لديك صلاحية تحصيل الديون');
  }

  const debt = debts.find((d) => d.id === debtId);
  if (!debt) {
    throw new Error('سجل الدين غير موجود');
  }
  if (debt.status === 'paid' || debt.status === 'cancelled') {
    throw new Error('هذا الدين مغلق مسبقاً');
  }

  const amount = Number(payload.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('يرجى إدخال مبلغ تسديد صالح أكبر من صفر');
  }
  if (amount > debt.remainingAmount + 0.01) {
    throw new Error('مبلغ التسديد يتجاوز المتبقي من الدين');
  }

  const nowIso = new Date().toISOString();
  const actualPay = Math.min(debt.remainingAmount, Number(amount.toFixed(2)));
  const newPaid = Number((debt.paidAmount + actualPay).toFixed(2));
  const newRemaining = Math.max(0, Number((debt.totalAmount - newPaid).toFixed(2)));
  const nextStatus = newRemaining <= 0 ? 'paid' : 'partial';

  const payment: DebtPayment = stripUndefined({
    id: `dpay-${Date.now()}`,
    amount: actualPay,
    method: payload.method === 'card' ? 'card' : 'cash',
    note: clampStr(payload.note, 200) || undefined,
    receivedBy: clampStr(actor.displayName, 80),
    createdAt: nowIso,
  }) as unknown as DebtPayment;

  const path = `stores/${storeId}/debts/${debtId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'debts', debtId), {
      paidAmount: newPaid,
      remainingAmount: newRemaining,
      status: nextStatus,
      payments: [payment, ...debt.payments].slice(0, 100),
      updatedAt: serverTimestamp(),
    });

    const linkedInv = debt.invoiceId
      ? invoices.find((inv) => inv.id === debt.invoiceId && inv.status === 'completed')
      : undefined;
    if (linkedInv) {
      batch.update(doc(db, 'stores', storeId, 'invoices', linkedInv.id), {
        debtPaidAmount: newPaid,
        debtRemaining: newRemaining,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createManualDebtDoc(
  storeId: string,
  payload: {
    customerName: string;
    customerPhone?: string;
    totalAmount: number;
    dueDate?: string;
    note?: string;
  }
): Promise<void> {
  const customerName = clampStr(payload.customerName, 120);
  const totalAmount = Number(payload.totalAmount ?? 0);
  if (!customerName || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new Error('اسم العميل ومبلغ الدين حقول مطلوبة');
  }

  const id = `debt-${Date.now()}`;
  const manualRef = `DEBT-${Date.now().toString().slice(-5)}`;
  const path = `stores/${storeId}/debts/${id}`;

  const docData = stripUndefined({
    ownerUid: storeId,
    invoiceId: '',
    invoiceNumber: manualRef,
    customerName,
    customerPhone: clampStr(payload.customerPhone, 40) || undefined,
    totalAmount: Number(totalAmount.toFixed(2)),
    paidAmount: 0,
    remainingAmount: Number(totalAmount.toFixed(2)),
    status: 'open',
    dueDate: clampStr(payload.dueDate, 32) || undefined,
    note: clampStr(payload.note, 300) || undefined,
    payments: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'stores', storeId, 'debts', id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// =====================================================================
// Settings, Held Carts & System Reset
// =====================================================================

export async function saveStoreSettingsDoc(
  storeId: string,
  next: StoreSettings
): Promise<void> {
  const path = `stores/${storeId}`;
  try {
    await updateDoc(doc(db, 'stores', storeId), {
      storeName: clampStr(next.storeName, 100) || 'متجري',
      branchName: clampStr(next.branchName, 100),
      vatNumber: clampStr(next.vatNumber, 40),
      commercialReg: clampStr(next.commercialReg, 40),
      address: clampStr(next.address, 200),
      phone: clampStr(next.phone, 40),
      currency: clampStr(next.currency, 16) || 'د.ع',
      vatRate: Math.max(0, Math.min(50, Number(next.vatRate) || 0)),
      pricesIncludeVat: Boolean(next.pricesIncludeVat),
      cashierName: clampStr(next.cashierName, 80),
      receiptFooter: clampStr(next.receiptFooter, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveHeldCartDoc(
  storeId: string,
  held: HeldCart
): Promise<void> {
  const path = `stores/${storeId}/heldCarts/${held.id}`;
  const docData = stripUndefined({
    ownerUid: storeId,
    label: clampStr(held.label, 100) || 'فاتورة معلقة',
    items: held.items.slice(0, 100),
    discountAmount: Math.max(0, Number(held.discountAmount) || 0),
    note: clampStr(held.note, 200) || undefined,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'stores', storeId, 'heldCarts', held.id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteHeldCartDoc(
  storeId: string,
  cartId: string
): Promise<void> {
  const path = `stores/${storeId}/heldCarts/${cartId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'heldCarts', cartId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function deleteCollectionDocs(storeId: string, subcollection: string): Promise<void> {
  const q = query(
    collection(db, 'stores', storeId, subcollection),
    where('ownerUid', '==', storeId)
  );
  const snap = await getDocs(q);
  const chunks: typeof snap.docs[] = [];
  for (let i = 0; i < snap.docs.length; i += 400) {
    chunks.push(snap.docs.slice(i, i + 400));
  }
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    chunk.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

export async function resetStoreSystem(
  storeId: string,
  scope: 'transactions' | 'all'
): Promise<void> {
  const path = `stores/${storeId}`;
  try {
    await Promise.all([
      deleteCollectionDocs(storeId, 'invoices'),
      deleteCollectionDocs(storeId, 'debts'),
      deleteCollectionDocs(storeId, 'movements'),
      deleteCollectionDocs(storeId, 'heldCarts'),
    ]);

    if (scope === 'all') {
      await deleteCollectionDocs(storeId, 'products');
      await updateDoc(doc(db, 'stores', storeId), {
        storeName: DEFAULT_STORE_SETTINGS.storeName,
        branchName: DEFAULT_STORE_SETTINGS.branchName,
        vatNumber: '',
        commercialReg: '',
        address: '',
        phone: '',
        currency: DEFAULT_STORE_SETTINGS.currency,
        vatRate: DEFAULT_STORE_SETTINGS.vatRate,
        pricesIncludeVat: DEFAULT_STORE_SETTINGS.pricesIncludeVat,
        cashierName: DEFAULT_STORE_SETTINGS.cashierName,
        receiptFooter: DEFAULT_STORE_SETTINGS.receiptFooter,
        invoiceSeq: 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'stores', storeId), {
        invoiceSeq: 0,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
