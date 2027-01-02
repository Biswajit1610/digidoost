import { useEffect, useState } from 'react';
import { Download, Eye, FileText, Image as ImageIcon } from 'lucide-react';
import { fetchWithAuth, getApiBaseUrl } from '../../services/api';
import { Modal } from './Primitives';

interface AuthAttachmentProps {
  attachmentId: string;
  originalName?: string;
  mimeType?: string;
  compact?: boolean;
}

export function AuthAttachmentImage({ attachmentId, originalName = 'Receipt', mimeType, compact = false }: AuthAttachmentProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const isPdf = mimeType === 'application/pdf';

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    fetchWithAuth(`${getApiBaseUrl()}/attachments/${attachmentId}/file`)
      .then(async (res) => {
        if (!res.ok) return null;
        const blob = await res.blob();
        if (!active) return null;
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
        return objectUrl;
      })
      .catch(() => null);

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachmentId]);

  const handleDownload = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = originalName;
    a.click();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 ${
          compact ? '' : 'mt-1'
        }`}
      >
        {isPdf ? <FileText className="h-3.5 w-3.5" /> : <ImageIcon className="h-3.5 w-3.5" />}
        <span className="max-w-[110px] truncate">{originalName}</span>
        <Eye className="h-3 w-3 opacity-75" />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={originalName}>
        <div className="space-y-4">
          {blobUrl ? (
            isPdf ? (
              <iframe src={blobUrl} title={originalName} className="h-80 w-full rounded-xl border border-slate-200 dark:border-slate-700" />
            ) : (
              <img
                src={blobUrl}
                alt={originalName}
                loading="lazy"
                decoding="async"
                className="max-h-[420px] w-full rounded-xl border border-slate-200 object-contain dark:border-slate-700"
              />
            )
          ) : (
            <div className="flex h-48 items-center justify-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
              Loading attachment preview...
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={handleDownload} disabled={!blobUrl} className="ui-btn-primary h-9 px-3 text-xs">
              <Download className="h-3.5 w-3.5" /> Download
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
