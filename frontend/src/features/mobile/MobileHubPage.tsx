import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  BellRing,
  Camera,
  CheckCircle2,
  Compass,
  Contact,
  Download,
  ExternalLink,
  FileUp,
  IndianRupee,
  Lock,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Share2,
  ShieldAlert,
  Smartphone,
  SunMedium,
  Trash2,
  Vibrate,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { AppCard, Badge, Modal } from '../../components/ui/Primitives';
import { AuthAttachmentImage } from '../../components/ui/AuthAttachmentImage';
import { playNotificationChime } from '../../hooks/useVoice';
import {
  buildPhoneCallUrl,
  buildUpiPayUrl,
  buildWhatsAppUrl,
  useMobileCapabilities,
} from '../../hooks/useMobileCapabilities';
import { trackContactInteraction } from '../../utils/contactTracker';
import { chunkArray, dedupeBulkContacts, stripVcfPhotos } from '../../utils/vcfUtils';
import { WhatsappTemplateItem } from '../../types';

interface ContactRow {
  id: string;
  name: string;
  phone?: string | null;
  whatsappNumber?: string | null;
  upiId?: string | null;
  relationship?: string | null;
}

export function MobileHubPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const financeLocked = user?.entitlements?.features?.finance === false;
  const qc = useQueryClient();
  const caps = useMobileCapabilities();

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
  const [capturedName, setCapturedName] = useState<string>('');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptTitle, setReceiptTitle] = useState('');
  const [receiptPaymentStatus, setReceiptPaymentStatus] = useState<'PAID' | 'DUE'>('PAID');

  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<WhatsappTemplateItem | null>(null);
  const [tplForm, setTplForm] = useState({ name: '', category: 'BIRTHDAY', body: '' });
  const [selectedRecipientPhone, setSelectedRecipientPhone] = useState('');
  const [selectedRecipientName, setSelectedRecipientName] = useState('');

  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [upiAmount, setUpiAmount] = useState('');
  const [upiNote, setUpiNote] = useState('Digidoost Note');

  const [coords, setCoords] = useState<{ lat: number; lng: number; mapsUrl: string } | null>(null);
  const [locLoading, setLocLoading] = useState(false);

  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const { data: contacts = [] } = useQuery({
    queryKey: ['mobile-contacts'],
    queryFn: async () => {
      const res = await api.get('/debts/contacts');
      return res.data.data.items as ContactRow[];
    },
  });

  const { data: waTemplates = [] } = useQuery({
    queryKey: ['whatsapp-templates'],
    queryFn: async () => {
      const res = await api.get('/whatsapp-templates');
      return res.data.data.items as WhatsappTemplateItem[];
    },
  });

  const { data: receiptAttachments = [] } = useQuery({
    queryKey: ['attachments-gallery'],
    queryFn: async () => {
      const res = await api.get('/attachments');
      return res.data.data.items as Array<{ id: string; originalName: string; mimeType: string; sizeBytes: number; createdAt: string }>;
    },
  });

  const saveContactMutation = useMutation({
    mutationFn: async (payload: { name: string; phone?: string; upiId?: string }) => {
      await api.post('/debts/contacts', {
        name: payload.name,
        phone: payload.phone || undefined,
        whatsappNumber: payload.phone || undefined,
        upiId: payload.upiId || undefined,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mobile-contacts'] });
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['debts-ledger'] });
      qc.invalidateQueries({ queryKey: ['pa-briefing'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
      setStatusMsg('Contact saved to your phonebook.');
    },
    onError: (err) => setErrorMsg(extractApiError(err)),
  });

  const importVcfMutation = useMutation({
    mutationFn: async (vcfContent: string) => {
      const res = await api.post('/debts/contacts/import-vcf', { vcfContent });
      return res.data.data.importedCount as number;
    },
    onSuccess: (count) => {
      qc.invalidateQueries({ queryKey: ['mobile-contacts'] });
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['debts-ledger'] });
      qc.invalidateQueries({ queryKey: ['pa-briefing'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
      setStatusMsg(`Imported ${count} contact(s) from .vcf phonebook cleanly!`);
    },
    onError: (err) => setErrorMsg(extractApiError(err)),
  });

  const saveExpenseMutation = useMutation({
    mutationFn: async () => {
      let attachmentId: string | null = null;
      if (capturedFile) {
        const fd = new FormData();
        fd.append('file', capturedFile);
        fd.append('entityType', 'TRANSACTION_RECEIPT');
        const upRes = await api.post('/attachments', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        attachmentId = upRes.data.data.attachment?.id || null;
      }
      await api.post('/finance/transactions', {
        title: receiptTitle.trim() || `Receipt (${capturedName || 'Camera'})`,
        amount: parseFloat(receiptAmount),
        direction: 'EXPENSE',
        paymentMode: 'UPI',
        paymentStatus: receiptPaymentStatus,
        attachmentId,
        description: capturedName ? `Receipt image uploaded: ${capturedName}` : undefined,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance-transactions'] });
      qc.invalidateQueries({ queryKey: ['finance-report'] });
      qc.invalidateQueries({ queryKey: ['finance-daily'] });
      qc.invalidateQueries({ queryKey: ['finance-budgets'] });
      qc.invalidateQueries({ queryKey: ['attachments-gallery'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
      setStatusMsg('Receipt photo & expense saved!');
      setReceiptAmount('');
      setReceiptTitle('');
      setCapturedFile(null);
      setCapturedPreview(null);
      setCapturedName('');
    },
    onError: (err) => setErrorMsg(extractApiError(err)),
  });

  const saveTemplateMutation = useMutation({
    mutationFn: async () => {
      if (editingTemplate) {
        await api.patch(`/whatsapp-templates/${editingTemplate.id}`, tplForm);
      } else {
        await api.post('/whatsapp-templates', tplForm);
      }
    },
    onSuccess: () => {
      setTplModalOpen(false);
      setEditingTemplate(null);
      setTplForm({ name: '', category: 'BIRTHDAY', body: '' });
      qc.invalidateQueries({ queryKey: ['whatsapp-templates'] });
      setStatusMsg('WhatsApp template saved cleanly!');
    },
    onError: (err) => setErrorMsg(extractApiError(err)),
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/whatsapp-templates/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp-templates'] }),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/attachments/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attachments-gallery'] }),
  });

  const renderTemplateText = (body: string) =>
    body
      .replace(/\{\{\s*name\s*\}\}/gi, selectedRecipientName || 'Friend')
      .replace(/\{\{\s*amount\s*\}\}/gi, upiAmount || '500');

  const handlePickAndroidContacts = async () => {
    setErrorMsg(null);
    try {
      const picked = await caps.pickPhoneContacts(true);
      const cleaned = dedupeBulkContacts(picked);
      if (cleaned.length === 0) {
        setErrorMsg(
          caps.supportsContactsPicker
            ? 'No contact selected (if blocked on Android, allow Contacts permission in Phone Settings or upload .vcf).'
            : 'Contact Picker is unavailable on desktop browsers; please use the ".vcf Phonebook Upload" button.'
        );
        return;
      }
      let importedCount = 0;
      for (const batch of chunkArray(cleaned, 200)) {
        const res = await api.post('/circle/contacts/bulk', {
          circleGroup: 'FRIEND',
          items: batch,
        });
        importedCount += Number(res.data?.data?.importedCount ?? batch.length);
      }
      qc.invalidateQueries({ queryKey: ['mobile-contacts'] });
      qc.invalidateQueries({ queryKey: ['circle-crm'] });
      qc.invalidateQueries({ queryKey: ['debts-ledger'] });
      qc.invalidateQueries({ queryKey: ['pa-briefing'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
      setStatusMsg(`Imported ${importedCount} contact(s) from your phonebook!`);
      setContactName(cleaned[0].name);
      setContactPhone(cleaned[0].phone || '');
    } catch (err) {
      setErrorMsg(extractApiError(err));
    }
  };

  const handleVcfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const cleaned = stripVcfPhotos(raw);
    importVcfMutation.mutate(cleaned);
    e.target.value = '';
  };

  const handleCameraCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCapturedFile(file);
    setCapturedName(file.name);
    if (!receiptTitle) setReceiptTitle(`Bill - ${file.name.replace(/\.[^.]+$/, '')}`);
    const reader = new FileReader();
    reader.onload = () => setCapturedPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="app-card p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
              <Smartphone className="h-3.5 w-3.5" /> {t('mobileHub.badge')}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
              {t('mobileHub.title')}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t('mobileHub.subtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
                caps.isOnline ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
              }`}
            >
              {caps.isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {caps.isOnline ? t('common.online') : t('common.offline')}
            </span>
            {caps.canInstall && (
              <button type="button" onClick={() => void caps.promptInstall()} className="ui-btn-primary text-xs">
                <Download className="h-4 w-4" /> {t('common.installApp')}
              </button>
            )}
          </div>
        </div>

        {statusMsg && (
          <div className="mt-4 flex items-center justify-between rounded-xl bg-emerald-100 px-4 py-2.5 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0" /> {statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg(null)} className="underline">{t('common.close')}</button>
          </div>
        )}
        {errorMsg && (
          <div className="mt-4 flex items-center justify-between rounded-xl bg-amber-100 px-4 py-2.5 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <span className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 shrink-0" /> {errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="underline">{t('common.close')}</button>
          </div>
        )}
      </div>

      {/* Saved Contacts Quickbook Grid */}
      <AppCard
        title={`${t('mobileHub.contactsTitle')} (${contacts.length})`}
        subtitle={t('mobileHub.subtitle')}
      >
        <div className="mb-4 flex flex-wrap gap-2">
          <button type="button" onClick={handlePickAndroidContacts} className="ui-btn-secondary w-full justify-center text-xs sm:w-auto">
            <Contact className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /> <span className="truncate">{t('mobileHub.pickFromPhone')}</span>
          </button>
          <label className="ui-btn-primary w-full cursor-pointer justify-center text-xs sm:w-auto">
            <FileUp className="h-4 w-4 shrink-0" /> <span className="truncate">{t('mobileHub.uploadVcf')}</span>
            <input type="file" accept=".vcf,text/vcard" onChange={handleVcfFile} className="hidden" />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contacts.map((c) => {
            const phone = c.whatsappNumber || c.phone || '';
            return (
              <div key={c.id} className="app-subcard flex flex-col justify-between gap-2 p-3.5">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{c.name}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{phone || 'No phone saved'}</p>
                  {c.upiId && <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">UPI: {c.upiId}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {phone && (
                    <>
                      <a
                        href={buildPhoneCallUrl(phone)}
                        onClick={() => trackContactInteraction(c.id, 'CALL', `Called ${c.name} from Mobile Hub`)}
                        className="ui-btn-secondary h-8 px-2.5 text-xs"
                      >
                        <Phone className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('common.call')}
                      </a>
                      <a
                        href={buildWhatsAppUrl(phone, `Hello ${c.name}, ${upiNote}`)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => trackContactInteraction(c.id, 'WHATSAPP', `WhatsApp to ${c.name} from Mobile Hub`)}
                        className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRecipientName(c.name);
                          setSelectedRecipientPhone(phone);
                          setStatusMsg(`Selected ${c.name} (${phone}) for WhatsApp templates below.`);
                        }}
                        className="ui-btn-secondary h-8 px-2.5 text-[11px]"
                      >
                        Templates
                      </button>
                    </>
                  )}
                  {c.upiId && (
                    <a
                      href={buildUpiPayUrl({ vpa: c.upiId, payeeName: c.name, amount: upiAmount ? parseFloat(upiAmount) : undefined, note: upiNote })}
                      className="inline-flex h-8 items-center gap-1 rounded-xl bg-violet-600 px-2.5 text-xs font-bold text-white"
                    >
                      <IndianRupee className="h-3.5 w-3.5" /> UPI
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </AppCard>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Manual Add Contact + Instant Launcher */}
        <AppCard title={t('mobileHub.addContactTitle')} subtitle={t('mobileHub.addContactSubtitle')}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder={t('mobileHub.namePlaceholder')} className="ui-input" />
              <input type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder={t('mobileHub.phonePlaceholder')} className="ui-input" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <input value={upiVpa} onChange={(e) => setUpiVpa(e.target.value)} placeholder={t('mobileHub.upiPlaceholder')} className="ui-input sm:col-span-2" />
              <input type="number" value={upiAmount} onChange={(e) => setUpiAmount(e.target.value)} placeholder={t('mobileHub.amountPlaceholder')} className="ui-input" />
            </div>
            <input value={upiNote} onChange={(e) => setUpiNote(e.target.value)} placeholder={t('mobileHub.msgPlaceholder')} className="ui-input" />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!contactName.trim() || saveContactMutation.isPending}
                onClick={() => saveContactMutation.mutate({ name: contactName.trim(), phone: contactPhone.trim(), upiId: upiVpa.trim() })}
                className="ui-btn-primary text-xs"
              >
                {t('mobileHub.saveContactBtn')}
              </button>
              {contactPhone.trim() && (
                <a
                  href={buildWhatsAppUrl(contactPhone, upiNote)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white"
                >
                  <MessageCircle className="h-4 w-4" /> {t('mobileHub.sendWaBtn')}
                </a>
              )}
            </div>
          </div>
        </AppCard>

        {/* Mobile Camera Receipt */}
        <AppCard title={t('mobileHub.cameraTitle')} subtitle={t('mobileHub.cameraSubtitle')}>
          {financeLocked ? (
            <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              <div className="flex items-center gap-2 font-bold">
                <Lock className="h-4 w-4 shrink-0" />
                <span>Receipt Expense Tracking is locked on the Free Plan.</span>
              </div>
              <Link to="/settings" className="ui-btn-primary inline-flex h-8 px-3 text-[11px]">
                Unlock Financial Wallet
              </Link>
            </div>
          ) : (
          <div className="space-y-3">
            <label className="app-subcard flex cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 px-4 py-5 text-center transition hover:border-indigo-500 dark:border-slate-600">
              <Camera className="h-7 w-7 text-indigo-600 dark:text-indigo-400" />
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{t('mobileHub.cameraAction')}</span>
              <input type="file" accept="image/*" capture="environment" onChange={handleCameraCapture} className="hidden" />
            </label>
            {capturedPreview && (
              <div className="app-subcard flex items-center gap-3 p-2.5">
                <img src={capturedPreview} alt="Receipt" loading="lazy" decoding="async" className="h-14 w-14 rounded-xl object-cover" />
                <span className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">{capturedName}</span>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <input value={receiptTitle} onChange={(e) => setReceiptTitle(e.target.value)} placeholder={t('mobileHub.receiptDescPlaceholder')} className="ui-input" />
              <input type="number" step="0.01" value={receiptAmount} onChange={(e) => setReceiptAmount(e.target.value)} placeholder={t('mobileHub.amountPlaceholder')} className="ui-input" />
              <select value={receiptPaymentStatus} onChange={(e) => setReceiptPaymentStatus(e.target.value as 'PAID' | 'DUE')} className="ui-select">
                <option value="PAID">{t('audio.paidBadge')}</option>
                <option value="DUE">{t('audio.dueBadge')}</option>
              </select>
            </div>
            <button
              type="button"
              disabled={!receiptAmount || parseFloat(receiptAmount) <= 0 || saveExpenseMutation.isPending}
              onClick={() => saveExpenseMutation.mutate()}
              className="ui-btn-primary text-xs"
            >
              <IndianRupee className="h-4 w-4" /> {t('audio.uploadReceiptBtn')}
            </button>

            <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
              <p className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">{t('audio.receiptVaultTitle')} ({receiptAttachments.length})</p>
              {receiptAttachments.length > 0 ? (
                <div className="space-y-1.5">
                  {receiptAttachments.slice(0, 5).map((att) => (
                    <div key={att.id} className="app-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                      <AuthAttachmentImage attachmentId={att.id} originalName={att.originalName} mimeType={att.mimeType} compact />
                      <button
                        type="button"
                        onClick={() => deleteAttachmentMutation.mutate(att.id)}
                        aria-label={t('common.delete')}
                        className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">No receipt photos uploaded yet — snap or choose a bill above to store it here.</p>
              )}
            </div>
          </div>
          )}
        </AppCard>

        {/* Editable Ready-Made WhatsApp Templates (WhatsApp Only, No SMS) */}
        <AppCard
          title={t('audio.waTemplatesTitle')}
          subtitle={t('audio.waTemplatesSubtitle')}
          action={
            <button
              type="button"
              onClick={() => {
                setEditingTemplate(null);
                setTplForm({ name: '', category: 'BIRTHDAY', body: 'Happy Birthday {{name}}! Wishing you happiness and success.' });
                setTplModalOpen(true);
              }}
              className="ui-btn-primary h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> {t('audio.addWaTemplate')}
            </button>
          }
        >
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={selectedRecipientName}
                onChange={(e) => setSelectedRecipientName(e.target.value)}
                placeholder="Recipient Name ({{name}})"
                className="ui-input h-9 text-xs"
              />
              <input
                type="tel"
                value={selectedRecipientPhone}
                onChange={(e) => setSelectedRecipientPhone(e.target.value)}
                placeholder="WhatsApp Number (+91...)"
                className="ui-input h-9 text-xs"
              />
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {waTemplates.map((tpl) => {
                const resolvedText = renderTemplateText(tpl.body);
                return (
                  <div key={tpl.id} className="app-subcard space-y-2 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{tpl.name}</span>
                        <Badge variant="emerald">{tpl.category}</Badge>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTemplate(tpl);
                            setTplForm({ name: tpl.name, category: tpl.category, body: tpl.body });
                            setTplModalOpen(true);
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                          title="Edit template"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTemplateMutation.mutate(tpl.id)}
                          className="rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                          title="Delete template"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{resolvedText}</p>
                    <div className="flex justify-end">
                      <a
                        href={buildWhatsAppUrl(selectedRecipientPhone || contactPhone || '+91', resolvedText)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> {t('audio.useTemplateBtn')}
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </AppCard>

        {/* GPS Location */}
        <AppCard title={t('mobileHub.gpsTitle')} subtitle={t('mobileHub.gpsSubtitle')}>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={locLoading}
              onClick={async () => {
                setLocLoading(true);
                try {
                  setCoords(await caps.getCurrentPosition());
                } catch (err) {
                  setErrorMsg((err as Error).message);
                } finally {
                  setLocLoading(false);
                }
              }}
              className="ui-btn-primary text-xs"
            >
              <Compass className="h-4 w-4" /> {locLoading ? t('mobileHub.searching') : t('mobileHub.findLocBtn')}
            </button>
            {coords && (
              <>
                <a href={coords.mapsUrl} target="_blank" rel="noreferrer" className="ui-btn-secondary text-xs">
                  <MapPin className="h-4 w-4 text-rose-500" /> Google Maps <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => caps.shareText(t('mobileHub.gpsTitle'), 'Location:', coords.mapsUrl)}
                  className="ui-btn-secondary text-xs"
                >
                  <Share2 className="h-4 w-4 text-emerald-600" /> {t('mobileHub.shareBtn')}
                </button>
              </>
            )}
          </div>
        </AppCard>

        {/* Hardware Sensors & Alarms */}
        <AppCard title={t('mobileHub.hardwareTitle')} subtitle={t('mobileHub.hardwareSubtitle')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                playNotificationChime();
                caps.vibrate([250, 100, 250]);
                setStatusMsg(t('mobileHub.testSoundSub'));
              }}
              className="app-subcard flex items-center gap-3 p-3 text-left transition hover:border-indigo-500"
            >
              <Vibrate className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">{t('mobileHub.testSoundTitle')}</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">{t('mobileHub.testSoundSub')}</p>
              </div>
            </button>

            <button
              type="button"
              onClick={async () => {
                if (typeof Notification === 'undefined') return;
                const p = await Notification.requestPermission();
                setNotifPerm(p);
              }}
              className="app-subcard flex items-center gap-3 p-3 text-left transition hover:border-indigo-500"
            >
              <BellRing className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">{t('mobileHub.pushPermTitle')}</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">{t('mobileHub.statusLabel')} {notifPerm}</p>
              </div>
            </button>

            <button type="button" onClick={() => caps.toggleWakeLock()} className="app-subcard flex items-center gap-3 p-3 text-left sm:col-span-2">
              <SunMedium className="h-5 w-5 text-amber-500" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {t('mobileHub.wakeLockTitle')} {caps.wakeLockActive ? t('mobileHub.wakeOn') : t('mobileHub.wakeOff')}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {t('mobileHub.wakeHint')}
                </p>
              </div>
            </button>
          </div>
        </AppCard>
      </div>

      <Modal open={tplModalOpen} onClose={() => setTplModalOpen(false)} title={t('audio.waTemplatesTitle')}>
        <div className="space-y-4">
          <input
            type="text"
            value={tplForm.name}
            onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
            placeholder="Template Title (e.g., Happy Birthday Wishes)"
            className="ui-input"
          />
          <select value={tplForm.category} onChange={(e) => setTplForm({ ...tplForm, category: e.target.value })} className="ui-select">
            <option value="BIRTHDAY">BIRTHDAY</option>
            <option value="ANNIVERSARY">ANNIVERSARY</option>
            <option value="PUJA">PUJA / FESTIVE</option>
            <option value="PAYMENT">PAYMENT</option>
            <option value="CUSTOM">CUSTOM</option>
          </select>
          <textarea
            rows={4}
            value={tplForm.body}
            onChange={(e) => setTplForm({ ...tplForm, body: e.target.value })}
            placeholder="Use {{name}} and {{amount}} placeholders..."
            className="ui-textarea"
          />
          <button
            type="button"
            disabled={!tplForm.name.trim() || !tplForm.body.trim() || saveTemplateMutation.isPending}
            onClick={() => saveTemplateMutation.mutate()}
            className="ui-btn-primary h-11 w-full text-sm"
          >
            {saveTemplateMutation.isPending ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
