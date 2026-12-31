import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useSiteConfig } from '../../app/SiteConfigContext';
import { useTheme } from '../../app/ThemeContext';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { InstallAppPrompt } from '../../components/ui/InstallAppPrompt';
import { detectBrowserTimezone } from '../../utils/format';

function AppAuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { settings } = useSiteConfig();
  const { t, i18n } = useTranslation();

  return (
    <div className="app-backdrop flex min-h-screen w-full flex-col justify-between px-4 py-5 sm:px-6">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandLogo variant="icon" alt={settings?.appName || t('app.name')} className="h-10 w-10 shrink-0" />
          <div>
            <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              {settings?.appName || t('app.name')}
            </span>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {settings?.tagline || t('app.tagline')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
            {[
              { code: 'en', label: 'EN' },
              { code: 'bn', label: 'BN' },
              { code: 'hi', label: 'HI' },
            ].map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => void i18n.changeLanguage(l.code)}
                className={`rounded-lg px-2 py-1 transition ${
                  i18n.language.startsWith(l.code)
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className="ui-btn-secondary h-9 w-9 p-0">
            {resolvedTheme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
          </button>
        </div>
      </header>

      <main className="mx-auto my-6 w-full max-w-md">
        <div className="app-card p-6 sm:p-8">
          <div className="mb-4 flex justify-center border-b border-slate-200/80 pb-4 dark:border-slate-800">
            <BrandLogo variant="full" alt={settings?.appName || t('app.name')} className="h-32 w-auto sm:h-36" />
          </div>
          <div className="mb-5 flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200 dark:bg-indigo-950/70 dark:text-indigo-300 dark:ring-indigo-800">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">{title}</h1>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>
            </div>
          </div>
          {children}
        </div>
        <div className="mt-4">
          <InstallAppPrompt variant="card" />
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
        {settings?.footerText || t('app.mobileFooter')}
      </footer>
    </div>
  );
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const registerSchema = z.object({
  displayName: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  currency: z.string().min(3).max(10).default('INR'),
  referralCode: z.string().trim().max(24).optional(),
});

const forgotSchema = z.object({ email: z.string().email('Enter a valid email address') });
const resetSchema = z.object({
  token: z.string().min(10, 'Enter the reset token'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

const labelCls = 'mb-1.5 block text-xs font-bold tracking-wide text-slate-700 dark:text-slate-200';

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setAuthSession } = useAuth();
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (values: z.infer<typeof loginSchema>) => {
    setError(null);
    try {
      const res = await api.post('/auth/login', values);
      const { user, tokens } = res.data.data;
      setAuthSession(user, tokens);
      navigate(user.onboardingCompleted ? '/dashboard' : '/onboarding');
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <AppAuthFrame title={t('auth.loginTitle')} subtitle={t('auth.loginSubtitle')}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
            {error}
          </div>
        )}

        <div>
          <label className={labelCls}>{t('auth.email')}</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input type="email" autoComplete="email" placeholder={t('auth.emailPlaceholder')} className="ui-input pl-10" {...register('email')} />
          </div>
          {errors.email && <p className="mt-1 text-xs font-medium text-rose-500">{errors.email.message}</p>}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-bold tracking-wide text-slate-700 dark:text-slate-200">{t('auth.password')}</label>
            <Link to="/forgot-password" className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              {t('auth.forgotPassword')}
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              type={showPwd ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder={t('auth.passwordPlaceholder')}
              className="ui-input pl-10 pr-11"
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:text-slate-300"
            >
              {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && <p className="mt-1 text-xs font-medium text-rose-500">{errors.password.message}</p>}
        </div>

        <button type="submit" disabled={isSubmitting} className="ui-btn-primary h-11 w-full text-sm">
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {t('auth.signInBtn')}
          <ArrowRight className="h-4 w-4" />
        </button>

        <p className="pt-2 text-center text-sm text-slate-600 dark:text-slate-300">
          {t('auth.newUser')}{' '}
          <Link to="/register" className="font-bold text-indigo-600 hover:underline dark:text-indigo-400">
            {t('auth.createAccountLink')}
          </Link>
        </p>
      </form>
    </AppAuthFrame>
  );
}

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { setAuthSession } = useAuth();
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { currency: 'INR' },
  });

  const onSubmit = async (values: z.infer<typeof registerSchema>) => {
    setError(null);
    try {
      const res = await api.post('/auth/register', {
        ...values,
        timezone: detectBrowserTimezone() || 'Asia/Kolkata',
        locale: i18n.language?.slice(0, 2) || 'en',
      });
      const { user, tokens } = res.data.data;
      setAuthSession(user, tokens);
      navigate('/onboarding');
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <AppAuthFrame title={t('auth.registerTitle')} subtitle={t('auth.registerSubtitle')}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
            {error}
          </div>
        )}

        <div>
          <label className={labelCls}>{t('auth.fullName')}</label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input type="text" autoComplete="name" placeholder={t('auth.fullNamePlaceholder')} className="ui-input pl-10" {...register('displayName')} />
          </div>
          {errors.displayName && <p className="mt-1 text-xs font-medium text-rose-500">{errors.displayName.message}</p>}
        </div>

        <div>
          <label className={labelCls}>{t('auth.email')}</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input type="email" autoComplete="email" placeholder={t('auth.emailPlaceholder')} className="ui-input pl-10" {...register('email')} />
          </div>
          {errors.email && <p className="mt-1 text-xs font-medium text-rose-500">{errors.email.message}</p>}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>{t('auth.password')}</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
              <input
                type={showPwd ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={t('auth.passwordPlaceholder')}
                className="ui-input pl-10 pr-11"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-300"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && <p className="mt-1 text-xs font-medium text-rose-500">{errors.password.message}</p>}
          </div>

          <div>
            <label className={labelCls}>{t('auth.currency')}</label>
            <select className="ui-select" {...register('currency')}>
              <option value="INR">INR (Rs)</option>
              <option value="BDT">BDT (Tk)</option>
              <option value="USD">USD ($)</option>
            </select>
          </div>
        </div>

        <div>
          <label className={labelCls}>{t('plan.yourCode')} (Optional)</label>
          <input type="text" placeholder="DG-XXXXXX" className="ui-input uppercase" {...register('referralCode')} />
        </div>

        <button type="submit" disabled={isSubmitting} className="ui-btn-primary h-11 w-full text-sm">
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {t('auth.createAccountBtn')}
          <ArrowRight className="h-4 w-4" />
        </button>

        <p className="pt-2 text-center text-sm text-slate-600 dark:text-slate-300">
          {t('auth.alreadyHave')}{' '}
          <Link to="/login" className="font-bold text-indigo-600 hover:underline dark:text-indigo-400">
            {t('auth.loginLink')}
          </Link>
        </p>
      </form>
    </AppAuthFrame>
  );
}

export function ForgotPasswordPage() {
  const [sentInfo, setSentInfo] = useState<{ devResetToken?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
  });

  const onSubmit = async (values: z.infer<typeof forgotSchema>) => {
    setError(null);
    try {
      const res = await api.post('/auth/forgot-password', values);
      setSentInfo(res.data.data);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <AppAuthFrame title="Reset Password" subtitle="Enter your registered email to receive a reset link or token.">
      {sentInfo ? (
        <div className="space-y-4">
          <div className="app-subcard flex items-start gap-3 p-4 text-xs text-slate-800 dark:text-slate-100">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-bold">Password reset request processed.</p>
              {sentInfo.devResetToken && (
                <p className="mt-2 break-all rounded bg-slate-200 p-2 font-mono text-[11px] dark:bg-slate-900">
                  Dev token: {sentInfo.devResetToken}
                </p>
              )}
            </div>
          </div>
          <Link
            to={sentInfo.devResetToken ? `/reset-password?token=${sentInfo.devResetToken}` : '/reset-password'}
            className="ui-btn-primary h-11 w-full text-sm"
          >
            Open Reset Page
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">{error}</div>}
          <div>
            <label className={labelCls}>Email</label>
            <input type="email" placeholder="you@example.com" className="ui-input" {...register('email')} />
            {errors.email && <p className="mt-1 text-xs text-rose-500">{errors.email.message}</p>}
          </div>
          <button type="submit" disabled={isSubmitting} className="ui-btn-primary h-11 w-full text-sm">
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Send Reset Link
          </button>
          <p className="text-center text-xs">
            <Link to="/login" className="font-bold text-indigo-600 hover:underline dark:text-indigo-400">
              Back to Sign In
            </Link>
          </p>
        </form>
      )}
    </AppAuthFrame>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { token: params.get('token') || '' },
  });

  const onSubmit = async (values: z.infer<typeof resetSchema>) => {
    setError(null);
    try {
      await api.post('/auth/reset-password', values);
      setDone(true);
      setTimeout(() => navigate('/login'), 1200);
    } catch (err) {
      setError(extractApiError(err));
    }
  };

  return (
    <AppAuthFrame title="Set New Password" subtitle="Choose a strong password for your account.">
      {done ? (
        <div className="rounded-xl bg-emerald-100 p-4 text-sm font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          Password updated! Redirecting to login...
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">{error}</div>}
          <div>
            <label className={labelCls}>Reset Token</label>
            <input type="text" className="ui-input" {...register('token')} />
            {errors.token && <p className="mt-1 text-xs text-rose-500">{errors.token.message}</p>}
          </div>
          <div>
            <label className={labelCls}>New Password</label>
            <input type="password" className="ui-input" {...register('newPassword')} />
            {errors.newPassword && <p className="mt-1 text-xs text-rose-500">{errors.newPassword.message}</p>}
          </div>
          <button type="submit" disabled={isSubmitting} className="ui-btn-primary h-11 w-full text-sm">
            {isSubmitting ? 'Updating...' : 'Save Password'}
          </button>
        </form>
      )}
    </AppAuthFrame>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') || '');
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const { refreshUser } = useAuth();

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/verify-email', { token });
      await refreshUser();
      setStatus('success');
      setMessage('Your email has been verified cleanly!');
    } catch (err) {
      setStatus('error');
      setMessage(extractApiError(err));
    }
  };

  return (
    <AppAuthFrame title="Verify Email" subtitle="Paste your verification token to enable email alerts.">
      <form onSubmit={handleVerify} className="space-y-4">
        {status !== 'idle' && (
          <div className={`rounded-xl p-3 text-xs font-bold ${status === 'success' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'}`}>
            {message}
          </div>
        )}
        <input type="text" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste verification token" className="ui-input" />
        <button type="submit" className="ui-btn-primary h-11 w-full text-sm">Verify Email</button>
        <p className="text-center text-xs">
          <Link to="/dashboard" className="font-bold text-indigo-600 hover:underline dark:text-indigo-400">
            Back to App
          </Link>
        </p>
      </form>
    </AppAuthFrame>
  );
}
