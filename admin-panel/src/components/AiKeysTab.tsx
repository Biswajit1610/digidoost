import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, KeyRound, Play, Plus, Star, Trash2 } from 'lucide-react';
import { adminApi, extractAdminError } from '../services/adminApi';

interface GlobalAiProviderRow {
  id: string;
  provider: 'OPENAI' | 'ANTHROPIC' | 'GEMINI' | 'OLLAMA' | 'CUSTOM_OPENAI';
  label: string;
  modelName: string;
  baseUrl?: string | null;
  hasApiKey: boolean;
  isEnabled: boolean;
  isDefault: boolean;
  priority: number;
  updatedAt: string;
}

const DEFAULT_MODEL_BY_PROVIDER: Record<GlobalAiProviderRow['provider'], string> = {
  GEMINI: 'gemini-2.0-flash',
  OPENAI: 'gpt-4o-mini',
  ANTHROPIC: 'claude-3-5-sonnet-20241022',
  CUSTOM_OPENAI: 'llama-3.3-70b-versatile',
  OLLAMA: 'llama3.2',
};

const DEFAULT_BASE_BY_PROVIDER: Record<string, string> = {
  CUSTOM_OPENAI: 'https://api.groq.com/openai/v1',
  OLLAMA: 'http://127.0.0.1:11434/v1',
};

export function AiKeysTab({ onNotice }: { onNotice: (msg: string, isErr?: boolean) => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    provider: 'GEMINI' as GlobalAiProviderRow['provider'],
    label: 'Google Gemini',
    modelName: 'gemini-2.0-flash',
    apiKey: '',
    baseUrl: '',
    isDefault: true,
    isEnabled: true,
  });
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; text: string }>>({});

  const { data: items = [] } = useQuery({
    queryKey: ['adm-ai-providers'],
    queryFn: async () => (await adminApi.get('/ai-providers')).data.data.items as GlobalAiProviderRow[],
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      await adminApi.post('/ai-providers', {
        provider: form.provider,
        label: form.label.trim(),
        modelName: form.modelName.trim(),
        apiKey: form.apiKey.trim() || undefined,
        baseUrl: form.baseUrl.trim() || null,
        isDefault: form.isDefault,
        isEnabled: form.isEnabled,
      });
    },
    onSuccess: () => {
      setForm({ ...form, apiKey: '' });
      qc.invalidateQueries({ queryKey: ['adm-ai-providers'] });
      onNotice('AI provider saved & encrypted! Every user chat automatically uses it now.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const patchMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<GlobalAiProviderRow> }) =>
      adminApi.patch(`/ai-providers/${id}`, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-ai-providers'] });
      onNotice('AI provider updated.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => adminApi.delete(`/ai-providers/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adm-ai-providers'] });
      onNotice('AI provider removed.');
    },
    onError: (err) => onNotice(extractAdminError(err), true),
  });

  const testProvider = async (id: string) => {
    setTestingId(id);
    try {
      const res = await adminApi.post(`/ai-providers/${id}/test`);
      const reply = String(res.data.data.reply || 'Connected successfully!');
      setTestResults((prev) => ({ ...prev, [id]: { ok: true, text: reply } }));
      onNotice(`Connection successful: ${reply.slice(0, 80)}`);
    } catch (err) {
      const msg = extractAdminError(err);
      setTestResults((prev) => ({ ...prev, [id]: { ok: false, text: msg } }));
      onNotice(`Test failed: ${msg}`, true);
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="adm-card p-5">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <Bot className="h-5 w-5 text-indigo-400" /> AI Assistant API Keys (Global Platform Config)
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Add any AI API key here (Gemini, OpenAI, Claude, Groq/OpenRouter, or Ollama). Keys are encrypted on the server and never exposed to viewers. Once enabled, general Q&amp;A automatically activates and appears in every user&apos;s Assistant Chat — until then, nothing fake is shown to users.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Provider</label>
            <select
              value={form.provider}
              onChange={(e) => {
                const prov = e.target.value as GlobalAiProviderRow['provider'];
                const labelMap: Record<GlobalAiProviderRow['provider'], string> = {
                  GEMINI: 'Google Gemini',
                  OPENAI: 'OpenAI GPT',
                  ANTHROPIC: 'Anthropic Claude',
                  CUSTOM_OPENAI: 'Groq / Custom OpenAI',
                  OLLAMA: 'Self-Hosted Ollama',
                };
                setForm({
                  ...form,
                  provider: prov,
                  label: labelMap[prov],
                  modelName: DEFAULT_MODEL_BY_PROVIDER[prov],
                  baseUrl: DEFAULT_BASE_BY_PROVIDER[prov] || '',
                });
              }}
              className="adm-select text-xs"
            >
              <option value="GEMINI">Google Gemini</option>
              <option value="OPENAI">OpenAI</option>
              <option value="ANTHROPIC">Anthropic Claude</option>
              <option value="CUSTOM_OPENAI">Groq / OpenRouter / Custom OpenAI</option>
              <option value="OLLAMA">Self-Hosted Ollama</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Display Name (shown to users)</label>
            <input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="e.g. Google Gemini"
              className="adm-input text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Model Name</label>
            <input
              value={form.modelName}
              onChange={(e) => setForm({ ...form, modelName: e.target.value })}
              placeholder="gemini-2.0-flash"
              className="adm-input font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-300">
              <KeyRound className="h-3.5 w-3.5" /> API Key {form.provider === 'OLLAMA' ? '(Optional)' : '(Required)'}
            </label>
            <input
              type="password"
              value={form.apiKey}
              onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
              placeholder="Paste your provider API key (encrypted at rest)"
              className="adm-input font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Base URL (Custom/Ollama only)</label>
            <input
              value={form.baseUrl}
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              placeholder="https://api.groq.com/openai/v1"
              className="adm-input font-mono text-xs"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-xs font-bold text-slate-200">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.isEnabled}
                onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })}
                className="accent-emerald-500"
              />
              Active immediately
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
                className="accent-indigo-500"
              />
              Set as default model
            </label>
          </div>
          <button
            type="button"
            disabled={
              addMutation.isPending ||
              !form.label.trim() ||
              !form.modelName.trim() ||
              (form.provider !== 'OLLAMA' && !form.apiKey.trim())
            }
            onClick={() => addMutation.mutate()}
            className="adm-btn-primary"
          >
            <Plus className="h-4 w-4" /> Add &amp; Activate API Key
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {items.map((item) => {
          const testRes = testResults[item.id];
          return (
            <div key={item.id} className={`adm-card space-y-3 p-5 ${item.isDefault ? 'border-indigo-500/80' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-indigo-950 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                      {item.provider}
                    </span>
                    {item.isDefault && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-950 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        <Star className="h-2.5 w-2.5" /> DEFAULT
                      </span>
                    )}
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        item.isEnabled ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.isEnabled ? 'LIVE' : 'OFF'}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-extrabold text-white">{item.label}</h3>
                  <p className="font-mono text-xs text-slate-400">
                    {item.modelName} {item.hasApiKey ? '• Key stored securely' : '• No key'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete AI provider "${item.label}"?`)) deleteMutation.mutate(item.id);
                  }}
                  className="adm-btn-danger px-2.5 py-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {testRes && (
                <div
                  className={`rounded-xl border p-2.5 text-xs ${
                    testRes.ok
                      ? 'border-emerald-800 bg-emerald-950/60 text-emerald-200'
                      : 'border-rose-800 bg-rose-950/60 text-rose-200'
                  }`}
                >
                  {testRes.ok ? <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" /> : null}
                  {testRes.text}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={testingId === item.id}
                  onClick={() => void testProvider(item.id)}
                  className="adm-btn-primary py-1.5"
                >
                  <Play className="h-3.5 w-3.5" /> {testingId === item.id ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="button"
                  onClick={() => patchMutation.mutate({ id: item.id, patch: { isEnabled: !item.isEnabled } })}
                  className="adm-btn-secondary py-1.5"
                >
                  {item.isEnabled ? 'Disable' : 'Enable'}
                </button>
                {!item.isDefault && (
                  <button
                    type="button"
                    onClick={() => patchMutation.mutate({ id: item.id, patch: { isDefault: true, isEnabled: true } })}
                    className="adm-btn-secondary py-1.5"
                  >
                    Make Default
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {items.length === 0 && (
          <div className="adm-card col-span-full p-8 text-center text-xs text-slate-400">
            No AI API keys configured yet. Viewer Assistant Chat stays cleanly in smart-actions mode until you add your first key above.
          </div>
        )}
      </div>
    </div>
  );
}
