import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BellRing, BookOpen, Brain, Clock, Eye, EyeOff, Pin, Plus, Search, Trash2, Wallet } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';

interface NoteItem {
  id: string;
  title: string;
  content: string;
  category: string;
  forDate?: string | null;
  tags?: string[] | null;
  isPinned: boolean;
  updatedAt: string;
}

interface MemoryItem {
  id: string;
  category: string;
  key: string;
  content: string;
  importance: number;
  isActive: boolean;
  sources: Array<{ sourceType: string }>;
}

export function NotesMemoryPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';
  const currency = user?.preferences?.currency || 'INR';
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'notes' | 'memories'>('notes');
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [memModalOpen, setMemModalOpen] = useState(false);
  const [alarmTargetNote, setAlarmTargetNote] = useState<NoteItem | null>(null);
  const [attachAt, setAttachAt] = useState(() => toLocalDateTimeInputValue(Date.now() + 1800_000));
  const [attachRepeat, setAttachRepeat] = useState<'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY'>('NONE');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [noteForm, setNoteForm] = useState({
    title: '',
    content: '',
    category: 'General',
    forDate: toLocalDateTimeInputValue(new Date()).slice(0, 10),
    isPinned: false,
    withAlarm: true,
    reminderLocal: toLocalDateTimeInputValue(Date.now() + 3600_000),
    repeat: 'NONE' as 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY',
    withFinance: false,
    financeDir: 'EXPENSE' as 'INCOME' | 'EXPENSE',
    financeAmount: '',
    financeMode: 'CASH' as 'CASH' | 'UPI' | 'BANK' | 'CARD',
    withDebt: false,
    debtDir: 'LENT' as 'LENT' | 'BORROWED',
    debtAmount: '',
    debtContact: '',
  });
  const [memForm, setMemForm] = useState({ category: 'PREFERENCE', key: '', content: '', importance: 4 });

  const { data: notes = [] } = useQuery({
    queryKey: ['notes', search],
    queryFn: async () => (await api.get('/notes', { params: search ? { q: search } : {} })).data.data.items as NoteItem[],
  });

  const { data: memories = [] } = useQuery({
    queryKey: ['memories', search],
    queryFn: async () =>
      (await api.get('/memories', { params: { activeOnly: 'false', ...(search ? { q: search } : {}) } })).data.data.items as MemoryItem[],
  });

  const createNoteMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/notes', {
        title: noteForm.title.trim(),
        content: noteForm.content.trim() || noteForm.title.trim(),
        category: noteForm.category.trim() || 'General',
        forDate: noteForm.forDate || null,
        isPinned: noteForm.isPinned,
        reminderAt: noteForm.withAlarm && noteForm.reminderLocal ? new Date(noteForm.reminderLocal).toISOString() : null,
        reminderCategory: noteForm.withDebt ? 'DEBT' : noteForm.withFinance ? 'PAYMENT' : 'GENERAL',
        reminderPriority: 'HIGH',
        isRecurring: noteForm.withAlarm && noteForm.repeat !== 'NONE',
        frequency: noteForm.withAlarm && noteForm.repeat !== 'NONE' ? noteForm.repeat : undefined,
        ...(noteForm.withFinance && noteForm.financeAmount
          ? {
              linkedFinance: {
                direction: noteForm.financeDir,
                amount: noteForm.financeAmount,
                paymentMode: noteForm.financeMode,
              },
            }
          : {}),
        ...(noteForm.withDebt && noteForm.debtAmount && noteForm.debtContact.trim()
          ? {
              linkedDebt: {
                direction: noteForm.debtDir,
                amount: noteForm.debtAmount,
                contactName: noteForm.debtContact.trim(),
              },
            }
          : {}),
      });
    },
    onSuccess: () => {
      setNoteModalOpen(false);
      setNoteForm({
        ...noteForm,
        title: '',
        content: '',
        financeAmount: '',
        debtAmount: '',
        debtContact: '',
        withFinance: false,
        withDebt: false,
      });
      setError(null);
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 4000);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['debts-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const attachAlarmMutation = useMutation({
    mutationFn: async () => {
      if (!alarmTargetNote) return;
      unlockAlarmAudio();
      await api.post(`/notes/${alarmTargetNote.id}/attach-alarm`, {
        scheduledAt: new Date(attachAt).toISOString(),
        isRecurring: attachRepeat !== 'NONE',
        frequency: attachRepeat !== 'NONE' ? attachRepeat : undefined,
        priority: 'HIGH',
      });
    },
    onSuccess: () => {
      setAlarmTargetNote(null);
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 4000);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const togglePinNote = useMutation({
    mutationFn: async (n: NoteItem) => api.patch(`/notes/${n.id}`, { isPinned: !n.isPinned }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notes'] }),
  });

  const deleteNote = useMutation({
    mutationFn: async (id: string) => api.delete(`/notes/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notes'] }),
  });

  const createMemMutation = useMutation({
    mutationFn: async () => api.post('/memories', memForm),
    onSuccess: () => {
      setMemModalOpen(false);
      setMemForm({ category: 'PREFERENCE', key: '', content: '', importance: 4 });
      queryClient.invalidateQueries({ queryKey: ['memories'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const toggleMemoryActive = useMutation({
    mutationFn: async (m: MemoryItem) => api.patch(`/memories/${m.id}`, { isActive: !m.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['memories'] }),
  });

  const deleteMemory = useMutation({
    mutationFn: async (id: string) => api.delete(`/memories/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['memories'] }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('notes.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('notes.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('notes.searchPlaceholder')}
              className="ui-input h-10 pl-9"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              if (tab === 'notes') setNoteModalOpen(true);
              else setMemModalOpen(true);
            }}
            className="ui-btn-primary h-10 text-xs"
          >
            <Plus className="h-4 w-4" /> {tab === 'notes' ? t('notes.newNote') : t('notes.newMemory')}
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setTab('notes')}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold ${tab === 'notes' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}
        >
          {t('notes.tabs.notes')} ({notes.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('memories')}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold ${tab === 'memories' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}
        >
          {t('notes.tabs.memories')} ({memories.length})
        </button>
      </div>

      {tab === 'notes' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {notes.map((n) => {
            const tags = Array.isArray(n.tags) ? n.tags : [];
            const alarmTag = tags.find((tg) => tg.startsWith('alarm:'));
            const alarmIso = alarmTag ? alarmTag.slice(6) : null;
            return (
              <AppCard key={n.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="indigo">{n.category}</Badge>
                      {n.forDate && <Badge variant="amber">{n.forDate}</Badge>}
                      {alarmIso && (
                        <Badge variant="emerald">
                          <BellRing className="h-3 w-3" /> {formatDateTime(alarmIso, tz)}
                        </Badge>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePinNote.mutate(n)}
                      aria-label="Pin note"
                      className={`rounded-lg p-1.5 ${n.isPinned ? 'text-amber-500' : 'text-slate-500 dark:text-slate-400'}`}
                    >
                      <Pin className="h-4 w-4" />
                    </button>
                  </div>
                  <h3 className="mt-2.5 text-base font-bold text-slate-900 dark:text-white">{n.title}</h3>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-200">{n.content}</p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <span>{formatDateTime(n.updatedAt, tz)}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAlarmTargetNote(n);
                        setAttachAt(toLocalDateTimeInputValue(Date.now() + 1800_000));
                      }}
                      className="ui-btn-secondary h-7 px-2 text-[11px]"
                    >
                      <Clock className="h-3 w-3 text-indigo-600 dark:text-indigo-400" /> {t('notes.attachAlarmBtn')}
                    </button>
                    <button type="button" onClick={() => deleteNote.mutate(n.id)} aria-label={t('common.delete')} className="rounded-lg p-1 text-slate-500 hover:text-rose-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </AppCard>
            );
          })}
          {notes.length === 0 && (
            <div className="col-span-full">
              <EmptyState
                icon={BookOpen}
                title={t('notes.emptyTitle')}
                description={t('notes.emptyDesc')}
                action={
                  <button type="button" onClick={() => setNoteModalOpen(true)} className="ui-btn-primary text-xs">
                    <Plus className="h-4 w-4" /> {t('notes.newNote')}
                  </button>
                }
              />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {memories.map((m) => (
            <AppCard key={m.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="teal">{m.category}</Badge>
                    <Badge variant={m.isActive ? 'emerald' : 'neutral'}>{m.isActive ? 'Active' : 'Paused'}</Badge>
                  </div>
                  <h4 className="mt-2 text-base font-bold text-slate-900 dark:text-white">{m.key}</h4>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{m.content}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => toggleMemoryActive.mutate(m)} className="ui-btn-secondary px-3 py-1.5 text-xs">
                    {m.isActive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {m.isActive ? 'Pause' : 'Enable'}
                  </button>
                  <button type="button" onClick={() => deleteMemory.mutate(m.id)} className="rounded-xl p-2 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-950">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </AppCard>
          ))}
          {memories.length === 0 && <EmptyState icon={Brain} title={t('notes.emptyTitle')} description={t('notes.emptyDesc')} />}
        </div>
      )}

      {/* Rich Manual Note + Alarm + Finance/Debt Composer */}
      <Modal open={noteModalOpen} onClose={() => setNoteModalOpen(false)} title={t('notes.newNote')}>
        <div className="max-h-[75vh] space-y-3.5 overflow-y-auto pr-1">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <input
            type="text"
            value={noteForm.title}
            onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
            placeholder={t('notes.titlePlaceholder')}
            className="ui-input"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={noteForm.category}
              onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value })}
              placeholder={t('notes.categoryPlaceholder')}
              className="ui-input"
            />
            <div>
              <input
                type="date"
                value={noteForm.forDate}
                onChange={(e) => setNoteForm({ ...noteForm, forDate: e.target.value })}
                aria-label={t('notes.forDateLabel')}
                className="ui-input"
              />
            </div>
          </div>
          <textarea
            rows={3}
            value={noteForm.content}
            onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })}
            placeholder={t('notes.contentPlaceholder')}
            className="ui-textarea"
          />

          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <input type="checkbox" checked={noteForm.isPinned} onChange={(e) => setNoteForm({ ...noteForm, isPinned: e.target.checked })} />
            <Pin className="h-3.5 w-3.5 text-amber-500" /> {t('notes.pinCheck')}
          </label>

          <div className="app-subcard space-y-2.5 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <input type="checkbox" checked={noteForm.withAlarm} onChange={(e) => setNoteForm({ ...noteForm, withAlarm: e.target.checked })} />
              <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('notes.alarmCheck')}
            </label>
            {noteForm.withAlarm && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="datetime-local"
                  value={noteForm.reminderLocal}
                  onChange={(e) => setNoteForm({ ...noteForm, reminderLocal: e.target.value })}
                  className="ui-input h-9 text-xs"
                />
                <select
                  value={noteForm.repeat}
                  onChange={(e) => setNoteForm({ ...noteForm, repeat: e.target.value as 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' })}
                  className="ui-select h-9 text-xs"
                >
                  <option value="NONE">{t('quickNote.noRepeat')}</option>
                  <option value="DAILY">{t('quickNote.dailyRepeat')}</option>
                  <option value="WEEKLY">{t('quickNote.weeklyRepeat')}</option>
                  <option value="MONTHLY">{t('quickNote.monthlyRepeat')}</option>
                </select>
              </div>
            )}
          </div>

          <div className="app-subcard space-y-2.5 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <input type="checkbox" checked={noteForm.withFinance} onChange={(e) => setNoteForm({ ...noteForm, withFinance: e.target.checked })} />
              <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> {t('notes.financeCheck')}
            </label>
            {noteForm.withFinance && (
              <div className="grid grid-cols-3 gap-2">
                <select value={noteForm.financeDir} onChange={(e) => setNoteForm({ ...noteForm, financeDir: e.target.value as 'INCOME' | 'EXPENSE' })} className="ui-select h-9 px-2 text-xs">
                  <option value="EXPENSE">EXPENSE</option>
                  <option value="INCOME">INCOME</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={noteForm.financeAmount}
                  onChange={(e) => setNoteForm({ ...noteForm, financeAmount: e.target.value })}
                  placeholder={currency}
                  className="ui-input h-9 text-xs"
                />
                <select value={noteForm.financeMode} onChange={(e) => setNoteForm({ ...noteForm, financeMode: e.target.value as 'CASH' | 'UPI' | 'BANK' | 'CARD' })} className="ui-select h-9 px-2 text-xs">
                  <option value="CASH">CASH</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK">BANK</option>
                  <option value="CARD">CARD</option>
                </select>
              </div>
            )}
          </div>

          <div className="app-subcard space-y-2.5 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <input type="checkbox" checked={noteForm.withDebt} onChange={(e) => setNoteForm({ ...noteForm, withDebt: e.target.checked })} />
              <Clock className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" /> {t('notes.debtCheck')}
            </label>
            {noteForm.withDebt && (
              <div className="grid grid-cols-3 gap-2">
                <select value={noteForm.debtDir} onChange={(e) => setNoteForm({ ...noteForm, debtDir: e.target.value as 'LENT' | 'BORROWED' })} className="ui-select h-9 px-2 text-xs">
                  <option value="LENT">LENT (+)</option>
                  <option value="BORROWED">BORROWED (-)</option>
                </select>
                <input
                  type="text"
                  value={noteForm.debtContact}
                  onChange={(e) => setNoteForm({ ...noteForm, debtContact: e.target.value })}
                  placeholder={t('debts.contactNamePlaceholder')}
                  className="ui-input h-9 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={noteForm.debtAmount}
                  onChange={(e) => setNoteForm({ ...noteForm, debtAmount: e.target.value })}
                  placeholder={currency}
                  className="ui-input h-9 text-xs"
                />
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!noteForm.title.trim() || createNoteMutation.isPending}
            onClick={() => createNoteMutation.mutate()}
            className="ui-btn-primary h-11 w-full text-sm"
          >
            {createNoteMutation.isPending ? t('common.saving') : t('notes.saveNoteBtn')}
          </button>
        </div>
      </Modal>

      {/* Attach Alarm to Existing Handwritten Note */}
      <Modal open={Boolean(alarmTargetNote)} onClose={() => setAlarmTargetNote(null)} title={t('notes.alarmSetModalTitle')}>
        <div className="space-y-4">
          <p className="text-sm font-bold text-slate-900 dark:text-white">{alarmTargetNote?.title}</p>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('quickNote.alarmTimeLabel')}</label>
            <input type="datetime-local" value={attachAt} onChange={(e) => setAttachAt(e.target.value)} className="ui-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('quickNote.repeatLabel')}</label>
            <select value={attachRepeat} onChange={(e) => setAttachRepeat(e.target.value as 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY')} className="ui-select">
              <option value="NONE">{t('quickNote.noRepeat')}</option>
              <option value="DAILY">{t('quickNote.dailyRepeat')}</option>
              <option value="WEEKLY">{t('quickNote.weeklyRepeat')}</option>
              <option value="MONTHLY">{t('quickNote.monthlyRepeat')}</option>
            </select>
          </div>
          <button type="button" disabled={attachAlarmMutation.isPending} onClick={() => attachAlarmMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {attachAlarmMutation.isPending ? t('common.saving') : t('reminders.createBtn')}
          </button>
        </div>
      </Modal>

      <Modal open={memModalOpen} onClose={() => setMemModalOpen(false)} title={t('notes.newMemory')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <select value={memForm.category} onChange={(e) => setMemForm({ ...memForm, category: e.target.value })} className="ui-select">
            {['PREFERENCE', 'FACT', 'GOAL', 'ROUTINE', 'RELATIONSHIP', 'FINANCE_RULE', 'GENERAL'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input type="text" value={memForm.key} onChange={(e) => setMemForm({ ...memForm, key: e.target.value })} placeholder={t('notes.titlePlaceholder')} className="ui-input" />
          <textarea rows={3} value={memForm.content} onChange={(e) => setMemForm({ ...memForm, content: e.target.value })} placeholder={t('notes.contentPlaceholder')} className="ui-textarea" />
          <button type="button" disabled={!memForm.key || !memForm.content} onClick={() => createMemMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {t('common.save')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
