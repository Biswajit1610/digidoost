import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BellRing,
  BookOpen,
  Cake,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ClockAlert,
  Copy,
  FileUp,
  FolderPlus,
  History,
  Info,
  Mail,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
  Phone,
  Plus,
  Search,
  Settings2,
  Share2,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { AppCard, Badge, EmptyState, Modal } from '../../components/ui/Primitives';
import { AudioMemoCapture, AuthAudioPlayer } from '../../components/diary/AudioMemoRecorder';
import { buildPhoneCallUrl, buildSmsUrl, buildWhatsAppUrl, useMobileCapabilities } from '../../hooks/useMobileCapabilities';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { unlockAlarmAudio, useVoice } from '../../hooks/useVoice';
import { trackContactInteraction } from '../../utils/contactTracker';
import { formatDateTime, toLocalDateTimeInputValue } from '../../utils/format';
import { chunkArray, dedupeBulkContacts, SanitizedBulkContact, stripVcfPhotos } from '../../utils/vcfUtils';
import { NoteItem, WhatsappTemplateItem } from '../../types';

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

interface ScheduledGreetingItem {
  id: string;
  occasion: string;
  scheduledAt: string;
  messageText: string;
  repeatYearly: boolean;
}

interface ContactDiaryPreview {
  id: string;
  title: string;
  content: string;
  forDate: string | null;
  updatedAt: string;
  attachment: { id: string; originalName: string; mimeType: string; url: string } | null;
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
  scheduledGreetings?: ScheduledGreetingItem[];
  diaryCount?: number;
  recentDiary?: ContactDiaryPreview[];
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

const CYCLE_PRESETS: Array<{ days: number; labelEn: string; labelBn: string }> = [
  { days: 7, labelEn: '7d (1W)', labelBn: '৭ দিন' },
  { days: 15, labelEn: '15d', labelBn: '১৫ দিন' },
  { days: 30, labelEn: '30d (1M)', labelBn: '৩০ দিন (১ মাস)' },
  { days: 60, labelEn: '60d (2M)', labelBn: '৬০ দিন (২ মাস)' },
  { days: 90, labelEn: '90d (3M)', labelBn: '৯০ দিন (৩ মাস)' },
];

function nextAnniversaryDateInput(mmdd: string | null | undefined): string {
  if (!mmdd) return toLocalDateTimeInputValue(Date.now() + 86400_000).slice(0, 10) + 'T09:00';
  const parts = mmdd.split('-').map((n) => parseInt(n, 10));
  const month = parts.length === 3 ? parts[1] : parts[0];
  const day = parts.length === 3 ? parts[2] : parts[1];
  if (!month || !day) return toLocalDateTimeInputValue(Date.now() + 86400_000).slice(0, 10) + 'T09:00';
  const now = new Date();
  let target = new Date(now.getFullYear(), month - 1, day, 9, 0);
  if (target.getTime() < now.getTime()) {
    target = new Date(now.getFullYear() + 1, month - 1, day, 9, 0);
  }
  return toLocalDateTimeInputValue(target);
}

export function CirclePage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';
  const qc = useQueryClient();
  const caps = useMobileCapabilities();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const voiceLang = lang === 'bn' ? 'bn-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
  const voice = useVoice({ lang: voiceLang });

  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [filter, setFilter] = useState<'ALL' | 'CONNECTED' | 'NOT_CONNECTED' | 'UPCOMING'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 200);
  const [expandedContactId, setExpandedContactId] = useState<string | null>(null);

  const [contactModal, setContactModal] = useState(false);
  const [editingContact, setEditingContact] = useState<CircleContact | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<CircleGroupRow | null>(null);
  const [memberPickerGroup, setMemberPickerGroup] = useState<CircleGroupRow | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilterTab, setMemberFilterTab] = useState<'ALL' | 'IN_GROUP' | 'NOT_IN_GROUP'>('ALL');
  const [pickedContactIds, setPickedContactIds] = useState<string[]>([]);
  const [phonebookModalOpen, setPhonebookModalOpen] = useState(false);
  const [phonebookTargetGroup, setPhonebookTargetGroup] = useState<string>('FRIEND');
  const [deviceContacts, setDeviceContacts] = useState<SanitizedBulkContact[]>([]);
  const [deviceSelectedKeys, setDeviceSelectedKeys] = useState<string[]>([]);
  const [deviceSearch, setDeviceSearch] = useState('');
  const [phoneProgress, setPhoneProgress] = useState<string | null>(null);
  const [phoneImporting, setPhoneImporting] = useState(false);

  const [greetingTarget, setGreetingTarget] = useState<CircleContact | null>(null);
  const [diaryTarget, setDiaryTarget] = useState<CircleContact | null>(null);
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
    scheduledAt: toLocalDateTimeInputValue(Date.now() + 86400_000),
    repeatYearly: true,
  });

  const [diaryForm, setDiaryForm] = useState({
    forDate: toLocalDateTimeInputValue(new Date()).slice(0, 10),
    content: '',
    attachmentId: null as string | null,
    withAlarm: false,
    alarmAt: toLocalDateTimeInputValue(Date.now() + 3600_000),
  });

  const { data, isLoading: circleLoading } = useQuery({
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

  const { data: targetDiaryNotes = [], isLoading: loadingContactDiary } = useQuery({
    queryKey: ['notes', 'contact-diary', diaryTarget?.id],
    enabled: Boolean(diaryTarget?.id),
    queryFn: async () =>
      (await api.get('/notes', { params: { contactId: diaryTarget!.id } })).data.data.items as NoteItem[],
  });

  const groups = data?.groups ?? [];
  const allContacts = data?.contacts ?? [];

  const invalidateCircleAndRelated = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['circle-crm'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] }),
      qc.invalidateQueries({ queryKey: ['mobile-contacts'] }),
      qc.invalidateQueries({ queryKey: ['notes'] }),
      qc.invalidateQueries({ queryKey: ['calendar-month'] }),
      qc.invalidateQueries({ queryKey: ['calendar-day-plan'] }),
      qc.invalidateQueries({ queryKey: ['reminders'] }),
    ]);
  };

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

  const openMemberPickerFor = (grp: CircleGroupRow) => {
    setMemberPickerGroup(grp);
    setMemberSearch('');
    setMemberFilterTab('ALL');
    setPickedContactIds(allContacts.filter((c) => c.circleGroup === grp.code).map((c) => c.id));
    setError(null);
  };

  const openPhonebookForGroup = (groupCode?: string) => {
    const fallback = groupCode || (selectedGroup !== 'ALL' ? selectedGroup : 'FRIEND');
    setPhonebookTargetGroup(fallback);
    setDeviceContacts([]);
    setDeviceSelectedKeys([]);
    setDeviceSearch('');
    setPhoneProgress(null);
    setError(null);
    setPhonebookModalOpen(true);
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

  const openDiaryModal = (c: CircleContact) => {
    setDiaryTarget(c);
    setDiaryForm({
      forDate: toLocalDateTimeInputValue(new Date()).slice(0, 10),
      content: '',
      attachmentId: null,
      withAlarm: false,
      alarmAt: toLocalDateTimeInputValue(Date.now() + 3600_000),
    });
    setError(null);
  };

  const openGreetingModal = (c: CircleContact) => {
    const defaultOccasion =
      c.daysToBirthday !== null && c.daysToBirthday <= 45
        ? 'BIRTHDAY'
        : c.daysToAnniversary !== null && c.daysToAnniversary <= 45
        ? 'ANNIVERSARY'
        : 'BIRTHDAY';
    const defaultDate =
      defaultOccasion === 'BIRTHDAY'
        ? nextAnniversaryDateInput(c.birthday)
        : defaultOccasion === 'ANNIVERSARY'
        ? nextAnniversaryDateInput(c.anniversary)
        : toLocalDateTimeInputValue(Date.now() + 86400_000);
    const defaultMsg =
      defaultOccasion === 'BIRTHDAY'
        ? `Happy Birthday ${c.name}! Wishing you happiness, health, and success!`
        : defaultOccasion === 'ANNIVERSARY'
        ? `Happy Anniversary ${c.name}! Wishing you joy and togetherness!`
        : `Hello ${c.name}, thinking of you and hoping everything is going great!`;

    setGreetingTarget(c);
    setGreetForm({
      occasion: defaultOccasion,
      messageText: defaultMsg,
      scheduledAt: defaultDate,
      repeatYearly: defaultOccasion === 'BIRTHDAY' || defaultOccasion === 'ANNIVERSARY',
    });
    setError(null);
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
    onSuccess: async () => {
      setContactModal(false);
      setEditingContact(null);
      setError(null);
      setNotice(lang === 'bn' ? 'কন্ট্যাক্ট সেভ হয়েছে!' : 'Contact saved!');
      await invalidateCircleAndRelated();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const deleteContactMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/circle/contacts/${id}`),
    onSuccess: async () => {
      setContactModal(false);
      setEditingContact(null);
      setExpandedContactId(null);
      await invalidateCircleAndRelated();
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
        const res = await api.patch(`/circle/groups/${editingGroup.id}`, payload);
        return res.data.data.group as CircleGroupRow;
      }
      const res = await api.post('/circle/groups', payload);
      return res.data.data.group as CircleGroupRow;
    },
    onSuccess: async (savedGrp) => {
      const isNew = !editingGroup;
      setGroupModalOpen(false);
      setEditingGroup(null);
      setGroupForm({ name: '', defaultFrequencyDays: 15 });
      setError(null);
      setSelectedGroup(savedGrp.code);
      setNotice(
        lang === 'bn'
          ? `"${savedGrp.name}" গ্রুপটি আপডেট হয়েছে!`
          : `Group "${savedGrp.name}" saved cleanly!`
      );
      await qc.refetchQueries({ queryKey: ['circle-crm'] });
      if (isNew && allContacts.length > 0) {
        openMemberPickerFor(savedGrp);
      }
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/circle/groups/${id}`),
    onSuccess: async () => {
      setSelectedGroup('ALL');
      setGroupModalOpen(false);
      setEditingGroup(null);
      await qc.refetchQueries({ queryKey: ['circle-crm'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const assignMembersMutation = useMutation({
    mutationFn: async () => {
      if (!memberPickerGroup) return { addedCount: 0, removedCount: 0, totalInGroup: 0 };
      const res = await api.post(`/circle/groups/${memberPickerGroup.code}/members`, {
        contactIds: pickedContactIds,
        applyGroupFrequency: true,
        syncMembers: true,
      });
      return res.data.data as {
        addedCount?: number;
        removedCount?: number;
        updatedCount?: number;
        totalInGroup?: number;
      };
    },
    onSuccess: async (resData) => {
      const grpName = memberPickerGroup?.name || '';
      const added = resData?.addedCount ?? resData?.updatedCount ?? 0;
      const removed = resData?.removedCount ?? 0;
      const total = resData?.totalInGroup ?? pickedContactIds.length;
      setMemberPickerGroup(null);
      setNotice(
        lang === 'bn'
          ? `"${grpName}" আপডেট হয়েছে: +${added} যোগ হয়েছে, -${removed} Others-এ সরানো হয়েছে (মোট ${total} জন)।`
          : lang === 'hi'
          ? `"${grpName}" अपडेट हुआ: +${added} जोड़े गए, -${removed} Others में गए (कुल ${total})।`
          : `Updated "${grpName}": +${added} added, -${removed} moved to Others (${total} total).`
      );
      await qc.refetchQueries({ queryKey: ['circle-crm'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const markContactedMutation = useMutation({
    mutationFn: async (id: string) => api.post(`/circle/contacts/${id}/mark-contacted`),
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: ['circle-crm'] });
      const previous = qc.getQueryData(['circle-crm']);
      qc.setQueryData(['circle-crm'], (old: Record<string, unknown> | undefined) => {
        if (!old || !Array.isArray(old.contacts)) return old;
        const contacts = (old.contacts as CircleContact[]).map((c) =>
          c.id === id
            ? {
                ...c,
                isConnected: true,
                isOverdueContact: false,
                hasEverConnected: true,
                daysSinceContact: 0,
                daysRemaining: c.contactFrequencyDays,
                lastContactedAt: new Date().toISOString(),
              }
            : c
        );
        return { ...old, contacts };
      });
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) qc.setQueryData(['circle-crm'], ctx.previous);
    },
    onSuccess: async () => {
      setNotice(
        lang === 'bn'
          ? 'কানেকশন আপডেট হয়েছে — এখন Connected (সবুজ)!'
          : lang === 'hi'
          ? 'कनेक्शन अपडेट हो गया — अब Connected (हरा)!'
          : 'Updated — contact is now Connected!'
      );
      await invalidateCircleAndRelated();
    },
  });

  const scheduleGreetingMutation = useMutation({
    mutationFn: async () => {
      if (!greetingTarget) return;
      unlockAlarmAudio();
      await api.post(`/circle/contacts/${greetingTarget.id}/schedule-greeting`, {
        occasion: greetForm.occasion,
        messageText: greetForm.messageText,
        scheduledAt: new Date(greetForm.scheduledAt).toISOString(),
        repeatYearly: greetForm.repeatYearly,
      });
    },
    onSuccess: async () => {
      setGreetingTarget(null);
      setNotice(t('circle.greetingScheduled'));
      await invalidateCircleAndRelated();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const cancelGreetingMutation = useMutation({
    mutationFn: async (reminderId: string) => api.delete(`/circle/greetings/${reminderId}`),
    onSuccess: async () => {
      setNotice(lang === 'bn' ? 'শিডিউল করা গ্রিটিংস বাতিল হয়েছে।' : 'Scheduled greeting removed.');
      await invalidateCircleAndRelated();
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const saveDiaryMutation = useMutation({
    mutationFn: async () => {
      if (!diaryTarget) return;
      unlockAlarmAudio();
      const text = diaryForm.content.trim() || (diaryForm.attachmentId ? 'Voice diary memo' : '');
      await api.post('/notes', {
        title: `To: ${diaryTarget.name}`,
        content: text,
        category: 'Diary',
        forDate: diaryForm.forDate || toLocalDateTimeInputValue(new Date()).slice(0, 10),
        contactId: diaryTarget.id,
        attachmentId: diaryForm.attachmentId,
        tags: ['diary', `person:${diaryTarget.name}`],
        reminderAt: diaryForm.withAlarm && diaryForm.alarmAt ? new Date(diaryForm.alarmAt).toISOString() : null,
        reminderCategory: 'EVENT',
        reminderPriority: 'HIGH',
      });
    },
    onSuccess: async () => {
      setDiaryForm((p) => ({ ...p, content: '', attachmentId: null, withAlarm: false }));
      setNotice(
        lang === 'bn'
          ? 'ডিজিটাল ডায়েরিতে সংরক্ষিত হয়েছে — ক্যালেন্ডার ও ডায়েরি পেজেও দেখা যাবে!'
          : 'Saved to Digital Diary — synced with Calendar & Notes!'
      );
      await invalidateCircleAndRelated();
      await qc.invalidateQueries({ queryKey: ['notes', 'contact-diary', diaryTarget?.id] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const deleteDiaryEntryMutation = useMutation({
    mutationFn: async (noteId: string) => api.delete(`/notes/${noteId}`),
    onSuccess: async () => {
      await invalidateCircleAndRelated();
      await qc.invalidateQueries({ queryKey: ['notes', 'contact-diary', diaryTarget?.id] });
    },
  });

  const deviceContactKey = (c: SanitizedBulkContact) => c.name.toLowerCase();

  const handleLoadDeviceContacts = async () => {
    setError(null);
    setPhoneProgress(null);
    setPhoneImporting(true);
    try {
      const picked = await caps.pickPhoneContacts(true);
      const cleaned = dedupeBulkContacts(picked);
      if (cleaned.length === 0) {
        setError(
          caps.supportsContactsPicker
            ? lang === 'bn'
              ? 'ফোন থেকে কোনো কন্ট্যাক্ট পাওয়া যায়নি অথবা Contacts পারমিশন বন্ধ আছে (ফোনের Settings > Apps > Digidoost > Permissions থেকে Allow করুন, অথবা নিচে .vcf ফাইল আপলোড করুন)।'
              : 'No contacts picked (on Android, allow Contacts permission in Phone Settings, or upload a .vcf file below).'
            : lang === 'bn'
            ? 'এই ব্রাউজারে ডাইরেক্ট ফোনবুক অ্যাক্সেস নেই — নিচের ".vcf ফাইল আপলোড" ব্যবহার করুন (Google Contacts থেকে Export করা যায়)।'
            : 'Direct phonebook picker is unavailable in this browser — use the ".vcf File Upload" button below.'
        );
        return;
      }
      setDeviceContacts(cleaned);
      setDeviceSelectedKeys([]);
      setDeviceSearch('');
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setPhoneImporting(false);
    }
  };

  const handleCommitDeviceContacts = async (mode: 'selected' | 'all') => {
    const sourceList =
      mode === 'all'
        ? deviceContacts
        : deviceContacts.filter((c) => deviceSelectedKeys.includes(deviceContactKey(c)));
    if (sourceList.length === 0) {
      setError(
        lang === 'bn'
          ? 'আগে যাদের যুক্ত করতে চান তাদের বাম পাশের টিক চিহ্ন (✓) দিন।'
          : 'Please tick at least one contact first, or tap "Import All".'
      );
      return;
    }

    setError(null);
    setPhoneImporting(true);
    try {
      const targetGrp = phonebookTargetGroup || 'FRIEND';
      const grp = groups.find((g) => g.code === targetGrp);
      const chunks = chunkArray(sourceList, 200);
      let importedTotal = 0;
      let doneSoFar = 0;

      for (const batch of chunks) {
        setPhoneProgress(
          lang === 'bn'
            ? `ইমপোর্ট হচ্ছে ${doneSoFar} / ${sourceList.length}...`
            : `Importing ${doneSoFar} / ${sourceList.length}...`
        );
        const res = await api.post('/circle/contacts/bulk', {
          circleGroup: targetGrp,
          overwriteGroup: true,
          items: batch,
        });
        importedTotal += Number(res.data?.data?.importedCount ?? batch.length);
        doneSoFar += batch.length;
      }

      setPhoneProgress(null);
      setDeviceContacts([]);
      setDeviceSelectedKeys([]);
      setPhonebookModalOpen(false);
      setSelectedGroup(targetGrp);
      setNotice(
        lang === 'bn'
          ? `${importedTotal} জন কন্ট্যাক্ট "${getGroupDisplayName(targetGrp, grp?.name)}" গ্রুপে সেভ হয়েছে!`
          : `${importedTotal} contact(s) saved into "${getGroupDisplayName(targetGrp, grp?.name)}"!`
      );
      await qc.refetchQueries({ queryKey: ['circle-crm'] });
      await invalidateCircleAndRelated();
    } catch (err) {
      setPhoneProgress(null);
      setError(extractApiError(err));
    } finally {
      setPhoneImporting(false);
    }
  };

  const handleVcfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setPhoneProgress(lang === 'bn' ? '.vcf ফাইল প্রসেস হচ্ছে...' : 'Processing .vcf file...');
    setPhoneImporting(true);
    try {
      const rawVcf = await file.text();
      const vcfContent = stripVcfPhotos(rawVcf);
      const targetGrp = phonebookTargetGroup || (selectedGroup !== 'ALL' ? selectedGroup : 'FRIEND');
      const grp = groups.find((g) => g.code === targetGrp);
      const res = await api.post('/debts/contacts/import-vcf', {
        vcfContent,
        circleGroup: targetGrp,
        contactFrequencyDays: grp?.defaultFrequencyDays || 15,
        overwriteGroup: true,
      });
      const count = res.data?.data?.importedCount ?? 0;
      setPhoneProgress(null);
      setPhonebookModalOpen(false);
      setSelectedGroup(targetGrp);
      setNotice(
        lang === 'bn'
          ? `.vcf থেকে ${count}টি কন্ট্যাক্ট "${getGroupDisplayName(targetGrp, grp?.name)}" গ্রুপে ইমপোর্ট হয়েছে!`
          : `Imported ${count} contact(s) from .vcf into "${getGroupDisplayName(targetGrp, grp?.name)}"!`
      );
      await qc.refetchQueries({ queryKey: ['circle-crm'] });
      await invalidateCircleAndRelated();
    } catch (err) {
      setPhoneProgress(null);
      setError(extractApiError(err));
    } finally {
      setPhoneImporting(false);
    }
  };

  const groupFilteredContacts =
    selectedGroup === 'ALL' ? allContacts : allContacts.filter((c) => c.circleGroup === selectedGroup);

  const contacts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return groupFilteredContacts.filter((c) => {
      const connected = Boolean(c.isConnected ?? !c.isOverdueContact);
      if (filter === 'CONNECTED' && !connected) return false;
      if (filter === 'NOT_CONNECTED' && connected) return false;
      if (filter === 'UPCOMING') {
        const hasUpcoming =
          (c.daysToBirthday !== null && c.daysToBirthday <= 30) ||
          (c.daysToAnniversary !== null && c.daysToAnniversary <= 30);
        if (!hasUpcoming) return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.relationship || '').toLowerCase().includes(q) ||
        getGroupDisplayName(c.circleGroup, c.groupName).toLowerCase().includes(q)
      );
    });
  }, [groupFilteredContacts, filter, debouncedSearch, lang]);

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

  const filteredDeviceContacts = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    if (!q) return deviceContacts;
    return deviceContacts.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q)
    );
  }, [deviceContacts, deviceSearch]);

  const toggleDeviceContact = (key: string) => {
    setDeviceSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );
  };

  const initialInPickerGroupIds = useMemo(
    () =>
      memberPickerGroup
        ? allContacts.filter((c) => c.circleGroup === memberPickerGroup.code).map((c) => c.id)
        : [],
    [allContacts, memberPickerGroup]
  );

  const pickerDiff = useMemo(() => {
    const initSet = new Set(initialInPickerGroupIds);
    const pickedSet = new Set(pickedContactIds);
    let toAdd = 0;
    let toRemove = 0;
    pickedSet.forEach((id) => {
      if (!initSet.has(id)) toAdd += 1;
    });
    if (memberPickerGroup && memberPickerGroup.code !== 'OTHERS') {
      initSet.forEach((id) => {
        if (!pickedSet.has(id)) toRemove += 1;
      });
    }
    return { toAdd, toRemove };
  }, [initialInPickerGroupIds, pickedContactIds, memberPickerGroup]);

  const filteredModalContacts = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const pickedSet = new Set(pickedContactIds);
    return allContacts.filter((c) => {
      const isSelected = pickedSet.has(c.id);
      if (memberFilterTab === 'IN_GROUP' && !isSelected) return false;
      if (memberFilterTab === 'NOT_IN_GROUP' && isSelected) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.groupName || c.circleGroup).toLowerCase().includes(q)
      );
    });
  }, [allContacts, memberSearch, memberFilterTab, pickedContactIds]);

  const toggleContactCheck = (id: string) => {
    setPickedContactIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleDiaryVoiceToggle = () => {
    if (voice.isListening) {
      voice.stopListening();
      return;
    }
    const prefix = diaryForm.content.trim();
    voice.startListening((spoken) => {
      setDiaryForm((prev) => ({ ...prev, content: prefix ? `${prefix} ${spoken}` : spoken }));
    }, undefined, voiceLang);
  };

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
          <button
            type="button"
            onClick={() => openPhonebookForGroup()}
            className="ui-btn-secondary h-10 text-xs"
          >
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
            {lang === 'bn' ? 'কানেক্টেড' : lang === 'hi' ? 'कनेक्टेड' : 'Connected'}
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

      {/* Group Selector + Search + Bulk Add Members */}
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
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => openMemberPickerFor(activeGroupObj)}
                className="ui-btn-primary h-8 px-2.5 text-[11px]"
              >
                <Users className="h-3.5 w-3.5" />
                {lang === 'bn' ? 'কন্ট্যাক্ট বাছুন (✓)' : lang === 'hi' ? 'कॉन्टैक्ट चुनें (✓)' : 'Select Members (✓)'}
              </button>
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
                {lang === 'bn' ? 'গ্রুপ সেটিংস' : lang === 'hi' ? 'ग्रुप सेटिंग्स' : 'Target Days'}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-200/80 pt-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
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

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'bn' ? 'নাম বা নম্বর খুঁজুন...' : lang === 'hi' ? 'नाम या नंबर खोजें...' : 'Search name or phone...'}
              className="ui-input h-9 pl-8 text-xs"
            />
          </div>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Info className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
          <span>
            {lang === 'bn'
              ? 'যেকোনো নামে ট্যাপ করলেই কল, WhatsApp, ডায়েরি ও গ্রিটিংস খুলবে — আবার ট্যাপ বা অন্য নামে চাপলে বন্ধ হবে।'
              : lang === 'hi'
              ? 'किसी भी नाम पर टैप करने से Call, WhatsApp, डायरी व ग्रीटिंग्स खुलेंगी — दोबारा या दूसरे नाम पर टैप से बंद होगा।'
              : 'Tap any name (WhatsApp-style) to open its actions — tapping another contact or double-tapping closes it cleanly.'}
          </span>
        </p>
      </div>

      {/* WhatsApp-Style Compact Contact Rows (Single-Open Accordion) */}
      <div className="space-y-2">
        {circleLoading && (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="app-card h-16 animate-pulse bg-slate-100/80 dark:bg-slate-900/60" />
            ))}
          </div>
        )}
        {contacts.map((c) => {
          const phone = c.whatsappNumber || c.phone;
          const isConnected = Boolean(c.isConnected ?? !c.isOverdueContact);
          const isOpen = expandedContactId === c.id;
          const scheduledList = c.scheduledGreetings || [];
          const initials = c.name
            .split(/\s+/)
            .map((p) => p[0])
            .slice(0, 2)
            .join('')
            .toUpperCase();

          return (
            <div
              key={c.id}
              className={`app-card overflow-hidden transition ${
                isOpen
                  ? 'border-indigo-500/80 ring-1 ring-indigo-500/30 dark:border-indigo-400'
                  : isConnected
                  ? 'border-emerald-300/70 dark:border-emerald-800/70'
                  : 'border-rose-300/80 dark:border-rose-800/70'
              }`}
            >
              {/* Compact Collapsed Row */}
              <button
                type="button"
                onClick={() => setExpandedContactId((prev) => (prev === c.id ? null : c.id))}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div
                    className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white shadow-sm ${
                      isConnected
                        ? 'bg-gradient-to-br from-emerald-500 to-teal-600'
                        : 'bg-gradient-to-br from-rose-500 to-orange-500'
                    }`}
                  >
                    {initials || '?'}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                        isConnected ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                        {c.name}
                      </span>
                      {scheduledList.length > 0 && (
                        <Badge variant="amber">
                          🎂 {scheduledList[0].occasion === 'ANNIVERSARY' ? 'Anniv' : 'Greeting'} Scheduled ({scheduledList[0].scheduledAt.slice(5, 10)})
                        </Badge>
                      )}
                      {(c.diaryCount ?? 0) > 0 && (
                        <Badge variant="indigo">
                          <BookOpen className="h-3 w-3" /> {c.diaryCount}
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {phone ? `${phone} • ` : ''}
                      {getGroupDisplayName(c.circleGroup, c.groupName)}
                      {c.relationship ? ` (${c.relationship})` : ''}
                    </p>
                  </div>
                </div>

                {/* Status Badge RIGHT beside name + Accordion Chevron */}
                <div className="flex shrink-0 items-center gap-2">
                  {isConnected ? (
                    <Badge variant="emerald">
                      <CheckCircle2 className="h-3 w-3" />
                      <span className="hidden sm:inline">{lang === 'bn' ? 'কানেক্টেড' : 'Connected'}</span>
                    </Badge>
                  ) : (
                    <Badge variant="rose">
                      <ClockAlert className="h-3 w-3" />
                      <span className="hidden sm:inline">{lang === 'bn' ? 'নট কানেক্টেড' : 'Not Connected'}</span>
                    </Badge>
                  )}
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-indigo-600 dark:text-indigo-400' : ''
                    }`}
                  />
                </div>
              </button>

              {/* Expanded Action Drawer (ONLY visible for selected contact) */}
              {isOpen && (
                <div className="space-y-3 border-t border-slate-200/80 bg-slate-50/50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p
                      className={`font-bold ${
                        isConnected ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {isConnected
                        ? lang === 'bn'
                          ? `${c.daysSinceContact} দিন আগে কথা হয়েছে • আরও ${c.daysRemaining ?? 0} দিন বাকি (${c.contactFrequencyDays}d cycle)`
                          : `Contacted ${c.daysSinceContact}d ago • ${c.daysRemaining ?? 0}d left (${c.contactFrequencyDays}d cycle)`
                        : c.hasEverConnected
                        ? lang === 'bn'
                          ? `${c.daysSinceContact} দিন পার হয়েছে (লিমিট: ${c.contactFrequencyDays} দিন)`
                          : `Overdue: ${c.daysSinceContact}d without call (limit: ${c.contactFrequencyDays}d)`
                        : lang === 'bn'
                        ? `এখনো কল হয়নি — প্রতি ${c.contactFrequencyDays} দিনে কল করুন`
                        : `Not called yet — call every ${c.contactFrequencyDays} days`}
                    </p>

                    {(c.totalInteractions ?? 0) > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-teal-700 dark:text-teal-300">
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {c.callCount ?? 0}</span>
                        <span className="inline-flex items-center gap-1"><MessageCircle className="h-3 w-3" /> {c.whatsappCount ?? 0} WA</span>
                        {(c.smsCount ?? 0) > 0 && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {c.smsCount}</span>}
                      </div>
                    )}
                  </div>

                  {(c.daysToBirthday !== null || c.daysToAnniversary !== null) && (
                    <div className="flex flex-wrap gap-3 text-xs">
                      {c.daysToBirthday !== null && (
                        <span className="flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                          <Cake className="h-3.5 w-3.5" /> Birthday: {c.birthday} ({c.daysToBirthday === 0 ? 'Today!' : `in ${c.daysToBirthday}d`})
                        </span>
                      )}
                      {c.daysToAnniversary !== null && (
                        <span className="flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                          <CalendarClock className="h-3.5 w-3.5" /> Anniversary: {c.anniversary} ({c.daysToAnniversary === 0 ? 'Today!' : `in ${c.daysToAnniversary}d`})
                        </span>
                      )}
                    </div>
                  )}

                  {/* Scheduled Greetings Status Box */}
                  {scheduledList.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-amber-300/80 bg-amber-50/70 p-2.5 text-xs dark:border-amber-800 dark:bg-amber-950/40">
                      <p className="font-extrabold text-amber-800 dark:text-amber-300">
                        {lang === 'bn' ? 'শিডিউল করা গ্রিটিংস:' : 'Scheduled Greetings:'}
                      </p>
                      {scheduledList.map((gr) => (
                        <div key={gr.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                            🎉 {gr.occasion} — {formatDateTime(gr.scheduledAt, tz)} {gr.repeatYearly ? '(Yearly)' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => cancelGreetingMutation.mutate(gr.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" /> Cancel
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Quick Preview of Latest Diary Entries */}
                  {(c.recentDiary?.length ?? 0) > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-indigo-200/80 bg-white/80 p-2.5 text-xs dark:border-indigo-800/70 dark:bg-slate-900/70">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                          📔 {lang === 'bn' ? 'সাম্প্রতিক ডায়েরি নোটস:' : 'Recent Digital Diary Notes:'}
                        </span>
                        <button type="button" onClick={() => openDiaryModal(c)} className="text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                          {lang === 'bn' ? '+ আরও দেখুন / লিখুন' : '+ View All / Add'}
                        </button>
                      </div>
                      {c.recentDiary!.slice(0, 2).map((dn) => (
                        <div key={dn.id} className="border-t border-slate-200/70 pt-1.5 dark:border-slate-800">
                          <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            <span>📅 {dn.forDate || dn.updatedAt.slice(0, 10)}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-800 dark:text-slate-100">{dn.content}</p>
                          {dn.attachment?.id && (
                            <AuthAudioPlayer attachmentId={dn.attachment.id} label={lang === 'bn' ? 'ভয়েস শুনুন' : 'Play Voice'} />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Tidy Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
                    <button
                      type="button"
                      onClick={() => markContactedMutation.mutate(c.id)}
                      className="ui-btn-secondary h-8 px-2.5 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      {lang === 'bn' ? 'কথা হয়েছে' : 'Connected'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openDiaryModal(c)}
                      className="ui-btn-secondary h-8 border-indigo-300 bg-indigo-50/70 px-2.5 text-xs text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      {lang === 'bn' ? 'ডায়েরি' : 'Diary'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openGreetingModal(c)}
                      className="ui-btn-secondary h-8 px-2.5 text-xs"
                    >
                      <Share2 className="h-3.5 w-3.5 text-indigo-600" /> Greeting
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditContactModal(c)}
                      className="ui-btn-secondary h-8 px-2.5 text-xs"
                    >
                      <Pencil className="h-3.5 w-3.5 text-indigo-600" /> Edit
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {!circleLoading && contacts.length === 0 && (
          <EmptyState
            icon={Users}
            title={t('circle.title')}
            description={
              lang === 'bn'
                ? 'এই গ্রুপে বা সার্চে কোনো কন্ট্যাক্ট পাওয়া যায়নি। "+ মানুষ যোগ করুন" বা "কন্ট্যাক্ট বাছুন" ব্যবহার করুন।'
                : 'No contacts in this group or filter yet. Add people or use "Select Members" to organize your groups.'
            }
          />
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
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{formatDateTime(item.createdAt, tz)}</p>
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
              ? 'এখনো কোনো Call বা WhatsApp অ্যাকশন রেকর্ড হয়নি।'
              : 'No Calls or WhatsApp taps tracked yet.'}
          </p>
        )}
      </AppCard>

      {/* Phonebook Import Modal with Searchable Left-Checkbox Selector (Works on Web, PWA, iOS & Android APK!) */}
      <Modal
        open={phonebookModalOpen}
        onClose={() => setPhonebookModalOpen(false)}
        title={lang === 'bn' ? 'মোবাইল ফোনবুক ইমপোর্ট' : 'Import from Mobile Phonebook'}
      >
        <div className="space-y-3.5 text-xs">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          {phoneProgress && (
            <div className="rounded-xl bg-indigo-50 p-2.5 font-bold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200">
              {phoneProgress}
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
              {lang === 'bn' ? 'কোন গ্রুপে সেভ হবে?' : 'Save Contacts Into Group'}
            </label>
            <select
              value={phonebookTargetGroup}
              onChange={(e) => setPhonebookTargetGroup(e.target.value)}
              className="ui-select h-10 text-xs"
            >
              {groups.map((grp) => (
                <option key={grp.code} value={grp.code}>
                  {getGroupDisplayName(grp.code, grp.name)}
                </option>
              ))}
            </select>
          </div>

          {deviceContacts.length === 0 ? (
            <button
              type="button"
              disabled={phoneImporting}
              onClick={() => void handleLoadDeviceContacts()}
              className="ui-btn-primary h-11 w-full text-xs"
            >
              <UserPlus className="h-4 w-4" />
              {phoneImporting
                ? lang === 'bn'
                  ? 'ফোন থেকে কন্ট্যাক্ট লোড হচ্ছে...'
                  : 'Loading Phone Contacts...'
                : lang === 'bn'
                ? 'ফোনের সব কন্ট্যাক্ট লোড করুন'
                : 'Load All Phone Contacts'}
            </button>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                <span className="text-indigo-700 dark:text-indigo-300">
                  {deviceContacts.length} {lang === 'bn' ? 'টি কন্ট্যাক্ট পাওয়া গেছে' : 'contacts found'} • {deviceSelectedKeys.length}{' '}
                  {lang === 'bn' ? 'টি টিক করা' : 'ticked'}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDeviceSelectedKeys((prev) =>
                        Array.from(new Set([...prev, ...filteredDeviceContacts.map(deviceContactKey)]))
                      )
                    }
                    className="text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {lang === 'bn' ? 'সব টিক দিন' : 'Select Matching'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceSelectedKeys([])}
                    className="text-rose-600 hover:underline dark:text-rose-400"
                  >
                    {lang === 'bn' ? 'ক্লিয়ার' : 'Clear'}
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={deviceSearch}
                  onChange={(e) => setDeviceSearch(e.target.value)}
                  placeholder={lang === 'bn' ? 'নাম বা নম্বর খুঁজে টিক দিন...' : 'Search phonebook to tick...'}
                  className="ui-input h-9 pl-8 text-xs"
                />
              </div>

              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {filteredDeviceContacts.map((c) => {
                  const key = deviceContactKey(c);
                  const checked = deviceSelectedKeys.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleDeviceContact(key)}
                      className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                        checked
                          ? 'border-indigo-500 bg-indigo-50/80 dark:border-indigo-400 dark:bg-indigo-950/60'
                          : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          checked
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold text-slate-900 dark:text-white">{c.name}</p>
                        <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {c.phone || 'No number'}
                        </p>
                      </div>
                    </button>
                  );
                })}
                {filteredDeviceContacts.length === 0 && (
                  <p className="py-5 text-center text-xs text-slate-500">No matching contacts.</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={phoneImporting || deviceSelectedKeys.length === 0}
                  onClick={() => void handleCommitDeviceContacts('selected')}
                  className="ui-btn-primary h-10 text-xs"
                >
                  {lang === 'bn'
                    ? `টিক করা (${deviceSelectedKeys.length}) সেভ করুন`
                    : `Save Selected (${deviceSelectedKeys.length})`}
                </button>
                <button
                  type="button"
                  disabled={phoneImporting}
                  onClick={() => void handleCommitDeviceContacts('all')}
                  className="ui-btn-secondary h-10 text-xs"
                >
                  {lang === 'bn'
                    ? `সবগুলো ইমপোর্ট (${deviceContacts.length})`
                    : `Import All (${deviceContacts.length})`}
                </button>
              </div>
            </div>
          )}

          <div className="relative flex items-center py-1 text-[11px] font-bold uppercase text-slate-400">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
            <span className="mx-2">{lang === 'bn' ? 'অথবা ব্রাউজারের জন্য' : 'OR (All Browsers / iPhone / Desktop)'}</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
          </div>

          <label className="ui-btn-secondary flex h-11 w-full cursor-pointer items-center justify-center gap-2 text-xs">
            <FileUp className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>{lang === 'bn' ? '.vcf ফোনবুক ফাইল আপলোড করুন' : 'Upload .vcf Phonebook File'}</span>
            <input type="file" accept=".vcf,text/vcard" onChange={(e) => void handleVcfUpload(e)} className="hidden" />
          </label>
          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'টিপস: ফোনের সব নম্বর নামসহ/নাম ছাড়াই নিরাপদে লোড হবে; টিক চিহ্ন (✓) দেওয়া মানুষরাই সরাসরি সিলেক্ট করা গ্রুপে যুক্ত হবেন।'
              : 'Tip: Contacts without display names are kept safely using their phone number — tick (✓) exactly who goes into the chosen group.'}
          </p>
        </div>
      </Modal>

      {/* WhatsApp-Style Multi-Select Group Member Picker Modal (LEFT Checkboxes + True Add/Remove Sync) */}
      <Modal
        open={Boolean(memberPickerGroup)}
        onClose={() => setMemberPickerGroup(null)}
        title={
          memberPickerGroup
            ? lang === 'bn'
              ? `"${memberPickerGroup.name}" গ্রুপে কন্ট্যাক্ট বাছুন`
              : `Select Contacts for "${memberPickerGroup.name}"`
            : 'Select Contacts'
        }
      >
        <div className="space-y-3 text-xs">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-[11px] text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
            <span>
              {memberPickerGroup?.code === 'OTHERS'
                ? lang === 'bn'
                  ? 'টিক (✓) দেওয়া কন্ট্যাক্টগুলো Others-এ যুক্ত হবে। Others থেকে সরাতে Family/Friend-এ গিয়ে টিক দিন।'
                  : 'Ticked contacts move into Others. To move someone out, tick them inside Family / Friend / Business.'
                : lang === 'bn'
                ? `✓ টিক থাকলে "${memberPickerGroup?.name}"-এ থাকবে • টিক তুলে দিলে Others-এ সরে যাবে।`
                : `✓ Ticked = IN "${memberPickerGroup?.name}" • Unticked from this group = moved to Others (other groups untouched).`}
            </span>
            <button
              type="button"
              onClick={() => {
                const targetCode = memberPickerGroup?.code || 'FRIEND';
                setMemberPickerGroup(null);
                openPhonebookForGroup(targetCode);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
            >
              <UserPlus className="h-3 w-3" /> {lang === 'bn' ? 'ফোনবুক আনুন' : 'Load Phonebook'}
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {[
              { id: 'ALL', label: `${lang === 'bn' ? 'সব' : 'All'} (${allContacts.length})` },
              {
                id: 'IN_GROUP',
                label: `${lang === 'bn' ? 'টিক করা' : 'In Group'} (${pickedContactIds.length})`,
              },
              {
                id: 'NOT_IN_GROUP',
                label: `${lang === 'bn' ? 'বাকি' : 'Not in Group'} (${Math.max(0, allContacts.length - pickedContactIds.length)})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMemberFilterTab(tab.id as typeof memberFilterTab)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  memberFilterTab === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'নাম বা নম্বর লিখে সার্চ করে টিক দিন...' : 'Search name or phone to tick contacts...'}
              className="ui-input h-9 pl-8 text-xs"
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="text-indigo-700 dark:text-indigo-300">
              {pickedContactIds.length} {lang === 'bn' ? 'জন টিক করা' : 'ticked'}
              {(pickerDiff.toAdd > 0 || pickerDiff.toRemove > 0) && (
                <span className="ml-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                  (+{pickerDiff.toAdd} / -{pickerDiff.toRemove})
                </span>
              )}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  setPickedContactIds((prev) =>
                    Array.from(new Set([...prev, ...filteredModalContacts.map((c) => c.id)]))
                  )
                }
                className="text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {lang === 'bn' ? 'সব টিক দিন' : 'Select Matching'}
              </button>
              <button
                type="button"
                onClick={() => setPickedContactIds([])}
                className="text-rose-600 hover:underline dark:text-rose-400"
              >
                {lang === 'bn' ? 'সব তুলুন' : 'Clear'}
              </button>
            </div>
          </div>

          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {filteredModalContacts.map((c) => {
              const checked = pickedContactIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleContactCheck(c.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                    checked
                      ? 'border-indigo-500 bg-indigo-50/80 dark:border-indigo-400 dark:bg-indigo-950/60'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      checked
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                    }`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-slate-900 dark:text-white">{c.name}</p>
                    <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {c.phone || 'No number'} • {getGroupDisplayName(c.circleGroup, c.groupName)}
                    </p>
                  </div>
                  <Badge variant={checked ? 'emerald' : 'neutral'}>
                    {checked ? (lang === 'bn' ? 'গ্রুপে ✓' : 'IN ✓') : lang === 'bn' ? 'নেই' : 'OUT'}
                  </Badge>
                </button>
              );
            })}
            {filteredModalContacts.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-500">No matching contacts.</p>
            )}
          </div>

          <button
            type="button"
            disabled={assignMembersMutation.isPending}
            onClick={() => assignMembersMutation.mutate()}
            className="ui-btn-primary h-10 w-full text-sm"
          >
            {assignMembersMutation.isPending
              ? t('common.saving')
              : lang === 'bn'
              ? `সেভ করুন (${pickedContactIds.length} জন গ্রুপে)`
              : `Save Group (${pickedContactIds.length} Selected)`}
          </button>
        </div>
      </Modal>

      {/* Per-Contact Digital Diary Modal */}
      <Modal
        open={Boolean(diaryTarget)}
        onClose={() => {
          if (voice.isListening) voice.stopListening();
          setDiaryTarget(null);
        }}
        title={diaryTarget ? `📔 Digital Diary — To: ${diaryTarget.name}` : 'Digital Diary'}
      >
        <div className="max-h-[78vh] space-y-3.5 overflow-y-auto pr-1 text-xs">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-rose-800">{error}</div>}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block font-bold uppercase text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? 'ব্যক্তি (To)' : 'To Person'}
              </label>
              <input type="text" readOnly value={`To: ${diaryTarget?.name || ''}`} className="ui-input h-9 bg-indigo-50/60 font-bold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200" />
            </div>
            <div>
              <label className="mb-1 block font-bold uppercase text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? 'তারিখ (Date)' : 'Date'}
              </label>
              <input
                type="date"
                value={diaryForm.forDate}
                onChange={(e) => setDiaryForm({ ...diaryForm, forDate: e.target.value })}
                className="ui-input h-9"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-bold uppercase text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? 'কী কথা হলো / ডায়েরি নোট' : 'Note / Conversation Summary'}
              </label>
              <button
                type="button"
                onClick={handleDiaryVoiceToggle}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  voice.isListening
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                }`}
              >
                {voice.isListening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                {voice.isListening
                  ? lang === 'bn' ? 'থামান' : 'Stop'
                  : lang === 'bn' ? 'মুখে বলে লিখুন' : 'Voice Type'}
              </button>
            </div>
            <textarea
              rows={3}
              value={diaryForm.content}
              onChange={(e) => setDiaryForm({ ...diaryForm, content: e.target.value })}
              placeholder={
                lang === 'bn'
                  ? `${diaryTarget?.name || ''} এর সাথে কী কথা হলো বা জরুরি নোট লিখুন...`
                  : `Write notes or conversation details for ${diaryTarget?.name || ''}...`
              }
              className="ui-textarea"
            />
          </div>

          {/* Optional Voice Memo Recording */}
          <AudioMemoCapture
            attachmentId={diaryForm.attachmentId}
            onUploaded={(id) => setDiaryForm((prev) => ({ ...prev, attachmentId: id }))}
            onClear={() => setDiaryForm((prev) => ({ ...prev, attachmentId: null }))}
            lang={lang}
          />

          <div className="app-subcard space-y-2 p-2.5">
            <label className="flex cursor-pointer items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
              <input
                type="checkbox"
                checked={diaryForm.withAlarm}
                onChange={(e) => setDiaryForm({ ...diaryForm, withAlarm: e.target.checked })}
              />
              <BellRing className="h-3.5 w-3.5 text-indigo-600" />
              {lang === 'bn' ? 'এই ডায়েরি নোটের জন্য অ্যালার্ম সেট করুন' : 'Set Alarm Reminder for this Diary entry'}
            </label>
            {diaryForm.withAlarm && (
              <input
                type="datetime-local"
                value={diaryForm.alarmAt}
                onChange={(e) => setDiaryForm({ ...diaryForm, alarmAt: e.target.value })}
                className="ui-input h-9 text-xs"
              />
            )}
          </div>

          <button
            type="button"
            disabled={(!diaryForm.content.trim() && !diaryForm.attachmentId) || saveDiaryMutation.isPending}
            onClick={() => saveDiaryMutation.mutate()}
            className="ui-btn-primary h-10 w-full text-sm"
          >
            {saveDiaryMutation.isPending
              ? t('common.saving')
              : lang === 'bn'
              ? 'ডায়েরি ও ক্যালেন্ডারে সেভ করুন'
              : 'Save to Digital Diary'}
          </button>

          {/* Past Diary History for this Contact */}
          <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
            <p className="mb-2 font-extrabold text-slate-800 dark:text-slate-100">
              {lang === 'bn'
                ? `${diaryTarget?.name || ''} — আগের ডায়েরি তালিকা (${targetDiaryNotes.length})`
                : `Past Diary History with ${diaryTarget?.name || ''} (${targetDiaryNotes.length})`}
            </p>
            {loadingContactDiary ? (
              <p className="py-3 text-center text-slate-500">Loading...</p>
            ) : targetDiaryNotes.length > 0 ? (
              <div className="space-y-2">
                {targetDiaryNotes.map((dn) => (
                  <div key={dn.id} className="app-subcard p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="indigo">📅 {dn.forDate || dn.updatedAt.slice(0, 10)}</Badge>
                      <button
                        type="button"
                        onClick={() => deleteDiaryEntryMutation.mutate(dn.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                        title="Delete diary entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-xs text-slate-800 dark:text-slate-100">{dn.content}</p>
                    {dn.attachment?.id && (
                      <AuthAudioPlayer attachmentId={dn.attachment.id} label={lang === 'bn' ? 'ভয়েস মেসেজ শুনুন' : 'Play Voice Memo'} />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-3 text-center text-slate-500">
                {lang === 'bn' ? 'এখনো কোনো ডায়েরি লেখা হয়নি।' : 'No diary entries saved for this contact yet.'}
              </p>
            )}
          </div>
        </div>
      </Modal>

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

      {/* Add / Edit Group Modal with 15d / 30d / 60d (2M) / 90d (3M Quarterly) + Custom */}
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
              placeholder={lang === 'bn' ? 'যেমন: School, অফিস, আত্মীয়...' : 'e.g. School, Clients, College'}
              className="ui-input"
            />
          </div>
          <div>
            <label className="mb-1 block font-bold uppercase text-slate-600 dark:text-slate-300">
              {lang === 'bn' ? 'কত দিন অন্তর এই গ্রুপকে ফোন করবেন (দিন)' : 'Call Frequency Target (Days)'}
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={groupForm.defaultFrequencyDays}
              onChange={(e) => setGroupForm({ ...groupForm, defaultFrequencyDays: parseInt(e.target.value, 10) || 15 })}
              className="ui-input"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {CYCLE_PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => setGroupForm({ ...groupForm, defaultFrequencyDays: p.days })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    groupForm.defaultFrequencyDays === p.days
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {lang === 'bn' ? p.labelBn : p.labelEn}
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

      {/* Greetings Scheduler Modal with Duplicate Prevention + Honest Delivery Explanation */}
      <Modal
        open={Boolean(greetingTarget)}
        onClose={() => setGreetingTarget(null)}
        title={`Greetings & Wishes — ${greetingTarget?.name || ''}`}
      >
        <div className="space-y-3 text-xs">
          {error && <div className="rounded-xl bg-rose-100 p-2.5 text-rose-800">{error}</div>}

          {(greetingTarget?.scheduledGreetings?.length ?? 0) > 0 && (
            <div className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-800 dark:bg-amber-950/60">
              <p className="flex items-center gap-1.5 font-extrabold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" />
                {lang === 'bn'
                  ? 'ইতিমধ্যেই এই কন্ট্যাক্টের জন্য গ্রিটিংস শিডিউল করা আছে:'
                  : 'Already scheduled for this contact:'}
              </p>
              {greetingTarget!.scheduledGreetings!.map((gr) => (
                <div key={gr.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    • {gr.occasion} ({formatDateTime(gr.scheduledAt, tz)})
                  </span>
                  <button
                    type="button"
                    onClick={() => cancelGreetingMutation.mutate(gr.id)}
                    className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Occasion Selector */}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {(
              [
                { id: 'BIRTHDAY', label: '🎂 Birthday' },
                { id: 'ANNIVERSARY', label: '💍 Anniversary' },
                { id: 'CHECKIN', label: '👋 Check-in' },
                { id: 'SOCIAL_POST', label: '✨ Social Post' },
              ] as const
            ).map((occ) => (
              <button
                key={occ.id}
                type="button"
                onClick={() => {
                  const nextAt =
                    occ.id === 'BIRTHDAY'
                      ? nextAnniversaryDateInput(greetingTarget?.birthday)
                      : occ.id === 'ANNIVERSARY'
                      ? nextAnniversaryDateInput(greetingTarget?.anniversary)
                      : greetForm.scheduledAt;
                  setGreetForm((prev) => ({
                    ...prev,
                    occasion: occ.id,
                    scheduledAt: nextAt,
                    repeatYearly: occ.id === 'BIRTHDAY' || occ.id === 'ANNIVERSARY',
                    messageText:
                      occ.id === 'BIRTHDAY'
                        ? `Happy Birthday ${greetingTarget?.name || ''}! Wishing you happiness and success!`
                        : occ.id === 'ANNIVERSARY'
                        ? `Happy Anniversary ${greetingTarget?.name || ''}! Wishing you joyful years ahead!`
                        : prev.messageText,
                  }));
                }}
                className={`rounded-xl px-2 py-1.5 font-bold transition ${
                  greetForm.occasion === occ.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {occ.label}
              </button>
            ))}
          </div>

          {templates.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {templates.slice(0, 4).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() =>
                    setGreetForm((prev) => ({
                      ...prev,
                      messageText: tpl.body.replace(/\{\{\s*name\s*\}\}/gi, greetingTarget?.name || ''),
                    }))
                  }
                  className="ui-btn-secondary h-7 px-2 text-[11px]"
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          )}

          <textarea
            rows={3}
            value={greetForm.messageText}
            onChange={(e) => setGreetForm({ ...greetForm, messageText: e.target.value })}
            className="ui-textarea"
          />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="datetime-local"
              value={greetForm.scheduledAt}
              onChange={(e) => setGreetForm({ ...greetForm, scheduledAt: e.target.value })}
              className="ui-input h-9"
            />
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 font-bold dark:border-slate-700">
              <input
                type="checkbox"
                checked={greetForm.repeatYearly}
                onChange={(e) => setGreetForm({ ...greetForm, repeatYearly: e.target.checked })}
              />
              <span>{lang === 'bn' ? 'প্রতি বছর রিপিট' : 'Repeat Yearly'}</span>
            </label>
          </div>

          <p className="rounded-xl bg-indigo-50/70 p-2.5 text-[11px] leading-relaxed text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200">
            <Info className="mr-1 inline h-3.5 w-3.5" />
            {lang === 'bn'
              ? 'কীভাবে কাজ করে: নির্ধারিত দিনে ও সময়ে ফোনে অ্যালার্ম বাজবে এবং ১-ট্যাপ "WhatsApp পাঠান" বাটন দেখাবে (নিরাপত্তার কারণে WhatsApp অটোমেটিক মেসেজ পাঠায় না — আপনার ১ ট্যাপেই মেসেজ চলে যাবে)।'
              : 'How it works: At the scheduled date & time, Digidoost fires an Alarm + Notification with a 1-tap "Send on WhatsApp" button (Android privacy requires 1 tap before sending WhatsApp messages).'}
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(greetForm.messageText);
                setNotice('Greeting caption copied for WhatsApp / Social Post!');
              }}
              className="ui-btn-secondary h-10 flex-1 text-xs"
            >
              <Copy className="h-3.5 w-3.5" /> Copy Text
            </button>
            <button
              type="button"
              disabled={!greetForm.messageText.trim() || scheduleGreetingMutation.isPending}
              onClick={() => scheduleGreetingMutation.mutate()}
              className="ui-btn-primary h-10 flex-1 text-xs"
            >
              Schedule Greeting
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
