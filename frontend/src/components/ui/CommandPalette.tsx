import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Clock,
  CreditCard,
  Footprints,
  HandCoins,
  HeartHandshake,
  LayoutDashboard,
  MessageSquareText,
  Pill,
  Search,
  Settings,
  Smartphone,
  Users,
} from 'lucide-react';

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  const commands = useMemo(
    () => [
      { to: '/notes', label: t('nav.notes'), icon: BookOpen },
      { to: '/diary', label: 'Digital Diary', icon: BookOpen },
      { to: '/circle', label: t('nav.circle'), icon: Users },
      { to: '/dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
      { to: '/medicines', label: t('nav.medicines'), icon: Pill },
      { to: '/calendar', label: t('nav.calendar'), icon: CalendarDays },
      { to: '/finance', label: t('nav.finance'), icon: CreditCard },
      { to: '/debts', label: t('nav.debts'), icon: HandCoins },
      { to: '/reminders', label: t('nav.reminders'), icon: Clock },
      { to: '/tasks', label: t('nav.tasks'), icon: CheckSquare },
      { to: '/routines', label: t('nav.routines'), icon: Activity },
      { to: '/family-care', label: t('nav.familyCare'), icon: HeartHandshake },
      { to: '/wellness', label: t('nav.wellness'), icon: Footprints },
      { to: '/mobile-hub', label: t('nav.mobile'), icon: Smartphone },
      { to: '/settings', label: t('nav.settings'), icon: Settings },
      { to: '/chat', label: t('nav.chat'), icon: MessageSquareText },
    ],
    [t]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.to.includes(q));
  }, [commands, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-20 backdrop-blur-sm" onClick={onClose}>
      <div className="app-card w-full max-w-lg overflow-hidden p-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('common.search')}
            className="ui-input pl-10"
          />
        </div>
        <div className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {filtered.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => {
                  navigate(item.to);
                  onClose();
                  setQuery('');
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-800 transition hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-950/60"
              >
                <Icon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
