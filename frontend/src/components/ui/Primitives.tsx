import React from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';

export function AppCard({
  children,
  className = '',
  delay = 0,
  title,
  subtitle,
  action,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay }}
      className={`app-card p-5 ${className}`}
    >
      {(title || subtitle || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </motion.div>
  );
}

export function Badge({
  children,
  variant = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  variant?: 'neutral' | 'indigo' | 'emerald' | 'rose' | 'amber' | 'teal';
  className?: string;
}) {
  const styles: Record<string, string> = {
    neutral: 'bg-slate-200/80 text-slate-800 dark:bg-slate-800 dark:text-slate-100',
    indigo: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/90 dark:text-indigo-200',
    emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-200',
    rose: 'bg-rose-100 text-rose-800 dark:bg-rose-950/90 dark:text-rose-200',
    amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950/90 dark:text-amber-200',
    teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950/90 dark:text-teal-200',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${styles[variant]} ${className}`}>
      {children}
    </span>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="app-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-600 dark:text-slate-300">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="app-card w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-xl p-1.5 text-slate-600 transition hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
