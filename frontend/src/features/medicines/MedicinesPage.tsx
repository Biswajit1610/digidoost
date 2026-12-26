import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BellRing, CheckCircle2, Clock, History, Pill, Plus, Trash2, WifiOff, X, XCircle } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { loadOfflineSnapshot, queueOfflineTap, saveOfflineSnapshot } from '../../utils/offlineVault';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { RoutineItem } from '../../types';

interface MedicineHistoryRow {
  id: string;
  logDate: string;
  doseTime?: string;
  status: string;
  completedAt?: string | null;
  routine: {
    id: string;
    title: string;
    targetTime: string;
    targetValue?: string | null;
  };
}

export function MedicinesPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';
  const queryClient = useQueryClient();

  const [selectedDate, setSelectedDate] = useState(() => toLocalDateTimeInputValue(new Date()).slice(0, 10));
  const [offlineMeds, setOfflineMeds] = useState<RoutineItem[] | null>(null);
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [modalOpen, setModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    doseTimes: ['08:30', '21:30'] as string[],
    targetValue: '',
    targetDays: [0, 1, 2, 3, 4, 5, 6] as number[],
    reminderEnabled: true,
  });

  useEffect(() => {
    const syncNet = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', syncNet);
    window.addEventListener('offline', syncNet);
    loadOfflineSnapshot<RoutineItem[]>('personal_medicines').then((snap) => {
      if (snap?.data) setOfflineMeds(snap.data);
    });
    return () => {
      window.removeEventListener('online', syncNet);
      window.removeEventListener('offline', syncNet);
    };
  }, []);

  const { data: medsData } = useQuery({
    queryKey: ['medicines', selectedDate],
    queryFn: async () => {
      const res = await api.get('/routines', { params: { type: 'MEDICINE', date: selectedDate } });
      const payload = res.data.data as { today: string; timezone: string; items: RoutineItem[] };
      await saveOfflineSnapshot('personal_medicines', payload.items);
      return payload;
    },
  });

  const { data: historyItems = [] } = useQuery({
    queryKey: ['medicines-history'],
    queryFn: async () => {
      const res = await api.get('/routines/history', { params: { type: 'MEDICINE', days: 14 } });
      return res.data.data.items as MedicineHistoryRow[];
    },
  });

  const createMedMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      const slots = Array.from(new Set(form.doseTimes.filter((s) => /^\d{2}:\d{2}$/.test(s)))).sort();
      await api.post('/routines', {
        title: form.title.trim(),
        type: 'MEDICINE',
        targetTime: slots[0] || '08:30',
        doseTimes: slots.length > 0 ? slots : ['08:30'],
        targetValue: form.targetValue.trim() || null,
        targetDays: form.targetDays.length > 0 ? form.targetDays : [0, 1, 2, 3, 4, 5, 6],
        reminderEnabled: form.reminderEnabled,
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setForm({ title: '', doseTimes: ['08:30', '21:30'], targetValue: '', targetDays: [0, 1, 2, 3, 4, 5, 6], reminderEnabled: true });
      setError(null);
      setNotice(t('routines.alarmSynced'));
      setTimeout(() => setNotice(null), 3500);
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
      queryClient.invalidateQueries({ queryKey: ['medicines-history'] });
      queryClient.invalidateQueries({ queryKey: ['routines'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const logMedMutation = useMutation({
    mutationFn: async ({ id, status, doseTime }: { id: string; status: 'COMPLETED' | 'SKIPPED'; doseTime?: string }) => {
      if (!navigator.onLine) {
        await queueOfflineTap({
          endpoint: `/routines/${id}/log`,
          method: 'POST',
          payload: { logDate: selectedDate, doseTime, status },
        });
        setNotice('Offline: Dose logged to IndexedDB queue and will sync automatically when online.');
        return;
      }
      await api.post(`/routines/${id}/log`, { logDate: selectedDate, doseTime, status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
      queryClient.invalidateQueries({ queryKey: ['medicines-history'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    },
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

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/routines/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
      queryClient.invalidateQueries({ queryKey: ['medicines-history'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-day-plan'] });
    },
  });

  const toggleDay = (dayIdx: number) => {
    setForm((prev) => {
      const exists = prev.targetDays.includes(dayIdx);
      const next = exists ? prev.targetDays.filter((d) => d !== dayIdx) : [...prev.targetDays, dayIdx].sort();
      return { ...prev, targetDays: next };
    });
  };

  const medicines = medsData?.items ?? offlineMeds ?? [];
  const totalDoseSlots = medicines.reduce((acc, m) => acc + (m.doseTimes?.length || 1), 0);
  const takenDoseSlots = medicines.reduce((acc, m) => {
    const slots = m.doseTimes && m.doseTimes.length > 0 ? m.doseTimes : [m.targetTime];
    return acc + slots.filter((s) => (m.doseLogs?.[s]?.status || (slots.length === 1 ? m.logs[0]?.status : undefined)) === 'COMPLETED').length;
  }, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('medicines.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('medicines.subtitle')}</p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary h-10 text-xs">
          <Plus className="h-4 w-4" /> {t('medicines.addMedicine')}
        </button>
      </div>

      {isOffline && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" /> Offline Mode — Showing cached medicine schedule from IndexedDB.
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <AppCard>
          <p className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{t('medicines.timeLabel')} / {t('notes.forDateLabel')}</p>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="ui-input mt-2 h-10 text-sm font-bold"
          />
        </AppCard>
        <AppCard>
          <p className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">{t('medicines.takenStatus')} ({t('audio.dosesToday')})</p>
          <p className="mt-2 text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {takenDoseSlots} / {totalDoseSlots}
          </p>
        </AppCard>
        <AppCard>
          <p className="text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">{t('medicines.pendingStatus')}</p>
          <p className="mt-2 text-3xl font-extrabold text-indigo-600 dark:text-indigo-400">
            {Math.max(0, totalDoseSlots - takenDoseSlots)}
          </p>
        </AppCard>
      </div>

      {medicines.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {medicines.map((med) => {
            const slots = med.doseTimes && med.doseTimes.length > 0 ? med.doseTimes : [med.targetTime];
            const completedSlotsCount = slots.filter((s) => (med.doseLogs?.[s]?.status || (slots.length === 1 ? med.logs[0]?.status : undefined)) === 'COMPLETED').length;
            const allTaken = completedSlotsCount === slots.length;
            return (
              <AppCard key={med.id} className={allTaken ? 'border-emerald-300 dark:border-emerald-700' : ''}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      <Pill className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{med.title}</h3>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                        <Clock className="h-3.5 w-3.5" /> {slots.join(' • ')}
                      </p>
                      {med.targetValue && (
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{med.targetValue}</p>
                      )}
                    </div>
                  </div>
                  <Badge variant={allTaken ? 'emerald' : completedSlotsCount > 0 ? 'indigo' : 'amber'}>
                    {completedSlotsCount}/{slots.length}
                  </Badge>
                </div>

                {/* Per-Dose Slot Controls */}
                <div className="mt-3 space-y-2">
                  {slots.map((slot) => {
                    const slotStatus = med.doseLogs?.[slot]?.status || (slots.length === 1 ? med.logs[0]?.status : undefined) || 'PENDING';
                    return (
                      <div key={slot} className="app-subcard flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
                        <span className="font-bold text-slate-800 dark:text-slate-100">{slot}</span>
                        <div className="flex items-center gap-1.5">
                          {slotStatus === 'COMPLETED' ? (
                            <Badge variant="emerald">{t('medicines.takenStatus')}</Badge>
                          ) : (
                            <button
                              type="button"
                              onClick={() => logMedMutation.mutate({ id: med.id, doseTime: slot, status: 'COMPLETED' })}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3 w-3" /> {t('medicines.takenBtn')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => logMedMutation.mutate({ id: med.id, doseTime: slot, status: 'SKIPPED' })}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${
                              slotStatus === 'SKIPPED'
                                ? 'border-rose-400 bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-200'
                                : 'border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300'
                            }`}
                            title={t('medicines.skipBtn')}
                          >
                            <XCircle className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => syncAlarmMutation.mutate(med.id)}
                    className="ui-btn-secondary px-2.5 py-1.5 text-xs"
                    title={t('routines.syncAlarm')}
                  >
                    <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('routines.syncAlarm')}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(med.id)}
                    aria-label={t('common.delete')}
                    className="ml-auto rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </AppCard>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={Pill}
          title={t('medicines.title')}
          description={t('medicines.noMedicines')}
          action={
            <button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary text-xs">
              <Plus className="h-4 w-4" /> {t('medicines.addMedicine')}
            </button>
          }
        />
      )}

      <AppCard title={t('medicines.historyTitle')}>
        {historyItems.length > 0 ? (
          <div className="space-y-2">
            {historyItems.map((row) => (
              <div key={row.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <History className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{row.routine.title}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {row.logDate} • {row.doseTime || row.routine.targetTime}
                      {row.completedAt ? ` (${formatDateTime(row.completedAt, tz)})` : ''}
                    </p>
                  </div>
                </div>
                <Badge variant={row.status === 'COMPLETED' ? 'emerald' : 'rose'}>
                  {row.status === 'COMPLETED' ? t('medicines.takenStatus') : t('medicines.skippedStatus')}
                </Badge>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">No medicine intake logs recorded in the last 14 days yet.</p>
        )}
      </AppCard>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('medicines.modalTitle')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('medicines.nameLabel')}</label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={t('medicines.namePlaceholder')}
              className="ui-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('medicines.doseLabel')}</label>
            <input
              type="text"
              value={form.targetValue}
              onChange={(e) => setForm({ ...form, targetValue: e.target.value })}
              placeholder={t('medicines.dosePlaceholder')}
              className="ui-input"
            />
          </div>
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('audio.doseTimesLabel')}</label>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => setForm({ ...form, doseTimes: ['08:30'] })} className="ui-btn-secondary h-7 px-2 text-[11px]">1x</button>
                <button type="button" onClick={() => setForm({ ...form, doseTimes: ['08:30', '21:30'] })} className="ui-btn-secondary h-7 px-2 text-[11px]">2x</button>
                <button type="button" onClick={() => setForm({ ...form, doseTimes: ['08:30', '13:30', '21:30'] })} className="ui-btn-secondary h-7 px-2 text-[11px]">3x</button>
                {form.doseTimes.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, doseTimes: [...form.doseTimes, '14:00'] })}
                    className="ui-btn-primary h-7 px-2 text-[11px]"
                  >
                    {t('audio.addDoseTime')}
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {form.doseTimes.map((tm, idx) => (
                <div key={idx} className="flex items-center gap-1">
                  <input
                    type="time"
                    value={tm}
                    onChange={(e) => {
                      const next = [...form.doseTimes];
                      next[idx] = e.target.value;
                      setForm({ ...form, doseTimes: next });
                    }}
                    className="ui-input h-9 text-xs"
                  />
                  {form.doseTimes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, doseTimes: form.doseTimes.filter((_, i) => i !== idx) })}
                      className="rounded-lg p-1 text-rose-600 hover:bg-rose-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('medicines.daysLabel')}</label>
            <div className="flex flex-wrap gap-1.5">
              {(t('calendar.weekdays', { returnObjects: true }) as string[]).map((lbl, idx) => {
                const active = form.targetDays.includes(idx);
                return (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => toggleDay(idx)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="app-subcard flex cursor-pointer items-center gap-2 p-3 text-xs font-bold text-slate-900 dark:text-white">
            <input
              type="checkbox"
              checked={form.reminderEnabled}
              onChange={(e) => setForm({ ...form, reminderEnabled: e.target.checked })}
            />
            <BellRing className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" /> {t('medicines.autoAlarmLabel')}
          </label>
          <button
            type="button"
            disabled={createMedMutation.isPending || !form.title.trim()}
            onClick={() => createMedMutation.mutate()}
            className="ui-btn-primary h-11 w-full text-sm"
          >
            {createMedMutation.isPending ? t('common.saving') : t('medicines.saveBtn')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
