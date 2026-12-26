import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { adminApi, extractAdminError } from '../services/adminApi';
import {
  downloadUserDossier,
  exportToCsv,
  exportToExcel,
  exportToPdfReport,
  formatInr,
  formatShortDate,
} from '../utils/exportReports';
import type { DynamicPlan } from './PlansAndPaymentsTab';

interface AdminUserRow {
  id: string;
  email: string;
  status: string;
  displayName: string;
  referralCode?: string | null;
  createdAt: string;
  counts?: {
    notes: number;
    reminders: number;
    transactions: number;
    tasks: number;
    familyCareProfiles: number;
  };
  subscription: {
    planCode: string;
    status: string;
    isPaid: boolean;
    isExpired: boolean;
    daysLeft: number | null;
    maxAlarmDates: number;
    maxFamilyProfiles?: number;
    expiresAt?: string | null;
    customOverrides?: Record<string, unknown>;
    adminNotes?: string | null;
  } | null;
}

export function UsersTab({
  onNotice,
  initialFilter = 'ALL',
}: {
  onNotice: (msg: string, isErr?: boolean) => void;
  initialFilter?: string;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState(initialFilter);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [subForm, setSubForm] = useState({
    planCode: 'STANDARD_7Y',
    extendDays: 0,
    maxAlarmDates: '',
    maxFamilyProfiles: '',
    status: 'ACTIVE',
    adminNotes: '',
    featuresJson: '{}',
  });

  const { data: users = [] } = useQuery({
    queryKey: ['adm-users', filter, search],
    queryFn: async () =>
      (await adminApi.get('/users', { params: { filter, q: search || undefined } })).data.data.items as AdminUserRow[],
  });

  const { data: plans = [] } = useQuery({
    queryKey: ['adm-plans'],
    queryFn: async () => (await adminApi.get('/plans')).data.data.items as DynamicPlan[],
  });

  const handleExportUsers = (format: 'csv' | 'xlsx' | 'pdf') => {
    const headers = [
      'Name',
      'Email',
      'Account Status',
      'Plan',
      'Validity',
      'Referral Code',
      'Notes',
      'Alarms',
      'Transactions',
      'Tasks',
      'Joined',
    ];
    const rows = users.map((u) => [
      u.displayName,
      u.email,
      u.status,
      u.subscription?.planCode || 'TRIAL',
      u.subscription?.isExpired
        ? 'Expired'
        : u.subscription?.daysLeft !== null && u.subscription?.daysLeft !== undefined
        ? `${u.subscription.daysLeft}d left`
        : 'Lifetime',
      u.referralCode || '',
      u.counts?.notes ?? 0,
      u.counts?.reminders ?? 0,
      u.counts?.transactions ?? 0,
      u.counts?.tasks ?? 0,
      formatShortDate(u.createdAt),
    ]);
    const filename = `digidoost-subscribers-${filter.toLowerCase()}`;
    if (format === 'csv') {
      exportToCsv(filename, headers, rows);
      onNotice(`Exported ${users.length} subscribers as CSV.`);
      return;
    }
    if (format === 'xlsx') {
      exportToExcel(filename, [{ name: 'Subscribers', headers, rows }]);
      onNotice(`Exported ${users.length} subscribers as Excel.`);
      return;
    }
    const paidCnt = users.filter((u) => u.subscription?.isPaid && !u.subscription?.isExpired).length;
    exportToPdfReport({
      filename,
      title: 'Subscribers Directory Report',
      subtitle: 'Customer subscriptions, account statuses, referral codes & module usage counts',
      meta: [{ label: 'Filter', value: filter }],
      kpis: [
        { label: 'Total Shown', value: String(users.length) },
        { label: 'Active Paid', value: String(paidCnt) },
        { label: 'Active Accounts', value: String(users.filter((u) => u.status === 'ACTIVE').length) },
      ],
      sections: [{ title: 'Subscribers', headers, rows, emptyText: 'No subscribers match this filter.' }],
    });
    onNotice('Opened printable Subscribers PDF report.');
  };

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      adminApi.patch(`/users/${id}`, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-users'] });
      onNotice('User status updated.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const overrideMutation = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      let parsedFeatures: Record<string, boolean> = {};
      try {
        parsedFeatures = JSON.parse(subForm.featuresJson || '{}') as Record<string, boolean>;
      } catch {
        throw new Error('Invalid feature overrides JSON');
      }
      const customOverrides: Record<string, unknown> = { features: parsedFeatures };
      if (subForm.maxAlarmDates) customOverrides.maxAlarmDates = Number(subForm.maxAlarmDates);
      if (subForm.maxFamilyProfiles) customOverrides.maxFamilyProfiles = Number(subForm.maxFamilyProfiles);

      await adminApi.patch(`/users/${editing.id}/subscription`, {
        planCode: subForm.planCode,
        status: subForm.status,
        extendDays: Number(subForm.extendDays || 0),
        adminNotes: subForm.adminNotes || null,
        customOverrides,
      });
    },
    onSuccess: () => {
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['adm-users'] });
      qc.invalidateQueries({ queryKey: ['adm-analytics'] });
      onNotice('Subscriber plan & custom overrides updated live!');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const openEdit = (u: AdminUserRow) => {
    setEditing(u);
    const ov = (u.subscription?.customOverrides || {}) as {
      maxAlarmDates?: number;
      maxFamilyProfiles?: number;
      features?: Record<string, boolean>;
    };
    setSubForm({
      planCode: u.subscription?.planCode || 'TRIAL',
      extendDays: 0,
      maxAlarmDates: ov.maxAlarmDates ? String(ov.maxAlarmDates) : '',
      maxFamilyProfiles: ov.maxFamilyProfiles ? String(ov.maxFamilyProfiles) : '',
      status: u.subscription?.status || 'ACTIVE',
      adminNotes: u.subscription?.adminNotes || '',
      featuresJson: JSON.stringify(ov.features || {}, null, 2),
    });
  };

  return (
    <div className="space-y-5">
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
              <Users className="h-5 w-5 text-indigo-400" /> Subscribers &amp; Per-User Custom Overrides
            </h2>
            <p className="text-xs text-slate-400">
              Filter subscribers, download individual full dossiers (Excel/PDF), extend validity, or override any limit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email or name..." className="adm-input w-56 text-xs" />
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className="adm-select w-40 text-xs">
              <option value="ALL">All Users</option>
              <option value="TRIAL">Trial</option>
              <option value="ACTIVE_PAID">Active Paid</option>
              <option value="EXPIRING_SOON">Expiring ≤ 14d</option>
              <option value="EXPIRED">Expired</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-800 pt-3">
          <button type="button" onClick={() => handleExportUsers('csv')} className="adm-btn-secondary py-1.5 text-[11px]">
            <Download className="h-3.5 w-3.5 text-sky-400" /> Export CSV
          </button>
          <button type="button" onClick={() => handleExportUsers('xlsx')} className="adm-btn-secondary py-1.5 text-[11px]">
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Export Excel
          </button>
          <button type="button" onClick={() => handleExportUsers('pdf')} className="adm-btn-primary py-1.5 text-[11px]">
            <FileText className="h-3.5 w-3.5" /> Export PDF
          </button>
        </div>
      </div>

      <div className="adm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Subscriber</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Validity / Limits</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions &amp; Dossier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3">
                    <p className="font-bold text-white">{u.displayName}</p>
                    <p className="text-[11px] text-slate-400">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-lg bg-indigo-950 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-300">
                      {u.subscription?.planCode || 'TRIAL'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    {u.subscription?.isExpired ? (
                      <span className="text-rose-400">Expired</span>
                    ) : (
                      <span>{u.subscription?.daysLeft !== null ? `${u.subscription?.daysLeft}d left` : 'Lifetime'}</span>
                    )}
                    <p className="text-[10px] text-slate-500">
                      Alarms: {u.subscription?.maxAlarmDates ?? 2} • Family: {u.subscription?.maxFamilyProfiles ?? 4}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${u.status === 'ACTIVE' ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'}`}>
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => void downloadUserDossier(u.id, 'xlsx', onNotice)}
                        className="adm-btn-secondary px-2 py-1.5 text-[10px]"
                        title="Download complete Excel dossier"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> XLSX
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadUserDossier(u.id, 'pdf', onNotice)}
                        className="adm-btn-secondary px-2 py-1.5 text-[10px]"
                        title="Download complete PDF dossier"
                      >
                        <FileText className="h-3.5 w-3.5 text-indigo-300" /> PDF
                      </button>
                      <button type="button" onClick={() => openEdit(u)} className="adm-btn-secondary px-2.5 py-1.5">
                        <Edit3 className="h-3.5 w-3.5" /> Manage
                      </button>
                      <button
                        type="button"
                        onClick={() => statusMutation.mutate({ id: u.id, status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}
                        className={u.status === 'ACTIVE' ? 'adm-btn-danger px-2.5 py-1.5' : 'adm-btn-primary px-2.5 py-1.5'}
                      >
                        {u.status === 'ACTIVE' ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="adm-card w-full max-w-xl space-y-4 p-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-white">Manage {editing.displayName}</h3>
                <p className="text-xs text-slate-400">{editing.email}</p>
              </div>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Assign Plan</label>
                <select value={subForm.planCode} onChange={(e) => setSubForm({ ...subForm, planCode: e.target.value })} className="adm-select text-xs">
                  {plans.map((p) => (
                    <option key={p.code} value={p.code}>{p.name} ({p.code})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Subscription Status</label>
                <select value={subForm.status} onChange={(e) => setSubForm({ ...subForm, status: e.target.value })} className="adm-select text-xs">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="EXPIRED">EXPIRED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Extend/Reduce Days (+/-)</label>
                <input type="number" value={subForm.extendDays} onChange={(e) => setSubForm({ ...subForm, extendDays: Number(e.target.value) })} className="adm-input text-xs" />
              </div>
              <div className="flex items-end gap-1.5">
                <button type="button" onClick={() => setSubForm({ ...subForm, extendDays: 30 })} className="adm-btn-secondary py-2 text-[11px]">+30d</button>
                <button type="button" onClick={() => setSubForm({ ...subForm, extendDays: 365 })} className="adm-btn-secondary py-2 text-[11px]">+365d</button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Override Max Alarm Dates</label>
                <input placeholder="Leave empty for plan default" value={subForm.maxAlarmDates} onChange={(e) => setSubForm({ ...subForm, maxAlarmDates: e.target.value })} className="adm-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Override Max Family Profiles</label>
                <input placeholder="Leave empty for plan default" value={subForm.maxFamilyProfiles} onChange={(e) => setSubForm({ ...subForm, maxFamilyProfiles: e.target.value })} className="adm-input text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">Feature Overrides JSON (e.g. {`{"healthVault": true}`})</label>
              <textarea rows={3} value={subForm.featuresJson} onChange={(e) => setSubForm({ ...subForm, featuresJson: e.target.value })} className="adm-textarea font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">Internal Admin Notes</label>
              <input value={subForm.adminNotes} onChange={(e) => setSubForm({ ...subForm, adminNotes: e.target.value })} placeholder="Customer notes..." className="adm-input text-xs" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="adm-btn-secondary">Cancel</button>
              <button type="button" disabled={overrideMutation.isPending} onClick={() => overrideMutation.mutate()} className="adm-btn-primary">Save Changes</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReferralItem {
  id: string;
  uplineUserId?: string;
  uplineName: string;
  uplineEmail?: string;
  downlineName: string;
  downlineEmail?: string;
  planCode?: string;
  downlinePlan: string;
  planAmount: string;
  commissionRate: number;
  commissionAmount: string;
  status: string;
  payoutStatus: string;
  payoutReference?: string | null;
  reason: string;
  createdAt?: string;
}

export function ReferralsTab({ onNotice }: { onNotice: (msg: string, isErr?: boolean) => void }) {
  const qc = useQueryClient();
  const [refInput, setRefInput] = useState<Record<string, string>>({});
  const [selectedPartner, setSelectedPartner] = useState('');

  const { data: items = [] } = useQuery({
    queryKey: ['adm-referrals'],
    queryFn: async () => (await adminApi.get('/referrals')).data.data.items as ReferralItem[],
  });

  const partners = useMemo(() => {
    const map = new Map<string, { key: string; name: string; email: string; earned: number; pending: number; paid: number; count: number }>();
    for (const c of items) {
      const key = c.uplineUserId || c.uplineEmail || c.uplineName;
      const existing = map.get(key) || {
        key,
        name: c.uplineName,
        email: c.uplineEmail || '',
        earned: 0,
        pending: 0,
        paid: 0,
        count: 0,
      };
      existing.count += 1;
      if (c.status === 'EARNED') {
        const amt = Number(c.commissionAmount || 0);
        existing.earned += amt;
        if (c.payoutStatus === 'PAID') existing.paid += amt;
        else existing.pending += amt;
      }
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.earned - a.earned);
  }, [items]);

  const filteredItems = useMemo(() => {
    if (!selectedPartner) return items;
    return items.filter((c) => (c.uplineUserId || c.uplineEmail || c.uplineName) === selectedPartner);
  }, [items, selectedPartner]);

  const summary = useMemo(() => {
    let earned = 0;
    let paidOut = 0;
    let pending = 0;
    let forfeitedBase = 0;
    for (const c of filteredItems) {
      if (c.status === 'EARNED') {
        const amt = Number(c.commissionAmount || 0);
        earned += amt;
        if (c.payoutStatus === 'PAID') paidOut += amt;
        else pending += amt;
      } else {
        forfeitedBase += Number(c.planAmount || 0);
      }
    }
    return { earned, paidOut, pending, forfeitedBase };
  }, [filteredItems]);

  const exportReferrals = (format: 'csv' | 'xlsx' | 'pdf', partnerOverride?: string) => {
    const scopeKey = partnerOverride !== undefined ? partnerOverride : selectedPartner;
    const rowsData = scopeKey
      ? items.filter((c) => (c.uplineUserId || c.uplineEmail || c.uplineName) === scopeKey)
      : items;
    const partnerObj = partners.find((p) => p.key === scopeKey);
    const label = partnerObj ? `${partnerObj.name} (${partnerObj.email || 'Partner'})` : 'All Referral Partners';

    const headers = [
      'Date',
      'Upline Partner',
      'Upline Email',
      'Downline Buyer',
      'Plan',
      'Sale Amount (INR)',
      'Rate %',
      'Commission (INR)',
      'Rule Status',
      'Payout Status',
      'Payout Ref / UTR',
      'Reason',
    ];
    const tableRows = rowsData.map((c) => [
      c.createdAt ? formatShortDate(c.createdAt) : '',
      c.uplineName,
      c.uplineEmail || '',
      c.downlineName,
      c.planCode || c.downlinePlan,
      c.planAmount,
      `${c.commissionRate}%`,
      c.commissionAmount,
      c.status,
      c.payoutStatus,
      c.payoutReference || '',
      c.reason,
    ]);
    const slug = partnerObj ? `digidoost-referral-${partnerObj.name}` : 'digidoost-referrals-all';

    if (format === 'csv') {
      exportToCsv(slug, headers, tableRows);
      onNotice(`Exported referral CSV for ${label}.`);
      return;
    }
    if (format === 'xlsx') {
      const partnerSummaryRows = partners.map((p) => [
        p.name,
        p.email,
        p.count,
        p.earned.toFixed(2),
        p.paid.toFixed(2),
        p.pending.toFixed(2),
      ]);
      exportToExcel(slug, [
        { name: 'Referral Ledger', headers, rows: tableRows },
        { name: 'Partner Summary', headers: ['Partner', 'Email', 'Events', 'Total Earned', 'Paid Out', 'Pending Payout'], rows: partnerSummaryRows },
      ]);
      onNotice(`Exported referral Excel ledger for ${label}.`);
      return;
    }

    let pEarned = 0;
    let pPaid = 0;
    let pPending = 0;
    let pForfeited = 0;
    for (const c of rowsData) {
      if (c.status === 'EARNED') {
        const amt = Number(c.commissionAmount || 0);
        pEarned += amt;
        if (c.payoutStatus === 'PAID') pPaid += amt;
        else pPending += amt;
      } else {
        pForfeited += Number(c.planAmount || 0);
      }
    }

    exportToPdfReport({
      filename: slug,
      title: partnerObj ? `Partner Commission Statement — ${partnerObj.name}` : 'All Referrals & Payout Statement',
      subtitle: 'Commission eligibility, cutoff verification & UPI payout tracking ledger',
      meta: [
        { label: 'Scope', value: label },
        { label: 'Events', value: String(rowsData.length) },
      ],
      kpis: [
        { label: 'Total Earned', value: formatInr(pEarned) },
        { label: 'Paid Out', value: formatInr(pPaid) },
        { label: 'Pending Payout', value: formatInr(pPending) },
        { label: 'Forfeited Base', value: formatInr(pForfeited) },
      ],
      sections: [
        ...(partnerObj
          ? []
          : [
              {
                title: 'Partner Totals Summary',
                headers: ['Partner', 'Email', 'Events', 'Earned (INR)', 'Paid Out (INR)', 'Pending (INR)'],
                rows: partners.map((p) => [
                  p.name,
                  p.email,
                  p.count,
                  formatInr(p.earned),
                  formatInr(p.paid),
                  formatInr(p.pending),
                ]),
              },
            ]),
        {
          title: 'Commission Events Ledger',
          headers,
          rows: tableRows,
          emptyText: 'No referral commission events recorded yet.',
        },
      ],
    });
    onNotice(`Opened printable Referral PDF for ${label}.`);
  };

  const payoutMutation = useMutation({
    mutationFn: async ({ id, payoutReference }: { id: string; payoutReference: string }) =>
      adminApi.patch(`/referrals/${id}/payout`, { payoutStatus: 'PAID', payoutReference }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-referrals'] });
      qc.invalidateQueries({ queryKey: ['adm-analytics'] });
      onNotice('Commission marked as PAID.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  return (
    <div className="space-y-5">
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
              <Wallet className="h-5 w-5 text-emerald-400" /> Referral Commissions &amp; Payout Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Generate combined or per-partner PDF statements, Excel sheets, and CSV payout ledgers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedPartner}
              onChange={(e) => setSelectedPartner(e.target.value)}
              className="adm-select w-56 text-xs"
            >
              <option value="">All Upline Partners</option>
              {partners.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name} ({p.count} events)
                </option>
              ))}
            </select>
            <button type="button" onClick={() => exportReferrals('csv')} className="adm-btn-secondary py-1.5 text-[11px]">
              <Download className="h-3.5 w-3.5 text-sky-400" /> CSV
            </button>
            <button type="button" onClick={() => exportReferrals('xlsx')} className="adm-btn-secondary py-1.5 text-[11px]">
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Excel
            </button>
            <button type="button" onClick={() => exportReferrals('pdf')} className="adm-btn-primary py-1.5 text-[11px]">
              <FileText className="h-3.5 w-3.5" /> {selectedPartner ? 'Partner PDF' : 'All PDF'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="adm-subcard p-3">
            <p className="text-[10px] font-bold uppercase text-emerald-400">Total Earned</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(summary.earned)}</p>
          </div>
          <div className="adm-subcard p-3">
            <p className="text-[10px] font-bold uppercase text-teal-400">Paid Out</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(summary.paidOut)}</p>
          </div>
          <div className="adm-subcard p-3">
            <p className="text-[10px] font-bold uppercase text-amber-400">Pending Payout</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(summary.pending)}</p>
          </div>
          <div className="adm-subcard p-3">
            <p className="text-[10px] font-bold uppercase text-rose-400">Forfeited Base</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(summary.forfeitedBase)}</p>
          </div>
        </div>
      </div>

      {partners.length > 0 && (
        <div className="adm-card p-4">
          <p className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-400">Quick Partner PDF Statements</p>
          <div className="flex flex-wrap gap-2">
            {partners.map((p) => (
              <div key={p.key} className="adm-subcard flex items-center gap-2.5 px-3 py-2 text-xs">
                <div>
                  <p className="font-bold text-white">{p.name}</p>
                  <p className="text-[10px] text-slate-400">Earned {formatInr(p.earned)} • Pending {formatInr(p.pending)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => exportReferrals('pdf', p.key)}
                  className="adm-btn-secondary px-2 py-1 text-[10px]"
                >
                  <FileText className="h-3 w-3 text-indigo-300" /> PDF
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="adm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Upline → Downline</th>
                <th className="px-4 py-3">Plan / Rule Status</th>
                <th className="px-4 py-3">Commission</th>
                <th className="px-4 py-3">Payout</th>
                <th className="px-4 py-3 text-right">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredItems.map((c) => {
                const partnerKey = c.uplineUserId || c.uplineEmail || c.uplineName;
                return (
                  <tr key={c.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <p className="font-bold text-white">{c.uplineName} → {c.downlineName}</p>
                      <p className="text-[11px] text-slate-400">{c.reason}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-indigo-300">{c.planCode || c.downlinePlan} (₹{c.planAmount})</p>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === 'EARNED' ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'}`}>
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-extrabold text-emerald-300">₹{c.commissionAmount} ({c.commissionRate}%)</td>
                    <td className="px-4 py-3">
                      {c.status !== 'EARNED' ? (
                        <span className="text-slate-500">N/A (Forfeited)</span>
                      ) : c.payoutStatus === 'PAID' ? (
                        <span className="rounded-full bg-emerald-950 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          PAID {c.payoutReference ? `• ${c.payoutReference}` : ''}
                        </span>
                      ) : (
                        <div className="flex gap-1.5">
                          <input
                            placeholder="UPI UTR Ref"
                            value={refInput[c.id] || ''}
                            onChange={(e) => setRefInput({ ...refInput, [c.id]: e.target.value })}
                            className="adm-input w-36 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => payoutMutation.mutate({ id: c.id, payoutReference: refInput[c.id] || 'PAID-BY-ADMIN' })}
                            className="adm-btn-primary py-1 text-[11px]"
                          >
                            Mark Paid
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => exportReferrals('pdf', partnerKey)}
                        className="adm-btn-secondary px-2 py-1 text-[10px]"
                        title={`Generate PDF statement for ${c.uplineName}`}
                      >
                        <FileText className="h-3 w-3 text-indigo-300" /> PDF
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredItems.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No referral commission events yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
