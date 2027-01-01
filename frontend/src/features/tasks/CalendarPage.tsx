import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  BellRing,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Lock,
  MapPin,
  Minus,
  Pill,
  Plus,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { AppCard, Badge, Modal } from '../../components/ui/Primitives';
import { AudioMemoCapture, AuthAudioPlayer } from '../../components/diary/AudioMemoRecorder';
import { buildGoogleMapsUrl } from '../../hooks/useMobileCapabilities';
import { formatCurrency, formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { CalendarEventItem, DayTimelineItem, NoteItem, TransactionItem } from '../../types';

interface MonthDaySummary {
  date: string;
  eventsCount: number;
  tasksCount: number;
  remindersCount: number;
  notesCount: number;
  diaryCount?: number;
  transactionsCount: number;
  expenseTotal: number;
  incomeTotal: number;
  totalItems: number;
}

interface DayPlanResponse {
  date: string;
  timezone: string;
  currency: string;
  timeline: DayTimelineItem[];
  events: CalendarEventItem[];
  notes: NoteItem[];
  finance: {
    income: string;
    expense: string;
    net: string;
    transactions: TransactionItem[];
  };
}

export function CalendarPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const financeLocked = user?.entitlements?.features?.finance === false;
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';
  const currency = user?.preferences?.currency || 'INR';

  const initialDateStr = (() => {
    const qd = searchParams.get('date');
    if (qd && /^\d{4}-\d{2}-\d{2}$/.test(qd)) return qd;
    return toLocalDateTimeInputValue(new Date()).slice(0, 10);
  })();

  const [selectedDateStr, setSelectedDateStr] = useState(initialDateStr);
  const [viewMonth, setViewMonth] = useState(() => {
    const [y, m] = initialDateStr.split('-').map((n) => parseInt(n, 10));
    return { year: y, month: m };
  });

  useEffect(() => {
    const qd = searchParams.get('date');
    if (qd && /^\d{4}-\d{2}-\d{2}$/.test(qd) && qd !== selectedDateStr) {
      setSelectedDateStr(qd);
      const [y, m] = qd.split('-').map((n) => parseInt(n, 10));
      setViewMonth({ year: y, month: m });
    }
  }, [searchParams, selectedDateStr]);

  const selectDate = (ds: string) => {
    setSelectedDateStr(ds);
    setSearchParams({ date: ds }, { replace: true });
    const [y, m] = ds.split('-').map((n) => parseInt(n, 10));
    setViewMonth({ year: y, month: m });
    setForm((prev) => ({
      ...prev,
      startsLocal: toLocalDateTimeInputValue(`${ds}T09:00`),
      endsLocal: toLocalDateTimeInputValue(`${ds}T10:00`),
    }));
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [writeTab, setWriteTab] = useState<'schedule' | 'finance' | 'note'>('schedule');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: '',
    location: '',
    eventType: 'PERSONAL',
    startsLocal: toLocalDateTimeInputValue(`${initialDateStr}T09:00`),
    endsLocal: toLocalDateTimeInputValue(`${initialDateStr}T10:00`),
    color: '#4F46E5',
    createReminder: true,
    reminderMinutesBefore: 15,
  });

  const [quickSchedule, setQuickSchedule] = useState({
    time: '09:00',
    title: '',
    location: '',
    withAlarm: true,
  });
  const [quickFinance, setQuickFinance] = useState({
    direction: 'EXPENSE' as 'EXPENSE' | 'INCOME',
    amount: '',
    title: '',
    paymentMode: 'CASH' as 'CASH' | 'UPI' | 'BANK' | 'CARD',
  });
  const [quickNote, setQuickNote] = useState({
    title: '',
    content: '',
    time: '10:00',
    contactId: '',
    attachmentId: null as string | null,
    withAlarm: true,
  });

  const { data: contacts = [] } = useQuery({
    queryKey: ['mobile-contacts'],
    queryFn: async () => (await api.get('/debts/contacts')).data.data.items as Array<{ id: string; name: string; phone?: string | null }>,
  });

  const { data: monthData } = useQuery({
    queryKey: ['calendar-month', viewMonth.year, viewMonth.month],
    queryFn: async () => {
      const res = await api.get('/calendar/month', {
        params: { year: viewMonth.year, month: viewMonth.month },
      });
      return res.data.data as {
        year: number;
        month: number;
        monthLabel: string;
        days: Record<string, MonthDaySummary>;
      };
    },
  });

  const { data: dayPlan, isLoading: dayLoading } = useQuery({
    queryKey: ['calendar-day-plan', selectedDateStr],
    queryFn: async () => {
      const res = await api.get('/calendar/day-plan', { params: { date: selectedDateStr } });
      return res.data.data as DayPlanResponse;
    },
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
    queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    queryClient.invalidateQueries({ queryKey: ['calendar-agenda'] });
    queryClient.invalidateQueries({ queryKey: ['calendar-events'] });
    queryClient.invalidateQueries({ queryKey: ['reminders'] });
    queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    queryClient.invalidateQueries({ queryKey: ['notes'] });
    queryClient.invalidateQueries({ queryKey: ['finance-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['finance-report'] });
    queryClient.invalidateQueries({ queryKey: ['finance-daily'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/calendar/events', {
        title: form.title,
        location: form.location || null,
        eventType: form.eventType,
        startsAt: new Date(form.startsLocal).toISOString(),
        endsAt: new Date(form.endsLocal).toISOString(),
        color: form.color,
        createReminder: form.createReminder,
        reminderMinutesBefore: form.reminderMinutesBefore,
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setForm({ ...form, title: '', location: '' });
      setError(null);
      invalidateAll();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const quickAddScheduleMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      const startLocal = `${selectedDateStr}T${quickSchedule.time || '09:00'}`;
      const startDate = new Date(startLocal);
      const endDate = new Date(startDate.getTime() + 60 * 60_000);
      await api.post('/calendar/events', {
        title: quickSchedule.title.trim(),
        location: quickSchedule.location.trim() || null,
        eventType: 'PERSONAL',
        startsAt: startDate.toISOString(),
        endsAt: endDate.toISOString(),
        createReminder: quickSchedule.withAlarm,
        reminderMinutesBefore: 15,
      });
    },
    onSuccess: () => {
      setQuickSchedule((p) => ({ ...p, title: '', location: '' }));
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 3000);
      invalidateAll();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const quickAddFinanceMutation = useMutation({
    mutationFn: async () => {
      const occurredLocal = `${selectedDateStr}T12:00`;
      await api.post('/finance/transactions', {
        direction: quickFinance.direction,
        amount: quickFinance.amount,
        title: quickFinance.title.trim(),
        paymentMode: quickFinance.paymentMode,
        occurredAt: new Date(occurredLocal).toISOString(),
      });
    },
    onSuccess: () => {
      setQuickFinance((p) => ({ ...p, amount: '', title: '' }));
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 3000);
      invalidateAll();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const quickAddNoteMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      const remIso = quickNote.withAlarm ? new Date(`${selectedDateStr}T${quickNote.time || '10:00'}`).toISOString() : null;
      const linkedPerson = quickNote.contactId ? contacts.find((c) => c.id === quickNote.contactId) : null;
      const resolvedTitle =
        quickNote.title.trim() || (linkedPerson ? `To: ${linkedPerson.name}` : 'Calendar Note');
      await api.post('/notes', {
        title: linkedPerson && !resolvedTitle.startsWith('To:') ? `To: ${linkedPerson.name} — ${resolvedTitle}` : resolvedTitle,
        content: quickNote.content.trim() || resolvedTitle,
        category: quickNote.contactId ? 'Diary' : 'Calendar',
        contactId: quickNote.contactId || null,
        attachmentId: quickNote.attachmentId || null,
        forDate: selectedDateStr,
        reminderAt: remIso,
        reminderPriority: 'HIGH',
      });
    },
    onSuccess: () => {
      setQuickNote((p) => ({ ...p, title: '', content: '', contactId: '', attachmentId: null }));
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 3000);
      invalidateAll();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const completeTimelineItemMutation = useMutation({
    mutationFn: async (item: DayTimelineItem) => {
      if (item.kind === 'MEDICINE' || item.kind === 'ROUTINE') {
        await api.post(`/routines/${item.sourceId}/log`, {
          logDate: selectedDateStr,
          status: item.status === 'COMPLETED' ? 'SKIPPED' : 'COMPLETED',
        });
      } else if (item.kind === 'TASK') {
        await api.patch(`/tasks/${item.sourceId}`, { status: item.status === 'COMPLETED' ? 'TODO' : 'COMPLETED' });
      } else if (item.kind === 'REMINDER') {
        await api.post(`/reminders/${item.sourceId}/complete`);
      } else if (item.kind === 'EVENT') {
        await api.patch(`/calendar/events/${item.sourceId}`, {
          status: item.status === 'COMPLETED' ? 'SCHEDULED' : 'COMPLETED',
        });
      }
    },
    onSuccess: invalidateAll,
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/calendar/events/${id}`),
    onSuccess: invalidateAll,
  });

  const monthCells = useMemo(() => {
    const first = new Date(viewMonth.year, viewMonth.month - 1, 1);
    const startBlank = first.getDay(); // 0=Sun..6=Sat
    const daysInMonth = new Date(viewMonth.year, viewMonth.month, 0).getDate();
    const cells: Array<{ dateStr: string; dayNum: number } | null> = [];
    for (let i = 0; i < startBlank; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${viewMonth.year}-${String(viewMonth.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateStr: ds, dayNum: d });
    }
    return cells;
  }, [viewMonth]);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewMonth.year, viewMonth.month - 1 + delta, 1);
    setViewMonth({ year: d.getFullYear(), month: d.getMonth() + 1 });
  };

  const todayStr = toLocalDateTimeInputValue(new Date()).slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('calendar.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('calendar.subtitle')} ({tz})</p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary h-10 text-xs">
          <Plus className="h-4 w-4" /> {t('calendar.addEvent')}
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      {/* Full Month Interactive Calendar Grid */}
      <AppCard>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {monthData?.monthLabel || `${viewMonth.year}-${viewMonth.month}`}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">{t('calendar.markedDaysHint')}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => shiftMonth(-1)} className="ui-btn-secondary h-8 w-8 p-0" aria-label="Previous month">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => selectDate(todayStr)}
              className="ui-btn-secondary h-8 px-3 text-xs"
            >
              {t('calendar.todayBtn')} ({todayStr.slice(8)})
            </button>
            <button type="button" onClick={() => shiftMonth(1)} className="ui-btn-secondary h-8 w-8 p-0" aria-label="Next month">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center">
          {(t('calendar.weekdays', { returnObjects: true }) as string[]).map((wd) => (
            <div key={wd} className="py-1 text-[11px] font-extrabold uppercase text-slate-500 dark:text-slate-400">
              {wd}
            </div>
          ))}

          {monthCells.map((cell, idx) => {
            if (!cell) return <div key={`blank-${idx}`} className="h-16 sm:h-20" />;
            const summary = monthData?.days[cell.dateStr];
            const isSelected = cell.dateStr === selectedDateStr;
            const isToday = cell.dateStr === todayStr;
            const hasItems = (summary?.totalItems ?? 0) > 0;
            const expAmt = summary?.expenseTotal ?? 0;

            return (
              <button
                key={cell.dateStr}
                type="button"
                data-date={cell.dateStr}
                onClick={() => selectDate(cell.dateStr)}
                className={`flex h-16 flex-col items-center justify-between rounded-2xl border p-1.5 text-left transition sm:h-20 sm:p-2 ${
                  isSelected
                    ? 'border-indigo-600 bg-gradient-to-br from-indigo-600 to-teal-600 text-white shadow-md'
                    : hasItems
                    ? 'border-indigo-300 bg-indigo-50/70 text-slate-900 hover:border-indigo-500 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-white'
                    : isToday
                    ? 'border-emerald-400 bg-emerald-50/60 text-slate-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-white'
                    : 'border-slate-200 bg-white/80 text-slate-800 hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-100'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs font-extrabold sm:text-sm">{cell.dayNum}</span>
                  {hasItems && (
                    <span
                      className={`h-2 w-2 rounded-full ${isSelected ? 'bg-amber-300' : 'bg-indigo-600 dark:bg-indigo-400'}`}
                    />
                  )}
                </div>
                <div className="w-full space-y-0.5 text-[9px] font-bold leading-tight sm:text-[10px]">
                  {summary && summary.totalItems > 0 && (
                    <div className={`truncate rounded px-1 py-0.5 ${isSelected ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200'}`}>
                      {summary.totalItems} {t('calendar.itemsBadge')}
                    </div>
                  )}
                  {summary && (summary.diaryCount ?? 0) > 0 && (
                    <div className={`hidden truncate rounded px-1 sm:block ${isSelected ? 'bg-amber-300/25 text-amber-100' : 'bg-teal-100 text-teal-800 dark:bg-teal-900/70 dark:text-teal-200'}`}>
                      📔 {summary.diaryCount} Diary
                    </div>
                  )}
                  {expAmt > 0 && (
                    <div className={`hidden truncate sm:block ${isSelected ? 'text-amber-100' : 'text-rose-600 dark:text-rose-300'}`}>
                      −₹{Math.round(expAmt)}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </AppCard>

      {/* Selected Day Morning-to-Night Chronological Schedule + Direct Writer + Finance & Notes */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <AppCard className="lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                <CalendarDays className="h-3.5 w-3.5" /> {selectedDateStr}
              </span>
              <h2 className="mt-1 text-base font-extrabold text-slate-900 dark:text-white">
                {t('calendar.morningToNight')}
              </h2>
            </div>
            <Badge variant="indigo">{dayPlan?.timeline.length ?? 0}</Badge>
          </div>

          {dayLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((k) => (
                <div key={k} className="app-subcard h-14 animate-pulse" />
              ))}
            </div>
          ) : dayPlan && dayPlan.timeline.length > 0 ? (
            <div className="space-y-2.5">
              {dayPlan.timeline.map((item) => {
                const isDone = item.status === 'COMPLETED';
                return (
                  <div
                    key={item.id}
                    className={`app-subcard flex items-start justify-between gap-3 p-3.5 transition ${
                      isDone ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 shrink-0 rounded-xl bg-indigo-100 px-2.5 py-1 text-xs font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                        {item.timeLabel}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.kind === 'MEDICINE' && <Pill className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />}
                          {item.kind === 'REMINDER' && <BellRing className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />}
                          <p className={`text-sm font-bold text-slate-900 dark:text-white ${isDone ? 'line-through' : ''}`}>
                            {item.title}
                          </p>
                          <Badge variant={item.kind === 'MEDICINE' ? 'rose' : item.kind === 'EVENT' ? 'indigo' : 'amber'}>
                            {item.kind}
                          </Badge>
                        </div>
                        {item.subtitle && (
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{item.subtitle}</p>
                        )}
                        {item.location && (
                          <a
                            href={buildGoogleMapsUrl(item.location)}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            <MapPin className="h-3 w-3" /> {item.location} <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => completeTimelineItemMutation.mutate(item)}
                        className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200'
                        }`}
                      >
                        <CheckCircle2 className="mr-0.5 inline h-3.5 w-3.5" />
                        {item.kind === 'MEDICINE' ? t('medicines.takenBtn') : t('common.done')}
                      </button>
                      {item.kind === 'EVENT' && (
                        <button
                          type="button"
                          onClick={() => deleteEventMutation.mutate(item.sourceId)}
                          aria-label={t('common.delete')}
                          className="rounded-lg p-1 text-slate-500 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('calendar.noDayItems')}
            </p>
          )}
        </AppCard>

        <div className="space-y-5 lg:col-span-5">
          {/* Write Directly for Selected Date */}
          <AppCard title={`${t('calendar.writeForDateTitle')} (${selectedDateStr})`}>
            <div className="mb-3 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
              {[
                { id: 'schedule', label: t('calendar.addToTimelineBtn') },
                { id: 'finance', label: t('finance.addTx') },
                { id: 'note', label: t('calendar.addDayNoteBtn') },
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setWriteTab(tb.id as typeof writeTab)}
                  className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                    writeTab === tb.id ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            {writeTab === 'schedule' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="time"
                    value={quickSchedule.time}
                    onChange={(e) => setQuickSchedule({ ...quickSchedule, time: e.target.value })}
                    className="ui-input h-9 text-xs"
                  />
                  <input
                    type="text"
                    value={quickSchedule.title}
                    onChange={(e) => setQuickSchedule({ ...quickSchedule, title: e.target.value })}
                    placeholder={t('calendar.quickSchedulePlaceholder')}
                    className="ui-input col-span-2 h-9 text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={quickSchedule.location}
                  onChange={(e) => setQuickSchedule({ ...quickSchedule, location: e.target.value })}
                  placeholder={t('calendar.locationPlaceholder')}
                  className="ui-input h-9 text-xs"
                />
                <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={quickSchedule.withAlarm}
                    onChange={(e) => setQuickSchedule({ ...quickSchedule, withAlarm: e.target.checked })}
                  />
                  <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('calendar.autoAlarmLabel')}
                </label>
                <button
                  type="button"
                  disabled={!quickSchedule.title.trim() || quickAddScheduleMutation.isPending}
                  onClick={() => quickAddScheduleMutation.mutate()}
                  className="ui-btn-primary h-9 w-full text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> {t('calendar.addToTimelineBtn')}
                </button>
              </div>
            )}

            {writeTab === 'finance' && financeLocked && (
              <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                <div className="flex items-center gap-2 font-bold">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>Financial Wallet is locked on the Free Plan.</span>
                </div>
                <Link to="/settings" className="ui-btn-primary h-8 w-fit px-3 text-[11px]">
                  Unlock Wallet
                </Link>
              </div>
            )}

            {writeTab === 'finance' && !financeLocked && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickFinance({ ...quickFinance, direction: 'EXPENSE' })}
                    className={`h-9 rounded-xl text-xs font-bold ${
                      quickFinance.direction === 'EXPENSE' ? 'bg-rose-600 text-white' : 'ui-btn-secondary'
                    }`}
                  >
                    <Minus className="mr-1 inline h-3.5 w-3.5" /> {t('finance.expenseLedgerBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickFinance({ ...quickFinance, direction: 'INCOME' })}
                    className={`h-9 rounded-xl text-xs font-bold ${
                      quickFinance.direction === 'INCOME' ? 'bg-emerald-600 text-white' : 'ui-btn-secondary'
                    }`}
                  >
                    <Plus className="mr-1 inline h-3.5 w-3.5" /> {t('finance.incomeLedgerBtn')}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={quickFinance.amount}
                    onChange={(e) => setQuickFinance({ ...quickFinance, amount: e.target.value })}
                    placeholder={t('finance.amountLabel')}
                    className="ui-input h-9 text-xs"
                  />
                  <input
                    type="text"
                    value={quickFinance.title}
                    onChange={(e) => setQuickFinance({ ...quickFinance, title: e.target.value })}
                    placeholder={t('finance.titlePlaceholder')}
                    className="ui-input col-span-2 h-9 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={!quickFinance.amount || !quickFinance.title.trim() || quickAddFinanceMutation.isPending}
                  onClick={() => quickAddFinanceMutation.mutate()}
                  className="ui-btn-primary h-9 w-full text-xs"
                >
                  <Wallet className="h-3.5 w-3.5" /> {t('finance.recordBtn')}
                </button>
              </div>
            )}

            {writeTab === 'note' && (
              <div className="space-y-2.5">
                <select
                  value={quickNote.contactId}
                  onChange={(e) => setQuickNote({ ...quickNote, contactId: e.target.value })}
                  className="ui-select h-9 text-xs"
                >
                  <option value="">{lang === 'bn' ? 'ব্যক্তি যুক্ত করুন (ঐচ্ছিক - ডায়েরি)' : 'Tag Person / Contact (Optional Diary)'}</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      To: {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={quickNote.title}
                  onChange={(e) => setQuickNote({ ...quickNote, title: e.target.value })}
                  placeholder={t('calendar.quickNoteForDayPlaceholder')}
                  className="ui-input h-9 text-xs"
                />
                <textarea
                  rows={2}
                  value={quickNote.content}
                  onChange={(e) => setQuickNote({ ...quickNote, content: e.target.value })}
                  placeholder={lang === 'bn' ? 'বিস্তারিত মন্তব্য / ডায়েরি নোট...' : 'Details / Excel-style day comment...'}
                  className="ui-textarea text-xs"
                />
                <AudioMemoCapture
                  attachmentId={quickNote.attachmentId}
                  onUploaded={(id) => setQuickNote((p) => ({ ...p, attachmentId: id }))}
                  onClear={() => setQuickNote((p) => ({ ...p, attachmentId: null }))}
                  lang={lang}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="time"
                    value={quickNote.time}
                    onChange={(e) => setQuickNote({ ...quickNote, time: e.target.value })}
                    className="ui-input h-9 text-xs"
                  />
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <input
                      type="checkbox"
                      checked={quickNote.withAlarm}
                      onChange={(e) => setQuickNote({ ...quickNote, withAlarm: e.target.checked })}
                    />
                    <Clock className="h-3.5 w-3.5 text-indigo-600" /> {t('notes.attachAlarmBtn')}
                  </label>
                </div>
                <button
                  type="button"
                  disabled={(!quickNote.title.trim() && !quickNote.contactId && !quickNote.attachmentId) || quickAddNoteMutation.isPending}
                  onClick={() => quickAddNoteMutation.mutate()}
                  className="ui-btn-primary h-9 w-full text-xs"
                >
                  <BookOpen className="h-3.5 w-3.5" /> {t('calendar.addDayNoteBtn')}
                </button>
              </div>
            )}
          </AppCard>

          {/* Day's Finance Summary & Notes / Digital Diary */}
          <AppCard title={`${t('calendar.dayFinanceTitle')} (${selectedDateStr})`}>
            <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
              <div className="app-subcard p-2.5">
                <span className="font-bold text-rose-700 dark:text-rose-300">{t('finance.todayExpense')}</span>
                <p className="mt-0.5 text-base font-extrabold text-rose-600 dark:text-rose-400">
                  −{formatCurrency(dayPlan?.finance.expense || '0', currency)}
                </p>
              </div>
              <div className="app-subcard p-2.5">
                <span className="font-bold text-emerald-700 dark:text-emerald-300">{t('finance.todayIncome')}</span>
                <p className="mt-0.5 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                  +{formatCurrency(dayPlan?.finance.income || '0', currency)}
                </p>
              </div>
            </div>
            {(dayPlan?.finance.transactions ?? []).length > 0 && (
              <div className="space-y-1.5">
                {dayPlan!.finance.transactions.slice(0, 5).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between text-xs">
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{tx.title}</span>
                    <span className={`font-bold ${tx.direction === 'INCOME' ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {tx.direction === 'INCOME' ? '+' : '−'}{formatCurrency(tx.amountDisplay, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase text-slate-600 dark:text-slate-300">
                  📔 {t('calendar.dayNotesTitle')} &amp; Diary ({dayPlan?.notes.length ?? 0})
                </p>
                <Link to="/diary" className="text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                  All Diary →
                </Link>
              </div>
              {(dayPlan?.notes ?? []).length > 0 ? (
                <div className="space-y-2">
                  {dayPlan!.notes.map((nt) => (
                    <div key={nt.id} className="app-subcard p-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <p className="font-bold text-slate-900 dark:text-white">{nt.title}</p>
                        {nt.contact && (
                          <Badge variant="indigo">
                            <User className="h-3 w-3" /> To: {nt.contact.name}
                          </Badge>
                        )}
                      </div>
                      {nt.content && nt.content !== nt.title && (
                        <p className="mt-1 whitespace-pre-wrap text-[11px] text-slate-700 dark:text-slate-200">{nt.content}</p>
                      )}
                      {nt.attachment?.id && (
                        <AuthAudioPlayer attachmentId={nt.attachment.id} label="Play Voice Memo" />
                      )}
                      <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                        {formatDateTime(nt.updatedAt, tz)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('calendar.noEvents')}</p>
              )}
            </div>
          </AppCard>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('calendar.modalTitle')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.titleLabel')}</label>
            <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('calendar.titlePlaceholder')} className="ui-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('reminders.category')}</label>
              <select value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value })} className="ui-select">
                {['MEETING', 'APPOINTMENT', 'PERSONAL', 'DEADLINE', 'ROUTINE', 'OTHER'].map((tp) => (
                  <option key={tp} value={tp}>{tp}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('calendar.locationPlaceholder')}</label>
              <input type="text" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder={t('calendar.locationPlaceholder')} className="ui-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('calendar.startLabel')}</label>
              <input type="datetime-local" value={form.startsLocal} onChange={(e) => setForm({ ...form, startsLocal: e.target.value })} className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('calendar.endLabel')}</label>
              <input type="datetime-local" value={form.endsLocal} onChange={(e) => setForm({ ...form, endsLocal: e.target.value })} className="ui-input" />
            </div>
          </div>
          <label className="app-subcard flex cursor-pointer items-center gap-2 p-3 text-xs font-bold text-slate-900 dark:text-white">
            <input type="checkbox" checked={form.createReminder} onChange={(e) => setForm({ ...form, createReminder: e.target.checked })} />
            <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('calendar.autoAlarmLabel')}
          </label>
          <button type="button" disabled={createMutation.isPending || !form.title.trim()} onClick={() => createMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {createMutation.isPending ? t('common.saving') : t('calendar.createBtn')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
