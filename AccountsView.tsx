import { useMemo, useState } from 'react';
import {
  ShieldCheck,
  UserCheck,
  UserPlus,
  Edit3,
  Trash2,
  X,
  CheckCircle2,
  Lock,
  Unlock,
  KeyRound,
} from 'lucide-react';
import type { CashierPermissions, UserAccount, UserRole } from '../types';

interface AccountsViewProps {
  currentUser: UserAccount;
  users: UserAccount[];
  onCreateUser: (payload: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    active: boolean;
    permissions: CashierPermissions;
  }) => Promise<void>;
  onUpdateUser: (
    id: string,
    payload: {
      displayName?: string;
      password?: string;
      role?: UserRole;
      active?: boolean;
      permissions?: CashierPermissions;
    }
  ) => Promise<void>;
  onDeleteUser: (id: string) => Promise<void>;
}

const DEFAULT_CASHIER_PERMISSIONS: CashierPermissions = {
  canApplyDiscount: true,
  canCreateDebt: true,
  canViewInvoices: true,
  canRefund: false,
  canViewInventory: true,
  canViewDebts: true,
  canCollectDebt: true,
};

const FULL_PERMISSIONS: CashierPermissions = {
  canApplyDiscount: true,
  canCreateDebt: true,
  canViewInvoices: true,
  canRefund: true,
  canViewInventory: true,
  canViewDebts: true,
  canCollectDebt: true,
};

const PERMISSION_LABELS: Array<{
  key: keyof CashierPermissions;
  label: string;
  hint: string;
}> = [
  {
    key: 'canApplyDiscount',
    label: 'منح خصومات البيع',
    hint: 'السماح للكاشير بتطبيق خصم على الصنف أو الفاتورة',
  },
  {
    key: 'canCreateDebt',
    label: 'البيع بالدين (الآجل)',
    hint: 'السماح بإصدار فواتير دين مسجلة على العملاء',
  },
  {
    key: 'canViewInvoices',
    label: 'عرض سجل الفواتير',
    hint: 'مشاهدة الفواتير السابقة وإعادة طباعتها',
  },
  {
    key: 'canRefund',
    label: 'إجراء مرتجع فواتير',
    hint: 'استرجاع الفواتير وإعادة الكميات للمخزون (حساس)',
  },
  {
    key: 'canViewInventory',
    label: 'الاطلاع على المخزون والأسعار',
    hint: 'عرض توفر الأصناف والأسعار بدون تعديل أو معرفة التكلفة',
  },
  {
    key: 'canViewDebts',
    label: 'عرض سجل الديون',
    hint: 'الاطلاع على ذمم العملاء وحالة الديون',
  },
  {
    key: 'canCollectDebt',
    label: 'استلام دفعات الديون',
    hint: 'تسجيل دفعات تسديد الديون من العملاء',
  },
];

export function AccountsView({
  currentUser,
  users,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
}: AccountsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);

  const [role, setRole] = useState<UserRole>('cashier');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);
  const [permissions, setPermissions] = useState<CashierPermissions>(
    DEFAULT_CASHIER_PERMISSIONS
  );

  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);

  const stats = useMemo(() => {
    const managers = users.filter((u) => u.role === 'manager');
    const cashiers = users.filter((u) => u.role === 'cashier');
    const activeCashiers = cashiers.filter((u) => u.active);
    return {
      total: users.length,
      managersCount: managers.length,
      cashiersCount: cashiers.length,
      activeCashiersCount: activeCashiers.length,
    };
  }, [users]);

  const managers = useMemo(
    () => users.filter((u) => u.role === 'manager'),
    [users]
  );
  const cashiers = useMemo(
    () => users.filter((u) => u.role === 'cashier'),
    [users]
  );

  const openCreateCashierModal = (targetRole: UserRole = 'cashier') => {
    setEditingUser(null);
    setRole(targetRole);
    setDisplayName('');
    setUsername('');
    setPassword('');
    setActive(true);
    setPermissions(
      targetRole === 'manager'
        ? { ...FULL_PERMISSIONS }
        : { ...DEFAULT_CASHIER_PERMISSIONS }
    );
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (u: UserAccount) => {
    setEditingUser(u);
    setRole(u.role);
    setDisplayName(u.displayName);
    setUsername(u.username);
    setPassword('');
    setActive(u.active);
    setPermissions({ ...u.permissions });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!displayName.trim()) {
      setFormError('يرجى إدخال الاسم الكامل');
      return;
    }

    if (!editingUser) {
      if (!username.trim() || username.trim().length < 2) {
        setFormError('اسم المستخدم يجب أن يكون حرفين على الأقل');
        return;
      }
      if (password.length < 4) {
        setFormError('كلمة المرور يجب أن لا تقل عن 4 أحرف أو أرقام');
        return;
      }
    } else if (password && password.length < 4) {
      setFormError('كلمة المرور الجديدة يجب أن لا تقل عن 4 أحرف أو أرقام');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        await onUpdateUser(editingUser.id, {
          displayName: displayName.trim(),
          password: password || undefined,
          role,
          active,
          permissions: role === 'manager' ? FULL_PERMISSIONS : permissions,
        });
      } else {
        await onCreateUser({
          username: username.trim().toLowerCase(),
          displayName: displayName.trim(),
          password,
          role,
          active,
          permissions: role === 'manager' ? FULL_PERMISSIONS : permissions,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ الحساب');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    setActionError(null);
    try {
      await onUpdateUser(u.id, { active: !u.active });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تغيير حالة الحساب');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setActionError(null);
    try {
      await onDeleteUser(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر حذف الحساب');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">حسابات المدير المتحكم</div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {stats.managersCount}
          </div>
          <div className="text-[11px] text-emerald-700 mt-1">
            تحكم كامل بالإدارة والتقارير والمخزون
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">حسابات الكاشير (الموظفين)</div>
          <div className="font-mono-num text-2xl font-bold text-slate-900 mt-1">
            {stats.cashiersCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            نشط حالياً:{' '}
            <span className="font-mono-num font-bold text-emerald-700">
              {stats.activeCashiersCount}
            </span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">إضافة حساب موظف</div>
            <div className="text-[11px] text-slate-500 mt-1">
              أنشئ حساب كاشير باسم مستخدم ورمز دخول خاص بكل موظف
            </div>
          </div>
          <button
            type="button"
            onClick={() => openCreateCashierModal('cashier')}
            className="mt-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            إضافة حساب كاشير جديد
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {actionError}
        </div>
      )}

      {/* Cashier Accounts Panel */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                حسابات الكاشير للموظفين ({cashiers.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                الموظف يرى شاشة البيع والصلاحيات المسموحة فقط، ولا يرى أسعار التكلفة أو صافي الأرباح أو الإعدادات.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openCreateCashierModal('cashier')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            إضافة كاشير
          </button>
        </div>

        {cashiers.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            <UserCheck className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">
              لا توجد حسابات كاشير مسجلة للموظفين بعد
            </p>
            <p className="text-xs text-slate-500 mt-1">
              اضغط على "إضافة حساب كاشير جديد" لإنشاء حساب للموظف وتحديد صلاحياته.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">الموظف واسم المستخدم</th>
                  <th className="py-3 px-4 font-semibold">الصلاحيات الممنوحة</th>
                  <th className="py-3 px-4 font-semibold text-center">آخر دخول</th>
                  <th className="py-3 px-4 font-semibold text-center">الحالة</th>
                  <th className="py-3 px-4 font-semibold text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cashiers.map((u) => {
                  const enabledPerms = PERMISSION_LABELS.filter(
                    (p) => u.permissions[p.key]
                  );
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{u.displayName}</div>
                        <div className="font-mono-num text-[11px] text-slate-500" dir="ltr">
                          @{u.username}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {enabledPerms.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              نقطة البيع الأساسية فقط
                            </span>
                          ) : (
                            enabledPerms.map((p) => (
                              <span
                                key={p.key}
                                className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium"
                              >
                                {p.label}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono-num text-slate-500 whitespace-nowrap">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString('ar-IQ', {
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'لم يسجل دخول'}
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                            u.active ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {u.active ? 'نشط' : 'معطل'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            تعديل والصلاحيات
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(u)}
                            title={u.active ? 'تعطيل الحساب' : 'تفعيل الحساب'}
                            className={`p-1.5 rounded-md transition-colors ${
                              u.active
                                ? 'text-amber-700 hover:bg-amber-50'
                                : 'text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {u.active ? (
                              <Lock className="w-4 h-4" />
                            ) : (
                              <Unlock className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(u)}
                            title="حذف الحساب"
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manager Accounts Panel */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-slate-900" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                حسابات المدير المتحكم ({managers.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                تمتلك صلاحيات كاملة على المخزون، التكاليف، الأرباح، الإعدادات، وإدارة الموظفين.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openCreateCashierModal('manager')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            إضافة مدير إضافي
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {managers.map((u) => {
            const isCurrent = u.id === currentUser.id;
            return (
              <div
                key={u.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{u.displayName}</span>
                    {isCurrent && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                        جلستك الحالية
                      </span>
                    )}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-500 mt-0.5" dir="ltr">
                    @{u.username}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(u)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    تعديل الاسم / كلمة المرور
                  </button>
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(u)}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                      title="حذف الحساب"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">
                {editingUser
                  ? `تعديل حساب: ${editingUser.displayName}`
                  : role === 'manager'
                    ? 'إضافة حساب مدير متحكم'
                    : 'إضافة حساب كاشير للموظف'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الاسم الكامل
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={
                      role === 'cashier' ? 'مثال: أحمد محمد' : 'مثال: مدير المبيعات'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم المستخدم للدخول
                  </label>
                  <input
                    type="text"
                    required={!editingUser}
                    disabled={Boolean(editingUser)}
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={role === 'cashier' ? 'cashier1' : 'manager2'}
                    className="w-full px-3 py-2 text-sm font-mono-num text-left border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {editingUser
                    ? 'كلمة المرور الجديدة (اتركها فارغة للإبقاء على الحالية)'
                    : 'كلمة المرور / رمز الدخول (4 أحرف أو أرقام فأكثر)'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={editingUser ? undefined : 4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingUser ? '••••••' : 'أدخل رمز الدخول للموظف'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {editingUser?.id !== currentUser.id && (
                <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-semibold text-slate-800">
                    الحساب نشط ومسموح له بتسجيل الدخول
                  </span>
                </label>
              )}

              {role === 'cashier' && (
                <div className="pt-3 border-t border-slate-200 space-y-2.5">
                  <div className="text-xs font-bold text-slate-900">
                    صلاحيات الكاشير في النظام
                  </div>
                  <div className="space-y-2">
                    {PERMISSION_LABELS.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={permissions[item.key]}
                          onChange={(e) =>
                            setPermissions((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <div className="text-xs">
                          <div className="font-semibold text-slate-900">{item.label}</div>
                          <div className="text-[11px] text-slate-500">{item.hint}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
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
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {saving ? 'جاري الحفظ...' : editingUser ? 'حفظ التعديلات' : 'إنشاء الحساب'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">تأكيد حذف الحساب</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-600 leading-relaxed">
              هل أنت متأكد من حذف حساب{' '}
              <span className="font-bold text-slate-900">{deleteTarget.displayName}</span> (
              <span className="font-mono-num" dir="ltr">
                @{deleteTarget.username}
              </span>
              )؟ لن يتم حذف الفواتير السابقة التي أصدرها.
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                حذف الحساب
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
