import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BellRing,
  BookOpen,
  CheckCircle2,
  Globe,
  Mic,
  Plus,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { unlockAlarmAudio, useVoice } from '../../hooks/useVoice';
import { toLocalDateTimeInputValue } from '../../utils/format';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';
import { LiveVoiceWaveform } from './LiveVoiceWaveform';

type VoiceLangCode = 'bn-IN' | 'hi-IN' | 'en-IN';

const VOICE_EXAMPLES: Record<VoiceLangCode, string[]> = {
  'bn-IN': [
    'এক মিনিট পর অ্যালার্ম দাও, মনে করিয়ে দিও ওষুধ খেতে হবে',
    'এক মাস পর অ্যালার্ম দাও, মনে করিয়ে দিও বিদ্যুৎ বিল জমা দিতে হবে',
    'সকাল ৭টায় অ্যালার্ম দাও, স্মরণ করিয়ে দিও ডাক্তার দেখাতে যাব',
  ],
  'hi-IN': [
    '1 मिनट बाद अलार्म लगाओ, याद दिलाना दवाई खानी है',
    '1 महीने बाद अलार्म लगाओ, याद दिलाना बिजली बिल भरना है',
    'सुबह 7 बजे अलार्म लगा दो, याद दिलाना डॉक्टर के पास जाना है',
  ],
  'en-IN': [
    'Set alarm in 1 minute, Reminder drink water',
    'Set alarm in 1 month, Reminder pay electricity bill',
    'Set alarm at 7 AM tomorrow, Reminder morning walk',
  ],
};

function shouldRouteToAssistant(text: string, webSearchOn: boolean): boolean {
  if (webSearchOn) return true;
  const t = text.trim();
  if (t.endsWith('?')) return true;
  // Translation requests ALWAYS go to the smart chat/translation engine
  if (
    /(ট্রান্সলেট|অনুবাদ|তর্জমা|মানে\s*কি|মানে\s*কী|বাংলায়\s*বলো|বাংলায়\s*বলো|বাংলাতে\s*বলো|হিন্দিতে\s*বলো|ইংরেজিতে\s*বলো|अनुवाद|ट्रांसलेट|मतलब\s*क्या|\btranslate\b|\bin\s+bengali\b|\bin\s+bangla\b|\bto\s+bengali\b|\bin\s+hindi\b|\bin\s+english\b)/i.test(
      t
    )
  ) {
    return true;
  }
  // If clearly an alarm/expense/debt/medicine action, use fast multi-action parser
  const isActionCommand =
    /(অ্যালার্ম|এলার্ম|রিমাইন্ডার|মনে\s*করি(?:য়ে|য়ে)|মনে\s*করে\s*(?:দিও|দেবে|দাও)|স্মরণ|ওষুধ|টাকা|খরচ|পেয়েছি|পেয়েছি|ধার|পাওনা|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|কল\s*করো|এসএমএস|अलार्म|रिमाइंडर|याद\s*दिला|दवा|दवाई|रुपये|खर्च|उधार|व्हाट्सएप|कॉल\s*करो|\balarm\b|\bremind\b|\bspent\b|\bpaid\b|\blent\b|\bborrowed\b|\bpill\b|\btablet\b|\bmedicine\b|\bwhatsapp\b)/i.test(
      t
    );
  if (!isActionCommand) return true;
  return false;
}

export function QuickVoicePaFab() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [voiceLang, setVoiceLang] = useState<VoiceLangCode>(() => {
    try {
      const saved = localStorage.getItem('digidoost_voice_lang') as VoiceLangCode | null;
      if (saved === 'bn-IN' || saved === 'hi-IN' || saved === 'en-IN') return saved;
    } catch {
      // ignore storage errors
    }
    return i18n.language.startsWith('hi') ? 'hi-IN' : i18n.language.startsWith('en') ? 'en-IN' : 'bn-IN';
  });

  const voice = useVoice({ lang: voiceLang });
  const baseTextRef = useRef('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'voice' | 'note'>('voice');
  // Default OFF so Digidoost NEVER cuts off or auto-saves before the user finishes speaking!
  const [autoRun, setAutoRun] = useState(false);
  const [voiceReplyOn, setVoiceReplyOn] = useState(true);
  const [webSearchOn, setWebSearchOn] = useState(false);
  const [smartText, setSmartText] = useState('');
  const [parsedActions, setParsedActions] = useState<Array<{ module: string; summary: string }>>([]);
  const [chatReplyText, setChatReplyText] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [withAlarm, setWithAlarm] = useState(true);
  const [alarmAt, setAlarmAt] = useState(() => toLocalDateTimeInputValue(Date.now() + 30 * 60_000));
  const [isRecurring, setIsRecurring] = useState(false);
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('DAILY');
  const [loading, setLoading] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('digidoost_voice_lang', voiceLang);
    } catch {
      // ignore
    }
  }, [voiceLang]);

  useEffect(() => {
    const onOpenVoice = () => {
      setSavedMsg(null);
      setErrorMsg(null);
      setChatReplyText(null);
      setParsedActions([]);
      setMode('voice');
      setOpen(true);
    };
    window.addEventListener('dd-open-voice-pa', onOpenVoice);
    return () => window.removeEventListener('dd-open-voice-pa', onOpenVoice);
  }, []);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['notes'] });
    qc.invalidateQueries({ queryKey: ['reminders'] });
    qc.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
    qc.invalidateQueries({ queryKey: ['pa-briefing'] });
    qc.invalidateQueries({ queryKey: ['family-care-overview'] });
    qc.invalidateQueries({ queryKey: ['circle-crm'] });
    qc.invalidateQueries({ queryKey: ['finance-transactions'] });
    qc.invalidateQueries({ queryKey: ['finance-report'] });
    qc.invalidateQueries({ queryKey: ['medicines'] });
  };

  const executeVoiceCommand = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || loading) return;
    unlockAlarmAudio();
    setLoading(true);
    setErrorMsg(null);
    setSavedMsg(null);
    setChatReplyText(null);
    setParsedActions([]);

    try {
      if (shouldRouteToAssistant(clean, webSearchOn)) {
        const res = await api.post('/ai/chat', {
          message: clean,
          channel: 'VOICE',
          webSearchEnabled: webSearchOn,
        });
        const reply = String(res.data.data?.assistantMessage?.content || '');
        setChatReplyText(reply);
        setSmartText('');
        baseTextRef.current = '';
        if (voiceReplyOn && reply) {
          voice.speak(reply.slice(0, 620), { lang: voiceLang });
        }
      } else {
        const res = await api.post('/ai/quick-parse', { text: clean });
        const data = res.data.data as { parsedCount: number; actions: Array<{ module: string; summary: string }> };
        setParsedActions(data.actions);
        setSmartText('');
        baseTextRef.current = '';
        const msg =
          voiceLang === 'bn-IN'
            ? `হয়ে গেছে! ${data.parsedCount}টি কাজ সেভ করা হয়েছে।`
            : voiceLang === 'hi-IN'
            ? `हो गया! ${data.parsedCount} कार्य सहेजे गए।`
            : `Done! Saved ${data.parsedCount} action(s).`;
        setSavedMsg(msg);
        if (voiceReplyOn) {
          const spoken = data.actions.map((a) => a.summary).join('. ').slice(0, 300);
          voice.speak(spoken || msg, { lang: voiceLang });
        }
        invalidateAll();
      }
    } catch (err) {
      setErrorMsg(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceToggle = () => {
    if (voice.isListening) {
      voice.stopListening();
      return;
    }
    if (voice.isSpeaking) voice.stopSpeaking();
    unlockAlarmAudio();
    setErrorMsg(null);
    setSavedMsg(null);
    setChatReplyText(null);
    baseTextRef.current = autoRun ? '' : smartText.trim();

    voice.startListening(
      (spoken) => {
        const base = baseTextRef.current;
        setSmartText(base ? `${base} ${spoken}` : spoken);
      },
      (finalText) => {
        if (autoRun && finalText.trim()) {
          void executeVoiceCommand(finalText.trim());
        }
      },
      voiceLang
    );
  };

  const handleVoiceParseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smartText.trim() || loading) return;
    if (voice.isListening) voice.stopListening();
    await executeVoiceCommand(smartText.trim());
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || loading) return;
    unlockAlarmAudio();
    setLoading(true);
    setErrorMsg(null);
    setSavedMsg(null);
    try {
      await api.post('/notes', {
        title: title.trim(),
        content: content.trim() || title.trim(),
        category: 'General',
        reminderAt: withAlarm && alarmAt ? new Date(alarmAt).toISOString() : null,
        reminderCategory: 'GENERAL',
        reminderPriority: 'HIGH',
        isRecurring: withAlarm && isRecurring,
        frequency: withAlarm && isRecurring ? frequency : undefined,
      });
      setTitle('');
      setContent('');
      setSavedMsg(t('quickNote.savedSuccess'));
      invalidateAll();
    } catch (err) {
      setErrorMsg(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  const closeModal = () => {
    if (voice.isListening) voice.stopListening();
    if (voice.isSpeaking) voice.stopSpeaking();
    setOpen(false);
  };

  const waveMode = loading ? 'thinking' : voice.isSpeaking ? 'speaking' : 'listening';
  const waveActive = voice.isListening || voice.isSpeaking || loading;

  return (
    <>
      <button
        type="button"
        aria-label="Voice / Quick-Add"
        onClick={() => {
          setSavedMsg(null);
          setErrorMsg(null);
          setChatReplyText(null);
          setParsedActions([]);
          setOpen(true);
        }}
        className="ui-btn-primary fixed bottom-20 right-4 z-40 rounded-full px-4 py-3 text-sm shadow-xl lg:bottom-6 lg:right-6"
      >
        <Mic className="h-4 w-4" />
        <span className="hidden sm:inline">Voice / Quick-Add</span>
      </button>

      <AnimatePresence>
        {open && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={closeModal}
          >
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              onClick={(e) => e.stopPropagation()}
              className="app-card max-h-[92dvh] w-full max-w-md overflow-y-auto p-4 pb-5 shadow-2xl sm:p-5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-600 text-white">
                    {mode === 'voice' ? <Mic className="h-4 w-4" /> : <BookOpen className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                      {mode === 'voice' ? 'Smart Voice & Quick-Add' : t('quickNote.title')}
                    </h3>
                    <p className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                      {mode === 'voice' ? 'Speak in Bengali, Hindi & English' : t('quickNote.subtitle')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label={t('common.close')}
                  className="ui-btn-secondary h-8 w-8 shrink-0 p-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setMode('voice')}
                  className={`rounded-lg py-1.5 text-xs font-bold transition ${
                    mode === 'voice' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Voice Assistant
                </button>
                <button
                  type="button"
                  onClick={() => setMode('note')}
                  className={`rounded-lg py-1.5 text-xs font-bold transition ${
                    mode === 'note' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {t('mobileNav.notes')}
                </button>
              </div>

              {savedMsg && (
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-100 p-2.5 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> {savedMsg}
                </div>
              )}
              {(errorMsg || voice.voiceError) && (
                <div className="mt-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                  <p>{errorMsg || voice.voiceError}</p>
                  {!voice.isSecureContextOk && (
                    <button
                      type="button"
                      onClick={() => textareaRef.current?.focus()}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Tap box to use Keyboard Mic
                    </button>
                  )}
                </div>
              )}

              {mode === 'voice' ? (
                <form onSubmit={handleVoiceParseSubmit} className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-900">
                      {(
                        [
                          { code: 'bn-IN', label: 'বাংলা' },
                          { code: 'hi-IN', label: 'हिन्दी' },
                          { code: 'en-IN', label: 'English' },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.code}
                          type="button"
                          onClick={() => setVoiceLang(l.code)}
                          className={`rounded-lg px-2.5 py-1 transition ${
                            voiceLang === l.code
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => voice.setVoiceGender(voice.voiceGender === 'female' ? 'male' : 'female')}
                        className="rounded-xl border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        title="Switch natural voice"
                      >
                        {voice.voiceGender === 'female' ? 'Female Voice' : 'Male Voice'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (voice.isSpeaking) voice.stopSpeaking();
                          setVoiceReplyOn((v) => !v);
                        }}
                        aria-label="Toggle voice reply"
                        className="ui-btn-secondary h-7 w-7 rounded-lg p-0"
                      >
                        {voiceReplyOn ? (
                          <Volume2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-2.5 text-[11px] leading-relaxed text-indigo-950 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-100">
                    {voiceLang === 'bn-IN' ? (
                      <>
                        <strong>🗣️ বলার নিয়ম:</strong> সময় বলার পর <strong>"মনে করিয়ে দিও"</strong> (বা <strong>"স্মরণ করিয়ে দাও"</strong> / "রিমাইন্ডার") বলে যা শুনতে চান বলুন। ১:২৫:২৪-এ "এক মিনিট" বললে ঠিক <strong>১:২৬:০০</strong>-তেই রিংটোন বাজবে ও মেসেজটি বলে শোনাবে! কথা শেষ করে <strong>Send</strong> চাপুন।
                      </>
                    ) : voiceLang === 'hi-IN' ? (
                      <>
                        <strong>🗣️ बोलने का तरीका:</strong> समय बोलने के बाद <strong>"याद दिलाना"</strong> (या "रिमाइंडर") बोलकर जो सुनना चाहते हैं बोलें। 1:25:24 पर "1 मिनट" बोलने से ठीक <strong>1:26:00</strong> पर रिंगटोन बजेगी और संदेश बोलकर सुनाएगा! बोलना खत्म कर <strong>Send</strong> दबाएँ।
                      </>
                    ) : (
                      <>
                        <strong>🗣️ How to speak:</strong> Say the time, then <strong>"Reminder"</strong>, then your message. Saying "1 minute" at 1:25:24 rings at exact <strong>1:26:00</strong> with immediate ringtone + spoken message! Tap <strong>Send</strong> when done.
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setWebSearchOn((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[10px] font-bold transition ${
                        webSearchOn
                          ? 'border-indigo-500 bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                          : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Globe className="h-3 w-3" /> Web Search {webSearchOn ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoRun((v) => !v)}
                      className={`rounded-xl border px-2.5 py-1 text-[10px] font-bold ${
                        autoRun
                          ? 'border-emerald-500 bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Auto-Send {autoRun ? 'ON' : 'OFF (Safe)'}
                    </button>
                  </div>

                  <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-slate-900 via-indigo-950 to-teal-950 px-4 py-3.5 text-white shadow-inner">
                    <motion.button
                      type="button"
                      onClick={handleVoiceToggle}
                      aria-label={voice.isListening ? 'Stop listening' : 'Start voice microphone'}
                      animate={
                        voice.isListening
                          ? { scale: [1, 1.08, 1], boxShadow: ['0 0 0 0 rgba(45,212,191,0.55)', '0 0 0 18px rgba(45,212,191,0)', '0 0 0 0 rgba(45,212,191,0.55)'] }
                          : { scale: 1 }
                      }
                      transition={voice.isListening ? { repeat: Infinity, duration: 1.4 } : undefined}
                      className={`flex h-16 w-16 items-center justify-center rounded-full text-white shadow-2xl transition active:scale-95 ${
                        voice.isListening
                          ? 'bg-gradient-to-br from-teal-400 to-indigo-500'
                          : 'bg-gradient-to-br from-indigo-500 to-teal-500 hover:brightness-110'
                      }`}
                    >
                      <Mic className="h-7 w-7" />
                    </motion.button>

                    {waveActive ? (
                      <LiveVoiceWaveform
                        active={waveActive}
                        audioLevel={voice.audioLevel}
                        barCount={22}
                        mode={waveMode}
                        label={loading ? 'Working...' : voice.isSpeaking ? 'Speaking clearly...' : 'Listening...'}
                      />
                    ) : (
                      <p className="text-center text-xs font-semibold text-indigo-100">
                        {voice.isSecureContextOk
                          ? 'Tap the orb to speak in Bengali, Hindi or English'
                          : 'On local HTTP mobile, tap text box below & use keyboard mic'}
                      </p>
                    )}

                    {voice.isListening && (
                      <button
                        type="button"
                        onClick={handleVoiceToggle}
                        className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/25"
                      >
                        {autoRun
                          ? 'Tap to Stop & Send'
                          : voiceLang === 'bn-IN'
                          ? 'কথা শেষ? থামুন (তারপর Send চাপুন)'
                          : 'Done Speaking (Review & Send)'}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {VOICE_EXAMPLES[voiceLang].map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => {
                          setSmartText(ex);
                          textareaRef.current?.focus();
                        }}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[10px] font-semibold text-slate-700 transition hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-end gap-2">
                    <textarea
                      ref={textareaRef}
                      rows={2}
                      value={smartText}
                      onChange={(e) => setSmartText(e.target.value)}
                      placeholder="Spoken text appears here, or type anything..."
                      className="ui-textarea flex-1 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={!smartText.trim() || loading}
                      aria-label="Run voice command"
                      className="ui-btn-primary h-11 w-11 shrink-0 rounded-2xl p-0"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  </div>

                  {chatReplyText && (
                    <div className="app-subcard space-y-2 p-3 text-xs leading-relaxed text-slate-800 dark:text-slate-100">
                      <MarkdownRenderer content={chatReplyText} />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            voice.isSpeaking
                              ? voice.stopSpeaking()
                              : voice.speak(chatReplyText.slice(0, 700), { lang: voiceLang })
                          }
                          className="ui-btn-secondary h-7 px-2.5 text-[10px]"
                        >
                          {voice.isSpeaking ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3 text-indigo-500" />}
                          {voice.isSpeaking ? 'Stop Audio' : 'Listen Again'}
                        </button>
                      </div>
                    </div>
                  )}

                  {parsedActions.length > 0 && (
                    <div className="space-y-1.5">
                      {parsedActions.map((a, idx) => (
                        <div key={idx} className="app-subcard px-3 py-2 text-[11px]">
                          <span className="mr-1.5 rounded bg-indigo-100 px-1.5 py-0.5 font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                            {a.module}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">{a.summary}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        closeModal();
                        navigate('/chat');
                      }}
                      className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Open Full Chat →
                    </button>
                    <button type="submit" disabled={!smartText.trim() || loading} className="ui-btn-primary h-9 px-4 text-xs">
                      <Plus className="h-3.5 w-3.5" /> {loading ? t('common.saving') : 'Run Command'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSaveNote} className="mt-3 space-y-3">
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={t('quickNote.noteTitlePlaceholder')}
                    className="ui-input"
                  />

                  <textarea
                    rows={2}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder={t('quickNote.noteBodyPlaceholder')}
                    className="ui-textarea text-xs"
                  />

                  <div className="app-subcard space-y-2.5 p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                      <input type="checkbox" checked={withAlarm} onChange={(e) => setWithAlarm(e.target.checked)} />
                      <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      {t('quickNote.addAlarmToggle')}
                    </label>

                    {withAlarm && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            {t('quickNote.alarmTimeLabel')}
                          </label>
                          <input
                            type="datetime-local"
                            value={alarmAt}
                            onChange={(e) => setAlarmAt(e.target.value)}
                            className="ui-input h-9 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            {t('quickNote.repeatLabel')}
                          </label>
                          <select
                            value={isRecurring ? frequency : 'NONE'}
                            onChange={(e) => {
                              if (e.target.value === 'NONE') setIsRecurring(false);
                              else {
                                setIsRecurring(true);
                                setFrequency(e.target.value as 'DAILY' | 'WEEKLY' | 'MONTHLY');
                              }
                            }}
                            className="ui-select h-9 text-xs"
                          >
                            <option value="NONE">{t('quickNote.noRepeat')}</option>
                            <option value="DAILY">{t('quickNote.dailyRepeat')}</option>
                            <option value="WEEKLY">{t('quickNote.weeklyRepeat')}</option>
                            <option value="MONTHLY">{t('quickNote.monthlyRepeat')}</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        closeModal();
                        navigate('/notes');
                      }}
                      className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {t('quickNote.openFullNotes')}
                    </button>
                    <button type="submit" disabled={!title.trim() || loading} className="ui-btn-primary h-10 px-4 text-xs">
                      {loading ? t('common.saving') : t('quickNote.saveBtn')}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
