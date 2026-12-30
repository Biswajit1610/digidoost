import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  ChevronDown,
  ChevronUp,
  Contact,
  HandCoins,
  IndianRupee,
  MessageCircle,
  Phone,
  Plus,
  Users,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { buildPhoneCallUrl, buildUpiPayUrl, buildWhatsAppUrl, useMobileCapabilities } from '../../hooks/useMobileCapabilities';
import { trackContactInteraction } from '../../utils/contactTracker';
import { formatCurrency, formatDateTime } from '../../utils/format';
import { DebtItem } from '../../types';

export function DebtsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const caps = useMobileCapabilities();
  const queryClient = useQueryClient();
  const currency = user?.preferences?.currency || 'INR';
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';

  const [view, setView] = useState<'debts' | 'contacts'>('debts');
  const [expandedDebtId, setExpandedDebtId] = useState<string | null>(null);
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [repayTarget, setRepayTarget] = useState<DebtItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [debtForm, setDebtForm] = useState({
    direction: 'LENT' as 'LENT' | 'BORROWED',
    contactName: '',
    contactPhone: '',
    principalAmount: '',
    title: '',
    dueDateLocal: '',
    createReminder: true,
  });

  const [repayForm, setRepayForm] = useState({ amount: '', paymentMethod: 'UPI', note: '', entryType: 'PAYMENT' as 'PAYMENT' | 'ADJUSTMENT' });

  const { data } = useQuery({
    queryKey: ['debts-ledger'],
    queryFn: async () =>
      (await api.get('/debts')).data.data as {
        summary: {
          totalLentPrincipal: string;
          totalLentOutstanding: string;
          totalBorrowedPrincipal: string;
          totalBorrowedOutstanding: string;
          netReceivable: string;
        };
        debts: DebtItem[];
        contacts: Array<{
          id: string;
          name: string;
          phone?: string | null;
          whatsappNumber?: string | null;
          upiId?: string | null;
          relationship?: string | null;
          lentOutstanding: string;
          borrowedOutstanding: string;
          netPosition: string;
        }>;
      },
  });

  const createDebtMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/debts', {
        direction: debtForm.direction,
        contactName: debtForm.contactName,
        contactPhone: debtForm.contactPhone || undefined,
        principalAmount: debtForm.principalAmount,
        title: debtForm.title,
        dueDate: debtForm.dueDateLocal ? new Date(debtForm.dueDateLocal).toISOString() : null,
        createReminder: debtForm.createReminder,
      });
    },
    onSuccess: () => {
      setDebtModalOpen(false);
      setDebtForm({ direction: 'LENT', contactName: '', contactPhone: '', principalAmount: '', title: '', dueDateLocal: '', createReminder: true });
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['debts-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['pa-briefing'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const debtRemindMutation = useMutation({
    mutationFn: async (debt: DebtItem) => {
      unlockAlarmAudio();
      const targetAt = debt.dueDate && new Date(debt.dueDate).getTime() > Date.now()
        ? debt.dueDate
        : new Date(Date.now() + 86400_000).toISOString();
      await api.post('/reminders', {
        title: `${debt.contact.name}: ${debt.title} (₹${debt.remainingDisplay})`,
        category: 'DEBT',
        priority: 'HIGH',
        scheduledAt: targetAt,
        notifyChannels: ['IN_APP', 'WEB_PUSH'],
      });
    },
    onSuccess: () => {
      setNotice(t('quickNote.savedSuccess'));
      setTimeout(() => setNotice(null), 3500);
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    },
  });

  const repayMutation = useMutation({
    mutationFn: async () => {
      if (!repayTarget) return;
      await api.post(`/debts/${repayTarget.id}/payments`, repayForm);
    },
    onSuccess: () => {
      setRepayTarget(null);
      setRepayForm({ amount: '', paymentMethod: 'UPI', note: '', entryType: 'PAYMENT' });
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['debts-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['pa-briefing'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('debts.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('debts.subtitle')}</p>
        </div>
        <button type="button" onClick={() => setDebtModalOpen(true)} className="ui-btn-primary h-10 text-xs">
          <Plus className="h-4 w-4" /> {t('debts.recordDebt')}
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <AppCard>
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">
              <ArrowUpRight className="h-4 w-4" /> {t('debts.lentCard')}
            </p>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">{formatCurrency(summary.totalLentOutstanding, currency)}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('debts.principalPrefix')} {formatCurrency(summary.totalLentPrincipal, currency)}</p>
          </AppCard>
          <AppCard>
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase text-rose-700 dark:text-rose-300">
              <ArrowDownLeft className="h-4 w-4" /> {t('debts.borrowedCard')}
            </p>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">{formatCurrency(summary.totalBorrowedOutstanding, currency)}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('debts.principalPrefix')} {formatCurrency(summary.totalBorrowedPrincipal, currency)}</p>
          </AppCard>
          <AppCard>
            <p className="text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">{t('debts.netCard')}</p>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">{formatCurrency(summary.netReceivable, currency)}</p>
          </AppCard>
        </div>
      )}

      <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        <button type="button" onClick={() => setView('debts')} className={`rounded-lg px-4 py-1.5 text-xs font-bold ${view === 'debts' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}>
          {t('debts.tabDebts')}
        </button>
        <button type="button" onClick={() => setView('contacts')} className={`rounded-lg px-4 py-1.5 text-xs font-bold ${view === 'contacts' ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}>
          {t('debts.tabContacts')}
        </button>
      </div>

      {view === 'debts' ? (
        <div className="space-y-4">
          {(data?.debts ?? []).map((debt) => {
            const expanded = expandedDebtId === debt.id;
            const phone = debt.contact.whatsappNumber || debt.contact.phone;
            const upi = debt.contact.upiId || debt.contact.notes?.match(/[\w.-]+@[\w.-]+/)?.[0];
            return (
              <AppCard key={debt.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={debt.direction === 'LENT' ? 'emerald' : 'rose'}>{debt.direction}</Badge>
                      <Badge variant={debt.status === 'SETTLED' ? 'indigo' : 'amber'}>{debt.status}</Badge>
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Contact: <strong className="text-slate-900 dark:text-white">{debt.contact.name}</strong>
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-slate-900 dark:text-white">{debt.title}</h3>
                    <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
                      <span>Principal: <strong>{formatCurrency(debt.principalDisplay, debt.currency)}</strong></span>
                      <span>Paid: <strong>{formatCurrency(debt.paidDisplay, debt.currency)}</strong></span>
                      <span>Due: <strong className="text-indigo-600 dark:text-indigo-400">{formatCurrency(debt.remainingDisplay, debt.currency)}</strong></span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {phone && debt.status !== 'SETTLED' && (
                      <>
                        <a
                          href={buildPhoneCallUrl(phone)}
                          onClick={() => trackContactInteraction(debt.contact.id, 'CALL', `Called ${debt.contact.name} (debt: ${debt.title})`)}
                          className="ui-btn-secondary h-8 px-2.5 text-xs"
                        >
                          <Phone className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('common.call')}
                        </a>
                        <a
                          href={buildWhatsAppUrl(phone, `Hello ${debt.contact.name}, pending amount for "${debt.title}": Rs ${debt.remainingDisplay}.`)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => trackContactInteraction(debt.contact.id, 'WHATSAPP', `WhatsApp to ${debt.contact.name} (debt: ${debt.title})`)}
                          className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                        </a>
                      </>
                    )}
                    {upi && debt.direction === 'BORROWED' && debt.status !== 'SETTLED' && (
                      <a href={buildUpiPayUrl({ vpa: upi, payeeName: debt.contact.name, amount: parseFloat(debt.remainingDisplay), note: debt.title })} className="inline-flex h-8 items-center gap-1 rounded-xl bg-violet-600 px-2.5 text-xs font-bold text-white">
                        <IndianRupee className="h-3.5 w-3.5" /> {t('common.upiPay')}
                      </a>
                    )}
                    {debt.status !== 'SETTLED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => debtRemindMutation.mutate(debt)}
                          className="ui-btn-secondary px-3 py-2 text-xs"
                        >
                          <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('debts.remindBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRepayTarget(debt);
                            setError(null);
                          }}
                          className="ui-btn-primary px-3.5 py-2 text-xs"
                        >
                          {t('debts.repayBtn')}
                        </button>
                      </>
                    )}
                    <button type="button" onClick={() => setExpandedDebtId(expanded ? null : debt.id)} className="ui-btn-secondary px-3 py-2 text-xs">
                      {t('debts.ledgerLabel')} ({debt.payments.length}) {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-700">
                    <p className="mb-2 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">Immutable Audit History</p>
                    <div className="space-y-2">
                      {debt.payments.map((p) => (
                        <div key={p.id} className="app-subcard flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div>
                            <Badge variant={p.entryType === 'PAYMENT' ? 'emerald' : 'indigo'}>{p.entryType}</Badge>
                            <span className="ml-2 font-bold text-slate-900 dark:text-white">{formatCurrency(p.amount, debt.currency)}</span>
                            <span className="ml-2 text-slate-600 dark:text-slate-300">({p.paymentMethod})</span>
                            {p.note && <p className="mt-0.5 text-slate-600 dark:text-slate-300">{p.note}</p>}
                          </div>
                          <div className="text-right text-[11px] text-slate-500 dark:text-slate-400">
                            <p>{formatCurrency(p.balanceBefore, debt.currency)} → <strong className="text-slate-900 dark:text-white">{formatCurrency(p.balanceAfter, debt.currency)}</strong></p>
                            <p>{formatDateTime(p.paidAt, tz)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </AppCard>
            );
          })}
          {data && data.debts.length === 0 && <EmptyState icon={HandCoins} title="No debt records yet" description="Track money lent or borrowed with immutable audit logs." />}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(data?.contacts ?? []).map((c) => (
            <AppCard key={c.id}>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-white">{c.name}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{c.whatsappNumber || c.phone || c.relationship || 'Contact'}</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl bg-emerald-100 p-2 dark:bg-emerald-950">
                  <span className="text-slate-700 dark:text-slate-300">Receivable</span>
                  <p className="font-bold text-emerald-800 dark:text-emerald-200">{formatCurrency(c.lentOutstanding, currency)}</p>
                </div>
                <div className="rounded-xl bg-rose-100 p-2 dark:bg-rose-950">
                  <span className="text-slate-700 dark:text-slate-300">Payable</span>
                  <p className="font-bold text-rose-800 dark:text-rose-200">{formatCurrency(c.borrowedOutstanding, currency)}</p>
                </div>
                <div className="rounded-xl bg-indigo-100 p-2 dark:bg-indigo-950">
                  <span className="text-slate-700 dark:text-slate-300">Net</span>
                  <p className="font-bold text-indigo-800 dark:text-indigo-200">{formatCurrency(c.netPosition, currency)}</p>
                </div>
              </div>
              {(c.whatsappNumber || c.phone) && (
                <div className="mt-3 flex gap-2">
                  <a
                    href={buildPhoneCallUrl((c.whatsappNumber || c.phone)!)}
                    onClick={() => trackContactInteraction(c.id, 'CALL', `Called ${c.name} from Debts contacts`)}
                    className="ui-btn-secondary h-8 flex-1 text-xs"
                  >
                    <Phone className="h-3.5 w-3.5 text-indigo-600" /> {t('common.call')}
                  </a>
                  <a
                    href={buildWhatsAppUrl((c.whatsappNumber || c.phone)!, `Hello ${c.name}`)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => trackContactInteraction(c.id, 'WHATSAPP', `WhatsApp to ${c.name} from Debts contacts`)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 text-xs font-bold text-white"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                  </a>
                </div>
              )}
            </AppCard>
          ))}
        </div>
      )}

      <Modal open={debtModalOpen} onClose={() => setDebtModalOpen(false)} title={t('debts.recordDebt')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <div className="grid grid-cols-2 gap-2">
            {(['LENT', 'BORROWED'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDebtForm({ ...debtForm, direction: dir })}
                className={`h-10 rounded-xl text-xs font-bold ${debtForm.direction === dir ? 'bg-indigo-600 text-white' : 'ui-btn-secondary'}`}
              >
                {dir === 'LENT' ? t('debts.lentCard') : t('debts.borrowedCard')}
              </button>
            ))}
          </div>
          {caps.supportsContactsPicker && (
            <button
              type="button"
              onClick={async () => {
                const picked = await caps.pickPhoneContacts(false);
                if (picked[0]) setDebtForm((prev) => ({ ...prev, contactName: picked[0].name, contactPhone: picked[0].phone }));
              }}
              className="ui-btn-secondary w-full text-xs"
            >
              <Contact className="h-3.5 w-3.5 text-indigo-600" /> {t('mobileHub.pickFromPhone')}
            </button>
          )}
          <div className="grid grid-cols-2 gap-3">
            <input type="text" value={debtForm.contactName} onChange={(e) => setDebtForm({ ...debtForm, contactName: e.target.value })} placeholder={t('debts.contactNamePlaceholder')} className="ui-input" />
            <input type="text" value={debtForm.contactPhone} onChange={(e) => setDebtForm({ ...debtForm, contactPhone: e.target.value })} placeholder={t('debts.phonePlaceholder')} className="ui-input" />
          </div>
          <input type="text" value={debtForm.title} onChange={(e) => setDebtForm({ ...debtForm, title: e.target.value })} placeholder={t('debts.reasonPlaceholder')} className="ui-input" />
          <div className="grid grid-cols-2 gap-3">
            <input type="number" step="0.01" value={debtForm.principalAmount} onChange={(e) => setDebtForm({ ...debtForm, principalAmount: e.target.value })} placeholder={`${t('debts.amountPlaceholder')} (${currency})`} className="ui-input" />
            <input type="datetime-local" value={debtForm.dueDateLocal} onChange={(e) => setDebtForm({ ...debtForm, dueDateLocal: e.target.value })} className="ui-input" />
          </div>
          {debtForm.dueDateLocal && (
            <label className="app-subcard flex cursor-pointer items-center gap-2 p-3 text-xs font-bold text-slate-900 dark:text-white">
              <input type="checkbox" checked={debtForm.createReminder} onChange={(e) => setDebtForm({ ...debtForm, createReminder: e.target.checked })} />
              <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('debts.autoAlarmLabel')}
            </label>
          )}
          <button type="button" disabled={createDebtMutation.isPending || !debtForm.contactName || !debtForm.principalAmount || !debtForm.title} onClick={() => createDebtMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {createDebtMutation.isPending ? t('common.saving') : t('debts.saveDebtBtn')}
          </button>
        </div>
      </Modal>

      <Modal open={Boolean(repayTarget)} onClose={() => setRepayTarget(null)} title={`${t('debts.repayBtn')} — ${repayTarget?.contact.name ?? ''}`}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <p className="text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">{repayTarget ? formatCurrency(repayTarget.remainingDisplay, repayTarget.currency) : ''}</strong>
          </p>
          <input type="number" step="0.01" value={repayForm.amount} onChange={(e) => setRepayForm({ ...repayForm, amount: e.target.value })} placeholder={t('debts.repayAmountPlaceholder')} className="ui-input" />
          <select value={repayForm.paymentMethod} onChange={(e) => setRepayForm({ ...repayForm, paymentMethod: e.target.value })} className="ui-select">
            {['UPI', 'BANK', 'CASH', 'CARD', 'WALLET'].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <input type="text" value={repayForm.note} onChange={(e) => setRepayForm({ ...repayForm, note: e.target.value })} placeholder={t('debts.auditNotePlaceholder')} className="ui-input" />
          <button type="button" disabled={repayMutation.isPending || !repayForm.amount} onClick={() => repayMutation.mutate()} className="h-11 w-full rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
            {repayMutation.isPending ? t('common.saving') : t('debts.saveRepayBtn')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
