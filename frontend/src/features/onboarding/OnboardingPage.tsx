import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, Loader2, UserCheck } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useTheme } from '../../app/ThemeContext';
import { AiOrb } from '../../components/companion/AiOrb';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { detectBrowserTimezone } from '../../utils/format';
import { DEFAULT_ENABLED_MODULES, EnabledModulesConfig } from '../../types';

const SUGGESTED_NAMES = ['Digidoost', 'Buddy', 'Nova', 'Saathi', 'Atlas'];
const AVATAR_STYLES = [
  { id: 'orb-indigo', label: 'Royal Indigo' },
  { id: 'orb-emerald', label: 'Emerald Teal' },
  { id: 'orb-amber', label: 'Amber Sun' },
  { id: 'orb-violet', label: 'Violet Glow' },
];

export function OnboardingPage() {
  const { t, i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const { setTheme } = useTheme();
  const navigate = useNavigate();

  const [assistantName, setAssistantName] = useState('Digidoost');
  const [assistantStyle, setAssistantStyle] = useState<'FRIENDLY' | 'PROFESSIONAL' | 'CONCISE'>('FRIENDLY');
  const [avatarStyle, setAvatarStyle] = useState('orb-indigo');
  const [timezone, setTimezone] = useState(user?.preferences?.timezone || detectBrowserTimezone() || 'Asia/Kolkata');
  const [currency, setCurrency] = useState(user?.preferences?.currency || 'INR');
  const [locale, setLocale] = useState(user?.preferences?.locale || i18n.language?.slice(0, 2) || 'en');
  const [selectedTheme, setSelectedTheme] = useState<'light' | 'dark'>('light');
  const [starterRoutines, setStarterRoutines] = useState(true);
  const [enabledModules, setEnabledModules] = useState<EnabledModulesConfig>(DEFAULT_ENABLED_MODULES);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleComplete = async () => {
    setLoading(true);
    setError(null);
    try {
      await api.post('/users/onboarding', {
        assistantName: assistantName.trim() || 'Digidoost',
        assistantStyle,
        avatarStyle,
        timezone,
        currency,
        locale,
        theme: selectedTheme,
        starterRoutines,
        enabledModules,
      });
      await i18n.changeLanguage(locale);
      setTheme(selectedTheme);
      await refreshUser();
      navigate('/dashboard');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-backdrop flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className="app-card w-full max-w-3xl p-6 sm:p-8">
        <div className="mb-5 flex justify-center border-b border-slate-200/80 pb-4 dark:border-slate-800 sm:justify-start">
          <BrandLogo variant="full" alt="Digidoost" className="h-24 w-auto sm:h-28" />
        </div>
        <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:gap-6 sm:text-left">
          <AiOrb size="md" styleKey={avatarStyle} state="idle" />
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
              <UserCheck className="h-3.5 w-3.5" /> {t('onboarding.badge')}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
              {t('onboarding.headingPrefix')} {assistantName || t('app.name')}{t('onboarding.headingSuffix')}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t('onboarding.subtitle')}
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-rose-100 p-3 text-xs font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
            {error}
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">
              {t('onboarding.companionName')}
            </label>
            <input type="text" value={assistantName} onChange={(e) => setAssistantName(e.target.value)} className="ui-input" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SUGGESTED_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setAssistantName(name)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    assistantName === name
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">
              {t('onboarding.styleLabel')}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['FRIENDLY', 'PROFESSIONAL', 'CONCISE'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setAssistantStyle(style)}
                  className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                    assistantStyle === style
                      ? 'border-indigo-600 bg-indigo-100 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-200'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {t(`onboarding.styles.${style}`)}
                </button>
              ))}
            </div>

            <label className="mb-1.5 mt-4 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">
              {t('onboarding.orbTheme')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {AVATAR_STYLES.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => setAvatarStyle(av.id)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold ${
                    avatarStyle === av.id
                      ? 'border-indigo-600 bg-indigo-100 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-200'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <span>{av.label}</span>
                  {avatarStyle === av.id && <Check className="h-3.5 w-3.5" />}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('onboarding.timezone')}</label>
            <input type="text" value={timezone} onChange={(e) => setTimezone(e.target.value)} className="ui-input" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('auth.currency')}</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="ui-select px-2">
                <option value="INR">INR (Rs)</option>
                <option value="BDT">BDT (Tk)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('onboarding.language')}</label>
              <select
                value={locale}
                onChange={(e) => {
                  setLocale(e.target.value);
                  void i18n.changeLanguage(e.target.value);
                }}
                className="ui-select px-2"
              >
                <option value="en">English</option>
                <option value="bn">Bengali</option>
                <option value="hi">Hindi</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('onboarding.theme')}</label>
              <select value={selectedTheme} onChange={(e) => setSelectedTheme(e.target.value as 'light' | 'dark')} className="ui-select px-2">
                <option value="light">{t('onboarding.themeLight')}</option>
                <option value="dark">{t('onboarding.themeDark')}</option>
              </select>
            </div>
          </div>
        </div>

        <div className="app-subcard mt-4 space-y-2.5 p-4">
          <div>
            <p className="text-xs font-extrabold uppercase text-indigo-700 dark:text-indigo-300">{t('modules.title')}</p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">{t('modules.subtitle')}</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {([
              { key: 'familyCare', label: t('modules.familyCare') },
              { key: 'elderCare', label: t('modules.elderCare') },
              { key: 'childCare', label: t('modules.childCare') },
              { key: 'circleCrm', label: t('modules.circleCrm') },
              { key: 'wellness', label: t('modules.wellness') },
              { key: 'finance', label: t('modules.finance') },
            ] as const).map((m) => (
              <label key={m.key} className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-800 dark:border-slate-700 dark:text-slate-100">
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

        <label className="app-subcard mt-5 flex cursor-pointer items-center gap-3 p-3.5">
          <input
            type="checkbox"
            checked={starterRoutines}
            onChange={(e) => setStarterRoutines(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
            {t('onboarding.starterRoutines')}
          </span>
        </label>

        <div className="mt-6 flex justify-end">
          <button type="button" disabled={loading} onClick={handleComplete} className="ui-btn-primary h-11 px-6 text-sm">
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('onboarding.launchBtn')}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
