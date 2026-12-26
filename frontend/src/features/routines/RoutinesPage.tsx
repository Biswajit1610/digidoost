import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, BellRing, CheckCircle2, Droplets, Moon, Pill, Plus, Sun, Trash2, Utensils } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useTheme } from '../../app/ThemeContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { AppCard, Badge, Modal } from '../../components/ui/Primitives';
import { getChartTooltipStyle } from '../../components/charts/chartTheme';

interface RoutineItem {
  id: string;
  title: string;
  type: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'WATER' | 'SLEEP' | 'WAKE' | 'MEDICINE' | 'CUSTOM';
  targetTime: string;
  targetValue?: string | null;
  logs: Array<{ status: string }>;
}

const ROUTINE_ICONS = {
  BREAKFAST: Utensils,
  LUNCH: Utensils,
  DINNER: Utensils,
  WATER: Droplets,
  SLEEP: Moon,
  WAKE: Sun,
  MEDICINE: Pill,
  CUSTOM: Activity,
};

export function RoutinesPage() {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const tooltipStyle = getChartTooltipStyle(resolvedTheme);
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    type: 'CUSTOM' as RoutineItem['type'],
    targetTime: '08:00',
    targetValue: '',
    reminderEnabled: true,
  });

  const { data: routinesData } = useQuery({
    queryKey: ['routines'],
    queryFn: async () => {
      const res = await api.get('/routines');
      return res.data.data as { today: string; timezone: string; items: RoutineItem[] };
    },
  });

  const { data: summary } = useQuery({
    queryKey: ['routines-summary'],
    queryFn: async () => {
      const res = await api.get('/routines/summary');
      return res.data.data as { todayCompletionRate: number; weeklyCompletionRate: number; dailyBreakdown: Array<{ date: string; rate: number }> };
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/routines', {
        title: form.title,
        type: form.type,
        targetTime: form.targetTime,
        targetValue: form.targetValue || null,
        reminderEnabled: form.reminderEnabled,
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setForm({ title: '', type: 'CUSTOM', targetTime: '08:00', targetValue: '', reminderEnabled: true });
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['routines'] });
      queryClient.invalidateQueries({ queryKey: ['routines-summary'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const syncAlarmMutation = useMutation({
    mutationFn: async (id: string) => {
      unlockAlarmAudio();
      await api.post(`/routines/${id}/sync-alarm`);
    },
    onSuccess: () => {
      setNotice(t('routines.alarmSynced'));
      setTimeout(() => setNotice(null), 3500);
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    },
  });

  const logMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'COMPLETED' | 'PARTIAL' | 'SKIPPED' }) => {
      await api.post(`/routines/${id}/log`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['routines'] });
      queryClient.invalidateQueries({ queryKey: ['routines-summary'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/routines/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['routines'] });
      queryClient.invalidateQueries({ queryKey: ['routines-summary'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('routines.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('routines.subtitle')} ({routinesData?.timezone || 'Asia/Kolkata'})</p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary h-10 text-xs">
          <Plus className="h-4 w-4" /> {t('routines.newRoutine')}
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-4 lg:col-span-4 lg:grid-cols-1">
          <AppCard>
            <p className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{t('routines.todayScore')}</p>
            <p className="mt-2 text-3xl font-extrabold text-indigo-600 dark:text-indigo-400">{summary?.todayCompletionRate ?? 0}%</p>
          </AppCard>
          <AppCard>
            <p className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{t('routines.weeklyScore')}</p>
            <p className="mt-2 text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">{summary?.weeklyCompletionRate ?? 0}%</p>
          </AppCard>
        </div>

        <AppCard className="lg:col-span-8" title={t('routines.weeklyScore')}>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary?.dailyBreakdown ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" domain={[0, 100]} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="rate" name="Completion %" fill="#4F46E5" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </AppCard>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(routinesData?.items ?? []).map((r) => {
          const Icon = ROUTINE_ICONS[r.type] || Activity;
          const todayStatus = r.logs[0]?.status;
          return (
            <AppCard key={r.id}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 dark:text-white">{r.title}</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {r.targetTime} {r.targetValue ? `• ${r.targetValue}` : ''}
                    </p>
                  </div>
                </div>
                <Badge variant={todayStatus === 'COMPLETED' ? 'emerald' : todayStatus === 'PARTIAL' ? 'amber' : 'neutral'}>
                  {todayStatus || 'PENDING'}
                </Badge>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => logMutation.mutate({ id: r.id, status: 'COMPLETED' })}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t('common.done')}
                </button>
                <button
                  type="button"
                  onClick={() => syncAlarmMutation.mutate(r.id)}
                  className="ui-btn-secondary px-2.5 py-1.5 text-xs"
                >
                  <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('routines.syncAlarm')}
                </button>
                <button type="button" onClick={() => deleteMutation.mutate(r.id)} aria-label={t('common.delete')} className="ml-auto rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </AppCard>
          );
        })}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('routines.modalTitle')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('routines.titlePlaceholder')} className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as RoutineItem['type'] })} className="ui-select">
              {['BREAKFAST', 'LUNCH', 'DINNER', 'WATER', 'SLEEP', 'WAKE', 'MEDICINE', 'CUSTOM'].map((tp) => (
                <option key={tp} value={tp}>{tp}</option>
              ))}
            </select>
            <input type="time" value={form.targetTime} onChange={(e) => setForm({ ...form, targetTime: e.target.value })} className="ui-input" />
          </div>
          <input type="text" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} placeholder={t('notes.contentPlaceholder')} className="ui-input" />
          <label className="app-subcard flex cursor-pointer items-center gap-2 p-3 text-xs font-bold text-slate-900 dark:text-white">
            <input type="checkbox" checked={form.reminderEnabled} onChange={(e) => setForm({ ...form, reminderEnabled: e.target.checked })} />
            <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('routines.autoAlarmLabel')}
          </label>
          <button type="button" disabled={createMutation.isPending || !form.title} onClick={() => createMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {createMutation.isPending ? t('common.saving') : t('routines.createBtn')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
