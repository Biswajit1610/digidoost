import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { ChatPage } from './features/chat/ChatPage';
import { RemindersPage } from './features/reminders/RemindersPage';
import { TasksPage } from './features/tasks/TasksPage';
import { CalendarPage } from './features/tasks/CalendarPage';
import { FinancePage } from './features/finance/FinancePage';
import { DebtsPage } from './features/debts/DebtsPage';
import { RoutinesPage } from './features/routines/RoutinesPage';
import { MedicinesPage } from './features/medicines/MedicinesPage';
import { NotesMemoryPage } from './features/notes/NotesMemoryPage';
import { MobileHubPage } from './features/mobile/MobileHubPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { FamilyCarePage } from './features/family/FamilyCarePage';
import { CareTapPage } from './features/family/CareTapPage';
import { CirclePage } from './features/circle/CirclePage';
import { WellnessPage } from './features/wellness/WellnessPage';
import { BrandLogo } from './components/ui/BrandLogo';
import { bindNativeBackButton, ensureNativeAlarmPermissions, isNativeApp } from './utils/nativeBridge';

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

function ProtectedAppPage({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <AppShell>{children}</AppShell>
    </ProtectedRoute>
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
                  <Route path="/care-tap/:token" element={<CareTapPage />} />

                  <Route
                    path="/onboarding"
                    element={
                      <ProtectedRoute>
                        <OnboardingPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="/dashboard" element={<ProtectedAppPage><DashboardPage /></ProtectedAppPage>} />
                  <Route path="/chat" element={<ProtectedAppPage><ChatPage /></ProtectedAppPage>} />
                  <Route path="/mobile-hub" element={<ProtectedAppPage><MobileHubPage /></ProtectedAppPage>} />
                  <Route path="/reminders" element={<ProtectedAppPage><RemindersPage /></ProtectedAppPage>} />
                  <Route path="/tasks" element={<ProtectedAppPage><TasksPage /></ProtectedAppPage>} />
                  <Route path="/calendar" element={<ProtectedAppPage><CalendarPage /></ProtectedAppPage>} />
                  <Route path="/finance" element={<ProtectedAppPage><FinancePage /></ProtectedAppPage>} />
                  <Route path="/debts" element={<ProtectedAppPage><DebtsPage /></ProtectedAppPage>} />
                  <Route path="/routines" element={<ProtectedAppPage><RoutinesPage /></ProtectedAppPage>} />
                  <Route path="/medicines" element={<ProtectedAppPage><MedicinesPage /></ProtectedAppPage>} />
                  <Route path="/notes" element={<ProtectedAppPage><NotesMemoryPage /></ProtectedAppPage>} />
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
