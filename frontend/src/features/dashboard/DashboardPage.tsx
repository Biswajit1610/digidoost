import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  HandCoins,
  HeartHandshake,
  Lock,
  MapPin,
  Minus,
  Moon,
  Phone,
  Pill,
  Plus,
  ShieldAlert,
  Smartphone,
  Users,
  Utensils,
  Wallet,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useTheme } from '../../app/ThemeContext';
import { AppCard, Badge } from '../../components/ui/Primitives';
import { getChartTooltipStyle } from '../../components/charts/chartTheme';
import { buildPhoneCallUrl, buildUpiPayUrl, buildWhatsAppUrl } from '../../hooks/useMobileCapabilities';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { formatCurrency, formatDateTime, formatTimeOnly } from '../../utils/format';
import { DayTimelineItem, MonthlyWalletSummary, ReminderItem, TaskItem } from '../../types';
import { ModernHeroAndHub } from './ModernHeroAndHub';
import { DailyTasksFlash } from '../../components/dashboard/DailyTasksFlash';

interface DashboardOverview {
  timezone: string;
  todayDate: string;
  persona?: { name: string; style: string; avatarStyle: string } | null;
  unreadNotifications: number;
  upcomingReminders: ReminderItem[];
  pendingTasks: TaskItem[];
  completedTasksCount: number;
  productivityPct: number;
  todayEvents: Array<{ id: string; title: string; startsAt: string; endsAt: string; location?: string | null; color: string }>;
  routines: {
    items: Array<{
      id: string;
      title: string;
      type: string;
      targetTime: string;
      doseTimes?: string[];
      doseLogs?: Record<string, { status: string }>;
      targetValue?: string | null;
      logs: Array<{ status: string }>;
    }>;
    completedToday: number;
    totalActive: number;
  };
  todayMedicines?: Array<{
    id: string;
    title: string;
    targetTime: string;
    doseTimes?: string[];
    doseLogs?: Record<string, { status: string }>;
    targetValue?: string | null;
    logs: Array<{ status: string }>;
  }>;
  todayTimeline?: DayTimelineItem[];
  contactConnection?: {
    totalContacts: number;
    connectedCount: number;
    notConnectedCount: number;
  };
  finance: {
    locked?: boolean;
    currency: string;
    overall: { totalBalance: string; totalIncome: string; totalExpense: string };
    currentMonth: { income: string; expense: string; net: string; savingsRatePct: number };
    today?: { date: string; income: string; expense: string; net: string };
    monthlyWallet?: MonthlyWalletSummary;
    healthScore: { score: number; grade: string };
    categoryBreakdown: Array<{ name: string; color: string; amount: number; percentage: number }>;
    monthlyCashFlow: Array<{ label: string; income: number; expense: number; net: number }>;
  };
  debts: {
    totalLentOutstanding: string;
    totalBorrowedOutstanding: string;
    netReceivable: string;
  };
  recentNotes?: Array<{ id: string; title: string; content: string; category: string; forDate?: string | null; contact?: { id: string; name: string } | null; updatedAt: string }>;
  dailySummary: string;
}

interface PaBriefingData {
  timezone: string;
  localTimeFormatted: string;
  greeting: string;
  assistantName: string;
  savedContactsCount: number;
  pillars: {
    whenToEat: { headline: string; tip: string; completedCount: number; totalCount: number };
    whenToSleep: { headline: string; tip: string };
    whomToPay: {
      payables: Array<{
        id: string;
        contactName: string;
        phone: string | null;
        upiId: string | null;
        amountOutstanding: number;
        title: string;
      }>;
      receivables: Array<{ id: string; contactName: string; amountOutstanding: number }>;
      totalPayable: number;
      totalReceivable: number;
    };
    whereToGo: Array<{
      id: string;
      title: string;
      location: string;
      startsAt: string;
      mapsUrl: string | null;
    }>;
    whatToDoAndAvoid: {
      doList: Array<{ id: string; title: string; priority: string }>;
      avoidList: string[];
    };
  };
}

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const { user } = useAuth();
  const financeLocked = user?.entitlements?.features?.finance === false;
  const { resolvedTheme } = useTheme();
  const navigate = useNavigate();
  const tooltipStyle = getChartTooltipStyle(resolvedTheme);
  const queryClient = useQueryClient();

  const [quickTitle, setQuickTitle] = useState('');
  const [quickAlarmAt, setQuickAlarmAt] = useState('');
  const [quickNotice, setQuickNotice] = useState<string | null>(null);
  const [chartType, setChartType] = useState<'area' | 'line' | 'bar'>('area');

  // Inline Monthly Limit & Daily Expense/Income form on Home
  const [limitEditVal, setLimitEditVal] = useState('');
  const [quickTxDir, setQuickTxDir] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [quickTxAmt, setQuickTxAmt] = useState('');
  const [quickTxTitle, setQuickTxTitle] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-overview'],
    queryFn: async () => {
      const res = await api.get('/dashboard/overview');
      return res.data.data as DashboardOverview;
    },
  });

  const { data: paBriefing } = useQuery({
    queryKey: ['pa-briefing'],
    queryFn: async () => {
      const res = await api.get('/dashboard/pa-briefing');
      return res.data.data as PaBriefingData;
    },
  });

  const nowYM = useMemo(() => {
    const base = data?.todayDate || new Date().toISOString().slice(0, 10);
    const [y, m] = base.split('-').map((n) => parseInt(n, 10));
    return { year: y, month: m };
  }, [data?.todayDate]);

  const { data: monthOverview } = useQuery({
    queryKey: ['calendar-month', nowYM.year, nowYM.month],
    queryFn: async () => {
      const res = await api.get('/calendar/month', { params: { year: nowYM.year, month: nowYM.month } });
      return res.data.data as {
        monthLabel: string;
        days: Record<string, { date: string; totalItems: number; expenseTotal: number }>;
      };
    },
  });

  const invalidateDashboardAll = () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    queryClient.invalidateQueries({ queryKey: ['pa-briefing'] });
    queryClient.invalidateQueries({ queryKey: ['finance-report'] });
    queryClient.invalidateQueries({ queryKey: ['finance-daily'] });
    queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['notes'] });
    queryClient.invalidateQueries({ queryKey: ['reminders'] });
    queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    queryClient.invalidateQueries({ queryKey: ['medicines'] });
    queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
    queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
  };

  const quickNoteMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/notes', {
        title: quickTitle.trim(),
        content: quickTitle.trim(),
        category: quickAlarmAt ? 'Alarm' : 'General',
        forDate: data?.todayDate || null,
        reminderAt: quickAlarmAt ? new Date(quickAlarmAt).toISOString() : null,
        reminderPriority: 'HIGH',
      });
    },
    onSuccess: () => {
      setQuickTitle('');
      setQuickAlarmAt('');
      setQuickNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setQuickNotice(null), 3500);
      invalidateDashboardAll();
    },
  });

  const saveLimitMutation = useMutation({
    mutationFn: async () => {
      await api.put('/finance/monthly-limit', { limitAmount: limitEditVal });
    },
    onSuccess: () => {
      setLimitEditVal('');
      setQuickNotice(t('finance.limitUpdated'));
      setTimeout(() => setQuickNotice(null), 3500);
      invalidateDashboardAll();
    },
  });

  const quickTxMutation = useMutation({
    mutationFn: async () => {
      await api.post('/finance/transactions', {
        direction: quickTxDir,
        amount: quickTxAmt,
        title: quickTxTitle.trim(),
        paymentMode: 'CASH',
      });
    },
    onSuccess: () => {
      setQuickTxAmt('');
      setQuickTxTitle('');
      setQuickNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setQuickNotice(null), 3500);
      invalidateDashboardAll();
    },
  });

  const toggleTaskMutation = useMutation({
    mutationFn: async (task: TaskItem) => {
      await api.patch(`/tasks/${task.id}`, { status: task.status === 'COMPLETED' ? 'TODO' : 'COMPLETED' });
    },
    onSuccess: invalidateDashboardAll,
  });

  const completeReminderMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/reminders/${id}/complete`);
    },
    onSuccess: invalidateDashboardAll,
  });

  const snoozeReminderMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/reminders/${id}/snooze`, { snoozeMinutes: 15 });
    },
    onSuccess: invalidateDashboardAll,
  });

  const toggleRoutineMutation = useMutation({
    mutationFn: async ({ id, done, doseTime }: { id: string; done: boolean; doseTime?: string }) => {
      await api.post(`/routines/${id}/log`, { logDate: data?.todayDate, doseTime, status: done ? 'SKIPPED' : 'COMPLETED' });
    },
    onSuccess: invalidateDashboardAll,
  });

  const handleQuickNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || quickNoteMutation.isPending) return;
    quickNoteMutation.mutate();
  };

  const currency = data?.finance.currency || user?.preferences?.currency || 'INR';
  const tz = data?.timezone || user?.preferences?.timezone || 'Asia/Kolkata';
  const firstName = user?.profile?.firstName || user?.profile?.displayName?.split(' ')[0] || t('common.friendLabel');

  const miniMonthCells = useMemo(() => {
    const first = new Date(nowYM.year, nowYM.month - 1, 1);
    const startBlank = first.getDay();
    const daysInMonth = new Date(nowYM.year, nowYM.month, 0).getDate();
    const cells: Array<{ dateStr: string; dayNum: number } | null> = [];
    for (let i = 0; i < startBlank; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateStr: `${nowYM.year}-${String(nowYM.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  }, [nowYM]);

  if (isLoading || !data) {
    return (
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="app-card h-36 animate-pulse" />
        ))}
        <div className="app-card h-72 animate-pulse sm:col-span-2 lg:col-span-4" />
      </div>
    );
  }

  const healthScore = data.finance.healthScore.score;
  const strokeDash = 2 * Math.PI * 34;
  const strokeOffset = strokeDash - (strokeDash * healthScore) / 100;
  const wallet = data.finance.monthlyWallet;
  const todayFinance = data.finance.today;
  const medicinesList = data.todayMedicines ?? data.routines.items.filter((r) => r.type === 'MEDICINE');
  const timelineList = data.todayTimeline ?? [];

  const readinessTotal = data.routines.totalActive + data.pendingTasks.length + data.completedTasksCount;
  const readinessDone = data.routines.completedToday + data.completedTasksCount;
  const readinessPct = readinessTotal > 0 ? Math.round((readinessDone / readinessTotal) * 100) : 100;

  const savePhraseAsNote = async (phraseText: string, tag: string) => {
    await api.post('/notes', {
      title: `Daily Thought (${tag})`,
      content: phraseText,
      category: tag || 'General',
      forDate: data.todayDate,
    });
    setQuickNotice('Phrase saved to your Notes!');
    setTimeout(() => setQuickNotice(null), 3000);
    invalidateDashboardAll();
  };

  return (
    <div className="space-y-6">
      {/* Daily Task Top Card (shows first open task with Done/Update OR quick-add prompt when empty) */}
      <DailyTasksFlash
        todayDate={data.todayDate}
        timelineItems={timelineList}
        pendingTasks={data.pendingTasks}
        medicinesCount={medicinesList.length}
        onRefresh={invalidateDashboardAll}
      />

      {/* Modern Hero Banner, Readiness Ring, Utilities, Editable Phrases Carousel & 1-Tap Life Hub */}
      <ModernHeroAndHub
        firstName={firstName}
        todayDate={data.todayDate}
        timezone={tz}
        readinessPct={readinessPct}
        completedSummary={`${data.routines.completedToday}/${data.routines.totalActive} routines • ${data.completedTasksCount}/${data.completedTasksCount + data.pendingTasks.length} tasks`}
        quickTitle={quickTitle}
        quickAlarmAt={quickAlarmAt}
        quickNotice={quickNotice}
        quickPending={quickNoteMutation.isPending}
        onChangeQuickTitle={setQuickTitle}
        onChangeQuickAlarmAt={setQuickAlarmAt}
        onSubmitQuickNote={handleQuickNoteSubmit}
        onQuickSavePhrase={(text, tag) => void savePhraseAsNote(text, tag)}
        onQuickTxSaved={(msg) => {
          setQuickNotice(msg);
          setTimeout(() => setQuickNotice(null), 3000);
          invalidateDashboardAll();
        }}
      />

      {/* SECTION 1 (NOTES FIRST) + DAILY EXPENSE TRACKER & MONTHLY LIMIT WALLET */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Notes & Digital Diary Card */}
        <AppCard className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <BookOpen className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              {t('nav.notes')}
            </h2>
            <div className="flex items-center gap-2">
              <Link to="/diary" className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300">
                📔 {lang === 'bn' ? 'ডায়েরি' : 'Diary'}
              </Link>
              <Link to="/notes" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('common.viewAll')} →
              </Link>
            </div>
          </div>
          <div className="space-y-2">
            {(data.recentNotes ?? []).slice(0, 4).map((n) => (
              <div key={n.id} className="app-subcard p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate font-bold text-slate-900 dark:text-white">{n.title}</span>
                  <div className="flex items-center gap-1">
                    {n.contact && <Badge variant="teal">To: {n.contact.name}</Badge>}
                    <Badge variant="indigo">{n.forDate || n.category}</Badge>
                  </div>
                </div>
                {n.content && n.content !== n.title && (
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-600 dark:text-slate-300">{n.content}</p>
                )}
              </div>
            ))}
            {(!data.recentNotes || data.recentNotes.length === 0) && (
              <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">{t('notes.emptyDesc')}</p>
            )}
          </div>
        </AppCard>

        {/* Daily Expense Tracker + Monthly Limit Wallet (or Locked Card on Free Plan) */}
        {financeLocked || data.finance.locked ? (
          <AppCard className="flex flex-col justify-between border-amber-300/90 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/30 lg:col-span-7">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
                <Lock className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  {t('finance.monthlyLimitTitle')}
                </p>
                <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                  {lang === 'bn'
                    ? 'ফিন্যান্সিয়াল ওয়ালেট ফ্রি প্ল্যানে লক করা আছে'
                    : lang === 'hi'
                    ? 'फाइनेंशियल वॉलेट फ्री प्लान में लॉक है'
                    : 'Financial Wallet is Locked on Free Plan'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {lang === 'bn'
                    ? 'মাসিক বাজেট, আয়-খরচ খাতা ও দেনা-পাওনা ব্যবহার করতে পেইড প্ল্যান নিন বা অ্যাডমিন প্যানেল থেকে আনলক করুন।'
                    : lang === 'hi'
                    ? 'मासिक बजट, आय-व्यय खाता और लेन-देन के लिए प्लान अपग्रेड करें या एडमिन से अनलॉक कराएं।'
                    : 'Monthly wallet, income/expense khata & debt ledger unlock on Paid plans (or can be unlocked anytime from Admin Panel).'}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 pt-3 dark:border-amber-800/60">
              {data.contactConnection && (
                <Link to="/circle" className="inline-flex items-center gap-2 text-xs font-bold text-indigo-700 hover:underline dark:text-indigo-300">
                  <Users className="h-4 w-4" />
                  <span>
                    Contact → Connection: <strong>{data.contactConnection.connectedCount}</strong>/{data.contactConnection.totalContacts} Connected
                  </span>
                </Link>
              )}
              <Link to="/settings" className="ui-btn-primary h-9 px-4 text-xs">
                <Lock className="h-3.5 w-3.5" /> {lang === 'bn' ? 'প্ল্যান ও আনলক দেখুন' : 'Unlock Wallet'}
              </Link>
            </div>
          </AppCard>
        ) : (
        <AppCard className="border-indigo-200 dark:border-indigo-800/70 lg:col-span-7">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-indigo-700 dark:text-indigo-300">
                <Wallet className="h-4 w-4" /> {t('finance.monthlyLimitTitle')}
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                <span className={`text-2xl font-extrabold sm:text-3xl ${wallet?.isOverLimit ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {formatCurrency(wallet?.remainingWallet ?? data.finance.overall.totalBalance, currency)}
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t('dashboard.remainingFromLimit')} ({formatCurrency(wallet?.monthlyLimit ?? '0', currency)})
                </span>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!limitEditVal || Number(limitEditVal) < 0) return;
                saveLimitMutation.mutate();
              }}
              className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap"
            >
              <input
                type="number"
                step="0.01"
                value={limitEditVal}
                onChange={(e) => setLimitEditVal(e.target.value)}
                placeholder={t('finance.setLimitLabel')}
                className="ui-input h-9 w-48 text-xs sm:w-52"
              />
              <button
                type="submit"
                disabled={!limitEditVal || saveLimitMutation.isPending}
                className="ui-btn-primary h-9 shrink-0 whitespace-nowrap px-3.5 text-xs"
              >
                {t('finance.setLimitBtn')}
              </button>
            </form>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="app-subcard p-2.5">
              <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">{t('dashboard.todayExpenseMinus')}</span>
              <p className="mt-0.5 text-base font-extrabold text-rose-600 dark:text-rose-400">
                −{formatCurrency(todayFinance?.expense ?? '0', currency)}
              </p>
            </div>
            <div className="app-subcard p-2.5">
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{t('dashboard.todayIncomePlus')}</span>
              <p className="mt-0.5 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                +{formatCurrency(todayFinance?.income ?? '0', currency)}
              </p>
            </div>
            <div className="app-subcard p-2.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('dashboard.monthlyExpense')}</span>
              <p className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-white">
                −{formatCurrency(data.finance.currentMonth.expense, currency)}
              </p>
            </div>
            <div className="app-subcard p-2.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('dashboard.monthlyIncome')}</span>
              <p className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-white">
                +{formatCurrency(data.finance.currentMonth.income, currency)}
              </p>
            </div>
          </div>

          {/* Inline Minus Expense / Plus Income Writer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickTxAmt || !quickTxTitle.trim() || quickTxMutation.isPending) return;
              quickTxMutation.mutate();
            }}
            className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-700 sm:flex-row sm:items-center"
          >
            <div className="inline-flex shrink-0 rounded-xl border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setQuickTxDir('EXPENSE')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                  quickTxDir === 'EXPENSE' ? 'bg-rose-600 text-white' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                <Minus className="mr-0.5 inline h-3 w-3" /> {t('dashboard.quickSpendBtn')}
              </button>
              <button
                type="button"
                onClick={() => setQuickTxDir('INCOME')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                  quickTxDir === 'INCOME' ? 'bg-emerald-600 text-white' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                <Plus className="mr-0.5 inline h-3 w-3" /> {t('dashboard.quickAddMoneyBtn')}
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              value={quickTxAmt}
              onChange={(e) => setQuickTxAmt(e.target.value)}
              placeholder="₹"
              className="ui-input h-9 w-full text-xs sm:w-28"
            />
            <input
              type="text"
              value={quickTxTitle}
              onChange={(e) => setQuickTxTitle(e.target.value)}
              placeholder={t('finance.titlePlaceholder')}
              className="ui-input h-9 flex-1 text-xs"
            />
            <button
              type="submit"
              disabled={!quickTxAmt || !quickTxTitle.trim() || quickTxMutation.isPending}
              className="ui-btn-primary h-9 shrink-0 px-3.5 text-xs"
            >
              {t('common.save')}
            </button>
          </form>
        </AppCard>
        )}
      </div>

      {/* SECTION 2: DAILY ROUTINES (MOVED UP!) + TODAY'S MEDICINES + FULL DAY SCHEDULE */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Daily Routines Card — Promoted to Top Section for Daily Visibility */}
        <AppCard className="border-teal-200/80 dark:border-teal-800/60 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              {t('dashboard.dailyRoutinesTitle')} ({data.routines.completedToday}/{data.routines.totalActive})
            </h2>
            <Link to="/routines" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              {t('common.viewAll')}
            </Link>
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {data.routines.items.length > 0 ? (
              data.routines.items.slice(0, 6).map((r) => {
                const done = r.logs.some((l) => l.status === 'COMPLETED');
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleRoutineMutation.mutate({ id: r.id, done })}
                    className="app-subcard flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:border-indigo-400"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" /> : <Circle className="h-4 w-4 shrink-0 text-slate-400" />}
                      <span className={`truncate text-sm font-medium ${done ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'}`}>
                        {r.title}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-slate-600 dark:text-slate-300">{r.targetTime}</span>
                  </button>
                );
              })
            ) : (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('dashboard.noTimelineToday')}</p>
            )}
          </div>
          {data.todayEvents.length > 0 && (
            <div className="mt-3 border-t border-slate-200 pt-2.5 dark:border-slate-700">
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                <Bell className="h-3.5 w-3.5" /> {t('dashboard.todayEventsTitle')}
              </p>
              <div className="space-y-1">
                {data.todayEvents.slice(0, 3).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between text-xs">
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{ev.title}</span>
                    <span className="shrink-0 text-slate-500 dark:text-slate-400">{formatTimeOnly(ev.startsAt, tz)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </AppCard>

        {/* Medicines Card */}
        <AppCard className="lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <Pill className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              {t('dashboard.medicinesCardTitle')}
            </h2>
            <Link to="/medicines" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              {t('dashboard.manageMedicines')}
            </Link>
          </div>
          <div className="space-y-2">
            {medicinesList.length > 0 ? (
              medicinesList.map((med) => {
                const slots = med.doseTimes && med.doseTimes.length > 0 ? med.doseTimes : [med.targetTime];
                const allDone = slots.every((s) => (med.doseLogs?.[s]?.status || (slots.length === 1 ? med.logs[0]?.status : undefined)) === 'COMPLETED');
                return (
                  <div key={med.id} className="app-subcard space-y-2 p-2.5">
                    <div className="min-w-0">
                      <p className={`truncate text-xs font-bold ${allDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                        {med.title}
                      </p>
                      {med.targetValue && (
                        <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">{med.targetValue}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {slots.map((slot) => {
                        const slotDone = (med.doseLogs?.[slot]?.status || (slots.length === 1 ? med.logs[0]?.status : undefined)) === 'COMPLETED';
                        return (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => toggleRoutineMutation.mutate({ id: med.id, done: slotDone, doseTime: slot })}
                            className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                              slotDone ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                            }`}
                          >
                            {slot} {slotDone ? '✓' : t('medicines.takenBtn')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('dashboard.noMedicinesToday')}
                <div className="mt-2">
                  <Link to="/medicines" className="font-bold text-indigo-600 dark:text-indigo-400">
                    + {t('medicines.addMedicine')}
                  </Link>
                </div>
              </div>
            )}
          </div>
        </AppCard>

        {/* Full Day Chronological Schedule (Morning to Night) */}
        <AppCard className="lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              {t('dashboard.todayFullTitle')}
            </h2>
            <Link to={`/calendar?date=${data.todayDate}`} className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              {t('common.details')}
            </Link>
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {timelineList.length > 0 ? (
              timelineList.map((item) => (
                <div key={item.id} className="app-subcard flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded-lg bg-indigo-100 px-2 py-0.5 text-[11px] font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                      {item.timeLabel}
                    </span>
                    <span className={`truncate font-bold ${item.status === 'COMPLETED' ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                      {item.title}
                    </span>
                  </div>
                  <Badge variant={item.kind === 'MEDICINE' ? 'rose' : 'indigo'}>{item.kind}</Badge>
                </div>
              ))
            ) : (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t('dashboard.noTimelineToday')}</p>
            )}
          </div>
        </AppCard>

        {/* Clickable Mini Month Calendar */}
        <AppCard className="lg:col-span-4">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900 dark:text-white">
                <CalendarDays className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                {monthOverview?.monthLabel || t('dashboard.monthCalendarTitle')}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{t('dashboard.clickDateHint')}</p>
            </div>
            <Link to="/calendar" className="shrink-0 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              {t('dashboard.openDayCalendar')}
            </Link>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold">
            {(t('calendar.weekdaysShort', { returnObjects: true }) as string[]).map((d, idx) => (
              <div key={`wd-${idx}`} className="py-0.5 text-slate-500 dark:text-slate-400">{d}</div>
            ))}
            {miniMonthCells.map((cell, i) => {
              if (!cell) return <div key={`b-${i}`} />;
              const info = monthOverview?.days[cell.dateStr];
              const isToday = cell.dateStr === data.todayDate;
              const marked = (info?.totalItems ?? 0) > 0;
              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => navigate(`/calendar?date=${cell.dateStr}`)}
                  className={`relative flex h-8 flex-col items-center justify-center rounded-lg text-xs font-bold transition ${
                    isToday
                      ? 'bg-indigo-600 text-white shadow'
                      : marked
                      ? 'bg-indigo-100 text-indigo-900 hover:bg-indigo-200 dark:bg-indigo-950 dark:text-indigo-200'
                      : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {cell.dayNum}
                  {marked && !isToday && (
                    <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                  )}
                </button>
              );
            })}
          </div>
        </AppCard>
      </div>

      {/* All-Day Friend & Companion 5 Pillars */}
      {paBriefing && (
        <AppCard>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                <HeartHandshake className="h-3.5 w-3.5" /> {t('dashboard.paBadge')} ({paBriefing.assistantName})
              </span>
              <h2 className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-white">
                {paBriefing.greeting} — {paBriefing.localTimeFormatted}
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/mobile-hub" className="ui-btn-secondary text-xs">
                <Smartphone className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                {t('dashboard.phonebookBtn')} ({paBriefing.savedContactsCount})
              </Link>
              <Link to="/notes" className="ui-btn-primary text-xs">
                <BookOpen className="h-3.5 w-3.5" /> {t('nav.notes')}
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="app-subcard flex flex-col justify-between p-3.5">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <Utensils className="h-4 w-4" /> {t('dashboard.whenEat')}
                </p>
                <p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
                  {paBriefing.pillars.whenToEat.headline}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{paBriefing.pillars.whenToEat.tip}</p>
              </div>
              <Link to="/routines" className="mt-3 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('dashboard.eatLink').replace(' →', '')} ({paBriefing.pillars.whenToEat.completedCount}/{paBriefing.pillars.whenToEat.totalCount}) →
              </Link>
            </div>

            <div className="app-subcard flex flex-col justify-between p-3.5">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                  <Moon className="h-4 w-4" /> {t('dashboard.whenSleep')}
                </p>
                <p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
                  {paBriefing.pillars.whenToSleep.headline}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{paBriefing.pillars.whenToSleep.tip}</p>
              </div>
              <Link to="/reminders" className="mt-3 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('dashboard.sleepLink')}
              </Link>
            </div>

            <div className="app-subcard flex flex-col justify-between p-3.5">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  <HandCoins className="h-4 w-4" /> {t('dashboard.whomPay')}
                </p>
                {paBriefing.pillars.whomToPay.payables[0] ? (
                  <div className="mt-2">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {t('dashboard.owePrefix')} {paBriefing.pillars.whomToPay.payables[0].contactName} —{' '}
                      {formatCurrency(paBriefing.pillars.whomToPay.payables[0].amountOutstanding, currency)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {paBriefing.pillars.whomToPay.payables[0].upiId && (
                        <a
                          href={buildUpiPayUrl({
                            vpa: paBriefing.pillars.whomToPay.payables[0].upiId,
                            payeeName: paBriefing.pillars.whomToPay.payables[0].contactName,
                            amount: paBriefing.pillars.whomToPay.payables[0].amountOutstanding,
                            note: paBriefing.pillars.whomToPay.payables[0].title,
                          })}
                          className="rounded-lg bg-violet-600 px-2 py-1 text-[11px] font-bold text-white"
                        >
                          {t('common.upiPay')}
                        </a>
                      )}
                      {paBriefing.pillars.whomToPay.payables[0].phone && (
                        <>
                          <a
                            href={buildPhoneCallUrl(paBriefing.pillars.whomToPay.payables[0].phone)}
                            className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white"
                          >
                            <Phone className="mr-0.5 inline h-3 w-3" /> {t('common.call')}
                          </a>
                          <a
                            href={buildWhatsAppUrl(
                              paBriefing.pillars.whomToPay.payables[0].phone,
                              `${paBriefing.pillars.whomToPay.payables[0].contactName}: ₹${paBriefing.pillars.whomToPay.payables[0].amountOutstanding}`
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white"
                          >
                            {t('common.whatsapp')}
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                    {t('dashboard.noDebtText')} {formatCurrency(paBriefing.pillars.whomToPay.totalReceivable, currency)}
                  </p>
                )}
              </div>
              <Link to="/debts" className="mt-3 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('dashboard.debtLink')}
              </Link>
            </div>

            <div className="app-subcard flex flex-col justify-between p-3.5">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                  <MapPin className="h-4 w-4" /> {t('dashboard.whereGo')}
                </p>
                {paBriefing.pillars.whereToGo[0] ? (
                  <div className="mt-2 space-y-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{paBriefing.pillars.whereToGo[0].location}</p>
                    <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                      {paBriefing.pillars.whereToGo[0].title} ({formatTimeOnly(paBriefing.pillars.whereToGo[0].startsAt, tz)})
                    </p>
                    {paBriefing.pillars.whereToGo[0].mapsUrl && (
                      <a
                        href={paBriefing.pillars.whereToGo[0].mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {t('dashboard.openMaps')}
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                    {t('dashboard.noTravelText')}
                  </p>
                )}
              </div>
              <Link to="/calendar" className="mt-3 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('dashboard.calendarLink')}
              </Link>
            </div>

            <div className="app-subcard flex flex-col justify-between p-3.5">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-300">
                  <ShieldAlert className="h-4 w-4" /> {t('dashboard.whatDo')}
                </p>
                <p className="mt-2 text-xs font-bold text-slate-900 dark:text-white">
                  {paBriefing.pillars.whatToDoAndAvoid.doList[0]
                    ? `${t('dashboard.doPrefix')} ${paBriefing.pillars.whatToDoAndAvoid.doList[0].title}`
                    : t('dashboard.allTasksDone')}
                </p>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {paBriefing.pillars.whatToDoAndAvoid.avoidList[0]}
                </p>
              </div>
              <Link to="/tasks" className="mt-3 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('dashboard.tasksLink')}
              </Link>
            </div>
          </div>
        </AppCard>
      )}

      {/* 4 Crisp KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AppCard delay={0.03}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                <Wallet className="h-4 w-4" />
              </span>
              {t('dashboard.totalBalance')}
            </span>
            <Badge variant="indigo">Net</Badge>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
            {formatCurrency(data.finance.overall.totalBalance, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {t('dashboard.savingsRate')} <strong className="text-emerald-600 dark:text-emerald-400">{data.finance.currentMonth.savingsRatePct}%</strong>
          </p>
        </AppCard>

        <AppCard delay={0.06}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                <ArrowDownLeft className="h-4 w-4" />
              </span>
              {t('dashboard.monthlyIncome')}
            </span>
            <Badge variant="emerald">Income</Badge>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
            {formatCurrency(data.finance.currentMonth.income, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {t('dashboard.totalIncome')} {formatCurrency(data.finance.overall.totalIncome, currency)}
          </p>
        </AppCard>

        <AppCard delay={0.09}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                <ArrowUpRight className="h-4 w-4" />
              </span>
              {t('dashboard.monthlyExpense')}
            </span>
            <Badge variant="rose">Expense</Badge>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
            {formatCurrency(data.finance.currentMonth.expense, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {t('dashboard.monthlyNet')} {formatCurrency(data.finance.currentMonth.net, currency)}
          </p>
        </AppCard>

        <AppCard delay={0.12}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{t('dashboard.financialHealth')}</p>
              <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">{data.finance.healthScore.grade}</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('dashboard.tasksDone')} {data.productivityPct}%</p>
            </div>
            <div className="relative flex h-20 w-20 items-center justify-center">
              <svg className="h-20 w-20 -rotate-90">
                <circle cx="40" cy="40" r="34" stroke="currentColor" strokeWidth="7" fill="none" className="text-slate-200 dark:text-slate-700" />
                <circle cx="40" cy="40" r="34" stroke="#4F46E5" strokeWidth="7" strokeLinecap="round" fill="none" strokeDasharray={strokeDash} strokeDashoffset={strokeOffset} />
              </svg>
              <span className="absolute text-base font-extrabold text-slate-900 dark:text-white">{healthScore}</span>
            </div>
          </div>
        </AppCard>
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <AppCard className="lg:col-span-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{t('dashboard.cashflowTitle')}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">{t('dashboard.cashflowSubtitle')}</p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
              {(['area', 'line', 'bar'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setChartType(mode)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold capitalize transition ${
                    chartType === mode ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartType === 'bar' ? (
                <BarChart data={data.finance.monthlyCashFlow}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="income" name="Income" fill="#4F46E5" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expense" name="Expense" fill="#0D9488" radius={[6, 6, 0, 0]} />
                </BarChart>
              ) : chartType === 'line' ? (
                <LineChart data={data.finance.monthlyCashFlow}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <Tooltip {...tooltipStyle} />
                  <Line type="monotone" dataKey="income" name="Income" stroke="#4F46E5" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="expense" name="Expense" stroke="#0D9488" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              ) : (
                <AreaChart data={data.finance.monthlyCashFlow}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <Tooltip {...tooltipStyle} />
                  <Area type="monotone" dataKey="income" name="Income" stroke="#4F46E5" strokeWidth={2.5} fill="rgba(79,70,229,0.22)" />
                  <Area type="monotone" dataKey="expense" name="Expense" stroke="#0D9488" strokeWidth={2.5} fill="rgba(13,148,136,0.18)" />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </AppCard>

        <AppCard className="lg:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{t('dashboard.categorySpendTitle')}</h2>
            <Link to="/finance" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              {t('common.details')}
            </Link>
          </div>
          {data.finance.categoryBreakdown.length > 0 ? (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.finance.categoryBreakdown} dataKey="amount" nameKey="name" innerRadius={46} outerRadius={70} paddingAngle={3}>
                      {data.finance.categoryBreakdown.map((entry) => (
                        <Cell key={entry.name} fill={entry.color || '#4F46E5'} />
                      ))}
                    </Pie>
                    <Tooltip {...tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 space-y-1.5">
                {data.finance.categoryBreakdown.slice(0, 4).map((cat) => (
                  <div key={cat.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                      {cat.name}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">{formatCurrency(cat.amount, currency)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="flex h-52 flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              {t('dashboard.noExpenseMonth')}
              <Link to="/finance" className="mt-2 font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                {t('dashboard.addExpenseLink')}
              </Link>
            </div>
          )}
        </AppCard>

        <div className="rounded-2xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-teal-700 p-6 text-white shadow-lg lg:col-span-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
            <BookOpen className="h-3.5 w-3.5" /> {data.persona?.name || t('app.name')} {t('dashboard.briefingSuffix')}
          </span>
          <h3 className="mt-4 text-lg font-extrabold">{t('dashboard.dailySummaryTitle')}</h3>
          <p className="mt-2 text-xs leading-relaxed text-indigo-50">{data.dailySummary}</p>

          {!(financeLocked || data.finance.locked) ? (
            <div className="mt-5 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-white/15 p-2.5">
                <span className="text-indigo-100">{t('dashboard.receivable')}</span>
                <p className="mt-0.5 font-bold">{formatCurrency(data.debts.totalLentOutstanding, currency)}</p>
              </div>
              <div className="rounded-xl bg-white/15 p-2.5">
                <span className="text-indigo-100">{t('dashboard.payable')}</span>
                <p className="mt-0.5 font-bold">{formatCurrency(data.debts.totalBorrowedOutstanding, currency)}</p>
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-xl bg-white/15 p-3 text-xs">
              <span className="text-indigo-100">Contact to Connection</span>
              <p className="mt-0.5 font-bold">
                {data.contactConnection?.connectedCount ?? 0} Connected / {data.contactConnection?.notConnectedCount ?? 0} Need Call
              </p>
            </div>
          )}

          <div className="mt-5 flex items-center gap-2">
            <Link to="/notes" className="flex-1 rounded-xl bg-white px-3 py-2 text-center text-xs font-bold text-indigo-700 hover:bg-indigo-50">
              {t('nav.notes')}
            </Link>
            <Link to={financeLocked || data.finance.locked ? '/circle' : '/debts'} className="rounded-xl border border-white/30 bg-white/15 px-3 py-2 text-white hover:bg-white/25">
              {financeLocked || data.finance.locked ? <Users className="h-4 w-4" /> : <HandCoins className="h-4 w-4" />}
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Operational Lists */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        <AppCard>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{t('dashboard.pendingTasksTitle')}</h2>
            <Link to="/tasks" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">{t('common.viewAll')}</Link>
          </div>
          <div className="space-y-2.5">
            {data.pendingTasks.length > 0 ? (
              data.pendingTasks.slice(0, 5).map((task) => (
                <div key={task.id} className="app-subcard flex items-center justify-between gap-2 px-3 py-2.5">
                  <button type="button" onClick={() => toggleTaskMutation.mutate(task)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                    {task.status === 'COMPLETED' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" /> : <Circle className="h-4 w-4 shrink-0 text-slate-400" />}
                    <span className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{task.title}</span>
                  </button>
                  <Badge variant={task.priority === 'URGENT' || task.priority === 'HIGH' ? 'rose' : 'amber'}>{task.priority}</Badge>
                </div>
              ))
            ) : (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('dashboard.allTasksDone')}</p>
            )}
          </div>
        </AppCard>

        <AppCard className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{t('dashboard.upcomingAlarmsTitle')}</h2>
            <Link to="/reminders" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">{t('common.manage')}</Link>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {data.upcomingReminders.length > 0 ? (
              data.upcomingReminders.slice(0, 6).map((rem) => (
                <div key={rem.id} className="app-subcard p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{rem.title}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                        <Clock className="h-3.5 w-3.5" /> {formatDateTime(rem.snoozedUntil || rem.scheduledAt, tz)}
                      </p>
                    </div>
                    <Badge variant="indigo">{rem.category}</Badge>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => completeReminderMutation.mutate(rem.id)}
                      className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                    >
                      {t('common.done')}
                    </button>
                    <button
                      type="button"
                      onClick={() => snoozeReminderMutation.mutate(rem.id)}
                      className="ui-btn-secondary px-2.5 py-1 text-[11px]"
                    >
                      +15m
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="col-span-full py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('dashboard.noUpcomingAlarms')}
                <div className="mt-2">
                  <Link to="/reminders" className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400">
                    <Plus className="h-3.5 w-3.5" /> {t('dashboard.addAlarmLink')}
                  </Link>
                </div>
              </div>
            )}
          </div>
        </AppCard>
      </div>
    </div>
  );
}
