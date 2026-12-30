import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cake, CalendarClock, CheckCircle2, ClockAlert, Copy, History, MessageCircle, MessageSquare, Phone, Plus, Share2, Users } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { buildPhoneCallUrl, buildSmsUrl, buildWhatsAppUrl } from '../../hooks/useMobileCapabilities';
import { trackContactInteraction } from '../../utils/contactTracker';
import { formatDateTime } from '../../utils/format';
import { WhatsappTemplateItem } from '../../types';

interface CircleContact {
  id: string;
  name: string;
  phone?: string | null;
  whatsappNumber?: string | null;
  relationship?: string | null;
  circleGroup: string;
  birthday?: string | null;
  anniversary?: string | null;
  contactFrequencyDays: number;
  lastContactedAt?: string | null;
  daysSinceContact: number;
  isOverdueContact: boolean;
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
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const [filter, setFilter] = useState<'ALL' | 'CONNECTED' | 'OVERDUE' | 'UPCOMING'>('ALL');
  const [contactModal, setContactModal] = useState(false);
  const [greetingTarget, setGreetingTarget] = useState<CircleContact | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    phone: '',
    circleGroup: 'FRIEND' as 'FAMILY' | 'FRIEND' | 'RELATIVE' | 'WORK',
    relationship: '',
    birthday: '',
    anniversary: '',
    contactFrequencyDays: 30,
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
        contacts: CircleContact[];
        recentInteractions?: RecentInteractionItem[];
        summary: {
          totalContacts: number;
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

  const saveContactMutation = useMutation({
    mutationFn: async () =>
      api.post('/circle/contacts', {
        ...form,
        phone: form.phone || null,
        birthday: form.birthday || null,
        anniversary: form.anniversary || null,
        relationship: form.relationship || null,
      }),
    onSuccess: () => {
      setContactModal(false);
      setForm({ name: '', phone: '', circleGroup: 'FRIEND', relationship: '', birthday: '', anniversary: '', contactFrequencyDays: 30 });
      setError(null);
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['mobile-contacts'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const markContactedMutation = useMutation({
    mutationFn: async (id: string) => api.post(`/circle/contacts/${id}/mark-contacted`),
    onSuccess: () => {
      setNotice(t('circle.markedContacted'));
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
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

  const contacts = (data?.contacts ?? []).filter((c) => {
    if (filter === 'CONNECTED') return (c.totalInteractions ?? 0) > 0;
    if (filter === 'OVERDUE') return c.isOverdueContact;
    if (filter === 'UPCOMING') {
      return (c.daysToBirthday !== null && c.daysToBirthday <= 30) || (c.daysToAnniversary !== null && c.daysToAnniversary <= 30);
    }
    return true;
  });

  const recentInteractions = data?.recentInteractions ?? [];
  const handleTrackClick = (contactId: string, channel: 'CALL' | 'WHATSAPP' | 'SMS', note: string) => {
    trackContactInteraction(contactId, channel, note, () => {
      void qc.invalidateQueries({ queryKey: ['circle-crm'] });
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('circle.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('circle.subtitle')}</p>
        </div>
        <button type="button" onClick={() => setContactModal(true)} className="ui-btn-primary h-10 text-xs">
          <Plus className="h-4 w-4" /> {t('circle.addPersonBtn')}
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline">{t('common.close')}</button>
        </div>
      )}

      {/* Contact to Connection Outreach Report Dashboard */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-indigo-700 dark:text-indigo-300">{t('circle.totalLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{data?.summary.totalContacts ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-teal-700 dark:text-teal-300">
            {lang === 'bn' ? 'যোগাযোগ হয়েছে' : lang === 'hi' ? 'संपर्क किए गए' : 'Connected'}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-teal-600 dark:text-teal-400">{data?.summary.contactedCount ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">WhatsApp</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{data?.summary.totalWhatsApp ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-sky-700 dark:text-sky-300">
            {lang === 'bn' ? 'কল করা হয়েছে' : lang === 'hi' ? 'कॉल किए गए' : 'Calls Made'}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-sky-600 dark:text-sky-400">{data?.summary.totalCalls ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">{t('circle.overdueLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400">{data?.summary.overdueCount ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">{t('circle.upcomingEventsLabel')}</p>
          <p className="mt-1 text-2xl font-extrabold text-rose-600 dark:text-rose-400">{data?.summary.upcomingEventsCount ?? 0}</p>
        </AppCard>
      </div>

      <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
        {lang === 'bn'
          ? 'ℹ️ নোট: Digidoost-এর ভেতর থেকে যে Call, WhatsApp বা SMS বাটনে ক্লিক করা হবে, সেগুলো এখানে অটোমেটিক ট্র্যাক হবে (ব্রাউজার নিরাপত্তার কারণে ফোনের বাইরের কল বা WhatsApp লগ ওয়েব অ্যাপ পড়তে পারে না)।'
          : lang === 'hi'
          ? 'ℹ️ नोट: Digidoost से शुरू की गई Call, WhatsApp और SMS यहाँ ऑटो-ट्रैक होती हैं (ब्राउज़र सुरक्षा के कारण फोन के बाहरी लॉग नहीं पढ़े जा सकते)।'
          : 'ℹ️ Note: Calls, WhatsApp, and SMS started from inside DigiDoost are automatically tracked here (browser privacy rules do not allow websites to read external phone logs).'}
      </p>

      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'ALL', label: `All (${data?.summary.totalContacts ?? 0})` },
          { id: 'CONNECTED', label: `Connected (${data?.summary.contactedCount ?? 0})` },
          { id: 'OVERDUE', label: `Overdue Check-in (${data?.summary.overdueCount ?? 0})` },
          { id: 'UPCOMING', label: `Birthdays / Dates (${data?.summary.upcomingEventsCount ?? 0})` },
        ].map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setFilter(tb.id as typeof filter)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              filter === tb.id ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {contacts.map((c) => {
          const phone = c.whatsappNumber || c.phone;
          return (
            <AppCard key={c.id} className={c.isOverdueContact ? 'border-amber-300 dark:border-amber-700' : ''}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{c.name}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{c.circleGroup}{c.relationship ? ` • ${c.relationship}` : ''}</p>
                </div>
                {c.isOverdueContact ? (
                  <Badge variant="amber"><ClockAlert className="h-3 w-3" /> {c.daysSinceContact}d ago</Badge>
                ) : (
                  <Badge variant="emerald">{c.daysSinceContact}d ago</Badge>
                )}
              </div>

              <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {(c.totalInteractions ?? 0) > 0 && (
                  <p className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300">
                    <span>📞 {c.callCount ?? 0}</span>
                    <span>•</span>
                    <span>💬 {c.whatsappCount ?? 0} WA</span>
                    {(c.smsCount ?? 0) > 0 && (
                      <>
                        <span>•</span>
                        <span>✉ {c.smsCount} SMS</span>
                      </>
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
                      className="ui-btn-secondary h-8 px-2.5 text-xs"
                    >
                      <Phone className="h-3.5 w-3.5 text-indigo-600" /> {t('common.call')}
                    </a>
                    <a
                      href={buildWhatsAppUrl(phone, `Hello ${c.name}, hope you are doing well!`)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => handleTrackClick(c.id, 'WHATSAPP', `Messaged ${c.name} on WhatsApp`)}
                      className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white"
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
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Called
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
                  <Share2 className="h-3.5 w-3.5 text-indigo-600" /> Schedule Greeting
                </button>
              </div>
            </AppCard>
          );
        })}
        {contacts.length === 0 && (
          <div className="col-span-full">
            <EmptyState icon={Users} title={t('circle.title')} description="Add friends, relatives, or family contacts to track birthdays and 30-day check-ins." />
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

      <Modal open={contactModal} onClose={() => setContactModal(false)} title={t('circle.addPersonBtn')}>
        <div className="space-y-3">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-xs text-rose-800">{error}</div>}
          <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full Name" className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone / WhatsApp (+91...)" className="ui-input" />
            <select value={form.circleGroup} onChange={(e) => setForm({ ...form, circleGroup: e.target.value as 'FAMILY' | 'FRIEND' | 'RELATIVE' | 'WORK' })} className="ui-select">
              <option value="FAMILY">Family</option>
              <option value="FRIEND">Friend</option>
              <option value="RELATIVE">Relative</option>
              <option value="WORK">Work / Peer</option>
            </select>
          </div>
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
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">Remind if not contacted for (Days)</label>
            <input type="number" value={form.contactFrequencyDays} onChange={(e) => setForm({ ...form, contactFrequencyDays: parseInt(e.target.value, 10) || 30 })} className="ui-input" />
          </div>
          <button type="button" disabled={!form.name.trim() || saveContactMutation.isPending} onClick={() => saveContactMutation.mutate()} className="ui-btn-primary h-10 w-full text-sm">
            {t('common.save')}
          </button>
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
