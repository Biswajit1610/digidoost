import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cake, CalendarClock, CheckCircle2, ClockAlert, Copy, MessageCircle, Phone, Plus, Share2, Users } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { buildPhoneCallUrl, buildWhatsAppUrl } from '../../hooks/useMobileCapabilities';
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
}

export function CirclePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const [filter, setFilter] = useState<'ALL' | 'OVERDUE' | 'UPCOMING'>('ALL');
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
        summary: { totalContacts: number; overdueCount: number; upcomingEventsCount: number };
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
    if (filter === 'OVERDUE') return c.isOverdueContact;
    if (filter === 'UPCOMING') {
      return (c.daysToBirthday !== null && c.daysToBirthday <= 30) || (c.daysToAnniversary !== null && c.daysToAnniversary <= 30);
    }
    return true;
  });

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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <AppCard>
          <p className="text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">{t('circle.totalLabel')}</p>
          <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{data?.summary.totalContacts ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-xs font-bold uppercase text-amber-700 dark:text-amber-300">{t('circle.overdueLabel')}</p>
          <p className="mt-1 text-3xl font-extrabold text-amber-600 dark:text-amber-400">{data?.summary.overdueCount ?? 0}</p>
        </AppCard>
        <AppCard>
          <p className="text-xs font-bold uppercase text-rose-700 dark:text-rose-300">{t('circle.upcomingEventsLabel')}</p>
          <p className="mt-1 text-3xl font-extrabold text-rose-600 dark:text-rose-400">{data?.summary.upcomingEventsCount ?? 0}</p>
        </AppCard>
      </div>

      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'ALL', label: `All (${data?.summary.totalContacts ?? 0})` },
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
                    <a href={buildPhoneCallUrl(phone)} className="ui-btn-secondary h-8 px-2.5 text-xs">
                      <Phone className="h-3.5 w-3.5 text-indigo-600" /> {t('common.call')}
                    </a>
                    <a href={buildWhatsAppUrl(phone, `Hello ${c.name}, hope you are doing well!`)} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white">
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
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
