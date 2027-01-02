import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BellRing, CalendarPlus, CheckCircle2, Clock, History, Mic, Plus, Repeat, Trash2, Volume2, X } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { playNotificationChime, startAlarmRingtoneLoop, stopAlarmRingtoneLoop, unlockAlarmAudio } from '../../hooks/useVoice';
import { formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { ReminderItem, ReminderStats } from '../../types';

interface DateSlotDraft {
  scheduledLocal: string;
  label: string;
}

const DEFAULT_ADVANCE_PRESETS: Array<{ daysBefore: number; hour?: number; label: string }> = [
  { daysBefore: 30, hour: 9, label: '30 days before' },
  { daysBefore: 15, hour: 9, label: '15 days before' },
  { daysBefore: 7, hour: 9, label: '7 days before' },
  { daysBefore: 3, hour: 9, label: '3 days before' },
  { daysBefore: 1, hour: 9, label: '1 day before' },
  { daysBefore: 0, hour: 7, label: 'Event morning (07:00)' },
  { daysBefore: 0, label: 'Exact event time' },
];

export function RemindersPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';

  const [tab, setTab] = useState<'active' | 'completed' | 'history'>('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [multiModalOpen, setMultiModalOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<ReminderItem | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState('');
  const [ringTesting, setRingTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [multiError, setMultiError] = useState<string | null>(null);

  const maxSlots = user?.subscription?.maxAlarmDates || 2;

  const [form, setForm] = useState({
    title: '',
    description: '',
    category: 'GENERAL',
    priority: 'MEDIUM',
    scheduledLocal: toLocalDateTimeInputValue(Date.now() + 3600_000),
    channels: ['IN_APP', 'WEB_PUSH'] as string[],
    isRecurring: false,
    frequency: 'DAILY',
  });

  const [multiForm, setMultiForm] = useState<{
    title: string;
    description: string;
    category: string;
    priority: string;
    anchorLocal: string;
    repeatYearly: boolean;
    slots: DateSlotDraft[];
  }>({
    title: '',
    description: '',
    category: 'EVENT',
    priority: 'HIGH',
    anchorLocal: toLocalDateTimeInputValue(Date.now() + 7 * 86400_000),
    repeatYearly: true,
    slots: [
      { scheduledLocal: toLocalDateTimeInputValue(Date.now() + 6 * 86400_000), label: '1 day before' },
      { scheduledLocal: toLocalDateTimeInputValue(Date.now() + 7 * 86400_000), label: 'Event Day' },
    ],
  });

  const { data: remindersPayload, isLoading } = useQuery({
    queryKey: ['reminders'],
    queryFn: async () => {
      const res = await api.get('/reminders');
      return res.data.data as { items: ReminderItem[]; stats?: ReminderStats };
    },
  });
  const reminders = remindersPayload?.items ?? [];
  const stats = remindersPayload?.stats;

  const { data: historyLogs = [] } = useQuery({
    queryKey: ['reminders-history'],
    enabled: tab === 'history',
    queryFn: async () => {
      const res = await api.get('/reminders/history');
      return res.data.data.items as Array<{
        id: string;
        action: string;
        notes?: string;
        executedAt: string;
        reminder?: { title: string };
      }>;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      await api.post('/reminders', {
        title: form.title,
        description: form.description || null,
        category: form.category,
        priority: form.priority,
        scheduledAt: new Date(form.scheduledLocal).toISOString(),
        notifyChannels: form.channels,
        isRecurring: form.isRecurring,
        frequency: form.isRecurring ? form.frequency : undefined,
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setForm({ ...form, title: '', description: '' });
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const createBatchMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/reminders/batch', {
        title: multiForm.title.trim(),
        description: multiForm.description || null,
        category: multiForm.category,
        priority: multiForm.priority,
        isRecurring: multiForm.repeatYearly,
        frequency: multiForm.repeatYearly ? 'YEARLY' : undefined,
        entries: multiForm.slots.map((s) => ({
          scheduledAt: new Date(s.scheduledLocal).toISOString(),
          label: s.label.trim() || undefined,
        })),
      });
    },
    onSuccess: () => {
      setMultiModalOpen(false);
      setMultiError(null);
      setMultiForm((prev) => ({ ...prev, title: '', description: '' }));
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    },
    onError: (err) => setMultiError(extractApiError(err)),
  });

  const applyAdvancePresets = () => {
    const baseMs = new Date(multiForm.anchorLocal).getTime();
    if (Number.isNaN(baseMs)) return;
    const baseDate = new Date(baseMs);
    const chosen = DEFAULT_ADVANCE_PRESETS.slice(-maxSlots).map((p) => {
      const dt = new Date(baseDate.getTime() - p.daysBefore * 86400_000);
      if (p.hour !== undefined) dt.setHours(p.hour, 0, 0, 0);
      return { scheduledLocal: toLocalDateTimeInputValue(dt), label: p.label };
    });
    setMultiForm((prev) => ({ ...prev, slots: chosen }));
  };

  const actionMutation = useMutation({
    mutationFn: async ({ id, type, minutes }: { id: string; type: 'complete' | 'snooze' | 'delete'; minutes?: number }) => {
      if (type === 'complete') await api.post(`/reminders/${id}/complete`);
      else if (type === 'snooze') await api.post(`/reminders/${id}/snooze`, { snoozeMinutes: minutes || 15 });
      else await api.delete(`/reminders/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const rescheduleMutation = useMutation({
    mutationFn: async () => {
      if (!rescheduleTarget) return;
      await api.post(`/reminders/${rescheduleTarget.id}/reschedule`, {
        scheduledAt: new Date(rescheduleAt).toISOString(),
      });
    },
    onSuccess: () => {
      setRescheduleTarget(null);
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    },
  });

  const activeList = reminders.filter((r) => !['COMPLETED', 'CANCELLED'].includes(r.status));
  const completedList = reminders.filter((r) => r.status === 'COMPLETED');

  const toggleChannel = (ch: string) => {
    setForm((prev) => ({
      ...prev,
      channels: prev.channels.includes(ch)
        ? prev.channels.length > 1
          ? prev.channels.filter((c) => c !== ch)
          : prev.channels
        : [...prev.channels, ch],
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('reminders.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('reminders.subtitle')} ({tz})</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('dd-open-voice-pa'))}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-700"
          >
            <Mic className="h-4 w-4" />
            {lang === 'bn' ? 'মুখে বলে অ্যালার্ম' : lang === 'hi' ? 'बोलकर अलार्म' : 'Voice Alarm'}
          </button>
          <button
            type="button"
            onClick={() => {
              unlockAlarmAudio();
              if (ringTesting) {
                stopAlarmRingtoneLoop();
                setRingTesting(false);
              } else {
                playNotificationChime();
                startAlarmRingtoneLoop();
                setRingTesting(true);
              }
            }}
            className={`h-10 rounded-xl border px-3 text-xs font-bold transition ${
              ringTesting ? 'animate-pulse border-rose-500 bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200' : 'ui-btn-secondary'
            }`}
          >
            <Volume2 className="mr-1 inline h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            {ringTesting ? t('reminders.stopRing') : t('reminders.testRing')}
          </button>
          <button type="button" onClick={() => setMultiModalOpen(true)} className="ui-btn-secondary h-10 text-xs">
            <CalendarPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" /> {t('audio.multiDateBtn')}
          </button>
          <button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary h-10 text-xs">
            <Plus className="h-4 w-4" /> {t('reminders.newAlarm')}
          </button>
        </div>
      </div>

      {/* Voice Reminder How-To Guide Banner */}
      <div className="app-card border border-indigo-300/80 bg-gradient-to-r from-indigo-50/90 via-white to-teal-50/80 p-4 dark:border-indigo-700/80 dark:from-indigo-950/60 dark:via-slate-900 dark:to-teal-950/50">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-xs leading-relaxed text-slate-800 dark:text-slate-100">
            <p className="flex items-start gap-2 text-sm font-extrabold text-indigo-800 dark:text-indigo-200">
              <Mic className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              <span>
              {lang === 'bn'
                ? '“মনে করিয়ে দিও” বলার পর যা বলবেন, ঠিক মিনিটে রিংটোন বাজবে ও সেটাই মুখে বলবে!'
                : lang === 'hi'
                ? '“याद दिलाना” बोलने के बाद जो बोलेंगे, ठीक मिनट पर रिंगटोन बजेगी और वही बोलेगा!'
                : 'Whatever you say after "Reminder", rings at the exact minute and speaks aloud!'}
              </span>
            </p>
            <p className="text-[11px] text-slate-700 dark:text-slate-300">
              {lang === 'bn'
                ? 'উদাহরণ: "এক মিনিট পর অ্যালার্ম দাও, মনে করিয়ে দিও ওষুধ খেতে হবে" (১:২৫:২৪-এ বললে ঠিক ১:২৬:০০-তেই বাজবে!) অথবা "এক মাস পর অ্যালার্ম দাও, মনে করিয়ে দিও বিদ্যুৎ বিল জমা দিতে হবে"। কথা শেষ করে Save / Send না চাপা পর্যন্ত অটো-আপডেট হবে না।'
                : lang === 'hi'
                ? 'उदाहरण: "1 मिनट बाद अलार्म लगाओ, याद दिलाना दवाई खानी है" (1:25:24 पर बोलने से ठीक 1:26:00 पर बजेगा!) या "1 महीने बाद अलार्म लगाओ, याद दिलाना बिजली बिल भरना है"। बोलना खत्म कर Send दबाने से पहले ऑटो-सेव नहीं होगा।'
                : 'Examples: "Set alarm in 1 minute, Reminder take medicine" (said at 1:25:24 → rings at exact 1:26:00!) or "Set alarm in 1 month, Reminder pay electricity bill". Nothing auto-saves until you tap Send.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('dd-open-voice-pa'))}
            className="ui-btn-primary h-9 shrink-0 px-3.5 text-xs"
          >
            <Mic className="h-3.5 w-3.5" />
            {lang === 'bn' ? 'এখনই বলুন' : lang === 'hi' ? 'अभी बोलें' : 'Speak Now'}
          </button>
        </div>
      </div>

      {/* Completed & Active Alarm Tracking Banner */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <AppCard>
          <p className="text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">{t('audio.pendingAlarmLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{stats ? stats.pendingCount + stats.snoozedCount + stats.triggeredCount : activeList.length}</p>
        </AppCard>
        <AppCard>
          <p className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">{t('audio.completedTodayLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{stats?.completedTodayCount ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{t('audio.totalCompletedLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{stats?.completedCount ?? completedList.length}</p>
        </AppCard>
      </div>

      <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'active', label: `${t('reminders.tabs.active')} (${activeList.length})` },
          { id: 'completed', label: `${t('reminders.tabs.completed')} (${completedList.length})` },
          { id: 'history', label: t('reminders.tabs.history') },
        ].map((tabItem) => (
          <button
            key={tabItem.id}
            type="button"
            onClick={() => setTab(tabItem.id as 'active' | 'completed' | 'history')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              tab === tabItem.id ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {tab === 'history' ? (
        <AppCard>
          <div className="space-y-2.5">
            {historyLogs.length > 0 ? (
              historyLogs.map((log) => (
                <div key={log.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {log.reminder?.title || 'Reminder'} — <span className="text-indigo-600 dark:text-indigo-400">{log.action}</span>
                    </p>
                    {log.notes && <p className="mt-0.5 text-slate-600 dark:text-slate-300">{log.notes}</p>}
                  </div>
                  <span className="text-slate-500 dark:text-slate-400">{formatDateTime(log.executedAt, tz)}</span>
                </div>
              ))
            ) : (
              <EmptyState icon={History} title="No logs yet" description="Delivery logs will appear after alarms fire." />
            )}
          </div>
        </AppCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(tab === 'active' ? activeList : completedList).map((r) => (
            <AppCard key={r.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Badge variant={r.status === 'COMPLETED' ? 'emerald' : r.status === 'SNOOZED' ? 'amber' : 'indigo'}>{r.status}</Badge>
                  <div className="flex items-center gap-1">
                    {r.advanceLabel && <Badge variant="amber">{r.advanceLabel}</Badge>}
                    <Badge variant="teal">{r.category}</Badge>
                  </div>
                </div>
                <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">{r.title}</h3>
                {r.description && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{r.description}</p>}
                <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <p className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-indigo-500" />
                    {formatDateTime(r.snoozedUntil || r.scheduledAt, tz)}
                  </p>
                  {r.recurringSchedule && (
                    <p className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                      <Repeat className="h-3.5 w-3.5" /> {r.recurringSchedule.frequency}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-200 pt-3 dark:border-slate-700">
                {r.status !== 'COMPLETED' && (
                  <>
                    <button
                      type="button"
                      onClick={() => actionMutation.mutate({ id: r.id, type: 'complete' })}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> {t('common.complete')}
                    </button>
                    <button type="button" onClick={() => actionMutation.mutate({ id: r.id, type: 'snooze', minutes: 10 })} className="ui-btn-secondary px-2.5 py-1.5 text-xs">
                      {t('alarm.snooze10')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRescheduleTarget(r);
                        setRescheduleAt(toLocalDateTimeInputValue(r.scheduledAt));
                      }}
                      className="ui-btn-secondary px-2.5 py-1.5 text-xs"
                    >
                      {t('reminders.reschedule')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => actionMutation.mutate({ id: r.id, type: 'delete' })}
                  aria-label="Delete reminder"
                  className="ml-auto rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </AppCard>
          ))}

          {!isLoading && (tab === 'active' ? activeList : completedList).length === 0 && (
            <div className="col-span-full">
              <EmptyState
                icon={BellRing}
                title={t('reminders.noActive')}
                description={t('reminders.subtitle')}
                action={<button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary text-xs">{t('reminders.newAlarm')}</button>}
              />
            </div>
          )}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('reminders.newAlarm')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.titleLabel')}</label>
            <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('reminders.titlePlaceholder')} className="ui-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.descLabel')}</label>
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={t('reminders.descPlaceholder')} className="ui-textarea" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('reminders.category')}</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="ui-select">
                {['GENERAL', 'PAYMENT', 'TASK', 'FOOD', 'ROUTINE', 'EVENT', 'DEBT'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('reminders.priority')}</label>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="ui-select">
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('reminders.timeLabel')}</label>
            <input type="datetime-local" value={form.scheduledLocal} onChange={(e) => setForm({ ...form, scheduledLocal: e.target.value })} className="ui-input" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('common.notifications')}</label>
            <div className="flex flex-wrap gap-2">
              {['IN_APP', 'WEB_PUSH', 'EMAIL', 'WHATSAPP', 'SMS'].map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => toggleChannel(ch)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    form.channels.includes(ch)
                      ? 'border-indigo-600 bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                      : 'ui-btn-secondary py-1'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
          <div className="app-subcard flex items-center justify-between p-3">
            <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <input type="checkbox" checked={form.isRecurring} onChange={(e) => setForm({ ...form, isRecurring: e.target.checked })} />
              {t('reminders.recurringCheck')}
            </label>
            {form.isRecurring && (
              <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })} className="ui-select h-8 w-auto px-2 text-xs">
                <option value="DAILY">DAILY</option>
                <option value="WEEKLY">WEEKLY</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="YEARLY">YEARLY</option>
              </select>
            )}
          </div>
          <button type="button" disabled={createMutation.isPending || !form.title.trim()} onClick={() => createMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {createMutation.isPending ? t('common.saving') : t('reminders.createBtn')}
          </button>
        </div>
      </Modal>

      <Modal open={multiModalOpen} onClose={() => setMultiModalOpen(false)} title={t('audio.multiDateTitle')}>
        <div className="space-y-4">
          {multiError && <div className="rounded-xl bg-rose-100 p-3 text-xs font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-200">{multiError}</div>}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-bold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
            {t('audio.planSlotCap', { count: maxSlots })} ({multiForm.slots.length} / {maxSlots})
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.titleLabel')}</label>
            <input type="text" value={multiForm.title} onChange={(e) => setMultiForm({ ...multiForm, title: e.target.value })} placeholder="Maa Birthday / Anniversary / Puja Booking" className="ui-input" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('reminders.category')}</label>
              <select value={multiForm.category} onChange={(e) => setMultiForm({ ...multiForm, category: e.target.value })} className="ui-select">
                {['EVENT', 'GENERAL', 'PAYMENT', 'TASK', 'DEBT'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">Event Date & Time</label>
              <input type="datetime-local" value={multiForm.anchorLocal} onChange={(e) => setMultiForm({ ...multiForm, anchorLocal: e.target.value })} className="ui-input" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={applyAdvancePresets} className="ui-btn-secondary h-8 px-3 text-xs">
              {t('audio.generateAdvance')} (-30d..-1d..0d)
            </button>
            <button
              type="button"
              disabled={multiForm.slots.length >= maxSlots}
              onClick={() =>
                setMultiForm((prev) => ({
                  ...prev,
                  slots: [...prev.slots, { scheduledLocal: prev.anchorLocal, label: `Alert ${prev.slots.length + 1}` }],
                }))
              }
              className="ui-btn-primary h-8 px-3 text-xs disabled:opacity-50"
            >
              {t('audio.addDateSlot')}
            </button>
          </div>
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {multiForm.slots.map((slot, idx) => (
              <div key={idx} className="app-subcard flex flex-wrap items-center gap-2 p-2.5">
                <input
                  type="text"
                  value={slot.label}
                  onChange={(e) => {
                    const next = [...multiForm.slots];
                    next[idx] = { ...next[idx], label: e.target.value };
                    setMultiForm({ ...multiForm, slots: next });
                  }}
                  placeholder="7 days before / Morning"
                  className="ui-input h-9 flex-1 text-xs"
                />
                <input
                  type="datetime-local"
                  value={slot.scheduledLocal}
                  onChange={(e) => {
                    const next = [...multiForm.slots];
                    next[idx] = { ...next[idx], scheduledLocal: e.target.value };
                    setMultiForm({ ...multiForm, slots: next });
                  }}
                  className="ui-input h-9 w-auto text-xs"
                />
                {multiForm.slots.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setMultiForm({ ...multiForm, slots: multiForm.slots.filter((_, i) => i !== idx) })}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <label className="app-subcard flex cursor-pointer items-center gap-2 p-3 text-xs font-bold text-slate-900 dark:text-white">
            <input type="checkbox" checked={multiForm.repeatYearly} onChange={(e) => setMultiForm({ ...multiForm, repeatYearly: e.target.checked })} />
            <Repeat className="h-3.5 w-3.5 text-indigo-600" /> {t('audio.yearlyRepeat')}
          </label>
          <button
            type="button"
            disabled={createBatchMutation.isPending || !multiForm.title.trim() || multiForm.slots.length === 0}
            onClick={() => createBatchMutation.mutate()}
            className="ui-btn-primary h-11 w-full text-sm"
          >
            {createBatchMutation.isPending ? t('common.saving') : `${t('reminders.createBtn')} (${multiForm.slots.length})`}
          </button>
        </div>
      </Modal>

      <Modal open={Boolean(rescheduleTarget)} onClose={() => setRescheduleTarget(null)} title={t('reminders.reschedule')}>
        <div className="space-y-4">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{rescheduleTarget?.title}</p>
          <input type="datetime-local" value={rescheduleAt} onChange={(e) => setRescheduleAt(e.target.value)} className="ui-input" />
          <button type="button" onClick={() => rescheduleMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {t('common.save')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
