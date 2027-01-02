import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BatteryCharging,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  Compass,
  CreditCard,
  Download,
  Footprints,
  HandCoins,
  HeartHandshake,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareText,
  Moon,
  Pill,
  Search,
  Settings,
  Smartphone,
  Sun,
  Trash2,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { DEFAULT_ENABLED_MODULES } from '../types';
import { useAuth } from '../app/AuthContext';
import { useSiteConfig } from '../app/SiteConfigContext';
import { useTheme } from '../app/ThemeContext';
import { api } from '../services/api';
import { formatDateTime } from '../utils/format';
import { playNotificationChime, unlockAlarmAudio } from '../hooks/useVoice';
import { LiveReminderMonitor } from '../components/reminders/LiveReminderMonitor';
import { CommandPalette } from '../components/ui/CommandPalette';
import { BrandLogo } from '../components/ui/BrandLogo';
import { QuickVoicePaFab } from '../components/companion/QuickVoicePaFab';
import { QuickSideDock } from '../components/companion/QuickSideDock';
import { ANDROID_APK_URL, ANDROID_APK_VERSION, InstallAppPrompt } from '../components/ui/InstallAppPrompt';
import { AppUpdateBanner } from '../components/ui/AppUpdateBanner';
import { MobileSetupModal, shouldAutoShowMobileSetup } from '../components/mobile/MobileAccessPanel';
import { useMobileCapabilities } from '../hooks/useMobileCapabilities';
import { isNativeApp } from '../utils/nativeBridge';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { settings, announcements } = useSiteConfig();
  const { resolvedTheme, toggleTheme } = useTheme();
  const caps = useMobileCapabilities();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileSetupOpen, setMobileSetupOpen] = useState(() => shouldAutoShowMobileSetup());
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'unread' | 'all'>('unread');
  const [commandOpen, setCommandOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const handleLanguageChange = async (code: string) => {
    localStorage.setItem('digidoost_locale', code);
    await i18n.changeLanguage(code);
    try {
      await api.patch('/users/preferences', { locale: code });
      queryClient.invalidateQueries({ queryKey: ['pa-briefing'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    } catch {
      // ignore if offline
    }
  };

  const handleThemeToggle = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('digidoost_theme', next);
    toggleTheme();
    void api.patch('/users/preferences', { theme: next }).catch(() => undefined);
  };

  const handleEnableNotifications = async () => {
    unlockAlarmAudio();
    playNotificationChime();
    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission();
      setNotifPerm(p);
    }
  };

  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await api.get('/notifications');
      return res.data.data as {
        items: Array<{ id: string; title: string; body: string; isRead: boolean; createdAt: string }>;
        unreadCount: number;
      };
    },
    refetchInterval: 30_000,
  });

  const handleQuickAsk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickQuery.trim()) return;
    navigate(`/notes?q=${encodeURIComponent(quickQuery.trim())}`);
    setQuickQuery('');
  };

  const markAllRead = async () => {
    await api.post('/notifications/read-all');
    queryClient.setQueryData(['notifications'], (old: { items?: Array<{ id: string; isRead: boolean }>; unreadCount?: number } | undefined) => ({
      items: (old?.items || []).map((n) => ({ ...n, isRead: true })),
      unreadCount: 0,
    }));
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const markOneRead = async (id: string) => {
    await api.post(`/notifications/${id}/read`);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const deleteOneNotif = async (id: string) => {
    await api.delete(`/notifications/${id}`);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const clearAllNotifs = async () => {
    await api.delete('/notifications/clear?scope=all');
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const modules = { ...DEFAULT_ENABLED_MODULES, ...(user?.preferences?.enabledModules || {}) };
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const ent = user?.entitlements;

  const iconByRoute: Record<string, React.ComponentType<{ className?: string }>> = {
    '/dashboard': LayoutDashboard,
    '/notes': BookOpen,
    '/diary': BookOpen,
    '/reminders': Clock,
    '/calendar': CalendarDays,
    '/tasks': CheckSquare,
    '/family-care': HeartHandshake,
    '/circle': Users,
    '/mobile-hub': Smartphone,
    '/wellness': Footprints,
    '/medicines': Pill,
    '/routines': Activity,
    '/finance': CreditCard,
    '/debts': HandCoins,
    '/settings': Settings,
    '/chat': MessageSquareText,
  };

  const fallbackNav = [
    { id: 'dashboard', to: '/dashboard', group: 'companion', labelEn: t('nav.dashboard'), labelBn: t('nav.dashboard'), labelHi: t('nav.dashboard'), visible: true, pinMobile: true, sortOrder: 1 },
    { id: 'notes', to: '/notes', group: 'companion', labelEn: t('nav.notes'), labelBn: t('nav.notes'), labelHi: t('nav.notes'), visible: true, pinMobile: false, sortOrder: 2 },
    { id: 'reminders', to: '/reminders', group: 'companion', labelEn: t('nav.reminders'), labelBn: t('nav.reminders'), labelHi: t('nav.reminders'), visible: true, pinMobile: false, sortOrder: 3 },
    { id: 'calendar', to: '/calendar', group: 'companion', labelEn: t('nav.calendar'), labelBn: t('nav.calendar'), labelHi: t('nav.calendar'), visible: true, pinMobile: false, sortOrder: 4 },
    { id: 'tasks', to: '/tasks', group: 'companion', labelEn: t('nav.tasks'), labelBn: t('nav.tasks'), labelHi: t('nav.tasks'), visible: true, pinMobile: false, sortOrder: 5 },
    { id: 'family-care', to: '/family-care', group: 'family', labelEn: t('nav.familyCare'), labelBn: t('nav.familyCare'), labelHi: t('nav.familyCare'), visible: modules.familyCare, pinMobile: true, requiredFeature: 'familyCare', sortOrder: 6 },
    { id: 'circle', to: '/circle', group: 'circle', labelEn: t('nav.circle'), labelBn: t('nav.circle'), labelHi: t('nav.circle'), visible: modules.circleCrm, pinMobile: true, requiredFeature: 'circleCrm', sortOrder: 7 },
    { id: 'mobile-hub', to: '/mobile-hub', group: 'circle', labelEn: t('nav.mobile'), labelBn: t('nav.mobile'), labelHi: t('nav.mobile'), visible: modules.circleCrm, pinMobile: false, sortOrder: 8 },
    { id: 'wellness', to: '/wellness', group: 'wellness', labelEn: t('nav.wellness'), labelBn: t('nav.wellness'), labelHi: t('nav.wellness'), visible: modules.wellness, pinMobile: true, requiredFeature: 'wellness', sortOrder: 9 },
    { id: 'medicines', to: '/medicines', group: 'wellness', labelEn: t('nav.medicines'), labelBn: t('nav.medicines'), labelHi: t('nav.medicines'), visible: modules.wellness, pinMobile: false, sortOrder: 10 },
    { id: 'routines', to: '/routines', group: 'wellness', labelEn: t('nav.routines'), labelBn: t('nav.routines'), labelHi: t('nav.routines'), visible: modules.wellness, pinMobile: false, sortOrder: 11 },
    { id: 'finance', to: '/finance', group: 'money', labelEn: t('nav.finance'), labelBn: t('nav.finance'), labelHi: t('nav.finance'), visible: modules.finance, pinMobile: false, requiredFeature: 'finance', sortOrder: 12 },
    { id: 'debts', to: '/debts', group: 'money', labelEn: t('nav.debts'), labelBn: t('nav.debts'), labelHi: t('nav.debts'), visible: modules.finance, pinMobile: false, requiredFeature: 'finance', sortOrder: 13 },
    { id: 'settings', to: '/settings', group: 'system', labelEn: t('nav.settings'), labelBn: t('nav.settings'), labelHi: t('nav.settings'), visible: true, pinMobile: false, sortOrder: 14 },
    { id: 'chat', to: '/chat', group: 'system', labelEn: t('nav.chat'), labelBn: t('nav.chat'), labelHi: t('nav.chat'), visible: true, pinMobile: false, requiredFeature: 'aiChat', sortOrder: 15 },
  ];

  const rawNavList = settings?.navConfig && settings.navConfig.length > 0 ? [...settings.navConfig] : [...fallbackNav];
  if (!rawNavList.some((n) => n.to === '/diary')) {
    rawNavList.push({
      id: 'diary',
      to: '/diary',
      group: 'companion',
      labelEn: 'Digital Diary',
      labelBn: 'ডিজিটাল ডায়েরি',
      labelHi: 'डिजिटल डायरी',
      visible: true,
      pinMobile: false,
      sortOrder: 2.5,
    });
  }

  const sourceNav = rawNavList
    .slice()
    .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99))
    .filter((item) => {
      if (!item.visible) return false;
      if (item.to === '/family-care' && !modules.familyCare) return false;
      if ((item.to === '/circle' || item.to === '/mobile-hub') && !modules.circleCrm) return false;
      if ((item.to === '/wellness' || item.to === '/medicines' || item.to === '/routines') && !modules.wellness) return false;
      if ((item.to === '/finance' || item.to === '/debts') && !modules.finance) return false;
      return true;
    })
    .map((item) => {
      const fallbackCircle =
        item.to === '/circle' && (!item.labelEn || /circle/i.test(item.labelEn))
          ? t('navGroups.circle')
          : null;
      return {
        ...item,
        label:
          fallbackCircle ||
          (lang === 'bn' ? item.labelBn || item.labelEn : lang === 'hi' ? item.labelHi || item.labelEn : item.labelEn),
        icon: iconByRoute[item.to] || LayoutDashboard,
        isLocked: Boolean(item.requiredFeature && ent?.features && ent.features[item.requiredFeature] === false),
      };
    });

  const groupOrder: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
  }> = [
    { id: 'companion', label: t('navGroups.companion'), icon: Compass, tone: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' },
    { id: 'family', label: t('navGroups.family'), icon: HeartHandshake, tone: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
    { id: 'circle', label: t('navGroups.circle'), icon: Users, tone: 'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300' },
    { id: 'wellness', label: t('navGroups.wellness'), icon: Activity, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
    { id: 'money', label: t('navGroups.money'), icon: Wallet, tone: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
    { id: 'system', label: t('navGroups.system'), icon: Settings, tone: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  ];

  const navGroups = groupOrder
    .map((g) => ({
      id: g.id,
      label: g.label,
      icon: g.icon,
      tone: g.tone,
      items: sourceNav.filter((item) => item.group === g.id),
    }))
    .filter((g) => g.items.length > 0);

  const mobileBottomItems = sourceNav
    .filter((n) => n.pinMobile)
    .slice(0, 4);

  const visibleAnnouncements = announcements.filter((a) => {
    if (a.targetAudience === 'ALL') return true;
    if (a.targetAudience === 'TRIAL') return Boolean(!ent?.isPaid && !ent?.isExpired);
    if (a.targetAudience === 'PAID') return Boolean(ent?.isPaid && !ent?.isExpired);
    if (a.targetAudience === 'EXPIRED') return Boolean(ent?.isExpired);
    return true;
  });

  const brandName = settings?.appName || t('app.name');
  const brandTagline = settings?.tagline || t('app.tagline');

  const personaName = user?.aiPersonas?.[0]?.name || 'Digidoost';
  const displayName = user?.profile?.displayName || user?.email || 'User';
  const initials = displayName
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const renderSidebar = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="mb-4 flex flex-col items-center gap-2 border-b border-slate-200/80 px-2 pb-4 pt-1 dark:border-slate-800">
          <Link to="/dashboard" className="flex flex-col items-center gap-1.5 transition hover:opacity-95">
            <BrandLogo variant="full" alt={brandName} className="h-24 w-auto max-w-[172px]" />
            <span className="text-center text-xs font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              {brandTagline}
            </span>
          </Link>
          <Link
            to="/settings"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
            title={lang === 'bn' ? 'সঙ্গীর নাম পরিবর্তন করুন' : 'Rename your personal companion'}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>{personaName}</span>
          </Link>
        </div>

        <nav className="space-y-2">
          {navGroups.map((group) => {
            const isExpanded = openGroup === group.id;
            const hasActiveRoute = group.items.some((item) => location.pathname === item.to);
            const GroupIcon = group.icon;
            return (
              <div
                key={group.id}
                className={`overflow-hidden rounded-xl border transition ${
                  isExpanded
                    ? 'border-indigo-300/80 bg-indigo-50/40 dark:border-indigo-700/70 dark:bg-indigo-950/25'
                    : 'border-slate-200/80 bg-white/60 dark:border-slate-800 dark:bg-slate-900/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenGroup((prev) => (prev === group.id ? null : group.id))}
                  aria-expanded={isExpanded}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition hover:bg-slate-100/70 dark:hover:bg-slate-800/60"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                        hasActiveRoute || isExpanded
                          ? 'bg-gradient-to-br from-indigo-600 to-teal-600 text-white shadow-sm'
                          : group.tone
                      }`}
                    >
                      <GroupIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-extrabold leading-snug tracking-wide text-slate-800 dark:text-slate-100">
                      {group.label}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 dark:text-slate-400 ${
                      isExpanded ? 'rotate-180 text-indigo-600 dark:text-indigo-400' : ''
                    }`}
                  />
                </button>

                {isExpanded && (
                  <div className="space-y-1 border-t border-slate-200/70 px-2 py-2 dark:border-slate-800">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          className={({ isActive }) =>
                            `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition ${
                              isActive
                                ? 'bg-gradient-to-r from-indigo-600 to-teal-600 text-white shadow-sm'
                                : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                            }`
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="flex-1 truncate">{item.label}</span>
                          {item.isLocked && <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" />}
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="mt-5 space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-700">
        {!caps.isStandalone && <InstallAppPrompt variant="button" />}

        {!isNativeApp() && (
          <a
            href={ANDROID_APK_URL}
            download="Digidoost.apk"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/70 bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>
              {lang === 'bn'
                ? `অ্যান্ড্রয়েড অ্যাপ (${ANDROID_APK_VERSION})`
                : lang === 'hi'
                ? `एंड्रॉइड ऐप (${ANDROID_APK_VERSION})`
                : `Download Android App (${ANDROID_APK_VERSION})`}
            </span>
          </a>
        )}

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setMobileSetupOpen(true);
          }}
          className="ui-btn-secondary w-full py-2 text-xs lg:hidden"
        >
          <Smartphone className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          {lang === 'bn' ? 'ফোন অ্যাক্সেস ও রিংটোন' : lang === 'hi' ? 'फोन एक्सेस और रिंगटोन' : 'Phone Access & Ringtone'}
        </button>

        <div className="app-subcard flex items-center justify-between px-3 py-2">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {resolvedTheme === 'dark' ? t('common.darkMode') : t('common.lightMode')}
          </span>
          <button
            type="button"
            onClick={handleThemeToggle}
            aria-label="Toggle dark or light mode"
            className="flex h-8 w-14 items-center rounded-full bg-slate-300 p-1 transition dark:bg-indigo-600"
          >
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full bg-white shadow transition-transform ${
                resolvedTheme === 'dark' ? 'translate-x-6' : 'translate-x-0'
              }`}
            >
              {resolvedTheme === 'dark' ? <Moon className="h-3.5 w-3.5 text-indigo-600" /> : <Sun className="h-3.5 w-3.5 text-amber-500" />}
            </span>
          </button>
        </div>

        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-teal-600 text-xs font-bold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{displayName}</p>
              <p className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                {user?.preferences?.timezone || 'Asia/Kolkata'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            title={t('common.signOut')}
            aria-label={t('common.signOut')}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="app-backdrop flex min-h-screen w-full overflow-x-clip">
      <aside className="app-rail sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r lg:block">
        {renderSidebar()}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <aside className="app-rail relative z-10 h-full w-[304px] max-w-[88vw] overflow-y-auto border-r">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
              className="ui-btn-secondary absolute right-3 top-4 h-8 w-8 p-0"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebar()}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-6">
        <header className="app-rail pt-safe sticky top-0 z-30 border-b px-3 py-2.5 sm:px-6 sm:py-3">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setOpenGroup(null);
                  setMobileMenuOpen(true);
                }}
                aria-label="Open menu"
                className="ui-btn-secondary h-9 w-9 shrink-0 p-0 sm:h-10 sm:w-10"
              >
                <Menu className="h-5 w-5" />
              </button>
              <Link to="/dashboard" className="flex min-w-0 items-center gap-2">
                <BrandLogo variant="icon" alt={brandName} className="h-8 w-8 shrink-0" />
                <div className="min-w-0 leading-tight">
                  <span className="block max-w-[130px] truncate text-sm font-extrabold text-slate-900 dark:text-white sm:max-w-[200px] sm:text-base">{brandName}</span>
                  <span className="hidden text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 sm:block">{brandTagline}</span>
                </div>
              </Link>
            </div>

            <form onSubmit={handleQuickAsk} className="hidden max-w-md flex-1 sm:flex">
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder={t('common.search')}
                  className="ui-input h-10 pl-10 pr-20"
                />
                <button
                  type="submit"
                  className="ui-btn-primary absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1 text-xs"
                >
                  {t('common.ask')}
                </button>
              </div>
            </form>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              {caps.batteryInfo && (
                <span className="app-subcard hidden items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 xl:inline-flex">
                  <BatteryCharging className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  {caps.batteryInfo.pct}%
                </span>
              )}

              <span
                className={`hidden items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold sm:inline-flex ${
                  caps.isOnline
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                }`}
              >
                {caps.isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {caps.isOnline ? t('common.online') : t('common.offline')}
              </span>

              <div className="inline-flex shrink-0 items-center rounded-xl border border-slate-300 bg-white p-0.5 text-[10px] font-bold dark:border-slate-700 dark:bg-slate-900 sm:text-[11px]">
                {[
                  { code: 'en', label: 'EN' },
                  { code: 'bn', label: 'BN' },
                  { code: 'hi', label: 'HI' },
                ].map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => void handleLanguageChange(l.code)}
                    className={`rounded-lg px-1.5 py-1 transition sm:px-2 ${
                      i18n.language.startsWith(l.code)
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>

              <button type="button" onClick={() => setCommandOpen(true)} className="ui-btn-secondary hidden h-10 px-3 text-xs xl:inline-flex">
                <span>{t('common.quickAsk')}</span>
                <kbd className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-bold dark:border-slate-600">Ctrl+K</kbd>
              </button>

              {!caps.isStandalone && <InstallAppPrompt variant="chip" />}

              <button type="button" onClick={handleThemeToggle} aria-label="Toggle theme" className="ui-btn-secondary h-9 w-9 shrink-0 p-0 sm:h-10 sm:w-10">
                {resolvedTheme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
              </button>

              <div className="relative shrink-0">
                <button type="button" onClick={() => setNotifOpen((v) => !v)} aria-label="Notifications" className="ui-btn-secondary relative h-9 w-9 p-0 sm:h-10 sm:w-10">
                  <Bell className="h-4 w-4" />
                  {(notifData?.unreadCount ?? 0) > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {notifData!.unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="app-card absolute right-0 z-50 mt-2 w-80 max-w-[92vw] p-3.5 shadow-2xl">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">{t('common.notifications')}</h4>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => void markAllRead()} className="text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                          {t('common.markAllRead')}
                        </button>
                        {(notifData?.items?.length ?? 0) > 0 && (
                          <button type="button" onClick={() => void clearAllNotifs()} className="text-[11px] font-bold text-rose-600 hover:underline dark:text-rose-400">
                            Clear All
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mb-2.5 flex gap-1 rounded-xl bg-slate-100 p-0.5 text-[11px] font-bold dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setNotifFilter('unread')}
                        className={`flex-1 rounded-lg py-1 transition ${
                          notifFilter === 'unread' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Unread ({notifData?.unreadCount ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifFilter('all')}
                        className={`flex-1 rounded-lg py-1 transition ${
                          notifFilter === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        All ({notifData?.items?.length ?? 0})
                      </button>
                    </div>
                    {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={handleEnableNotifications}
                        className="mb-2.5 w-full rounded-xl bg-indigo-100 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-200 dark:bg-indigo-950 dark:text-indigo-200"
                      >
                        🔔 {t('common.enableAlarmNotif')}
                      </button>
                    )}
                    <div className="max-h-72 space-y-2 overflow-y-auto">
                      {(() => {
                        const list = (notifData?.items || []).filter((n) => (notifFilter === 'unread' ? !n.isRead : true));
                        if (list.length === 0) {
                          return <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('common.noNotifications')}</p>;
                        }
                        return list.slice(0, 12).map((n) => (
                          <div key={n.id} className={`app-subcard p-2.5 text-xs ${n.isRead ? 'opacity-70' : ''}`}>
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-bold text-slate-900 dark:text-white">{n.title}</p>
                              <div className="flex shrink-0 items-center gap-1">
                                {!n.isRead && (
                                  <button
                                    type="button"
                                    onClick={() => void markOneRead(n.id)}
                                    title="Mark as read"
                                    aria-label="Mark as read"
                                    className="rounded-lg bg-emerald-100 p-1 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-300"
                                  >
                                    <Check className="h-3 w-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void deleteOneNotif(n.id)}
                                  title="Delete notification"
                                  aria-label="Delete notification"
                                  className="rounded-lg bg-rose-100 p-1 text-rose-700 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-300"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                            <p className="mt-0.5 text-slate-600 dark:text-slate-300">{n.body}</p>
                            <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                              {formatDateTime(n.createdAt, user?.preferences?.timezone)}
                            </p>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}
              </div>

              <Link to="/notes" className="ui-btn-primary hidden h-10 px-3.5 text-xs sm:inline-flex">
                <BookOpen className="h-4 w-4" />
                <span>{t('mobileNav.notes')}</span>
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 overflow-x-clip px-3.5 py-4 sm:p-6 lg:pr-16">
          <AppUpdateBanner />
          {!caps.isStandalone && (
            <InstallAppPrompt variant="banner" sessionDismissKey="dd_install_dismissed" />
          )}
          {ent?.isReadOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-900 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200">
              <span>Your subscription expired past the grace period. Your workspace is currently read-only — renew your plan to add or edit records.</span>
              <Link to="/settings" className="ui-btn-primary py-1.5 text-xs">Renew Plan</Link>
            </div>
          )}
          {!ent?.isReadOnly && ent?.inGracePeriod && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
              <span>Grace period active! Your plan has expired — renew soon to avoid read-only mode.</span>
              <Link to="/settings" className="ui-btn-primary py-1.5 text-xs">Upgrade Now</Link>
            </div>
          )}
          {visibleAnnouncements.map((a) => (
            <div
              key={a.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs ${
                a.variant === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                  : a.variant === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : a.variant === 'promo'
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200'
                  : 'border-slate-300 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 shrink-0" />
                <span><strong>{a.title}:</strong> {a.message}</span>
              </div>
              {a.ctaLabel && a.ctaUrl && (
                <Link to={a.ctaUrl} className="font-extrabold underline">{a.ctaLabel}</Link>
              )}
            </div>
          ))}
          <div key={location.pathname} className="dd-page-enter space-y-4">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Native-App Bottom Bar (Icons only — More drawer keeps full labels!) */}
      <nav className="app-rail pb-safe fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 rounded-t-2xl border-t px-2 py-1.5 shadow-[0_-10px_28px_-12px_rgba(15,23,42,0.22)] lg:hidden">
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              title={item.label}
              aria-label={item.label}
              className={({ isActive }) =>
                `flex h-12 touch-manipulation items-center justify-center rounded-xl transition ${
                  isActive
                    ? 'bg-indigo-600/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-300'
                }`
              }
            >
              <Icon className="h-6 w-6" />
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => {
            setOpenGroup(null);
            setMobileMenuOpen(true);
          }}
          title={t('mobileNav.more')}
          aria-label={t('mobileNav.more')}
          className="flex h-12 touch-manipulation items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-200/50 dark:text-slate-300 dark:hover:bg-slate-800/60"
        >
          <Menu className="h-6 w-6" />
        </button>
      </nav>

      <LiveReminderMonitor />
      <MobileSetupModal open={mobileSetupOpen} onClose={() => setMobileSetupOpen(false)} />
      {location.pathname !== '/chat' && <QuickSideDock />}
      {location.pathname !== '/chat' && <QuickVoicePaFab />}
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
}
