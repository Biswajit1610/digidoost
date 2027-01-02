import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  BellRing,
  BookOpen,
  Brain,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Mic,
  MicOff,
  Pin,
  Plus,
  Search,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { unlockAlarmAudio, useVoice } from '../../hooks/useVoice';
import { formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { AudioMemoCapture, AuthAudioPlayer } from '../../components/diary/AudioMemoRecorder';
import { NoteItem } from '../../types';

interface MemoryItem {
  id: string;
  category: string;
  key: string;
  content: string;
  importance: number;
  isActive: boolean;
  sources: Array<{ sourceType: string }>;
}

interface ContactOption {
  id: string;
  name: string;
  phone?: string | null;
  circleGroup?: string;
}

export function NotesMemoryPage({ defaultTab = 'notes' }: { defaultTab?: 'notes' | 'diary' | 'memories' }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';
  const currency = user?.preferences?.currency || 'INR';
  const financeLocked = user?.entitlements?.features?.finance === false;
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const voiceLang = lang === 'bn' ? 'bn-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
  const voice = useVoice({ lang: voiceLang });
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const initialTab = (() => {
    const qt = searchParams.get('tab');
    if (qt === 'diary' || qt === 'memories' || qt === 'notes') return qt;
    return defaultTab;
  })();

  const [tab, setTab] = useState<'notes' | 'diary' | 'memories'>(initialTab);
  useEffect(() => {
    const qt = searchParams.get('tab');
    if (qt === 'diary' || qt === 'memories' || qt === 'notes') {
      setTab(qt);
    } else {
      setTab(defaultTab);
    }
  }, [defaultTab, searchParams]);

  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [diaryPersonFilter, setDiaryPersonFilter] = useState('ALL');
  const [diaryDateFilter, setDiaryDateFilter] = useState('');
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
    category: defaultTab === 'diary' ? 'Diary' : 'General',
    contactId: '',
    attachmentId: null as string | null,
    forDate: toLocalDateTimeInputValue(new Date()).slice(0, 10),
    isPinned: false,
    withAlarm: defaultTab !== 'diary',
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

  const { data: notes = [], isFetching: notesFetching } = useQuery({
    queryKey: ['notes', debouncedSearch],
    queryFn: async () =>
      (await api.get('/notes', { params: debouncedSearch ? { q: debouncedSearch } : {} })).data.data.items as NoteItem[],
  });

  const { data: contacts = [] } = useQuery({
    queryKey: ['mobile-contacts'],
    queryFn: async () => (await api.get('/debts/contacts')).data.data.items as ContactOption[],
  });

  const { data: memories = [] } = useQuery({
    queryKey: ['memories', debouncedSearch],
    queryFn: async () =>
      (await api.get('/memories', { params: { activeOnly: 'false', ...(debouncedSearch ? { q: debouncedSearch } : {}) } })).data.data.items as MemoryItem[],
  });

  const diaryEntries = useMemo(() => {
    const base = notes.filter((n) => n.category === 'Diary' || Boolean(n.contactId) || (Array.isArray(n.tags) && n.tags.includes('diary')));
    return base.filter((n) => {
      if (diaryPersonFilter !== 'ALL' && n.contactId !== diaryPersonFilter) return false;
      const entryDate = n.forDate || n.createdAt.slice(0, 10);
      if (diaryDateFilter && entryDate !== diaryDateFilter) return false;
      return true;
    });
  }, [notes, diaryPersonFilter, diaryDateFilter]);

  const openComposerModal = (asDiary: boolean) => {
    setError(null);
    const chosenContact = asDiary && diaryPersonFilter !== 'ALL' ? contacts.find((c) => c.id === diaryPersonFilter) : null;
    setNoteForm({
      title: chosenContact ? `To: ${chosenContact.name}` : '',
      content: '',
      category: asDiary ? 'Diary' : 'General',
      contactId: chosenContact?.id || '',
      attachmentId: null,
      forDate: diaryDateFilter || toLocalDateTimeInputValue(new Date()).slice(0, 10),
      isPinned: false,
      withAlarm: !asDiary,
      reminderLocal: toLocalDateTimeInputValue(Date.now() + 3600_000),
      repeat: 'NONE',
      withFinance: false,
      financeDir: 'EXPENSE',
      financeAmount: '',
      financeMode: 'CASH',
      withDebt: false,
      debtDir: 'LENT',
      debtAmount: '',
      debtContact: '',
    });
    setNoteModalOpen(true);
  };

  const createNoteMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      const linkedContact = noteForm.contactId ? contacts.find((c) => c.id === noteForm.contactId) : null;
      const resolvedTitle =
        noteForm.title.trim() ||
        (linkedContact ? `To: ${linkedContact.name}` : 'Personal Note');
      const resolvedContent =
        noteForm.content.trim() || (noteForm.attachmentId ? 'Voice diary memo' : resolvedTitle);

      await api.post('/notes', {
        title: resolvedTitle,
        content: resolvedContent,
        category: noteForm.contactId ? 'Diary' : noteForm.category.trim() || 'General',
        forDate: noteForm.forDate || null,
        contactId: noteForm.contactId || null,
        attachmentId: noteForm.attachmentId || null,
        tags: noteForm.contactId || noteForm.category === 'Diary' ? ['diary'] : undefined,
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
      setNoteForm((prev) => ({
        ...prev,
        title: '',
        content: '',
        attachmentId: null,
        financeAmount: '',
        debtAmount: '',
        debtContact: '',
        withFinance: false,
        withDebt: false,
      }));
      setError(null);
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 4000);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['circle-crm'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['debts-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['circle-crm'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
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

  const handleNoteVoiceDictate = () => {
    if (voice.isListening) {
      voice.stopListening();
      return;
    }
    const base = noteForm.content.trim();
    voice.startListening((spoken) => {
      setNoteForm((prev) => ({ ...prev, content: base ? `${base} ${spoken}` : spoken }));
    }, undefined, voiceLang);
  };

  const renderNoteCard = (n: NoteItem) => {
    const tags = Array.isArray(n.tags) ? n.tags : [];
    const alarmTag = tags.find((tg) => tg.startsWith('alarm:'));
    const alarmIso = alarmTag ? alarmTag.slice(6) : null;
    return (
      <AppCard key={n.id} className="flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={n.category === 'Diary' ? 'teal' : 'indigo'}>{n.category}</Badge>
              {n.contact && (
                <Badge variant="indigo">
                  <User className="h-3 w-3" /> To: {n.contact.name}
                </Badge>
              )}
              {n.forDate && <Badge variant="amber">📅 {n.forDate}</Badge>}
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
          {n.attachment?.id && (
            <div className="mt-2">
              <AuthAudioPlayer attachmentId={n.attachment.id} label={lang === 'bn' ? 'ভয়েস মেমো শুনুন' : 'Play Voice Memo'} />
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          <span>{formatDateTime(n.updatedAt, tz)}</span>
          <div className="flex items-center gap-1.5">
            {n.forDate && (
              <Link
                to={`/calendar?date=${n.forDate}`}
                className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-slate-800 dark:text-indigo-300"
              >
                📅 Calendar
              </Link>
            )}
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
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {tab === 'diary'
              ? lang === 'bn'
                ? 'ডিজিটাল ডায়েরি (Digital Diary)'
                : lang === 'hi'
                ? 'डिजिटल डायरी (Digital Diary)'
                : 'Digital Diary'
              : t('notes.title')}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {tab === 'diary'
              ? lang === 'bn'
                ? 'তারিখ ও ব্যক্তি অনুযায়ী সব ডায়েরি নোট, ভয়েস মেমো ও ক্যালেন্ডারের সাথে সংযুক্ত।'
                : 'Date-wise & person-tagged diary notes synced bidirectionally with Contacts & Calendar.'
              : t('notes.subtitle')}
          </p>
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
              if (tab === 'memories') {
                setError(null);
                setMemModalOpen(true);
              } else {
                openComposerModal(tab === 'diary');
              }
            }}
            className="ui-btn-primary h-10 text-xs"
          >
            <Plus className="h-4 w-4" />
            {tab === 'memories'
              ? t('notes.newMemory')
              : tab === 'diary'
              ? lang === 'bn'
                ? 'নতুন ডায়েরি লিখুন'
                : 'New Diary Entry'
              : t('notes.newNote')}
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      {notesFetching && notes.length === 0 && (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="app-card h-20 animate-pulse bg-slate-100/80 dark:bg-slate-900/60" />
          ))}
        </div>
      )}

      <div className="inline-flex flex-wrap rounded-xl border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setTab('notes')}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold ${tab === 'notes' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}
        >
          {t('notes.tabs.notes')} ({notes.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('diary')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold ${tab === 'diary' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          {lang === 'bn' ? 'ডিজিটাল ডায়েরি' : 'Digital Diary'} ({notes.filter((n) => n.category === 'Diary' || n.contactId).length})
        </button>
        <button
          type="button"
          onClick={() => setTab('memories')}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold ${tab === 'memories' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}
        >
          {t('notes.tabs.memories')} ({memories.length})
        </button>
      </div>

      {tab === 'diary' ? (
        <div className="space-y-4">
          <AppCard className="flex flex-wrap items-center gap-3 p-3.5">
            <div className="flex-1 min-w-[180px]">
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? 'ব্যক্তি অনুযায়ী দেখুন (To Person)' : 'Filter by Person (To)'}
              </label>
              <select
                value={diaryPersonFilter}
                onChange={(e) => setDiaryPersonFilter(e.target.value)}
                className="ui-select h-9 text-xs"
              >
                <option value="ALL">{lang === 'bn' ? 'সব ব্যক্তি ও ডায়েরি' : 'All People & Entries'}</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    To: {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[160px]">
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? 'তারিখ অনুযায়ী দেখুন (Date)' : 'Filter by Date'}
              </label>
              <input
                type="date"
                value={diaryDateFilter}
                onChange={(e) => setDiaryDateFilter(e.target.value)}
                className="ui-input h-9 text-xs"
              />
            </div>
            {(diaryPersonFilter !== 'ALL' || diaryDateFilter) && (
              <button
                type="button"
                onClick={() => {
                  setDiaryPersonFilter('ALL');
                  setDiaryDateFilter('');
                }}
                className="ui-btn-secondary mt-4 h-9 px-3 text-xs"
              >
                Clear Filters
              </button>
            )}
          </AppCard>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {diaryEntries.map(renderNoteCard)}
            {diaryEntries.length === 0 && (
              <div className="col-span-full">
                <EmptyState
                  icon={BookOpen}
                  title={lang === 'bn' ? 'ডিজিটাল ডায়েরি খালি' : 'No Digital Diary entries yet'}
                  description={
                    lang === 'bn'
                      ? 'যেকোনো কন্ট্যাক্ট বা তারিখ বেছে নোট লিখুন বা ভয়েস মেমো রেকর্ড করুন — ক্যালেন্ডারেও কমেন্টের মতো দেখা যাবে।'
                      : 'Write a person-linked diary note or record a voice memo — it syncs cleanly with Contacts and Calendar.'
                  }
                  action={
                    <button type="button" onClick={() => openComposerModal(true)} className="ui-btn-primary text-xs">
                      <Plus className="h-4 w-4" /> {lang === 'bn' ? 'প্রথম ডায়েরি লিখুন' : 'Write First Diary Entry'}
                    </button>
                  }
                />
              </div>
            )}
          </div>
        </div>
      ) : tab === 'notes' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {notes.map(renderNoteCard)}
          {notes.length === 0 && (
            <div className="col-span-full">
              <EmptyState
                icon={BookOpen}
                title={t('notes.emptyTitle')}
                description={t('notes.emptyDesc')}
                action={
                  <button type="button" onClick={() => openComposerModal(false)} className="ui-btn-primary text-xs">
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

      {/* Rich Manual Note + Digital Diary + Alarm + Finance/Debt Composer */}
      <Modal
        open={noteModalOpen}
        onClose={() => {
          if (voice.isListening) voice.stopListening();
          setNoteModalOpen(false);
        }}
        title={noteForm.category === 'Diary' ? '📔 New Digital Diary Entry' : t('notes.newNote')}
      >
        <div className="max-h-[75vh] space-y-3.5 overflow-y-auto pr-1">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
              {lang === 'bn' ? 'ব্যক্তি যুক্ত করুন (ঐচ্ছিক — ডায়েরি)' : 'Link Contact / Person (Digital Diary)'}
            </label>
            <select
              value={noteForm.contactId}
              onChange={(e) => {
                const cid = e.target.value;
                const matched = contacts.find((c) => c.id === cid);
                setNoteForm((prev) => ({
                  ...prev,
                  contactId: cid,
                  category: cid ? 'Diary' : prev.category === 'Diary' ? 'General' : prev.category,
                  title: cid && !prev.title ? `To: ${matched?.name || ''}` : prev.title,
                }));
              }}
              className="ui-select h-10 text-xs"
            >
              <option value="">{lang === 'bn' ? 'সাধারণ নোট (কোনো ব্যক্তি নেই)' : 'None (General Note)'}</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  To: {c.name} {c.phone ? `(${c.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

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

          <div>
            <div className="mb-1 flex justify-end">
              <button
                type="button"
                onClick={handleNoteVoiceDictate}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  voice.isListening
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                }`}
              >
                {voice.isListening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                {voice.isListening ? 'Stop Voice' : lang === 'bn' ? 'মুখে বলে লিখুন' : 'Voice Dictate'}
              </button>
            </div>
            <textarea
              rows={3}
              value={noteForm.content}
              onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })}
              placeholder={t('notes.contentPlaceholder')}
              className="ui-textarea"
            />
          </div>

          <AudioMemoCapture
            attachmentId={noteForm.attachmentId}
            onUploaded={(id) => setNoteForm((prev) => ({ ...prev, attachmentId: id }))}
            onClear={() => setNoteForm((prev) => ({ ...prev, attachmentId: null }))}
            lang={lang}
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

          {!financeLocked ? (
            <>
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
            </>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>Financial Wallet &amp; Debts linking is locked on Free Plan.</span>
            </div>
          )}

          <button
            type="button"
            disabled={(!noteForm.title.trim() && !noteForm.contactId && !noteForm.attachmentId) || createNoteMutation.isPending}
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
