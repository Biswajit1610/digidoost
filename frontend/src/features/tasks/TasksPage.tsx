import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BellRing, CheckCircle2, Circle, Clock, Plus, Search, Trash2 } from 'lucide-react';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../app/AuthContext';
import { unlockAlarmAudio } from '../../hooks/useVoice';
import { AppCard, Badge, Modal } from '../../components/ui/Primitives';
import { formatDateTime } from '../../utils/format';
import { TaskItem } from '../../types';

const STATUS_META: Array<{ key: TaskItem['status']; badgeVariant: 'indigo' | 'teal' | 'amber' | 'emerald' }> = [
  { key: 'IN_PROGRESS', badgeVariant: 'indigo' },
  { key: 'TODO', badgeVariant: 'teal' },
  { key: 'UPCOMING', badgeVariant: 'amber' },
  { key: 'COMPLETED', badgeVariant: 'emerald' },
];

export function TasksPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const tz = user?.preferences?.timezone || 'Asia/Kolkata';

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    status: 'TODO' as TaskItem['status'],
    priority: 'MEDIUM' as TaskItem['priority'],
    dueLocal: '',
    createReminder: true,
    reminderLeadMinutes: 15,
  });

  const { data: tasks = [] } = useQuery({
    queryKey: ['tasks', search],
    queryFn: async () => {
      const res = await api.get('/tasks', { params: search ? { q: search } : {} });
      return res.data.data.items as TaskItem[];
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      unlockAlarmAudio();
      await api.post('/tasks', {
        title: form.title,
        description: form.description || null,
        status: form.status,
        priority: form.priority,
        dueAt: form.dueLocal ? new Date(form.dueLocal).toISOString() : null,
        createReminder: form.createReminder,
        reminderLeadMinutes: form.reminderLeadMinutes,
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setForm({ title: '', description: '', status: 'TODO', priority: 'MEDIUM', dueLocal: '', createReminder: true, reminderLeadMinutes: 15 });
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['pa-briefing'] });
    },
    onError: (err) => setError(extractApiError(err)),
  });

  const quickRemindMutation = useMutation({
    mutationFn: async (task: TaskItem) => {
      unlockAlarmAudio();
      const targetAt = task.dueAt && new Date(task.dueAt).getTime() > Date.now()
        ? task.dueAt
        : new Date(Date.now() + 30 * 60_000).toISOString();
      await api.post('/reminders', {
        title: task.title,
        description: task.description || null,
        category: 'TASK',
        priority: task.priority,
        scheduledAt: targetAt,
        notifyChannels: ['IN_APP', 'WEB_PUSH'],
      });
    },
    onSuccess: () => {
      setNotice(t('tasks.remindCreated'));
      setTimeout(() => setNotice(null), 3500);
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TaskItem['status'] }) => {
      await api.patch(`/tasks/${id}`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/tasks/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('tasks.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('tasks.subtitle')}</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('tasks.searchPlaceholder')} className="ui-input h-10 pl-9" />
          </div>
          <button type="button" onClick={() => setModalOpen(true)} className="ui-btn-primary h-10 shrink-0 text-xs">
            <Plus className="h-4 w-4" /> {t('tasks.addTask')}
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-100 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <BellRing className="h-4 w-4" /> {notice}
        </div>
      )}

      <div className="space-y-5">
        {STATUS_META.map((grp) => {
          const groupItems = tasks.filter((item) => item.status === grp.key);
          return (
            <AppCard key={grp.key}>
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant={grp.badgeVariant}>{t(`tasks.groups.${grp.key}`)}</Badge>
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{groupItems.length}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setForm({ ...form, status: grp.key });
                    setModalOpen(true);
                  }}
                  className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  + {t('tasks.addTask')}
                </button>
              </div>

              <div className="space-y-2">
                {groupItems.map((task) => (
                  <div key={task.id} className="app-subcard flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <button
                        type="button"
                        onClick={() => updateStatusMutation.mutate({ id: task.id, status: task.status === 'COMPLETED' ? 'TODO' : 'COMPLETED' })}
                        className="mt-0.5 shrink-0"
                      >
                        {task.status === 'COMPLETED' ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5 text-slate-400" />}
                      </button>
                      <div className="min-w-0">
                        <p className={`text-sm font-bold ${task.status === 'COMPLETED' ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                          {task.title}
                        </p>
                        {task.description && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{task.description}</p>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {task.dueAt && (
                        <span className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                          <Clock className="h-3.5 w-3.5" /> {formatDateTime(task.dueAt, tz)}
                        </span>
                      )}
                      {task.status !== 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => quickRemindMutation.mutate(task)}
                          className="ui-btn-secondary h-8 px-2.5 text-xs"
                        >
                          <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('tasks.quickRemind')}
                        </button>
                      )}
                      <Badge variant={task.priority === 'URGENT' || task.priority === 'HIGH' ? 'rose' : 'amber'}>{task.priority}</Badge>
                      <select
                        value={task.status}
                        onChange={(e) => updateStatusMutation.mutate({ id: task.id, status: e.target.value as TaskItem['status'] })}
                        className="ui-select h-8 w-auto px-2 text-xs font-bold"
                      >
                        <option value="TODO">To Do</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="UPCOMING">Upcoming</option>
                        <option value="COMPLETED">Completed</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => deleteMutation.mutate(task.id)}
                        aria-label={t('common.delete')}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
                {groupItems.length === 0 && <p className="py-3 text-center text-xs text-slate-500 dark:text-slate-400">{t('tasks.emptyGroup')}</p>}
              </div>
            </AppCard>
          );
        })}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('tasks.modalTitle')}>
        <div className="space-y-4">
          {error && <div className="rounded-xl bg-rose-100 p-3 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</div>}
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.titleLabel')}</label>
            <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('tasks.titlePlaceholder')} className="ui-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.descLabel')}</label>
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="ui-textarea" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.statusLabel')}</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TaskItem['status'] })} className="ui-select">
                <option value="TODO">To Do</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="UPCOMING">Upcoming</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.priorityLabel')}</label>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as TaskItem['priority'] })} className="ui-select">
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-700 dark:text-slate-200">{t('tasks.dueLabel')}</label>
            <input type="datetime-local" value={form.dueLocal} onChange={(e) => setForm({ ...form, dueLocal: e.target.value })} className="ui-input" />
          </div>

          {form.dueLocal && (
            <div className="app-subcard space-y-2 p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <input type="checkbox" checked={form.createReminder} onChange={(e) => setForm({ ...form, createReminder: e.target.checked })} />
                <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" /> {t('tasks.autoAlarmLabel')}
              </label>
              {form.createReminder && (
                <select
                  value={form.reminderLeadMinutes}
                  onChange={(e) => setForm({ ...form, reminderLeadMinutes: Number(e.target.value) })}
                  className="ui-select h-9 text-xs"
                >
                  <option value={0}>{t('tasks.lead0')}</option>
                  <option value={15}>{t('tasks.lead15')}</option>
                  <option value={30}>{t('tasks.lead30')}</option>
                </select>
              )}
            </div>
          )}

          <button type="button" disabled={createMutation.isPending || !form.title.trim()} onClick={() => createMutation.mutate()} className="ui-btn-primary h-11 w-full text-sm">
            {createMutation.isPending ? t('common.saving') : t('tasks.createBtn')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
