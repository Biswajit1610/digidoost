import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Compass, LayoutTemplate, Plus, Quote, Trash2 } from 'lucide-react';

export interface DashboardPhraseItem {
  id: string;
  textEn: string;
  textBn: string;
  textHi: string;
  author: string;
  tag: string;
  isActive: boolean;
}

export interface FeatureHighlightItem {
  id: string;
  titleEn: string;
  titleBn: string;
  titleHi: string;
  descEn: string;
  descBn: string;
  descHi: string;
  to: string;
  badge: string;
  isActive: boolean;
}

export interface HeroConfig {
  eyebrowEn: string;
  eyebrowBn: string;
  eyebrowHi: string;
  titleEn: string;
  titleBn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleBn: string;
  subtitleHi: string;
  phrasesTitleEn: string;
  phrasesTitleBn: string;
  phrasesTitleHi: string;
  quickHubTitleEn: string;
  quickHubTitleBn: string;
  quickHubTitleHi: string;
}

export function PhrasesCmsSection({
  heroConfig,
  phrases,
  featureHighlights,
  onChangeHero,
  onChangePhrases,
  onChangeHighlights,
}: {
  heroConfig: HeroConfig;
  phrases: DashboardPhraseItem[];
  featureHighlights: FeatureHighlightItem[];
  onChangeHero: (next: HeroConfig) => void;
  onChangePhrases: (next: DashboardPhraseItem[]) => void;
  onChangeHighlights: (next: FeatureHighlightItem[]) => void;
}) {
  const [heroLang, setHeroLang] = useState<'En' | 'Bn' | 'Hi'>('En');
  const [newPhrase, setNewPhrase] = useState({
    textEn: '',
    textBn: '',
    textHi: '',
    author: 'Daily Companion',
    tag: 'Inspiration',
  });

  const addPhrase = () => {
    if (!newPhrase.textEn.trim() && !newPhrase.textBn.trim() && !newPhrase.textHi.trim()) return;
    const base = newPhrase.textEn.trim() || newPhrase.textBn.trim() || newPhrase.textHi.trim();
    onChangePhrases([
      ...phrases,
      {
        id: `phrase-${Date.now()}`,
        textEn: newPhrase.textEn.trim() || base,
        textBn: newPhrase.textBn.trim() || base,
        textHi: newPhrase.textHi.trim() || base,
        author: newPhrase.author.trim() || 'Daily Companion',
        tag: newPhrase.tag.trim() || 'Tip',
        isActive: true,
      },
    ]);
    setNewPhrase({ textEn: '', textBn: '', textHi: '', author: 'Daily Companion', tag: 'Inspiration' });
  };

  const movePhrase = (idx: number, delta: number) => {
    const next = [...phrases];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    onChangePhrases(next);
  };

  const addHighlight = () => {
    onChangeHighlights([
      ...featureHighlights,
      {
        id: `hub-${Date.now()}`,
        titleEn: 'New Feature',
        titleBn: 'নতুন ফিচার',
        titleHi: 'नई सुविधा',
        descEn: 'Quick shortcut to an important module.',
        descBn: 'দরকারি ফিচারে দ্রুত যান।',
        descHi: 'जरूरी सुविधा का त्वरित शॉर्टकट।',
        to: '/dashboard',
        badge: 'New',
        isActive: true,
      },
    ]);
  };

  return (
    <div className="space-y-6">
      {/* Hero Copy Editor */}
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-indigo-300">
              <LayoutTemplate className="h-4 w-4" /> Viewer Hero Banner & Section Headings
            </h3>
            <p className="text-xs text-slate-400">Customize the top modern welcome banner & headings across EN, BN, and HI.</p>
          </div>
          <div className="flex gap-1 rounded-xl border border-slate-700 bg-slate-950 p-1">
            {([
              { id: 'En', label: 'EN' },
              { id: 'Bn', label: 'BN' },
              { id: 'Hi', label: 'HI' },
            ] as const).map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setHeroLang(l.id)}
                className={`rounded-lg px-3 py-1 text-xs font-bold ${heroLang === l.id ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Hero Eyebrow Pill ({heroLang})</label>
            <input
              value={heroConfig[`eyebrow${heroLang}`] || ''}
              onChange={(e) => onChangeHero({ ...heroConfig, [`eyebrow${heroLang}`]: e.target.value })}
              className="adm-input text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Phrases Card Heading ({heroLang})</label>
            <input
              value={heroConfig[`phrasesTitle${heroLang}`] || ''}
              onChange={(e) => onChangeHero({ ...heroConfig, [`phrasesTitle${heroLang}`]: e.target.value })}
              className="adm-input text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-300">Hero Headline ({heroLang})</label>
            <input
              value={heroConfig[`title${heroLang}`] || ''}
              onChange={(e) => onChangeHero({ ...heroConfig, [`title${heroLang}`]: e.target.value })}
              className="adm-input text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-300">Hero Subheading ({heroLang})</label>
            <textarea
              rows={2}
              value={heroConfig[`subtitle${heroLang}`] || ''}
              onChange={(e) => onChangeHero({ ...heroConfig, [`subtitle${heroLang}`]: e.target.value })}
              className="adm-textarea text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Quick-Access Hub Title ({heroLang})</label>
            <input
              value={heroConfig[`quickHubTitle${heroLang}`] || ''}
              onChange={(e) => onChangeHero({ ...heroConfig, [`quickHubTitle${heroLang}`]: e.target.value })}
              className="adm-input text-xs"
            />
          </div>
        </div>
      </div>

      {/* Daily Phrases Editor */}
      <div className="adm-card space-y-4 p-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-amber-300">
            <Quote className="h-4 w-4" /> Dashboard Phrases & Daily Wisdom ({phrases.length})
          </h3>
          <p className="text-xs text-slate-400">
            Add, edit, reorder, hide, or delete phrases shown in the viewer spotlight carousel. Click "Publish All CMS Changes" to push live.
          </p>
        </div>

        {/* Add New Phrase */}
        <div className="adm-subcard space-y-2.5 p-3.5">
          <p className="text-xs font-bold text-indigo-300">Add New Phrase</p>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            <input
              value={newPhrase.textEn}
              onChange={(e) => setNewPhrase({ ...newPhrase, textEn: e.target.value })}
              placeholder="English phrase..."
              className="adm-input text-xs"
            />
            <input
              value={newPhrase.textBn}
              onChange={(e) => setNewPhrase({ ...newPhrase, textBn: e.target.value })}
              placeholder="Bengali phrase..."
              className="adm-input text-xs"
            />
            <input
              value={newPhrase.textHi}
              onChange={(e) => setNewPhrase({ ...newPhrase, textHi: e.target.value })}
              placeholder="Hindi phrase..."
              className="adm-input text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={newPhrase.author}
              onChange={(e) => setNewPhrase({ ...newPhrase, author: e.target.value })}
              placeholder="Author / Label (e.g. Smart Money Tip)"
              className="adm-input flex-1 text-xs"
            />
            <input
              value={newPhrase.tag}
              onChange={(e) => setNewPhrase({ ...newPhrase, tag: e.target.value })}
              placeholder="Tag (e.g. Finance, Habits, Family)"
              className="adm-input w-44 text-xs"
            />
            <button type="button" onClick={addPhrase} className="adm-btn-primary">
              <Plus className="h-3.5 w-3.5" /> Add Phrase
            </button>
          </div>
        </div>

        {/* Existing Phrases List */}
        <div className="space-y-3">
          {phrases.map((ph, idx) => (
            <div key={ph.id} className="adm-subcard space-y-2.5 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => movePhrase(idx, -1)} className="rounded p-1 hover:bg-slate-800" title="Move Up">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => movePhrase(idx, 1)} className="rounded p-1 hover:bg-slate-800" title="Move Down">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <span className="rounded bg-indigo-950 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">#{idx + 1}</span>
                  <input
                    value={ph.tag}
                    onChange={(e) => {
                      const next = [...phrases];
                      next[idx] = { ...next[idx], tag: e.target.value };
                      onChangePhrases(next);
                    }}
                    className="adm-input w-28 py-1 text-xs"
                    placeholder="Tag"
                  />
                  <input
                    value={ph.author}
                    onChange={(e) => {
                      const next = [...phrases];
                      next[idx] = { ...next[idx], author: e.target.value };
                      onChangePhrases(next);
                    }}
                    className="adm-input w-40 py-1 text-xs"
                    placeholder="Label / Author"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold">
                    <input
                      type="checkbox"
                      checked={ph.isActive}
                      onChange={(e) => {
                        const next = [...phrases];
                        next[idx] = { ...next[idx], isActive: e.target.checked };
                        onChangePhrases(next);
                      }}
                      className="accent-emerald-500"
                    />
                    Visible
                  </label>
                  <button
                    type="button"
                    onClick={() => onChangePhrases(phrases.filter((_, i) => i !== idx))}
                    className="adm-btn-danger px-2.5 py-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <textarea
                  rows={2}
                  value={ph.textEn}
                  onChange={(e) => {
                    const next = [...phrases];
                    next[idx] = { ...next[idx], textEn: e.target.value };
                    onChangePhrases(next);
                  }}
                  placeholder="English"
                  className="adm-textarea py-1.5 text-xs"
                />
                <textarea
                  rows={2}
                  value={ph.textBn}
                  onChange={(e) => {
                    const next = [...phrases];
                    next[idx] = { ...next[idx], textBn: e.target.value };
                    onChangePhrases(next);
                  }}
                  placeholder="Bengali"
                  className="adm-textarea py-1.5 text-xs"
                />
                <textarea
                  rows={2}
                  value={ph.textHi}
                  onChange={(e) => {
                    const next = [...phrases];
                    next[idx] = { ...next[idx], textHi: e.target.value };
                    onChangePhrases(next);
                  }}
                  placeholder="Hindi"
                  className="adm-textarea py-1.5 text-xs"
                />
              </div>
            </div>
          ))}
          {phrases.length === 0 && (
            <p className="text-xs text-slate-500">No phrases added yet. Use the form above to add one.</p>
          )}
        </div>
      </div>

      {/* Quick-Hub Feature Highlights Editor */}
      <div className="adm-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-teal-300">
              <Compass className="h-4 w-4" /> Viewer Quick-Access Hub Cards ({featureHighlights.length})
            </h3>
            <p className="text-xs text-slate-400">Edit the plain-language shortcut cards shown right on the viewer dashboard.</p>
          </div>
          <button type="button" onClick={addHighlight} className="adm-btn-secondary">
            <Plus className="h-3.5 w-3.5" /> Add Shortcut Card
          </button>
        </div>

        <div className="space-y-3">
          {featureHighlights.map((h, idx) => (
            <div key={h.id} className="adm-subcard space-y-2 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={h.to}
                    onChange={(e) => {
                      const next = [...featureHighlights];
                      next[idx] = { ...next[idx], to: e.target.value };
                      onChangeHighlights(next);
                    }}
                    className="adm-input w-36 py-1 font-mono text-[11px]"
                    placeholder="/notes"
                  />
                  <input
                    value={h.badge}
                    onChange={(e) => {
                      const next = [...featureHighlights];
                      next[idx] = { ...next[idx], badge: e.target.value };
                      onChangeHighlights(next);
                    }}
                    className="adm-input w-24 py-1 text-[11px]"
                    placeholder="Badge"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1 text-[11px] font-bold">
                    <input
                      type="checkbox"
                      checked={h.isActive}
                      onChange={(e) => {
                        const next = [...featureHighlights];
                        next[idx] = { ...next[idx], isActive: e.target.checked };
                        onChangeHighlights(next);
                      }}
                      className="accent-emerald-500"
                    />
                    Show
                  </label>
                  <button
                    type="button"
                    onClick={() => onChangeHighlights(featureHighlights.filter((_, i) => i !== idx))}
                    className="adm-btn-danger px-2 py-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <input
                  value={h.titleEn}
                  onChange={(e) => {
                    const next = [...featureHighlights];
                    next[idx] = { ...next[idx], titleEn: e.target.value };
                    onChangeHighlights(next);
                  }}
                  placeholder="Title (EN)"
                  className="adm-input py-1 text-xs"
                />
                <input
                  value={h.titleBn}
                  onChange={(e) => {
                    const next = [...featureHighlights];
                    next[idx] = { ...next[idx], titleBn: e.target.value };
                    onChangeHighlights(next);
                  }}
                  placeholder="Title (BN)"
                  className="adm-input py-1 text-xs"
                />
                <input
                  value={h.titleHi}
                  onChange={(e) => {
                    const next = [...featureHighlights];
                    next[idx] = { ...next[idx], titleHi: e.target.value };
                    onChangeHighlights(next);
                  }}
                  placeholder="Title (HI)"
                  className="adm-input py-1 text-xs"
                />
                <input
                  value={h.descEn}
                  onChange={(e) => {
                    const next = [...featureHighlights];
                    next[idx] = { ...next[idx], descEn: e.target.value };
                    onChangeHighlights(next);
                  }}
                  placeholder="Short description (EN)"
                  className="adm-input py-1 text-xs"
                />
                <input
                  value={h.descBn}
                  onChange={(e) => {
                    const next = [...featureHighlights];
                    next[idx] = { ...next[idx], descBn: e.target.value };
                    onChangeHighlights(next);
                  }}
                  placeholder="Short description (BN)"
                  className="adm-input py-1 text-xs"
                />
                <input
                  value={h.descHi}
                  onChange={(e) => {
                    const next = [...featureHighlights];
                    next[idx] = { ...next[idx], descHi: e.target.value };
                    onChangeHighlights(next);
                  }}
                  placeholder="Short description (HI)"
                  className="adm-input py-1 text-xs"
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
