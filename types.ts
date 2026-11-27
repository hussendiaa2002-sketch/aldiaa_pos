export type ProductUnit = 'حبة' | 'كجم' | 'كرتون' | 'عبوة' | 'ربطة' | 'لتر';

export type PaymentMethod = 'cash' | 'card' | 'split' | 'debt';

export type InvoiceType = 'simplified' | 'standard';

export type InvoiceStatus = 'completed' | 'refunded';

export type WorkspaceTab = 'pos' | 'inventory' | 'invoices' | 'debts' | 'reports' | 'accounts';

export type UserRole = 'manager' | 'cashier';

export interface CashierPermissions {
  canApplyDiscount: boolean;
  canCreateDebt: boolean;
  canViewInvoices: boolean;
  canRefund: boolean;
  canViewInventory: boolean;
  canViewDebts: boolean;
  canCollectDebt: boolean;
}

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  permissions: CashierPermissions;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface AuthStatusResponse {
  managerClaimed: boolean;
  envPasscodeActive: boolean;
  storeName: string;
}

export interface Product {
  id: string;
  barcode: string;
  name: string;
  category: string;
  unit: ProductUnit;
  costPrice: number;
  price: number;
  stock: number;
  minStock: number;
  taxExempt: boolean;
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  barcode: string;
  name: string;
  unit: ProductUnit;
  unitPrice: number;
  costPrice: number;
  quantity: number;
  discountPercent: number;
  taxExempt: boolean;
}

export interface HeldCart {
  id: string;
  label: string;
  createdAt: string;
  items: CartItem[];
  discountAmount: number;
  note?: string;
}

export interface InvoiceLineItem {
  productId: string;
  barcode: string;
  name: string;
  unit: ProductUnit;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  discountAmount: number;
  taxExempt: boolean;
  netAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export interface TaxInvoice {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
  status: InvoiceStatus;
  createdAt: string;
  cashierName: string;
  cashierId?: string;
  cashierRole?: UserRole;
  customerName?: string;
  customerPhone?: string;
  customerVatNumber?: string;
  items: InvoiceLineItem[];
  subtotalBeforeTax: number;
  discountTotal: number;
  taxableAmount: number;
  exemptAmount: number;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  cashPaid: number;
  cardPaid: number;
  changeDue: number;
  debtDueDate?: string;
  debtPaidAmount?: number;
  debtRemaining?: number;
  qrCodeData: string;
  refundedAt?: string;
  refundReason?: string;
  refundedBy?: string;
}

export interface DebtPayment {
  id: string;
  amount: number;
  method: 'cash' | 'card';
  note?: string;
  receivedBy?: string;
  createdAt: string;
}

export type DebtStatus = 'open' | 'partial' | 'paid' | 'cancelled';

export interface DebtRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: DebtStatus;
  dueDate?: string;
  note?: string;
  payments: DebtPayment[];
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  barcode: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  createdAt: string;
}

export interface StoreSettings {
  storeName: string;
  branchName: string;
  vatNumber: string;
  commercialReg: string;
  address: string;
  phone: string;
  currency: string;
  vatRate: number;
  pricesIncludeVat: boolean;
  cashierName: string;
  receiptFooter: string;
}

export interface PosBootstrapData {
  products: Product[];
  invoices: TaxInvoice[];
  debts: DebtRecord[];
  movements: StockMovement[];
  settings: StoreSettings;
  users?: UserAccount[];
}
