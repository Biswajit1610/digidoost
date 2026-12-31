import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  ArrowRight,
  BellRing,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Droplets,
  Footprints,
  HeartHandshake,
  Lock,
  Pause,
  Pill,
  Play,
  Plus,
  Quote,
  RotateCcw,
  Timer,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import {
  type DashboardPhraseItem,
  type FeatureHighlightItem,
  useSiteConfig,
} from '../../app/SiteConfigContext';
import { api } from '../../services/api';
import { playNotificationChime, unlockAlarmAudio } from '../../hooks/useVoice';

const DEFAULT_FALLBACK_PHRASES: DashboardPhraseItem[] = [
  {
    id: 'fb-1',
    textEn: 'Small daily habits quietly build a calm, stress-free, and well-organized life.',
    textBn: 'Small daily habits quietly build a calm, stress-free, and well-organized life.',
    textHi: 'Small daily habits quietly build a calm, stress-free, and well-organized life.',
    author: 'Daily Companion',
    tag: 'Habits',
    isActive: true,
  },
];

const ICON_BY_PATH: Record<string, React.ComponentType<{ className?: string }>> = {
  '/notes': BookOpen,
  '/reminders': BellRing,
  '/medicines': Pill,
  '/finance': Wallet,
  '/family-care': HeartHandshake,
  '/circle': Users,
  '/wellness': Footprints,
  '/calendar': CalendarDays,
  '/routines': Activity,
  '/tasks': Clock,
};

export function ModernHeroAndHub({
  firstName,
  todayDate,
  timezone,
  readinessPct,
  completedSummary,
  quickTitle,
  quickAlarmAt,
  quickNotice,
  quickPending,
  onChangeQuickTitle,
  onChangeQuickAlarmAt,
  onSubmitQuickNote,
  onQuickSavePhrase,
  onQuickTxSaved,
}: {
  firstName: string;
  todayDate: string;
  timezone: string;
  readinessPct: number;
  completedSummary: string;
  quickTitle: string;
  quickAlarmAt: string;
  quickNotice: string | null;
  quickPending: boolean;
  onChangeQuickTitle: (v: string) => void;
  onChangeQuickAlarmAt: (v: string) => void;
  onSubmitQuickNote: (e: React.FormEvent) => void;
  onQuickSavePhrase: (text: string, tag: string) => void;
  onQuickTxSaved: (msg: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { settings } = useSiteConfig();
  const qc = useQueryClient();
  const financeEnabled = user?.entitlements?.features?.finance !== false;

  const langSuffix = i18n.language.startsWith('bn') ? 'Bn' : i18n.language.startsWith('hi') ? 'Hi' : 'En';
  const hero = settings?.heroConfig;

  const eyebrow = hero?.[`eyebrow${langSuffix}`] || 'Personal Daily Companion';
  const heroTitle = hero?.[`title${langSuffix}`] || 'Everything for your day, calmly in one place.';
  const heroSub =
    hero?.[`subtitle${langSuffix}`] ||
    'Write notes, track every rupee, remember medicines, care for family, and stay balanced — all within one tap.';
  const phrasesTitle = hero?.[`phrasesTitle${langSuffix}`] || 'Daily Words & Practical Reminders';
  const quickHubTitle = hero?.[`quickHubTitle${langSuffix}`] || 'Everything Within One Tap';

  const activePhrases = (settings?.dashboardPhrases || []).filter((p) => p.isActive);
  const phrasesList = activePhrases.length > 0 ? activePhrases : DEFAULT_FALLBACK_PHRASES;
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (phraseIdx >= phrasesList.length) setPhraseIdx(0);
  }, [phrasesList.length, phraseIdx]);

  useEffect(() => {
    if (paused || phrasesList.length <= 1) return;
    const timer = window.setInterval(() => {
      setPhraseIdx((i) => (i + 1) % phrasesList.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [paused, phrasesList.length]);

  const currentPhrase = phrasesList[phraseIdx] || phrasesList[0];
  const currentPhraseText = currentPhrase[`text${langSuffix}`] || currentPhrase.textEn;

  // Unified Hero Composer tab state
  const [composerMode, setComposerMode] = useState<'NOTE' | 'MONEY' | 'ALARM'>('NOTE');
  const [moneyDir, setMoneyDir] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [moneyAmt, setMoneyAmt] = useState('');
  const [moneyTitle, setMoneyTitle] = useState('');
  const [alarmTitle, setAlarmTitle] = useState('');
  const [alarmWhen, setAlarmWhen] = useState('');

  const quickMoneyMutation = useMutation({
    mutationFn: async () => {
      await api.post('/finance/transactions', {
        direction: moneyDir,
        amount: moneyAmt,
        title: moneyTitle.trim(),
        paymentMode: 'UPI',
      });
    },
    onSuccess: () => {
      setMoneyAmt('');
      setMoneyTitle('');
      onQuickTxSaved(t('quickNote.savedSuccess'));
    },
  });

  const quickAlarmMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/reminders', {
        title: alarmTitle.trim(),
        category: 'GENERAL',
        priority: 'HIGH',
        scheduledAt: alarmWhen ? new Date(alarmWhen).toISOString() : new Date(Date.now() + 30 * 60_000).toISOString(),
        soundEnabled: true,
      });
    },
    onSuccess: () => {
      setAlarmTitle('');
      setAlarmWhen('');
      onQuickTxSaved(t('quickNote.savedSuccess'));
    },
  });

  // Live 1-tap water counter linked to real MySQL wellness log
  const { data: wellnessData } = useQuery({
    queryKey: ['wellness-today-mini', todayDate],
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
    staleTime: 30_000,
  });

  const todayLog = wellnessData?.todayLog ?? null;
  const waterCount = todayLog?.waterGlasses ?? 0;

  const waterMutation = useMutation({
    mutationFn: async (nextGlasses: number) => {
      await api.put('/wellness/daily', {
        logDate: todayDate,
        waterGlasses: Math.max(0, nextGlasses),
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
      qc.invalidateQueries({ queryKey: ['wellness-today-mini'] });
      qc.invalidateQueries({ queryKey: ['wellness'] });
    },
  });

  // Built-in Pomodoro Focus Timer utility
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);

  useEffect(() => {
    if (!focusRunning) return;
    const tmr = window.setInterval(() => {
      setFocusSeconds((prev) => {
        if (prev <= 1) {
          setFocusRunning(false);
          playNotificationChime();
          return 25 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tmr);
  }, [focusRunning]);

  const mins = String(Math.floor(focusSeconds / 60)).padStart(2, '0');
  const secs = String(focusSeconds % 60).padStart(2, '0');

  // Ring math for Day Readiness
  const radius = 34;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (circ * Math.min(100, Math.max(0, readinessPct))) / 100;

  const highlights: FeatureHighlightItem[] = (settings?.featureHighlights || []).filter((h) => h.isActive);
  const quickChips = settings?.dashboardQuickChips || [];

  return (
    <div className="space-y-5">
      {/* Modern Hero Welcome Banner + Unified Quick-Add Studio */}
      <section
        className="relative overflow-hidden rounded-2xl p-4 text-white shadow-xl sm:rounded-3xl sm:p-7"
        style={{
          background:
            'linear-gradient(125deg, var(--brand-primary, #4f46e5) 0%, #3730a3 52%, var(--brand-secondary, #0d9488) 100%)',
        }}
      >
        <div className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-teal-300/15 blur-2xl" />

        <div className="relative z-10 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          {/* Left: Personalized Greeting + Readiness Ring */}
          <div className="space-y-3 lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-bold backdrop-blur-sm">
                <Compass className="h-3.5 w-3.5" /> {eyebrow}
              </span>
              <span className="rounded-full bg-black/20 px-3 py-1 text-[11px] font-semibold">
                {todayDate} • {timezone}
              </span>
            </div>

            <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
              {t('dashboard.greeting')}, {firstName}!
            </h1>
            <p className="text-sm font-bold text-indigo-100">{heroTitle}</p>
            <p className="max-w-xl text-xs leading-relaxed text-white/85 sm:text-sm">{heroSub}</p>

            {/* Readiness Ring + Live Mini Utilities */}
            <div className="grid grid-cols-1 gap-2.5 pt-1 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
              <Link
                to="/routines"
                title={
                  langSuffix === 'Bn'
                    ? 'আজকের রুটিন ও টাস্ক দেখতে ক্লিক করুন'
                    : langSuffix === 'Hi'
                    ? 'आज के रूटीन व टास्क देखने के लिए क्लिक करें'
                    : 'Tap to open today’s routines & tasks'
                }
                className="flex items-center gap-3 rounded-2xl bg-white/15 px-3.5 py-2 backdrop-blur-sm transition hover:bg-white/25"
              >
                <div className="relative flex h-16 w-16 items-center justify-center">
                  <svg className="h-16 w-16 -rotate-90" viewBox="0 0 80 80">
                    <circle cx="40" cy="40" r={radius} stroke="rgba(255,255,255,0.22)" strokeWidth="7" fill="none" />
                    <circle
                      cx="40"
                      cy="40"
                      r={radius}
                      stroke="#5eead4"
                      strokeWidth="7"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray={circ}
                      strokeDashoffset={offset}
                    />
                  </svg>
                  <span className="absolute text-sm font-extrabold">{readinessPct}%</span>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-teal-100">
                    {langSuffix === 'Bn' ? 'আজকের অগ্রগতি' : langSuffix === 'Hi' ? 'आज की प्रगति' : 'Day Progress'}
                  </p>
                  <p className="text-xs font-semibold text-white">{completedSummary}</p>
                </div>
              </Link>

              {/* 1-Tap Water Tracker */}
              <div className="flex items-center gap-3 rounded-2xl bg-white/15 px-3 py-2.5 backdrop-blur-sm">
                <Droplets className="h-5 w-5 text-sky-200" />
                <div>
                  <p className="text-[10px] font-bold uppercase text-sky-100">Water</p>
                  <p className="text-sm font-extrabold">{waterCount} / 8</p>
                </div>
                <button
                  type="button"
                  disabled={waterMutation.isPending}
                  onClick={() => waterMutation.mutate(waterCount + 1)}
                  className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white text-indigo-700 shadow transition hover:scale-105"
                  aria-label="Add one glass of water"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Focus Timer Pill (25-min deep work countdown) */}
              <div
                title={
                  langSuffix === 'Bn'
                    ? '২৫ মিনিটের মনোযোগ দিয়ে কাজ করার কাউন্টডাউন টাইমার (Play চাপলে শুরু হবে)'
                    : langSuffix === 'Hi'
                    ? '25 मिनट का डीप-वर्क काउंटडाउन टाइमर (शुरू करने के लिए Play दबाएँ)'
                    : '25-minute deep work countdown timer — press Play to start focusing'
                }
                className="flex items-center gap-2.5 rounded-2xl bg-white/15 px-3 py-2.5 backdrop-blur-sm"
              >
                <Timer className="h-5 w-5 text-amber-200" />
                <div>
                  <p className="text-[10px] font-bold uppercase text-amber-100">
                    {langSuffix === 'Bn' ? 'ফোকাস টাইমার' : langSuffix === 'Hi' ? 'फोकस टाइमर' : 'Focus Timer'}
                  </p>
                  <p className="font-mono text-sm font-extrabold">{mins}:{secs}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    unlockAlarmAudio();
                    setFocusRunning((r) => !r);
                  }}
                  className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white text-indigo-700 shadow"
                  aria-label={focusRunning ? 'Pause focus timer' : 'Start focus timer'}
                >
                  {focusRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFocusRunning(false);
                    setFocusSeconds(25 * 60);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/20 text-white hover:bg-white/30"
                  aria-label="Reset focus timer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Right: Unified Quick-Add Studio */}
          <div className="rounded-2xl border border-white/20 bg-white p-3.5 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-white sm:p-4 lg:col-span-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                <BookOpen className="h-3.5 w-3.5" /> {t('dashboard.notesFirstTitle')}
              </p>
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] font-bold dark:bg-slate-800">
                {(
                  [
                    { id: 'NOTE', label: 'Note + Alarm' },
                    { id: 'MONEY', label: '₹ Entry' },
                    { id: 'ALARM', label: 'Quick Alarm' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setComposerMode(tab.id)}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      composerMode === tab.id
                        ? 'bg-white text-indigo-700 shadow-sm dark:bg-indigo-600 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {composerMode === 'NOTE' && (
              <form onSubmit={onSubmitQuickNote} className="space-y-2.5">
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(e) => onChangeQuickTitle(e.target.value)}
                  placeholder={t('quickNote.noteTitlePlaceholder')}
                  className="ui-input h-10 text-xs"
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="datetime-local"
                    value={quickAlarmAt}
                    onChange={(e) => onChangeQuickAlarmAt(e.target.value)}
                    aria-label={t('quickNote.alarmTimeLabel')}
                    className="ui-input h-10 flex-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!quickTitle.trim() || quickPending}
                    className="ui-btn-primary h-10 shrink-0 whitespace-nowrap px-4 text-xs"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    {t('common.save')}
                  </button>
                </div>
              </form>
            )}

            {composerMode === 'MONEY' && !financeEnabled && (
              <div className="flex flex-col items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 sm:flex-row sm:items-center">
                <div className="flex items-center gap-2 font-bold">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>
                    {langSuffix === 'Bn'
                      ? 'ফিন্যান্সিয়াল ওয়ালেট ফ্রি প্ল্যানে লক করা আছে।'
                      : langSuffix === 'Hi'
                      ? 'फाइनेंशियल वॉलेट फ्री प्लान में लॉक है।'
                      : 'Financial Wallet is locked on the Free plan.'}
                  </span>
                </div>
                <Link to="/settings" className="ui-btn-primary h-8 shrink-0 px-3 text-[11px]">
                  {langSuffix === 'Bn' ? 'আনলক / প্ল্যান দেখুন' : 'Unlock'}
                </Link>
              </div>
            )}

            {composerMode === 'MONEY' && financeEnabled && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!moneyAmt || !moneyTitle.trim() || quickMoneyMutation.isPending) return;
                  quickMoneyMutation.mutate();
                }}
                className="space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMoneyDir('EXPENSE')}
                    className={`rounded-xl py-1.5 text-xs font-bold ${
                      moneyDir === 'EXPENSE' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    Expense (−)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoneyDir('INCOME')}
                    className={`rounded-xl py-1.5 text-xs font-bold ${
                      moneyDir === 'INCOME' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    Income (+)
                  </button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="number"
                    step="0.01"
                    value={moneyAmt}
                    onChange={(e) => setMoneyAmt(e.target.value)}
                    placeholder="Amount ₹"
                    className="ui-input h-10 text-xs sm:w-32"
                  />
                  <input
                    type="text"
                    value={moneyTitle}
                    onChange={(e) => setMoneyTitle(e.target.value)}
                    placeholder="Item or reason..."
                    className="ui-input h-10 flex-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!moneyAmt || !moneyTitle.trim() || quickMoneyMutation.isPending}
                    className="ui-btn-primary h-10 shrink-0 whitespace-nowrap px-4 text-xs"
                  >
                    {t('common.save')}
                  </button>
                </div>
              </form>
            )}

            {composerMode === 'ALARM' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!alarmTitle.trim() || quickAlarmMutation.isPending) return;
                  quickAlarmMutation.mutate();
                }}
                className="space-y-2.5"
              >
                <input
                  type="text"
                  value={alarmTitle}
                  onChange={(e) => setAlarmTitle(e.target.value)}
                  placeholder="Alarm title (default: +30 mins if time blank)..."
                  className="ui-input h-10 text-xs"
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="datetime-local"
                    value={alarmWhen}
                    onChange={(e) => setAlarmWhen(e.target.value)}
                    className="ui-input h-10 flex-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!alarmTitle.trim() || quickAlarmMutation.isPending}
                    className="ui-btn-primary h-10 shrink-0 whitespace-nowrap px-4 text-xs"
                  >
                    <BellRing className="h-3.5 w-3.5" /> Set Alarm
                  </button>
                </div>
              </form>
            )}

            {quickChips.length > 0 && composerMode === 'NOTE' && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {quickChips.slice(0, 3).map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => onChangeQuickTitle(chip)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700 transition hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {quickNotice && (
              <p className="mt-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">{quickNotice}</p>
            )}
          </div>
        </div>
      </section>

      {/* Admin-Editable Daily Phrases Spotlight Carousel */}
      <section
        className="app-card relative overflow-hidden p-4 sm:p-5"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white shadow"
              style={{ background: 'linear-gradient(135deg, var(--brand-primary, #4f46e5), var(--brand-secondary, #0d9488))' }}
            >
              <Quote className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  {phrasesTitle}
                </span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  {currentPhrase.tag}
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  — {currentPhrase.author}
                </span>
              </div>
              <p className="mt-1 text-sm font-bold leading-snug text-slate-900 dark:text-white sm:text-base">
                "{currentPhraseText}"
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(currentPhraseText);
                setCopiedId(currentPhrase.id);
                setTimeout(() => setCopiedId(null), 1800);
              }}
              className="ui-btn-secondary h-8 px-2.5 text-[11px]"
            >
              <Copy className="h-3.5 w-3.5" /> {copiedId === currentPhrase.id ? 'Copied!' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => onQuickSavePhrase(currentPhraseText, currentPhrase.tag)}
              className="ui-btn-secondary h-8 px-2.5 text-[11px]"
            >
              <BookOpen className="h-3.5 w-3.5" /> Save Note
            </button>
            {phrasesList.length > 1 && (
              <div className="flex items-center gap-1 pl-1">
                <button
                  type="button"
                  onClick={() => setPhraseIdx((i) => (i - 1 + phrasesList.length) % phrasesList.length)}
                  className="ui-btn-secondary h-8 w-8 p-0"
                  aria-label="Previous phrase"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPhraseIdx((i) => (i + 1) % phrasesList.length)}
                  className="ui-btn-secondary h-8 w-8 p-0"
                  aria-label="Next phrase"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
        {phrasesList.length > 1 && (
          <div className="mt-3 flex items-center gap-1.5">
            {phrasesList.map((p, i) => (
              <button
                key={p.id}
                type="button"
                aria-label={`Phrase ${i + 1}`}
                onClick={() => setPhraseIdx(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === phraseIdx ? 'w-6 bg-indigo-600 dark:bg-indigo-400' : 'w-2 bg-slate-300 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
        )}
      </section>

      {/* Everything Within One Tap — Modern Bento Quick-Access Hub */}
      {highlights.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              {quickHubTitle}
            </h2>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {highlights.length} life tools ready
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 md:grid-cols-4">
            {highlights.map((item) => {
              const Icon = ICON_BY_PATH[item.to] || Compass;
              const title = item[`title${langSuffix}`] || item.titleEn;
              const desc = item[`desc${langSuffix}`] || item.descEn;
              const itemLocked = item.to === '/finance' && !financeEnabled;
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className="app-card group flex flex-col justify-between p-3.5 transition hover:-translate-y-0.5 hover:border-indigo-400 dark:hover:border-indigo-500"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm"
                        style={{
                          background: 'linear-gradient(135deg, var(--brand-primary, #4f46e5), var(--brand-secondary, #0d9488))',
                        }}
                      >
                        {itemLocked ? <Lock className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          itemLocked
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {itemLocked ? 'Locked' : item.badge}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-sm font-extrabold text-slate-900 dark:text-white">{title}</h3>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">{desc}</p>
                  </div>
                  <div className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 transition group-hover:translate-x-0.5 dark:text-indigo-400">
                    Open <ArrowRight className="h-3 w-3" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
