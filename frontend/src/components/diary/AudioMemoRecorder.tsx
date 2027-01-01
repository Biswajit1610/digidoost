import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Trash2, Volume2 } from 'lucide-react';
import { api, extractApiError, fetchWithAuth } from '../../services/api';

/**
 * Plays a stored private voice attachment cleanly using authenticated fetch + Object URL.
 * Loads on demand when the user taps Play so long Diary lists remain fast.
 */
export function AuthAudioPlayer({
  attachmentId,
  label = 'Voice Memo',
}: {
  attachmentId: string;
  label?: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const loadAudio = async () => {
    if (blobUrl || loading) return;
    setLoading(true);
    setErrMsg(null);
    try {
      const apiBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
      const res = await fetchWithAuth(`${apiBase}/attachments/${attachmentId}/file`);
      if (!res.ok) throw new Error('Audio unavailable');
      const blob = await res.blob();
      const nextUrl = URL.createObjectURL(blob);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = nextUrl;
      setBlobUrl(nextUrl);
    } catch {
      setErrMsg('Could not load audio');
    } finally {
      setLoading(false);
    }
  };

  if (blobUrl) {
    return (
      <audio
        controls
        autoPlay
        src={blobUrl}
        className="mt-1.5 h-8 w-full max-w-[280px] rounded-lg"
      />
    );
  }

  return (
    <div className="mt-1 inline-flex items-center gap-2">
      <button
        type="button"
        onClick={() => void loadAudio()}
        disabled={loading}
        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
        <span>{label}</span>
      </button>
      {errMsg && <span className="text-[10px] font-semibold text-rose-600">{errMsg}</span>}
    </div>
  );
}

/**
 * Records a voice message with MediaRecorder and stores it cleanly as a DIARY_AUDIO attachment.
 */
export function AudioMemoCapture({
  attachmentId,
  onUploaded,
  onClear,
  lang = 'en',
}: {
  attachmentId: string | null;
  onUploaded: (id: string, meta: { name: string }) => void;
  onClear: () => void;
  lang?: 'en' | 'bn' | 'hi';
}) {
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const cleanupStream = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => cleanupStream, []);

  const startRecording = async () => {
    setErr(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErr(
        lang === 'bn'
          ? 'এই ব্রাউজারে অডিও রেকর্ডিং সাপোর্ট নেই।'
          : 'Audio recording is unavailable in this browser.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        cleanupStream();
        setRecording(false);
        const rawMime = (rec.mimeType || 'audio/webm').split(';')[0];
        const ext = rawMime.includes('mp4') ? 'm4a' : rawMime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type: rawMime });
        if (blob.size === 0) return;
        const fileName = `voice-diary-${Date.now()}.${ext}`;
        const file = new File([blob], fileName, { type: rawMime });

        setUploading(true);
        try {
          const fd = new FormData();
          fd.append('file', file);
          fd.append('entityType', 'DIARY_AUDIO');
          const res = await api.post('/attachments', fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });
          const attId = res.data?.data?.attachment?.id as string | undefined;
          if (attId) onUploaded(attId, { name: fileName });
        } catch (uploadErr) {
          setErr(extractApiError(uploadErr));
        } finally {
          setUploading(false);
        }
      };

      setSeconds(0);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      rec.start();
      setRecording(true);
    } catch {
      cleanupStream();
      setErr(
        lang === 'bn'
          ? 'মাইক্রোফোন পারমিশন পাওয়া যায়নি।'
          : 'Microphone access denied — allow Mic permission to record voice.'
      );
    }
  };

  const stopRecording = () => {
    try {
      recorderRef.current?.stop();
    } catch {
      cleanupStream();
      setRecording(false);
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {recording ? (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white shadow-sm animate-pulse hover:bg-rose-700"
          >
            <Square className="h-3.5 w-3.5" />
            <span>
              {lang === 'bn' ? `থামান (${mm}:${ss})` : `Stop (${mm}:${ss})`}
            </span>
          </button>
        ) : (
          <button
            type="button"
            disabled={uploading}
            onClick={() => void startRecording()}
            className="ui-btn-secondary h-8 px-3 text-xs"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5 text-rose-600" />}
            <span>
              {uploading
                ? lang === 'bn'
                  ? 'আপলোড হচ্ছে...'
                  : 'Saving Audio...'
                : lang === 'bn'
                ? 'অডিও রেকর্ড'
                : lang === 'hi'
                ? 'ऑडियो रिकॉर्ड'
                : 'Record Voice'}
            </span>
          </button>
        )}

        {attachmentId && !recording && (
          <div className="inline-flex items-center gap-1.5">
            <AuthAudioPlayer attachmentId={attachmentId} label={lang === 'bn' ? 'শুনুন' : 'Play Recorded'} />
            <button
              type="button"
              onClick={onClear}
              title="Remove audio"
              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {err && <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{err}</p>}
    </div>
  );
}
