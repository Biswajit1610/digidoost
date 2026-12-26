import { useCallback, useEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { fetchWithAuth } from '../services/api';

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  0: SpeechRecognitionAlternative;
  isFinal: boolean;
  length: number;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface WindowWithSpeech extends Window {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitAudioContext?: typeof AudioContext;
}

export type VoiceGender = 'female' | 'male';

let activeAlarmTimer: ReturnType<typeof setInterval> | null = null;
let sharedAudioCtx: AudioContext | null = null;
let activeTtsAudio: HTMLAudioElement | null = null;
let activeTtsBlobUrl: string | null = null;

function stopGlobalTtsAudio() {
  if (activeTtsAudio) {
    try {
      activeTtsAudio.pause();
      activeTtsAudio.currentTime = 0;
    } catch {
      // ignore
    }
    activeTtsAudio = null;
  }
  if (activeTtsBlobUrl) {
    URL.revokeObjectURL(activeTtsBlobUrl);
    activeTtsBlobUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function getSharedAudioCtx(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext || (window as WindowWithSpeech).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => undefined);
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockAlarmAudio() {
  const ctx = getSharedAudioCtx();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
}

export function playNotificationChime() {
  try {
    const ctx = getSharedAudioCtx();
    if (!ctx) return;
    const notes = [659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.13);
      gain.gain.exponentialRampToValueAtTime(0.28, ctx.currentTime + idx * 0.13 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.13 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.13);
      osc.stop(ctx.currentTime + idx * 0.13 + 0.36);
    });
  } catch {
    // autoplay fallback
  }
}

export function startAlarmRingtoneLoop() {
  stopAlarmRingtoneLoop();
  playNotificationChime();
  activeAlarmTimer = setInterval(() => {
    playNotificationChime();
  }, 2400);
}

export function stopAlarmRingtoneLoop() {
  if (activeAlarmTimer) {
    clearInterval(activeAlarmTimer);
    activeAlarmTimer = null;
  }
}

// Removes overlapping/duplicated consecutive phrases safely for Bengali, Hindi & English dictation
function mergeUniqueTranscript(results: ArrayLike<SpeechRecognitionResult>): { full: string; allFinal: boolean } {
  const finals: string[] = [];
  let interim = '';
  let lastFinal = false;

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    const chunk = (res[0]?.transcript || '').trim();
    if (!chunk) continue;

    if (res.isFinal) {
      lastFinal = i === results.length - 1;
      const prev = finals[finals.length - 1] || '';
      if (prev && chunk.toLowerCase() === prev.toLowerCase()) continue;
      if (prev && chunk.toLowerCase().startsWith(prev.toLowerCase())) {
        finals[finals.length - 1] = chunk;
      } else if (prev && prev.toLowerCase().includes(chunk.toLowerCase())) {
        continue;
      } else {
        finals.push(chunk);
      }
    } else {
      lastFinal = false;
      interim = chunk;
    }
  }

  const finalText = finals.join(' ').replace(/\s+/g, ' ').trim();
  if (interim && finalText && interim.toLowerCase().startsWith(finalText.toLowerCase())) {
    return { full: interim.replace(/\s+/g, ' ').trim(), allFinal: false };
  }
  const combined = [finalText, interim].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return { full: combined, allFinal: Boolean(lastFinal && finalText) };
}

function resolveSpeechLang(raw?: string): 'bn' | 'hi' | 'en' {
  const val = (raw || '').toLowerCase();
  if (val.startsWith('bn')) return 'bn';
  if (val.startsWith('hi')) return 'hi';
  return 'en';
}

export function useVoice(options?: { lang?: string; rate?: number; pitch?: number; gender?: VoiceGender }) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceGender, setVoiceGenderState] = useState<VoiceGender>(() => {
    if (options?.gender) return options.gender;
    try {
      const saved = localStorage.getItem('digidoost_tts_gender');
      if (saved === 'male' || saved === 'female') return saved;
    } catch {
      // ignore
    }
    return 'female';
  });

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalBufferRef = useRef('');
  const finalDispatchedRef = useRef(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const meterStreamRef = useRef<MediaStream | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);

  const apiBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';

  const setVoiceGender = useCallback((g: VoiceGender) => {
    setVoiceGenderState(g);
    try {
      localStorage.setItem('digidoost_tts_gender', g);
    } catch {
      // ignore
    }
  }, []);

  const SpeechCtor =
    typeof window !== 'undefined'
      ? (window as WindowWithSpeech).SpeechRecognition || (window as WindowWithSpeech).webkitSpeechRecognition
      : undefined;

  const isSecureContextOk =
    typeof window !== 'undefined'
      ? window.isSecureContext || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      : true;

  const speechSupported = Boolean(SpeechCtor);
  const ttsSupported = true; // Server-side neural TTS works everywhere even without local browser voices!

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (meterStreamRef.current) {
      meterStreamRef.current.getTracks().forEach((tr) => tr.stop());
      meterStreamRef.current = null;
    }
    if (meterCtxRef.current && meterCtxRef.current.state !== 'closed') {
      void meterCtxRef.current.close().catch(() => undefined);
      meterCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMeter = useCallback(async () => {
    const isMobileUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobileUa || !isSecureContextOk || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      meterStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as WindowWithSpeech).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      meterCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(bins);
        let sum = 0;
        for (let i = 0; i < bins.length; i++) sum += bins[i];
        const avg = sum / bins.length / 255;
        setAudioLevel(Math.min(1, avg * 2.6));
        meterRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Smooth animated equalizer fallback runs automatically when audioLevel is 0
    }
  }, [isSecureContextOk]);

  const stopListening = useCallback(() => {
    clearSilenceTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore if already stopped
    }
    stopMeter();
    setIsListening(false);
  }, [clearSilenceTimer, stopMeter]);

  const startListening = useCallback(
    (
      onResultText?: (text: string) => void,
      onFinalComplete?: (finalText: string) => void,
      langOverride?: string
    ) => {
      const effectiveLang = langOverride || options?.lang || i18n.language || 'bn-IN';
      const langPrefix = resolveSpeechLang(effectiveLang);

      if (!isSecureContextOk) {
        setVoiceError(
          langPrefix === 'bn'
            ? 'মোবাইলে সরাসরি মাইক্রোফোন ব্যবহারের জন্য HTTPS লিঙ্ক প্রয়োজন। এখন টেক্সট বক্সে ট্যাপ করে কিবোর্ডের 🎤 মাইক ব্যবহার করুন।'
            : langPrefix === 'hi'
            ? 'मोबाइल पर ब्राउज़र माइक के लिए HTTPS ज़रूरी है। अभी टेक्स्ट बॉक्स पर टैप कर कीबोर्ड माइक उपयोग करें।'
            : 'Mobile browsers require HTTPS for live microphone access. Tap the text box and use your keyboard mic, or open over HTTPS.'
        );
        return;
      }

      if (!SpeechCtor) {
        setVoiceError(
          langPrefix === 'bn'
            ? 'এই ব্রাউজারে সরাসরি ভয়েস ইনপুট সমর্থিত নয়। Google Chrome ব্যবহার করুন অথবা কিবোর্ডের মাইক ব্যবহার করুন।'
            : langPrefix === 'hi'
            ? 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। Google Chrome या कीबोर्ड माइक उपयोग करें।'
            : 'Voice input is unavailable in this browser. Please use Chrome or your mobile keyboard microphone.'
        );
        return;
      }

      clearSilenceTimer();
      try {
        recognitionRef.current?.abort?.();
      } catch {
        // ignore
      }

      setVoiceError(null);
      setTranscript('');
      finalBufferRef.current = '';
      finalDispatchedRef.current = false;

      const isMobileUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const rec = new SpeechCtor();
      // Continuous dictation on desktop keeps full Bengali/Hindi sentences from getting cut off early!
      rec.continuous = !isMobileUa;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.lang = langPrefix === 'bn' ? 'bn-IN' : langPrefix === 'hi' ? 'hi-IN' : 'en-IN';

      rec.onresult = (event) => {
        const { full, allFinal } = mergeUniqueTranscript(event.results);
        if (!full) return;
        finalBufferRef.current = full;
        setTranscript(full);
        onResultText?.(full);

        clearSilenceTimer();
        if (!isMobileUa) {
          // Wait ~1.8s of silence after speech so natural Bengali/Hindi pauses finish cleanly
          silenceTimerRef.current = setTimeout(() => {
            if (!finalDispatchedRef.current && finalBufferRef.current.trim()) {
              finalDispatchedRef.current = true;
              const finalStr = finalBufferRef.current.trim();
              try {
                rec.stop();
              } catch {
                // ignore
              }
              onFinalComplete?.(finalStr);
            }
          }, allFinal ? 1300 : 2100);
        } else if (allFinal && !finalDispatchedRef.current) {
          finalDispatchedRef.current = true;
          onFinalComplete?.(full);
        }
      };

      rec.onerror = (ev) => {
        const code = ev.error || '';
        clearSilenceTimer();
        if (code !== 'aborted') {
          setVoiceError(
            code === 'not-allowed' || code === 'service-not-allowed'
              ? langPrefix === 'bn'
                ? 'মাইক্রোফোনের অনুমতি বন্ধ আছে — ব্রাউজার সেটিংস থেকে Allow করুন।'
                : langPrefix === 'hi'
                ? 'माइक्रोफ़ोन की अनुमति बंद है — ब्राउज़र सेटिंग्स से Allow करें।'
                : 'Microphone permission denied. Please allow microphone access in browser settings.'
              : code === 'no-speech'
              ? langPrefix === 'bn'
                ? 'কোনো কথা শোনা যায়নি। আবার মাইকে ট্যাপ করে পরিষ্কারভাবে বলুন।'
                : langPrefix === 'hi'
                ? 'कोई आवाज़ नहीं सुनी गई। फिर से माइक टैप करके साफ बोलें।'
                : 'No speech detected. Tap the mic and speak clearly.'
              : langPrefix === 'bn'
              ? 'ভয়েস শুনতে সমস্যা হয়েছে — আবার চেষ্টা করুন।'
              : langPrefix === 'hi'
              ? 'आवाज़ सुनने में समस्या हुई — फिर से प्रयास करें।'
              : 'Voice input failed. Please try again.'
          );
        }
        stopMeter();
        setIsListening(false);
      };

      rec.onend = () => {
        clearSilenceTimer();
        stopMeter();
        setIsListening(false);
        const finalText = finalBufferRef.current.trim();
        if (finalText && !finalDispatchedRef.current) {
          finalDispatchedRef.current = true;
          onFinalComplete?.(finalText);
        }
        finalBufferRef.current = '';
      };

      recognitionRef.current = rec;
      try {
        rec.start();
        setIsListening(true);
        void startMeter();
      } catch {
        setVoiceError(
          langPrefix === 'bn'
            ? 'মাইক্রোফোন চালু করা যায়নি — আবার ট্যাপ করুন।'
            : langPrefix === 'hi'
            ? 'माइक्रोफ़ोन चालू नहीं हुआ — फिर से टैप करें।'
            : 'Could not start microphone. Please tap again.'
        );
        stopMeter();
        setIsListening(false);
      }
    },
    [SpeechCtor, clearSilenceTimer, isSecureContextOk, options?.lang, startMeter, stopMeter]
  );

  const speakBrowserFallback = useCallback(
    (cleaned: string, targetLang: 'bn' | 'hi' | 'en') => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsSpeaking(false);
        return;
      }
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(cleaned);
      const voices = window.speechSynthesis.getVoices();
      const exact = voices.find((v) => v.lang.toLowerCase().startsWith(targetLang));
      if (exact) {
        utt.voice = exact;
      } else if (targetLang !== 'en') {
        // Never feed Bengali/Hindi script into an English robotic voice (sounds like unintelligible gibberish!)
        setIsSpeaking(false);
        return;
      }
      utt.lang = targetLang === 'bn' ? 'bn-IN' : targetLang === 'hi' ? 'hi-IN' : 'en-IN';
      utt.rate = options?.rate ?? 0.96;
      utt.pitch = options?.pitch ?? 1;
      utt.onstart = () => setIsSpeaking(true);
      utt.onend = () => setIsSpeaking(false);
      utt.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utt);
    },
    [options?.pitch, options?.rate]
  );

  const speak = useCallback(
    (text: string, override?: { lang?: string; gender?: VoiceGender }) => {
      const cleaned = text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[*#`_~>|•]+/g, ' ')
        .replace(/[\u{1F300}-\u{1FAFF}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) return;

      ttsAbortRef.current?.abort();
      stopGlobalTtsAudio();

      const hasBengali = /[\u0980-\u09FF]/.test(cleaned);
      const hasHindi = /[\u0900-\u097F]/.test(cleaned);
      const targetLang: 'bn' | 'hi' | 'en' = hasBengali
        ? 'bn'
        : hasHindi
        ? 'hi'
        : resolveSpeechLang(override?.lang || options?.lang || i18n.language);

      const ctrl = new AbortController();
      ttsAbortRef.current = ctrl;
      setIsSpeaking(true);

      // Crystal-clear server-side Neural Voice (bn-IN-TanishaaNeural / hi-IN-SwaraNeural / en-IN-NeerjaNeural)
      void (async () => {
        try {
          const resp = await fetchWithAuth(`${apiBase}/ai/tts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: cleaned.slice(0, 880),
              lang: targetLang,
              gender: override?.gender || options?.gender || voiceGender,
              rate: options?.rate ?? 1.0,
            }),
            signal: ctrl.signal,
          });
          if (!resp.ok) throw new Error(`TTS HTTP ${resp.status}`);
          const blob = await resp.blob();
          if (ctrl.signal.aborted) return;

          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          activeTtsBlobUrl = url;
          activeTtsAudio = audio;
          audio.onended = () => {
            if (activeTtsAudio === audio) {
              stopGlobalTtsAudio();
              setIsSpeaking(false);
            }
          };
          audio.onerror = () => {
            if (activeTtsAudio === audio) {
              stopGlobalTtsAudio();
              speakBrowserFallback(cleaned, targetLang);
            }
          };
          await audio.play();
        } catch (err) {
          if ((err as Error).name === 'AbortError') return;
          speakBrowserFallback(cleaned, targetLang);
        }
      })();
    },
    [apiBase, options?.gender, options?.lang, options?.rate, speakBrowserFallback, voiceGender]
  );

  const stopSpeaking = useCallback(() => {
    ttsAbortRef.current?.abort();
    stopGlobalTtsAudio();
    setIsSpeaking(false);
  }, []);

  useEffect(() => {
    return () => {
      clearSilenceTimer();
      ttsAbortRef.current?.abort();
      try {
        recognitionRef.current?.abort?.();
      } catch {
        // ignore
      }
      stopMeter();
    };
  }, [clearSilenceTimer, stopMeter]);

  return {
    speechSupported,
    ttsSupported,
    isSecureContextOk,
    isListening,
    isSpeaking,
    audioLevel,
    transcript,
    voiceError,
    voiceGender,
    setVoiceGender,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
