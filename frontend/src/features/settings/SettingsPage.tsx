import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bell, Bot, CheckCircle2, Clock, Copy, Crown, Download, FileText, KeyRound, Laptop, Plus, Shield, Smartphone, Tag, Trash2, Upload, User, Users } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useTheme } from '../../app/ThemeContext';
import { AppCard, Badge, Modal } from '../../components/ui/Primitives';
import { MobileAccessPanel } from '../../components/mobile/MobileAccessPanel';
import { formatCurrency, formatDateTime } from '../../utils/format';
import { openPrintableLifeSummary } from '../../utils/printSummary';
import { DEFAULT_ENABLED_MODULES, EnabledModulesConfig } from '../../types';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { user, refreshUser, logout } = useAuth();
  const { setTheme } = useTheme();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'profile' | 'plan' | 'ai' | 'notifications' | 'security'>('profile');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [partnerForm, setPartnerForm] = useState({ displayName: '', email: '', password: 'PartnerPass123!' });
  const [applyRefCode, setApplyRefCode] = useState('');
  const [payModalPlan, setPayModalPlan] = useState<{ code: string; name: string; priceInr: number } | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponPreview, setCouponPreview] = useState<{ valid: boolean; code?: string; originalAmount?: string; discountAmount?: string; finalAmount?: string; reason?: string } | null>(null);
  const [utrReference, setUtrReference] = useState('');
  const [proofAttachmentId, setProofAttachmentId] = useState<string | null>(null);
  const [proofName, setProofName] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  const [profileForm, setProfileForm] = useState({
    displayName: user?.profile?.displayName || '',
    phoneNumber: user?.profile?.phoneNumber || '',
    whatsappNumber: user?.profile?.whatsappNumber || '',
    timezone: user?.preferences?.timezone || 'Asia/Kolkata',
    currency: user?.preferences?.currency || 'INR',
    locale: user?.preferences?.locale || 'en',
    quietHoursEnabled: user?.preferences?.quietHoursEnabled ?? false,
    quietHoursStart: user?.preferences?.quietHoursStart || '22:30',
    quietHoursEnd: user?.preferences?.quietHoursEnd || '06:30',
  });
  const [enabledModules, setEnabledModules] = useState<EnabledModulesConfig>({
    ...DEFAULT_ENABLED_MODULES,
    ...(user?.preferences?.enabledModules || {}),
  });

  const activePersona = user?.aiPersonas?.[0];
  const [personaForm, setPersonaForm] = useState({
    name: activePersona?.name || 'Digidoost',
    style: activePersona?.style || 'FRIENDLY',
    avatarStyle: activePersona?.avatarStyle || 'orb-indigo',
    customInstructions: activePersona?.customInstructions || '',
  });

  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  const [deletePwd, setDeletePwd] = useState('');
  const [liveNow, setLiveNow] = useState(() => new Date());
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setLiveNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const fmtClock = (d: Date, tzStr: string) => {
    try {
      return d.toLocaleTimeString('en-IN', { timeZone: tzStr, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
    } catch {
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
    }
  };

  const fmtFutureMin = (mins: number, tzStr: string) => {
    const target = new Date(liveNow.getTime() + mins * 60_000);
    try {
      return target.toLocaleTimeString('en-IN', { timeZone: tzStr, hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return target.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    }
  };

  useEffect(() => {
    if (user) {
      setProfileForm({
        displayName: user.profile?.displayName || '',
        phoneNumber: user.profile?.phoneNumber || '',
        whatsappNumber: user.profile?.whatsappNumber || '',
        timezone: user.preferences?.timezone || 'Asia/Kolkata',
        currency: user.preferences?.currency || 'INR',
        locale: user.preferences?.locale || 'en',
        quietHoursEnabled: user.preferences?.quietHoursEnabled ?? false,
        quietHoursStart: user.preferences?.quietHoursStart || '22:30',
        quietHoursEnd: user.preferences?.quietHoursEnd || '06:30',
      });
      setEnabledModules({ ...DEFAULT_ENABLED_MODULES, ...(user.preferences?.enabledModules || {}) });
    }
  }, [user]);

  const { data: engineStatus } = useQuery({
    queryKey: ['ai-engine-status'],
    enabled: tab === 'ai',
    queryFn: async () =>
      (await api.get('/ai/engine-status')).data.data as {
        pythonEngine: { online: boolean };
        aiStatus?: {
          configured: boolean;
          defaultLabel?: string | null;
          defaultModel?: string | null;
          providers: Array<{ id: string; provider: string; label: string; modelName: string; isDefault: boolean }>;
        };
      },
  });

  const { data: channelsStatus } = useQuery({
    queryKey: ['channels-status'],
    enabled: tab === 'notifications',
    queryFn: async () => (await api.get('/notifications/channels-status')).data.data as { vapidPublicKey: string | null; channels: Record<string, { configured: boolean; destination?: string | null; provider?: string }> },
  });

  const { data: deliveries = [] } = useQuery({
    queryKey: ['notification-deliveries'],
    enabled: tab === 'notifications',
    queryFn: async () => (await api.get('/notifications/deliveries')).data.data.items as Array<{ id: string; channel: string; recipient: string; status: string; errorMessage?: string | null; createdAt: string }>,
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ['auth-sessions'],
    enabled: tab === 'security',
    queryFn: async () => (await api.get('/auth/sessions')).data.data.items as Array<{ id: string; deviceName?: string; ipAddress?: string; createdAt: string }>,
  });

  const { data: planData, refetch: refetchPlan } = useQuery({
    queryKey: ['user-plan-summary'],
    enabled: tab === 'plan',
    queryFn: async () =>
      (await api.get('/users/plan')).data.data as {
        subscription: {
          plan: string;
          planCode?: string;
          planName?: string;
          maxAlarmDates: number;
          priceInr: string;
          trialEndsAt: string;
          paidAt?: string | null;
          expiresAt?: string | null;
          isPaid: boolean;
          isTrialExpired: boolean;
          trialDaysLeft: number;
          inGracePeriod?: boolean;
          isReadOnly?: boolean;
        };
        referralCode: string;
        referredBy?: { email: string; referralCode: string; profile?: { displayName: string } } | null;
        commissionRatePct: number;
        summary: { totalPartners: number; paidPartners: number; earnedCommissionInr: string; forfeitedBaseInr: string };
        partners: Array<{ id: string; email: string; displayName: string; plan: string; isPaid: boolean; paidAt?: string | null }>;
        commissions: Array<{ id: string; downlineName: string; downlinePlan: string; planAmount: string; commissionAmount: string; status: string; reason: string; createdAt: string }>;
        payments?: Array<{ id: string; planCode: string; planName: string; originalAmount: string; couponCode?: string | null; discountAmount: string; finalAmount: string; utrReference: string; invoiceNumber?: string | null; status: string; reviewNote?: string | null; createdAt: string }>;
        sitePaymentInfo?: { upiId: string; upiPayeeName: string; qrNote?: string | null; allowDirectSelfUpgrade: boolean; razorpayConfigured: boolean };
        plans: Array<{ code: string; name: string; tagline?: string | null; priceInr: number; maxAlarmDates: number; maxFamilyProfiles?: number; durationLabel: string; isPopular?: boolean; isTrial?: boolean; highlights: string[] }>;
      },
  });

  const upgradePlanMutation = useMutation({
    mutationFn: async (planCode: string) => {
      const idemKey = `upgrade-${planCode}-${Date.now().toString(36).slice(0, -1)}`;
      await api.post('/users/plan/upgrade', { planCode }, { headers: { 'Idempotency-Key': idemKey } });
    },
    onSuccess: async () => {
      await refreshUser();
      await refetchPlan();
      setNotice('Plan upgraded cleanly!');
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const validateCoupon = async (planCode: string) => {
    setError(null);
    if (!couponCode.trim()) return;
    try {
      const res = await api.post('/public/coupons/validate', { code: couponCode.trim(), planCode });
      setCouponPreview(res.data.data);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  const uploadPaymentProof = async (file: File) => {
    setUploadingProof(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('entityType', 'PAYMENT_PROOF');
      const res = await api.post('/attachments', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setProofAttachmentId(res.data.data.attachment.id);
      setProofName(file.name);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setUploadingProof(false);
    }
  };

  const submitPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!payModalPlan) throw new Error('No plan selected');
      const utrClean = utrReference.trim();
      const idemKey = `pay-${payModalPlan.code}-${utrClean.replace(/[^a-zA-Z0-9]/g, '').slice(0, 40)}`;
      await api.post(
        '/users/plan/payment-request',
        {
          planCode: payModalPlan.code,
          couponCode: couponPreview?.valid ? couponPreview.code : null,
          paymentMethod: 'UPI',
          utrReference: utrClean,
          attachmentId: proofAttachmentId,
        },
        { headers: { 'Idempotency-Key': idemKey } }
      );
    },
    onSuccess: async () => {
      setPayModalPlan(null);
      setCouponCode('');
      setCouponPreview(null);
      setUtrReference('');
      setProofAttachmentId(null);
      setProofName(null);
      await refetchPlan();
      setNotice('Payment request submitted! Your plan activates as soon as the admin approves your UTR.');
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const addPartnerMutation = useMutation({
    mutationFn: async () => api.post('/users/plan/referrals', partnerForm),
    onSuccess: async () => {
      setPartnerForm({ displayName: '', email: '', password: 'PartnerPass123!' });
      await refetchPlan();
      setNotice('Downline partner registered cleanly!');
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const activatePartnerMutation = useMutation({
    mutationFn: async ({ partnerId, plan }: { partnerId: string; plan: 'BASIC_3Y' | 'STANDARD_7Y' | 'UNLIMITED_LIFETIME' }) => {
      const res = await api.post(`/users/plan/referrals/${partnerId}/activate`, { plan });
      return res.data.data.commissionOutcome as { status: string; commissionAmount: string; reason: string } | null;
    },
    onSuccess: async (outcome) => {
      await refetchPlan();
      setNotice(outcome ? `${outcome.status}: Rs ${outcome.commissionAmount} — ${outcome.reason}` : 'Partner plan activated');
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const applyReferralMutation = useMutation({
    mutationFn: async () => api.post('/users/plan/apply-referral', { referralCode: applyRefCode }),
    onSuccess: async () => {
      setApplyRefCode('');
      await refetchPlan();
      setNotice('Sponsor referral code linked cleanly!');
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const saveProfileMutation = useMutation({
    mutationFn: async () => {
      await api.patch('/users/profile', {
        displayName: profileForm.displayName,
        phoneNumber: profileForm.phoneNumber || null,
        whatsappNumber: profileForm.whatsappNumber || null,
      });
      await api.patch('/users/preferences', {
        timezone: profileForm.timezone,
        currency: profileForm.currency,
        locale: profileForm.locale,
        quietHoursEnabled: profileForm.quietHoursEnabled,
        quietHoursStart: profileForm.quietHoursStart,
        quietHoursEnd: profileForm.quietHoursEnd,
        enabledModules,
      });
      await i18n.changeLanguage(profileForm.locale);
    },
    onSuccess: async () => {
      await refreshUser();
      setNotice(t('common.done'));
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const savePersonaMutation = useMutation({
    mutationFn: async () => api.put('/ai/persona', personaForm),
    onSuccess: async () => {
      await refreshUser();
      setNotice('Assistant persona updated cleanly.');
    },
  });

  const enableBrowserPush = async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
      const perm = await Notification.requestPermission();
      if (perm !== 'granted' || !channelsStatus?.vapidPublicKey) return;
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(channelsStatus.vapidPublicKey) });
      const json = sub.toJSON();
      await api.post('/notifications/push-subscriptions', { endpoint: json.endpoint, keys: json.keys });
      setNotice('Browser push notifications enabled!');
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('settings.title')}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('settings.subtitle')}</p>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" /> {notice}
        </div>
      )}
      {error && <div className="rounded-xl bg-rose-100 p-3 text-xs font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}

      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-300 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'profile', label: t('settings.tabs.profile'), icon: User },
          { id: 'plan', label: t('settings.tabs.plan'), icon: Crown },
          { id: 'notifications', label: t('settings.tabs.notifications'), icon: Bell },
          { id: 'security', label: t('settings.tabs.security'), icon: Shield },
          { id: 'ai', label: t('settings.tabs.ai'), icon: Bot },
        ].map((tabItem) => {
          const Icon = tabItem.icon;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => {
                setTab(tabItem.id as typeof tab);
                setNotice(null);
                setError(null);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === tabItem.id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" /> {tabItem.label}
            </button>
          );
        })}
      </div>

      {tab === 'profile' && (
        <AppCard className="max-w-3xl space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('settings.nameLabel')}</label>
              <input type="text" value={profileForm.displayName} onChange={(e) => setProfileForm({ ...profileForm, displayName: e.target.value })} className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('settings.timezoneLabel')}</label>
              <input type="text" value={profileForm.timezone} onChange={(e) => setProfileForm({ ...profileForm, timezone: e.target.value })} className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('settings.phoneLabel')}</label>
              <input type="text" value={profileForm.phoneNumber} onChange={(e) => setProfileForm({ ...profileForm, phoneNumber: e.target.value })} placeholder="+919830012345" className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('settings.whatsappLabel')}</label>
              <input type="text" value={profileForm.whatsappNumber} onChange={(e) => setProfileForm({ ...profileForm, whatsappNumber: e.target.value })} placeholder="+919830012345" className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('settings.currencyLabel')}</label>
              <select value={profileForm.currency} onChange={(e) => setProfileForm({ ...profileForm, currency: e.target.value })} className="ui-select">
                <option value="INR">INR (Rs)</option>
                <option value="BDT">BDT (Tk)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('settings.languageLabel')}</label>
              <select
                value={profileForm.locale}
                onChange={(e) => {
                  setProfileForm({ ...profileForm, locale: e.target.value });
                  void i18n.changeLanguage(e.target.value);
                }}
                className="ui-select"
              >
                <option value="en">English</option>
                <option value="bn">Bengali</option>
                <option value="hi">Hindi</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setTheme('light');
                localStorage.setItem('digidoost_theme', 'light');
                void api.patch('/users/preferences', { theme: 'light' }).catch(() => undefined);
              }}
              className="ui-btn-secondary text-xs"
            >
              {t('settings.lightThemeBtn')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTheme('dark');
                localStorage.setItem('digidoost_theme', 'dark');
                void api.patch('/users/preferences', { theme: 'dark' }).catch(() => undefined);
              }}
              className="ui-btn-secondary text-xs"
            >
              {t('settings.darkThemeBtn')}
            </button>
          </div>

          <div className="app-subcard p-4">
            <label className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <input type="checkbox" checked={profileForm.quietHoursEnabled} onChange={(e) => setProfileForm({ ...profileForm, quietHoursEnabled: e.target.checked })} />
              {t('settings.quietHoursLabel')}
            </label>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:max-w-xs">
              <input type="time" value={profileForm.quietHoursStart} onChange={(e) => setProfileForm({ ...profileForm, quietHoursStart: e.target.value })} className="ui-input h-10" />
              <input type="time" value={profileForm.quietHoursEnd} onChange={(e) => setProfileForm({ ...profileForm, quietHoursEnd: e.target.value })} className="ui-input h-10" />
            </div>
          </div>

          <div className="app-subcard space-y-2.5 p-4">
            <p className="text-sm font-bold text-slate-900 dark:text-white">{t('modules.title')}</p>
            <p className="text-xs text-slate-600 dark:text-slate-300">{t('modules.subtitle')}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {([
                { key: 'familyCare', label: t('modules.familyCare') },
                { key: 'elderCare', label: t('modules.elderCare') },
                { key: 'childCare', label: t('modules.childCare') },
                { key: 'circleCrm', label: t('modules.circleCrm') },
                { key: 'wellness', label: t('modules.wellness') },
                { key: 'finance', label: t('modules.finance') },
              ] as const).map((m) => (
                <label key={m.key} className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={enabledModules[m.key]}
                    onChange={(e) => setEnabledModules((prev) => ({ ...prev, [m.key]: e.target.checked }))}
                  />
                  <span>{m.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="app-subcard space-y-2.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Clock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Live Clock &amp; Alarm Offset Preview ({profileForm.timezone})
              </div>
              <span className="rounded-xl bg-indigo-100 px-3 py-1 font-mono text-sm font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                {fmtClock(liveNow, profileForm.timezone)}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              {[1, 5, 10, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={async () => {
                    try {
                      await api.post('/reminders', {
                        title: `Test Alarm (+${m} min)`,
                        scheduledAt: new Date(Date.now() + m * 60_000).toISOString(),
                        category: 'GENERAL',
                        priority: 'HIGH',
                        timezone: profileForm.timezone,
                      });
                      queryClient.invalidateQueries({ queryKey: ['reminders'] });
                      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
                      setNotice(`Alarm set for +${m} min (${fmtFutureMin(m, profileForm.timezone)})!`);
                    } catch (err) {
                      setError(extractApiError(err));
                    }
                  }}
                  className="ui-btn-secondary h-8 px-2.5 text-[11px]"
                >
                  +{m >= 60 ? '1 hr' : `${m} min`} → {fmtFutureMin(m, profileForm.timezone)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Relative voice/chat alarms (e.g., 1 min, 10 min, 50 min) automatically calculate from this exact live clock. Tap any pill above to set a quick test alarm.
            </p>
          </div>

          <button type="button" disabled={saveProfileMutation.isPending} onClick={() => saveProfileMutation.mutate()} className="ui-btn-primary h-11 px-6 text-sm">
            {t('settings.saveProfileBtn')}
          </button>
        </AppCard>
      )}

      {tab === 'plan' && planData && (
        <div className="space-y-6">
          <AppCard
            title={t('plan.title')}
            subtitle={t('plan.subtitle')}
            action={
              <Badge variant={planData.subscription.isPaid ? 'emerald' : 'amber'}>
                {planData.subscription.isPaid
                  ? t('plan.paidBanner', { plan: planData.subscription.plan, slots: planData.subscription.maxAlarmDates })
                  : t('plan.trialBanner', { days: planData.subscription.trialDaysLeft })}
              </Badge>
            }
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {planData.plans.map((p) => {
                const isCurrent = (planData.subscription.planCode || planData.subscription.plan) === p.code;
                return (
                  <div
                    key={p.code}
                    className={`app-subcard flex flex-col justify-between p-4 ${
                      isCurrent
                        ? 'border-2 border-indigo-600 dark:border-indigo-400'
                        : p.isPopular
                        ? 'border-2 border-teal-500/80'
                        : ''
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">{p.name}</h4>
                        {isCurrent && <Badge variant="indigo">{t('plan.activeBadge')}</Badge>}
                        {!isCurrent && p.isPopular && <Badge variant="emerald">Popular</Badge>}
                      </div>
                      {p.tagline && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{p.tagline}</p>}
                      <p className="mt-2 text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">
                        {p.priceInr === 0 ? 'Free (30d)' : formatCurrency(p.priceInr, 'INR')}
                      </p>
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-300">{p.durationLabel}</p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {p.maxAlarmDates} alarm slots {p.maxFamilyProfiles ? `• ${p.maxFamilyProfiles} family profiles` : ''}
                      </p>
                      <ul className="mt-3 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                        {p.highlights.map((h) => (
                          <li key={h} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    {!p.isTrial && p.code !== 'TRIAL' && !isCurrent && (
                      <div className="mt-4 space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPayModalPlan({ code: p.code, name: p.name, priceInr: p.priceInr });
                            setCouponCode('');
                            setCouponPreview(null);
                            setUtrReference('');
                            setProofAttachmentId(null);
                            setProofName(null);
                          }}
                          className="ui-btn-primary h-9 w-full text-xs"
                        >
                          {t('plan.upgradeBtn')} ({formatCurrency(p.priceInr, 'INR')})
                        </button>
                        {planData.sitePaymentInfo?.allowDirectSelfUpgrade && (
                          <button
                            type="button"
                            disabled={upgradePlanMutation.isPending}
                            onClick={() => upgradePlanMutation.mutate(p.code)}
                            className="ui-btn-secondary h-8 w-full text-[11px]"
                          >
                            Instant Activate
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </AppCard>

          {planData.payments && planData.payments.length > 0 && (
            <AppCard title="Payment Requests & Invoices">
              <div className="space-y-2">
                {planData.payments.map((pay) => (
                  <div key={pay.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {pay.planName} — {formatCurrency(pay.finalAmount, 'INR')}
                        {pay.couponCode ? ` (Coupon ${pay.couponCode})` : ''}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        UTR: <span className="font-mono">{pay.utrReference}</span>
                        {pay.invoiceNumber ? ` • Invoice ${pay.invoiceNumber}` : ''}
                        {pay.reviewNote ? ` • ${pay.reviewNote}` : ''}
                      </p>
                    </div>
                    <Badge variant={pay.status === 'APPROVED' ? 'emerald' : pay.status === 'PENDING_APPROVAL' ? 'amber' : 'rose'}>
                      {pay.status.replace('_', ' ')}
                    </Badge>
                  </div>
                ))}
              </div>
            </AppCard>
          )}

          <Modal
            open={Boolean(payModalPlan)}
            onClose={() => setPayModalPlan(null)}
            title={payModalPlan ? `Subscribe: ${payModalPlan.name}` : 'Submit Payment'}
          >
            {payModalPlan && (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-slate-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-slate-100">
                  <p className="font-extrabold">Pay via UPI / Bank Transfer</p>
                  <p className="mt-1">
                    UPI ID: <strong className="font-mono">{planData.sitePaymentInfo?.upiId || 'digidoost@upi'}</strong>
                    {' '}({planData.sitePaymentInfo?.upiPayeeName || 'Digidoost Subscriptions'})
                  </p>
                  {planData.sitePaymentInfo?.qrNote && (
                    <p className="mt-1 text-[11px] opacity-85">{planData.sitePaymentInfo.qrNote}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                    <Tag className="h-3.5 w-3.5" /> Promo Coupon Code (Optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="e.g. WELCOME20"
                      className="ui-input h-10 flex-1 font-mono uppercase"
                    />
                    <button type="button" onClick={() => void validateCoupon(payModalPlan.code)} className="ui-btn-secondary h-10 px-3">
                      Apply
                    </button>
                  </div>
                  {couponPreview && (
                    <p className={`mt-1 font-bold ${couponPreview.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                      {couponPreview.valid
                        ? `Coupon ${couponPreview.code} applied! Save Rs ${couponPreview.discountAmount} → Pay Rs ${couponPreview.finalAmount}`
                        : couponPreview.reason}
                    </p>
                  )}
                </div>

                <div className="app-subcard flex items-center justify-between p-3">
                  <span className="font-bold text-slate-600 dark:text-slate-300">Final Payable Amount</span>
                  <span className="text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                    {formatCurrency(couponPreview?.valid && couponPreview.finalAmount ? couponPreview.finalAmount : payModalPlan.priceInr, 'INR')}
                  </span>
                </div>

                <div>
                  <label className="mb-1 block font-bold text-slate-700 dark:text-slate-200">12-Digit UPI UTR / Transaction Reference *</label>
                  <input
                    value={utrReference}
                    onChange={(e) => setUtrReference(e.target.value)}
                    placeholder="Enter UTR / Reference ID"
                    className="ui-input h-10 font-mono"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-bold text-slate-700 dark:text-slate-200">Payment Screenshot Proof (Optional)</label>
                  <label className="ui-btn-secondary h-10 cursor-pointer px-3">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingProof ? 'Uploading...' : proofName ? `Uploaded: ${proofName}` : 'Upload Screenshot'}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadPaymentProof(f);
                      }}
                    />
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setPayModalPlan(null)} className="ui-btn-secondary">Cancel</button>
                  <button
                    type="button"
                    disabled={utrReference.trim().length < 4 || submitPaymentMutation.isPending || uploadingProof}
                    onClick={() => submitPaymentMutation.mutate()}
                    className="ui-btn-primary"
                  >
                    {submitPaymentMutation.isPending ? 'Submitting...' : 'Submit for Approval'}
                  </button>
                </div>
              </div>
            )}
          </Modal>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <AppCard title={t('plan.referralTitle')}>
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                  {t('plan.referralRuleNote')}
                </div>
                <div className="app-subcard flex items-center justify-between gap-2 p-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('plan.yourCode')}</p>
                    <p className="font-mono text-base font-extrabold text-indigo-600 dark:text-indigo-400">{planData.referralCode}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(planData.referralCode);
                      setNotice(`Copied ${planData.referralCode}`);
                    }}
                    className="ui-btn-secondary h-9 px-3 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                </div>

                {!planData.referredBy && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={applyRefCode}
                      onChange={(e) => setApplyRefCode(e.target.value)}
                      placeholder="Enter sponsor referral code..."
                      className="ui-input h-10 flex-1 uppercase"
                    />
                    <button
                      type="button"
                      disabled={!applyRefCode.trim() || applyReferralMutation.isPending}
                      onClick={() => applyReferralMutation.mutate()}
                      className="ui-btn-secondary h-10 px-3 text-xs"
                    >
                      Apply Sponsor
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="app-subcard p-3">
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">{t('plan.earnedTotal')} ({planData.commissionRatePct}%)</p>
                    <p className="mt-1 text-xl font-extrabold text-emerald-600 dark:text-emerald-400">{formatCurrency(planData.summary.earnedCommissionInr, 'INR')}</p>
                  </div>
                  <div className="app-subcard p-3">
                    <p className="text-xs font-bold text-rose-700 dark:text-rose-300">{t('plan.forfeitedTotal')}</p>
                    <p className="mt-1 text-xl font-extrabold text-rose-600 dark:text-rose-400">{formatCurrency(planData.summary.forfeitedBaseInr, 'INR')}</p>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase text-slate-700 dark:text-slate-200">
                    <Users className="h-3.5 w-3.5" /> {t('plan.addPartnerTitle')}
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={partnerForm.displayName}
                      onChange={(e) => setPartnerForm({ ...partnerForm, displayName: e.target.value })}
                      placeholder={t('plan.partnerName')}
                      className="ui-input h-9 text-xs"
                    />
                    <input
                      type="email"
                      value={partnerForm.email}
                      onChange={(e) => setPartnerForm({ ...partnerForm, email: e.target.value })}
                      placeholder={t('plan.partnerEmail')}
                      className="ui-input h-9 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!partnerForm.displayName.trim() || !partnerForm.email.trim() || addPartnerMutation.isPending}
                    onClick={() => addPartnerMutation.mutate()}
                    className="ui-btn-primary mt-2 h-9 px-4 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> {t('plan.addPartnerBtn')}
                  </button>
                </div>
              </div>
            </AppCard>

            <AppCard title={`${t('plan.commissionLog')} (${planData.partners.length} Partners)`}>
              <div className="space-y-3">
                {planData.partners.map((partner) => (
                  <div key={partner.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{partner.displayName}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{partner.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={partner.isPaid ? 'emerald' : 'amber'}>{partner.plan}</Badge>
                      {!partner.isPaid && (
                        <button
                          type="button"
                          onClick={() => activatePartnerMutation.mutate({ partnerId: partner.id, plan: 'BASIC_3Y' })}
                          className="ui-btn-secondary h-7 px-2 text-[11px]"
                        >
                          {t('plan.activatePlanBtn')} (Rs 1,000)
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {planData.commissions.map((c) => (
                  <div key={c.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {c.downlineName} • {c.downlinePlan} ({formatCurrency(c.planAmount, 'INR')})
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">{c.reason}</p>
                    </div>
                    <Badge variant={c.status === 'EARNED' ? 'emerald' : 'rose'}>
                      {c.status === 'EARNED' ? `+${formatCurrency(c.commissionAmount, 'INR')}` : 'FORFEITED (Rs 0)'}
                    </Badge>
                  </div>
                ))}

                {planData.partners.length === 0 && planData.commissions.length === 0 && (
                  <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Share {planData.referralCode} or add a partner to track referral commissions.
                  </p>
                )}
              </div>
            </AppCard>
          </div>
        </div>
      )}

      {tab === 'ai' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <AppCard className="space-y-4" title="Companion Identity & Style">
            <div className="grid grid-cols-2 gap-3">
              <input type="text" value={personaForm.name} onChange={(e) => setPersonaForm({ ...personaForm, name: e.target.value })} className="ui-input" />
              <select value={personaForm.style} onChange={(e) => setPersonaForm({ ...personaForm, style: e.target.value as 'FRIENDLY' | 'PROFESSIONAL' | 'CONCISE' })} className="ui-select">
                <option value="FRIENDLY">Friendly</option>
                <option value="PROFESSIONAL">Professional</option>
                <option value="CONCISE">Concise</option>
              </select>
            </div>
            <select value={personaForm.avatarStyle} onChange={(e) => setPersonaForm({ ...personaForm, avatarStyle: e.target.value })} className="ui-select">
              <option value="orb-indigo">Royal Indigo</option>
              <option value="orb-emerald">Emerald Teal</option>
              <option value="orb-amber">Amber Sun</option>
              <option value="orb-violet">Violet Glow</option>
            </select>
            <textarea rows={3} value={personaForm.customInstructions} onChange={(e) => setPersonaForm({ ...personaForm, customInstructions: e.target.value })} placeholder="Custom instructions for your assistant..." className="ui-textarea" />
            <button type="button" onClick={() => savePersonaMutation.mutate()} className="ui-btn-primary h-11 text-sm">
              Save Persona
            </button>
          </AppCard>

          <AppCard className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Smart Assistant Status</h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {engineStatus?.aiStatus?.configured ? (
                    <>
                      Active Model:{' '}
                      <Badge variant="emerald">
                        {engineStatus.aiStatus.defaultLabel} ({engineStatus.aiStatus.defaultModel})
                      </Badge>
                    </>
                  ) : (
                    <>
                      Status: <Badge variant="emerald">Active</Badge>
                    </>
                  )}
                </p>
              </div>
            </div>

            {engineStatus?.aiStatus?.configured ? (
              <div className="space-y-2">
                {engineStatus.aiStatus.providers.map((p) => (
                  <div key={p.id} className="app-subcard flex items-center justify-between p-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant="indigo">{p.label}</Badge>
                        {p.isDefault && <Badge variant="emerald">Default</Badge>}
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">{p.modelName}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="app-subcard p-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Your personal companion is active for alarms, notes, daily expenses, debts, medicine schedules, live web search, translation, and WhatsApp shortcuts.
              </div>
            )}
          </AppCard>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="space-y-5">
          <AppCard>
            <MobileAccessPanel />
          </AppCard>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {channelsStatus &&
              Object.entries(channelsStatus.channels).map(([name, info]) => (
                <AppCard key={name}>
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900 dark:text-white">{name}</h4>
                    <Badge variant={info.configured ? 'emerald' : 'neutral'}>{info.configured ? 'Ready' : 'Optional'}</Badge>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {name === 'WEB_PUSH' && (
                      <button type="button" onClick={enableBrowserPush} className="ui-btn-primary py-1.5 text-xs">Enable Push</button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await api.post('/notifications/test', { channel: name });
                        queryClient.invalidateQueries({ queryKey: ['notification-deliveries'] });
                        setNotice(`${name} test delivery executed.`);
                      }}
                      className="ui-btn-secondary py-1.5 text-xs"
                    >
                      Test
                    </button>
                  </div>
                </AppCard>
              ))}
          </div>

          <AppCard title={t('settings.deliveryLogsTitle')}>
            <div className="space-y-2">
              {deliveries.slice(0, 12).map((d) => (
                <div key={d.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div>
                    <Badge variant={d.status === 'SENT' || d.status === 'DELIVERED' ? 'emerald' : 'amber'}>{d.channel} • {d.status}</Badge>
                    <span className="ml-2 font-semibold text-slate-700 dark:text-slate-200">{d.recipient}</span>
                    {d.errorMessage && <p className="mt-1 text-rose-600 dark:text-rose-400">{d.errorMessage}</p>}
                  </div>
                  <span className="text-slate-500 dark:text-slate-400">{formatDateTime(d.createdAt)}</span>
                </div>
              ))}
            </div>
          </AppCard>
        </div>
      )}

      {tab === 'security' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <AppCard
            title={t('settings.sessionsTitle')}
            action={
              sessions.length > 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setError(null);
                      const res = await api.delete('/auth/sessions');
                      queryClient.setQueryData(['auth-sessions'], []);
                      await queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
                      setNotice(`Cleared ${res.data.data?.revokedCount ?? sessions.length} active session(s).`);
                    } catch (err) {
                      setError(extractApiError(err));
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-100 px-2.5 py-1.5 text-[11px] font-bold text-rose-800 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear All
                </button>
              ) : null
            }
            className="space-y-3"
          >
            {sessions.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">No active refresh sessions remaining.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="app-subcard flex items-center justify-between gap-2 p-3 text-xs">
                  <div className="flex min-w-0 items-center gap-3">
                    {/iOS|Android/i.test(s.deviceName || '') ? <Smartphone className="h-4 w-4 shrink-0 text-indigo-600" /> : <Laptop className="h-4 w-4 shrink-0 text-indigo-600" />}
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900 dark:text-white">{s.deviceName || 'Web Session'}</p>
                      <p className="truncate text-slate-600 dark:text-slate-300">
                        IP: {s.ipAddress || 'unknown'} • {formatDateTime(s.createdAt, user?.preferences?.timezone)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokingId === s.id}
                    onClick={async () => {
                      setRevokingId(s.id);
                      setError(null);
                      try {
                        await api.delete(`/auth/sessions/${s.id}`);
                        queryClient.setQueryData(['auth-sessions'], (old: Array<{ id: string }> | undefined) =>
                          (old || []).filter((row) => row.id !== s.id)
                        );
                        await queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
                        setNotice('Session revoked and removed.');
                      } catch (err) {
                        setError(extractApiError(err));
                      } finally {
                        setRevokingId(null);
                      }
                    }}
                    className="shrink-0 rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800 hover:bg-rose-200 disabled:opacity-50 dark:bg-rose-950 dark:text-rose-200"
                  >
                    {revokingId === s.id ? '...' : 'Revoke'}
                  </button>
                </div>
              ))
            )}
          </AppCard>

          <AppCard className="space-y-5">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <KeyRound className="h-4 w-4" /> {t('settings.changePwdTitle')}
              </h3>
              <div className="mt-3 space-y-2.5">
                <input type="password" value={pwdForm.currentPassword} onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })} placeholder={t('settings.oldPwdPlaceholder')} className="ui-input h-10" />
                <input type="password" value={pwdForm.newPassword} onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })} placeholder={t('settings.newPwdPlaceholder')} className="ui-input h-10" />
                <button
                  type="button"
                  onClick={async () => {
                    await api.post('/auth/change-password', pwdForm);
                    setPwdForm({ currentPassword: '', newPassword: '' });
                    setNotice(t('common.done'));
                  }}
                  className="ui-btn-primary h-10 text-xs"
                >
                  {t('settings.updateBtn')}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
              <button
                type="button"
                onClick={async () => {
                  const res = await api.post('/auth/export-data');
                  const url = URL.createObjectURL(new Blob([JSON.stringify(res.data.data, null, 2)], { type: 'application/json' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'digidoost-export.json';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="ui-btn-secondary h-10 text-xs"
              >
                <Download className="h-4 w-4" /> {t('settings.exportBtn')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await api.post('/auth/export-data');
                  openPrintableLifeSummary(res.data.data);
                  setNotice('Opened printable Personal Summary (save as PDF).');
                }}
                className="ui-btn-primary h-10 text-xs"
              >
                <FileText className="h-4 w-4" /> Printable Life Summary (PDF)
              </button>
            </div>

            <div className="border-t border-rose-300 pt-4 dark:border-rose-800">
              <h3 className="text-sm font-bold text-rose-600 dark:text-rose-400">{t('settings.deleteAccountTitle')}</h3>
              <div className="mt-2 flex gap-2">
                <input type="password" value={deletePwd} onChange={(e) => setDeletePwd(e.target.value)} placeholder={t('settings.deletePwdPlaceholder')} className="ui-input h-10 flex-1" />
                <button
                  type="button"
                  disabled={!deletePwd}
                  onClick={async () => {
                    await api.post('/auth/delete-account', { password: deletePwd, immediate: true });
                    await logout();
                  }}
                  className="h-10 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-50"
                >
                  {t('settings.deleteBtn')}
                </button>
              </div>
            </div>
          </AppCard>
        </div>
      )}
    </div>
  );
}
