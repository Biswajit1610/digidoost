import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, PhoneCall } from 'lucide-react';
import { api } from '../../services/api';
import { BrandLogo } from '../../components/ui/BrandLogo';

interface ZeroUiPayload {
  elderName: string;
  roleType: string;
  emergencySosPhone: string | null;
  items: Array<{
    id: string;
    itemType: string;
    title: string;
    scheduleTime?: string | null;
    status: string;
    lastTakenAt?: string | null;
  }>;
}

export function CareTapPage() {
  const { token } = useParams<{ token: string }>();
  const qc = useQueryClient();
  const [confirmMsg, setConfirmMsg] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['zero-ui-care', token],
    enabled: Boolean(token),
    queryFn: async () => (await api.get(`/care-tap/${token}`)).data.data as ZeroUiPayload,
  });

  const tapMutation = useMutation({
    mutationFn: async ({ itemId, status }: { itemId: string; status: 'COMPLETED' | 'SKIPPED' }) => {
      await api.post(`/care-tap/${token}/tap`, { itemId, status, channel: 'ZERO_UI_WEB' });
    },
    onSuccess: () => {
      setConfirmMsg('Thank you! Your caregiver has been notified.');
      qc.invalidateQueries({ queryKey: ['zero-ui-care', token] });
    },
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        Loading your care card...
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-center text-white">
        <div>
          <h1 className="text-2xl font-extrabold">Care Link Unavailable</h1>
          <p className="mt-2 text-sm text-slate-300">Ask your family caregiver for an active link.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-8 text-white">
      <div className="mx-auto max-w-lg space-y-6">
        <div className="rounded-3xl bg-gradient-to-br from-indigo-600 to-teal-600 p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <BrandLogo variant="app-badge" alt="Digidoost" className="h-12 w-12" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-100">Digidoost Zero-UI Mode</p>
              <h1 className="text-2xl font-extrabold">Hello, {data.elderName}</h1>
            </div>
          </div>
          {data.emergencySosPhone && (
            <a
              href={`tel:${data.emergencySosPhone}`}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-600 py-4 text-lg font-extrabold text-white shadow-lg"
            >
              <PhoneCall className="h-6 w-6" /> Emergency Call SOS ({data.emergencySosPhone})
            </a>
          )}
        </div>

        {confirmMsg && (
          <div className="rounded-2xl bg-emerald-600 p-4 text-center text-base font-extrabold text-white shadow">
            {confirmMsg}
          </div>
        )}

        <div className="space-y-4">
          {data.items.map((item) => (
            <div key={item.id} className="rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-xl">
              <div className="flex items-center justify-between gap-2 text-sm text-indigo-300">
                <span className="font-bold uppercase">{item.itemType}</span>
                {item.scheduleTime && (
                  <span className="flex items-center gap-1 font-extrabold">
                    <Clock className="h-4 w-4" /> {item.scheduleTime}
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-xl font-extrabold text-white">{item.title}</h2>

              {item.status === 'COMPLETED' ? (
                <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-emerald-950/90 py-4 text-lg font-extrabold text-emerald-300 border border-emerald-700">
                  <CheckCircle2 className="h-6 w-6" /> Completed ✓
                </div>
              ) : (
                <button
                  type="button"
                  disabled={tapMutation.isPending}
                  onClick={() => tapMutation.mutate({ itemId: item.id, status: 'COMPLETED' })}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-5 text-xl font-extrabold text-slate-950 shadow-lg transition active:scale-[0.98]"
                >
                  <CheckCircle2 className="h-7 w-7" /> TAP HERE: TAKEN ✓
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
