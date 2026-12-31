import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, Download, Edit3, Eye, FileSpreadsheet, FileText, Lock, Plus, Search, Tag, Trash2, Unlock, X } from 'lucide-react';
import { adminApi, extractAdminError, getAdminToken } from '../services/adminApi';
import { exportToCsv, exportToExcel, exportToPdfReport, formatInr, formatShortDate } from '../utils/exportReports';

const FEATURE_LABELS: Array<{ key: string; label: string }> = [
  { key: 'familyCare', label: 'Family Care Hub' },
  { key: 'elderCare', label: 'Elder Care' },
  { key: 'childCare', label: 'Child Care' },
  { key: 'zeroUiLink', label: 'Zero-UI Elder Tap Link' },
  { key: 'healthVault', label: 'Encrypted Health Vault' },
  { key: 'circleCrm', label: 'Circle CRM' },
  { key: 'wellness', label: 'Wellness & Balance' },
  { key: 'finance', label: 'Personal Finance / Khata' },
  { key: 'receiptUpload', label: 'Receipt Uploads' },
  { key: 'whatsappTemplates', label: 'WhatsApp Templates' },
  { key: 'aiVoiceQuickAdd', label: 'Voice Quick-Add FAB' },
  { key: 'aiChat', label: 'AI Chat Assistant' },
  { key: 'offlineSync', label: 'Offline IndexedDB Vault' },
  { key: 'referralEligible', label: 'Referral Commission Eligible' },
];

export interface DynamicPlan {
  id: string;
  code: string;
  name: string;
  tagline: string | null;
  priceInr: number;
  durationMonths: number | null;
  isLifetime: boolean;
  isTrial: boolean;
  isPopular: boolean;
  sortOrder: number;
  maxAlarmDates: number;
  maxFamilyProfiles: number;
  maxShareMembers: number;
  maxReceipts: number;
  commissionRatePct: number;
  features: Record<string, boolean>;
  highlights: string[];
  isActive: boolean;
}

export function PlansTab({ onNotice }: { onNotice: (msg: string, isErr?: boolean) => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<DynamicPlan> | null>(null);
  const [highlightsText, setHighlightsText] = useState('');

  const { data: plans = [] } = useQuery({
    queryKey: ['adm-plans'],
    queryFn: async () => (await adminApi.get('/plans')).data.data.items as DynamicPlan[],
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      const payload = {
        ...editing,
        priceInr: Number(editing.priceInr || 0),
        durationMonths: editing.isLifetime ? null : Number(editing.durationMonths || 12),
        maxAlarmDates: Number(editing.maxAlarmDates || 2),
        maxFamilyProfiles: Number(editing.maxFamilyProfiles || 4),
        maxShareMembers: Number(editing.maxShareMembers || 2),
        maxReceipts: Number(editing.maxReceipts || 50),
        commissionRatePct: Number(editing.commissionRatePct || 0),
        highlights: highlightsText.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      if (editing.id) {
        await adminApi.patch(`/plans/${editing.id}`, payload);
      } else {
        await adminApi.post('/plans', payload);
      }
    },
    onSuccess: () => {
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['adm-plans'] });
      onNotice('Subscription plan saved! Changes are live on the viewer app immediately.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => adminApi.delete(`/plans/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-plans'] });
      onNotice('Plan deleted.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const toggleFinanceMutation = useMutation({
    mutationFn: async (plan: DynamicPlan) => {
      const nextFinance = !Boolean(plan.features?.finance);
      await adminApi.patch(`/plans/${plan.id}`, {
        features: { ...plan.features, finance: nextFinance },
      });
      return { name: plan.name, nextFinance };
    },
    onSuccess: ({ name, nextFinance }) => {
      qc.invalidateQueries({ queryKey: ['adm-plans'] });
      onNotice(`Financial Wallet is now ${nextFinance ? 'UNLOCKED' : 'LOCKED'} for ${name}.`);
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const openNew = () => {
    const allTrue: Record<string, boolean> = {};
    FEATURE_LABELS.forEach((f) => (allTrue[f.key] = true));
    setEditing({
      code: 'PRO_1Y',
      name: 'Pro 1-Year Plan',
      tagline: 'Full companion power for 12 months',
      priceInr: 499,
      durationMonths: 12,
      isLifetime: false,
      isTrial: false,
      isPopular: false,
      sortOrder: plans.length,
      maxAlarmDates: 4,
      maxFamilyProfiles: 6,
      maxShareMembers: 3,
      maxReceipts: 200,
      commissionRatePct: 15,
      features: allTrue,
      isActive: true,
    });
    setHighlightsText('Up to 4 alarm dates per event\nFull Family Care & Vault\n15% referral commission');
  };

  return (
    <div className="space-y-5">
      <div className="adm-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-white">Dynamic Subscription Plans & Feature Matrix</h2>
          <p className="text-xs text-slate-400">Create, edit prices, adjust alarm/family limits, or toggle any of the 14 modules per plan.</p>
        </div>
        <button type="button" onClick={openNew} className="adm-btn-primary">
          <Plus className="h-4 w-4" /> Create New Plan
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((p) => (
          <div key={p.id} className={`adm-card flex flex-col justify-between p-5 ${p.isPopular ? 'border-indigo-500/80' : ''}`}>
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold text-indigo-400">{p.code}</span>
                  <h3 className="text-base font-extrabold text-white">{p.name}</h3>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.isActive ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                  {p.isActive ? 'ACTIVE' : 'HIDDEN'}
                </span>
              </div>
              <p className="mt-2 text-2xl font-extrabold text-teal-300">Rs {p.priceInr}</p>
              <p className="text-xs text-slate-400">
                {p.isTrial ? 'Free Trial' : p.isLifetime ? 'Lifetime Access' : `${p.durationMonths || 12} Months`} • Comm: {p.commissionRatePct}%
              </p>
              <div className="mt-3 space-y-1 text-[11px] text-slate-300">
                <p>Alarm Dates: <b>{p.maxAlarmDates}</b> • Family Profiles: <b>{p.maxFamilyProfiles}</b></p>
                <p>Share Members: <b>{p.maxShareMembers}</b> • Receipts: <b>{p.maxReceipts}</b></p>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {FEATURE_LABELS.filter((f) => p.features?.[f.key]).slice(0, 6).map((f) => (
                  <span key={f.key} className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200">{f.label.split(' ')[0]}</span>
                ))}
                <span className="rounded bg-indigo-950 px-1.5 py-0.5 text-[10px] text-indigo-300">
                  {FEATURE_LABELS.filter((f) => p.features?.[f.key]).length}/14 on
                </span>
              </div>
              <button
                type="button"
                disabled={toggleFinanceMutation.isPending}
                onClick={() => toggleFinanceMutation.mutate(p)}
                className={`mt-3 flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  p.features?.finance
                    ? 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                    : 'border-amber-700/70 bg-amber-950/60 text-amber-300 hover:bg-amber-900/60'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {p.features?.finance ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  Financial Wallet
                </span>
                <span>{p.features?.finance ? 'Unlocked' : 'Locked'}</span>
              </button>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing({ ...p, features: { ...p.features } });
                  setHighlightsText((p.highlights || []).join('\n'));
                }}
                className="adm-btn-secondary flex-1"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </button>
              {!p.isTrial && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete plan ${p.code}?`)) deleteMutation.mutate(p.id);
                  }}
                  className="adm-btn-danger px-3"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="adm-card max-h-[92vh] w-full max-w-3xl overflow-y-auto p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-white">{editing.id ? `Edit Plan: ${editing.code}` : 'Create Subscription Plan'}</h3>
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Plan Code</label>
                <input disabled={Boolean(editing.id)} value={editing.code || ''} onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} className="adm-input font-mono text-xs" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold text-slate-300">Plan Name</label>
                <input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="adm-input" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold text-slate-300">Tagline</label>
                <input value={editing.tagline || ''} onChange={(e) => setEditing({ ...editing, tagline: e.target.value })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Price (INR Rs)</label>
                <input type="number" value={editing.priceInr ?? 0} onChange={(e) => setEditing({ ...editing, priceInr: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Duration (Months)</label>
                <input type="number" disabled={Boolean(editing.isLifetime)} value={editing.durationMonths ?? 12} onChange={(e) => setEditing({ ...editing, durationMonths: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Commission (%)</label>
                <input type="number" value={editing.commissionRatePct ?? 15} onChange={(e) => setEditing({ ...editing, commissionRatePct: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Sort Order</label>
                <input type="number" value={editing.sortOrder ?? 0} onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Max Alarm Dates</label>
                <input type="number" value={editing.maxAlarmDates ?? 2} onChange={(e) => setEditing({ ...editing, maxAlarmDates: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Max Family Profiles</label>
                <input type="number" value={editing.maxFamilyProfiles ?? 4} onChange={(e) => setEditing({ ...editing, maxFamilyProfiles: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Max Share Members</label>
                <input type="number" value={editing.maxShareMembers ?? 2} onChange={(e) => setEditing({ ...editing, maxShareMembers: Number(e.target.value) })} className="adm-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">Max Receipts</label>
                <input type="number" value={editing.maxReceipts ?? 50} onChange={(e) => setEditing({ ...editing, maxReceipts: Number(e.target.value) })} className="adm-input" />
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-5 sm:col-span-2">
                <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={Boolean(editing.isLifetime)} onChange={(e) => setEditing({ ...editing, isLifetime: e.target.checked })} /> Lifetime</label>
                <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={Boolean(editing.isPopular)} onChange={(e) => setEditing({ ...editing, isPopular: e.target.checked })} /> Popular Badge</label>
                <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={Boolean(editing.isActive)} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} /> Active on Viewer</label>
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-indigo-300">Module Feature Matrix (14 Toggles)</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {FEATURE_LABELS.map((f) => (
                  <label key={f.key} className="adm-subcard flex cursor-pointer items-center gap-2 px-3 py-2 text-xs">
                    <input
                      type="checkbox"
                      checked={Boolean(editing.features?.[f.key])}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          features: { ...(editing.features || {}), [f.key]: e.target.checked },
                        })
                      }
                      className="accent-emerald-500"
                    />
                    <span>{f.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1 block text-xs font-bold text-slate-300">Highlights (one bullet per line)</label>
              <textarea rows={3} value={highlightsText} onChange={(e) => setHighlightsText(e.target.value)} className="adm-textarea text-xs" />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="adm-btn-secondary">Cancel</button>
              <button type="button" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()} className="adm-btn-primary">Save Plan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PaymentsTab({
  onNotice,
  initialFilter = 'ALL',
}: {
  onNotice: (msg: string, isErr?: boolean) => void;
  initialFilter?: string;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState(initialFilter);
  const [searchText, setSearchText] = useState('');
  const [proofUrl, setProofUrl] = useState<string | null>(null);

  const { data: payments = [] } = useQuery({
    queryKey: ['adm-payments', filter],
    queryFn: async () =>
      (await adminApi.get('/payments', { params: { status: filter } })).data.data.items as Array<{
        id: string;
        userName: string;
        userEmail: string;
        planCode: string;
        planName: string;
        originalAmount: string;
        couponCode?: string | null;
        discountAmount: string;
        finalAmount: string;
        paymentMethod: string;
        utrReference: string;
        attachmentId?: string | null;
        invoiceNumber?: string | null;
        reviewNote?: string | null;
        reviewedByAdmin?: { displayName: string; email: string } | null;
        status: string;
        createdAt: string;
      }>,
  });

  const filteredPayments = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter((p) =>
      [p.userName, p.userEmail, p.planCode, p.planName, p.couponCode, p.utrReference, p.invoiceNumber, p.status, p.reviewNote]
        .map((v) => String(v || ''))
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [payments, searchText]);

  const paySummary = useMemo(() => {
    let approvedCnt = 0;
    let approvedAmt = 0;
    let pendingCnt = 0;
    let pendingAmt = 0;
    let rejectedCnt = 0;
    let rejectedAmt = 0;
    let totalDiscounts = 0;
    for (const p of filteredPayments) {
      const amt = Number(p.finalAmount || 0);
      if (p.status === 'APPROVED') {
        approvedCnt++;
        approvedAmt += amt;
        totalDiscounts += Number(p.discountAmount || 0);
      } else if (p.status === 'PENDING_APPROVAL') {
        pendingCnt++;
        pendingAmt += amt;
      } else if (p.status === 'REJECTED') {
        rejectedCnt++;
        rejectedAmt += amt;
      }
    }
    return { approvedCnt, approvedAmt, pendingCnt, pendingAmt, rejectedCnt, rejectedAmt, totalDiscounts };
  }, [filteredPayments]);

  const handleExportPayments = (format: 'csv' | 'xlsx' | 'pdf') => {
    const headers = [
      'Date',
      'Invoice #',
      'Customer',
      'Email',
      'Plan',
      'Original (INR)',
      'Coupon',
      'Discount (INR)',
      'Final (INR)',
      'Method',
      'UTR Reference',
      'Status',
      'Reviewed By',
      'Review Note',
    ];
    const rows = filteredPayments.map((p) => [
      formatShortDate(p.createdAt),
      p.invoiceNumber || '',
      p.userName,
      p.userEmail,
      `${p.planName} (${p.planCode})`,
      p.originalAmount,
      p.couponCode || '',
      p.discountAmount,
      p.finalAmount,
      p.paymentMethod,
      p.utrReference,
      p.status,
      p.reviewedByAdmin?.displayName || p.reviewedByAdmin?.email || '',
      p.reviewNote || '',
    ]);
    const filename = `digidoost-payments-${filter.toLowerCase()}`;
    if (format === 'csv') {
      exportToCsv(filename, headers, rows);
      onNotice(`Exported ${filteredPayments.length} payment rows as CSV.`);
      return;
    }
    if (format === 'xlsx') {
      const approvedRows = rows.filter((_, i) => filteredPayments[i].status === 'APPROVED');
      const pendingRows = rows.filter((_, i) => filteredPayments[i].status === 'PENDING_APPROVAL');
      const rejectedRows = rows.filter((_, i) => filteredPayments[i].status === 'REJECTED');
      exportToExcel(filename, [
        { name: 'Summary', headers: ['Metric', 'Count', 'Amount (INR)'], rows: [
          ['Approved', paySummary.approvedCnt, paySummary.approvedAmt.toFixed(2)],
          ['Pending Approval', paySummary.pendingCnt, paySummary.pendingAmt.toFixed(2)],
          ['Rejected', paySummary.rejectedCnt, paySummary.rejectedAmt.toFixed(2)],
          ['Discounts Given (Approved)', paySummary.approvedCnt, paySummary.totalDiscounts.toFixed(2)],
        ] },
        { name: 'All Payments', headers, rows },
        { name: 'Approved', headers, rows: approvedRows },
        { name: 'Pending', headers, rows: pendingRows },
        { name: 'Rejected', headers, rows: rejectedRows },
      ]);
      onNotice(`Exported multi-sheet Excel payment report (${filteredPayments.length} rows).`);
      return;
    }
    exportToPdfReport({
      filename,
      title: 'Payment Approvals Report',
      subtitle: 'Approved, pending & rejected customer subscription payments with coupon & UTR verification',
      meta: [
        { label: 'Status Filter', value: filter },
        ...(searchText.trim() ? [{ label: 'Search', value: searchText.trim() }] : []),
        { label: 'Records', value: String(filteredPayments.length) },
      ],
      kpis: [
        { label: 'Approved', value: formatInr(paySummary.approvedAmt), sub: `${paySummary.approvedCnt} payments` },
        { label: 'Pending', value: formatInr(paySummary.pendingAmt), sub: `${paySummary.pendingCnt} waiting` },
        { label: 'Rejected', value: formatInr(paySummary.rejectedAmt), sub: `${paySummary.rejectedCnt} declined` },
        { label: 'Discounts', value: formatInr(paySummary.totalDiscounts), sub: 'On approved orders' },
      ],
      sections: [{ title: 'Payment Ledger', headers, rows, emptyText: 'No payment requests match this filter.' }],
    });
    onNotice('Opened printable Payment Approvals PDF report.');
  };

  const approveMutation = useMutation({
    mutationFn: async (id: string) =>
      (await adminApi.post(`/payments/${id}/approve`, { reviewNote: 'Verified by admin console' })).data.data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['adm-payments'] });
      qc.invalidateQueries({ queryKey: ['adm-analytics'] });
      qc.invalidateQueries({ queryKey: ['adm-users'] });
      qc.invalidateQueries({ queryKey: ['adm-referrals'] });
      onNotice(`Approved! Invoice ${res.invoiceNumber}${res.referralOutcome ? ` • Referral: ${res.referralOutcome.status}` : ''}`);
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: string) =>
      adminApi.post(`/payments/${id}/reject`, { reviewNote: 'UTR could not be verified' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-payments'] });
      qc.invalidateQueries({ queryKey: ['adm-analytics'] });
      onNotice('Payment request marked as rejected.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const viewProof = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/admin/payments/${id}/attachment`, {
        headers: { Authorization: `Bearer ${getAdminToken() || ''}` },
      });
      if (!res.ok) throw new Error('Could not load proof image');
      const blob = await res.blob();
      setProofUrl(URL.createObjectURL(blob));
    } catch (err) {
      onNotice(extractAdminError(err), true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-white">Subscription Payment Approvals</h2>
            <p className="text-xs text-slate-400">Verify user UTR numbers &amp; screenshots, and export Approved / Rejected / Pending sheets as Excel, CSV, or PDF.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['ALL', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold ${filter === st ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'}`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="adm-subcard border-emerald-900/60 p-3">
            <p className="text-[10px] font-bold uppercase text-emerald-400">Approved ({paySummary.approvedCnt})</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(paySummary.approvedAmt)}</p>
          </div>
          <div className="adm-subcard border-amber-900/60 p-3">
            <p className="text-[10px] font-bold uppercase text-amber-400">Pending ({paySummary.pendingCnt})</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(paySummary.pendingAmt)}</p>
          </div>
          <div className="adm-subcard border-rose-900/60 p-3">
            <p className="text-[10px] font-bold uppercase text-rose-400">Rejected ({paySummary.rejectedCnt})</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(paySummary.rejectedAmt)}</p>
          </div>
          <div className="adm-subcard border-indigo-900/60 p-3">
            <p className="text-[10px] font-bold uppercase text-indigo-300">Discounts Given</p>
            <p className="mt-1 text-lg font-extrabold text-white">{formatInr(paySummary.totalDiscounts)}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search name, UTR, invoice, coupon..."
              className="adm-input w-64 pl-8 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => handleExportPayments('csv')} className="adm-btn-secondary py-1.5 text-[11px]">
              <Download className="h-3.5 w-3.5 text-sky-400" /> Export CSV
            </button>
            <button type="button" onClick={() => handleExportPayments('xlsx')} className="adm-btn-secondary py-1.5 text-[11px]">
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Export Excel
            </button>
            <button type="button" onClick={() => handleExportPayments('pdf')} className="adm-btn-primary py-1.5 text-[11px]">
              <FileText className="h-3.5 w-3.5" /> Export PDF
            </button>
          </div>
        </div>
      </div>

      <div className="adm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">User &amp; Date</th>
                <th className="px-4 py-3">Plan &amp; Coupon</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">UTR / Method</th>
                <th className="px-4 py-3">Status &amp; Review</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredPayments.map((p) => (
                <tr key={p.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3">
                    <p className="font-bold text-white">{p.userName}</p>
                    <p className="text-[11px] text-slate-400">{p.userEmail}</p>
                    <p className="text-[10px] text-slate-500">{formatShortDate(p.createdAt)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-bold text-indigo-300">{p.planName}</p>
                    {p.couponCode && <p className="text-[10px] text-emerald-400">Coupon {p.couponCode} (-₹{p.discountAmount})</p>}
                  </td>
                  <td className="px-4 py-3 font-bold text-white">₹{p.finalAmount}</td>
                  <td className="px-4 py-3">
                    <p className="font-mono text-slate-200">{p.utrReference}</p>
                    <p className="text-[10px] text-slate-400">{p.paymentMethod} {p.invoiceNumber ? `• ${p.invoiceNumber}` : ''}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        p.status === 'APPROVED'
                          ? 'bg-emerald-950 text-emerald-300'
                          : p.status === 'PENDING_APPROVAL'
                          ? 'bg-amber-950 text-amber-300'
                          : 'bg-rose-950 text-rose-300'
                      }`}
                    >
                      {p.status}
                    </span>
                    {p.reviewNote && <p className="mt-1 max-w-[180px] text-[10px] text-slate-400">{p.reviewNote}</p>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {p.attachmentId && (
                        <button type="button" onClick={() => void viewProof(p.id)} className="adm-btn-secondary px-2.5 py-1.5">
                          <Eye className="h-3.5 w-3.5" /> Proof
                        </button>
                      )}
                      {p.status === 'PENDING_APPROVAL' && (
                        <>
                          <button type="button" onClick={() => approveMutation.mutate(p.id)} className="adm-btn-primary px-2.5 py-1.5">
                            <Check className="h-3.5 w-3.5" /> Approve
                          </button>
                          <button type="button" onClick={() => rejectMutation.mutate(p.id)} className="adm-btn-danger px-2.5 py-1.5">
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredPayments.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">No payment requests found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {proofUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setProofUrl(null)}>
          <div className="adm-card max-w-2xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex justify-between">
              <h4 className="text-sm font-bold text-white">Payment Proof Screenshot</h4>
              <button type="button" onClick={() => setProofUrl(null)} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <img src={proofUrl} alt="Payment proof" className="max-h-[75vh] rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}

export function CouponsTab({ onNotice }: { onNotice: (msg: string, isErr?: boolean) => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    code: '',
    description: '',
    discountType: 'PERCENT' as 'PERCENT' | 'FLAT',
    discountValue: 15,
    maxUses: 100,
  });

  const { data: coupons = [] } = useQuery({
    queryKey: ['adm-coupons'],
    queryFn: async () =>
      (await adminApi.get('/coupons')).data.data.items as Array<{
        id: string;
        code: string;
        description?: string | null;
        discountType: string;
        discountValue: number;
        maxUses: number | null;
        usedCount: number;
        isActive: boolean;
      }>,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      adminApi.post('/coupons', {
        ...form,
        code: form.code.trim().toUpperCase(),
        discountValue: Number(form.discountValue),
        maxUses: form.maxUses ? Number(form.maxUses) : null,
        isActive: true,
      }),
    onSuccess: () => {
      setForm({ code: '', description: '', discountType: 'PERCENT', discountValue: 15, maxUses: 100 });
      qc.invalidateQueries({ queryKey: ['adm-coupons'] });
      onNotice('Coupon created!');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => adminApi.patch(`/coupons/${id}`, { isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['adm-coupons'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => adminApi.delete(`/coupons/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-coupons'] });
      onNotice('Coupon deleted.');
    },
  });

  return (
    <div className="space-y-5">
      <div className="adm-card space-y-3 p-5">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white"><Tag className="h-5 w-5 text-indigo-400" /> Promo Codes & Coupons</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <input placeholder="CODE (e.g. DIWALI30)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className="adm-input font-mono text-xs" />
          <input placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="adm-input text-xs" />
          <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value as 'PERCENT' | 'FLAT' })} className="adm-select text-xs">
            <option value="PERCENT">Percent (%)</option>
            <option value="FLAT">Flat (Rs)</option>
          </select>
          <input type="number" placeholder="Value" value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: Number(e.target.value) })} className="adm-input text-xs" />
          <button type="button" disabled={!form.code.trim() || createMutation.isPending} onClick={() => createMutation.mutate()} className="adm-btn-primary">
            <Plus className="h-3.5 w-3.5" /> Add Coupon
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {coupons.map((c) => (
          <div key={c.id} className="adm-card flex items-center justify-between p-4">
            <div>
              <p className="font-mono text-base font-extrabold text-indigo-300">{c.code}</p>
              <p className="text-xs text-slate-300">
                {c.discountType === 'PERCENT' ? `${c.discountValue}% OFF` : `Rs ${c.discountValue} OFF`} • Used {c.usedCount}/{c.maxUses ?? '∞'}
              </p>
              {c.description && <p className="text-[11px] text-slate-500">{c.description}</p>}
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <button type="button" onClick={() => toggleMutation.mutate({ id: c.id, isActive: !c.isActive })} className="adm-btn-secondary py-1 text-[10px]">
                {c.isActive ? <><CheckCircle2 className="h-3 w-3 text-emerald-400" /> Active</> : 'Enable'}
              </button>
              <button type="button" onClick={() => deleteMutation.mutate(c.id)} className="adm-btn-danger py-1 text-[10px]">
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
