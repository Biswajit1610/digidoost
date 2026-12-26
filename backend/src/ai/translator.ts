export type TranslateLangCode = 'bn' | 'hi' | 'en';

export interface TranslationIntent {
  targetLang: TranslateLangCode;
  sourceText: string;
  needsPreviousMessage: boolean;
}

const TARGET_LANG_NAME: Record<TranslateLangCode, Record<TranslateLangCode, string>> = {
  bn: { bn: 'বাংলা', hi: 'হিন্দি', en: 'ইংরেজি' },
  hi: { bn: 'बंगाली', hi: 'हिन्दी', en: 'अंग्रेज़ी' },
  en: { bn: 'Bengali', hi: 'Hindi', en: 'English' },
};

function cleanQuoted(str: string): string {
  return str
    .trim()
    .replace(/^["'“”‘’:\-\s]+/, '')
    .replace(/["'“”‘’\s।.]+$/, '')
    .trim();
}

export function detectTranslationIntent(
  rawText: string,
  fallbackLocale: TranslateLangCode = 'bn'
): TranslationIntent | null {
  const text = rawText.trim();
  const hasTranslateWord =
    /(ট্রান্সলেট|অনুবাদ|তর্জমা|মানে\s*কি|মানে\s*কী|বাংলায়\s*বলো|বাংলায়\s*বলো|বাংলায়\s*করে|বাংলায়\s*করে|বাংলাতে\s*বলো|বাংলাতে\s*করো|হিন্দিতে\s*বলো|হিন্দিতে\s*করো|ইংরেজিতে\s*বলো|ইংরেজিতে\s*করো|अनुवाद|ट्रांसलेट|मतलब\s*क्या|हिन्दी\s*में\s*बता|हिंदी\s*में\s*बता|बंगाली\s*में\s*बता|अंग्रेजी\s*में\s*बता|\btranslate\b|\bin\s+bengali\b|\bin\s+bangla\b|\bto\s+bengali\b|\bto\s+bangla\b|\bin\s+hindi\b|\bto\s+hindi\b|\bin\s+english\b|\bto\s+english\b)/i.test(
      text
    );

  if (!hasTranslateWord) return null;

  let targetLang: TranslateLangCode = fallbackLocale;
  if (/(বাংলায়|বাংলায়|বাংলাতে|বাংলা|\bbengali\b|\bbangla\b|बंगाली|बांग्ला)/i.test(text)) {
    targetLang = 'bn';
  } else if (/(হিন্দিতে|হিন্দি|\bhindi\b|हिन्दी|हिंदी)/i.test(text)) {
    targetLang = 'hi';
  } else if (/(ইংরেজিতে|ইংরেজি|\benglish\b|अंग्रेज़ी|अंग्रेजी|इंग्लिश)/i.test(text)) {
    targetLang = 'en';
  }

  // Strip the instruction wrapper cleanly to extract the actual phrase to translate
  let candidate = text;
  candidate = candidate
    .replace(/^(?:please\s+)?translate\s+/i, '')
    .replace(/\s+(?:into|to|in)\s+(?:bengali|bangla|hindi|english)\s*[:\-]?\s*$/i, '')
    .replace(/^(?:into|to|in)\s+(?:bengali|bangla|hindi|english)\s*[:\-]?\s*/i, '')
    .replace(/^(?:এটা|এইটা|ওটা|এই\s+লেখাটা|এনাম|উপরের\s+লেখাটা|এই\s+বাক্যটা|একে|this|it)\s+/i, '')
    .replace(
      /(?:বাংলায়|বাংলায়|বাংলাতে|হিন্দিতে|ইংরেজিতে|बंगाली\s*में|हिन्दी\s*में|हिंदी\s*में|अंग्रेजी\s*में|इंग्लिश\s*में)\s*(?:ট্রান্সলেট|অনুবাদ|তর্জমা|বলো|লিখো|করে\s*দাও|করো|করুন|बताओ|अनुवाद\s*करो|ट्रांसलेट\s*करो|करो)?\s*[:\-]?\s*/gi,
      ' '
    )
    .replace(/(?:ট্রান্সলেট|অনুবাদ|তর্জমা|মানে\s*কি|মানে\s*কী|अनुवाद|ट्रांसलेट|मतलब\s*क्या)\s*(?:করে\s*দাও|করো|করুন|দাও|বলো|करो|कर\s*दो|बताओ)?\s*[:\-]?\s*/gi, ' ')
    .trim()
    .replace(/^(?:করে\s*দাও|করো|করুন|দাও|বলো|करो|कर\s*दो|बताओ)\s+/i, '')
    .replace(/\s+(?:করে\s*দাও|করো|করুন|দাও|বলো|करो|कर\s*दो|बताओ)$/i, '')
    .replace(/\s+(?:in|to|into)\s+(?:bengali|bangla|hindi|english)\s*$/i, '')
    .replace(/\s+(?:এর|র)\s*$/g, '');

  candidate = cleanQuoted(candidate);

  const isEmptyRef =
    !candidate ||
    /^(এটা|এইটা|ওটা|এনাম|আগেরটা|উপরেরটা|this|it|that|above|last|previous|message|reply)$/i.test(candidate);

  return {
    targetLang,
    sourceText: isEmptyRef ? '' : candidate,
    needsPreviousMessage: isEmptyRef,
  };
}

export async function translateTextFast(
  sourceText: string,
  targetLang: TranslateLangCode
): Promise<{ translatedText: string; detectedSourceLang: string }> {
  const clean = sourceText.trim();
  if (!clean) throw new Error('Empty text for translation');

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(
    clean.slice(0, 2000)
  )}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 DigidoostCompanion/2.1' },
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`Translate API returned ${resp.status}`);
    const data = (await resp.json()) as [Array<[string, string]>, unknown, string];
    const parts = Array.isArray(data?.[0]) ? data[0] : [];
    const translatedText = parts
      .map((seg) => (Array.isArray(seg) && seg[0] ? String(seg[0]) : ''))
      .join('')
      .trim();
    if (!translatedText) throw new Error('No translation returned');
    return {
      translatedText,
      detectedSourceLang: String(data?.[2] || 'auto'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function formatTranslationReply(
  sourceText: string,
  translatedText: string,
  targetLang: TranslateLangCode,
  uiLang: TranslateLangCode
): string {
  const tgtLabel = TARGET_LANG_NAME[uiLang][targetLang];
  if (uiLang === 'en') {
    return `### ${tgtLabel} Translation\n\n**${translatedText}**\n\n*Original:* ${sourceText.slice(0, 240)}`;
  }
  if (uiLang === 'hi') {
    return `### ${tgtLabel} अनुवाद\n\n**${translatedText}**\n\n*मूल पाठ:* ${sourceText.slice(0, 240)}`;
  }
  return `### ${tgtLabel} অনুবাদ\n\n**${translatedText}**\n\n*মূল লেখা:* ${sourceText.slice(0, 240)}`;
}
