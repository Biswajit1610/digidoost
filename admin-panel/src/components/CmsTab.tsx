import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Globe, Megaphone, Palette, Plus, Save, Trash2 } from 'lucide-react';
import { adminApi, extractAdminError } from '../services/adminApi';
import {
  type DashboardPhraseItem,
  type FeatureHighlightItem,
  type HeroConfig,
  PhrasesCmsSection,
} from './PhrasesCmsSection';

interface NavItem {
  id: string;
  to: string;
  group: string;
  labelEn: string;
  labelBn: string;
  labelHi: string;
  visible: boolean;
  pinMobile: boolean;
  requiredFeature?: string | null;
  sortOrder: number;
}

interface SiteSettingsState {
  appName: string;
  appBadge: string;
  tagline: string;
  footerText: string;
  primaryColor: string;
  secondaryColor: string;
  defaultLocale: 'en' | 'bn' | 'hi';
  defaultTheme: 'light' | 'dark';
  supportEmail: string;
  supportPhone: string;
  supportWhatsapp: string;
  upiId: string;
  upiPayeeName: string;
  qrNote: string;
  gracePeriodDays: number;
  globalCommissionRatePct: number;
  allowDirectSelfUpgrade: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  navConfig: NavItem[];
  uiTextOverrides: { en: Record<string, string>; bn: Record<string, string>; hi: Record<string, string> };
  dashboardQuickChips: string[];
  dashboardPhrases: DashboardPhraseItem[];
  featureHighlights: FeatureHighlightItem[];
  heroConfig: HeroConfig;
}

interface Announcement {
  id: string;
  title: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'promo';
  targetAudience: 'ALL' | 'TRIAL' | 'PAID' | 'EXPIRED';
  isActive: boolean;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
}

const FEATURE_OPTIONS = [
  '',
  'familyCare',
  'elderCare',
  'childCare',
  'zeroUiLink',
  'healthVault',
  'circleCrm',
  'wellness',
  'finance',
  'receiptUpload',
  'whatsappTemplates',
  'aiVoiceQuickAdd',
  'aiChat',
  'offlineSync',
  'referralEligible',
];

export function CmsTab({ onNotice }: { onNotice: (msg: string, isErr?: boolean) => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<SiteSettingsState | null>(null);
  const [chipsText, setChipsText] = useState('');
  const [overrideLang, setOverrideLang] = useState<'en' | 'bn' | 'hi'>('en');
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');
  const [annForm, setAnnForm] = useState({
    title: '',
    message: '',
    variant: 'info' as 'info' | 'success' | 'warning' | 'promo',
    targetAudience: 'ALL' as 'ALL' | 'TRIAL' | 'PAID' | 'EXPIRED',
    ctaLabel: '',
    ctaUrl: '',
  });

  const { data: settingsData } = useQuery({
    queryKey: ['adm-site-settings'],
    queryFn: async () => (await adminApi.get('/site-settings')).data.data.settings as SiteSettingsState,
  });

  const { data: announcements = [] } = useQuery({
    queryKey: ['adm-announcements'],
    queryFn: async () => (await adminApi.get('/announcements')).data.data.items as Announcement[],
  });

  useEffect(() => {
    if (settingsData && !form) {
      setForm({
        appName: settingsData.appName || 'Digidoost',
        appBadge: settingsData.appBadge || 'Digidoost App',
        tagline: settingsData.tagline || '',
        footerText: settingsData.footerText || '',
        primaryColor: settingsData.primaryColor || '#4f46e5',
        secondaryColor: settingsData.secondaryColor || '#0d9488',
        defaultLocale: settingsData.defaultLocale || 'en',
        defaultTheme: settingsData.defaultTheme || 'light',
        supportEmail: settingsData.supportEmail || '',
        supportPhone: settingsData.supportPhone || '',
        supportWhatsapp: settingsData.supportWhatsapp || '',
        upiId: settingsData.upiId || '',
        upiPayeeName: settingsData.upiPayeeName || '',
        qrNote: settingsData.qrNote || '',
        gracePeriodDays: settingsData.gracePeriodDays ?? 7,
        globalCommissionRatePct: settingsData.globalCommissionRatePct ?? 15,
        allowDirectSelfUpgrade: Boolean(settingsData.allowDirectSelfUpgrade),
        maintenanceMode: Boolean(settingsData.maintenanceMode),
        maintenanceMessage: settingsData.maintenanceMessage || '',
        navConfig: Array.isArray(settingsData.navConfig)
          ? [...settingsData.navConfig].sort((a, b) => a.sortOrder - b.sortOrder)
          : [],
        uiTextOverrides: {
          en: { ...(settingsData.uiTextOverrides?.en || {}) },
          bn: { ...(settingsData.uiTextOverrides?.bn || {}) },
          hi: { ...(settingsData.uiTextOverrides?.hi || {}) },
        },
        dashboardQuickChips: Array.isArray(settingsData.dashboardQuickChips) ? settingsData.dashboardQuickChips : [],
        dashboardPhrases: Array.isArray(settingsData.dashboardPhrases) ? settingsData.dashboardPhrases : [],
        featureHighlights: Array.isArray(settingsData.featureHighlights) ? settingsData.featureHighlights : [],
        heroConfig: settingsData.heroConfig || {
          eyebrowEn: 'All-in-One Personal Life Companion',
          eyebrowBn: 'All-in-One Personal Life Companion',
          eyebrowHi: 'All-in-One Personal Life Companion',
          titleEn: 'Everything for your day, calmly in one place.',
          titleBn: 'Everything for your day, calmly in one place.',
          titleHi: 'Everything for your day, calmly in one place.',
          subtitleEn: 'Write notes, track every rupee, remember medicines, care for family, and stay balanced.',
          subtitleBn: 'Write notes, track every rupee, remember medicines, care for family, and stay balanced.',
          subtitleHi: 'Write notes, track every rupee, remember medicines, care for family, and stay balanced.',
          phrasesTitleEn: 'Daily Words & Practical Reminders',
          phrasesTitleBn: 'Daily Words & Practical Reminders',
          phrasesTitleHi: 'Daily Words & Practical Reminders',
          quickHubTitleEn: 'Everything Within One Tap',
          quickHubTitleBn: 'Everything Within One Tap',
          quickHubTitleHi: 'Everything Within One Tap',
        },
      });
      setChipsText((settingsData.dashboardQuickChips || []).join('\n'));
    }
  }, [settingsData, form]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form) return;
      const payload = {
        ...form,
        supportEmail: form.supportEmail || null,
        supportPhone: form.supportPhone || null,
        supportWhatsapp: form.supportWhatsapp || null,
        qrNote: form.qrNote || null,
        maintenanceMessage: form.maintenanceMessage || null,
        dashboardQuickChips: chipsText.split('\n').map((s) => s.trim()).filter(Boolean),
        navConfig: form.navConfig.map((n, idx) => ({ ...n, sortOrder: idx + 1 })),
      };
      await adminApi.put('/site-settings', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-site-settings'] });
      onNotice('Live viewer CMS, theme, navigation, and copy saved! Viewer website updates immediately on refresh/focus.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const createAnnMutation = useMutation({
    mutationFn: async () =>
      adminApi.post('/announcements', {
        ...annForm,
        ctaLabel: annForm.ctaLabel || null,
        ctaUrl: annForm.ctaUrl || null,
        isActive: true,
      }),
    onSuccess: () => {
      setAnnForm({ title: '', message: '', variant: 'info', targetAudience: 'ALL', ctaLabel: '', ctaUrl: '' });
      qc.invalidateQueries({ queryKey: ['adm-announcements'] });
      onNotice('Broadcast announcement published!');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const deleteAnnMutation = useMutation({
    mutationFn: async (id: string) => adminApi.delete(`/announcements/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-announcements'] });
      onNotice('Announcement removed.');
    },
  });

  const toggleAnnMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminApi.patch(`/announcements/${id}`, { isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['adm-announcements'] }),
  });

  const moveNav = (index: number, delta: number) => {
    if (!form) return;
    const next = [...form.navConfig];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setForm({ ...form, navConfig: next });
  };

  if (!form) {
    return <div className="adm-card p-8 text-center text-sm text-slate-400">Loading live site CMS settings...</div>;
  }

  const currentOverrides = form.uiTextOverrides[overrideLang] || {};

  return (
    <div className="space-y-6">
      <div className="adm-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
            <Palette className="h-5 w-5 text-indigo-400" /> Live Viewer Website CMS & Customization
          </h2>
          <p className="text-xs text-slate-400">Every change here syncs directly to the Viewer Website with zero code rebuild.</p>
        </div>
        <button type="button" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()} className="adm-btn-primary px-5 py-2.5">
          <Save className="h-4 w-4" /> Publish All CMS Changes
        </button>
      </div>

      {/* Branding & Payment Settings */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="adm-card space-y-4 p-5">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-indigo-300">Branding, Theme & Support</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">App Name</label>
              <input value={form.appName} onChange={(e) => setForm({ ...form, appName: e.target.value })} className="adm-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Sidebar Badge</label>
              <input value={form.appBadge} onChange={(e) => setForm({ ...form, appBadge: e.target.value })} className="adm-input" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-300">Tagline</label>
              <input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} className="adm-input" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-300">Footer Text</label>
              <input value={form.footerText} onChange={(e) => setForm({ ...form, footerText: e.target.value })} className="adm-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Primary Brand Color</label>
              <div className="flex gap-2">
                <input type="color" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="h-10 w-12 cursor-pointer rounded-lg border border-slate-700 bg-slate-950" />
                <input value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="adm-input font-mono text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Secondary Brand Color</label>
              <div className="flex gap-2">
                <input type="color" value={form.secondaryColor} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} className="h-10 w-12 cursor-pointer rounded-lg border border-slate-700 bg-slate-950" />
                <input value={form.secondaryColor} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} className="adm-input font-mono text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Default Locale</label>
              <select value={form.defaultLocale} onChange={(e) => setForm({ ...form, defaultLocale: e.target.value as 'en' | 'bn' | 'hi' })} className="adm-select">
                <option value="en">English (en)</option>
                <option value="bn">Bengali (bn)</option>
                <option value="hi">Hindi (hi)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Default Theme</label>
              <select value={form.defaultTheme} onChange={(e) => setForm({ ...form, defaultTheme: e.target.value as 'light' | 'dark' })} className="adm-select">
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Support Email</label>
              <input value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} className="adm-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Support WhatsApp</label>
              <input value={form.supportWhatsapp} onChange={(e) => setForm({ ...form, supportWhatsapp: e.target.value })} className="adm-input" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Dashboard Quick-Add Suggestion Chips (one per line)</label>
            <textarea rows={3} value={chipsText} onChange={(e) => setChipsText(e.target.value)} className="adm-textarea text-xs" />
          </div>
        </div>

        <div className="adm-card space-y-4 p-5">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-teal-300">Subscription, Payment & Maintenance</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">UPI ID for Payments</label>
              <input value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} className="adm-input font-mono text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">UPI Payee Name</label>
              <input value={form.upiPayeeName} onChange={(e) => setForm({ ...form, upiPayeeName: e.target.value })} className="adm-input" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-300">Payment / QR Instructions Note</label>
              <textarea rows={2} value={form.qrNote} onChange={(e) => setForm({ ...form, qrNote: e.target.value })} className="adm-textarea text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Expiry Grace Period (Days)</label>
              <input type="number" min={0} max={90} value={form.gracePeriodDays} onChange={(e) => setForm({ ...form, gracePeriodDays: Number(e.target.value) })} className="adm-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Global Commission Rate (%)</label>
              <input type="number" min={0} max={90} value={form.globalCommissionRatePct} onChange={(e) => setForm({ ...form, globalCommissionRatePct: Number(e.target.value) })} className="adm-input" />
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="adm-subcard flex cursor-pointer items-center justify-between p-3">
              <div>
                <p className="text-xs font-bold text-white">Allow Direct Self-Upgrade (No Payment Approval)</p>
                <p className="text-[11px] text-slate-400">Keep OFF in production so users submit UPI UTR/proof for your approval.</p>
              </div>
              <input
                type="checkbox"
                checked={form.allowDirectSelfUpgrade}
                onChange={(e) => setForm({ ...form, allowDirectSelfUpgrade: e.target.checked })}
                className="h-4 w-4 accent-indigo-500"
              />
            </label>
            <label className="adm-subcard flex cursor-pointer items-center justify-between border-amber-800/70 p-3">
              <div>
                <p className="text-xs font-bold text-amber-300">Maintenance Mode</p>
                <p className="text-[11px] text-slate-400">Shows a maintenance notice on the viewer website while you update.</p>
              </div>
              <input
                type="checkbox"
                checked={form.maintenanceMode}
                onChange={(e) => setForm({ ...form, maintenanceMode: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
            </label>
            {form.maintenanceMode && (
              <input
                placeholder="Maintenance message shown to users..."
                value={form.maintenanceMessage}
                onChange={(e) => setForm({ ...form, maintenanceMessage: e.target.value })}
                className="adm-input text-xs"
              />
            )}
          </div>
        </div>
      </div>

      {/* Navigation Builder */}
      <div className="adm-card space-y-4 p-5">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-indigo-300">Viewer Navigation Builder (Rename, Reorder, Show/Hide, Gate by Plan Feature)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-2">Order</th>
                <th className="py-2 pr-2">Route</th>
                <th className="py-2 pr-2">English Label</th>
                <th className="py-2 pr-2">Bengali Label</th>
                <th className="py-2 pr-2">Hindi Label</th>
                <th className="py-2 pr-2">Plan Feature Gate</th>
                <th className="py-2 text-center">Visible</th>
                <th className="py-2 text-center">Mobile Pin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {form.navConfig.map((item, idx) => (
                <tr key={item.id}>
                  <td className="py-2 pr-2">
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => moveNav(idx, -1)} className="rounded p-1 hover:bg-slate-800"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => moveNav(idx, 1)} className="rounded p-1 hover:bg-slate-800"><ArrowDown className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                  <td className="py-2 pr-2 font-mono text-[11px] text-slate-400">{item.to}</td>
                  <td className="py-2 pr-2">
                    <input
                      value={item.labelEn}
                      onChange={(e) => {
                        const next = [...form.navConfig];
                        next[idx] = { ...next[idx], labelEn: e.target.value };
                        setForm({ ...form, navConfig: next });
                      }}
                      className="adm-input py-1 text-xs"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      value={item.labelBn}
                      onChange={(e) => {
                        const next = [...form.navConfig];
                        next[idx] = { ...next[idx], labelBn: e.target.value };
                        setForm({ ...form, navConfig: next });
                      }}
                      className="adm-input py-1 text-xs"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      value={item.labelHi}
                      onChange={(e) => {
                        const next = [...form.navConfig];
                        next[idx] = { ...next[idx], labelHi: e.target.value };
                        setForm({ ...form, navConfig: next });
                      }}
                      className="adm-input py-1 text-xs"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <select
                      value={item.requiredFeature || ''}
                      onChange={(e) => {
                        const next = [...form.navConfig];
                        next[idx] = { ...next[idx], requiredFeature: e.target.value || null };
                        setForm({ ...form, navConfig: next });
                      }}
                      className="adm-select py-1 text-xs"
                    >
                      {FEATURE_OPTIONS.map((f) => (
                        <option key={f} value={f}>{f || 'Always unlocked'}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 text-center">
                    <input
                      type="checkbox"
                      checked={item.visible}
                      onChange={(e) => {
                        const next = [...form.navConfig];
                        next[idx] = { ...next[idx], visible: e.target.checked };
                        setForm({ ...form, navConfig: next });
                      }}
                      className="h-4 w-4 accent-emerald-500"
                    />
                  </td>
                  <td className="py-2 text-center">
                    <input
                      type="checkbox"
                      checked={item.pinMobile}
                      onChange={(e) => {
                        const next = [...form.navConfig];
                        next[idx] = { ...next[idx], pinMobile: e.target.checked };
                        setForm({ ...form, navConfig: next });
                      }}
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live UI Text Overrides */}
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-teal-300">
              <Globe className="h-4 w-4" /> Live UI Text Dictionary Overrides (i18next)
            </h3>
            <p className="text-xs text-slate-400">Override any viewer label (e.g. `app.name`, `dashboard.heroTitle`, `auth.loginTitle`).</p>
          </div>
          <div className="flex gap-1 rounded-xl border border-slate-700 bg-slate-950 p-1">
            {(['en', 'bn', 'hi'] as const).map((lng) => (
              <button
                key={lng}
                type="button"
                onClick={() => setOverrideLang(lng)}
                className={`rounded-lg px-3 py-1 text-xs font-bold uppercase ${overrideLang === lng ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                {lng}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="Key (e.g. dashboard.heroTitle)" className="adm-input flex-1 text-xs" />
          <input value={newVal} onChange={(e) => setNewVal(e.target.value)} placeholder="Custom text..." className="adm-input flex-1 text-xs" />
          <button
            type="button"
            onClick={() => {
              if (!newKey.trim() || !newVal.trim()) return;
              setForm({
                ...form,
                uiTextOverrides: {
                  ...form.uiTextOverrides,
                  [overrideLang]: { ...currentOverrides, [newKey.trim()]: newVal.trim() },
                },
              });
              setNewKey('');
              setNewVal('');
            }}
            className="adm-btn-secondary"
          >
            <Plus className="h-3.5 w-3.5" /> Add Override
          </button>
        </div>

        <div className="space-y-2">
          {Object.entries(currentOverrides).map(([k, v]) => (
            <div key={k} className="adm-subcard flex items-center gap-2 p-2.5 text-xs">
              <span className="font-mono text-indigo-300">{k}</span>
              <input
                value={v}
                onChange={(e) =>
                  setForm({
                    ...form,
                    uiTextOverrides: {
                      ...form.uiTextOverrides,
                      [overrideLang]: { ...currentOverrides, [k]: e.target.value },
                    },
                  })
                }
                className="adm-input flex-1 py-1 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const copy = { ...currentOverrides };
                  delete copy[k];
                  setForm({ ...form, uiTextOverrides: { ...form.uiTextOverrides, [overrideLang]: copy } });
                }}
                className="text-rose-400 hover:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {Object.keys(currentOverrides).length === 0 && (
            <p className="text-xs text-slate-500">No text overrides for `{overrideLang}`. Click "Publish All CMS Changes" after adding any.</p>
          )}
        </div>
      </div>

      {/* Dashboard Phrases, Hero Copy & Feature Highlights Editor */}
      <PhrasesCmsSection
        heroConfig={form.heroConfig}
        phrases={form.dashboardPhrases}
        featureHighlights={form.featureHighlights}
        onChangeHero={(next) => setForm({ ...form, heroConfig: next })}
        onChangePhrases={(next) => setForm({ ...form, dashboardPhrases: next })}
        onChangeHighlights={(next) => setForm({ ...form, featureHighlights: next })}
      />

      {/* Broadcast Announcements */}
      <div className="adm-card space-y-4 p-5">
        <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-amber-300">
          <Megaphone className="h-4 w-4" /> Live Broadcast Announcements
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <input value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} placeholder="Announcement title" className="adm-input text-xs" />
          <div className="flex gap-2">
            <select value={annForm.variant} onChange={(e) => setAnnForm({ ...annForm, variant: e.target.value as 'info' | 'success' | 'warning' | 'promo' })} className="adm-select text-xs">
              <option value="info">Info</option>
              <option value="promo">Promo Offer</option>
              <option value="success">Success</option>
              <option value="warning">Warning</option>
            </select>
            <select value={annForm.targetAudience} onChange={(e) => setAnnForm({ ...annForm, targetAudience: e.target.value as 'ALL' | 'TRIAL' | 'PAID' | 'EXPIRED' })} className="adm-select text-xs">
              <option value="ALL">All Users</option>
              <option value="TRIAL">Trial Only</option>
              <option value="PAID">Paid Only</option>
              <option value="EXPIRED">Expired Only</option>
            </select>
          </div>
          <input value={annForm.message} onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })} placeholder="Message shown on top banner of viewer website..." className="adm-input text-xs md:col-span-2" />
          <input value={annForm.ctaLabel} onChange={(e) => setAnnForm({ ...annForm, ctaLabel: e.target.value })} placeholder="CTA Label (optional, e.g. Upgrade Now)" className="adm-input text-xs" />
          <div className="flex gap-2">
            <input value={annForm.ctaUrl} onChange={(e) => setAnnForm({ ...annForm, ctaUrl: e.target.value })} placeholder="CTA URL (e.g. /settings)" className="adm-input text-xs" />
            <button type="button" disabled={!annForm.title || !annForm.message || createAnnMutation.isPending} onClick={() => createAnnMutation.mutate()} className="adm-btn-primary whitespace-nowrap">
              <Plus className="h-3.5 w-3.5" /> Publish
            </button>
          </div>
        </div>
        <div className="space-y-2">
          {announcements.map((a) => (
            <div key={a.id} className="adm-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
              <div>
                <p className="font-bold text-white">
                  {a.title} <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">{a.targetAudience}</span>
                  <span className="ml-1 rounded bg-indigo-950 px-2 py-0.5 text-[10px] text-indigo-300">{a.variant}</span>
                </p>
                <p className="text-slate-400">{a.message}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => toggleAnnMutation.mutate({ id: a.id, isActive: !a.isActive })} className="adm-btn-secondary py-1">
                  {a.isActive ? 'Disable' : 'Enable'}
                </button>
                <button type="button" onClick={() => deleteAnnMutation.mutate(a.id)} className="adm-btn-danger py-1">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
