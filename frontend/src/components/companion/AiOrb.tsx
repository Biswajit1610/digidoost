import { motion } from 'framer-motion';

export function AiOrb({
  size = 'md',
  state = 'idle',
  styleKey = 'orb-indigo',
}: {
  size?: 'sm' | 'md' | 'lg';
  state?: 'idle' | 'listening' | 'thinking' | 'speaking';
  styleKey?: string;
}) {
  const dims = size === 'sm' ? 'h-10 w-10' : size === 'lg' ? 'h-24 w-24' : 'h-16 w-16';
  const palette =
    styleKey === 'orb-emerald'
      ? 'from-emerald-500 via-teal-500 to-cyan-500'
      : styleKey === 'orb-amber'
      ? 'from-amber-500 via-orange-500 to-rose-500'
      : styleKey === 'orb-violet'
      ? 'from-violet-600 via-purple-500 to-indigo-500'
      : 'from-indigo-600 via-indigo-500 to-teal-500';

  const scaleAnim =
    state === 'listening'
      ? [1, 1.12, 1]
      : state === 'speaking'
      ? [1, 1.07, 0.98, 1.06, 1]
      : state === 'thinking'
      ? [1, 1.05, 1]
      : [1, 1.02, 1];

  return (
    <motion.div
      animate={{ scale: scaleAnim }}
      transition={{ repeat: Infinity, duration: state === 'idle' ? 3.5 : 1.3, ease: 'easeInOut' }}
      className={`relative flex ${dims} shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${palette} shadow-lg shadow-indigo-500/30`}
    >
      <div className="absolute inset-1 rounded-full border border-white/30" />
      <div className="h-[40%] w-[40%] rounded-full bg-white/85 blur-[1px]" />
    </motion.div>
  );
}
