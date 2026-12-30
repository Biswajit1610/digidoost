import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BellRing, CalendarDays, CalendarPlus, CheckCircle2, Clock, Sparkles, X } from 'lucide-react';
import { DayTimelineItem, TaskItem } from '../../types';

interface DailyTasksFlashProps {
  todayDate: string;
  timelineItems: DayTimelineItem[];
  pendingTasks: TaskItem[];
  medicinesCount: number;
}

export function DailyTasksFlash({
  todayDate,
  timelineItems,
  pendingTasks,
  medicinesCount,
}: DailyTasksFlashProps) {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const sessionKey = `dd_task_flash_${todayDate}`;

  const [modalOpen, setModalOpen] = useState(false);

  const openItems = timelineItems.filter((i) => i.status !== 'COMPLETED');
  const hasTasks = openItems.length > 0 || pendingTasks.length > 0;
  const totalCount = Math.max(openItems.length, pendingTasks.length) > 0
    ? openItems.length + pendingTasks.filter((t) => !openItems.some((o) => o.title === t.title)).length
    : 0;

  useEffect(() => {
    try {
      if (!sessionStorage.getItem(sessionKey)) {
        setModalOpen(true);
      }
    } catch {
      setModalOpen(true);
    }
  }, [sessionKey]);

  const dismissModal = () => {
    try {
      sessionStorage.setItem(sessionKey, '1');
    } catch {
      // ignore storage errors
    }
    setModalOpen(false);
  };

  const copy = {
    en: {
      emptyBadge: 'Today Check',
      emptyTitle: 'No tasks scheduled for today!',
      emptySub: 'Start your day organized — schedule your tasks, alarms, or medicines for today.',
      scheduleBtn: "Schedule Today's Tasks",
      openCalBtn: 'Open Calendar',
      activeBadge: "Today's Flash",
      activeTitle: `You have ${totalCount} task${totalCount === 1 ? '' : 's'} / item${totalCount === 1 ? '' : 's'} scheduled today`,
      activeSub:
        medicinesCount > 0
          ? `Includes ${medicinesCount} medicine reminder${medicinesCount === 1 ? '' : 's'}. Stay right on track!`
          : 'Tap below to review your morning-to-night schedule.',
      viewAllBtn: 'View Today Plan',
      modalBtnClose: 'Got It',
      previewBtn: 'Show Flash',
    },
    bn: {
      emptyBadge: 'আজকের চেক',
      emptyTitle: 'আজকের কোনো টাস্ক শিডিউল করা নেই!',
      emptySub: 'দিনটি সুন্দরভাবে সাজাতে দয়া করে আজকের টাস্ক, অ্যালার্ম বা ওষুধ শিডিউল করে নিন।',
      scheduleBtn: 'আজকের টাস্ক শিডিউল করুন',
      openCalBtn: 'ক্যালেন্ডার খুলুন',
      activeBadge: 'আজকের ফ্ল্যাশ',
      activeTitle: `আজ আপনার মোট ${totalCount}টি টাস্ক / রুটিন নির্ধারিত আছে`,
      activeSub:
        medicinesCount > 0
          ? `এর মধ্যে ${medicinesCount}টি ওষুধের রিমাইন্ডার রয়েছে। সময়মতো সম্পন্ন করুন!`
          : 'সকাল থেকে রাত পর্যন্ত সব কাজ দেখে নিন।',
      viewAllBtn: 'আজকের পুরো প্ল্যান',
      modalBtnClose: 'ঠিক আছে',
      previewBtn: 'ফ্ল্যাশ দেখুন',
    },
    hi: {
      emptyBadge: 'आज का चेक',
      emptyTitle: 'आज कोई टास्क शेड्यूल नहीं है!',
      emptySub: 'कृपया अपने आज के टास्क, अलार्म या दवाई शेड्यूल कर लें।',
      scheduleBtn: 'आज का टास्क शेड्यूल करें',
      openCalBtn: 'कैलेंडर खोलें',
      activeBadge: 'आज का फ्लैश',
      activeTitle: `आज आपके ${totalCount} टास्क / आइटम शेड्यूल हैं`,
      activeSub:
        medicinesCount > 0
          ? `इनमें ${medicinesCount} दवाई रिमाइंडर शामिल हैं। समय पर पूरा करें!`
          : 'सुबह से रात का पूरा शेड्यूल देखें।',
      viewAllBtn: 'आज का प्लान देखें',
      modalBtnClose: 'ठीक है',
      previewBtn: 'फ्लैश देखें',
    },
  }[lang];

  const previewList = [
    ...openItems.slice(0, 4).map((it) => ({
      id: it.id,
      title: it.title,
      meta: it.timeLabel,
      kind: it.kind,
    })),
    ...pendingTasks
      .filter((t) => !openItems.some((o) => o.title === t.title))
      .slice(0, Math.max(0, 4 - openItems.length))
      .map((t) => ({
        id: t.id,
        title: t.title,
        meta: t.priority,
        kind: 'TASK',
      })),
  ];

  return (
    <>
      {/* Always-visible crisp flash strip right at top of Home Dashboard */}
      <div
        className={`flex flex-col justify-between gap-3 rounded-2xl border-2 px-4 py-3 sm:flex-row sm:items-center ${
          hasTasks
            ? 'border-indigo-300 bg-indigo-50/90 text-indigo-950 dark:border-indigo-700/80 dark:bg-indigo-950/50 dark:text-indigo-100'
            : 'border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-700/80 dark:bg-amber-950/45 dark:text-amber-100'
        }`}
      >
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
          <span
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm sm:mt-0 ${
              hasTasks ? 'bg-indigo-600' : 'bg-amber-500'
            }`}
          >
            {hasTasks ? <BellRing className="h-4 w-4" /> : <CalendarPlus className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-800 dark:bg-slate-900/70 dark:text-slate-100">
                {hasTasks ? copy.activeBadge : copy.emptyBadge} • {todayDate}
              </span>
              <p className="text-xs font-extrabold sm:text-sm">
                {hasTasks ? copy.activeTitle : copy.emptyTitle}
              </p>
            </div>
            <p className="mt-0.5 text-[11px] opacity-85">
              {hasTasks ? copy.activeSub : copy.emptySub}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="ui-btn-secondary h-8 px-2.5 text-[11px]"
          >
            <Sparkles className="h-3 w-3 text-indigo-600 dark:text-indigo-400" /> {copy.previewBtn}
          </button>
          <Link
            to={hasTasks ? `/calendar?date=${todayDate}` : '/tasks'}
            className="ui-btn-primary h-8 px-3 text-[11px]"
          >
            {hasTasks ? <CalendarDays className="h-3.5 w-3.5" /> : <CalendarPlus className="h-3.5 w-3.5" />}
            {hasTasks ? copy.viewAllBtn : copy.scheduleBtn}
          </Link>
        </div>
      </div>

      {/* Once-per-day/session Auto Flash Modal on Web App Launch */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={dismissModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="app-card w-full max-w-md space-y-4 border-2 border-indigo-400/70 p-5 shadow-2xl dark:border-indigo-500/70"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow ${
                    hasTasks
                      ? 'bg-gradient-to-br from-indigo-600 to-teal-600'
                      : 'bg-gradient-to-br from-amber-500 to-orange-500'
                  }`}
                >
                  {hasTasks ? <CheckCircle2 className="h-5 w-5" /> : <CalendarPlus className="h-5 w-5" />}
                </span>
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    {hasTasks ? copy.activeBadge : copy.emptyBadge} • {todayDate}
                  </p>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {hasTasks ? copy.activeTitle : copy.emptyTitle}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissModal}
                aria-label="Close"
                className="ui-btn-secondary h-8 w-8 p-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {hasTasks ? copy.activeSub : copy.emptySub}
            </p>

            {hasTasks && previewList.length > 0 && (
              <div className="max-h-56 space-y-1.5 overflow-y-auto">
                {previewList.map((item) => (
                  <div key={item.id} className="app-subcard flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="truncate font-bold text-slate-900 dark:text-white">{item.title}</span>
                    <span className="flex shrink-0 items-center gap-1 rounded-lg bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                      <Clock className="h-3 w-3" /> {item.meta}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                to="/tasks"
                onClick={dismissModal}
                className="ui-btn-primary h-10 flex-1 text-xs"
              >
                <CalendarPlus className="h-4 w-4" /> {copy.scheduleBtn}
              </Link>
              <Link
                to={`/calendar?date=${todayDate}`}
                onClick={dismissModal}
                className="ui-btn-secondary h-10 flex-1 text-xs"
              >
                <CalendarDays className="h-4 w-4" /> {copy.openCalBtn}
              </Link>
              <button
                type="button"
                onClick={dismissModal}
                className="ui-btn-secondary h-10 w-full text-xs"
              >
                {copy.modalBtnClose}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
