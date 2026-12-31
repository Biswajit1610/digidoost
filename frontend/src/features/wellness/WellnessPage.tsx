import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Activity, Droplets, Footprints, Moon, Pause, Pill, Play, RotateCcw, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../services/api';
import { useTheme } from '../../app/ThemeContext';
import { getChartTooltipStyle } from '../../components/charts/chartTheme';
import { AppCard, Badge } from '../../components/ui/Primitives';

interface WellnessLogRow {
  logDate: string;
  stepsCount: number;
  waterGlasses: number;
  workoutMinutes: number;
  workoutType?: string | null;
  sleepHours: number;
  workHours: number;
  stressLevel: number;
}

interface DeviceMotionEventWithPermission extends DeviceMotionEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const AUTO_STEP_STORAGE_KEY = 'dd_steps_autostart';

export function WellnessPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const { resolvedTheme } = useTheme();
  const tooltipStyle = getChartTooltipStyle(resolvedTheme);
  const qc = useQueryClient();

  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    stepsCount: 0,
    waterGlasses: 0,
    workoutMinutes: 0,
    workoutType: 'Morning Walk',
    sleepHours: 0,
    workHours: 0,
    stressLevel: 1,
  });

  // Real phone accelerometer step counter state (auto-starts cleanly on Android APK / mobile when supported)
  const [autoStart, setAutoStart] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUTO_STEP_STORAGE_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch {
      // ignore
    }
    return true;
  });
  const [sensorActive, setSensorActive] = useState(false);
  const [sessionSteps, setSessionSteps] = useState(0);
  const [sensorStatus, setSensorStatus] = useState<string>(
    'Tap "Start Live Step Counter" while walking with your phone.'
  );
  const lastPeakMsRef = useRef(0);
  const smoothedMagRef = useRef(9.81);
  const wasAboveRef = useRef(false);
  const sensorSamplesRef = useRef(0);
  const autoStartedOnceRef = useRef(false);
  const formRef = useRef(form);
  formRef.current = form;

  const { data } = useQuery({
    queryKey: ['wellness-daily'],
    queryFn: async () =>
      (await api.get('/wellness')).data.data as {
        todayDate: string;
        todayLog: WellnessLogRow | null;
        summary: { daysLogged: number; avgSteps: number; avgSleep: number; avgWork: number; avgStress: number; correlationInsight: string };
        history: WellnessLogRow[];
        prescriptions: Array<{ id: string; title: string; targetTime: string; doseTimes?: string[]; targetValue?: string | null }>;
      },
  });

  useEffect(() => {
    if (data?.todayLog) {
      setForm({
        stepsCount: data.todayLog.stepsCount,
        waterGlasses: data.todayLog.waterGlasses,
        workoutMinutes: data.todayLog.workoutMinutes,
        workoutType: data.todayLog.workoutType || 'Morning Walk',
        sleepHours: data.todayLog.sleepHours,
        workHours: data.todayLog.workHours,
        stressLevel: data.todayLog.stressLevel,
      });
    }
  }, [data?.todayLog]);

  const handleMotion = useCallback((ev: DeviceMotionEvent) => {
    const acc = ev.accelerationIncludingGravity || ev.acceleration;
    if (!acc) return;
    const x = acc.x ?? 0;
    const y = acc.y ?? 0;
    const z = acc.z ?? 0;
    if (x === 0 && y === 0 && z === 0) return;

    sensorSamplesRef.current += 1;
    const mag = Math.sqrt(x * x + y * y + z * z);
    // Low-pass filter removes baseline gravity so peaks reflect real walking strides
    smoothedMagRef.current = smoothedMagRef.current * 0.85 + mag * 0.15;
    const delta = mag - smoothedMagRef.current;

    const now = Date.now();
    const threshold = ev.accelerationIncludingGravity ? 1.85 : 1.3;
    const minStepGapMs = 280;

    if (delta > threshold && !wasAboveRef.current && now - lastPeakMsRef.current > minStepGapMs) {
      wasAboveRef.current = true;
      lastPeakMsRef.current = now;
      setSessionSteps((s) => s + 1);
      setForm((prev) => ({ ...prev, stepsCount: prev.stepsCount + 1 }));
    } else if (delta < threshold * 0.45) {
      wasAboveRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!sensorActive) return;
    sensorSamplesRef.current = 0;
    window.addEventListener('devicemotion', handleMotion);
    const checkTimer = window.setTimeout(() => {
      if (sensorSamplesRef.current === 0) {
        setSensorStatus('No motion sensor detected on this device/browser (use a mobile phone over HTTPS, or add steps manually below).');
      } else {
        setSensorStatus('Live accelerometer active — keep walking with your phone.');
      }
    }, 2500);
    return () => {
      window.clearTimeout(checkTimer);
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [sensorActive, handleMotion]);

  const startStepCounter = useCallback(async (silentAuto = false) => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      setSensorStatus('Motion sensor is unavailable in this browser. Open on a mobile phone over HTTPS or log steps manually.');
      return;
    }
    const dme = DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
    if (typeof dme.requestPermission === 'function') {
      if (silentAuto) {
        setSensorStatus('Tap Start once on iPhone/Safari to allow Motion & Fitness tracking.');
        return;
      }
      try {
        const perm = await dme.requestPermission();
        if (perm !== 'granted') {
          setSensorStatus('Motion & Fitness permission denied. Please enable it in your phone browser settings.');
          return;
        }
      } catch {
        setSensorStatus('Could not request motion sensor permission (HTTPS required on iOS/Android).');
        return;
      }
    }
    setSensorStatus(silentAuto ? 'Auto-started motion sensor — counts automatically while walking.' : 'Starting live motion sensor...');
    setSensorActive(true);
  }, []);

  useEffect(() => {
    if (!autoStart || autoStartedOnceRef.current) return;
    autoStartedOnceRef.current = true;
    void startStepCounter(true);
  }, [autoStart, startStepCounter]);

  const saveMutation = useMutation({
    mutationFn: async () => api.put('/wellness/daily', { ...formRef.current, logDate: data?.todayDate }),
    onSuccess: () => {
      setNotice(t('wellness.savedSuccess'));
      setTimeout(() => setNotice(null), 3000);
      qc.invalidateQueries({ queryKey: ['wellness-daily'] });
    },
  });

  // Periodic background auto-save every 30s while sensor is actively counting steps
  useEffect(() => {
    if (!sensorActive || !data?.todayDate || sessionSteps === 0) return;
    const tmr = window.setInterval(() => {
      void api.put('/wellness/daily', { ...formRef.current, logDate: data.todayDate }).catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(tmr);
  }, [sensorActive, data?.todayDate, sessionSteps]);

  const stopAndSaveSteps = () => {
    setSensorActive(false);
    setSensorStatus(`Paused. Session counted ${sessionSteps} real step(s). Saving...`);
    saveMutation.mutate();
  };

  const toggleAutoStart = () => {
    const next = !autoStart;
    setAutoStart(next);
    try {
      localStorage.setItem(AUTO_STEP_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    if (next && !sensorActive) {
      void startStepCounter(false);
    }
  };

  const estDistanceKm = (form.stepsCount * 0.00076).toFixed(2);
  const estCalories = Math.round(form.stepsCount * 0.04);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('wellness.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('wellness.subtitle')}</p>
        </div>
        <Link to="/medicines" className="ui-btn-secondary h-10 text-xs">
          <Pill className="h-4 w-4 text-rose-600" /> {t('nav.medicines')}
        </Link>
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{notice}</div>
      )}

      {/* Real Mobile Accelerometer Step Counter Card */}
      <AppCard className="border-emerald-300/80 bg-gradient-to-br from-emerald-50/70 to-teal-50/50 dark:border-emerald-800 dark:from-emerald-950/35 dark:to-teal-950/25">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Footprints className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Live Phone Step Counter</h3>
              <Badge variant={sensorActive ? 'emerald' : 'neutral'}>{sensorActive ? 'Counting Live' : 'Ready'}</Badge>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">{sensorStatus}</p>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Session: <strong>{sessionSteps}</strong> steps • Today Total: <strong>{form.stepsCount.toLocaleString()}</strong> steps • ~{estDistanceKm} km • ~{estCalories} kcal
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleAutoStart}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                autoStart
                  ? 'border-emerald-400 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : 'ui-btn-secondary'
              }`}
            >
              {lang === 'bn' ? (autoStart ? 'অটো-স্টার্ট: চালু' : 'অটো-স্টার্ট: বন্ধ') : autoStart ? 'Auto-Start: ON' : 'Auto-Start: OFF'}
            </button>
            {sensorActive ? (
              <button type="button" onClick={stopAndSaveSteps} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700">
                <Pause className="h-4 w-4" /> Stop &amp; Save
              </button>
            ) : (
              <button type="button" onClick={() => void startStepCounter()} className="ui-btn-primary h-10 px-4 text-xs">
                <Play className="h-4 w-4" /> Start Live Step Counter
              </button>
            )}
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, stepsCount: p.stepsCount + 100 }))}
              className="ui-btn-secondary h-10 px-3 text-xs"
            >
              +100
            </button>
            <button
              type="button"
              onClick={() => setSessionSteps(0)}
              className="ui-btn-secondary h-10 w-10 p-0"
              title="Reset session counter"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>
        <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          How it works: Uses your phone&apos;s real 3-axis motion sensor (accelerometer peak detection) while this screen is open over HTTPS. Desktop laptops without motion sensors can log or add steps manually below.
        </p>
      </AppCard>

      {data?.summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AppCard>
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">
              <Footprints className="h-4 w-4" /> Avg Steps
            </p>
            <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{data.summary.avgSteps.toLocaleString()}</p>
          </AppCard>
          <AppCard>
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
              <Moon className="h-4 w-4" /> Avg Sleep
            </p>
            <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{data.summary.avgSleep}h</p>
          </AppCard>
          <AppCard>
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-amber-700 dark:text-amber-300">
              <Activity className="h-4 w-4" /> Avg Stress
            </p>
            <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{data.summary.avgStress} / 5</p>
          </AppCard>
          <AppCard>
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-cyan-700 dark:text-cyan-300">
              <Droplets className="h-4 w-4" /> Today&apos;s Water
            </p>
            <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{form.waterGlasses} glasses</p>
          </AppCard>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <AppCard className="lg:col-span-5" title={t('wellness.logCardTitle')}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Steps</label>
                <input type="number" min={0} value={form.stepsCount} onChange={(e) => setForm({ ...form, stepsCount: parseInt(e.target.value, 10) || 0 })} className="ui-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Water (Glasses)</label>
                <input type="number" min={0} value={form.waterGlasses} onChange={(e) => setForm({ ...form, waterGlasses: parseInt(e.target.value, 10) || 0 })} className="ui-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Workout (Min)</label>
                <input type="number" min={0} value={form.workoutMinutes} onChange={(e) => setForm({ ...form, workoutMinutes: parseInt(e.target.value, 10) || 0 })} className="ui-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Workout Type</label>
                <input type="text" value={form.workoutType} onChange={(e) => setForm({ ...form, workoutType: e.target.value })} className="ui-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Sleep (Hours)</label>
                <input type="number" min={0} step="0.5" value={form.sleepHours} onChange={(e) => setForm({ ...form, sleepHours: parseFloat(e.target.value) || 0 })} className="ui-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Work Hours</label>
                <input type="number" min={0} step="0.5" value={form.workHours} onChange={(e) => setForm({ ...form, workHours: parseFloat(e.target.value) || 0 })} className="ui-input" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                Stress Level ({form.stressLevel} / 5)
              </label>
              <input type="range" min={1} max={5} value={form.stressLevel} onChange={(e) => setForm({ ...form, stressLevel: parseInt(e.target.value, 10) })} className="w-full" />
            </div>
            <button type="button" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()} className="ui-btn-primary h-10 w-full text-sm">
              {saveMutation.isPending ? t('common.saving') : t('wellness.saveLogBtn')}
            </button>
          </div>
        </AppCard>

        <AppCard className="lg:col-span-7" title={t('wellness.correlationTitle')}>
          {data?.summary.correlationInsight && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs font-bold text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
              <TrendingUp className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{data.summary.correlationInsight}</span>
            </div>
          )}
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.history ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                <XAxis dataKey="logDate" tick={{ fontSize: 10 }} stroke="#94a3b8" />
                <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                <Tooltip {...tooltipStyle} />
                <Legend />
                <Bar dataKey="sleepHours" name="Sleep (hrs)" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="workHours" name="Work (hrs)" fill="#0D9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="stressLevel" name="Stress (1-5)" fill="#E11D48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {(data?.prescriptions?.length ?? 0) > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
              <p className="mb-2 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Personal Prescriptions &amp; Medicines</p>
              <div className="flex flex-wrap gap-2">
                {data!.prescriptions.map((p) => (
                  <Badge key={p.id} variant="rose">
                    <Pill className="h-3 w-3" /> {p.title} ({(p.doseTimes && p.doseTimes.length > 0 ? p.doseTimes : [p.targetTime]).join(', ')})
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </AppCard>
      </div>
    </div>
  );
}
