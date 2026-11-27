import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  CashierPermissions,
  DebtRecord,
  InvoiceLineItem,
  InvoiceType,
  PaymentMethod,
  PosBootstrapData,
  Product,
  ProductUnit,
  StockMovement,
  StoreSettings,
  TaxInvoice,
  UserAccount,
  UserRole,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'pos-db.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ENV_ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12-hour shift

interface StoredUser extends UserAccount {
  passwordHash: string;
  tokenVersion: number;
}

interface PosDatabase extends PosBootstrapData {
  users: StoredUser[];
}

interface SessionPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
}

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

function normalizePermissions(
  role: UserRole,
  input?: Partial<CashierPermissions>
): CashierPermissions {
  if (role === 'manager') {
    return { ...DEFAULT_MANAGER_PERMISSIONS };
  }
  return {
    canApplyDiscount:
      input?.canApplyDiscount ?? DEFAULT_CASHIER_PERMISSIONS.canApplyDiscount,
    canCreateDebt:
      input?.canCreateDebt ?? DEFAULT_CASHIER_PERMISSIONS.canCreateDebt,
    canViewInvoices:
      input?.canViewInvoices ?? DEFAULT_CASHIER_PERMISSIONS.canViewInvoices,
    canRefund: input?.canRefund ?? DEFAULT_CASHIER_PERMISSIONS.canRefund,
    canViewInventory:
      input?.canViewInventory ?? DEFAULT_CASHIER_PERMISSIONS.canViewInventory,
    canViewDebts:
      input?.canViewDebts ?? DEFAULT_CASHIER_PERMISSIONS.canViewDebts,
    canCollectDebt:
      input?.canCollectDebt ?? DEFAULT_CASHIER_PERMISSIONS.canCollectDebt,
  };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyConstantTimeString(input: string, secret: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (
      !parsed ||
      typeof parsed.sub !== 'string' ||
      (parsed.role !== 'manager' && parsed.role !== 'cashier') ||
      typeof parsed.tokenVersion !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeUser(user: StoredUser): UserAccount {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    active: user.active,
    permissions: normalizePermissions(user.role, user.permissions),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function sanitizeProductsForRole(products: Product[], role: UserRole): Product[] {
  if (role === 'manager') return products;
  return products.map((p) => ({
    ...p,
    costPrice: 0,
  }));
}

function sanitizeInvoiceForRole(invoice: TaxInvoice, role: UserRole): TaxInvoice {
  if (role === 'manager') return invoice;
  return {
    ...invoice,
    items: invoice.items.map((item) => ({
      ...item,
      costPrice: 0,
    })),
  };
}

function buildVirtualEnvManager(): StoredUser {
  const now = new Date().toISOString();
  return {
    id: 'env-manager',
    username: 'admin',
    displayName: 'المدير العام',
    role: 'manager',
    active: true,
    permissions: { ...DEFAULT_MANAGER_PERMISSIONS },
    createdAt: now,
    updatedAt: now,
    passwordHash: '',
    tokenVersion: 1,
  };
}

function encodeTlvFieldNode(tag: number, value: string): Buffer {
  const valueBuf = Buffer.from(value, 'utf8');
  const len = Math.min(valueBuf.length, 255);
  const header = Buffer.from([tag, len]);
  return Buffer.concat([header, valueBuf.subarray(0, len)]);
}

function generateZatcaQrNode(params: {
  sellerName: string;
  vatNumber: string;
  timestamp: string;
  totalWithVat: number;
  vatTotal: number;
}): string {
  const payload = Buffer.concat([
    encodeTlvFieldNode(1, params.sellerName),
    encodeTlvFieldNode(2, params.vatNumber),
    encodeTlvFieldNode(3, params.timestamp),
    encodeTlvFieldNode(4, params.totalWithVat.toFixed(2)),
    encodeTlvFieldNode(5, params.vatTotal.toFixed(2)),
  ]);
  return payload.toString('base64');
}

function createSeedData(existingUsers: StoredUser[] = []): PosDatabase {
  const settings: StoreSettings = {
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

  return {
    products: [],
    invoices: [],
    debts: [],
    movements: [],
    settings,
    users: existingUsers,
  };
}

function loadDatabase(): PosDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seed = createSeedData();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PosDatabase>;
    return {
      products: Array.isArray(parsed.products) ? parsed.products : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      settings: parsed.settings ?? createSeedData().settings,
      users: Array.isArray(parsed.users) ? parsed.users : [],
    };
  } catch {
    const seed = createSeedData();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
}

function saveDatabase(data: PosDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tempPath = DB_FILE + '.tmp';
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_FILE);
}

function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة' });
    return;
  }

  const payload = verifySessionToken(match[1].trim());
  if (!payload) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة — يرجى تسجيل الدخول مجدداً' });
    return;
  }

  const db = loadDatabase();
  if (payload.sub === 'env-manager' && ENV_ADMIN_PASSCODE) {
    req.authUser = buildVirtualEnvManager();
    next();
    return;
  }

  const user = db.users.find((u) => u.id === payload.sub);
  if (!user || !user.active || user.tokenVersion !== payload.tokenVersion) {
    res.status(401).json({ error: 'تم إنهاء الجلسة أو تعطيل الحساب — يرجى تسجيل الدخول' });
    return;
  }

  req.authUser = {
    ...user,
    permissions: normalizePermissions(user.role, user.permissions),
  };
  next();
}

function requireManager(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser || req.authUser.role !== 'manager') {
    res.status(403).json({ error: 'هذا الإجراء متاح لحساب المدير المتحكم فقط' });
    return;
  }
  next();
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// Public auth status endpoint (returns no sensitive user data)
app.get('/api/auth/status', (_req, res) => {
  const db = loadDatabase();
  const managerClaimed = db.users.some((u) => u.role === 'manager' && u.active);
  res.json({
    managerClaimed,
    envPasscodeActive: Boolean(ENV_ADMIN_PASSCODE),
    storeName: db.settings.storeName,
  });
});

// One-time first-run manager claim endpoint (locked once a manager exists or ADMIN_PASSCODE is configured)
app.post('/api/auth/setup-manager', (req, res) => {
  if (ENV_ADMIN_PASSCODE) {
    res.status(403).json({
      error: 'تم تعيين رمز المدير عبر متغيرات البيئة في الخادم — استخدم تسجيل الدخول مباشرة',
    });
    return;
  }

  const db = loadDatabase();
  if (db.users.some((u) => u.role === 'manager')) {
    res.status(403).json({ error: 'تم إعداد حساب المدير مسبقاً' });
    return;
  }

  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const displayName = String(req.body?.displayName ?? '').trim();
  const password = String(req.body?.password ?? '');

  if (!username || username.length < 2 || username.length > 32) {
    res.status(400).json({ error: 'اسم المستخدم يجب أن يكون بين 2 و 32 حرفاً' });
    return;
  }
  if (!displayName) {
    res.status(400).json({ error: 'يرجى إدخال اسم المدير' });
    return;
  }
  if (password.length < 4) {
    res.status(400).json({ error: 'كلمة المرور يجب أن تتكون من 4 أحرف أو أرقام على الأقل' });
    return;
  }

  const now = new Date().toISOString();
  const manager: StoredUser = {
    id: `usr-mgr-${Date.now()}`,
    username,
    displayName,
    role: 'manager',
    active: true,
    permissions: { ...DEFAULT_MANAGER_PERMISSIONS },
    passwordHash: hashPassword(password),
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };

  db.users.push(manager);
  saveDatabase(db);

  const token = signSessionToken({
    sub: manager.id,
    role: manager.role,
    tokenVersion: manager.tokenVersion,
    exp: Date.now() + SESSION_TTL_MS,
  });

  res.status(201).json({
    token,
    user: sanitizeUser(manager),
  });
});

// Login endpoint for Manager & Cashier
app.post('/api/auth/login', (req, res) => {
  const usernameInput = String(req.body?.username ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const expectedRole = req.body?.expectedRole as UserRole | undefined;

  if (!usernameInput || !password) {
    res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
    return;
  }

  const db = loadDatabase();

  // Server environment passcode override for manager login
  if (ENV_ADMIN_PASSCODE) {
    const dbManager = db.users.find(
      (u) => u.role === 'manager' && u.username.toLowerCase() === usernameInput
    );
    const isAdminAlias =
      usernameInput === 'admin' ||
      usernameInput === 'hussein' ||
      Boolean(dbManager);
    if (
      isAdminAlias &&
      expectedRole !== 'cashier' &&
      verifyConstantTimeString(password, ENV_ADMIN_PASSCODE)
    ) {
      if (dbManager) {
        if (!dbManager.active) {
          res.status(403).json({ error: 'هذا الحساب معطل حالياً' });
          return;
        }
        const now = new Date().toISOString();
        dbManager.lastLoginAt = now;
        saveDatabase(db);
        const token = signSessionToken({
          sub: dbManager.id,
          role: 'manager',
          tokenVersion: dbManager.tokenVersion,
          exp: Date.now() + SESSION_TTL_MS,
        });
        res.json({ token, user: sanitizeUser(dbManager) });
        return;
      }

      const virtualManager = buildVirtualEnvManager();
      const token = signSessionToken({
        sub: virtualManager.id,
        role: 'manager',
        tokenVersion: virtualManager.tokenVersion,
        exp: Date.now() + SESSION_TTL_MS,
      });
      res.json({ token, user: sanitizeUser(virtualManager) });
      return;
    }
  }

  const user = db.users.find((u) => u.username.toLowerCase() === usernameInput);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    return;
  }

  if (!user.active) {
    res.status(403).json({ error: 'تم تعطيل هذا الحساب من قبل المدير' });
    return;
  }

  if (expectedRole && user.role !== expectedRole) {
    res.status(403).json({
      error:
        expectedRole === 'manager'
          ? 'هذا الحساب تابع لموظف كاشير وليس حساب مدير'
          : 'هذا الحساب تابع للمدير — يرجى تسجيل الدخول من تبويب المدير',
    });
    return;
  }

  user.lastLoginAt = new Date().toISOString();
  saveDatabase(db);

  const token = signSessionToken({
    sub: user.id,
    role: user.role,
    tokenVersion: user.tokenVersion,
    exp: Date.now() + SESSION_TTL_MS,
  });

  res.json({
    token,
    user: sanitizeUser(user),
  });
});

// Current authenticated user
app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: sanitizeUser(req.authUser!) });
});

// Logout (invalidates token version for DB users)
app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (authUser.id !== 'env-manager') {
    const db = loadDatabase();
    const idx = db.users.findIndex((u) => u.id === authUser.id);
    if (idx !== -1) {
      db.users[idx].tokenVersion += 1;
      saveDatabase(db);
    }
  }
  res.json({ success: true });
});

// Bootstrap endpoint (role-filtered)
app.get('/api/bootstrap', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  const user = req.authUser!;

  if (user.role === 'manager') {
    res.json({
      products: db.products,
      invoices: db.invoices,
      debts: db.debts,
      movements: db.movements,
      settings: db.settings,
      users: db.users.map(sanitizeUser),
    });
    return;
  }

  res.json({
    products: sanitizeProductsForRole(db.products, 'cashier'),
    invoices: user.permissions.canViewInvoices
      ? db.invoices.map((inv) => sanitizeInvoiceForRole(inv, 'cashier'))
      : [],
    debts: user.permissions.canViewDebts ? db.debts : [],
    movements: [],
    settings: db.settings,
    users: [],
  });
});

// User Accounts Management (Manager only)
app.get('/api/users', requireAuth, requireManager, (_req, res) => {
  const db = loadDatabase();
  res.json({ users: db.users.map(sanitizeUser) });
});

app.post('/api/users', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const displayName = String(req.body?.displayName ?? '').trim();
  const password = String(req.body?.password ?? '');
  const role: UserRole = req.body?.role === 'manager' ? 'manager' : 'cashier';
  const permissions = normalizePermissions(role, req.body?.permissions);

  if (!username || username.length < 2 || username.length > 32) {
    res.status(400).json({ error: 'اسم المستخدم يجب أن يكون بين 2 و 32 حرفاً' });
    return;
  }
  if (!displayName) {
    res.status(400).json({ error: 'يرجى إدخال الاسم الكامل للمستخدم' });
    return;
  }
  if (password.length < 4) {
    res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 4 أحرف أو أرقام' });
    return;
  }
  if (db.users.some((u) => u.username.toLowerCase() === username)) {
    res.status(409).json({ error: 'اسم المستخدم مسجل مسبقاً لحساب آخر' });
    return;
  }

  const now = new Date().toISOString();
  const created: StoredUser = {
    id: `usr-${role === 'manager' ? 'mgr' : 'csh'}-${Date.now()}`,
    username,
    displayName,
    role,
    active: req.body?.active !== false,
    permissions,
    passwordHash: hashPassword(password),
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };

  db.users.push(created);
  saveDatabase(db);
  res.status(201).json({
    user: sanitizeUser(created),
    users: db.users.map(sanitizeUser),
  });
});

app.put('/api/users/:id', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  const { id } = req.params;
  const idx = db.users.findIndex((u) => u.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'الحساب غير موجود' });
    return;
  }

  const target = db.users[idx];
  const isSelf = req.authUser?.id === target.id;
  const nextDisplayName =
    req.body?.displayName !== undefined
      ? String(req.body.displayName).trim()
      : target.displayName;
  if (!nextDisplayName) {
    res.status(400).json({ error: 'الاسم الكامل مطلوب' });
    return;
  }

  const nextActive =
    req.body?.active !== undefined ? Boolean(req.body.active) : target.active;
  if (isSelf && !nextActive) {
    res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الشخصي أثناء تسجيل الدخول' });
    return;
  }

  const nextRole: UserRole =
    req.body?.role === 'manager' || req.body?.role === 'cashier'
      ? req.body.role
      : target.role;
  if (isSelf && nextRole !== 'manager') {
    res.status(400).json({ error: 'لا يمكنك خفض صلاحية حسابك الشخصي' });
    return;
  }

  if (target.role === 'manager' && (!nextActive || nextRole !== 'manager')) {
    const otherActiveManager = db.users.some(
      (u) => u.id !== target.id && u.role === 'manager' && u.active
    );
    if (!otherActiveManager && !ENV_ADMIN_PASSCODE) {
      res.status(400).json({ error: 'يجب وجود حساب مدير نشط واحد على الأقل في النظام' });
      return;
    }
  }

  let nextPasswordHash = target.passwordHash;
  let securityChanged =
    nextActive !== target.active ||
    nextRole !== target.role ||
    req.body?.permissions !== undefined;

  if (req.body?.password !== undefined && String(req.body.password).length > 0) {
    const newPassword = String(req.body.password);
    if (newPassword.length < 4) {
      res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 4 أحرف أو أرقام' });
      return;
    }
    nextPasswordHash = hashPassword(newPassword);
    securityChanged = true;
  }

  const nextPermissions = normalizePermissions(
    nextRole,
    req.body?.permissions ?? target.permissions
  );

  db.users[idx] = {
    ...target,
    displayName: nextDisplayName,
    role: nextRole,
    active: nextActive,
    permissions: nextPermissions,
    passwordHash: nextPasswordHash,
    tokenVersion: securityChanged ? target.tokenVersion + 1 : target.tokenVersion,
    updatedAt: new Date().toISOString(),
  };

  saveDatabase(db);
  res.json({
    user: sanitizeUser(db.users[idx]),
    users: db.users.map(sanitizeUser),
  });
});

app.delete('/api/users/:id', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  const { id } = req.params;
  const target = db.users.find((u) => u.id === id);
  if (!target) {
    res.status(404).json({ error: 'الحساب غير موجود' });
    return;
  }
  if (req.authUser?.id === target.id) {
    res.status(400).json({ error: 'لا يمكنك حذف حسابك الشخصي أثناء الجلسة' });
    return;
  }
  if (target.role === 'manager') {
    const otherManager = db.users.some(
      (u) => u.id !== target.id && u.role === 'manager' && u.active
    );
    if (!otherManager && !ENV_ADMIN_PASSCODE) {
      res.status(400).json({ error: 'لا يمكن حذف حساب المدير الوحيد في النظام' });
      return;
    }
  }

  db.users = db.users.filter((u) => u.id !== id);
  saveDatabase(db);
  res.json({ users: db.users.map(sanitizeUser) });
});

// Create product (Manager only)
app.post('/api/products', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const body = req.body as Partial<Product>;
  const name = String(body.name ?? '').trim();
  const barcode = String(body.barcode ?? '').trim();
  if (!name || !barcode) {
    res.status(400).json({ error: 'اسم المنتج والباركود حقول مطلوبة' });
    return;
  }
  if (db.products.some((p) => p.barcode === barcode)) {
    res.status(409).json({ error: 'رقم الباركود مسجل مسبقاً لمنتج آخر' });
    return;
  }

  const now = new Date().toISOString();
  const initialStock = Math.max(0, Number(body.stock ?? 0));
  const product: Product = {
    id: `prd-${Date.now()}`,
    barcode,
    name,
    category: String(body.category ?? 'أخرى').trim() || 'أخرى',
    unit: (body.unit as ProductUnit) || 'حبة',
    costPrice: Math.max(0, Number(body.costPrice ?? 0)),
    price: Math.max(0, Number(body.price ?? 0)),
    stock: initialStock,
    minStock: Math.max(0, Number(body.minStock ?? 5)),
    taxExempt: Boolean(body.taxExempt),
    updatedAt: now,
  };

  db.products.unshift(product);
  if (initialStock > 0) {
    db.movements.unshift({
      id: `mov-${Date.now()}`,
      productId: product.id,
      productName: product.name,
      barcode: product.barcode,
      delta: initialStock,
      previousStock: 0,
      newStock: initialStock,
      reason: 'رصيد افتتاحي — منتج جديد',
      createdAt: now,
    });
  }
  saveDatabase(db);
  res.status(201).json({ product, movements: db.movements });
});

// Update product (Manager only)
app.put('/api/products/:id', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const { id } = req.params;
  const idx = db.products.findIndex((p) => p.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'المنتج غير موجود' });
    return;
  }

  const body = req.body as Partial<Product>;
  const barcode = String(body.barcode ?? db.products[idx].barcode).trim();
  if (db.products.some((p) => p.id !== id && p.barcode === barcode)) {
    res.status(409).json({ error: 'رقم الباركود مستخدم بالفعل لمنتج آخر' });
    return;
  }

  const prev = db.products[idx];
  const nextStock =
    body.stock !== undefined ? Math.max(0, Number(body.stock)) : prev.stock;
  const now = new Date().toISOString();

  const updated: Product = {
    ...prev,
    name: body.name !== undefined ? String(body.name).trim() : prev.name,
    barcode,
    category:
      body.category !== undefined ? String(body.category).trim() : prev.category,
    unit: (body.unit as ProductUnit) ?? prev.unit,
    costPrice:
      body.costPrice !== undefined
        ? Math.max(0, Number(body.costPrice))
        : prev.costPrice,
    price: body.price !== undefined ? Math.max(0, Number(body.price)) : prev.price,
    stock: nextStock,
    minStock:
      body.minStock !== undefined
        ? Math.max(0, Number(body.minStock))
        : prev.minStock,
    taxExempt:
      body.taxExempt !== undefined ? Boolean(body.taxExempt) : prev.taxExempt,
    updatedAt: now,
  };

  db.products[idx] = updated;
  if (nextStock !== prev.stock) {
    db.movements.unshift({
      id: `mov-${Date.now()}`,
      productId: updated.id,
      productName: updated.name,
      barcode: updated.barcode,
      delta: Number((nextStock - prev.stock).toFixed(3)),
      previousStock: prev.stock,
      newStock: nextStock,
      reason: 'تعديل يدوي لبيانات المنتج',
      createdAt: now,
    });
  }
  saveDatabase(db);
  res.json({ product: updated, movements: db.movements });
});

// Stock adjustment (Manager only)
app.post('/api/products/:id/adjust-stock', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const { id } = req.params;
  const idx = db.products.findIndex((p) => p.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'المنتج غير موجود' });
    return;
  }

  const delta = Number(req.body?.delta ?? 0);
  const reason =
    String(req.body?.reason ?? 'تعديل مخزون').trim() || 'تعديل مخزون';
  if (!Number.isFinite(delta) || delta === 0) {
    res.status(400).json({ error: 'قيمة التعديل غير صالحة' });
    return;
  }

  const prev = db.products[idx];
  const newStock = Math.max(0, Number((prev.stock + delta).toFixed(3)));
  const now = new Date().toISOString();

  db.products[idx] = { ...prev, stock: newStock, updatedAt: now };
  db.movements.unshift({
    id: `mov-${Date.now()}`,
    productId: prev.id,
    productName: prev.name,
    barcode: prev.barcode,
    delta: Number((newStock - prev.stock).toFixed(3)),
    previousStock: prev.stock,
    newStock,
    reason,
    createdAt: now,
  });

  saveDatabase(db);
  res.json({ product: db.products[idx], movements: db.movements });
});

// Delete product (Manager only)
app.delete('/api/products/:id', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const { id } = req.params;
  const before = db.products.length;
  db.products = db.products.filter((p) => p.id !== id);
  if (db.products.length === before) {
    res.status(404).json({ error: 'المنتج غير موجود' });
    return;
  }
  saveDatabase(db);
  res.json({ success: true });
});

// Complete checkout & issue tax invoice (Manager & Cashier with permission checks)
app.post('/api/invoices', requireAuth, (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const db = loadDatabase();
  const body = req.body as {
    items: Array<{
      productId: string;
      quantity: number;
      discountPercent?: number;
    }>;
    globalDiscountAmount?: number;
    paymentMethod: PaymentMethod;
    cashPaid?: number;
    cardPaid?: number;
    type?: InvoiceType;
    customerName?: string;
    customerPhone?: string;
    customerVatNumber?: string;
    debtDueDate?: string;
    debtNote?: string;
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    res.status(400).json({ error: 'السلة فارغة — أضف منتجات أولاً' });
    return;
  }

  // Server-side permission enforcement for Cashier
  if (authUser.role === 'cashier') {
    const hasAnyLineDiscount = body.items.some(
      (item) => Number(item.discountPercent ?? 0) > 0
    );
    const hasGlobalDiscount = Number(body.globalDiscountAmount ?? 0) > 0;
    if ((hasAnyLineDiscount || hasGlobalDiscount) && !authUser.permissions.canApplyDiscount) {
      res.status(403).json({ error: 'ليست لديك صلاحية منح خصومات — يتطلب صلاحية المدير' });
      return;
    }
    if (body.paymentMethod === 'debt' && !authUser.permissions.canCreateDebt) {
      res.status(403).json({ error: 'ليست لديك صلاحية البيع بالدين — يتطلب صلاحية المدير' });
      return;
    }
  }

  const vatRate = db.settings.vatRate;
  const pricesIncludeVat = db.settings.pricesIncludeVat;
  const lineItems: InvoiceLineItem[] = [];

  for (const reqItem of body.items) {
    const product = db.products.find((p) => p.id === reqItem.productId);
    if (!product) {
      res.status(400).json({ error: 'أحد المنتجات غير موجود في قاعدة البيانات' });
      return;
    }
    const qty = Number(reqItem.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      res.status(400).json({ error: `الكمية غير صالحة للمنتج: ${product.name}` });
      return;
    }
    if (product.stock < qty) {
      res.status(400).json({
        error: `المخزون غير كافٍ للمنتج "${product.name}" (المتوفر: ${product.stock})`,
      });
      return;
    }
  }

  let rawGrossTotal = 0;
  let lineDiscountSum = 0;

  for (const reqItem of body.items) {
    const product = db.products.find((p) => p.id === reqItem.productId)!;
    const qty = Number(reqItem.quantity);
    const discPct = Math.min(
      100,
      Math.max(0, Number(reqItem.discountPercent ?? 0))
    );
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
  const customerNameClean = body.customerName?.trim() || '';

  if (isDebt && !customerNameClean) {
    res.status(400).json({ error: 'يرجى إدخال اسم العميل لتسجيل فاتورة الدين' });
    return;
  }

  const cashPaid =
    paymentMethod === 'card'
      ? 0
      : Math.max(0, Number(body.cashPaid ?? (isDebt ? 0 : grandTotal)));
  const cardPaid =
    paymentMethod === 'cash' || isDebt
      ? 0
      : Math.max(
          0,
          Number(body.cardPaid ?? (paymentMethod === 'card' ? grandTotal : 0))
        );
  const totalPaid = Number((cashPaid + cardPaid).toFixed(2));

  if (!isDebt && totalPaid + 0.01 < grandTotal) {
    res.status(400).json({ error: 'المبلغ المدفوع أقل من إجمالي الفاتورة' });
    return;
  }

  if (isDebt && totalPaid > grandTotal + 0.01) {
    res
      .status(400)
      .json({ error: 'الدفعة المقدمة لا يمكن أن تتجاوز إجمالي فاتورة الدين' });
    return;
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
  const nextSeq = db.invoices.length + 1;
  const invoiceNumber = `INV-${now.getFullYear()}-${String(nextSeq).padStart(
    4,
    '0'
  )}`;

  for (const item of lineItems) {
    const prodIdx = db.products.findIndex((p) => p.id === item.productId);
    if (prodIdx !== -1) {
      const prevProd = db.products[prodIdx];
      const newStock = Math.max(
        0,
        Number((prevProd.stock - item.quantity).toFixed(3))
      );
      db.products[prodIdx] = { ...prevProd, stock: newStock, updatedAt: isoNow };
      db.movements.unshift({
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: prevProd.id,
        productName: prevProd.name,
        barcode: prevProd.barcode,
        delta: -item.quantity,
        previousStock: prevProd.stock,
        newStock,
        reason: `${isDebt ? 'بيع دين' : 'بيع'} (${authUser.displayName}) — فاتورة ${invoiceNumber}`,
        createdAt: isoNow,
      });
    }
  }

  const invoiceId = `inv-${Date.now()}`;
  const invoice: TaxInvoice = {
    id: invoiceId,
    invoiceNumber,
    type: body.type === 'standard' ? 'standard' : 'simplified',
    status: 'completed',
    createdAt: isoNow,
    cashierName: authUser.displayName,
    cashierId: authUser.id,
    cashierRole: authUser.role,
    customerName: customerNameClean || undefined,
    customerPhone: body.customerPhone?.trim() || undefined,
    customerVatNumber: body.customerVatNumber?.trim() || undefined,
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
    debtDueDate: isDebt ? body.debtDueDate?.trim() || undefined : undefined,
    debtPaidAmount,
    debtRemaining,
    qrCodeData: generateZatcaQrNode({
      sellerName: db.settings.storeName,
      vatNumber: db.settings.vatNumber || db.settings.commercialReg,
      timestamp: isoNow,
      totalWithVat: grandTotal,
      vatTotal: vatAmount,
    }),
  };

  db.invoices.unshift(invoice);

  if (isDebt) {
    const debtRecord: DebtRecord = {
      id: `debt-${Date.now()}`,
      invoiceId,
      invoiceNumber,
      customerName: customerNameClean,
      customerPhone: body.customerPhone?.trim() || undefined,
      totalAmount: grandTotal,
      paidAmount: totalPaid,
      remainingAmount: debtRemaining ?? grandTotal,
      status:
        (debtRemaining ?? grandTotal) <= 0
          ? 'paid'
          : totalPaid > 0
            ? 'partial'
            : 'open',
      dueDate: body.debtDueDate?.trim() || undefined,
      note: body.debtNote?.trim() || undefined,
      payments:
        totalPaid > 0
          ? [
              {
                id: `dpay-${Date.now()}`,
                amount: totalPaid,
                method: 'cash',
                note: 'دفعة مقدمة عند الإصدار',
                receivedBy: authUser.displayName,
                createdAt: isoNow,
              },
            ]
          : [],
      createdAt: isoNow,
      updatedAt: isoNow,
    };
    db.debts.unshift(debtRecord);
  }

  db.movements = db.movements.slice(0, 400);
  saveDatabase(db);

  res.status(201).json({
    invoice: sanitizeInvoiceForRole(invoice, authUser.role),
    products: sanitizeProductsForRole(db.products, authUser.role),
    movements: authUser.role === 'manager' ? db.movements : [],
    debts:
      authUser.role === 'manager' || authUser.permissions.canViewDebts
        ? db.debts
        : [],
  });
});

// Refund / Credit Note for an invoice
app.post('/api/invoices/:id/refund', requireAuth, (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (authUser.role !== 'manager' && !authUser.permissions.canRefund) {
    res.status(403).json({ error: 'استرجاع الفواتير متاح للمدير أو من لديه صلاحية المرتجع' });
    return;
  }

  const db = loadDatabase();
  const { id } = req.params;
  const invIdx = db.invoices.findIndex((inv) => inv.id === id);
  if (invIdx === -1) {
    res.status(404).json({ error: 'الفاتورة غير موجودة' });
    return;
  }

  const inv = db.invoices[invIdx];
  if (inv.status === 'refunded') {
    res.status(400).json({ error: 'تم استرجاع هذه الفاتورة مسبقاً' });
    return;
  }

  const now = new Date().toISOString();
  const reason = String(req.body?.reason ?? 'مرتجع عميل').trim() || 'مرتجع عميل';

  for (const item of inv.items) {
    const prodIdx = db.products.findIndex((p) => p.id === item.productId);
    if (prodIdx !== -1) {
      const prevProd = db.products[prodIdx];
      const newStock = Number((prevProd.stock + item.quantity).toFixed(3));
      db.products[prodIdx] = { ...prevProd, stock: newStock, updatedAt: now };
      db.movements.unshift({
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: prevProd.id,
        productName: prevProd.name,
        barcode: prevProd.barcode,
        delta: item.quantity,
        previousStock: prevProd.stock,
        newStock,
        reason: `مرتجع (${authUser.displayName}) — فاتورة ${inv.invoiceNumber}`,
        createdAt: now,
      });
    }
  }

  db.invoices[invIdx] = {
    ...inv,
    status: 'refunded',
    refundedAt: now,
    refundReason: reason,
    refundedBy: authUser.displayName,
  };

  const debtIdx = db.debts.findIndex((d) => d.invoiceId === inv.id);
  if (debtIdx !== -1) {
    db.debts[debtIdx] = {
      ...db.debts[debtIdx],
      status: 'cancelled',
      remainingAmount: 0,
      updatedAt: now,
    };
  }

  saveDatabase(db);
  res.json({
    invoice: sanitizeInvoiceForRole(db.invoices[invIdx], authUser.role),
    products: sanitizeProductsForRole(db.products, authUser.role),
    movements: authUser.role === 'manager' ? db.movements : [],
    debts:
      authUser.role === 'manager' || authUser.permissions.canViewDebts
        ? db.debts
        : [],
  });
});

// Record partial or full debt payment
app.post('/api/debts/:id/pay', requireAuth, (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (authUser.role !== 'manager' && !authUser.permissions.canCollectDebt) {
    res.status(403).json({ error: 'ليست لديك صلاحية تحصيل الديون' });
    return;
  }

  const db = loadDatabase();
  const { id } = req.params;
  const idx = db.debts.findIndex((d) => d.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'سجل الدين غير موجود' });
    return;
  }

  const debt = db.debts[idx];
  if (debt.status === 'paid' || debt.status === 'cancelled') {
    res.status(400).json({ error: 'هذا الدين مغلق مسبقاً' });
    return;
  }

  const amount = Number(req.body?.amount ?? 0);
  const method: 'cash' | 'card' = req.body?.method === 'card' ? 'card' : 'cash';
  const note = String(req.body?.note ?? '').trim() || undefined;

  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'يرجى إدخال مبلغ تسديد صالح أكبر من صفر' });
    return;
  }
  if (amount > debt.remainingAmount + 0.01) {
    res.status(400).json({ error: 'مبلغ التسديد يتجاوز المتبقي من الدين' });
    return;
  }

  const now = new Date().toISOString();
  const actualPay = Math.min(debt.remainingAmount, Number(amount.toFixed(2)));
  const newPaid = Number((debt.paidAmount + actualPay).toFixed(2));
  const newRemaining = Math.max(
    0,
    Number((debt.totalAmount - newPaid).toFixed(2))
  );
  const nextStatus = newRemaining <= 0 ? 'paid' : 'partial';

  const payment = {
    id: `dpay-${Date.now()}`,
    amount: actualPay,
    method,
    note,
    receivedBy: authUser.displayName,
    createdAt: now,
  };

  db.debts[idx] = {
    ...debt,
    paidAmount: newPaid,
    remainingAmount: newRemaining,
    status: nextStatus,
    payments: [payment, ...debt.payments],
    updatedAt: now,
  };

  const invIdx = db.invoices.findIndex((inv) => inv.id === debt.invoiceId);
  if (invIdx !== -1) {
    db.invoices[invIdx] = {
      ...db.invoices[invIdx],
      debtPaidAmount: newPaid,
      debtRemaining: newRemaining,
    };
  }

  saveDatabase(db);
  res.json({
    debt: db.debts[idx],
    debts: db.debts,
    invoices:
      authUser.role === 'manager' || authUser.permissions.canViewInvoices
        ? db.invoices.map((inv) => sanitizeInvoiceForRole(inv, authUser.role))
        : [],
  });
});

// Create standalone/opening balance debt record manually (Manager only)
app.post('/api/debts', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const customerName = String(req.body?.customerName ?? '').trim();
  const customerPhone =
    String(req.body?.customerPhone ?? '').trim() || undefined;
  const totalAmount = Number(req.body?.totalAmount ?? 0);
  const dueDate = String(req.body?.dueDate ?? '').trim() || undefined;
  const note = String(req.body?.note ?? '').trim() || undefined;

  if (!customerName || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    res.status(400).json({ error: 'اسم العميل ومبلغ الدين حقول مطلوبة' });
    return;
  }

  const now = new Date().toISOString();
  const manualRef = `DEBT-${Date.now().toString().slice(-5)}`;
  const record: DebtRecord = {
    id: `debt-${Date.now()}`,
    invoiceId: '',
    invoiceNumber: manualRef,
    customerName,
    customerPhone,
    totalAmount: Number(totalAmount.toFixed(2)),
    paidAmount: 0,
    remainingAmount: Number(totalAmount.toFixed(2)),
    status: 'open',
    dueDate,
    note,
    payments: [],
    createdAt: now,
    updatedAt: now,
  };

  db.debts.unshift(record);
  saveDatabase(db);
  res.status(201).json({ debt: record, debts: db.debts });
});

// Update Store & Tax Settings (Manager only)
app.put('/api/settings', requireAuth, requireManager, (req, res) => {
  const db = loadDatabase();
  const body = req.body as Partial<StoreSettings>;
  db.settings = {
    ...db.settings,
    ...body,
    vatRate:
      body.vatRate !== undefined
        ? Math.max(0, Math.min(50, Number(body.vatRate)))
        : db.settings.vatRate,
  };
  saveDatabase(db);
  res.json({ settings: db.settings });
});

// Reset / clean system data (Manager only; preserves user accounts)
app.post('/api/system/reset', requireAuth, requireManager, (req, res) => {
  const scope = req.body?.scope === 'transactions' ? 'transactions' : 'all';
  const db = loadDatabase();
  const nextData: PosDatabase =
    scope === 'transactions'
      ? {
          products: db.products,
          invoices: [],
          debts: [],
          movements: [],
          settings: db.settings,
          users: db.users,
        }
      : createSeedData(db.users);

  saveDatabase(nextData);
  res.json({
    products: nextData.products,
    invoices: nextData.invoices,
    debts: nextData.debts,
    movements: nextData.movements,
    settings: nextData.settings,
    users: nextData.users.map(sanitizeUser),
  });
});

async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Supermarket POS Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
