import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ShieldCheck,
  UserCheck,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  AlertCircle,
  Store,
  Cloud,
  LogOut,
  Loader2,
} from 'lucide-react';
import type { UserAccount, UserRole } from '../types';
import {
  authenticateStaff,
  claimInitialManager,
  type StaffWithHash,
} from '../services/posFirestore';

interface AuthGateProps {
  firebaseUser: User | null;
  staffLoading: boolean;
  staffList: StaffWithHash[];
  storeName: string;
  sessionNotice?: string | null;
  googleAuthError?: string | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onStaffAuthenticated: (user: UserAccount) => void;
}

function formatActionError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.includes('permission') || parsed.error.includes('PERMISSION_DENIED')) {
        return 'تعذر حفظ البيانات بسبب صلاحيات حساب Google. تأكد من الحساب المسجل وحاول مجدداً.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

export function AuthGate({
  firebaseUser,
  staffLoading,
  staffList,
  storeName,
  sessionNotice,
  googleAuthError,
  onGoogleSignIn,
  onGoogleSignOut,
  onStaffAuthenticated,
}: AuthGateProps) {
  const needsInitialManagerSetup =
    Boolean(firebaseUser) &&
    !staffLoading &&
    !staffList.some((u) => u.role === 'manager' && u.active);

  // First-run manager claim state
  const [setupDisplayName, setSetupDisplayName] = useState('حسين');
  const [setupUsername, setSetupUsername] = useState('hussein');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Login state
  const [loginRoleTab, setLoginRoleTab] = useState<UserRole>('manager');
  const [username, setUsername] = useState('hussein');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRoleTabSwitch = (role: UserRole) => {
    setLoginRoleTab(role);
    setError(null);
    setPassword('');
    if (role === 'manager') {
      setUsername('hussein');
    } else {
      setUsername('');
    }
  };

  const handleGoogleConnect = async () => {
    setError(null);
    setGoogleSubmitting(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(formatActionError(err, 'تعذر تسجيل الدخول بحساب Google'));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleSetupManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);

    if (setupPassword.length < 4) {
      setError('كلمة المرور يجب أن لا تقل عن 4 أحرف أو أرقام');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('كلمتا المرور غير متطابقتين');
      return;
    }

    setSubmitting(true);
    try {
      const managerUser = await claimInitialManager(
        firebaseUser.uid,
        {
          displayName: setupDisplayName.trim(),
          username: setupUsername.trim(),
          password: setupPassword,
        },
        staffList
      );
      onStaffAuthenticated(managerUser);
    } catch (err) {
      setError(formatActionError(err, 'تعذر إنشاء حساب المدير'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);

    if (!username.trim() || !password) {
      setError('يرجى إدخال اسم المستخدم وكلمة المرور');
      return;
    }

    setSubmitting(true);
    try {
      const user = await authenticateStaff(
        firebaseUser.uid,
        {
          username: username.trim(),
          password,
          expectedRole: loginRoleTab,
        },
        staffList
      );
      onStaffAuthenticated(user);
    } catch (err) {
      setError(formatActionError(err, 'فشل تسجيل الدخول'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-slate-900 text-emerald-400 shadow-sm mb-1">
            <Store className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">الضياء POS</h1>
          <p className="text-xs text-slate-500">
            {storeName || 'نظام كاشير السوبر ماركت والمخزون'}
          </p>
        </div>

        {(sessionNotice || googleAuthError) && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{googleAuthError || sessionNotice}</span>
          </div>
        )}

        {!firebaseUser ? (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-6 py-5 bg-slate-900 text-white space-y-1.5">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-emerald-400" />
                <h2 className="text-base font-bold">ربط التخزين السحابي الدائم</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                سجّل الدخول بحساب Google لحفظ المنتجات والفواتير والديون وحسابات الموظفين بشكل دائم في قاعدة البيانات السحابية.
              </p>
            </div>

            <div className="p-6 space-y-4">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={googleSubmitting}
                onClick={() => void handleGoogleConnect()}
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 transition-colors"
              >
                {googleSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    جاري فتح نافذة Google...
                  </>
                ) : (
                  <>
                    <Cloud className="w-4 h-4" />
                    تسجيل الدخول بحساب Google للمتابعة
                  </>
                )}
              </button>

              <p className="text-[11px] text-center text-slate-500">
                تُحفظ كافة البيانات تلقائياً في السحابة وتبقى محفوظة حتى بعد تحديث النظام أو إعادة تشغيله.
              </p>
            </div>
          </div>
        ) : staffLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3 shadow-sm">
            <Loader2 className="w-7 h-7 text-emerald-600 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              جاري مزامنة بيانات المتجر والحسابات...
            </p>
            <p className="text-xs text-slate-500">{firebaseUser.email}</p>
          </div>
        ) : needsInitialManagerSetup ? (
          <form
            onSubmit={handleSetupManager}
            className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden"
          >
            <div className="px-6 py-4 bg-slate-900 text-white">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <h2 className="text-base font-bold">
                  إعداد حساب المدير المتحكم (التشغيل الأول)
                </h2>
              </div>
              <p className="text-xs text-slate-300 mt-1">
                أنشئ حساب المدير الرئيسي الآن للتحكم بالنظام وإضافة حسابات الكاشير للموظفين.
              </p>
            </div>

            <div className="p-6 space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الاسم الكامل للمدير
                </label>
                <input
                  type="text"
                  required
                  value={setupDisplayName}
                  onChange={(e) => setSetupDisplayName(e.target.value)}
                  placeholder="مثال: حسين"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم المستخدم للدخول
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  placeholder="hussein"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-num text-left border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    كلمة المرور / رمز الدخول
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    autoFocus
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="4 أحرف أو أرقام فأكثر"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    تأكيد كلمة المرور
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="أعد كتابة الرمز"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                إظهار كلمة المرور
              </label>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitting ? 'جاري تفعيل الحساب...' : 'حفظ ودخول كمدير متحكم'}
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleLogin}
            className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden"
          >
            {/* Role Selector Tabs */}
            <div className="p-2 bg-slate-100 border-b border-slate-200 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleRoleTabSwitch('manager')}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors ${
                  loginRoleTab === 'manager'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <ShieldCheck
                  className={`w-4 h-4 ${
                    loginRoleTab === 'manager' ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                />
                حساب المدير المتحكم
              </button>
              <button
                type="button"
                onClick={() => handleRoleTabSwitch('cashier')}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors ${
                  loginRoleTab === 'cashier'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <UserCheck className="w-4 h-4" />
                حساب كاشير (موظف)
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm">
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
                {loginRoleTab === 'manager'
                  ? 'صلاحيات كاملة: إدارة المخزون والأسعار، التقارير والأرباح، إعدادات المتجر، وإنشاء حسابات الموظفين.'
                  : 'حساب موظف الكاشير: مخصص لنقطة البيع وإصدار الفواتير وفق الصلاحيات المحددة من المدير.'}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم المستخدم
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  autoFocus={loginRoleTab === 'cashier'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={loginRoleTab === 'manager' ? 'hussein' : 'مثال: cashier1'}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-num text-left border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  كلمة المرور / رمز الدخول
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus={loginRoleTab === 'manager'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور..."
                    className="w-full pr-10 pl-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className={`w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-bold text-white disabled:opacity-50 transition-colors ${
                  loginRoleTab === 'manager'
                    ? 'bg-slate-900 hover:bg-slate-800'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                <span>
                  {submitting
                    ? 'جاري التحقق...'
                    : loginRoleTab === 'manager'
                      ? 'دخول كمدير متحكم'
                      : 'دخول كموظف كاشير'}
                </span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}

        {firebaseUser && (
          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-2 min-w-0">
              <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate font-mono-num" dir="ltr">
                {firebaseUser.email}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void onGoogleSignOut()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-red-700 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              تبديل حساب Google
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
