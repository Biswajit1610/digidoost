import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Cake,
  CalendarClock,
  CheckCircle2,
  ClockAlert,
  Copy,
  FolderPlus,
  History,
  Info,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Settings2,
  Share2,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { buildPhoneCallUrl, buildSmsUrl, buildWhatsAppUrl, useMobileCapabilities } from '../../hooks/useMobileCapabilities';
import { trackContactInteraction } from '../../utils/contactTracker';
import { formatDateTime } from '../../utils/format';
import { WhatsappTemplateItem } from '../../types';

interface CircleGroupRow {
  id: string;
  name: string;
  code: string;
  defaultFrequencyDays: number;
  isDefault: boolean;
  totalCount: number;
  connectedCount: number;
  notConnectedCount: number;
}

interface CircleContact {
  id: string;
  name: string;
  phone?: string | null;
  whatsappNumber?: string | null;
  relationship?: string | null;
  circleGroup: string;
  groupName?: string;
  birthday?: string | null;
  anniversary?: string | null;
  contactFrequencyDays: number;
  lastContactedAt?: string | null;
  daysSinceContact: number;
  hasEverConnected?: boolean;
  isConnected?: boolean;
  isOverdueContact: boolean;
  daysRemaining?: number;
  daysToBirthday: number | null;
  daysToAnniversary: number | null;
  callCount?: number;
  whatsappCount?: number;
  smsCount?: number;
  manualCount?: number;
  totalInteractions?: number;
  lastChannel?: string | null;
  lastInteractionAt?: string | null;
}

interface RecentInteractionItem {
  id: string;
  contactId: string;
  contactName: string;
  circleGroup: string;
  channel: 'CALL' | 'WHATSAPP' | 'SMS' | 'MANUAL';
  note?: string | null;
  createdAt: string;
}

export function CirclePage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const caps = useMobileCapabilities();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [filter, setFilter] = useState<'ALL' | 'CONNECTED' | 'NOT_CONNECTED' | 'UPCOMING'>('ALL');
  const [contactModal, setContactModal] = useState(false);
  const [editingContact, setEditingContact] = useState<CircleContact | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<CircleGroupRow | null>(null);
  const [greetingTarget, setGreetingTarget] = useState<CircleContact | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    phone: '',
    circleGroup: 'FAMILY',
    relationship: '',
    birthday: '',
    anniversary: '',
    contactFrequencyDays: 15,
  });

  const [groupForm, setGroupForm] = useState({
    name: '',
    defaultFrequencyDays: 15,
  });

  const [greetForm, setGreetForm] = useState({
    occasion: 'BIRTHDAY' as 'BIRTHDAY' | 'ANNIVERSARY' | 'CHECKIN' | 'SOCIAL_POST',
    messageText: '',
    scheduledAt: new Date(Date.now() + 86400_000).toISOString().slice(0, 16),
    repeatYearly: true,
  });

  const { data } = useQuery({
    queryKey: ['circle-crm'],
    queryFn: async () =>
      (await api.get('/circle')).data.data as {
        groups: CircleGroupRow[];
        contacts: CircleContact[];
        recentInteractions?: RecentInteractionItem[];
        summary: {
          totalContacts: number;
          connectedCount?: number;
          notConnectedCount?: number;
          connectionRatePct?: number;
          contactedCount?: number;
          totalCalls?: number;
          totalWhatsApp?: number;
          totalSms?: number;
          totalManual?: number;
          totalInteractions?: number;
          overdueCount: number;
          upcomingEventsCount: number;
        };
      },
  });

  const { data: templates = [] } = useQuery({
    queryKey: ['whatsapp-templates'],
    queryFn: async () => (await api.get('/whatsapp-templates')).data.data.items as WhatsappTemplateItem[],
  });

  const groups = data?.groups ?? [];

  const getGroupDisplayName = (codeOrName: string, rawName?: string) => {
    const upper = codeOrName.toUpperCase();
    if (lang === 'bn') {
      if (upper === 'FAMILY') return 'পরিবার (Family)';
      if (upper === 'FRIEND') return 'বন্ধু (Friend)';
      if (upper === 'BUSINESS' || upper === 'WORK') return 'ব্যবসা ও কাজ';
      if (upper === 'OTHERS' || upper === 'RELATIVE') return 'অন্যান্য';
    } else if (lang === 'hi') {
      if (upper === 'FAMILY') return 'परिवार (Family)';
      if (upper === 'FRIEND') return 'दोस्त (Friend)';
      if (upper === 'BUSINESS' || upper === 'WORK') return 'बिज़नेस / काम';
      if (upper === 'OTHERS' || upper === 'RELATIVE') return 'अन्य';
    }
    return rawName || codeOrName;
  };

  const openAddContactModal = () => {
    const defaultGrpCode = selectedGroup !== 'ALL' ? selectedGroup : 'FAMILY';
    const grp = groups.find((g) => g.code === defaultGrpCode);
    setEditingContact(null);
    setForm({
      name: '',
      phone: '',
      circleGroup: defaultGrpCode,
      relationship: '',
      birthday: '',
      anniversary: '',
      contactFrequencyDays: grp?.defaultFrequencyDays || 15,
    });
    setError(null);
    setContactModal(true);
  };

  const openEditContactModal = (c: CircleContact) => {
    setEditingContact(c);
    setForm({
      name: c.name,
      phone: c.whatsappNumber || c.phone || '',
      circleGroup: c.circleGroup,
      relationship: c.relationship || '',
      birthday: c.birthday || '',
      anniversary: c.anniversary || '',
      contactFrequencyDays: c.contactFrequencyDays || 15,
    });
    setError(null);
    setContactModal(true);
  };

  const saveContactMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        phone: form.phone || null,
        birthday: form.birthday || null,
        anniversary: form.anniversary || null,
        relationship: form.relationship || null,
        contactFrequencyDays: Math.max(1, Math.min(365, Number(form.contactFrequencyDays) || 15)),
      };
      if (editingContact) {
        await api.patch(`/circle/contacts/${editingContact.id}`, payload);
      } else {
        await api.post('/circle/contacts', payload);
      }
    },
    onSuccess: () => {
      setContactModal(false);
      setEditingContact(null);
      setError(null);
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
      qc.invalidateQueries({ queryKey: ['mobile-contacts'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const deleteContactMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/circle/contacts/${id}`),
    onSuccess: () => {
      setContactModal(false);
      setEditingContact(null);
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const saveGroupMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: groupForm.name.trim(),
        defaultFrequencyDays: Math.max(1, Math.min(365, Number(groupForm.defaultFrequencyDays) || 15)),
      };
      if (editingGroup) {
        await api.patch(`/circle/groups/${editingGroup.id}`, payload);
      } else {
        await api.post('/circle/groups', payload);
      }
    },
    onSuccess: () => {
      setGroupModalOpen(false);
      setEditingGroup(null);
      setGroupForm({ name: '', defaultFrequencyDays: 15 });
      setError(null);
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/circle/groups/${id}`),
    onSuccess: () => {
      setSelectedGroup('ALL');
      setGroupModalOpen(false);
      setEditingGroup(null);
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const markContactedMutation = useMutation({
    mutationFn: async (id: string) => api.post(`/circle/contacts/${id}/mark-contacted`),
    onSuccess: () => {
      setNotice(
        lang === 'bn'
          ? 'কানেকশন আপডেট হয়েছে — এখন Connected (সবুজ)!'
          : lang === 'hi'
          ? 'कनेक्शन अपडेट हो गया — अब Connected (हरा)!'
          : 'Updated — contact is now Connected!'
      );
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const scheduleGreetingMutation = useMutation({
    mutationFn: async () => {
      if (!greetingTarget) return;
      await api.post(`/circle/contacts/${greetingTarget.id}/schedule-greeting`, {
        occasion: greetForm.occasion,
        messageText: greetForm.messageText,
        scheduledAt: new Date(greetForm.scheduledAt).toISOString(),
        repeatYearly: greetForm.repeatYearly,
      });
    },
    onSuccess: () => {
      setGreetingTarget(null);
      setNotice(t('circle.greetingScheduled'));
      qc.invalidateQueries({ queryKey: ['reminders'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const handleImportFromPhone = async () => {
    const picked = await caps.pickPhoneContacts(true);
    if (picked.length === 0) {
      setNotice(
        lang === 'bn'
          ? 'ফোন থেকে কন্ট্যাক্ট সিলেক্ট করা যায়নি বা মোবাইল হাব থেকে .vcf আপলোড করুন।'
          : 'No contacts picked (on desktop, import .vcf from Mobile Hub or add manually).'
      );
      return;
    }
    const targetGrp = selectedGroup !== 'ALL' ? selectedGroup : 'FAMILY';
    const grp = groups.find((g) => g.code === targetGrp);
    for (const p of picked) {
      await api.post('/circle/contacts', {
        name: p.name,
        phone: p.phone || null,
        circleGroup: targetGrp,
        contactFrequencyDays: grp?.defaultFrequencyDays || 15,
      });
    }
    setNotice(
      lang === 'bn'
        ? `${picked.length}টি কন্ট্যাক্ট গ্রুপে যুক্ত হয়েছে!`
        : `${picked.length} contact(s) imported into ${getGroupDisplayName(targetGrp, grp?.name)}!`
    );
    qc.invalidateQueries({ queryKey: ['circle-crm'] });
  };

  const allContacts = data?.contacts ?? [];
  const groupFilteredContacts =
    selectedGroup === 'ALL' ? allContacts : allContacts.filter((c) => c.circleGroup === selectedGroup);

  const contacts = groupFilteredContacts.filter((c) => {
    const connected = Boolean(c.isConnected ?? !c.isOverdueContact);
    if (filter === 'CONNECTED') return connected;
    if (filter === 'NOT_CONNECTED') return !connected;
    if (filter === 'UPCOMING') {
      return (c.daysToBirthday !== null && c.daysToBirthday <= 30) || (c.daysToAnniversary !== null && c.daysToAnniversary <= 30);
    }
    return true;
  });

  const groupConnectedCount = groupFilteredContacts.filter((c) => Boolean(c.isConnected ?? !c.isOverdueContact)).length;
  const groupNotConnectedCount = groupFilteredContacts.length - groupConnectedCount;

  const recentInteractions = data?.recentInteractions ?? [];
  const handleTrackClick = (contactId: string, channel: 'CALL' | 'WHATSAPP' | 'SMS', note: string) => {
    trackContactInteraction(contactId, channel, note, () => {
      void qc.invalidateQueries({ queryKey: ['circle-crm'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
    });
  };

  const activeGroupObj = selectedGroup !== 'ALL' ? groups.find((g) => g.code === selectedGroup) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('circle.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('circle.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingGroup(null);
              setGroupForm({ name: '', defaultFrequencyDays: 15 });
              setError(null);
              setGroupModalOpen(true);
            }}
            className="ui-btn-secondary h-10 text-xs"
          >
            <FolderPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            {lang === 'bn' ? 'গ্রুপ যোগ করুন' : lang === 'hi' ? 'ग्रुप जोड़ें' : 'Add Group'}
          </button>
          <button type="button" onClick={() => void handleImportFromPhone()} className="ui-btn-secondary h-10 text-xs">
            <UserPlus className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            {lang === 'bn' ? 'ফোনবুক ইমপোর্ট' : lang === 'hi' ? 'फोनबुक से जोड़ें' : 'Phonebook'}
          </button>
          <button type="button" onClick={openAddContactModal} className="ui-btn-primary h-10 text-xs">
            <Plus className="h-4 w-4" /> {t('circle.addPersonBtn')}
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline">{t('common.close')}</button>
        </div>
      )}

      {/* Contact to Connection Dashboard */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
            {lang === 'bn' ? 'মোট কনট্যাক্ট' : lang === 'hi' ? 'कुल संपर्क' : 'Total Contacts'}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{data?.summary.totalContacts ?? 0}</p>
        </AppCard>
        <AppCard className="border-emerald-300/80 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/35">
          <p className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
            {lang === 'bn' ? 'কানেক্টেড (সংযুক্ত)' : lang === 'hi' ? 'कनेक्टेड (जुड़े)' : 'In Connection'}
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {data?.summary.connectedCount ?? 0}
            </p>
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              ({data?.summary.connectionRatePct ?? 0}%)
            </span>
          </div>
        </AppCard>
        <AppCard className="border-rose-300/80 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/35">
          <p className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">
            {lang === 'bn' ? 'নট কানেক্টেড' : lang === 'hi' ? 'नॉट कनेक्टेड' : 'Not Connected'}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-rose-600 dark:text-rose-400">
            {data?.summary.notConnectedCount ?? data?.summary.overdueCount ?? 0}
          </p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-sky-700 dark:text-sky-300">
            {lang === 'bn' ? 'কল করা হয়েছে' : lang === 'hi' ? 'कॉल किए गए' : 'Calls Made'}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-sky-600 dark:text-sky-400">{data?.summary.totalCalls ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-teal-700 dark:text-teal-300">WhatsApp</p>
          <p className="mt-1 text-2xl font-extrabold text-teal-600 dark:text-teal-400">{data?.summary.totalWhatsApp ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">{t('circle.upcomingEventsLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400">{data?.summary.upcomingEventsCount ?? 0}</p>
        </AppCard>
      </div>

      {/* Group Selector Bar (Family, Friend, Business, Others + Custom Groups) */}
      <div className="app-card space-y-3 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedGroup('ALL')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                selectedGroup === 'ALL'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <span>{lang === 'bn' ? 'সব গ্রুপ' : lang === 'hi' ? 'सभी ग्रुप' : 'All Groups'}</span>
              <span className="rounded-md bg-black/15 px-1.5 py-0.5 text-[10px]">{allContacts.length}</span>
            </button>

            {groups.map((grp) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => setSelectedGroup(grp.code)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  selectedGroup === grp.code
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <span>{getGroupDisplayName(grp.code, grp.name)}</span>
                <span className="rounded-md bg-black/15 px-1.5 py-0.5 text-[10px]">
                  {grp.connectedCount}/{grp.totalCount} • {grp.defaultFrequencyDays}d
                </span>
              </button>
            ))}
          </div>

          {activeGroupObj && (
            <button
              type="button"
              onClick={() => {
                setEditingGroup(activeGroupObj);
                setGroupForm({ name: activeGroupObj.name, defaultFrequencyDays: activeGroupObj.defaultFrequencyDays });
                setError(null);
                setGroupModalOpen(true);
              }}
              className="ui-btn-secondary h-8 px-2.5 text-[11px]"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {lang === 'bn' ? 'গ্রুপ সেটিংস' : lang === 'hi' ? 'ग्रुप सेटिंग्स' : 'Group Target Days'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
          <div className="inline-flex flex-wrap gap-1">
            {[
              { id: 'ALL', label: `${lang === 'bn' ? 'সব' : lang === 'hi' ? 'सभी' : 'All'} (${groupFilteredContacts.length})` },
              { id: 'CONNECTED', label: `${lang === 'bn' ? 'কানেক্টেড' : lang === 'hi' ? 'कनेक्टेड' : 'Connected'} (${groupConnectedCount})` },
              { id: 'NOT_CONNECTED', label: `${lang === 'bn' ? 'নট কানেক্টেড' : lang === 'hi' ? 'नॉट कनेक्टेड' : 'Not Connected'} (${groupNotConnectedCount})` },
              { id: 'UPCOMING', label: `${lang === 'bn' ? 'জন্মদিন / তারিখ' : lang === 'hi' ? 'जन्मदिन / तारीख' : 'Birthdays / Dates'} (${data?.summary.upcomingEventsCount ?? 0})` },
            ].map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setFilter(tb.id as typeof filter)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  filter === tb.id
                    ? tb.id === 'NOT_CONNECTED'
                      ? 'bg-rose-600 text-white'
                      : tb.id === 'CONNECTED'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-indigo-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <Info className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span>
              {lang === 'bn'
                ? 'এখান থেকে কল/WhatsApp করলেই সাথে সাথে নট কানেক্টেড → কানেক্টেড (সবুজ) হয়ে যাবে।'
                : lang === 'hi'
                ? 'यहाँ से Call/WhatsApp करते ही स्टेटस तुरंत Connected (हरा) हो जाएगा।'
                : 'Tapping Call, WhatsApp, or SMS here logs the outreach and turns status Green (Connected).'}
            </span>
          </p>
        </div>
      </div>

      {/* Contact Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {contacts.map((c) => {
          const phone = c.whatsappNumber || c.phone;
          const isConnected = Boolean(c.isConnected ?? !c.isOverdueContact);
          return (
            <AppCard
              key={c.id}
              className={
                isConnected
                  ? 'border-emerald-300/80 dark:border-emerald-800'
                  : 'border-rose-300/90 dark:border-rose-800/80'
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-extrabold text-slate-900 dark:text-white">{c.name}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {getGroupDisplayName(c.circleGroup, c.groupName)}
                    {c.relationship ? ` • ${c.relationship}` : ''} • {c.contactFrequencyDays}d rule
                  </p>
                </div>

                {isConnected ? (
                  <Badge variant="emerald">
                    <CheckCircle2 className="h-3 w-3" />
                    {lang === 'bn' ? 'কানেক্টেড' : lang === 'hi' ? 'कनेक्टेड' : 'Connected'}
                  </Badge>
                ) : (
                  <Badge variant="rose">
                    <ClockAlert className="h-3 w-3" />
                    {lang === 'bn' ? 'নট কানেক্টেড' : lang === 'hi' ? 'नॉट कनेक्टेड' : 'Not Connected'}
                  </Badge>
                )}
              </div>

              <div className="mt-2.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                <p
                  className={`text-[11px] font-bold ${
                    isConnected ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {isConnected
                    ? lang === 'bn'
                      ? `${c.daysSinceContact} দিন আগে কথা হয়েছে • আরও ${c.daysRemaining ?? 0} দিন বাকি`
                      : `Contacted ${c.daysSinceContact}d ago • ${c.daysRemaining ?? 0}d left in cycle`
                    : c.hasEverConnected
                    ? lang === 'bn'
                      ? `${c.daysSinceContact} দিন হয়ে গেছে — কল করুন (লিমিট: ${c.contactFrequencyDays} দিন)`
                      : `Overdue: ${c.daysSinceContact}d without call (limit: ${c.contactFrequencyDays}d)`
                    : lang === 'bn'
                    ? `এখনো কল করা হয়নি — ${c.contactFrequencyDays} দিন অন্তর কল করুন`
                    : `Not called yet — call every ${c.contactFrequencyDays} days`}
                </p>

                {(c.totalInteractions ?? 0) > 0 && (
                  <p className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-teal-700 dark:text-teal-300">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {c.callCount ?? 0}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="h-3 w-3" /> {c.whatsappCount ?? 0} WA
                    </span>
                    {(c.smsCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3 w-3" /> {c.smsCount} SMS
                      </span>
                    )}
                  </p>
                )}

                {c.daysToBirthday !== null && (
                  <p className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                    <Cake className="h-3.5 w-3.5" /> Birthday: {c.birthday} ({c.daysToBirthday === 0 ? 'Today!' : `in ${c.daysToBirthday}d`})
                  </p>
                )}
                {c.daysToAnniversary !== null && (
                  <p className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <CalendarClock className="h-3.5 w-3.5" /> Anniversary: {c.anniversary} ({c.daysToAnniversary}d)
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-200 pt-3 dark:border-slate-700">
                {phone && (
                  <>
                    <a
                      href={buildPhoneCallUrl(phone)}
                      onClick={() => handleTrackClick(c.id, 'CALL', `Called ${c.name}`)}
                      className="ui-btn-primary h-8 px-2.5 text-xs"
                    >
                      <Phone className="h-3.5 w-3.5" /> {t('common.call')}
                    </a>
                    <a
                      href={buildWhatsAppUrl(phone, `Hello ${c.name}, hope you are doing well!`)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => handleTrackClick(c.id, 'WHATSAPP', `Messaged ${c.name} on WhatsApp`)}
                      className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                    <a
                      href={buildSmsUrl(phone, `Hello ${c.name}!`)}
                      onClick={() => handleTrackClick(c.id, 'SMS', `SMS to ${c.name}`)}
                      className="ui-btn-secondary h-8 px-2.5 text-xs"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-sky-600" /> SMS
                    </a>
                  </>
                )}
                <button type="button" onClick={() => markContactedMutation.mutate(c.id)} className="ui-btn-secondary h-8 px-2.5 text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {lang === 'bn' ? 'কথা হয়েছে' : lang === 'hi' ? 'बात हुई' : 'Mark Connected'}
                </button>
                <button type="button" onClick={() => openEditContactModal(c)} className="ui-btn-secondary h-8 px-2.5 text-xs">
                  <Pencil className="h-3.5 w-3.5 text-indigo-600" />
                  {lang === 'bn' ? 'সেট / দিন' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGreetingTarget(c);
                    setGreetForm({
                      occasion: c.daysToBirthday !== null && c.daysToBirthday <= 30 ? 'BIRTHDAY' : 'CHECKIN',
                      messageText: `Happy wishes ${c.name}! Wishing you happiness and good health.`,
                      scheduledAt: new Date(Date.now() + 86400_000).toISOString().slice(0, 16),
                      repeatYearly: c.daysToBirthday !== null,
                    });
                  }}
                  className="ui-btn-secondary h-8 px-2.5 text-xs"
                >
                  <Share2 className="h-3.5 w-3.5 text-indigo-600" /> Greeting
                </button>
              </div>
            </AppCard>
          );
        })}
        {contacts.length === 0 && (
          <div className="col-span-full">
            <EmptyState
              icon={Users}
              title={t('circle.title')}
              description={
                lang === 'bn'
                  ? 'এই গ্রুপে বা ফিল্টারে এখনো কোনো কন্ট্যাক্ট নেই। "+ মানুষ যোগ করুন" বা ফোনের কন্ট্যাক্ট ইমপোর্ট করুন।'
                  : 'Add friends, family, or business contacts to track your Contact-to-Connection goal.'
              }
            />
          </div>
        )}
      </div>

      {/* Recent Contact-to-Connection Activity Log */}
      <AppCard>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <History className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            {lang === 'bn'
              ? 'সাম্প্রতিক কল ও মেসেজ ট্র্যাক (Recent Outreach)'
              : lang === 'hi'
              ? 'हाल के कॉल और संदेश लॉग (Recent Outreach)'
              : 'Recent Contact & Connection Activity'}
          </h2>
          <Badge variant="indigo">{data?.summary.totalInteractions ?? 0} total</Badge>
        </div>
        {recentInteractions.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {recentInteractions.slice(0, 12).map((item) => (
              <div key={item.id} className="app-subcard flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900 dark:text-white">{item.contactName}</p>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{formatDateTime(item.createdAt)}</p>
                </div>
                <Badge
                  variant={
                    item.channel === 'WHATSAPP'
                      ? 'emerald'
                      : item.channel === 'CALL'
                      ? 'indigo'
                      : item.channel === 'SMS'
                      ? 'amber'
                      : 'neutral'
                  }
                >
                  {item.channel}
                </Badge>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'এখনো কোনো Call বা WhatsApp অ্যাকশন রেকর্ড হয়নি। উপরের যেকোনো কল/মেসেজ বাটনে চাপলেই এখানে রিপোর্ট জমা হবে।'
              : lang === 'hi'
              ? 'अभी कोई कॉल या WhatsApp गतिविधि दर्ज नहीं हुई है। ऊपर के किसी भी बटन पर टैप करते ही यहाँ रिपोर्ट बनेगी।'
              : 'No Calls or WhatsApp taps tracked yet. Tap Call, WhatsApp, or SMS on any contact above to log your connection history.'}
          </p>
        )}
      </AppCard>

      {/* Add / Edit Contact Modal */}
      <Modal
        open={contactModal}
        onClose={() => setContactModal(false)}
        title={editingContact ? `${editingContact.name} — Edit` : t('circle.addPersonBtn')}
      >
        <div className="space-y-3">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-xs text-rose-800">{error}</div>}
          <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full Name" className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone / WhatsApp (+91...)" className="ui-input" />
            <select
              value={form.circleGroup}
              onChange={(e) => {
                const nextCode = e.target.value;
                const grp = groups.find((g) => g.code === nextCode);
                setForm({
                  ...form,
                  circleGroup: nextCode,
                  contactFrequencyDays: editingContact ? form.contactFrequencyDays : (grp?.defaultFrequencyDays || 15),
                });
              }}
              className="ui-select"
            >
              {groups.map((grp) => (
                <option key={grp.code} value={grp.code}>
                  {getGroupDisplayName(grp.code, grp.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="text" value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} placeholder="Relation (e.g. Uncle, Client)" className="ui-input" />
            <div>
              <input
                type="number"
                min={1}
                max={365}
                value={form.contactFrequencyDays}
                onChange={(e) => setForm({ ...form, contactFrequencyDays: parseInt(e.target.value, 10) || 15 })}
                placeholder="Days (e.g. 15)"
                className="ui-input"
                title="How many days before Not Connected alert triggers"
              />
            </div>
          </div>
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? `মিনিমাম কল গ্যাপ: প্রতি ${form.contactFrequencyDays} দিনে একবার কল না হলে "Not Connected" (লাল) দেখাবে।`
              : `Connection rule: Marks "Not Connected" (Red) if not called/messaged within ${form.contactFrequencyDays} days.`}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">Birthday (MM-DD)</label>
              <input type="text" value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} placeholder="12-25" className="ui-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">Anniversary (MM-DD)</label>
              <input type="text" value={form.anniversary} onChange={(e) => setForm({ ...form, anniversary: e.target.value })} placeholder="02-14" className="ui-input" />
            </div>
          </div>
          <div className="flex gap-2">
            {editingContact && (
              <button
                type="button"
                disabled={deleteContactMutation.isPending}
                onClick={() => {
                  if (window.confirm(`Remove ${editingContact.name}?`)) deleteContactMutation.mutate(editingContact.id);
                }}
                className="inline-flex h-10 items-center justify-center gap-1 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="button" disabled={!form.name.trim() || saveContactMutation.isPending} onClick={() => saveContactMutation.mutate()} className="ui-btn-primary h-10 flex-1 text-sm">
              {t('common.save')}
            </button>
          </div>
        </div>
      </Modal>

      {/* Add / Edit Group Modal */}
      <Modal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title={
          editingGroup
            ? lang === 'bn'
              ? `গ্রুপ আপডেট — ${editingGroup.name}`
              : `Edit Group — ${editingGroup.name}`
            : lang === 'bn'
            ? 'নতুন কন্ট্যাক্ট গ্রুপ তৈরি করুন'
            : lang === 'hi'
            ? 'नया कॉन्टैक्ट ग्रुप बनाएं'
            : 'Create New Contact Group'
        }
      >
        <div className="space-y-3 text-xs">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-rose-800">{error}</div>}
          <div>
            <label className="mb-1 block font-bold uppercase text-slate-600 dark:text-slate-300">
              {lang === 'bn' ? 'গ্রুপের নাম' : 'Group Name'}
            </label>
            <input
              type="text"
              value={groupForm.name}
              onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
              placeholder={lang === 'bn' ? 'যেমন: ক্লায়েন্ট, অফিস, প্রতিবেশী...' : 'e.g. Clients, Relatives, College'}
              className="ui-input"
            />
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-slate-600 dark:text-slate-300">
              {lang === 'bn' ? 'কত দিন অন্তর কল করতে চান (দিন)' : 'Call Frequency Target (Days)'}
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={groupForm.defaultFrequencyDays}
              onChange={(e) => setGroupForm({ ...groupForm, defaultFrequencyDays: parseInt(e.target.value, 10) || 15 })}
              className="ui-input"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {[7, 10, 15, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setGroupForm({ ...groupForm, defaultFrequencyDays: d })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    groupForm.defaultFrequencyDays === d
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {d} days
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            {editingGroup && !editingGroup.isDefault && (
              <button
                type="button"
                disabled={deleteGroupMutation.isPending}
                onClick={() => {
                  if (window.confirm(`Delete group "${editingGroup.name}"? Contacts will move to Others.`)) {
                    deleteGroupMutation.mutate(editingGroup.id);
                  }
                }}
                className="inline-flex h-10 items-center justify-center gap-1 rounded-xl bg-rose-600 px-3 font-bold text-white hover:bg-rose-700"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              disabled={!groupForm.name.trim() || saveGroupMutation.isPending}
              onClick={() => saveGroupMutation.mutate()}
              className="ui-btn-primary h-10 flex-1 text-sm"
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(greetingTarget)} onClose={() => setGreetingTarget(null)} title={`Greeting / Social Post — ${greetingTarget?.name || ''}`}>
        <div className="space-y-3">
          {templates.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {templates.slice(0, 4).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setGreetForm((prev) => ({ ...prev, messageText: tpl.body.replace(/\{\{\s*name\s*\}\}/gi, greetingTarget?.name || '') }))}
                  className="ui-btn-secondary h-7 px-2 text-[11px]"
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          )}
          <textarea rows={3} value={greetForm.messageText} onChange={(e) => setGreetForm({ ...greetForm, messageText: e.target.value })} className="ui-textarea" />
          <input type="datetime-local" value={greetForm.scheduledAt} onChange={(e) => setGreetForm({ ...greetForm, scheduledAt: e.target.value })} className="ui-input" />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(greetForm.messageText);
                setNotice('Greeting caption copied for WhatsApp / Social Post!');
              }}
              className="ui-btn-secondary h-10 flex-1 text-xs"
            >
              <Copy className="h-3.5 w-3.5" /> Copy Social Post
            </button>
            <button type="button" disabled={!greetForm.messageText.trim()} onClick={() => scheduleGreetingMutation.mutate()} className="ui-btn-primary h-10 flex-1 text-xs">
              Schedule Greeting
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
