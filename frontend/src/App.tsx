import React, { Suspense, useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { AuthProvider, useAuth } from './app/AuthContext';
import { SiteConfigProvider, useSiteConfig } from './app/SiteConfigContext';
import { ThemeProvider } from './app/ThemeContext';
import { AppShell } from './layouts/AppShell';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './features/auth/AuthPages';
import { BrandLogo } from './components/ui/BrandLogo';
import { PageSkeleton } from './components/ui/PageLoader';
import { bindNativeBackButton, ensureNativeAlarmPermissions, isNativeApp } from './utils/nativeBridge';

const OnboardingPage = React.lazy(() =>
  import('./features/onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const DashboardPage = React.lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ChatPage = React.lazy(() =>
  import('./features/chat/ChatPage').then((m) => ({ default: m.ChatPage }))
);
const RemindersPage = React.lazy(() =>
  import('./features/reminders/RemindersPage').then((m) => ({ default: m.RemindersPage }))
);
const TasksPage = React.lazy(() =>
  import('./features/tasks/TasksPage').then((m) => ({ default: m.TasksPage }))
);
const CalendarPage = React.lazy(() =>
  import('./features/tasks/CalendarPage').then((m) => ({ default: m.CalendarPage }))
);
const FinancePage = React.lazy(() =>
  import('./features/finance/FinancePage').then((m) => ({ default: m.FinancePage }))
);
const DebtsPage = React.lazy(() =>
  import('./features/debts/DebtsPage').then((m) => ({ default: m.DebtsPage }))
);
const RoutinesPage = React.lazy(() =>
  import('./features/routines/RoutinesPage').then((m) => ({ default: m.RoutinesPage }))
);
const MedicinesPage = React.lazy(() =>
  import('./features/medicines/MedicinesPage').then((m) => ({ default: m.MedicinesPage }))
);
const NotesMemoryPage = React.lazy(() =>
  import('./features/notes/NotesMemoryPage').then((m) => ({ default: m.NotesMemoryPage }))
);
const MobileHubPage = React.lazy(() =>
  import('./features/mobile/MobileHubPage').then((m) => ({ default: m.MobileHubPage }))
);
const SettingsPage = React.lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const FamilyCarePage = React.lazy(() =>
  import('./features/family/FamilyCarePage').then((m) => ({ default: m.FamilyCarePage }))
);
const CareTapPage = React.lazy(() =>
  import('./features/family/CareTapPage').then((m) => ({ default: m.CareTapPage }))
);
const CirclePage = React.lazy(() =>
  import('./features/circle/CirclePage').then((m) => ({ default: m.CirclePage }))
);
const WellnessPage = React.lazy(() =>
  import('./features/wellness/WellnessPage').then((m) => ({ default: m.WellnessPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 15_000 },
  },
});

function AppEntryGate() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="app-backdrop flex min-h-screen flex-col items-center justify-center gap-4">
        <BrandLogo variant="icon" alt="Digidoost" className="h-16 w-16 animate-pulse" />
        <div className="h-7 w-7 animate-spin rounded-full border-[3px] border-indigo-600 border-t-transparent" />
      </div>
    );
  }
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="app-backdrop flex min-h-screen flex-col items-center justify-center gap-4">
        <BrandLogo variant="icon" alt="Digidoost" className="h-16 w-16 animate-pulse" />
        <div className="h-7 w-7 animate-spin rounded-full border-[3px] border-indigo-600 border-t-transparent" />
      </div>
    );
  }
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function ProtectedAppPage({
  children,
  requiredFeature,
}: {
  children: React.ReactNode;
  requiredFeature?: string;
}) {
  return (
    <ProtectedRoute>
      <AppShell>
        <Suspense fallback={<PageSkeleton />}>
          {requiredFeature ? <FeatureGate feature={requiredFeature}>{children}</FeatureGate> : children}
        </Suspense>
      </AppShell>
    </ProtectedRoute>
  );
}

function FeatureGate({ feature, children }: { feature: string; children: React.ReactNode }) {
  const { user } = useAuth();
  const isLocked = user?.entitlements?.features?.[feature] === false;
  if (!isLocked) return <>{children}</>;

  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="app-card space-y-4 border-2 border-amber-300/80 p-6 text-center dark:border-amber-700/70">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Financial Wallet Locked (Free Plan)
        </h2>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Personal Finance, Khata, Budgets &amp; Debts Ledger are locked on the Free plan. Upgrade to a paid plan or ask Admin to unlock Financial Wallet for your account.
        </p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Link to="/settings" className="ui-btn-primary h-10 px-5 text-xs">
            View Plans &amp; Unlock
          </Link>
          <Link to="/circle" className="ui-btn-secondary h-10 px-4 text-xs">
            Friend &amp; Family Relationship
          </Link>
        </div>
      </div>
    </div>
  );
}

function MaintenanceBannerGate({ children }: { children: React.ReactNode }) {
  const { settings } = useSiteConfig();
  const isCareTap = typeof window !== 'undefined' && window.location.pathname.startsWith('/care-tap/');
  if (settings?.maintenanceMode && !isCareTap) {
    return (
      <div className="app-backdrop flex min-h-screen items-center justify-center p-6">
        <div className="app-card max-w-md space-y-3 p-8 text-center">
          <BrandLogo variant="full" alt={settings.appName} className="mx-auto mb-2 h-28 w-auto" />
          <p className="text-sm font-bold text-amber-600 dark:text-amber-400">Scheduled Maintenance in Progress</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {settings.maintenanceMessage || 'We are upgrading your workspace and will be back shortly.'}
          </p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export function App() {
  useEffect(() => {
    if (!isNativeApp()) return;
    bindNativeBackButton();
    void ensureNativeAlarmPermissions();
  }, []);

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <SiteConfigProvider>
          <AuthProvider>
            <MaintenanceBannerGate>
              <BrowserRouter>
                <Routes>
                  {/* Pure Web-App Entry: redirects signed-in users into PA hub, or shows compact App Lock Screen */}
                  <Route path="/" element={<AppEntryGate />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/verify-email" element={<VerifyEmailPage />} />
                  <Route
                    path="/care-tap/:token"
                    element={
                      <Suspense fallback={<div className="app-backdrop min-h-screen p-6"><PageSkeleton /></div>}>
                        <CareTapPage />
                      </Suspense>
                    }
                  />

                  <Route
                    path="/onboarding"
                    element={
                      <ProtectedRoute>
                        <Suspense fallback={<div className="app-backdrop min-h-screen p-6"><PageSkeleton /></div>}>
                          <OnboardingPage />
                        </Suspense>
                      </ProtectedRoute>
                    }
                  />

                  <Route path="/dashboard" element={<ProtectedAppPage><DashboardPage /></ProtectedAppPage>} />
                  <Route path="/chat" element={<ProtectedAppPage><ChatPage /></ProtectedAppPage>} />
                  <Route path="/mobile-hub" element={<ProtectedAppPage><MobileHubPage /></ProtectedAppPage>} />
                  <Route path="/reminders" element={<ProtectedAppPage><RemindersPage /></ProtectedAppPage>} />
                  <Route path="/tasks" element={<ProtectedAppPage><TasksPage /></ProtectedAppPage>} />
                  <Route path="/calendar" element={<ProtectedAppPage><CalendarPage /></ProtectedAppPage>} />
                  <Route path="/finance" element={<ProtectedAppPage requiredFeature="finance"><FinancePage /></ProtectedAppPage>} />
                  <Route path="/debts" element={<ProtectedAppPage requiredFeature="finance"><DebtsPage /></ProtectedAppPage>} />
                  <Route path="/routines" element={<ProtectedAppPage><RoutinesPage /></ProtectedAppPage>} />
                  <Route path="/medicines" element={<ProtectedAppPage><MedicinesPage /></ProtectedAppPage>} />
                  <Route path="/notes" element={<ProtectedAppPage><NotesMemoryPage /></ProtectedAppPage>} />
                  <Route path="/diary" element={<ProtectedAppPage><NotesMemoryPage defaultTab="diary" /></ProtectedAppPage>} />
                  <Route path="/family-care" element={<ProtectedAppPage><FamilyCarePage /></ProtectedAppPage>} />
                  <Route path="/circle" element={<ProtectedAppPage><CirclePage /></ProtectedAppPage>} />
                  <Route path="/wellness" element={<ProtectedAppPage><WellnessPage /></ProtectedAppPage>} />
                  <Route path="/settings" element={<ProtectedAppPage><SettingsPage /></ProtectedAppPage>} />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </BrowserRouter>
            </MaintenanceBannerGate>
          </AuthProvider>
        </SiteConfigProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
