export interface WebSearchResultItem {
  index: number;
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'DigidoostCompanion/2.1 (+https://digidoost.app)',
        Accept: 'application/json,text/xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url: string, timeoutMs = 6000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; DigidoostCompanion/2.1)',
      },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchWikipedia(query: string, lang: 'bn' | 'hi' | 'en', limit = 3): Promise<WebSearchResultItem[]> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&utf8=&format=json&srlimit=${limit}`;
  const data = await fetchJsonWithTimeout(url, 5500);
  const hits = (data?.query?.search || []) as Array<{ title: string; snippet?: string }>;
  return hits.map((h, i) => ({
    index: i + 1,
    title: decodeHtmlEntities(h.title || 'Wikipedia'),
    url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent((h.title || '').replace(/\s+/g, '_'))}`,
    snippet: decodeHtmlEntities(h.snippet || ''),
    source: `Wikipedia (${lang.toUpperCase()})`,
  }));
}

async function searchGoogleNewsRss(query: string, lang: 'bn' | 'hi' | 'en', limit = 4): Promise<WebSearchResultItem[]> {
  const hl = lang === 'bn' ? 'bn' : lang === 'hi' ? 'hi' : 'en-IN';
  const ceid = lang === 'bn' ? 'IN:bn' : lang === 'hi' ? 'IN:hi' : 'IN:en';
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=IN&ceid=${ceid}`;
  const xml = await fetchTextWithTimeout(url, 6000);
  if (!xml) return [];

  const items: WebSearchResultItem[] = [];
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, limit)) {
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
    const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
    const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
    const sourceRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '';
    const title = decodeHtmlEntities(titleRaw);
    const link = decodeHtmlEntities(linkRaw);
    const src = decodeHtmlEntities(sourceRaw) || 'Google News';
    const dateLabel = pubDate ? new Date(pubDate).toLocaleDateString('en-IN') : '';
    if (title && link.startsWith('http')) {
      items.push({
        index: items.length + 1,
        title,
        url: link,
        snippet: [src, dateLabel].filter(Boolean).join(' • '),
        source: src,
      });
    }
  }
  return items;
}

async function searchDuckDuckGoInstant(query: string): Promise<WebSearchResultItem[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const data = await fetchJsonWithTimeout(url, 5000);
  if (!data) return [];
  const out: WebSearchResultItem[] = [];
  if (data.AbstractText && data.AbstractURL) {
    out.push({
      index: 1,
      title: String(data.Heading || query),
      url: String(data.AbstractURL),
      snippet: String(data.AbstractText).slice(0, 320),
      source: String(data.AbstractSource || 'Web'),
    });
  }
  const topics = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
  for (const t of topics) {
    if (out.length >= 2) break;
    if (t?.Text && t?.FirstURL) {
      out.push({
        index: out.length + 1,
        title: String(t.Text).split(' - ')[0].slice(0, 90),
        url: String(t.FirstURL),
        snippet: String(t.Text).slice(0, 260),
        source: 'DuckDuckGo',
      });
    }
  }
  return out;
}

export async function performWebSearch(
  query: string,
  limit = 6,
  preferredLang: 'bn' | 'hi' | 'en' = 'en'
): Promise<WebSearchResultItem[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const lang: 'bn' | 'hi' | 'en' = /[\u0980-\u09FF]/.test(cleanQuery)
    ? 'bn'
    : /[\u0900-\u097F]/.test(cleanQuery)
    ? 'hi'
    : preferredLang;

  // Query reliable live APIs in parallel (Wikipedia + Google News RSS + DuckDuckGo Instant Answer)
  const [wikiLocal, wikiEn, newsLocal, ddg] = await Promise.all([
    searchWikipedia(cleanQuery, lang, 3),
    lang !== 'en' ? searchWikipedia(cleanQuery, 'en', 2) : Promise.resolve([]),
    searchGoogleNewsRss(cleanQuery, lang, 4),
    searchDuckDuckGoInstant(cleanQuery),
  ]);

  const combined = [...ddg, ...wikiLocal, ...wikiEn, ...newsLocal];
  const seenUrls = new Set<string>();
  const deduped: WebSearchResultItem[] = [];

  for (const item of combined) {
    const key = item.url.split('#')[0].toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push({ ...item, index: deduped.length + 1 });
    if (deduped.length >= limit) break;
  }

  return deduped;
}

export function formatWebSearchResultsMarkdown(
  query: string,
  results: WebSearchResultItem[],
  lang: 'bn' | 'hi' | 'en'
): string {
  if (results.length === 0) {
    return lang === 'en'
      ? `No live web results found for "${query}". Please try different keywords.`
      : lang === 'hi'
      ? `"${query}" के लिए अभी कोई वेब परिणाम नहीं मिला। कृपया दूसरे शब्दों से खोजें।`
      : `"${query}"-এর জন্য এই মুহূর্তে লাইভ ওয়েব সার্চে কোনো ফলাফল পাওয়া যায়নি। একটু অন্যভাবে লিখে চেষ্টা করুন।`;
  }

  const heading =
    lang === 'en'
      ? `### Live Web Search Results for "${query}"`
      : lang === 'hi'
      ? `### "${query}" के लाइव वेब खोज परिणाम`
      : `### "${query}"-এর লাইভ ওয়েব সার্চ ফলাফল`;

  const lines = results.map((r) => {
    const srcBadge = r.source ? ` (${r.source})` : '';
    const desc = r.snippet ? `\n  ${r.snippet}` : '';
    return `- **[${r.title}](${r.url})**${srcBadge}${desc}`;
  });

  return `${heading}\n\n${lines.join('\n\n')}`;
}
