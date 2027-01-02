export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-48 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-72 max-w-[80vw] animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
        </div>
        <div className="h-10 w-32 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="app-card h-24 animate-pulse bg-slate-100/80 dark:bg-slate-900/60" />
        ))}
      </div>
      <div className="space-y-2.5">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="app-card h-20 animate-pulse bg-slate-100/80 dark:bg-slate-900/60" />
        ))}
      </div>
    </div>
  );
}
