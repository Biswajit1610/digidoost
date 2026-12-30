import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Palette,
  Search,
  Tag,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Bar, BarChart, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AiKeysTab } from './components/AiKeysTab';
import { CmsTab } from './components/CmsTab';
import { DataExplorerTab } from './components/DataExplorerTab';
import { CouponsTab, PaymentsTab, PlansTab } from './components/PlansAndPaymentsTab';
import { ReferralsTab, UsersTab } from './components/UsersAndReferralsTab';
import { adminApi, extractAdminError, getAdminToken, setAdminToken } from './services/adminApi';
import {
  downloadUserDossier,
  exportToCsv,
  exportToExcel,
  exportToPdfReport,
  formatInr,
  formatShortDate,
} from './utils/exportReports';

type TabKey =
  | 'analytics'
  | 'plans'
  | 'payments'
  | 'users'
  | 'coupons'
  | 'referrals'
  | 'ai'
  | 'cms'
  | 'data'
  | 'audit';

interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
}

interface AnalyticsPayload {
  kpis: {
    totalUsers: number;
    activePaid: number;
    trialActive: number;
    expiredCount: number;
    suspendedUsers: number;
    expiring7d: number;
    expiring30d: number;
    conversionRatePct: number;
    arpuInr: string;
    totalRevenueInr: string;
    monthRevenueInr: string;
    totalDiscountsInr: string;
    approvedPaymentsCount: number;
    pendingPaymentsCount: number;
    rejectedPaymentsCount: number;
    pendingAmountInr: string;
    rejectedAmountInr: string;
    pendingPayoutInr: string;
    paidOutInr: string;
    forfeitedBaseInr: string;
  };
  engagement: {
    notesCount: number;
    remindersCount: number;
    transactionsCount: number;
    debtsCount: number;
    tasksCount: number;
    familyProfilesCount: number;
    aiQueriesCount: number;
    activeConversationsCount: number;
  };
  paymentStatusBreakdown: Array<{ status: string; count: number; amount: number }>;
  topSearchUsers: Array<{ userId: string; name: string; email: string; queries: number }>;
  planBreakdown: Array<{
    code: string;
    name: string;
    subscribers: number;
    revenueInr: number;
    priceInr: number;
    isActive: boolean;
  }>;
  recentAudits: Array<{ id: string; action: string; summary: string; adminEmail?: string; createdAt: string }>;
}

const PIE_COLORS: Record<string, string> = {
  APPROVED: '#10b981',
  PENDING: '#f59e0b',
  REJECTED: '#f43f5e',
};

export function App() {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState<TabKey>('analytics');
  const [explorerPreset, setExplorerPreset] = useState<{ userId: string; resource: string; nonce: number }>({
    userId: '',
    resource: 'ai_searches',
    nonce: 0,
  });
  const [paymentsPreset, setPaymentsPreset] = useState<{ status: string; nonce: number }>({ status: 'ALL', nonce: 0 });
  const [usersPreset, setUsersPreset] = useState<{ filter: string; nonce: number }>({ filter: 'ALL', nonce: 0 });
  const [showPwd, setShowPwd] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notice, setNotice] = useState<{ msg: string; isErr?: boolean } | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const showNotice = (msg: string, isErr = false) => {
    setNotice({ msg, isErr });
    setTimeout(() => setNotice(null), 5000);
  };

  useEffect(() => {
    const onUnauth = () => {
      setAdmin(null);
      setAdminToken(null);
    };
    window.addEventListener('digidoost-admin-unauthorized', onUnauth);
    const tok = getAdminToken();
    if (!tok) {
      setChecking(false);
      return () => window.removeEventListener('digidoost-admin-unauthorized', onUnauth);
    }
    adminApi
      .get('/auth/me')
      .then((res) => setAdmin(res.data.data.admin as AdminUser))
      .catch(() => setAdminToken(null))
      .finally(() => setChecking(false));
    return () => window.removeEventListener('digidoost-admin-unauthorized', onUnauth);
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr(null);
    setLoggingIn(true);
    try {
      const res = await adminApi.post('/auth/login', { email, password });
      setAdminToken(res.data.data.token as string);
      setAdmin(res.data.data.admin as AdminUser);
    } catch (err) {
      setLoginErr(extractAdminError(err));
    } finally {
      setLoggingIn(false);
    }
  };

  const { data: analytics } = useQuery({
    queryKey: ['adm-analytics'],
    enabled: Boolean(admin),
    queryFn: async () => (await adminApi.get('/analytics')).data.data as AnalyticsPayload,
    refetchInterval: 30_000,
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['adm-audits'],
    enabled: Boolean(admin) && tab === 'audit',
    queryFn: async () =>
      (await adminApi.get('/audit-logs')).data.data.items as Array<{
        id: string;
        adminEmail?: string;
        action: string;
        targetType: string;
        summary: string;
        createdAt: string;
      }>,
  });

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((a) =>
      [a.action, a.summary, a.adminEmail, a.targetType].map((v) => String(v || '')).join(' ').toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const handleExportAnalyzer = (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!analytics) return;
    const k = analytics.kpis;
    const e = analytics.engagement;
    const kpiRows: Array<Array<unknown>> = [
      ['Total Revenue (INR)', k.totalRevenueInr],
      ['This Month Revenue (INR)', k.monthRevenueInr],
      ['Total Subscribers', k.totalUsers],
      ['Active Paid Subscribers', k.activePaid],
      ['Active Free Trials', k.trialActive],
      ['Expired Subscriptions', k.expiredCount],
      ['Suspended Users', k.suspendedUsers],
      ['Paid Conversion Rate (%)', `${k.conversionRatePct}%`],
      ['ARPU (INR)', k.arpuInr],
      ['Discounts Given (INR)', k.totalDiscountsInr],
      ['Approved Payments Count', k.approvedPaymentsCount],
      ['Pending Payments Count', k.pendingPaymentsCount],
      ['Pending Payments Amount (INR)', k.pendingAmountInr],
      ['Rejected Payments Count', k.rejectedPaymentsCount],
      ['Rejected Payments Amount (INR)', k.rejectedAmountInr],
      ['Pending Referral Payouts (INR)', k.pendingPayoutInr],
      ['Paid Out Referrals (INR)', k.paidOutInr],
      ['Forfeited Base (INR)', k.forfeitedBaseInr],
      ['Total Notes', e.notesCount],
      ['Total Alarms & Reminders', e.remindersCount],
      ['Total Finance Transactions', e.transactionsCount],
      ['Total Debts', e.debtsCount],
      ['Total Tasks', e.tasksCount],
      ['Total Family Profiles', e.familyProfilesCount],
      ['Total AI User Searches', e.aiQueriesCount],
      ['Total Chat Threads', e.activeConversationsCount],
    ];
    const planRows = analytics.planBreakdown.map((p) => [
      p.code,
      p.name,
      p.subscribers,
      p.priceInr.toFixed(2),
      p.revenueInr.toFixed(2),
      p.isActive ? 'Active' : 'Hidden',
    ]);
    const payStatusRows = analytics.paymentStatusBreakdown.map((s) => [s.status, s.count, s.amount.toFixed(2)]);
    const topUsersRows = analytics.topSearchUsers.map((u, idx) => [idx + 1, u.name, u.email, u.queries]);

    const filename = 'digidoost-platform-analyzer-report';
    if (format === 'csv') {
      exportToCsv(filename, ['Metric', 'Value'], kpiRows);
      showNotice('Platform Analyzer metrics exported as CSV.');
      return;
    }
    if (format === 'xlsx') {
      exportToExcel(filename, [
        { name: 'KPIs & Engagement', headers: ['Metric', 'Value'], rows: kpiRows },
        { name: 'Plans Breakdown', headers: ['Code', 'Name', 'Subscribers', 'Price (INR)', 'Revenue (INR)', 'State'], rows: planRows },
        { name: 'Payment Status', headers: ['Status', 'Count', 'Amount (INR)'], rows: payStatusRows },
        { name: 'Top Search Users', headers: ['#', 'Name', 'Email', 'Queries'], rows: topUsersRows },
      ]);
      showNotice('Multi-sheet Platform Analyzer Excel report downloaded.');
      return;
    }
    exportToPdfReport({
      filename,
      title: 'Digidoost Platform Analyzer & Revenue Report',
      subtitle: 'Executive summary of revenue, conversion, payment verification, module engagement & top AI search users',
      kpis: [
        { label: 'Total Revenue', value: formatInr(k.totalRevenueInr), sub: `This month: ${formatInr(k.monthRevenueInr)}` },
        { label: 'Paid Users', value: `${k.activePaid} / ${k.totalUsers}`, sub: `Conversion: ${k.conversionRatePct}%` },
        { label: 'ARPU', value: formatInr(k.arpuInr), sub: `Discounts: ${formatInr(k.totalDiscountsInr)}` },
        { label: 'Pending Approvals', value: String(k.pendingPaymentsCount), sub: formatInr(k.pendingAmountInr) },
        { label: 'AI Searches', value: String(e.aiQueriesCount), sub: `${e.activeConversationsCount} conversations` },
      ],
      sections: [
        { title: 'Key Metrics & Engagement', headers: ['Metric', 'Value'], rows: kpiRows },
        { title: 'Revenue by Subscription Plan', headers: ['Code', 'Plan Name', 'Subscribers', 'Price (INR)', 'Approved Revenue (INR)', 'State'], rows: planRows },
        { title: 'Payment Verification Breakdown', headers: ['Status', 'Count', 'Amount (INR)'], rows: payStatusRows },
        { title: 'Most Active AI Search Users', headers: ['#', 'Name', 'Email', 'Total Queries'], rows: topUsersRows },
      ],
    });
    showNotice('Opened printable Platform Analyzer PDF report.');
  };

  const handleExportAudits = (format: 'csv' | 'xlsx' | 'pdf') => {
    const headers = ['Timestamp', 'Action', 'Target Type', 'Admin', 'Summary'];
    const rows = filteredAudits.map((a) => [
      formatShortDate(a.createdAt),
      a.action,
      a.targetType,
      a.adminEmail || 'system',
      a.summary,
    ]);
    const filename = 'digidoost-admin-audit-logs';
    if (format === 'csv') {
      exportToCsv(filename, headers, rows);
      showNotice(`Exported ${rows.length} audit logs as CSV.`);
      return;
    }
    if (format === 'xlsx') {
      exportToExcel(filename, [{ name: 'Audit Logs', headers, rows }]);
      showNotice(`Exported ${rows.length} audit logs as Excel.`);
      return;
    }
    exportToPdfReport({
      filename,
      title: 'Immutable Admin Audit Logs',
      subtitle: 'Complete administrative change history & payment approval actions',
      kpis: [{ label: 'Total Entries', value: String(rows.length) }],
      sections: [{ title: 'Audit Events', headers, rows }],
    });
    showNotice('Opened printable Audit Logs PDF report.');
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_rgba(79,70,229,0.22),_transparent_55%)] bg-slate-950 p-4">
        <form onSubmit={handleLogin} className="adm-card w-full max-w-md space-y-5 p-8">
          <div className="flex flex-col items-center gap-2 border-b border-slate-800 pb-4 text-center">
            <img src="/icons/logo-dark.png" alt="Digidoost" className="h-32 w-auto select-none object-contain" />
            <div>
              <h1 className="text-lg font-extrabold text-white">Control Console</h1>
              <p className="text-xs text-slate-400">Private SaaS Backoffice &amp; Live Viewer CMS</p>
            </div>
          </div>

          {loginErr && (
            <div className="rounded-xl border border-rose-800 bg-rose-950/70 p-3 text-xs font-semibold text-rose-200">{loginErr}</div>
          )}

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">Admin Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter admin email" className="adm-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">Password</label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="adm-input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  title={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <button type="submit" disabled={loggingIn} className="adm-btn-primary w-full py-3 text-sm">
            <Lock className="h-4 w-4" /> {loggingIn ? 'Signing in...' : 'Sign In to Admin Console'}
          </button>

          <p className="text-center text-[11px] text-slate-500">
            Protected Owner Access • Separate from customer sessions
          </p>
        </form>
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { key: 'analytics', label: 'Analyzer & Revenue', icon: BarChart3 },
    { key: 'plans', label: 'Plans & Features', icon: Layers },
    { key: 'payments', label: 'Payment Approvals', icon: CreditCard, badge: analytics?.kpis.pendingPaymentsCount },
    { key: 'users', label: 'Subscribers & Overrides', icon: Users },
    { key: 'coupons', label: 'Promo Coupons', icon: Tag },
    { key: 'referrals', label: 'Referrals & Payouts', icon: Wallet },
    { key: 'ai', label: 'AI API Keys', icon: Bot },
    { key: 'cms', label: 'Live Viewer CMS', icon: Palette },
    { key: 'data', label: 'A-to-Z Data Explorer', icon: Database },
    { key: 'audit', label: 'Audit Logs', icon: History },
  ];

  const renderSidebar = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="mb-6 flex items-center gap-3 px-2">
          <img src="/icons/app-icon.png" alt="Digidoost" className="h-10 w-10 shrink-0 select-none object-contain" />
          <div>
            <p className="text-sm font-extrabold text-white">Digidoost Console</p>
            <p className="text-[11px] text-teal-400">SaaS Backoffice • Live CMS</p>
          </div>
        </div>
        <nav className="space-y-1">
          {navItems.map((n) => {
            const Icon = n.icon;
            return (
              <button
                key={n.key}
                type="button"
                onClick={() => {
                  setTab(n.key);
                  setMobileNavOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-bold transition ${
                  tab === n.key
                    ? 'bg-gradient-to-r from-indigo-600 to-teal-600 text-white shadow'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  {n.label}
                </span>
                {n.badge && n.badge > 0 ? (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950">
                    {n.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>
      <div className="adm-subcard mt-6 flex items-center justify-between p-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-white">{admin.displayName}</p>
          <p className="truncate text-[10px] text-slate-400">{admin.role}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAdminToken(null);
            setAdmin(null);
          }}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-950 hover:text-rose-300"
          title="Sign Out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  const chartData = (analytics?.planBreakdown || []).map((p) => ({
    plan: p.code,
    revenue: Number(p.revenueInr || 0),
    sales: p.subscribers,
  }));

  const pieData = (analytics?.paymentStatusBreakdown || []).filter((s) => s.count > 0 || s.amount > 0);

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-slate-800 bg-slate-900/70 lg:block">
        {renderSidebar()}
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 h-full w-64 border-r border-slate-800 bg-slate-900">
            <button type="button" onClick={() => setMobileNavOpen(false)} className="absolute right-3 top-3 text-slate-400">
              <X className="h-5 w-5" />
            </button>
            {renderSidebar()}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur-md lg:hidden">
          <button type="button" onClick={() => setMobileNavOpen(true)} className="adm-btn-secondary p-2">
            <Menu className="h-5 w-5" />
          </button>
          <span className="flex items-center gap-2 text-sm font-extrabold text-white">
            <img src="/icons/app-icon.png" alt="Digidoost" className="h-7 w-7 select-none object-contain" />
            Digidoost Console
          </span>
          <span className="w-9" />
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 p-4 sm:p-6">
          {notice && (
            <div
              className={`flex items-center gap-2 rounded-xl border p-3 text-xs font-bold ${
                notice.isErr
                  ? 'border-rose-800 bg-rose-950/70 text-rose-200'
                  : 'border-emerald-800 bg-emerald-950/70 text-emerald-200'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {notice.msg}
            </div>
          )}

          {tab === 'analytics' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white">
                    <TrendingUp className="h-6 w-6 text-teal-400" /> Smart Platform Analyzer &amp; Revenue
                  </h1>
                  <p className="text-xs text-slate-400">
                    Real-time revenue, conversion rate, payment status breakdown, module usage &amp; top AI search users.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => handleExportAnalyzer('csv')} className="adm-btn-secondary py-1.5 text-[11px]">
                    <Download className="h-3.5 w-3.5 text-sky-400" /> Export CSV
                  </button>
                  <button type="button" onClick={() => handleExportAnalyzer('xlsx')} className="adm-btn-secondary py-1.5 text-[11px]">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Export Excel
                  </button>
                  <button type="button" onClick={() => handleExportAnalyzer('pdf')} className="adm-btn-primary py-1.5 text-[11px]">
                    <FileText className="h-3.5 w-3.5" /> Executive PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[
                  {
                    label: 'Total Revenue',
                    val: formatInr(analytics?.kpis.totalRevenueInr || 0),
                    sub: `This month: ${formatInr(analytics?.kpis.monthRevenueInr || 0)}`,
                    tone: 'text-emerald-400',
                    onClick: () => {
                      setPaymentsPreset({ status: 'APPROVED', nonce: Date.now() });
                      setTab('payments');
                    },
                  },
                  {
                    label: 'Paid Subscribers',
                    val: String(analytics?.kpis.activePaid ?? 0),
                    sub: `of ${analytics?.kpis.totalUsers ?? 0} total • ${analytics?.kpis.trialActive ?? 0} trial`,
                    tone: 'text-teal-400',
                    onClick: () => {
                      setUsersPreset({ filter: 'ACTIVE_PAID', nonce: Date.now() });
                      setTab('users');
                    },
                  },
                  {
                    label: 'Conversion Rate',
                    val: `${analytics?.kpis.conversionRatePct ?? 0}%`,
                    sub: `Expired: ${analytics?.kpis.expiredCount ?? 0} • Susp: ${analytics?.kpis.suspendedUsers ?? 0}`,
                    tone: 'text-indigo-300',
                    onClick: () => {
                      setUsersPreset({ filter: 'ALL', nonce: Date.now() });
                      setTab('users');
                    },
                  },
                  {
                    label: 'ARPU (Paid)',
                    val: formatInr(analytics?.kpis.arpuInr || 0),
                    sub: `Expiring 7d: ${analytics?.kpis.expiring7d ?? 0}`,
                    tone: 'text-sky-400',
                    onClick: () => setTab('plans'),
                  },
                  {
                    label: 'Pending Approvals',
                    val: String(analytics?.kpis.pendingPaymentsCount ?? 0),
                    sub: formatInr(analytics?.kpis.pendingAmountInr || 0),
                    tone: 'text-amber-400',
                    onClick: () => {
                      setPaymentsPreset({ status: 'PENDING_APPROVAL', nonce: Date.now() });
                      setTab('payments');
                    },
                  },
                  {
                    label: 'Discounts Given',
                    val: formatInr(analytics?.kpis.totalDiscountsInr || 0),
                    sub: `${analytics?.kpis.approvedPaymentsCount ?? 0} approved orders`,
                    tone: 'text-purple-300',
                    onClick: () => setTab('coupons'),
                  },
                  {
                    label: 'Pending Payouts',
                    val: formatInr(analytics?.kpis.pendingPayoutInr || 0),
                    sub: `Paid out: ${formatInr(analytics?.kpis.paidOutInr || 0)}`,
                    tone: 'text-amber-300',
                    onClick: () => setTab('referrals'),
                  },
                  {
                    label: 'Rejected Payments',
                    val: String(analytics?.kpis.rejectedPaymentsCount ?? 0),
                    sub: formatInr(analytics?.kpis.rejectedAmountInr || 0),
                    tone: 'text-rose-400',
                    onClick: () => {
                      setPaymentsPreset({ status: 'REJECTED', nonce: Date.now() });
                      setTab('payments');
                    },
                  },
                ].map((k) => (
                  <button
                    key={k.label}
                    type="button"
                    onClick={k.onClick}
                    className="adm-card group cursor-pointer p-4 text-left transition hover:-translate-y-0.5 hover:border-indigo-500/80 hover:bg-slate-800/80 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 group-hover:text-indigo-300">{k.label}</p>
                      <ExternalLink className="h-3 w-3 text-slate-600 transition group-hover:text-indigo-400" />
                    </div>
                    <p className="mt-1.5 text-xl font-extrabold text-white">{k.val}</p>
                    <p className={`mt-1 text-[11px] font-semibold ${k.tone}`}>{k.sub}</p>
                  </button>
                ))}
              </div>

              <div className="adm-card p-5">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-white">
                  <Activity className="h-4 w-4 text-indigo-400" /> Live Module Engagement <span className="text-[10px] font-normal text-slate-400">(click any card to open)</span>
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
                  {[
                    { label: 'AI Queries', val: analytics?.engagement.aiQueriesCount ?? 0, resource: 'ai_searches' },
                    { label: 'Chat Threads', val: analytics?.engagement.activeConversationsCount ?? 0, resource: 'ai_searches' },
                    { label: 'Notes', val: analytics?.engagement.notesCount ?? 0, resource: 'notes' },
                    { label: 'Alarms', val: analytics?.engagement.remindersCount ?? 0, resource: 'reminders' },
                    { label: 'Transactions', val: analytics?.engagement.transactionsCount ?? 0, resource: 'transactions' },
                    { label: 'Debts', val: analytics?.engagement.debtsCount ?? 0, resource: 'debts' },
                    { label: 'Tasks', val: analytics?.engagement.tasksCount ?? 0, resource: 'tasks' },
                    { label: 'Family Profiles', val: analytics?.engagement.familyProfilesCount ?? 0, resource: 'family_care_profiles' },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setExplorerPreset({ userId: '', resource: item.resource, nonce: Date.now() });
                        setTab('data');
                      }}
                      className="adm-subcard cursor-pointer p-3 text-center transition hover:border-indigo-500/80 hover:bg-slate-800/80"
                    >
                      <p className="text-lg font-extrabold text-white">{item.val}</p>
                      <p className="text-[10px] font-semibold text-slate-400">{item.label}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="adm-card p-5">
                  <h3 className="mb-3 text-sm font-extrabold text-white">Approved Revenue &amp; Subscribers by Plan</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <XAxis dataKey="plan" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip
                          formatter={(val: number, name: string) =>
                            name === 'revenue' ? [formatInr(val), 'Revenue'] : [val, 'Subscribers']
                          }
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                        />
                        <Bar dataKey="revenue" fill="#6366f1" radius={[8, 8, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="adm-card p-5">
                  <h3 className="mb-3 text-sm font-extrabold text-white">Payment Status Breakdown</h3>
                  {pieData.length > 0 ? (
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={pieData}
                            dataKey="count"
                            nameKey="status"
                            cx="50%"
                            cy="48%"
                            innerRadius={52}
                            outerRadius={82}
                            paddingAngle={4}
                          >
                            {pieData.map((entry) => (
                              <Cell key={entry.status} fill={PIE_COLORS[entry.status] || '#6366f1'} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: number, _name: string, props: { payload?: { status: string; amount: number } }) => [
                              `${val} (${formatInr(props.payload?.amount || 0)})`,
                              props.payload?.status || 'Status',
                            ]}
                            contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                          />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                      No payment submissions yet. Status distribution will appear here automatically.
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="adm-card p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-white">
                      <MessageSquare className="h-4 w-4 text-teal-400" /> Top Active AI Search Users
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerPreset({ userId: '', resource: 'ai_searches', nonce: Date.now() });
                        setTab('data');
                      }}
                      className="text-[11px] font-bold text-indigo-300 hover:underline"
                    >
                      View All Searches →
                    </button>
                  </div>
                  <div className="space-y-2">
                    {(analytics?.topSearchUsers || []).map((u, idx) => (
                      <div key={u.userId} className="adm-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-white">
                            <span className="mr-1.5 text-indigo-400">#{idx + 1}</span>
                            {u.name}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {u.email} • <strong className="text-teal-300">{u.queries} queries</strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setExplorerPreset({ userId: u.userId, resource: 'ai_searches', nonce: Date.now() });
                              setTab('data');
                            }}
                            className="adm-btn-secondary px-2 py-1 text-[10px]"
                            title="Inspect queries in Data Explorer"
                          >
                            <ExternalLink className="h-3 w-3" /> Logs
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadUserDossier(u.userId, 'xlsx', showNotice)}
                            className="adm-btn-secondary px-2 py-1 text-[10px]"
                          >
                            <FileSpreadsheet className="h-3 w-3 text-emerald-400" /> XLSX
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadUserDossier(u.userId, 'pdf', showNotice)}
                            className="adm-btn-primary px-2 py-1 text-[10px]"
                          >
                            <FileText className="h-3 w-3" /> PDF
                          </button>
                        </div>
                      </div>
                    ))}
                    {(!analytics?.topSearchUsers || analytics.topSearchUsers.length === 0) && (
                      <p className="py-10 text-center text-xs text-slate-500">No AI search queries recorded yet.</p>
                    )}
                  </div>
                </div>

                <div className="adm-card p-5">
                  <h3 className="mb-3 text-sm font-extrabold text-white">Recent Admin Activity</h3>
                  <div className="space-y-2">
                    {(analytics?.recentAudits || []).map((a) => (
                      <div key={a.id} className="adm-subcard p-2.5 text-xs">
                        <p className="font-bold text-indigo-300">{a.action}</p>
                        <p className="text-slate-300">{a.summary}</p>
                        <p className="text-[10px] text-slate-500">{formatShortDate(a.createdAt)}</p>
                      </div>
                    ))}
                    {(!analytics?.recentAudits || analytics.recentAudits.length === 0) && (
                      <p className="py-10 text-center text-xs text-slate-500">No admin activity logged yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'plans' && <PlansTab onNotice={showNotice} />}
          {tab === 'payments' && <PaymentsTab key={`${paymentsPreset.status}-${paymentsPreset.nonce}`} initialFilter={paymentsPreset.status} onNotice={showNotice} />}
          {tab === 'users' && <UsersTab key={`${usersPreset.filter}-${usersPreset.nonce}`} initialFilter={usersPreset.filter} onNotice={showNotice} />}
          {tab === 'coupons' && <CouponsTab onNotice={showNotice} />}
          {tab === 'referrals' && <ReferralsTab onNotice={showNotice} />}
          {tab === 'ai' && <AiKeysTab onNotice={showNotice} />}
          {tab === 'cms' && <CmsTab onNotice={showNotice} />}
          {tab === 'data' && (
            <DataExplorerTab
              key={`${explorerPreset.resource}-${explorerPreset.userId}-${explorerPreset.nonce}`}
              onNotice={showNotice}
              initialUserId={explorerPreset.userId}
              initialResource={explorerPreset.resource}
            />
          )}

          {tab === 'audit' && (
            <div className="adm-card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-white">Immutable Admin Audit Logs</h2>
                  <p className="text-xs text-slate-400">Filter and export owner &amp; payment approval logs.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter audit logs..."
                      className="adm-input w-52 pl-8 text-xs"
                    />
                  </div>
                  <button type="button" onClick={() => handleExportAudits('csv')} className="adm-btn-secondary py-1.5 text-[11px]">
                    <Download className="h-3.5 w-3.5 text-sky-400" /> CSV
                  </button>
                  <button type="button" onClick={() => handleExportAudits('xlsx')} className="adm-btn-secondary py-1.5 text-[11px]">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Excel
                  </button>
                  <button type="button" onClick={() => handleExportAudits('pdf')} className="adm-btn-primary py-1.5 text-[11px]">
                    <FileText className="h-3.5 w-3.5" /> PDF
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {filteredAudits.map((a) => (
                  <div key={a.id} className="adm-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <div>
                      <span className="rounded bg-indigo-950 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">{a.action}</span>
                      <span className="ml-2 font-semibold text-white">{a.summary}</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {a.adminEmail || 'system'} • {formatShortDate(a.createdAt)}
                    </div>
                  </div>
                ))}
                {filteredAudits.length === 0 && (
                  <p className="py-10 text-center text-xs text-slate-500">No audit entries match this filter.</p>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
