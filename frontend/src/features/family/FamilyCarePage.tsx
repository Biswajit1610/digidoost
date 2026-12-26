import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Copy,
  HeartPulse,
  Lock,
  MessageCircle,
  Phone,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { loadOfflineSnapshot, queueOfflineTap, saveOfflineSnapshot } from '../../utils/offlineVault';
import { DEFAULT_ENABLED_MODULES } from '../../types';

interface FamilyProfile {
  id: string;
  name: string;
  roleType: 'ELDER' | 'PARENT' | 'CHILD' | 'SPOUSE';
  ageGroup?: string | null;
  phone?: string | null;
  whatsappNumber?: string | null;
  emergencySosPhone?: string | null;
  isSosPrimary: boolean;
  schoolOrClinic?: string | null;
  allergiesOrNotes?: string | null;
  zeroUiToken: string;
  zeroUiEnabled: boolean;
}

interface CareItem {
  id: string;
  profileId?: string | null;
  itemType: 'MEDICATION' | 'DOCTOR_VISIT' | 'VACCINATION' | 'SCHOOL' | 'TASK' | 'GROCERY';
  title: string;
  scheduleTime?: string | null;
  dueDate?: string | null;
  assignedToName?: string | null;
  visibilityScope: 'CAREGIVER_ONLY' | 'SHARED_ALL';
  status: string;
  lastTakenAt?: string | null;
  lastTapChannel?: string | null;
  notes?: string | null;
  profile?: { id: string; name: string; roleType: string; zeroUiToken?: string; whatsappNumber?: string | null; phone?: string | null } | null;
  sharedByName?: string;
  viewerRole?: string;
}

interface ShareMember {
  id: string;
  memberEmail: string;
  memberName: string;
  role: 'CAREGIVER' | 'SPOUSE' | 'DEPENDENT' | 'CHILD';
  canViewMedical: boolean;
  canViewTasks: boolean;
  inviteStatus: string;
}

interface VaultEntry {
  id: string;
  title: string;
  recordType: 'PRESCRIPTION' | 'LAB_REPORT' | 'VACCINE_CERT' | 'EMERGENCY_NOTE';
  secretDetails: string;
  summaryHint?: string | null;
  recordedAt: string;
  encryptionAlgorithm: string;
  profile?: { id: string; name: string; roleType: string } | null;
}

interface OverviewPayload {
  profiles: FamilyProfile[];
  items: CareItem[];
  sharedItems: CareItem[];
  members: ShareMember[];
  sosContacts: Array<{ id: string; name: string; roleType: string; sosPhone: string; isPrimary: boolean }>;
}

export function FamilyCarePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();

  const modules = { ...DEFAULT_ENABLED_MODULES, ...(user?.preferences?.enabledModules || {}) };
  const [tab, setTab] = useState<'care' | 'profiles' | 'sharing' | 'vault'>('care');
  const [offlineData, setOfflineData] = useState<OverviewPayload | null>(null);
  const [isOfflineMode, setIsOfflineMode] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [profileModal, setProfileModal] = useState(false);
  const [itemModal, setItemModal] = useState(false);
  const [shareModal, setShareModal] = useState(false);
  const [vaultModal, setVaultModal] = useState(false);

  const [profileForm, setProfileForm] = useState({
    name: '',
    roleType: 'ELDER' as 'ELDER' | 'PARENT' | 'CHILD' | 'SPOUSE',
    ageGroup: '',
    phone: '',
    emergencySosPhone: '',
    isSosPrimary: true,
    schoolOrClinic: '',
    allergiesOrNotes: '',
    zeroUiEnabled: true,
  });

  const [itemForm, setItemForm] = useState({
    profileId: '',
    itemType: 'MEDICATION' as 'MEDICATION' | 'DOCTOR_VISIT' | 'VACCINATION' | 'SCHOOL' | 'TASK' | 'GROCERY',
    title: '',
    scheduleTime: '20:00',
    assignedToName: '',
    visibilityScope: 'CAREGIVER_ONLY' as 'CAREGIVER_ONLY' | 'SHARED_ALL',
    notes: '',
    createAlarm: true,
  });

  const [shareForm, setShareForm] = useState({
    memberName: '',
    memberEmail: '',
    role: 'SPOUSE' as 'CAREGIVER' | 'SPOUSE' | 'DEPENDENT' | 'CHILD',
    canViewMedical: false,
    canViewTasks: true,
  });

  const [vaultForm, setVaultForm] = useState({
    profileId: '',
    title: '',
    recordType: 'PRESCRIPTION' as 'PRESCRIPTION' | 'LAB_REPORT' | 'VACCINE_CERT' | 'EMERGENCY_NOTE',
    secretDetails: '',
  });

  useEffect(() => {
    const syncOnline = () => setIsOfflineMode(!navigator.onLine);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    loadOfflineSnapshot<OverviewPayload>('family_care_overview').then((snap) => {
      if (snap?.data) setOfflineData(snap.data);
    });
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  const { data: liveOverview } = useQuery({
    queryKey: ['family-care-overview'],
    queryFn: async () => {
      const res = await api.get('/family-care/overview');
      const payload = res.data.data as OverviewPayload;
      await saveOfflineSnapshot('family_care_overview', payload);
      return payload;
    },
  });

  const { data: vaultItems = [] } = useQuery({
    queryKey: ['family-health-vault'],
    enabled: tab === 'vault',
    queryFn: async () => (await api.get('/family-care/vault')).data.data.items as VaultEntry[],
  });

  const overview = liveOverview || offlineData;
  const profiles = (overview?.profiles ?? []).filter((p) => {
    if (!modules.elderCare && (p.roleType === 'ELDER' || p.roleType === 'PARENT')) return false;
    if (!modules.childCare && p.roleType === 'CHILD') return false;
    return true;
  });

  const addProfileMutation = useMutation({
    mutationFn: async () =>
      api.post('/family-care/profiles', {
        ...profileForm,
        phone: profileForm.phone || null,
        emergencySosPhone: profileForm.emergencySosPhone || profileForm.phone || null,
      }),
    onSuccess: () => {
      setProfileModal(false);
      setProfileForm({
        name: '',
        roleType: 'ELDER',
        ageGroup: '',
        phone: '',
        emergencySosPhone: '',
        isSosPrimary: true,
        schoolOrClinic: '',
        allergiesOrNotes: '',
        zeroUiEnabled: true,
      });
      setError(null);
      qc.invalidateQueries({ queryKey: ['family-care-overview'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const addItemMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/family-care/items', {
        ...itemForm,
        profileId: itemForm.profileId || null,
        assignedToName: itemForm.assignedToName || null,
        notes: itemForm.notes || null,
      });
    },
    onSuccess: () => {
      setItemModal(false);
      setItemForm({
        profileId: '',
        itemType: 'MEDICATION',
        title: '',
        scheduleTime: '20:00',
        assignedToName: '',
        visibilityScope: 'CAREGIVER_ONLY',
        notes: '',
        createAlarm: true,
      });
      setNotice(t('familyCare.itemSaved'));
      qc.invalidateQueries({ queryKey: ['family-care-overview'] });
      qc.invalidateQueries({ queryKey: ['reminders'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const toggleItemStatus = async (itemId: string, status: 'COMPLETED' | 'PENDING') => {
    if (!navigator.onLine) {
      await queueOfflineTap({
        endpoint: `/family-care/items/${itemId}/status`,
        method: 'POST',
        payload: { status },
      });
      setNotice('Offline: Update queued and will sync automatically when online.');
      return;
    }
    await api.post(`/family-care/items/${itemId}/status`, { status });
    qc.invalidateQueries({ queryKey: ['family-care-overview'] });
  };

  const notifyElder = async (itemId: string, channel: 'ZERO_UI_LINK' | 'WHATSAPP' | 'SMS' | 'VOICE_CALL') => {
    const res = await api.post(`/family-care/items/${itemId}/notify-elder`, {
      channel,
      baseUrl: window.location.origin,
    });
    const d = res.data.data as {
      deliveryNote: string;
      zeroUiUrl: string;
      waUrl?: string | null;
      smsUrl?: string | null;
      telUrl?: string | null;
    };
    if (d.zeroUiUrl && channel === 'ZERO_UI_LINK') {
      await navigator.clipboard?.writeText(d.zeroUiUrl);
      setNotice(`${t('familyCare.zeroUiCopied')}: ${d.zeroUiUrl}`);
    } else if (channel === 'WHATSAPP' && d.waUrl) {
      window.open(d.waUrl, '_blank', 'noreferrer');
      setNotice(d.deliveryNote);
    } else if (channel === 'SMS' && d.smsUrl) {
      window.location.href = d.smsUrl;
      setNotice(d.deliveryNote);
    } else {
      setNotice(d.deliveryNote);
    }
  };

  const addMemberMutation = useMutation({
    mutationFn: async () => api.post('/family-care/members', shareForm),
    onSuccess: () => {
      setShareModal(false);
      setShareForm({ memberName: '', memberEmail: '', role: 'SPOUSE', canViewMedical: false, canViewTasks: true });
      qc.invalidateQueries({ queryKey: ['family-care-overview'] });
      setNotice(t('familyCare.memberInvited'));
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const addVaultMutation = useMutation({
    mutationFn: async () =>
      api.post('/family-care/vault', {
        ...vaultForm,
        profileId: vaultForm.profileId || null,
      }),
    onSuccess: () => {
      setVaultModal(false);
      setVaultForm({ profileId: '', title: '', recordType: 'PRESCRIPTION', secretDetails: '' });
      qc.invalidateQueries({ queryKey: ['family-health-vault'] });
      setNotice(t('familyCare.vaultSaved'));
    },
    onError: (err) => setError(extractApiError(err)),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('familyCare.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('familyCare.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setProfileModal(true)} className="ui-btn-secondary h-10 text-xs">
            <Plus className="h-4 w-4" /> {t('familyCare.addProfileBtn')}
          </button>
          <button type="button" onClick={() => setItemModal(true)} className="ui-btn-primary h-10 text-xs">
            <Plus className="h-4 w-4" /> {t('familyCare.addItemBtn')}
          </button>
        </div>
      </div>

      {isOfflineMode && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" /> Offline Mode Active — Showing cached Emergency SOS Contacts & Family Care Schedule from IndexedDB.
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline">{t('common.close')}</button>
        </div>
      )}

      {/* Emergency SOS Strip (Always Accessible, Cached Offline) */}
      {(overview?.sosContacts?.length ?? 0) > 0 && (
        <AppCard className="border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              <span className="text-sm font-extrabold text-rose-900 dark:text-rose-200">{t('familyCare.sosTitle')}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {overview!.sosContacts.map((s) => (
                <a
                  key={s.id}
                  href={`tel:${s.sosPhone}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
                >
                  <Phone className="h-3.5 w-3.5" /> {s.name}: {s.sosPhone}
                </a>
              ))}
            </div>
          </div>
        </AppCard>
      )}

      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-300 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'care', label: t('familyCare.tabs.care') },
          { id: 'profiles', label: `${t('familyCare.tabs.profiles')} (${profiles.length})` },
          { id: 'sharing', label: t('familyCare.tabs.sharing') },
          { id: 'vault', label: t('familyCare.tabs.vault') },
        ].map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setTab(tb.id as typeof tab)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === tb.id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {tab === 'care' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(overview?.items ?? []).map((item) => (
              <AppCard key={item.id} className={item.status === 'COMPLETED' ? 'border-emerald-300 dark:border-emerald-700' : ''}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant={item.itemType === 'MEDICATION' || item.itemType === 'VACCINATION' ? 'rose' : 'indigo'}>
                      {item.itemType}
                    </Badge>
                    <Badge variant={item.visibilityScope === 'SHARED_ALL' ? 'teal' : 'neutral'}>
                      {item.visibilityScope === 'SHARED_ALL' ? 'Shared' : 'Caregiver Private'}
                    </Badge>
                  </div>
                  <Badge variant={item.status === 'COMPLETED' ? 'emerald' : 'amber'}>{item.status}</Badge>
                </div>

                <h3 className="mt-3 text-base font-extrabold text-slate-900 dark:text-white">{item.title}</h3>
                <div className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  {item.profile && <p>For: <strong className="text-slate-900 dark:text-white">{item.profile.name}</strong> ({item.profile.roleType})</p>}
                  {item.scheduleTime && <p>Schedule Time: <strong className="text-indigo-600 dark:text-indigo-400">{item.scheduleTime}</strong></p>}
                  {item.assignedToName && <p>Assigned to: <strong>{item.assignedToName}</strong></p>}
                  {item.lastTapChannel && (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Confirmed via {item.lastTapChannel}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-200 pt-3 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => void toggleItemStatus(item.id, item.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                      item.status === 'COMPLETED' ? 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-white' : 'bg-emerald-600 text-white'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> {item.status === 'COMPLETED' ? 'Reset' : t('common.complete')}
                  </button>

                  {item.profile?.zeroUiToken && (
                    <>
                      <button
                        type="button"
                        onClick={() => void notifyElder(item.id, 'ZERO_UI_LINK')}
                        className="ui-btn-secondary h-8 px-2.5 text-[11px]"
                        title="Copy Zero-UI Elder One-Tap Link"
                      >
                        <Copy className="h-3 w-3 text-indigo-600" /> Zero-UI
                      </button>
                      {(item.profile.whatsappNumber || item.profile.phone) && (
                        <button
                          type="button"
                          onClick={() => void notifyElder(item.id, 'WHATSAPP')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white"
                        >
                          <MessageCircle className="h-3 w-3" /> WA Alert
                        </button>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      await api.delete(`/family-care/items/${item.id}`);
                      qc.invalidateQueries({ queryKey: ['family-care-overview'] });
                    }}
                    className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                    aria-label={t('common.delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </AppCard>
            ))}
          </div>

          {(overview?.sharedItems?.length ?? 0) > 0 && (
            <AppCard title="Shared With Me (Family Role Access)">
              <div className="space-y-2">
                {overview!.sharedItems.map((sh) => (
                  <div key={sh.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{sh.title}</p>
                      <p className="text-[11px] text-slate-500">From {sh.sharedByName} • Role: {sh.viewerRole}</p>
                    </div>
                    <Badge variant={sh.status === 'COMPLETED' ? 'emerald' : 'amber'}>{sh.status}</Badge>
                  </div>
                ))}
              </div>
            </AppCard>
          )}
        </div>
      )}

      {tab === 'profiles' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {profiles.map((p) => (
            <AppCard key={p.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{p.name}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{p.roleType}{p.ageGroup ? ` • ${p.ageGroup}` : ''}</p>
                </div>
                {p.zeroUiEnabled && <Badge variant="emerald">Zero-UI Active</Badge>}
              </div>
              {p.schoolOrClinic && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{p.schoolOrClinic}</p>}
              {p.allergiesOrNotes && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{p.allergiesOrNotes}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                {p.zeroUiEnabled && (
                  <a
                    href={`/care-tap/${p.zeroUiToken}`}
                    target="_blank"
                    rel="noreferrer"
                    className="ui-btn-secondary h-8 px-2.5 text-xs"
                  >
                    Open Zero-UI Page
                  </a>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await api.delete(`/family-care/profiles/${p.id}`);
                    qc.invalidateQueries({ queryKey: ['family-care-overview'] });
                  }}
                  className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </AppCard>
          ))}
          {profiles.length === 0 && (
            <div className="col-span-full">
              <EmptyState icon={HeartPulse} title={t('familyCare.tabs.profiles')} description="Add an elder, parent, child, or spouse care profile." />
            </div>
          )}
        </div>
      )}

      {tab === 'sharing' && (
        <AppCard
          title={t('familyCare.sharingTitle')}
          subtitle={t('familyCare.sharingSubtitle')}
          action={
            <button type="button" onClick={() => setShareModal(true)} className="ui-btn-primary h-9 text-xs">
              <Share2 className="h-3.5 w-3.5" /> {t('familyCare.inviteBtn')}
            </button>
          }
        >
          <div className="space-y-2.5">
            {(overview?.members ?? []).map((m) => (
              <div key={m.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <div className="flex items-center gap-3">
                  <Users className="h-4 w-4 text-indigo-600" />
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{m.memberName} ({m.memberEmail})</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Medical Access: {m.canViewMedical ? 'Allowed' : 'Private (Restricted)'} • Shared Tasks: {m.canViewTasks ? 'Allowed' : 'No'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="indigo">{m.role}</Badge>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.delete(`/family-care/members/${m.id}`);
                      qc.invalidateQueries({ queryKey: ['family-care-overview'] });
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {(overview?.members?.length ?? 0) === 0 && (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Invite family members with role-based privacy (e.g., Caregiver, Spouse, Child, Dependent).
              </p>
            )}
          </div>
        </AppCard>
      )}

      {tab === 'vault' && (
        <AppCard
          title={t('familyCare.vaultTitle')}
          subtitle={t('familyCare.vaultSubtitle')}
          action={
            <button type="button" onClick={() => setVaultModal(true)} className="ui-btn-primary h-9 text-xs">
              <Lock className="h-3.5 w-3.5" /> {t('familyCare.addVaultBtn')}
            </button>
          }
        >
          <div className="space-y-3">
            {vaultItems.map((v) => (
              <div key={v.id} className="app-subcard p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">{v.title}</span>
                    <Badge variant="emerald">{v.encryptionAlgorithm}</Badge>
                    <Badge variant="indigo">{v.recordType}</Badge>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.delete(`/family-care/vault/${v.id}`);
                      qc.invalidateQueries({ queryKey: ['family-health-vault'] });
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-100 p-2.5 font-mono text-[11px] text-slate-800 dark:bg-slate-800/80 dark:text-slate-100">
                  {v.secretDetails}
                </p>
              </div>
            ))}
          </div>
        </AppCard>
      )}

      <Modal open={profileModal} onClose={() => setProfileModal(false)} title={t('familyCare.addProfileBtn')}>
        <div className="space-y-3">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-xs text-rose-800">{error}</div>}
          <input type="text" value={profileForm.name} onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })} placeholder="Name (e.g., Father / Mom / Kid)" className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <select value={profileForm.roleType} onChange={(e) => setProfileForm({ ...profileForm, roleType: e.target.value as 'ELDER' | 'PARENT' | 'CHILD' | 'SPOUSE' })} className="ui-select">
              <option value="ELDER">Elder</option>
              <option value="PARENT">Parent</option>
              <option value="CHILD">Child</option>
              <option value="SPOUSE">Spouse</option>
            </select>
            <input type="text" value={profileForm.ageGroup} onChange={(e) => setProfileForm({ ...profileForm, ageGroup: e.target.value })} placeholder="Age (e.g., 68 yrs)" className="ui-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="tel" value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} placeholder="Phone / WhatsApp (+91...)" className="ui-input" />
            <input type="tel" value={profileForm.emergencySosPhone} onChange={(e) => setProfileForm({ ...profileForm, emergencySosPhone: e.target.value })} placeholder="Emergency SOS Number" className="ui-input" />
          </div>
          <input type="text" value={profileForm.schoolOrClinic} onChange={(e) => setProfileForm({ ...profileForm, schoolOrClinic: e.target.value })} placeholder="Clinic / School Name" className="ui-input" />
          <label className="app-subcard flex items-center gap-2 p-2.5 text-xs font-bold">
            <input type="checkbox" checked={profileForm.zeroUiEnabled} onChange={(e) => setProfileForm({ ...profileForm, zeroUiEnabled: e.target.checked })} />
            Enable Zero-UI No-Login One-Tap Link for Elder
          </label>
          <button type="button" disabled={!profileForm.name.trim() || addProfileMutation.isPending} onClick={() => addProfileMutation.mutate()} className="ui-btn-primary h-10 w-full text-sm">
            {t('common.save')}
          </button>
        </div>
      </Modal>

      <Modal open={itemModal} onClose={() => setItemModal(false)} title={t('familyCare.addItemBtn')}>
        <div className="space-y-3">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-xs text-rose-800">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <select value={itemForm.itemType} onChange={(e) => setItemForm({ ...itemForm, itemType: e.target.value as CareItem['itemType'] })} className="ui-select">
              <option value="MEDICATION">Medication</option>
              <option value="DOCTOR_VISIT">Doctor Visit</option>
              <option value="VACCINATION">Child Vaccination</option>
              <option value="SCHOOL">School Schedule</option>
              <option value="TASK">Assigned Family Task</option>
              <option value="GROCERY">Shared Grocery List</option>
            </select>
            <select value={itemForm.profileId} onChange={(e) => setItemForm({ ...itemForm, profileId: e.target.value })} className="ui-select">
              <option value="">General / All Family</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <input type="text" value={itemForm.title} onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })} placeholder="Title (e.g., Dad's BP Pill / Take Mom to clinic)" className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <input type="time" value={itemForm.scheduleTime} onChange={(e) => setItemForm({ ...itemForm, scheduleTime: e.target.value })} className="ui-input" />
            <input type="text" value={itemForm.assignedToName} onChange={(e) => setItemForm({ ...itemForm, assignedToName: e.target.value })} placeholder="Assign to (e.g., Brother / Spouse)" className="ui-input" />
          </div>
          <select value={itemForm.visibilityScope} onChange={(e) => setItemForm({ ...itemForm, visibilityScope: e.target.value as 'CAREGIVER_ONLY' | 'SHARED_ALL' })} className="ui-select">
            <option value="CAREGIVER_ONLY">Private (Caregiver Medical Record Only)</option>
            <option value="SHARED_ALL">Shared with Family Members</option>
          </select>
          <label className="app-subcard flex items-center gap-2 p-2.5 text-xs font-bold">
            <input type="checkbox" checked={itemForm.createAlarm} onChange={(e) => setItemForm({ ...itemForm, createAlarm: e.target.checked })} />
            <BellRing className="h-3.5 w-3.5 text-indigo-600" /> Auto-create reminder alarm
          </label>
          <button type="button" disabled={!itemForm.title.trim() || addItemMutation.isPending} onClick={() => addItemMutation.mutate()} className="ui-btn-primary h-10 w-full text-sm">
            {t('common.save')}
          </button>
        </div>
      </Modal>

      <Modal open={shareModal} onClose={() => setShareModal(false)} title={t('familyCare.inviteBtn')}>
        <div className="space-y-3">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-xs text-rose-800">{error}</div>}
          <input type="text" value={shareForm.memberName} onChange={(e) => setShareForm({ ...shareForm, memberName: e.target.value })} placeholder="Family Member Name" className="ui-input" />
          <input type="email" value={shareForm.memberEmail} onChange={(e) => setShareForm({ ...shareForm, memberEmail: e.target.value })} placeholder="Email Address" className="ui-input" />
          <select
            value={shareForm.role}
            onChange={(e) => {
              const r = e.target.value as ShareMember['role'];
              setShareForm({ ...shareForm, role: r, canViewMedical: r === 'CAREGIVER' });
            }}
            className="ui-select"
          >
            <option value="CAREGIVER">Caregiver (Medical + Shared Tasks)</option>
            <option value="SPOUSE">Spouse (Shared Lists & Tasks)</option>
            <option value="CHILD">Child (Restricted)</option>
            <option value="DEPENDENT">Dependent / Elder</option>
          </select>
          <label className="app-subcard flex items-center gap-2 p-2.5 text-xs font-bold">
            <input type="checkbox" checked={shareForm.canViewMedical} onChange={(e) => setShareForm({ ...shareForm, canViewMedical: e.target.checked })} />
            Allow access to private Medical / Caregiver records
          </label>
          <button type="button" disabled={!shareForm.memberEmail.trim() || !shareForm.memberName.trim()} onClick={() => addMemberMutation.mutate()} className="ui-btn-primary h-10 w-full text-sm">
            {t('familyCare.inviteBtn')}
          </button>
        </div>
      </Modal>

      <Modal open={vaultModal} onClose={() => setVaultModal(false)} title={t('familyCare.addVaultBtn')}>
        <div className="space-y-3">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-xs text-rose-800">{error}</div>}
          <input type="text" value={vaultForm.title} onChange={(e) => setVaultForm({ ...vaultForm, title: e.target.value })} placeholder="Record Title (e.g., Dad Cardiology Prescription)" className="ui-input" />
          <select value={vaultForm.recordType} onChange={(e) => setVaultForm({ ...vaultForm, recordType: e.target.value as VaultEntry['recordType'] })} className="ui-select">
            <option value="PRESCRIPTION">Prescription</option>
            <option value="LAB_REPORT">Lab Report Notes</option>
            <option value="VACCINE_CERT">Vaccination Record</option>
            <option value="EMERGENCY_NOTE">Emergency Info</option>
          </select>
          <textarea rows={4} value={vaultForm.secretDetails} onChange={(e) => setVaultForm({ ...vaultForm, secretDetails: e.target.value })} placeholder="Private medical instructions (encrypted & visible only to you)..." className="ui-textarea" />
          <button type="button" disabled={!vaultForm.title.trim() || !vaultForm.secretDetails.trim()} onClick={() => addVaultMutation.mutate()} className="ui-btn-primary h-10 w-full text-sm">
            Save to Encrypted Vault
          </button>
        </div>
      </Modal>
    </div>
  );
}
