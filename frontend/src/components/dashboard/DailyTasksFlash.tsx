import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  ListTodo,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { DayTimelineItem, TaskItem } from '../../types';

interface DailyTasksFlashProps {
  todayDate: string;
  timelineItems: DayTimelineItem[];
  pendingTasks: TaskItem[];
  medicinesCount: number;
  onRefresh?: () => void;
}

interface QueueEntry {
  key: string;
  sourceId: string;
  kind: 'TASK' | 'REMINDER' | 'ROUTINE' | 'MEDICINE' | 'EVENT';
  title: string;
  meta: string;
  timeHHMM?: string;
  priority?: TaskItem['priority'];
}

const ROUTE_BY_KIND: Record<QueueEntry['kind'], string> = {
  TASK: '/tasks',
  REMINDER: '/reminders',
  ROUTINE: '/routines',
  MEDICINE: '/medicines',
  EVENT: '/calendar',
};

export function DailyTasksFlash({
  todayDate,
  timelineItems,
  pendingTasks,
  medicinesCount,
  onRefresh,
}: DailyTasksFlashProps) {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const [listOpen, setListOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editPriority, setEditPriority] = useState<TaskItem['priority']>('MEDIUM');
  const [feedback, setFeedback] = useState<string | null>(null);

  const queue = useMemo<QueueEntry[]>(() => {
    const entries: QueueEntry[] = [];
    const seen = new Set<string>();
    const addUnique = (entry: QueueEntry) => {
      const titleKey = `${entry.kind}:${entry.sourceId}`;
      const normTitle = entry.title.trim().toLowerCase();
      if (seen.has(titleKey) || (entry.kind === 'TASK' && seen.has(`title:${normTitle}`))) return;
      seen.add(titleKey);
      if (normTitle) seen.add(`title:${normTitle}`);
      entries.push(entry);
    };

    const taskById = new Map(pendingTasks.map((t) => [t.id, t]));

    for (const it of timelineItems) {
      if (it.status === 'COMPLETED' || it.status === 'CANCELLED' || it.status === 'SKIPPED') continue;
      const linkedTask = it.kind === 'TASK' ? taskById.get(it.sourceId) : undefined;
      addUnique({
        key: it.id,
        sourceId: it.sourceId,
        kind: it.kind,
        title: it.title,
        meta: it.timeLabel,
        timeHHMM: it.timeHHMM,
        priority: linkedTask?.priority || (it.priority as TaskItem['priority']) || undefined,
      });
    }

    for (const tk of pendingTasks) {
      if (tk.status === 'COMPLETED' || tk.status === 'CANCELLED') continue;
      const normTitle = tk.title.trim().toLowerCase();
      if (seen.has(`TASK:${tk.id}`) || seen.has(`title:${normTitle}`)) continue;
      addUnique({
        key: `task-${tk.id}`,
        sourceId: tk.id,
        kind: 'TASK',
        title: tk.title,
        meta: tk.priority,
        priority: tk.priority,
      });
    }

    return entries;
  }, [timelineItems, pendingTasks]);

  const firstItem = queue[0] ?? null;
  const remainingCount = Math.max(0, queue.length - 1);

  const flashMsg = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const addTaskMutation = useMutation({
    mutationFn: async (title: string) => {
      await api.post('/tasks', {
        title: title.trim(),
        priority: 'MEDIUM',
        status: 'TODO',
        dueAt: new Date(`${todayDate}T12:00:00`).toISOString(),
        createReminder: false,
      });
    },
    onSuccess: () => {
      setNewTaskTitle('');
      setAddOpen(false);
      flashMsg(copy.addedMsg);
      onRefresh?.();
    },
  });

  const completeMutation = useMutation({
    mutationFn: async (item: QueueEntry) => {
      if (item.kind === 'TASK') {
        await api.patch(`/tasks/${item.sourceId}`, { status: 'COMPLETED' });
      } else if (item.kind === 'REMINDER') {
        await api.post(`/reminders/${item.sourceId}/complete`);
      } else if (item.kind === 'ROUTINE' || item.kind === 'MEDICINE') {
        await api.post(`/routines/${item.sourceId}/log`, {
          logDate: todayDate,
          doseTime: item.timeHHMM,
          status: 'COMPLETED',
        });
      }
    },
    onSuccess: () => {
      setEditOpen(false);
      flashMsg(copy.doneMsg);
      onRefresh?.();
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: async ({ id, title, priority }: { id: string; title: string; priority: TaskItem['priority'] }) => {
      await api.patch(`/tasks/${id}`, { title: title.trim(), priority });
    },
    onSuccess: () => {
      setEditOpen(false);
      flashMsg(copy.updatedMsg);
      onRefresh?.();
    },
  });

  const copy = {
    en: {
      emptyBadge: 'Today Check',
      emptyTitle: "No tasks for today — add today's task",
      emptySub: 'Add your first task right here to keep your day on track.',
      addPlaceholder: "Write today's task...",
      addBtn: 'Add Task',
      addToggle: 'Add',
      firstBadge: 'First Task',
      moreBtn: `+${remainingCount} more`,
      doneBtn: 'Done',
      updateBtn: 'Update',
      saveBtn: 'Save',
      cancelBtn: 'Cancel',
      allTitle: `Today's Remaining Queue (${queue.length})`,
      openCalBtn: 'Open Calendar',
      manageAllBtn: 'All Tasks',
      medNote:
        medicinesCount > 0 ? `${medicinesCount} medicine reminder${medicinesCount === 1 ? '' : 's'} active` : '',
      addedMsg: 'Added to today!',
      doneMsg: 'Marked as done!',
      updatedMsg: 'Task updated!',
      closeBtn: 'Close',
    },
    bn: {
      emptyBadge: 'আজকের চেক',
      emptyTitle: 'আজ তোমার কোনো কাজ নেই, আজকের কাজ অ্যাড করো',
      emptySub: 'এখান থেকেই আজকের প্রথম কাজটি লিখে যুক্ত করে নাও।',
      addPlaceholder: 'আজকের কাজ লিখুন...',
      addBtn: 'কাজ অ্যাড করুন',
      addToggle: 'নতুন',
      firstBadge: 'প্রথম কাজ',
      moreBtn: `আরও ${remainingCount}টি`,
      doneBtn: 'সম্পন্ন',
      updateBtn: 'আপডেট',
      saveBtn: 'সেভ',
      cancelBtn: 'বাতিল',
      allTitle: `আজকের বাকি কাজের তালিকা (${queue.length})`,
      openCalBtn: 'ক্যালেন্ডার খুলুন',
      manageAllBtn: 'সব কাজ',
      medNote: medicinesCount > 0 ? `${medicinesCount}টি ওষুধের রিমাইন্ডার সক্রিয় আছে` : '',
      addedMsg: 'আজকের কাজ যুক্ত হয়েছে!',
      doneMsg: 'কাজটি সম্পন্ন হয়েছে!',
      updatedMsg: 'কাজটি আপডেট হয়েছে!',
      closeBtn: 'বন্ধ করুন',
    },
    hi: {
      emptyBadge: 'आज का चेक',
      emptyTitle: 'आज आपका कोई कार्य नहीं है, आज का कार्य जोड़ें',
      emptySub: 'यहीं से अपना आज का पहला कार्य जोड़ें।',
      addPlaceholder: 'आज का कार्य लिखें...',
      addBtn: 'कार्य जोड़ें',
      addToggle: 'नया',
      firstBadge: 'पहला कार्य',
      moreBtn: `+${remainingCount} और`,
      doneBtn: 'पूरा',
      updateBtn: 'अपडेट',
      saveBtn: 'सेव',
      cancelBtn: 'रद्द करें',
      allTitle: `आज के बाकी कार्य (${queue.length})`,
      openCalBtn: 'कैलेंडर खोलें',
      manageAllBtn: 'सभी कार्य',
      medNote: medicinesCount > 0 ? `${medicinesCount} दवाई रिमाइंडर सक्रिय` : '',
      addedMsg: 'आज का कार्य जुड़ गया!',
      doneMsg: 'कार्य पूरा हो गया!',
      updatedMsg: 'कार्य अपडेट हो गया!',
      closeBtn: 'बंद करें',
    },
  }[lang];

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || addTaskMutation.isPending) return;
    addTaskMutation.mutate(newTaskTitle);
  };

  const openEditor = () => {
    if (!firstItem) return;
    setEditTitle(firstItem.title);
    setEditPriority(firstItem.priority || 'MEDIUM');
    setAddOpen(false);
    setEditOpen((v) => !v);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstItem || !editTitle.trim() || updateTaskMutation.isPending) return;
    updateTaskMutation.mutate({ id: firstItem.sourceId, title: editTitle, priority: editPriority });
  };

  return (
    <>
      <div
        className={`space-y-3 rounded-2xl border-2 px-4 py-3 ${
          firstItem
            ? 'border-indigo-300 bg-indigo-50/90 text-indigo-950 dark:border-indigo-700/80 dark:bg-indigo-950/50 dark:text-indigo-100'
            : 'border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-700/80 dark:bg-amber-950/45 dark:text-amber-100'
        }`}
      >
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
            <span
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm sm:mt-0 ${
                firstItem ? 'bg-indigo-600' : 'bg-amber-500'
              }`}
            >
              {firstItem ? <ListTodo className="h-4 w-4" /> : <CalendarPlus className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-800 dark:bg-slate-900/75 dark:text-slate-100">
                  {firstItem ? copy.firstBadge : copy.emptyBadge} • {todayDate}
                </span>
                {firstItem && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600/15 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200">
                    <Clock className="h-3 w-3" /> {firstItem.meta}
                  </span>
                )}
                {feedback && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {feedback}
                  </span>
                )}
              </div>

              <p className="mt-1 truncate text-sm font-extrabold sm:whitespace-normal">
                {firstItem ? firstItem.title : copy.emptyTitle}
              </p>

              {!firstItem && (
                <p className="mt-0.5 text-[11px] opacity-85">{copy.emptySub}</p>
              )}
              {firstItem && copy.medNote && (
                <p className="mt-0.5 text-[11px] opacity-80">{copy.medNote}</p>
              )}
            </div>
          </div>

          {firstItem && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {firstItem.kind !== 'EVENT' && (
                <button
                  type="button"
                  disabled={completeMutation.isPending}
                  onClick={() => completeMutation.mutate(firstItem)}
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-2.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" /> {copy.doneBtn}
                </button>
              )}
              {firstItem.kind === 'TASK' ? (
                <button
                  type="button"
                  onClick={openEditor}
                  className="ui-btn-secondary h-8 px-2.5 text-[11px]"
                >
                  <Pencil className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {copy.updateBtn}
                </button>
              ) : (
                <Link
                  to={firstItem.kind === 'EVENT' ? `/calendar?date=${todayDate}` : ROUTE_BY_KIND[firstItem.kind]}
                  className="ui-btn-secondary h-8 px-2.5 text-[11px]"
                >
                  <Pencil className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {copy.updateBtn}
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditOpen(false);
                  setAddOpen((v) => !v);
                }}
                className="ui-btn-secondary h-8 px-2.5 text-[11px]"
              >
                <Plus className="h-3.5 w-3.5" /> {copy.addToggle}
              </button>
              {remainingCount > 0 && (
                <button
                  type="button"
                  onClick={() => setListOpen(true)}
                  className="ui-btn-primary h-8 px-2.5 text-[11px]"
                >
                  {copy.moreBtn}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Empty state: inline Add Today's Task form right at the top */}
        {(!firstItem || addOpen) && (
          <form onSubmit={handleAddSubmit} className="flex flex-col gap-2 border-t border-black/10 pt-2.5 dark:border-white/10 sm:flex-row sm:items-center">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder={copy.addPlaceholder}
              className="ui-input h-9 flex-1 bg-white/95 text-xs dark:bg-slate-900/90"
            />
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="submit"
                disabled={!newTaskTitle.trim() || addTaskMutation.isPending}
                className="ui-btn-primary h-9 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> {copy.addBtn}
              </button>
              {addOpen && firstItem && (
                <button type="button" onClick={() => setAddOpen(false)} className="ui-btn-secondary h-9 px-2.5 text-xs">
                  {copy.cancelBtn}
                </button>
              )}
            </div>
          </form>
        )}

        {/* Inline Update form for the first TASK */}
        {firstItem && firstItem.kind === 'TASK' && editOpen && (
          <form onSubmit={handleEditSubmit} className="flex flex-col gap-2 border-t border-indigo-200 pt-2.5 dark:border-indigo-800 sm:flex-row sm:items-center">
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="ui-input h-9 flex-1 bg-white/95 text-xs dark:bg-slate-900/90"
            />
            <select
              value={editPriority}
              onChange={(e) => setEditPriority(e.target.value as TaskItem['priority'])}
              className="ui-input h-9 w-full bg-white/95 text-xs dark:bg-slate-900/90 sm:w-28"
            >
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </select>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="submit"
                disabled={!editTitle.trim() || updateTaskMutation.isPending}
                className="ui-btn-primary h-9 px-3 text-xs"
              >
                <Check className="h-3.5 w-3.5" /> {copy.saveBtn}
              </button>
              <button type="button" onClick={() => setEditOpen(false)} className="ui-btn-secondary h-9 px-2.5 text-xs">
                {copy.cancelBtn}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Optional Queue Modal — opens ONLY when the user clicks "+N more" */}
      {listOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setListOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="app-card w-full max-w-md space-y-4 border-2 border-indigo-400/70 p-5 shadow-2xl dark:border-indigo-500/70"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-teal-600 text-white shadow">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    {todayDate}
                  </p>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {copy.allTitle}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setListOpen(false)}
                aria-label="Close"
                className="ui-btn-secondary h-8 w-8 p-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {queue.map((item, idx) => (
                <div key={item.key} className="app-subcard flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="truncate font-bold text-slate-900 dark:text-white">
                    {idx + 1}. {item.title}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 rounded-lg bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                    <Clock className="h-3 w-3" /> {item.meta}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Link to="/tasks" onClick={() => setListOpen(false)} className="ui-btn-primary h-10 flex-1 text-xs">
                <ListTodo className="h-4 w-4" /> {copy.manageAllBtn}
              </Link>
              <Link to={`/calendar?date=${todayDate}`} onClick={() => setListOpen(false)} className="ui-btn-secondary h-10 flex-1 text-xs">
                <CalendarDays className="h-4 w-4" /> {copy.openCalBtn}
              </Link>
              <button type="button" onClick={() => setListOpen(false)} className="ui-btn-secondary h-10 w-full text-xs">
                {copy.closeBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
