import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { adminApi, extractAdminError } from '../services/adminApi';
import {
  buildResourceTable,
  downloadUserDossier,
  exportToCsv,
  exportToExcel,
  exportToPdfReport,
  formatShortDate,
} from '../utils/exportReports';

interface ResourceDef {
  key: string;
  label: string;
}

interface AdminUserOption {
  id: string;
  email: string;
  displayName?: string;
  profile?: { displayName: string } | null;
}

const SAMPLE_TEMPLATES: Record<string, Record<string, unknown>> = {
  notes: { title: 'Admin Notice', content: 'Created from Admin Control Console', category: 'General', isPinned: false },
  reminders: {
    title: 'Sample Reminder',
    category: 'GENERAL',
    priority: 'MEDIUM',
    scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
    timezone: 'Asia/Kolkata',
    soundEnabled: true,
  },
  tasks: { title: 'Sample Task', priority: 'MEDIUM', status: 'TODO' },
  calendar_events: {
    title: 'Scheduled Event',
    eventType: 'PERSONAL',
    startsAt: new Date(Date.now() + 3600_000).toISOString(),
    endsAt: new Date(Date.now() + 7200_000).toISOString(),
    timezone: 'Asia/Kolkata',
    color: '#4f46e5',
  },
  routines: { title: 'Water Break', type: 'WATER', targetTime: '11:00', targetDays: [0, 1, 2, 3, 4, 5, 6] },
  transactions: {
    direction: 'EXPENSE',
    amount: '100.00',
    currency: 'INR',
    title: 'Adjustment Entry',
    paymentMode: 'UPI',
    paymentStatus: 'PAID',
    occurredAt: new Date().toISOString(),
    timezone: 'Asia/Kolkata',
  },
  budgets: {
    name: 'Custom Budget',
    period: 'MONTHLY',
    limitAmount: '5000.00',
    currency: 'INR',
    alertThresholdPct: 80,
    startsAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
  },
  categories: { name: 'Custom Category', type: 'EXPENSE', color: '#4f46e5', icon: 'tag' },
  contacts: { name: 'New Contact', phone: '+919800000000', circleGroup: 'FRIEND', contactFrequencyDays: 30 },
  family_care_profiles: { name: 'Family Member', roleType: 'ELDER', ageGroup: '60 yrs', zeroUiToken: `care-${Date.now()}`, zeroUiEnabled: true },
  family_care_items: { itemType: 'TASK', title: 'Care Checklist Item', visibilityScope: 'SHARED_ALL', status: 'PENDING' },
  wellness_daily_logs: { logDate: new Date().toISOString().slice(0, 10), stepsCount: 6000, waterGlasses: 7, workoutMinutes: 30, sleepHours: '7.0', workHours: '8.0', stressLevel: 2 },
  whatsapp_templates: { name: 'Custom WA Template', category: 'GENERAL', body: 'Hello {{name}}, reminder from Digidoost!', isDefault: false },
  notifications: { type: 'SYSTEM', title: 'Admin Message', body: 'Hello from Digidoost support!', actionUrl: '/dashboard' },
};

export function DataExplorerTab({
  onNotice,
  initialUserId = '',
  initialResource = 'ai_searches',
}: {
  onNotice: (msg: string, isErr?: boolean) => void;
  initialUserId?: string;
  initialResource?: string;
}) {
  const qc = useQueryClient();
  const [selectedResource, setSelectedResource] = useState(initialResource);
  const [selectedUserId, setSelectedUserId] = useState(initialUserId);
  const [searchText, setSearchText] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'USER' | 'ASSISTANT'>('ALL');
  const [limit, setLimit] = useState(500);
  const [exportingDossier, setExportingDossier] = useState(false);

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [targetUserId, setTargetUserId] = useState('');

  const isAiSearches = selectedResource === 'ai_searches';

  const { data: resources = [] } = useQuery({
    queryKey: ['adm-data-resources'],
    queryFn: async () => (await adminApi.get('/data')).data.data.resources as ResourceDef[],
  });

  const { data: users = [] } = useQuery({
    queryKey: ['adm-users-mini'],
    queryFn: async () => (await adminApi.get('/users')).data.data.items as AdminUserOption[],
  });

  const {
    data: rows = [],
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['adm-data-rows', selectedResource, selectedUserId, limit],
    queryFn: async () =>
      (
        await adminApi.get(`/data/${selectedResource}`, {
          params: {
            limit,
            ...(selectedUserId ? { userId: selectedUserId } : {}),
          },
        })
      ).data.data.items as Array<Record<string, unknown>>,
  });

  const selectedUserObj = useMemo(
    () => users.find((u) => u.id === selectedUserId) || null,
    [users, selectedUserId]
  );

  const selectedResourceLabel = useMemo(
    () => resources.find((r) => r.key === selectedResource)?.label || selectedResource,
    [resources, selectedResource]
  );

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rows.filter((r) => {
      if (isAiSearches && roleFilter !== 'ALL' && String(r.role || '').toUpperCase() !== roleFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        r.title,
        r.name,
        r.content,
        r.body,
        r.userName,
        r.userEmail,
        r.conversationTitle,
        r.channel,
        r.model,
        r.provider,
        r.category,
        r.status,
        r.direction,
        r.role,
      ]
        .map((v) => String(v || ''))
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, searchText, roleFilter, isAiSearches]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(jsonText) as Record<string, unknown>;
      } catch {
        throw new Error('Invalid JSON payload.');
      }
      if (modalMode === 'create') {
        const uid = targetUserId || (parsed.userId as string) || users[0]?.id;
        if (!uid) throw new Error('Select a target user.');
        await adminApi.post(`/data/${selectedResource}`, { ...parsed, userId: uid });
      } else if (modalMode === 'edit' && editingId) {
        await adminApi.patch(`/data/${selectedResource}/${editingId}`, parsed);
      }
    },
    onSuccess: () => {
      setModalMode(null);
      setEditingId(null);
      qc.invalidateQueries({ queryKey: ['adm-data-rows', selectedResource] });
      onNotice(`${selectedResourceLabel} record saved.`);
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => adminApi.delete(`/data/${selectedResource}/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-data-rows', selectedResource] });
      onNotice('Record deleted.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const openCreate = () => {
    setModalMode('create');
    setEditingId(null);
    setTargetUserId(selectedUserId || users[0]?.id || '');
    setJsonText(JSON.stringify(SAMPLE_TEMPLATES[selectedResource] || { title: 'New Item' }, null, 2));
  };

  const openEdit = (row: Record<string, unknown>) => {
    const clean = { ...row };
    delete clean.id;
    delete clean.userId;
    delete clean.userName;
    delete clean.userEmail;
    delete clean.createdAt;
    delete clean.updatedAt;
    setModalMode('edit');
    setEditingId(String(row.id));
    setJsonText(JSON.stringify(clean, null, 2));
  };

  const scopeLabel = selectedUserObj
    ? selectedUserObj.displayName || selectedUserObj.profile?.displayName || selectedUserObj.email
    : 'all-users';

  const handleExportCurrent = (format: 'csv' | 'xlsx' | 'pdf') => {
    const { headers, dataRows } = buildResourceTable(selectedResource, filteredRows);
    const filename = `digidoost-${selectedResource}-${scopeLabel}`;
    const targetName = selectedUserObj
      ? `${selectedUserObj.displayName || selectedUserObj.profile?.displayName || selectedUserObj.email} (${selectedUserObj.email})`
      : 'All Users Combined';

    if (format === 'csv') {
      exportToCsv(filename, headers, dataRows);
      onNotice(`CSV downloaded (${filteredRows.length} rows — ${targetName}).`);
      return;
    }
    if (format === 'xlsx') {
      exportToExcel(filename, [{ name: selectedResourceLabel, headers, rows: dataRows }]);
      onNotice(`Excel workbook downloaded (${filteredRows.length} rows — ${targetName}).`);
      return;
    }

    const userQueries = isAiSearches ? filteredRows.filter((r) => r.role === 'USER').length : 0;
    const uniqueUsers = new Set(filteredRows.map((r) => String(r.userId || r.userEmail || ''))).size;
    exportToPdfReport({
      filename,
      title: `${selectedResourceLabel} — ${selectedUserObj ? scopeLabel : 'All Users'}`,
      subtitle: isAiSearches
        ? 'Complete search queries and assistant conversations log (supports Bengali, Hindi, English & ₹)'
        : `Live records export from ${selectedResourceLabel}`,
      meta: [
        { label: 'Scope', value: targetName },
        { label: 'Module', value: selectedResourceLabel },
        ...(searchText.trim() ? [{ label: 'Search Filter', value: searchText.trim() }] : []),
        ...(isAiSearches && roleFilter !== 'ALL' ? [{ label: 'Role Filter', value: roleFilter }] : []),
      ],
      kpis: [
        { label: 'Total Rows', value: String(filteredRows.length), sub: `Limit: ${limit}` },
        { label: 'Unique Users', value: String(uniqueUsers), sub: selectedUserObj ? 'Individual Report' : 'All Users' },
        ...(isAiSearches
          ? [{ label: 'User Searches', value: String(userQueries), sub: `${filteredRows.length - userQueries} replies` }]
          : []),
      ],
      sections: [
        {
          title: selectedResourceLabel,
          headers,
          rows: dataRows,
          emptyText: 'No matching records found for the selected filters.',
        },
      ],
    });
    onNotice(`Opened printable PDF report for ${targetName}.`);
  };

  const handleDossier = async (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!selectedUserId) return;
    setExportingDossier(true);
    try {
      await downloadUserDossier(selectedUserId, format, onNotice);
    } finally {
      setExportingDossier(false);
    }
  };

  const summarizeRow = (row: Record<string, unknown>) => {
    return String(row.title || row.name || row.body || row.logDate || row.direction || row.id).slice(0, 80);
  };

  const subSummarize = (row: Record<string, unknown>) => {
    const parts: string[] = [];
    if (row.amount !== undefined) parts.push(`₹${row.amount}`);
    if (row.limitAmount !== undefined) parts.push(`Limit ₹${row.limitAmount}`);
    if (row.principalAmount !== undefined) parts.push(`Principal ₹${row.principalAmount}`);
    if (row.category) parts.push(String(row.category));
    if (row.status) parts.push(String(row.status));
    if (row.type) parts.push(String(row.type));
    if (row.scheduledAt) parts.push(formatShortDate(row.scheduledAt));
    if (row.forDate) parts.push(String(row.forDate));
    if (row.phone) parts.push(String(row.phone));
    if (row.roleType) parts.push(String(row.roleType));
    return parts.join(' • ') || String(row.content || '').slice(0, 75);
  };

  return (
    <div className="space-y-5">
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
              <Database className="h-5 w-5 text-indigo-400" /> A-to-Z Data Explorer &amp; Search History Exports
            </h2>
            <p className="text-xs text-slate-400">
              Inspect every user&apos;s AI searches &amp; module records. Export all users combined or individual personal reports as CSV, Excel, or PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="adm-select w-60 text-xs"
            >
              <option value="">All Users (Combined Report)</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName || u.profile?.displayName || u.email} ({u.email})
                </option>
              ))}
            </select>
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="adm-select w-28 text-xs"
              title="Maximum rows loaded"
            >
              <option value={150}>150 rows</option>
              <option value={500}>500 rows</option>
              <option value={1000}>1000 rows</option>
            </select>
            <button type="button" onClick={() => void refetch()} className="adm-btn-secondary">
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Refresh
            </button>
            {!isAiSearches && (
              <button type="button" onClick={openCreate} className="adm-btn-primary">
                <Plus className="h-3.5 w-3.5" /> Add Record
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {resources.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setSelectedResource(r.key)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                selectedResource === r.key
                  ? 'bg-indigo-600 text-white shadow'
                  : 'border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-600'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Filter text, name, email, query..."
                className="adm-input w-64 pl-8 text-xs"
              />
            </div>
            {isAiSearches && (
              <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                {(['ALL', 'USER', 'ASSISTANT'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      roleFilter === r ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {r === 'ALL' ? 'All Msgs' : r === 'USER' ? 'User Searches' : 'Replies'}
                  </button>
                ))}
              </div>
            )}
            <span className="text-[11px] font-semibold text-slate-400">{filteredRows.length} records shown</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => handleExportCurrent('csv')} className="adm-btn-secondary py-1.5 text-[11px]">
              <Download className="h-3.5 w-3.5 text-sky-400" /> {selectedUserObj ? 'User CSV' : 'All CSV'}
            </button>
            <button type="button" onClick={() => handleExportCurrent('xlsx')} className="adm-btn-secondary py-1.5 text-[11px]">
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> {selectedUserObj ? 'User Excel' : 'All Excel'}
            </button>
            <button type="button" onClick={() => handleExportCurrent('pdf')} className="adm-btn-primary py-1.5 text-[11px]">
              <FileText className="h-3.5 w-3.5" /> {selectedUserObj ? 'User PDF' : 'All PDF'}
            </button>
            {selectedUserObj && (
              <>
                <span className="mx-1 hidden h-5 w-px bg-slate-700 sm:inline-block" />
                <button
                  type="button"
                  disabled={exportingDossier}
                  onClick={() => void handleDossier('xlsx')}
                  className="adm-btn-secondary border-emerald-700/70 py-1.5 text-[11px] text-emerald-300"
                  title="All 15 modules in one Excel workbook"
                >
                  <FolderArchive className="h-3.5 w-3.5" /> Full Dossier Excel
                </button>
                <button
                  type="button"
                  disabled={exportingDossier}
                  onClick={() => void handleDossier('pdf')}
                  className="adm-btn-secondary border-indigo-600/70 py-1.5 text-[11px] text-indigo-300"
                  title="Complete personal PDF report across all modules"
                >
                  <FileText className="h-3.5 w-3.5" /> Full Dossier PDF
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="adm-card overflow-hidden">
        <div className="overflow-x-auto">
          {isAiSearches ? (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Search Query / Reply</th>
                  <th className="px-4 py-3">Channel / Model</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredRows.map((row) => (
                  <tr key={String(row.id)} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 align-top">
                      <p className="font-bold text-white">{String(row.userName || '—')}</p>
                      <p className="text-[10px] text-slate-400">{String(row.userEmail || '')}</p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          row.role === 'USER' ? 'bg-indigo-950 text-indigo-300' : 'bg-teal-950 text-teal-300'
                        }`}
                      >
                        {String(row.role || '')}
                      </span>
                    </td>
                    <td className="max-w-md px-4 py-3 align-top">
                      <p className="whitespace-pre-wrap break-words text-slate-100">{String(row.content || '')}</p>
                      {Boolean(row.conversationTitle) && (
                        <p className="mt-1 text-[10px] text-slate-500">Chat: {String(row.conversationTitle)}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-[11px] text-slate-300">
                      <div>{String(row.channel || 'WEB')}</div>
                      {Boolean(row.model || row.provider) && (
                        <div className="font-mono text-[10px] text-slate-500">{String(row.model || row.provider)}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[11px] text-slate-400">
                      {formatShortDate(row.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void downloadUserDossier(String(row.userId || ''), 'pdf', onNotice)}
                          className="adm-btn-secondary px-2 py-1 text-[10px]"
                          title="Download this user's full PDF dossier"
                        >
                          <FileText className="h-3 w-3 text-indigo-300" /> PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('Delete this chat message log permanently?')) {
                              deleteMutation.mutate(String(row.id));
                            }
                          }}
                          className="adm-btn-danger px-2 py-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      No AI search queries or chat messages found for this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Record</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredRows.map((row) => (
                  <tr key={String(row.id)} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-white">
                      <div>{summarizeRow(row)}</div>
                      <div className="font-mono text-[10px] text-slate-500">{String(row.id)}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{subSummarize(row) || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-200">{String(row.userName || '—')}</div>
                      <div className="text-[10px] text-slate-400">{String(row.userEmail || String(row.userId || '').slice(0, 12))}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button type="button" onClick={() => openEdit(row)} className="adm-btn-secondary px-2.5 py-1.5">
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete this ${selectedResourceLabel} record permanently?`)) {
                              deleteMutation.mutate(String(row.id));
                            }
                          }}
                          className="adm-btn-danger px-2.5 py-1.5"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                      No records found in {selectedResourceLabel}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="adm-card w-full max-w-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">
                {modalMode === 'create' ? `Create ${selectedResourceLabel} Row` : `Edit ${selectedResourceLabel} (${editingId})`}
              </h3>
              <button type="button" onClick={() => setModalMode(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            {modalMode === 'create' && (
              <div className="mb-3">
                <label className="mb-1 block text-xs font-bold text-slate-300">Target User</label>
                <select value={targetUserId} onChange={(e) => setTargetUserId(e.target.value)} className="adm-select">
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName || u.profile?.displayName || u.email} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <label className="mb-1 block text-xs font-bold text-slate-300">JSON Payload</label>
            <textarea
              rows={14}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              className="adm-textarea font-mono text-xs"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setModalMode(null)} className="adm-btn-secondary">Cancel</button>
              <button type="button" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()} className="adm-btn-primary">
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
