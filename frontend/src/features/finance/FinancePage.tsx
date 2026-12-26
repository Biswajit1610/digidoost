import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Banknote, BellRing, CalendarDays, Camera, CheckCircle2, Download, Layers, Minus, Plus, Search, Smartphone, Trash2, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useTheme } from '../../app/ThemeContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { AuthAttachmentImage } from '../../components/ui/AuthAttachmentImage';
import { getChartTooltipStyle } from '../../components/charts/chartTheme';
import { formatCurrency, formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { MonthlyWalletSummary, TransactionItem } from '../../types';

interface CategoryItem {
  id: string;
  name: string;
  type: 'INCOME' | 'EXPENSE' | 'BOTH';
  color: string;
}

interface BudgetItem {
  id: string;
  name: string;
  period: string;
  limitAmount: string;
  spentAmount: string;
  paidSpentAmount?: string;
  dueAmount?: string;
  remainingAmount: string;
  usedPercentage: number;
  isOverBudget: boolean;
  hasDueItems?: boolean;
  isPendingUnspent?: boolean;
  isNearLimit: boolean;
  currency: string;
  category?: CategoryItem | null;
}

export function FinancePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const tooltipStyle = getChartTooltipStyle(resolvedTheme);
  const queryClient = useQueryClient();
  const currency = user?.preferences?.currency || 'INR';
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';

  const [tab, setTab] = useState<'overview' | 'daily' | 'transactions' | 'budgets' | 'categories'>('overview');
  const [selectedDay, setSelectedDay] = useState(() => toLocalDateTimeInputValue(new Date()).slice(0, 10));
  const [limitInput, setLimitInput] = useState('');
  const [search, setSearch] = useState('');
  const [dirFilter, setDirFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [txForm, setTxForm] = useState({
    direction: 'EXPENSE' as 'INCOME' | 'EXPENSE',
    amount: '',
    title: '',
    categoryId: '',
    paymentMode: 'UPI',
    paymentStatus: 'PAID' as 'PAID' | 'DUE',
    attachmentId: '' as string,
    attachmentName: '' as string,
    merchant: '',
    occurredLocal: toLocalDateTimeInputValue(Date.now()),
    withFollowUpAlarm: false,
    reminderLocal: toLocalDateTimeInputValue(Date.now() + 86400_000),
  });
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const [budgetForm, setBudgetForm] = useState({ name: '', categoryId: '', limitAmount: '', period: 'MONTHLY', alertThresholdPct: 80 });
  const [catForm, setCatForm] = useState({ name: '', type: 'EXPENSE' as 'INCOME' | 'EXPENSE' | 'BOTH', color: '#4F46E5' });

  const { data: report } = useQuery({
    queryKey: ['finance-report'],
    queryFn: async () => (await api.get('/finance/reports?months=6')).data.data,
  });

  const { data: dailyLedger } = useQuery({
    queryKey: ['finance-daily', selectedDay],
    queryFn: async () =>
      (await api.get('/finance/daily', { params: { date: selectedDay } })).data.data as {
        date: string;
        timezone: string;
        income: string;
        expense: string;
        net: string;
        transactions: TransactionItem[];
        monthlyWallet: MonthlyWalletSummary;
      },
  });

  const { data: txData } = useQuery({
    queryKey: ['finance-transactions', search, dirFilter, page],
    queryFn: async () => {
      const res = await api.get('/finance/transactions', { params: { q: search || undefined, direction: dirFilter, page, limit: 15 } });
      return res.data.data as { items: TransactionItem[]; total: number; totalPages: number };
    },
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['finance-categories'],
    queryFn: async () => (await api.get('/finance/categories')).data.data.items as CategoryItem[],
  });

  const { data: budgets = [] } = useQuery({
    queryKey: ['finance-budgets'],
    queryFn: async () => (await api.get('/finance/budgets')).data.data.items as BudgetItem[],
  });

  const createTxMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/finance/transactions', {
        direction: txForm.direction,
        amount: txForm.amount,
        title: txForm.title,
        categoryId: txForm.categoryId || null,
        paymentMode: txForm.paymentMode,
        paymentStatus: txForm.direction === 'EXPENSE' ? txForm.paymentStatus : 'PAID',
        attachmentId: txForm.attachmentId || null,
        merchant: txForm.merchant || null,
        occurredAt: new Date(txForm.occurredLocal).toISOString(),
        reminderAt: txForm.withFollowUpAlarm && txForm.reminderLocal ? new Date(txForm.reminderLocal).toISOString() : null,
      });
    },
    onSuccess: () => {
      setTxModalOpen(false);
      setTxForm({
        ...txForm,
        amount: '',
        title: '',
        merchant: '',
        paymentStatus: 'PAID',
        attachmentId: '',
        attachmentName: '',
        withFollowUpAlarm: false,
      });
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['finance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['finance-budgets'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const saveMonthlyLimitMutation = useMutation({
    mutationFn: async (amountStr: string) => {
      await api.put('/finance/monthly-limit', { limitAmount: amountStr });
    },
    onSuccess: () => {
      setLimitInput('');
      setNotice(t('finance.limitUpdated'));
      setTimeout(() => setNotice(null), 3500);
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['finance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['finance-budgets'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const billAlertMutation = useMutation({
    mutationFn: async (tx: TransactionItem) => {
      unlockAlarmAudio();
      await api.post('/reminders', {
        title: `${tx.title} (₹${tx.amountDisplay})`,
        category: 'PAYMENT',
        priority: 'HIGH',
        scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
        notifyChannels: ['IN_APP', 'WEB_PUSH'],
      });
    },
    onSuccess: () => {
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 3500);
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    },
  });

  const deleteTxMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/finance/transactions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['finance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['finance-budgets'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    },
  });

  const createBudgetMutation = useMutation({
    mutationFn: async () => {
      const now = new Date();
      await api.post('/finance/budgets', {
        name: budgetForm.name,
        categoryId: budgetForm.categoryId || null,
        limitAmount: budgetForm.limitAmount,
        period: budgetForm.period,
        alertThresholdPct: Number(budgetForm.alertThresholdPct),
        startsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
        endsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)).toISOString(),
      });
    },
    onSuccess: () => {
      setBudgetModalOpen(false);
      setBudgetForm({ name: '', categoryId: '', limitAmount: '', period: 'MONTHLY', alertThresholdPct: 80 });
      queryClient.invalidateQueries({ queryKey: ['finance-budgets'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const createCategoryMutation = useMutation({
    mutationFn: async () => api.post('/finance/categories', catForm),
    onSuccess: () => {
      setCatModalOpen(false);
      setCatForm({ name: '', type: 'EXPENSE', color: '#4F46E5' });
      queryClient.invalidateQueries({ queryKey: ['finance-categories'] });
    },
  });

  const settleDueMutation = useMutation({
    mutationFn: async (id: string) => api.post(`/finance/transactions/${id}/settle-due`, {}),
    onSuccess: () => {
      setNotice(t('audio.paidBadge'));
      setTimeout(() => setNotice(null), 3000);
      queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['finance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['finance-budgets'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const handleTxReceiptUpload = async (file: File) => {
    setUploadingReceipt(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('entityType', 'TRANSACTION_RECEIPT');
      const res = await api.post('/attachments', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const att = res.data.data.attachment as { id: string; originalName: string };
      setTxForm((prev) => ({ ...prev, attachmentId: att.id, attachmentName: att.originalName }));
      queryClient.invalidateQueries({ queryKey: ['attachments-gallery'] });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleExportCsv = async () => {
    const res = await api.get('/finance/export-csv', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'digidoost-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('finance.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('finance.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTxForm((prev) => ({
                ...prev,
                direction: 'EXPENSE',
                occurredLocal: toLocalDateTimeInputValue(`${selectedDay}T12:00`),
              }));
              setTxModalOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-rose-700"
          >
            <Minus className="h-4 w-4" /> {t('finance.expenseLedgerBtn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTxForm((prev) => ({
                ...prev,
                direction: 'INCOME',
                occurredLocal: toLocalDateTimeInputValue(`${selectedDay}T12:00`),
              }));
              setTxModalOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" /> {t('finance.incomeLedgerBtn')}
          </button>
          <button type="button" onClick={handleExportCsv} className="ui-btn-secondary h-10 text-xs">
            <Download className="h-4 w-4" /> {t('finance.exportCsv')}
          </button>
          <button type="button" onClick={() => setTxModalOpen(true)} className="ui-btn-primary h-10 text-xs">
            <Plus className="h-4 w-4" /> {t('finance.addTx')}
          </button>
        </div>
      </div>

      {/* Monthly Limit & Live Wallet Math Card (Limit + Added - Spent) */}
      {report?.monthlyWallet && (
        <AppCard className="border-indigo-200 dark:border-indigo-800/70">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
                <Wallet className="h-4 w-4" /> {t('finance.monthlyLimitTitle')}
              </p>
              <div className="flex flex-wrap items-baseline gap-3">
                <span
                  className={`text-3xl font-extrabold ${
                    report.monthlyWallet.isOverLimit
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {formatCurrency(report.monthlyWallet.remainingWallet, currency)}
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t('finance.remainingWallet')} ({t('finance.walletFormulaHint')})
                </span>
              </div>
              <div className="flex flex-wrap gap-3 pt-1 text-xs font-bold">
                <span className="text-slate-700 dark:text-slate-200">
                  {report.monthlyWallet.isAutoSumFromKhatas ? t('audio.totalAutoSum') : t('finance.monthlyLimitTitle')}: {formatCurrency(report.monthlyWallet.monthlyLimit, currency)}
                </span>
                <span className="text-emerald-700 dark:text-emerald-300">
                  + {formatCurrency(report.monthlyWallet.monthIncome, currency)}
                </span>
                <span className="text-rose-700 dark:text-rose-300">
                  − {formatCurrency(report.monthlyWallet.monthExpense, currency)}
                </span>
                {Number(report.monthlyWallet.monthDueExpense || 0) > 0 && (
                  <Badge variant="amber">
                    {t('audio.dueBadge')}: {formatCurrency(report.monthlyWallet.monthDueExpense, currency)}
                  </Badge>
                )}
                {report.monthlyWallet.isOverLimit && (
                  <Badge variant="rose">
                    <AlertTriangle className="h-3 w-3" /> {t('audio.overExpenseBadge')}
                  </Badge>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!limitInput || Number(limitInput) < 0) return;
                saveMonthlyLimitMutation.mutate(limitInput);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="number"
                step="0.01"
                value={limitInput}
                onChange={(e) => setLimitInput(e.target.value)}
                placeholder={`${t('finance.setLimitLabel')} (${report.monthlyWallet.monthlyLimit})`}
                className="ui-input h-10 w-56 text-xs"
              />
              <button
                type="submit"
                disabled={!limitInput || saveMonthlyLimitMutation.isPending}
                className="ui-btn-primary h-10 px-4 text-xs"
              >
                {saveMonthlyLimitMutation.isPending ? t('common.saving') : t('finance.setLimitBtn')}
              </button>
            </form>
          </div>
          {report.monthlyWallet.hasMonthlyLimit && (
            <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  report.monthlyWallet.isOverLimit
                    ? 'bg-rose-600'
                    : report.monthlyWallet.isNearLimit
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-indigo-600 to-teal-500'
                }`}
                style={{ width: `${Math.min(100, report.monthlyWallet.spentFromLimitPct)}%` }}
              />
            </div>
          )}
        </AppCard>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-300 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'overview', label: t('finance.tabs.overview') },
          { id: 'daily', label: t('finance.tabs.daily') },
          { id: 'transactions', label: t('finance.tabs.transactions') },
          { id: 'budgets', label: t('finance.tabs.budgets') },
          { id: 'categories', label: t('finance.tabs.categories') },
        ].map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setTab(tb.id as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === tb.id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && report && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <AppCard>
              <p className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{t('dashboard.totalBalance')}</p>
              <p className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">{formatCurrency(report.overall.totalBalance, currency)}</p>
            </AppCard>
            <AppCard>
              <p className="flex items-center gap-1 text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">
                <TrendingUp className="h-3.5 w-3.5" /> {t('dashboard.monthlyIncome')}
              </p>
              <p className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">{formatCurrency(report.currentMonth.income, currency)}</p>
            </AppCard>
            <AppCard>
              <p className="flex items-center gap-1 text-xs font-bold uppercase text-rose-700 dark:text-rose-300">
                <TrendingDown className="h-3.5 w-3.5" /> {t('dashboard.monthlyExpense')}
              </p>
              <p className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">{formatCurrency(report.currentMonth.expense, currency)}</p>
            </AppCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <AppCard className="lg:col-span-7" title={t('dashboard.cashflowTitle')}>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={report.monthlyCashFlow}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <Tooltip {...tooltipStyle} />
                    <Area type="monotone" dataKey="income" name="Income" stroke="#4F46E5" fill="rgba(79,70,229,0.2)" strokeWidth={2.5} />
                    <Area type="monotone" dataKey="expense" name="Expense" stroke="#E11D48" fill="rgba(225,29,72,0.16)" strokeWidth={2.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </AppCard>

            <AppCard className="lg:col-span-5" title="Category Spending">
              {report.categoryBreakdown.length > 0 ? (
                <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={report.categoryBreakdown} dataKey="amount" nameKey="name" innerRadius={45} outerRadius={72} paddingAngle={3}>
                          {report.categoryBreakdown.map((c: { name: string; color: string }) => (
                            <Cell key={c.name} fill={c.color} />
                          ))}
                        </Pie>
                        <Tooltip {...tooltipStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-2">
                    {report.categoryBreakdown.map((c: { name: string; color: string; amount: number }) => (
                      <div key={c.name} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} /> {c.name}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white">{formatCurrency(c.amount, currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">No expenses logged yet.</p>
              )}
            </AppCard>
          </div>

          {/* Cash vs Online Transfer Mode Analytics & Khata Snapshot */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {report.transferAnalytics && (
              <AppCard title={t('audio.cashVsOnlineTitle')}>
                <div className="grid grid-cols-2 gap-3">
                  <div className="app-subcard p-3">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                      <Banknote className="h-4 w-4" /> {t('audio.cashLabel')}
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                      {formatCurrency(report.transferAnalytics.cashExpense, currency)}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{report.transferAnalytics.cashPct}%</p>
                  </div>
                  <div className="app-subcard p-3">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                      <Smartphone className="h-4 w-4" /> {t('audio.onlineLabel')}
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                      {formatCurrency(report.transferAnalytics.onlineExpense, currency)}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{report.transferAnalytics.onlinePct}%</p>
                  </div>
                </div>
                <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className="bg-amber-500" style={{ width: `${report.transferAnalytics.cashPct}%` }} />
                  <div className="bg-indigo-600" style={{ width: `${report.transferAnalytics.onlinePct}%` }} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {report.transferAnalytics.modes
                    .filter((m: { amount: number }) => m.amount > 0)
                    .map((m: { mode: string; amount: number; percentage: number }) => (
                      <Badge key={m.mode} variant="neutral">
                        {m.mode}: {formatCurrency(m.amount, currency)} ({m.percentage}%)
                      </Badge>
                    ))}
                </div>
              </AppCard>
            )}

            <AppCard
              title={t('audio.khataBudgetsTitle')}
              action={
                <button type="button" onClick={() => setTab('budgets')} className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                  {t('common.manage')}
                </button>
              }
            >
              <div className="space-y-2.5">
                {budgets.filter((b) => Boolean(b.category)).slice(0, 4).map((b) => (
                  <div key={b.id} className="app-subcard p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">{b.category?.name || b.name}</span>
                      <div className="flex items-center gap-1.5">
                        {b.isOverBudget && <Badge variant="rose">{t('audio.overExpenseBadge')}</Badge>}
                        {(b.hasDueItems || b.isPendingUnspent) && <Badge variant="amber">{t('audio.pendingDueBadge')}</Badge>}
                        {!b.isOverBudget && !b.hasDueItems && !b.isPendingUnspent && <Badge variant="emerald">On Track</Badge>}
                      </div>
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>Spent: {formatCurrency(b.spentAmount, b.currency)}</span>
                      <span>Limit: {formatCurrency(b.limitAmount, b.currency)}</span>
                    </div>
                  </div>
                ))}
                {budgets.filter((b) => Boolean(b.category)).length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('audio.addKhataBudget')}</p>
                )}
              </div>
            </AppCard>
          </div>
        </div>
      )}

      {tab === 'daily' && dailyLedger && (
        <div className="space-y-4">
          <AppCard>
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <CalendarDays className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{t('finance.dailyTitle')}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{dailyLedger.date} ({dailyLedger.timezone})</p>
                </div>
              </div>
              <input
                type="date"
                value={selectedDay}
                onChange={(e) => setSelectedDay(e.target.value)}
                className="ui-input h-10 w-auto text-xs font-bold"
              />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="app-subcard p-3.5">
                <p className="text-xs font-bold uppercase text-rose-700 dark:text-rose-300">{t('finance.todayExpense')}</p>
                <p className="mt-1 text-2xl font-extrabold text-rose-600 dark:text-rose-400">
                  − {formatCurrency(dailyLedger.expense, currency)}
                </p>
              </div>
              <div className="app-subcard p-3.5">
                <p className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">{t('finance.todayIncome')}</p>
                <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  + {formatCurrency(dailyLedger.income, currency)}
                </p>
              </div>
              <div className="app-subcard p-3.5">
                <p className="text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">{t('finance.todayNet')}</p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
                  {formatCurrency(dailyLedger.net, currency)}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {dailyLedger.transactions.map((tx) => (
                <div key={tx.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-bold text-slate-900 dark:text-white">{tx.title}</p>
                      {tx.direction === 'EXPENSE' && (
                        <Badge variant={tx.paymentStatus === 'DUE' ? 'amber' : 'emerald'}>
                          {tx.paymentStatus === 'DUE' ? t('audio.dueBadge') : t('audio.paidBadge')}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {tx.paymentMode}{tx.merchant ? ` • ${tx.merchant}` : ''} • {formatDateTime(tx.occurredAt, tz)}
                    </p>
                    {tx.attachmentId && (
                      <AuthAttachmentImage attachmentId={tx.attachmentId} originalName={tx.attachment?.originalName || 'Receipt'} mimeType={tx.attachment?.mimeType} />
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`font-extrabold ${tx.direction === 'INCOME' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {tx.direction === 'INCOME' ? '+' : '−'}{formatCurrency(tx.amountDisplay, tx.currency)}
                    </span>
                    {tx.direction === 'EXPENSE' && tx.paymentStatus === 'DUE' && (
                      <button
                        type="button"
                        onClick={() => settleDueMutation.mutate(tx.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3 w-3" /> {t('audio.markPaidBtn')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteTxMutation.mutate(tx.id)}
                      aria-label={t('common.delete')}
                      className="rounded-lg p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {dailyLedger.transactions.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">No transactions logged for this date yet.</p>
              )}
            </div>
          </AppCard>
        </div>
      )}

      {tab === 'transactions' && (
        <AppCard>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder={t('finance.searchPlaceholder')}
                className="ui-input h-10 pl-9"
              />
            </div>
            <select value={dirFilter} onChange={(e) => { setDirFilter(e.target.value); setPage(1); }} className="ui-select h-10 w-auto text-xs font-bold">
              <option value="ALL">All</option>
              <option value="INCOME">Income (+)</option>
              <option value="EXPENSE">Expense (-)</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <th className="py-3">{t('finance.titleLabel')}</th>
                  <th className="py-3">{t('finance.categoryLabel')}</th>
                  <th className="py-3">{t('finance.modeLabel')}</th>
                  <th className="py-3">Date</th>
                  <th className="py-3 text-right">{t('finance.amountLabel')}</th>
                  <th className="py-3 text-right">{t('common.delete')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(txData?.items ?? []).map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-slate-900 dark:text-white">{tx.title}</p>
                        {tx.direction === 'EXPENSE' && (
                          <Badge variant={tx.paymentStatus === 'DUE' ? 'amber' : 'emerald'}>
                            {tx.paymentStatus === 'DUE' ? t('audio.dueBadge') : t('audio.paidBadge')}
                          </Badge>
                        )}
                      </div>
                      {tx.merchant && <p className="text-xs text-slate-500 dark:text-slate-400">{tx.merchant}</p>}
                      {tx.attachmentId && (
                        <AuthAttachmentImage attachmentId={tx.attachmentId} originalName={tx.attachment?.originalName || 'Receipt'} mimeType={tx.attachment?.mimeType} />
                      )}
                    </td>
                    <td className="py-3"><Badge>{tx.category?.name || 'Uncategorized'}</Badge></td>
                    <td className="py-3 text-xs font-semibold text-slate-600 dark:text-slate-300">{tx.paymentMode}</td>
                    <td className="py-3 text-xs text-slate-600 dark:text-slate-300">{formatDateTime(tx.occurredAt, tz)}</td>
                    <td className={`py-3 text-right font-bold ${tx.direction === 'INCOME' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {tx.direction === 'INCOME' ? '+' : '-'}{formatCurrency(tx.amountDisplay, tx.currency)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {tx.direction === 'EXPENSE' && tx.paymentStatus === 'DUE' && (
                          <button
                            type="button"
                            onClick={() => settleDueMutation.mutate(tx.id)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-2 text-[11px] font-bold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" /> {t('audio.markPaidBtn')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => billAlertMutation.mutate(tx)}
                          title={t('finance.setBillAlert')}
                          className="ui-btn-secondary h-7 px-2 text-[11px]"
                        >
                          <BellRing className="h-3 w-3 text-indigo-600 dark:text-indigo-400" /> {t('finance.setBillAlert')}
                        </button>
                        <button type="button" onClick={() => deleteTxMutation.mutate(tx.id)} aria-label={t('common.delete')} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {txData && txData.items.length === 0 && <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">No transactions found.</p>}
        </AppCard>
      )}

      {tab === 'budgets' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t('audio.khataBudgetsTitle')}</span>
              {report?.monthlyWallet?.isAutoSumFromKhatas && (
                <Badge variant="indigo">
                  {t('audio.totalAutoSum')}: {formatCurrency(report.monthlyWallet.khataTotalBudget || report.monthlyWallet.monthlyLimit, currency)}
                </Badge>
              )}
            </div>
            <button type="button" onClick={() => setBudgetModalOpen(true)} className="ui-btn-primary h-10 text-xs">
              <Plus className="h-4 w-4" /> {t('audio.addKhataBudget')}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {budgets.map((b) => (
              <AppCard key={b.id} className={b.isOverBudget ? 'border-rose-300 dark:border-rose-700' : b.hasDueItems || b.isPendingUnspent ? 'border-amber-300 dark:border-amber-700' : ''}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-slate-900 dark:text-white">{b.name}</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{b.category?.name || 'All Expenses'} • {b.period}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {b.isOverBudget && (
                      <Badge variant="rose"><AlertTriangle className="h-3 w-3" /> {t('audio.overExpenseBadge')}</Badge>
                    )}
                    {b.hasDueItems && (
                      <Badge variant="amber">{t('audio.dueBadge')}: {formatCurrency(b.dueAmount || '0', b.currency)}</Badge>
                    )}
                    {!b.hasDueItems && b.isPendingUnspent && (
                      <Badge variant="amber">{t('audio.pendingDueBadge')}</Badge>
                    )}
                    {!b.isOverBudget && !b.hasDueItems && !b.isPendingUnspent && <Badge variant="emerald">On Track</Badge>}
                  </div>
                </div>
                <div className="mt-4">
                  <div className="mb-1.5 flex justify-between text-xs font-bold">
                    <span>Spent: {formatCurrency(b.spentAmount, b.currency)}</span>
                    <span>Limit: {formatCurrency(b.limitAmount, b.currency)}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div className={`h-full rounded-full ${b.isOverBudget ? 'bg-rose-500' : 'bg-indigo-600'}`} style={{ width: `${Math.min(100, b.usedPercentage)}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">Remaining: {formatCurrency(b.remainingAmount, b.currency)} ({b.usedPercentage}%)</p>
                </div>
              </AppCard>
            ))}
          </div>
          {budgets.length === 0 && <EmptyState icon={BarChart as unknown as React.ComponentType<{ className?: string }>} title="No budgets yet" description="Set a monthly category limit or overall wallet limit." />}
        </div>
      )}

      {tab === 'categories' && (
        <AppCard title="Income & Expense Categories" action={<button type="button" onClick={() => setCatModalOpen(true)} className="ui-btn-primary h-9 text-xs"><Plus className="h-3.5 w-3.5" /> New</button>}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <div key={c.id} className="app-subcard flex items-center justify-between p-3">
                <div className="flex items-center gap-2.5">
                  <span className="h-4 w-4 rounded-full" style={{ backgroundColor: c.color }} />
                  <span className="text-sm font-bold text-slate-900 dark:text-white">{c.name}</span>
                </div>
                <Badge variant={c.type === 'INCOME' ? 'emerald' : 'indigo'}>{c.type}</Badge>
              </div>
            ))}
          </div>
        </AppCard>
      )}

      <Modal open={txModalOpen} onClose={() => setTxModalOpen(false)} title={t('finance.addTx')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <div className="grid grid-cols-2 gap-2">
            {(['EXPENSE', 'INCOME'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setTxForm({ ...txForm, direction: dir })}
                className={`h-10 rounded-xl text-xs font-bold ${
                  txForm.direction === dir ? (dir === 'INCOME' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white') : 'ui-btn-secondary'
                }`}
              >
                {dir}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('finance.amountLabel')} ({currency})</label>
              <input type="number" step="0.01" value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} placeholder="0.00" className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('finance.modeLabel')}</label>
              <select value={txForm.paymentMode} onChange={(e) => setTxForm({ ...txForm, paymentMode: e.target.value })} className="ui-select">
                {['UPI', 'CASH', 'BANK', 'CARD', 'WALLET', 'OTHER'].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('finance.titleLabel')}</label>
            <input type="text" value={txForm.title} onChange={(e) => setTxForm({ ...txForm, title: e.target.value })} placeholder={t('finance.titlePlaceholder')} className="ui-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('finance.categoryLabel')}</label>
              <select value={txForm.categoryId} onChange={(e) => setTxForm({ ...txForm, categoryId: e.target.value })} className="ui-select">
                <option value="">--</option>
                {categories.filter((c) => c.type === 'BOTH' || c.type === txForm.direction).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('finance.merchantLabel')}</label>
              <input type="text" value={txForm.merchant} onChange={(e) => setTxForm({ ...txForm, merchant: e.target.value })} placeholder={t('finance.optionalPlaceholder')} className="ui-input" />
            </div>
          </div>
          {txForm.direction === 'EXPENSE' && (
            <div className="grid grid-cols-2 gap-2">
              {(['PAID', 'DUE'] as const).map((ps) => (
                <button
                  key={ps}
                  type="button"
                  onClick={() => setTxForm({ ...txForm, paymentStatus: ps })}
                  className={`h-9 rounded-xl text-xs font-bold ${
                    txForm.paymentStatus === ps
                      ? ps === 'DUE'
                        ? 'bg-amber-600 text-white'
                        : 'bg-emerald-600 text-white'
                      : 'ui-btn-secondary'
                  }`}
                >
                  {ps === 'PAID' ? t('audio.paidBadge') : t('audio.dueBadge')}
                </button>
              ))}
            </div>
          )}
          <div className="app-subcard p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <span className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                {uploadingReceipt ? 'Uploading receipt...' : txForm.attachmentName || t('audio.attachReceiptLabel')}
              </span>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleTxReceiptUpload(file);
                }}
                className="hidden"
              />
              <span className="rounded-lg bg-indigo-100 px-2.5 py-1 text-[11px] text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                Browse
              </span>
            </label>
          </div>
          <input type="datetime-local" value={txForm.occurredLocal} onChange={(e) => setTxForm({ ...txForm, occurredLocal: e.target.value })} className="ui-input" />
          <div className="app-subcard space-y-2 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <input type="checkbox" checked={txForm.withFollowUpAlarm} onChange={(e) => setTxForm({ ...txForm, withFollowUpAlarm: e.target.checked })} />
              <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('finance.followUpCheck')}
            </label>
            {txForm.withFollowUpAlarm && (
              <input type="datetime-local" value={txForm.reminderLocal} onChange={(e) => setTxForm({ ...txForm, reminderLocal: e.target.value })} className="ui-input h-9 text-xs" />
            )}
          </div>
          <button type="button" disabled={createTxMutation.isPending || !txForm.amount || !txForm.title} onClick={() => createTxMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {createTxMutation.isPending ? t('common.saving') : t('finance.recordBtn')}
          </button>
        </div>
      </Modal>

      <Modal open={budgetModalOpen} onClose={() => setBudgetModalOpen(false)} title="Monthly Budget">
        <div className="space-y-4">
          <input type="text" value={budgetForm.name} onChange={(e) => setBudgetForm({ ...budgetForm, name: e.target.value })} placeholder="Budget Name" className="ui-input" />
          <select value={budgetForm.categoryId} onChange={(e) => setBudgetForm({ ...budgetForm, categoryId: e.target.value })} className="ui-select">
            <option value="">All Expense Categories</option>
            {categories.filter((c) => c.type !== 'INCOME').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input type="number" step="0.01" value={budgetForm.limitAmount} onChange={(e) => setBudgetForm({ ...budgetForm, limitAmount: e.target.value })} placeholder={`Limit (${currency})`} className="ui-input" />
          <button type="button" disabled={!budgetForm.name || !budgetForm.limitAmount} onClick={() => createBudgetMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            Save Budget
          </button>
        </div>
      </Modal>

      <Modal open={catModalOpen} onClose={() => setCatModalOpen(false)} title="New Category">
        <div className="space-y-4">
          <input type="text" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder="Category Name" className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <select value={catForm.type} onChange={(e) => setCatForm({ ...catForm, type: e.target.value as 'INCOME' | 'EXPENSE' | 'BOTH' })} className="ui-select">
              <option value="EXPENSE">Expense</option>
              <option value="INCOME">Income</option>
              <option value="BOTH">Both</option>
            </select>
            <input type="color" value={catForm.color} onChange={(e) => setCatForm({ ...catForm, color: e.target.value })} className="ui-input p-1" />
          </div>
          <button type="button" disabled={!catForm.name} onClick={() => createCategoryMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            Create Category
          </button>
        </div>
      </Modal>
    </div>
  );
}
