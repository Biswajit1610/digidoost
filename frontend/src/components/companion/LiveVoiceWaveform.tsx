import { useEffect, useState } from 'react';

export function LiveVoiceWaveform({
  active,
  audioLevel = 0,
  barCount = 22,
  mode = 'listening',
  label,
  className = '',
}: {
  active: boolean;
  audioLevel?: number;
  barCount?: number;
  mode?: 'listening' | 'speaking' | 'thinking';
  label?: string;
  className?: string;
}) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      if (now - last >= 55) {
        setPhase((p) => (p + 1) % 10000);
        last = now;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  if (!active) return null;

  const palette =
    mode === 'speaking'
      ? 'from-emerald-400 via-teal-300 to-cyan-200'
      : mode === 'thinking'
      ? 'from-amber-400 via-indigo-400 to-violet-300'
      : 'from-indigo-400 via-teal-300 to-sky-300';

  const containerBorder =
    mode === 'speaking'
      ? 'border-emerald-400/50 bg-emerald-950/90'
      : mode === 'thinking'
      ? 'border-amber-400/50 bg-slate-900/95'
      : 'border-indigo-400/60 bg-slate-950/92';

  return (
    <div
      className={`inline-flex max-w-full items-center justify-center gap-2.5 rounded-full border px-4 py-2 text-white shadow-xl backdrop-blur-md ${containerBorder} ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="flex h-8 items-center gap-[3px]" aria-hidden="true">
        {Array.from({ length: barCount }).map((_, idx) => {
          const mid = (barCount - 1) / 2;
          const centerDist = Math.abs(idx - mid) / Math.max(1, mid);
          const env = Math.max(0.22, 1 - centerDist * centerDist * 0.72);
          const w1 = Math.sin(phase * 0.36 + idx * 0.55);
          const w2 = Math.cos(phase * 0.21 - idx * 0.85);
          const naturalWave = Math.abs(w1 * 0.65 + w2 * 0.35);

          const speedAmp =
            mode === 'thinking'
              ? 0.25 + naturalWave * 0.45
              : audioLevel > 0.03
              ? Math.min(1, audioLevel * 1.65 * env + naturalWave * 0.28)
              : 0.18 + naturalWave * 0.82 * env;

          const heightPx = Math.max(6, Math.round(speedAmp * 30));
          return (
            <span
              key={idx}
              className={`w-[3.5px] shrink-0 rounded-full bg-gradient-to-t ${palette} transition-[height] duration-75 ease-out`}
              style={{ height: `${heightPx}px` }}
            />
          );
        })}
      </div>
      {label && (
        <span className="shrink-0 whitespace-nowrap text-[11px] font-bold tracking-wide text-teal-100">
          {label}
        </span>
      )}
    </div>
  );
}
