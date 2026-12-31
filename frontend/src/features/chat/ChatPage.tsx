import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  BellRing,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Globe,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Pencil,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { api, extractApiError, fetchWithAuth } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { useSiteConfig } from '../../app/SiteConfigContext';
import { AiOrb } from '../../components/companion/AiOrb';
import { LiveVoiceWaveform } from '../../components/companion/LiveVoiceWaveform';
import { MarkdownRenderer } from '../../components/chat/MarkdownRenderer';
import { Badge } from '../../components/ui/Primitives';
import { useVoice } from '../../hooks/useVoice';
import { formatDateTime } from '../../utils/format';
import { ReminderItem } from '../../types';

interface ChatMessageItem {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM' | 'TOOL';
  content: string;
  provider?: string | null;
  model?: string | null;
  requiresConfirmation?: boolean;
  confirmationStatus?: 'NONE' | 'PENDING' | 'CONFIRMED' | 'REJECTED';
  toolCalls?: Array<{ status: string; toolName: string; error?: string }>;
  metadata?: { feedbackRating?: number };
  createdAt: string;
  isStreaming?: boolean;
}

const TOTAL_REMINDER_CHIPS = [
  'Set an alarm at 6 AM tomorrow',
  'Message a friend on WhatsApp saying see you tomorrow',
  'Remind me every 2 hours to drink water',
  'Spent 50 on groceries today',
  'Lent 500 to a friend for tickets',
  'Going to Airport tomorrow 8 AM',
];

export function ChatPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { settings } = useSiteConfig();
  const [searchParams, setSearchParams] = useSearchParams();
  const aiStatus = settings?.aiStatus;
  const adminProviders = aiStatus?.configured ? aiStatus.providers : [];
  const queryClient = useQueryClient();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';
  const apiBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';

  const [activeConvId, setActiveConvId] = useState<string | undefined>(undefined);
  const [localMessages, setLocalMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [preferredProvider, setPreferredProvider] = useState<string>('');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceLang, setVoiceLang] = useState<'bn-IN' | 'hi-IN' | 'en-IN'>(() => {
    try {
      const saved = localStorage.getItem('digidoost_voice_lang');
      if (saved === 'bn-IN' || saved === 'hi-IN' || saved === 'en-IN') return saved;
    } catch {
      // ignore
    }
    return i18n.language.startsWith('hi') ? 'hi-IN' : i18n.language.startsWith('en') ? 'en-IN' : 'bn-IN';
  });
  const [voiceAutoSend, setVoiceAutoSend] = useState(true);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  const quickChips = (t('chat.quickChips', { returnObjects: true }) as string[]) || TOTAL_REMINDER_CHIPS;

  useEffect(() => {
    if (i18n.language.startsWith('hi')) setVoiceLang('hi-IN');
    else if (i18n.language.startsWith('en')) setVoiceLang('en-IN');
    else setVoiceLang('bn-IN');
  }, [i18n.language]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const usedVoiceRef = useRef(false);

  const persona = user?.aiPersonas?.[0];
  const personaName = persona?.name || 'Digidoost';
  const firstName = user?.profile?.firstName || user?.profile?.displayName?.split(' ')[0] || t('common.friendLabel');

  const {
    isListening,
    isSpeaking,
    audioLevel,
    voiceGender,
    setVoiceGender,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    voiceError,
  } = useVoice({
    lang: voiceLang,
    rate: persona?.voiceRate ?? 1,
    pitch: persona?.voicePitch ?? 1,
  });

  const { data: convList = [] } = useQuery({
    queryKey: ['ai-conversations'],
    queryFn: async () => {
      const res = await api.get('/ai/conversations');
      return res.data.data.items as Array<{ id: string; title: string }>;
    },
  });

  const { data: convDetail } = useQuery({
    queryKey: ['ai-messages', activeConvId],
    enabled: Boolean(activeConvId),
    queryFn: async () => {
      const res = await api.get(`/ai/conversations/${activeConvId}/messages`);
      return res.data.data as { messages: ChatMessageItem[] };
    },
  });

  const { data: upcomingReminders = [] } = useQuery({
    queryKey: ['chat-sidebar-reminders'],
    queryFn: async () => {
      const res = await api.get('/reminders');
      return (res.data.data.items as ReminderItem[]).filter((r) => ['PENDING', 'SNOOZED', 'TRIGGERED'].includes(r.status)).slice(0, 5);
    },
    refetchInterval: 20_000,
  });

  useEffect(() => {
    if (streamingRef.current) return;
    if (convDetail?.messages) setLocalMessages(convDetail.messages);
    else if (!activeConvId) setLocalMessages([]);
  }, [activeConvId, convDetail?.messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [localMessages.length]);

  const confirmMutation = useMutation({
    mutationFn: async ({ messageId, approved }: { messageId: string; approved: boolean }) => {
      await api.post(`/ai/messages/${messageId}/confirm`, { approved });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ai-messages', activeConvId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['chat-sidebar-reminders'] });
    },
    onError: (err) => setErrorMsg(extractApiError(err)),
  });

  const summarizeMutation = useMutation({
    mutationFn: async () => {
      if (!activeConvId) return null;
      await api.post(`/ai/conversations/${activeConvId}/summarize`);
      return true;
    },
    onSuccess: () => {
      setNotice('Conversation summary saved to your personal memory.');
      queryClient.invalidateQueries({ queryKey: ['memories'] });
    },
    onError: (err) => setErrorMsg(extractApiError(err)),
  });

  const reminderActionMutation = useMutation({
    mutationFn: async ({ id, type }: { id: string; type: 'complete' | 'snooze' }) => {
      if (type === 'complete') await api.post(`/reminders/${id}/complete`);
      else await api.post(`/reminders/${id}/snooze`, { snoozeMinutes: 15 });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['chat-sidebar-reminders'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const deleteConvMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/ai/conversations/${id}`);
      return id;
    },
    onSuccess: (deletedId) => {
      if (activeConvId === deletedId) {
        setActiveConvId(undefined);
        setLocalMessages([]);
      }
      queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
    },
  });

  const handleStreamSend = async (opts?: { overrideText?: string }) => {
    const text = (opts?.overrideText ?? input).trim();
    if (!text || isStreaming) return;
    setErrorMsg(null);
    setNotice(null);
    if (!opts?.overrideText) setInput('');

    let uploadedIds: string[] = [];
    if (attachments.length > 0) {
      try {
        const fd = new FormData();
        attachments.forEach((f) => fd.append('files', f));
        const upRes = await api.post('/ai/attachments', fd);
        uploadedIds = (upRes.data.data.attachments as Array<{ id: string }>).map((a) => a.id);
        setAttachments([]);
      } catch (err) {
        setErrorMsg(extractApiError(err));
        return;
      }
    }

    const tempUserId = `u_${Date.now()}`;
    const tempBotId = `a_${Date.now()}`;
    setLocalMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'USER', content: text, createdAt: new Date().toISOString() },
      { id: tempBotId, role: 'ASSISTANT', content: '', createdAt: new Date().toISOString(), isStreaming: true },
    ]);

    streamingRef.current = true;
    setIsStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let accumulated = '';
    let resolvedConvId = activeConvId;

    try {
      const resp = await fetchWithAuth(`${apiBase}/ai/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          conversationId: activeConvId,
          message: text,
          channel: usedVoiceRef.current ? 'VOICE' : 'WEB',
          preferredProvider: preferredProvider || undefined,
          webSearchEnabled,
          attachmentIds: uploadedIds.length ? uploadedIds : undefined,
        }),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const block of events) {
          const lines = block.split('\n');
          const evLine = lines.find((l) => l.startsWith('event:'));
          const dataLine = lines.find((l) => l.startsWith('data:'));
          if (!evLine || !dataLine) continue;
          const evType = evLine.slice(6).trim();
          const payload = JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;

          if (evType === 'ready') {
            if (payload.requestId) setActiveRequestId(String(payload.requestId));
            if (payload.conversationId) resolvedConvId = String(payload.conversationId);
          } else if (evType === 'delta' && payload.delta) {
            accumulated += String(payload.delta);
            setLocalMessages((prev) =>
              prev.map((m) => (m.id === tempBotId ? { ...m, content: accumulated } : m))
            );
          } else if (evType === 'done') {
            const assistantMsg = payload.assistantMessage as ChatMessageItem | undefined;
            if (payload.conversationId) resolvedConvId = String(payload.conversationId);
            setLocalMessages((prev) =>
              prev.map((m) =>
                m.id === tempBotId
                  ? {
                      ...m,
                      id: assistantMsg?.id || tempBotId,
                      content: assistantMsg?.content || accumulated,
                      provider: String(payload.provider || 'COMPANION'),
                      model: String(payload.model || ''),
                      toolCalls: (payload.toolOutcomes as ChatMessageItem['toolCalls']) || [],
                      requiresConfirmation: assistantMsg?.requiresConfirmation,
                      confirmationStatus: assistantMsg?.confirmationStatus,
                      isStreaming: false,
                    }
                  : m
              )
            );
          } else if (evType === 'error') {
            setErrorMsg(String(payload.message || 'Streaming error'));
          }
        }
      }

      if (resolvedConvId && resolvedConvId !== activeConvId) setActiveConvId(resolvedConvId);
      if (autoSpeak && accumulated) speak(accumulated.replace(/\[[^\]]+\]\([^)]+\)/g, '').slice(0, 750), { lang: voiceLang });
      usedVoiceRef.current = false;
      queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
      queryClient.invalidateQueries({ queryKey: ['chat-sidebar-reminders'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['pa-briefing'] });
      queryClient.invalidateQueries({ queryKey: ['finance-report'] });
      queryClient.invalidateQueries({ queryKey: ['debts-ledger'] });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setErrorMsg((err as Error).message);
      setLocalMessages((prev) => prev.map((m) => (m.id === tempBotId ? { ...m, isStreaming: false } : m)));
    } finally {
      streamingRef.current = false;
      setIsStreaming(false);
      setActiveRequestId(null);
    }
  };

  useEffect(() => {
    const promptParam = searchParams.get('prompt');
    if (promptParam && promptParam.trim()) {
      setSearchParams({}, { replace: true });
      void handleStreamSend({ overrideText: promptParam.trim() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStopStream = async () => {
    abortRef.current?.abort();
    if (activeRequestId) await api.post('/ai/chat/stop', { requestId: activeRequestId }).catch(() => undefined);
    setIsStreaming(false);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editingText.trim()) return;
    await api.patch(`/ai/messages/${id}`, { content: editingText.trim() }).catch(() => undefined);
    setEditingId(null);
    await handleStreamSend({ overrideText: editingText.trim() });
  };

  const handleFeedback = async (id: string, rating: 1 | -1) => {
    await api.post(`/ai/messages/${id}/feedback`, { rating }).catch(() => undefined);
    setLocalMessages((prev) => prev.map((m) => (m.id === id ? { ...m, metadata: { ...m.metadata, feedbackRating: rating } } : m)));
  };

  const orbState = isStreaming ? 'thinking' : isListening ? 'listening' : isSpeaking ? 'speaking' : 'idle';

  return (
    <div className="relative grid h-[calc(100dvh-10.5rem)] grid-cols-1 gap-4 lg:h-[calc(100dvh-7.8rem)] lg:grid-cols-12">
      <div
        className={`${
          mobilePanelOpen
            ? 'fixed inset-0 z-50 flex flex-col gap-4 bg-white p-4 dark:bg-slate-950 lg:static lg:z-auto lg:bg-transparent lg:p-0'
            : 'hidden'
        } flex-col gap-4 lg:col-span-3 lg:flex`}
      >
        {mobilePanelOpen && (
          <div className="flex items-center justify-between lg:hidden">
            <span className="text-sm font-bold text-slate-900 dark:text-white">{t('chat.sessionsTitle')}</span>
            <button type="button" onClick={() => setMobilePanelOpen(false)} className="ui-btn-secondary px-3 py-1.5 text-xs">
              {t('common.close')}
            </button>
          </div>
        )}

        <div className="app-card flex flex-1 flex-col overflow-hidden p-4">
          <button
            type="button"
            onClick={() => {
              setActiveConvId(undefined);
              setLocalMessages([]);
              setMobilePanelOpen(false);
            }}
            className="ui-btn-primary mb-3 h-10 w-full text-xs"
          >
            <MessageSquarePlus className="h-4 w-4" /> {t('chat.newChat')}
          </button>

          <p className="mb-2 px-1 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">{t('chat.sessionsTitle')}</p>
          <div className="flex-1 space-y-1 overflow-y-auto pr-1">
            {convList.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
                  activeConvId === c.id
                    ? 'bg-indigo-100 font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveConvId(c.id);
                    setMobilePanelOpen(false);
                  }}
                  className="min-w-0 flex-1 truncate text-left"
                >
                  {c.title}
                </button>
                <button type="button" onClick={() => deleteConvMutation.mutate(c.id)} className="text-slate-500 hover:text-rose-600">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="app-card p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-slate-800 dark:text-slate-100">
              <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('dashboard.upcomingAlarmsTitle')}
            </span>
            <Badge variant="indigo">{upcomingReminders.length}</Badge>
          </div>
          <div className="space-y-2">
            {upcomingReminders.slice(0, 3).map((r) => (
              <div key={r.id} className="app-subcard p-2.5 text-xs">
                <p className="truncate font-bold text-slate-900 dark:text-white">{r.title}</p>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <Clock className="h-3 w-3" /> {formatDateTime(r.snoozedUntil || r.scheduledAt, tz)}
                </p>
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => reminderActionMutation.mutate({ id: r.id, type: 'complete' })}
                    className="rounded-lg bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => reminderActionMutation.mutate({ id: r.id, type: 'snooze' })}
                    className="ui-btn-secondary px-2 py-1 text-[10px]"
                  >
                    +15m
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="app-card flex flex-col overflow-hidden p-4 sm:p-5 lg:col-span-9">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
          <div className="flex items-center gap-3">
            <AiOrb size="sm" styleKey={persona?.avatarStyle} state={orbState} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-extrabold text-slate-900 dark:text-white">{personaName}</h1>
                <Badge variant="emerald">
                  <ShieldCheck className="h-3 w-3" />{' '}
                  {aiStatus?.configured && aiStatus.defaultLabel
                    ? `${aiStatus.defaultLabel} Live`
                    : 'Assistant Ready'}
                </Badge>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {t('chat.authBanner')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setMobilePanelOpen(true)} className="ui-btn-secondary h-8 px-2.5 text-xs lg:hidden">
              <Clock className="h-3.5 w-3.5" /> {t('chat.sessionsTitle')}
            </button>

            <button
              type="button"
              onClick={() => setWebSearchEnabled((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold ${
                webSearchEnabled
                  ? 'border-indigo-500 bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                  : 'ui-btn-secondary py-0 text-xs'
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> {t('chat.webSearch')}
            </button>

            <select
              value={voiceLang}
              onChange={(e) => {
                const next = e.target.value as 'bn-IN' | 'hi-IN' | 'en-IN';
                setVoiceLang(next);
                try {
                  localStorage.setItem('digidoost_voice_lang', next);
                } catch {
                  // ignore
                }
              }}
              aria-label="Voice Language"
              className="ui-select h-8 w-auto px-2 text-xs font-bold"
            >
              <option value="bn-IN">বাংলা ভয়েস</option>
              <option value="hi-IN">हिन्दी वॉइस</option>
              <option value="en-IN">English Voice</option>
            </select>

            <button
              type="button"
              onClick={() => setVoiceGender(voiceGender === 'female' ? 'male' : 'female')}
              title="Switch neural voice speaker"
              className="ui-btn-secondary h-8 px-2.5 text-[11px] font-bold"
            >
              {voiceGender === 'female' ? 'Female' : 'Male'}
            </button>

            <button
              type="button"
              onClick={() => setVoiceAutoSend((v) => !v)}
              className={`hidden h-8 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold sm:inline-flex ${
                voiceAutoSend
                  ? 'border-emerald-500 bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                  : 'ui-btn-secondary py-0'
              }`}
            >
              <Zap className="h-3 w-3" /> {t('chat.voiceAutoSend')}
            </button>

            {adminProviders.length > 0 && (
              <select
                value={preferredProvider}
                onChange={(e) => setPreferredProvider(e.target.value)}
                aria-label="AI Provider"
                className="ui-select h-8 w-auto px-2 text-xs font-semibold"
              >
                <option value="">Auto ({aiStatus?.defaultLabel || 'Default'})</option>
                {adminProviders.map((p) => (
                  <option key={p.id} value={p.provider}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                if (isSpeaking) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              className="ui-btn-secondary h-8 px-2.5 text-xs"
            >
              {autoSpeak ? <Volume2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>

            {activeConvId && (
              <button
                type="button"
                disabled={summarizeMutation.isPending || localMessages.length < 2}
                onClick={() => summarizeMutation.mutate()}
                className="ui-btn-secondary h-8 px-2.5 text-xs disabled:opacity-40"
              >
                <BookOpen className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="hidden sm:inline">Save Memory</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto pr-1">
          {localMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-4 text-center">
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
                {t('chat.emptyHeadingPrefix')} {firstName}! <span className="text-indigo-600 dark:text-indigo-400">{personaName}</span>
              </h2>
              <p className="mt-1 max-w-lg text-xs text-slate-600 dark:text-slate-300">
                {t('chat.emptySubtitle')}
              </p>
              <div className="my-5">
                <AiOrb size="lg" styleKey={persona?.avatarStyle} state={orbState} />
              </div>
              <div className="grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {quickChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void handleStreamSend({ overrideText: chip })}
                    className="app-subcard px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-indigo-500 dark:text-slate-100"
                  >
                    <MessageCircle className="mb-1 h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {localMessages.map((m) => (
                <div key={m.id} className={`flex ${m.role === 'USER' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`group max-w-[92%] rounded-2xl px-4 py-3 text-sm sm:max-w-[80%] ${
                      m.role === 'USER'
                        ? 'bg-gradient-to-r from-indigo-600 to-teal-600 text-white shadow-sm'
                        : 'app-subcard text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {editingId === m.id ? (
                      <div className="space-y-2">
                        <textarea rows={2} value={editingText} onChange={(e) => setEditingText(e.target.value)} className="ui-textarea text-xs" />
                        <div className="flex gap-2">
                          <button type="button" onClick={() => void handleSaveEdit(m.id)} className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-indigo-700">
                            Save
                          </button>
                          <button type="button" onClick={() => setEditingId(null)} className="rounded-lg bg-slate-900/30 px-2.5 py-1 text-xs font-bold text-white">
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : m.role === 'USER' ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                    ) : m.content ? (
                      <MarkdownRenderer content={m.content} />
                    ) : m.isStreaming ? (
                      <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" /> Thinking...
                      </span>
                    ) : null}

                    {Array.isArray(m.toolCalls) && m.toolCalls.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {m.toolCalls.map((tc, idx) => (
                          <Badge key={`${tc.toolName}-${idx}`} variant={tc.status === 'SUCCESS' ? 'emerald' : tc.status === 'CONFIRMATION_REQUIRED' ? 'amber' : 'rose'}>
                            {tc.toolName}: {tc.status}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {m.requiresConfirmation && m.confirmationStatus === 'PENDING' && (
                      <div className="mt-3 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-100">
                        <p className="flex items-center gap-1.5 font-bold">
                          <ShieldAlert className="h-4 w-4" /> {t('chat.confirmTitle')}
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => confirmMutation.mutate({ messageId: m.id, approved: true })}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white"
                          >
                            <Check className="h-3.5 w-3.5" /> {t('chat.approve')}
                          </button>
                          <button
                            type="button"
                            onClick={() => confirmMutation.mutate({ messageId: m.id, approved: false })}
                            className="ui-btn-secondary px-3 py-1.5"
                          >
                            {t('chat.reject')}
                          </button>
                        </div>
                      </div>
                    )}

                    {!m.isStreaming && (
                      <div className={`mt-2 flex items-center gap-2 text-[11px] ${m.role === 'USER' ? 'justify-end text-indigo-100' : 'justify-between text-slate-500 dark:text-slate-400'}`}>
                        {m.role === 'ASSISTANT' && <span className="truncate">{m.provider || 'COMPANION'}</span>}
                        <div className="flex items-center gap-1.5">
                          {m.role === 'USER' && (
                            <button type="button" onClick={() => { setEditingId(m.id); setEditingText(m.content); }} className="rounded p-1 hover:bg-white/15">
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(m.content);
                              setCopiedId(m.id);
                              setTimeout(() => setCopiedId(null), 1500);
                            }}
                            className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10"
                          >
                            {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                          </button>
                          {m.role === 'ASSISTANT' && (
                            <>
                              <button type="button" onClick={() => speak(m.content)} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10">
                                <Volume2 className="h-3 w-3" />
                              </button>
                              <button type="button" onClick={() => handleFeedback(m.id, 1)} className={`rounded p-1 ${m.metadata?.feedbackRating === 1 ? 'text-emerald-600' : ''}`}>
                                <ThumbsUp className="h-3 w-3" />
                              </button>
                              <button type="button" onClick={() => handleFeedback(m.id, -1)} className={`rounded p-1 ${m.metadata?.feedbackRating === -1 ? 'text-rose-600' : ''}`}>
                                <ThumbsDown className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {notice && (
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
            <CheckCircle2 className="h-4 w-4" /> {notice}
          </div>
        )}
        {(errorMsg || voiceError) && (
          <div className="mt-2 rounded-xl bg-rose-100 px-3 py-2 text-xs font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
            {errorMsg || voiceError}
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {attachments.map((file, idx) => (
              <span key={`${file.name}-${idx}`} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                <FileText className="h-3.5 w-3.5" />
                {file.name}
                <button type="button" onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {(isListening || isSpeaking) && (
          <div className="mt-2 flex items-center justify-center">
            <LiveVoiceWaveform
              active={isListening || isSpeaking}
              audioLevel={audioLevel}
              barCount={22}
              mode={isSpeaking ? 'speaking' : 'listening'}
              label={isSpeaking ? 'Speaking reply...' : 'Listening... tap mic to finish'}
            />
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleStreamSend();
          }}
          className="mt-3 flex items-center gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.csv,.pdf,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              setAttachments((prev) => [...prev, ...files].slice(0, 5));
              e.target.value = '';
            }}
          />

          <button type="button" onClick={() => fileInputRef.current?.click()} title={t('chat.attachFile')} className="ui-btn-secondary h-11 w-11 shrink-0 rounded-2xl p-0">
            <Paperclip className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() =>
              isListening
                ? stopListening()
                : startListening(
                    (spoken) => setInput(spoken),
                    (finalText) => {
                      if (voiceAutoSend && finalText.trim()) {
                        usedVoiceRef.current = true;
                        setInput('');
                        void handleStreamSend({ overrideText: finalText.trim() });
                      }
                    },
                    voiceLang
                  )
            }
            aria-label="Voice input"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition ${
              isListening
                ? 'bg-gradient-to-br from-teal-500 to-indigo-600 text-white shadow-lg ring-4 ring-teal-400/35'
                : 'ui-btn-secondary p-0'
            }`}
          >
            <Mic className="h-4 w-4" />
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('chat.placeholder')}
            aria-label="Chat input"
            className="ui-input h-11 flex-1 rounded-2xl"
          />

          {isStreaming ? (
            <button type="button" onClick={handleStopStream} aria-label="Stop generating" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-600 text-white">
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button type="submit" disabled={!input.trim()} aria-label="Send message" className="ui-btn-primary h-11 w-11 shrink-0 rounded-2xl p-0">
              <Send className="h-4 w-4" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
