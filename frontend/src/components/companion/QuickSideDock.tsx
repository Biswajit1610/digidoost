import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BellRing, CheckSquare, ChevronLeft, ChevronRight, Droplets, Pill } from 'lucide-react';
import { api } from '../../services/api';

/**
 * Right-edge floating quick-access dock with a light translucent glass background
 * and a stronger border so underlying page text remains softly readable.
 * Positioned neatly ABOVE the existing deep-gradient Voice / Quick-Add FAB.
 */
export function QuickSideDock() {
  const { i18n } = useTranslation();
  const location = useLocation();
  const qc = useQueryClient();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const [expanded, setExpanded] = useState(true);
  const [waterToast, setWaterToast] = useState<string | null>(null);

  const { data: wellnessData } = useQuery({
    queryKey: ['wellness-side-dock'],
    queryFn: async () => {
      const res = await api.get('/wellness');
      return res.data.data as {
        todayLog: {
          logDate: string;
          waterGlasses: number;
          stepsCount: number;
          workoutMinutes: number;
          workoutType?: string | null;
          sleepHours: number;
          workHours: number;
          stressLevel: number;
          notes?: string | null;
        } | null;
      };
    },
    staleTime: 60_000,
  });

  const waterCount = wellnessData?.todayLog?.waterGlasses ?? 0;

  const waterMutation = useMutation({
    mutationFn: async () => {
      const todayLog = wellnessData?.todayLog;
      const todayStr =
        todayLog?.logDate ||
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      await api.put('/wellness/daily', {
        logDate: todayStr,
        waterGlasses: Math.max(0, (todayLog?.waterGlasses ?? 0) + 1),
        stepsCount: todayLog?.stepsCount ?? 0,
        workoutMinutes: todayLog?.workoutMinutes ?? 0,
        workoutType: todayLog?.workoutType ?? null,
        sleepHours: todayLog?.sleepHours ?? 7,
        workHours: todayLog?.workHours ?? 8,
        stressLevel: todayLog?.stressLevel ?? 2,
        notes: todayLog?.notes ?? null,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['wellness-side-dock'] });
      qc.invalidateQueries({ queryKey: ['wellness-today-mini'] });
      qc.invalidateQueries({ queryKey: ['wellness'] });
      const msg =
        lang === 'bn'
          ? `জল +১ (${waterCount + 1}/8)`
          : lang === 'hi'
          ? `पानी +1 (${waterCount + 1}/8)`
          : `Water +1 (${waterCount + 1}/8)`;
      setWaterToast(msg);
      setTimeout(() => setWaterToast(null), 1800);
    },
  });

  const labels = {
    alarm: lang === 'bn' ? 'অ্যালার্ম' : lang === 'hi' ? 'अलार्म' : 'Alarms',
    tasks: lang === 'bn' ? 'টাস্ক' : lang === 'hi' ? 'टास्क' : 'Tasks',
    med: lang === 'bn' ? 'ওষুধ' : lang === 'hi' ? 'दवाई' : 'Medicines',
    water: lang === 'bn' ? 'জল +১' : lang === 'hi' ? 'पानी +1' : 'Water +1',
  };

  // Hide on /chat only where keyboard/composer fills the right side on small screens
  if (location.pathname === '/chat') return null;

  const iconCls = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-lg border transition active:scale-95 sm:h-9 sm:w-9 sm:rounded-xl ${
      active
        ? 'border-indigo-700 bg-indigo-600/20 text-indigo-900 dark:border-indigo-300 dark:bg-indigo-500/30 dark:text-white'
        : 'border-indigo-600/45 bg-white/35 text-slate-800 hover:bg-indigo-500/15 dark:border-indigo-400/50 dark:bg-slate-900/35 dark:text-slate-100 dark:hover:bg-indigo-400/20'
    }`;

  return (
    <div className="fixed bottom-36 right-1.5 z-30 flex flex-col items-end gap-1.5 lg:bottom-24 lg:right-4">
      {waterToast && (
        <span className="rounded-xl border border-sky-500/70 bg-white/85 px-2.5 py-1 text-[10px] font-extrabold text-sky-900 shadow backdrop-blur-md dark:border-sky-400/70 dark:bg-slate-900/80 dark:text-sky-200">
          💧 {waterToast}
        </span>
      )}

      {expanded ? (
        <div
          className="flex flex-col items-center gap-1 rounded-2xl border-2 border-indigo-600/80 bg-white/40 p-1 shadow-md backdrop-blur-[4px] dark:border-indigo-400/80 dark:bg-slate-900/35 sm:gap-1.5 sm:p-1.5"
          aria-label="Quick access shortcuts"
        >
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Collapse quick icons"
            title="Hide quick icons"
            className="flex h-5 w-7 items-center justify-center rounded-md text-indigo-800 hover:bg-indigo-500/15 dark:text-indigo-200"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <Link to="/reminders" title={labels.alarm} aria-label={labels.alarm} className={iconCls(location.pathname === '/reminders')}>
            <BellRing className="h-4 w-4 text-amber-600 dark:text-amber-300" />
          </Link>

          <Link to="/tasks" title={labels.tasks} aria-label={labels.tasks} className={iconCls(location.pathname === '/tasks')}>
            <CheckSquare className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
          </Link>

          <Link to="/medicines" title={labels.med} aria-label={labels.med} className={iconCls(location.pathname === '/medicines')}>
            <Pill className="h-4 w-4 text-rose-600 dark:text-rose-300" />
          </Link>

          <button
            type="button"
            disabled={waterMutation.isPending}
            onClick={() => waterMutation.mutate()}
            title={`${labels.water} (${waterCount}/8)`}
            aria-label={`${labels.water} (${waterCount}/8)`}
            className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-sky-600/60 bg-white/35 text-sky-700 transition hover:bg-sky-500/15 active:scale-95 dark:border-sky-400/60 dark:bg-slate-900/35 dark:text-sky-300 sm:h-9 sm:w-9 sm:rounded-xl"
          >
            <Droplets className="h-4 w-4" />
            <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-600 px-0.5 text-[9px] font-extrabold text-white">
              {waterCount}
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="Show quick access icons"
          title="Show quick icons"
          className="flex h-9 w-7 items-center justify-center rounded-l-xl border-2 border-r-0 border-indigo-600/80 bg-white/45 text-indigo-800 shadow backdrop-blur-[4px] dark:border-indigo-400/80 dark:bg-slate-900/45 dark:text-indigo-200"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
