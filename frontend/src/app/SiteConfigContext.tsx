import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import i18n from '../i18n';
import { api } from '../services/api';

export interface NavItemConfig {
  id: string;
  to: string;
  group: 'companion' | 'family' | 'circle' | 'wellness' | 'money' | 'system';
  labelEn: string;
  labelBn: string;
  labelHi: string;
  visible: boolean;
  pinMobile: boolean;
  requiredFeature?: string | null;
  sortOrder: number;
}

export interface DashboardPhraseItem {
  id: string;
  textEn: string;
  textBn: string;
  textHi: string;
  author: string;
  tag: string;
  isActive: boolean;
}

export interface FeatureHighlightItem {
  id: string;
  titleEn: string;
  titleBn: string;
  titleHi: string;
  descEn: string;
  descBn: string;
  descHi: string;
  to: string;
  badge: string;
  isActive: boolean;
}

export interface HeroConfig {
  eyebrowEn: string;
  eyebrowBn: string;
  eyebrowHi: string;
  titleEn: string;
  titleBn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleBn: string;
  subtitleHi: string;
  phrasesTitleEn: string;
  phrasesTitleBn: string;
  phrasesTitleHi: string;
  quickHubTitleEn: string;
  quickHubTitleBn: string;
  quickHubTitleHi: string;
}

export interface PublicSiteSettings {
  appName: string;
  appBadge: string;
  tagline: string;
  footerText: string;
  primaryColor: string;
  secondaryColor: string;
  defaultLocale: 'en' | 'bn' | 'hi';
  defaultTheme: 'light' | 'dark';
  supportEmail?: string | null;
  supportPhone?: string | null;
  supportWhatsapp?: string | null;
  upiId: string;
  upiPayeeName: string;
  qrNote?: string | null;
  gracePeriodDays: number;
  globalCommissionRatePct: number;
  allowDirectSelfUpgrade: boolean;
  maintenanceMode: boolean;
  maintenanceMessage?: string | null;
  navConfig: NavItemConfig[];
  uiTextOverrides: { en?: Record<string, string>; bn?: Record<string, string>; hi?: Record<string, string> };
  starterCategories: Array<{ name: string; type: string; color: string; icon: string }>;
  dashboardQuickChips: string[];
  dashboardPhrases?: DashboardPhraseItem[];
  featureHighlights?: FeatureHighlightItem[];
  heroConfig?: HeroConfig | null;
  aiStatus?: {
    configured: boolean;
    defaultLabel?: string | null;
    defaultModel?: string | null;
    providers: Array<{ id: string; provider: string; label: string; modelName: string; isDefault: boolean }>;
  };
  integrationsStatus?: {
    emailConfigured: boolean;
    whatsappApiConfigured: boolean;
    smsGatewayConfigured: boolean;
    razorpayConfigured: boolean;
  };
}

export interface PublicPlanConfig {
  id: string;
  code: string;
  name: string;
  tagline?: string | null;
  priceInr: number;
  priceInrFormatted: string;
  durationMonths: number | null;
  durationLabel: string;
  isLifetime: boolean;
  isTrial: boolean;
  isPopular: boolean;
  maxAlarmDates: number;
  maxFamilyProfiles: number;
  maxShareMembers: number;
  maxReceipts: number;
  commissionRatePct: number;
  features: Record<string, boolean>;
  highlights: string[];
}

export interface PublicAnnouncement {
  id: string;
  title: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'promo';
  targetAudience: 'ALL' | 'TRIAL' | 'PAID' | 'EXPIRED';
  ctaLabel?: string | null;
  ctaUrl?: string | null;
}

interface SiteConfigContextValue {
  settings: PublicSiteSettings | null;
  plans: PublicPlanConfig[];
  announcements: PublicAnnouncement[];
  isLoading: boolean;
  refreshConfig: () => Promise<void>;
}

const SiteConfigContext = createContext<SiteConfigContextValue>({
  settings: null,
  plans: [],
  announcements: [],
  isLoading: false,
  refreshConfig: async () => undefined,
});

function expandDottedOverrides(flat: Record<string, string>): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(flat)) {
    const parts = rawKey.split('.').filter(Boolean);
    if (parts.length === 0) continue;
    let cursor: Record<string, unknown> = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (!cursor[k] || typeof cursor[k] !== 'object') cursor[k] = {};
      cursor = cursor[k] as Record<string, unknown>;
    }
    cursor[parts[parts.length - 1]] = value;
  }
  return root;
}

export function SiteConfigProvider({ children }: { children: React.ReactNode }) {
  const [appliedVersion, setAppliedVersion] = useState('');

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['public-site-config'],
    queryFn: async () => {
      const res = await api.get('/public/site-config');
      return res.data.data as {
        settings: PublicSiteSettings;
        plans: PublicPlanConfig[];
        announcements: PublicAnnouncement[];
      };
    },
    staleTime: 10_000,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const settings = data?.settings ?? null;

  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    if (settings.primaryColor) root.style.setProperty('--brand-primary', settings.primaryColor);
    if (settings.secondaryColor) root.style.setProperty('--brand-secondary', settings.secondaryColor);
    document.title = settings.tagline ? `${settings.appName} — ${settings.tagline}` : settings.appName;

    const overrides = settings.uiTextOverrides || {};
    const sig = JSON.stringify(overrides);
    if (sig !== appliedVersion) {
      (['en', 'bn', 'hi'] as const).forEach((lng) => {
        const flat = overrides[lng];
        if (flat && Object.keys(flat).length > 0) {
          i18n.addResourceBundle(lng, 'translation', expandDottedOverrides(flat), true, true);
        }
      });
      setAppliedVersion(sig);
    }
  }, [settings, appliedVersion]);

  const refreshConfig = async () => {
    await refetch();
  };

  return (
    <SiteConfigContext.Provider
      value={{
        settings,
        plans: data?.plans ?? [],
        announcements: data?.announcements ?? [],
        isLoading,
        refreshConfig,
      }}
    >
      {children}
    </SiteConfigContext.Provider>
  );
}

export function useSiteConfig() {
  return useContext(SiteConfigContext);
}
