import { DateTime } from 'luxon';
import { safeTimezone } from '../utils/timezone';

export type SupportedLang = 'bn' | 'hi' | 'en';

export type DetectedReminderCategory =
  | 'GENERAL'
  | 'PAYMENT'
  | 'TASK'
  | 'FOOD'
  | 'ROUTINE'
  | 'EVENT'
  | 'DEBT';

export interface ParsedReminderIntent {
  title: string;
  spokenMessage: string;
  hasExplicitReminderMessage: boolean;
  originalText: string;
  scheduledAtUtc: string;
  category: DetectedReminderCategory;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  recurrenceFrequency?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  humanScheduleDesc: string;
}

export interface ParsedFinanceNoteIntent {
  direction: 'INCOME' | 'EXPENSE';
  amount: number;
  title: string;
  originalText: string;
  categoryName: string;
  paymentMode: 'CASH' | 'BANK' | 'CARD' | 'UPI' | 'WALLET' | 'OTHER';
  personName?: string;
}

export interface ParsedDebtIntent {
  direction: 'LENT' | 'BORROWED';
  amount: number;
  personName: string;
  title: string;
  originalText: string;
}

export interface ParsedTravelEventIntent {
  title: string;
  location: string;
  startsAtUtc: string;
  endsAtUtc: string;
  reminderAtUtc: string;
  humanScheduleDesc: string;
  originalText: string;
}

export interface ParsedCommunicationIntent {
  channel: 'WHATSAPP' | 'CALL' | 'SMS';
  contactQuery: string;
  messageBody: string;
  originalText: string;
}

export interface ParsedAlarmControlIntent {
  action: 'snooze' | 'complete';
  snoozeMinutes?: number;
}

export interface ParsedTaskCommandIntent {
  title: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  dueAtUtc?: string;
  originalText: string;
}

export function detectMessageLanguage(text: string, fallbackLocale?: string): SupportedLang {
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[A-Za-z]/.test(text)) return 'en';
  if (fallbackLocale === 'hi' || fallbackLocale === 'en' || fallbackLocale === 'bn') {
    return fallbackLocale;
  }
  return 'bn';
}

export function normalizeIndicDigits(str: string): string {
  const map: Record<string, string> = {
    '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
    '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
    '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
    '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  };
  return str.replace(/[০-৯०-९]/g, (d) => map[d] ?? d);
}

// Comprehensive Bengali, Hindi & English word-to-number replacements for relative durations & quantities
const RELATIVE_NUMBER_WORDS: Array<[RegExp, number]> = [
  // English compound & single numbers (longer first!)
  [/\b(?:half\s+an?\s+hour)\b/gi, 30],
  [/\bforty[\s-]+five\b/gi, 45],
  [/\btwenty[\s-]+five\b/gi, 25],
  [/\btwenty[\s-]+four\b/gi, 24],
  [/\btwenty[\s-]+two\b/gi, 22],
  [/\btwenty[\s-]+one\b/gi, 21],
  [/\bfifteen\b/gi, 15],
  [/\btwenty\b/gi, 20],
  [/\bthirty\b/gi, 30],
  [/\bforty\b/gi, 40],
  [/\bfifty\b/gi, 50],
  [/\bsixty\b/gi, 60],
  [/\bninety\b/gi, 90],
  [/\btwelve\b/gi, 12],
  [/\beleven\b/gi, 11],
  [/\beight\b/gi, 8],
  [/\bseven\b/gi, 7],
  [/\bthree\b/gi, 3],
  [/\bfour\b/gi, 4],
  [/\bfive\b/gi, 5],
  [/\bnine\b/gi, 9],
  [/\bsix\b/gi, 6],
  [/\bten\b/gi, 10],
  [/\btwo\b/gi, 2],
  [/\bone\b/gi, 1],
  [/\ba\s+(?=minute|min|hour|hr|day|week|month|year)\b/gi, 1],
  [/\ban\s+(?=hour|hr)\b/gi, 1],
  [/\bcouple\s+(?:of\s+)?/gi, 2],
  [/\bfew\s+/gi, 3],
  // Bengali word numbers (longest first!)
  [/পঁয়তাল্লিশ|পঁয়তাল্লিশ/g, 45],
  [/পঞ্চাশ/g, 50],
  [/চল্লিশ/g, 40],
  [/পঁয়ত্রিশ|পঁয়ত্রিশ/g, 35],
  [/পঁচিশ/g, 25],
  [/ত্রিশ/g, 30],
  [/কুড়ি|কুড়ি|বিশ/g, 20],
  [/পনেরো|পনের/g, 15],
  [/বারো|বার/g, 12],
  [/এগারো|এগার/g, 11],
  [/সতেরো/g, 17],
  [/আঠারো/g, 18],
  [/ষোলো|ষোল/g, 16],
  [/চোদ্দ/g, 14],
  [/তেরো/g, 13],
  [/উনিশ/g, 19],
  [/ষাট/g, 60],
  [/দশ/g, 10],
  [/নয়|নয়/g, 9],
  [/আট/g, 8],
  [/সাত/g, 7],
  [/ছয়|ছয়|ছ/g, 6],
  [/পাঁচ/g, 5],
  [/চার/g, 4],
  [/তিন/g, 3],
  [/দুই|দু/g, 2],
  [/এক/g, 1],
  // Hindi word numbers (longest first!)
  [/पैंतालीस/g, 45],
  [/पचास/g, 50],
  [/चालीस/g, 40],
  [/पैंतीस/g, 35],
  [/पच्चीस/g, 25],
  [/तीस/g, 30],
  [/बीस/g, 20],
  [/पंद्रह|पन्द्रह/g, 15],
  [/बारह/g, 12],
  [/ग्यारह/g, 11],
  [/साठ/g, 60],
  [/दस/g, 10],
  [/नौ/g, 9],
  [/आठ/g, 8],
  [/सात/g, 7],
  [/छह|छः/g, 6],
  [/पाँच|पांच/g, 5],
  [/चार/g, 4],
  [/तीन/g, 3],
  [/दो/g, 2],
  [/एक/g, 1],
];

const BENGALI_HOUR_WORDS: Array<[RegExp, number]> = [
  [/বারো(?:টা|টার|টায়|টায়|টে)?/, 12],
  [/এগারো(?:টা|টার|টায়|টায়|টে)?/, 11],
  [/দশ(?:টা|টার|টায়|টায়|টে)?/, 10],
  [/নয়(?:টা|টার|টায়|টায়)?|ন(?:টা|টার|টায়|টায়)/, 9],
  [/আট(?:টা|টার|টায়|টায়)?/, 8],
  [/সাত(?:টা|টার|টায়|টায়)?/, 7],
  [/ছয়(?:টা|টার|টায়|টায়)?|ছ(?:টা|টার|টায়|টায়)/, 6],
  [/পাঁচ(?:টা|টার|টায়|টায়)?/, 5],
  [/চার(?:টে|টা|টার|টায়|টায়)?/, 4],
  [/তিন(?:টে|টা|টার|টায়|টায়)?/, 3],
  [/দু(?:টো|টোর|ই|টা|টার|টায়|টায়)/, 2],
  [/এক(?:টা|টার|টায়|টায়)?/, 1],
];

// Normalize ONLY quantities immediately attached to a duration unit (minute/hour/day/week)
function replaceDurationNumberWords(text: string): string {
  let out = normalizeIndicDigits(text);
  // Half/quarter/one-and-a-half hour specials
  out = out.replace(/(?:আধা|অর্ধেক)\s*(?:ঘণ্টা|ঘন্টা)/g, '30 মিনিট');
  out = out.replace(/(?:দেড়|দেড়)\s*(?:ঘণ্টা|ঘন্টা)/g, '90 মিনিট');
  out = out.replace(/পৌনে\s+এক\s*(?:ঘণ্টা|ঘন্টা)/g, '45 মিনিট');
  out = out.replace(/(?:আধ|आधे|आधा)\s*(?:घंटे|घंटा|घण्टे)/g, '30 मिनट');
  out = out.replace(/(?:डेढ़|डेढ़)\s*(?:घंटे|घंटा)/g, '90 मिनट');
  out = out.replace(/\bhalf\s+an?\s+hour\b/gi, '30 minutes');
  out = out.replace(/\bquarter\s+(?:of\s+an?\s+)?hour\b/gi, '15 minutes');
  out = out.replace(/\bone\s+and\s+a\s+half\s+hours?\b/gi, '90 minutes');
  out = out.replace(/\b(?:an|one)\s+(hour|hr)\b/gi, '1 $1');
  out = out.replace(/\b(?:a|one)\s+(minute|min)\b/gi, '1 $1');
  out = out.replace(/\b(?:a|one)\s+(day)\b/gi, '1 $1');

  // Replace word immediately before duration unit (safe: never touches "একটা অ্যালার্ম"!)
  for (const [rx, num] of RELATIVE_NUMBER_WORDS) {
    const unitPattern = new RegExp(
      `(?:^|\\s)(${rx.source})\\s*(মিনিট|মিনিটে|ঘণ্টা|ঘন্টা|দিন|সপ্তাহ|মাস|মাসে|বছর|বছরে|मिनट|घंटे|घंटा|दिन|सप्ताह|महीना|महीने|महीनों|साल|वर्ष|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)(?=\\s|$|[.,!?;।])`,
      'gi'
    );
    out = out.replace(unitPattern, (full, _w, unit) => {
      const lead = full.startsWith(' ') ? ' ' : '';
      return `${lead}${num} ${unit}`;
    });
  }
  return out;
}

function replaceBengaliHourWords(text: string): string {
  let out = text;
  out = out.replace(/সাড়ে\s+(এক|দু|দুটো|তিন|চার|পাঁচ|ছয়|ছ|সাত|আট|নয়|ন|দশ|এগারো|বারো)(?:টা|টে|টার|টায়|টায়)?/g, (_, w) => {
    for (const [rx, num] of BENGALI_HOUR_WORDS) {
      if (new RegExp(rx.source).test(w)) return `${num}:30`;
    }
    return _;
  });

  // CRITICAL: Do NOT treat "একটা অ্যালার্ম / একটা কাজ / একটা রিমাইন্ডার / একটা নোট / একটা মেসেজ" as 1:00 AM!
  out = out.replace(
    /(?:^|\s)(বারো|এগারো|দশ|নয়|ন|আট|সাত|ছয়|ছ|পাঁচ|চার|তিন|দু|দুটো|এক)(?:টা|টে|টার|টায়|টায়)(?=\s|$|[.,!?;।])(\s*(?:অ্যালার্ম|এলার্ম|রিমাইন্ডার|কাজ|টাস্ক|নোট|মেসেজ|ওষুধ|কল|ফোন|মিটিং|গ্লাস|কাপ))?/g,
    (m, word, nounAfter) => {
      if (word === 'এক' && nounAfter) {
        return m; // "একটা অ্যালার্ম" means "an alarm", NOT 1 o'clock!
      }
      const lead = m.startsWith(' ') ? ' ' : '';
      const suffix = nounAfter || '';
      for (const [rx, num] of BENGALI_HOUR_WORDS) {
        if (new RegExp(rx.source).test(word)) return `${lead}${num}টা${suffix}`;
      }
      return m;
    }
  );
  return out;
}

function replaceIndicAmountWords(text: string): string {
  let out = text;
  const amtWords: Array<[RegExp, string]> = [
    [/(?:^|\s)(একশো|একশ)(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 100'],
    [/(?:^|\s)পঞ্চাশ(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 50'],
    [/(?:^|\s)পঁচিশ(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 25'],
    [/(?:^|\s)(?:বিশ|কুড়ি)(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 20'],
    [/(?:^|\s)দশ(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 10'],
    [/(?:^|\s)পাঁচশো(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 500'],
    [/(?:^|\s)হাজার(?=\s*(?:টাকা|taka|$|[.,!?;।]))/gi, ' 1000'],
    [/(?:^|\s)सौ(?=\s*(?:रुपये|रुपए|rupees|$))/gi, ' 100'],
    [/(?:^|\s)पचास(?=\s*(?:रुपये|रुपए|rupees|$))/gi, ' 50'],
  ];
  for (const [rx, val] of amtWords) out = out.replace(rx, val);
  return out.trim();
}

function inferCategory(text: string): DetectedReminderCategory {
  if (/(টাকা|বিল|ভাড়া|পেমেন্ট|রিচার্জ|EMI|বিদ্যুৎ|গ্যাস|बिजली|बिल|किराया|रुपये|bill|pay|rent|electricity|recharge|installment|emi)/i.test(text))
    return 'PAYMENT';
  if (/(ধার|পাওনা|শোধ|उधार|कर्ज|lend|borrow|repay|owe|debt)/i.test(text)) return 'DEBT';
  if (/(মুড়ি|মুড়ি|ভাত|রুটি|চা|কফি|খাব|খাবার|খাওয়া|ডিনার|লাঞ্চ|ব্রেকফাস্ট|জল|পানি|ওষুধ|खाना|नाश्ता|पानी|दवा|दवाई|medicine|eat|breakfast|lunch|dinner|water|snack)/i.test(text))
    return 'FOOD';
  if (/(অ্যালার্ম|এলার্ম|ঘুম|শোব|শোয়া|উঠব|স্নান|ব্যায়াম|যোগা|अलार्म|सोना|उठना|योग|alarm|sleep|wake|workout|gym|meditate|routine)/i.test(text))
    return 'ROUTINE';
  if (/(যাব|যাওয়া|মিটিং|ডাক্তার|অনুষ্ঠান|জন্মদিন|বিয়ে|मीटिंग|डॉक्टर|यात्रा|meeting|appointment|doctor|call|event|airport|flight)/i.test(text))
    return 'EVENT';
  return 'GENERAL';
}

function inferPriority(text: string): 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' {
  if (/(জরুরি|অবশ্যই|এক্ষুনি|খুব দরকার|जरूरी|तुरंत|urgent|asap|critical|immediately)/i.test(text)) return 'URGENT';
  if (/(বিল|পেমেন্ট|ওষুধ|ডাক্তার|অ্যালার্ম|अलार्म|दवाई|बिल|alarm|bill|medicine|doctor|deadline|important)/i.test(text)) return 'HIGH';
  return 'MEDIUM';
}

export function resolveDateTimeFromText(originalText: string, timezone: string): DateTime | null {
  // 1. FIRST handle ALL relative durations from exact current wall clock (digits OR words!)
  const relText = replaceDurationNumberWords(originalText);
  const zone = safeTimezone(timezone);
  const nowLocal = DateTime.now().setZone(zone);

  // Check Bengali relative durations ("1 মিনিট পর", "10 মিনিট পরে", "1 মাস পর", "2 ঘণ্টা পর", "1 বছর পর")
  const inBnMatch = relText.match(
    /(\d+)\s*(মিনিট|মিনিটে|ঘণ্টা|ঘন্টা|দিন|সপ্তাহ|মাস|মাসে|বছর|বছরে)(?:\s*(?:পর|পরে|বাদে|মধ্যে))?/
  );
  // Check Hindi relative durations ("1 मिनट बाद", "1 महीने बाद", "2 घंटे बाद", "1 साल बाद")
  const inHiMatch = relText.match(
    /(\d+)\s*(मिनट|घंटे|घंटा|दिन|सप्ताह|महीना|महीने|महीनों|साल|वर्ष)(?:\s*(?:बाद|में|के\s*बाद))?/
  );
  // Check English relative durations: "in 5 min", "in 1 month", "1 month later", "after 5 min"
  const inEnMatch =
    relText.match(/\b(?:in|after|within)\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years)\b/i) ||
    relText.match(/\b(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years)\s*(?:later|from\s+now|after|hence)\b/i) ||
    relText.match(/\b(?:alarm|remind(?:er)?)\s+(?:for|at|after)?\s*(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years)\b/i);

  // Snap all relative alarms cleanly to exact minute mark (:00 seconds, 000 ms)
  // e.g. at 1:25:24, "1 minute" rings right when the clock hits 1:26:00 (not 1:26:24).
  const snapMinute = (dt: DateTime) => dt.set({ second: 0, millisecond: 0 });

  if (inBnMatch) {
    const qty = Math.max(1, parseInt(inBnMatch[1], 10));
    const u = inBnMatch[2];
    if (u.startsWith('মিনিট')) return snapMinute(nowLocal.plus({ minutes: qty }));
    if (u.startsWith('ঘ')) return snapMinute(nowLocal.plus({ hours: qty }));
    if (u.startsWith('দিন')) return snapMinute(nowLocal.plus({ days: qty }));
    if (u.startsWith('সপ্তাহ')) return snapMinute(nowLocal.plus({ weeks: qty }));
    if (u.startsWith('মাস')) return snapMinute(nowLocal.plus({ months: qty }));
    if (u.startsWith('বছর')) return snapMinute(nowLocal.plus({ years: qty }));
  }
  if (inHiMatch) {
    const qty = Math.max(1, parseInt(inHiMatch[1], 10));
    const u = inHiMatch[2];
    if (u.startsWith('मिनट')) return snapMinute(nowLocal.plus({ minutes: qty }));
    if (u.startsWith('घं')) return snapMinute(nowLocal.plus({ hours: qty }));
    if (u.startsWith('दिन')) return snapMinute(nowLocal.plus({ days: qty }));
    if (u.startsWith('सप्ताह')) return snapMinute(nowLocal.plus({ weeks: qty }));
    if (u.startsWith('महीन')) return snapMinute(nowLocal.plus({ months: qty }));
    if (u.startsWith('साल') || u.startsWith('वर्ष')) return snapMinute(nowLocal.plus({ years: qty }));
  }
  if (inEnMatch) {
    const qty = Math.max(1, parseInt(inEnMatch[1], 10));
    const unit = inEnMatch[2].toLowerCase();
    if (unit.startsWith('min')) return snapMinute(nowLocal.plus({ minutes: qty }));
    if (unit.startsWith('h')) return snapMinute(nowLocal.plus({ hours: qty }));
    if (unit.startsWith('d')) return snapMinute(nowLocal.plus({ days: qty }));
    if (unit.startsWith('w')) return snapMinute(nowLocal.plus({ weeks: qty }));
    if (unit.startsWith('mo')) return snapMinute(nowLocal.plus({ months: qty }));
    if (unit.startsWith('y')) return snapMinute(nowLocal.plus({ years: qty }));
  }

  // 2. Absolute clock times ("সকাল ৬টা", "6:30 PM", "রাত ১১টা", "tomorrow 8 AM")
  let text = normalizeIndicDigits(originalText);
  text = replaceBengaliHourWords(text);

  // Strip standalone "একটা / one" classifier before alarm nouns so absolute time regex never treats it as 1:00 AM
  const strippedForClock = text.replace(
    /একটা\s+(?=অ্যালার্ম|এলার্ম|রিমাইন্ডার|কাজ|টাস্ক|নোট|মেসেজ|ওষুধ|কল|ফোন)/g,
    ''
  );

  let baseDay = nowLocal.startOf('day');
  if (/(আগামীকাল|কালকে|কাল(?=\s)|कल|tomorrow)/i.test(strippedForClock)) baseDay = nowLocal.plus({ days: 1 }).startOf('day');
  else if (/(পরশু|परसों|day after tomorrow)/i.test(strippedForClock)) baseDay = nowLocal.plus({ days: 2 }).startOf('day');

  let hasPeriodHint = false;
  let periodBias: 'AM' | 'AFTERNOON' | 'EVENING' | 'NIGHT' | null = null;
  if (/(সকাল|ভোর|सुबह|morning)/i.test(strippedForClock)) {
    periodBias = 'AM';
    hasPeriodHint = true;
  } else if (/(দুপুর|বিকাল|বিকেল|दोपहर|afternoon)/i.test(strippedForClock)) {
    periodBias = 'AFTERNOON';
    hasPeriodHint = true;
  } else if (/(সন্ধ্যা|সন্ধে|शाम|evening)/i.test(strippedForClock)) {
    periodBias = 'EVENING';
    hasPeriodHint = true;
  } else if (/(রাত|রাত্রি|रात|night)/i.test(strippedForClock)) {
    periodBias = 'NIGHT';
    hasPeriodHint = true;
  }

  // Match explicit clock indicators FIRST ("6:30", "6 am", "6টা", "6 बजे") — never bare unrelated numbers!
  const timeMatch =
    strippedForClock.match(/\b(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm)?\b/i) ||
    strippedForClock.match(/\b(\d{1,2})\s*(am|pm)\b/i) ||
    strippedForClock.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/i) ||
    strippedForClock.match(/(\d{1,2})(?::(\d{2}))?\s*(?:টা|টার|টায়|টায়|টে|বাজে|ঘণ্টা|बजे)/);

  if (!timeMatch) return null;

  let hour = parseInt(timeMatch[1], 10);
  let minute = 0;
  let ampm: string | undefined;

  if (timeMatch[0].includes(':')) {
    minute = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    ampm = timeMatch[3]?.toLowerCase();
  } else if (timeMatch[2] && /^(am|pm)$/i.test(timeMatch[2])) {
    ampm = timeMatch[2].toLowerCase();
  } else if (timeMatch[2] && /^\d+$/.test(timeMatch[2])) {
    minute = parseInt(timeMatch[2], 10);
  }

  if (ampm === 'pm' && hour < 12) hour += 12;
  else if (ampm === 'am' && hour === 12) hour = 0;
  else if (!ampm && hasPeriodHint) {
    if (periodBias === 'AM' && hour === 12) hour = 0;
    else if ((periodBias === 'AFTERNOON' || periodBias === 'EVENING' || periodBias === 'NIGHT') && hour < 12) {
      if (!(periodBias === 'NIGHT' && hour >= 1 && hour <= 4)) hour += 12;
    }
  } else if (!ampm && !hasPeriodHint && hour >= 1 && hour <= 12) {
    const candidateAm = baseDay.set({ hour: hour === 12 ? 0 : hour, minute, second: 0, millisecond: 0 });
    const candidatePm = baseDay.set({ hour: hour < 12 ? hour + 12 : 12, minute, second: 0, millisecond: 0 });
    if (candidateAm > nowLocal) return candidateAm;
    if (candidatePm > nowLocal) return candidatePm;
    return candidateAm.plus({ days: 1 });
  }

  if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
    let targetLocal = baseDay.set({ hour, minute, second: 0, millisecond: 0 });
    if (targetLocal <= nowLocal) {
      targetLocal = targetLocal.plus({ days: 1 });
    }
    return targetLocal;
  }

  return null;
}

export function parseNaturalAlarmAction(rawText: string): ParsedAlarmControlIntent | null {
  const text = normalizeIndicDigits(rawText.trim());
  const isAlarmTarget = /(অ্যালার্ম|এলার্ম|রিমাইন্ডার|अलार्म|रिमाइंडर|\balarm\b|\breminder\b)/i.test(text);
  if (!isAlarmTarget) return null;

  const isSnooze = /(স্নুজ|পিছিয়ে|পড়ে বাজাও|स्नूज़|snooze)/i.test(text);
  if (isSnooze) {
    const minsMatch = text.match(/(\d{1,3})\s*(?:মিনিট|मिनट|min|mins|minutes)?/i);
    const mins = minsMatch ? Math.max(1, Math.min(240, parseInt(minsMatch[1], 10))) : 10;
    return { action: 'snooze', snoozeMinutes: mins };
  }

  const isStop = /(বন্ধ করো|বন্ধ কর|থামাও|শেষ|সম্পন্ন|बंद करो|रोको|stop|dismiss|complete|done)/i.test(text);
  if (isStop) {
    return { action: 'complete' };
  }

  return null;
}

export function parseNaturalTaskIntent(rawText: string, timezone: string): ParsedTaskCommandIntent | null {
  const text = rawText.trim();
  const explicit =
    text.match(/^(?:নতুন\s+)?(?:কাজ|টাস্ক)\s*(?:যোগ\s*করো|লিখো|করতে\s*হবে)?[:\-\s]+(.+)$/i) ||
    text.match(/^(?:नया\s+)?(?:कार्य|टास्क)\s*(?:जोड़ो|लगाओ)?[:\-\s]+(.+)$/i) ||
    text.match(/^(?:add\s+)?(?:task|todo)\s*[:\-\s]+(.+)$/i);
  if (!explicit?.[1]) return null;

  const body = explicit[1].trim();
  const dt = resolveDateTimeFromText(body, timezone);
  return {
    title: body.slice(0, 190),
    priority: inferPriority(body),
    dueAtUtc: dt ? dt.toUTC().toISO() ?? undefined : undefined,
    originalText: text,
  };
}

export function parseNaturalWhatsAppOrCall(rawText: string): ParsedCommunicationIntent | null {
  const originalText = rawText.trim();
  const isWhatsApp = /(হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|व्हाट्सएप|व्हाट्सऐप|whatsapp|wa\s+message)/i.test(originalText);
  const isCall = /(কল করো|কল কর|ফোন করো|ফোন কর|कॉल करो|फ़ोन करो|\bcall\b|\bdial\b)/i.test(originalText);
  const isSms = /(এসএমএস|টেক্সট করো|मैसेज करो|\bsms\b)/i.test(originalText);

  if (!isWhatsApp && !isCall && !isSms) return null;
  const channel: ParsedCommunicationIntent['channel'] = isWhatsApp ? 'WHATSAPP' : isSms ? 'SMS' : 'CALL';

  const cleanPerson = (raw: string) =>
    raw
      .replace(/^(?:আমার|একজন|বন্ধু|দাদা|দিদি|ভাই|मेरा|मेरे)\s+/g, '')
      .replace(/(?:ের|র|কে|ে|য়ের|য়ের|को|से)$/g, '')
      .trim();

  let contactQuery = '';
  let messageBody = '';

  const p1 = originalText.match(
    /(?:আমার\s+)?([^\s,।]+?)(?:ের|র)\s+(?:নাম্বার|নম্বর|ফোন\s*নম্বর|কন্ট্যাক্ট)\s+সেভ\s+আছে[,।]?\s*(?:সেই\s+নাম্বা?রে\s+(?:একটা\s+)?)?(?:মেসেজ\s*(?:করে\s*দাও|পাঠাও|করো)?\s*(?:যে\s+)?)?(.*)$/i
  );
  const p2 = originalText.match(
    /(?:^|\s)([^\s,।-]+?)(?:-কে|কে)\s+(?:হোয়াটসঅ্যাপে?|হোয়াটসঅ্যাপে?|whatsapp(?:\s*এ)?|মেসেজ|কল|ফোন|এসএমএস)\s*(?:করে\s*দাও|করো|করুন|দাও|পাঠাও)?\s*(?:যে\s+|[:\-]\s*)?(.*)$/i
  );
  const pHi = originalText.match(
    /(?:^|\s)([^\s,।-]+?)\s+को\s+(?:व्हाट्सएप|व्हाट्सऐप|whatsapp|कॉल|मैसेज|फोन)\s*(?:करो|कर\s*दो|भेजो)?\s*(?:कि\s+|[:\-]\s*)?(.*)$/i
  );
  const p3 = originalText.match(
    /\b(?:whatsapp|message|msg|text|sms|call)\s+([A-Za-z\u0980-\u09FF\u0900-\u097F][A-Za-z0-9\u0980-\u09FF\u0900-\u097F\s]{1,35}?)(?:\s+(?:on\s+whatsapp|via\s+whatsapp))?(?:\s+(?:saying|that|msg|message|with|:)\s+(.*)|$)/i
  );

  if (p1?.[1]) {
    contactQuery = cleanPerson(p1[1]);
    messageBody = (p1[2] || '').trim();
  } else if (p2?.[1]) {
    contactQuery = cleanPerson(p2[1]);
    messageBody = (p2[2] || '').trim();
  } else if (pHi?.[1]) {
    contactQuery = cleanPerson(pHi[1]);
    messageBody = (pHi[2] || '').trim();
  } else if (p3?.[1]) {
    contactQuery = cleanPerson(p3[1]);
    messageBody = (p3[2] || '').trim();
  }

  if (!contactQuery) return null;

  messageBody = messageBody
    .replace(/^(?:যে|বলো|লিখো|লিখে\s*পাঠাও|একটা\s*মেসেজ\s*করে\s*দাও|সেটাও\s*করে\s*দাও|कि|saying|that)\s*/i, '')
    .trim();

  if (!messageBody && channel !== 'CALL') {
    const lang = detectMessageLanguage(originalText);
    messageBody =
      lang === 'en'
        ? `Hi ${contactQuery}, reaching out via Digidoost.`
        : lang === 'hi'
        ? `नमस्ते ${contactQuery}, दिगीदोस्त से संपर्क कर रहा हूँ।`
        : `নমস্কার ${contactQuery}, দিগিদোস্তের মাধ্যমে যোগাযোগ করছি।`;
  }

  return { channel, contactQuery, messageBody, originalText };
}

export function parseNaturalDebtObligation(rawText: string): ParsedDebtIntent | null {
  const originalText = rawText.trim();
  const normalized = replaceIndicAmountWords(normalizeIndicDigits(originalText));

  const amtMatch =
    normalized.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ||
    normalized.match(/(\d+(?:\.\d{1,2})?)\s*(?:টাকা|টাকার|রুপি|रुपये|रुपए|taka|rs\.?|rupees|inr)(?=\s|$|[.,!?;।])/i) ||
    normalized.match(/\b(?:lent|owe|borrowed)\s+(\d+(?:\.\d{1,2})?)\b/i);
  if (!amtMatch) return null;

  const amount = parseFloat(amtMatch[1]);
  if (Number.isNaN(amount) || amount <= 0) return null;

  const toPayBn = originalText.match(/([^\s,।]+?)(?:কে|ের কাছে)\s+.*?(?:দিতে হবে|দেবো|দেব|শোধ করতে হবে|পাবে|ধার)/);
  const borrowedBn = originalText.match(/([^\s,।]+?)(?:ের|র)\s+কাছ\s+থেকে\s+.*?(?:ধার|নিয়েছি|নিয়েছি)/);
  const borrowedHi = originalText.match(/([^\s,।]+?)\s+को\s+.*?(?:देने\s+हैं|दूंगा|दूंगी|लौटाने)/);
  const borrowedEn = originalText.match(/\b(?:owe|borrowed\s+.*?\s+from|pay\s+back)\s+([A-Za-z\u0980-\u09FF\u0900-\u097F]+)/i);

  if (toPayBn?.[1] || borrowedBn?.[1] || borrowedHi?.[1] || borrowedEn?.[1]) {
    const person = (toPayBn?.[1] || borrowedBn?.[1] || borrowedHi?.[1] || borrowedEn?.[1] || 'Contact').trim();
    return { direction: 'BORROWED', amount, personName: person, title: originalText.slice(0, 190), originalText };
  }

  const lentBn = originalText.match(/([^\s,।]+?)(?:কে)\s+.*?(?:ধার দিলাম|ধার দিয়েছি|ধার দিয়েছি)/);
  const receivableBn = originalText.match(/([^\s,।]+?)(?:ের|র)\s+(?:থেকে|কাছ থেকে)\s+.*?(?:পাব|পাওনা)/);
  const lentHi = originalText.match(/([^\s,।]+?)\s+(?:से|को)\s+.*?(?:उधार\s+दिए|लेने\s+हैं)/);
  const lentEn = originalText.match(/\b(?:lent\s+.*?\s+to)\s+([A-Za-z\u0980-\u09FF\u0900-\u097F]+)/i);

  if (lentBn?.[1] || receivableBn?.[1] || lentHi?.[1] || lentEn?.[1]) {
    const person = (lentBn?.[1] || receivableBn?.[1] || lentHi?.[1] || lentEn?.[1] || 'Contact').trim();
    return { direction: 'LENT', amount, personName: person, title: originalText.slice(0, 190), originalText };
  }

  return null;
}

export function parseNaturalTravelPlan(rawText: string, timezone: string): ParsedTravelEventIntent | null {
  const originalText = rawText.trim();
  const isTravel =
    /(?:যাব|যাওয়া|যেতে হবে|ভিজিট|ডাক্তারের কাছে|অফিস|বাজারে|স্টেশনে|এয়ারপোর্ট)/i.test(originalText) ||
    /(?:जाना\s+है|जाऊंगा|जाऊंगी|यात्रा|एयरपोर्ट)/i.test(originalText) ||
    /\b(?:going to|visit|travel to|head to|go to)\b/i.test(originalText);
  if (!isTravel) return null;

  const targetLocal = resolveDateTimeFromText(originalText, timezone);
  if (!targetLocal) return null;

  let location = 'নির্ধারিত স্থান';
  const bnLoc = originalText.match(/(?:সময়|সময়ে|টায়|টায়|টা)\s+([^\s,।]+(?:\s+[^\s,।]+)?)\s+(?:যাব|যেতে হবে)/);
  const bnLocSimple = originalText.match(/([^\s,।]+?)(?:ে|য়|তে)?\s+(?:যাব|যেতে হবে)/);
  const hiLoc = originalText.match(/(?:बजे|को)\s+([^\s,।]+(?:\s+[^\s,।]+)?)\s+(?:जाना\s+है|जाऊंगा|जाऊंगी)/);
  const enLoc = originalText.match(/\b(?:going to|go to|visit|travel to)\s+([A-Za-z0-9\s,]+?)(?:\s+at\s+|\s+on\s+|\s+tomorrow\b|$)/i);

  if (bnLoc?.[1]) location = bnLoc[1].trim();
  else if (hiLoc?.[1]) location = hiLoc[1].trim();
  else if (enLoc?.[1]) location = enLoc[1].trim();
  else if (bnLocSimple?.[1]) location = bnLocSimple[1].trim();
  else if (detectMessageLanguage(originalText) === 'en') location = 'Scheduled Destination';

  const endsLocal = targetLocal.plus({ hours: 1 });
  const reminderLocal = targetLocal.minus({ minutes: 30 });

  return {
    title: originalText.slice(0, 190),
    location: location.slice(0, 120),
    startsAtUtc: targetLocal.toUTC().toISO() ?? new Date().toISOString(),
    endsAtUtc: endsLocal.toUTC().toISO() ?? new Date(Date.now() + 3600000).toISOString(),
    reminderAtUtc:
      reminderLocal > DateTime.now()
        ? reminderLocal.toUTC().toISO() ?? targetLocal.toUTC().toISO()!
        : targetLocal.toUTC().toISO()!,
    humanScheduleDesc: targetLocal.setLocale('en-IN').toFormat('ccc, dd LLL • hh:mm a (ZZZZ)'),
    originalText,
  };
}

export function parseNaturalFinance(rawText: string): ParsedFinanceNoteIntent | null {
  const originalText = rawText.trim();
  if (parseNaturalDebtObligation(originalText)) return null;

  const normalized = replaceIndicAmountWords(normalizeIndicDigits(originalText));
  const amtMatch =
    normalized.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i) ||
    normalized.match(/(\d+(?:\.\d{1,2})?)\s*(?:টাকা|টাকার|রুপি|रुपये|रुपए|taka|rs\.?|rupees|inr)(?=\s|$|[.,!?;।])/i) ||
    normalized.match(/\b(?:spent|paid|received|got|earned)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\b/i);
  if (!amtMatch) return null;

  const amount = parseFloat(amtMatch[1]);
  if (Number.isNaN(amount) || amount <= 0) return null;

  const isExpense =
    /(?:খরচ|দিয়েছি|দিয়েছি|দিলাম|লাগল|লেগেছে|কিনতে|কিনেছি|কেটেছে|বিল দিয়েছি|গিয়েছে)/i.test(normalized) ||
    /(?:खर्च|दिए|खरीद|बिल\s+भरा|लगे)/i.test(normalized) ||
    /\b(?:spent|paid|expense|bought|cost|khoroch|diyechi|dilam|kena)\b/i.test(normalized);

  const isIncome =
    /(?:পেয়েছি|পেয়েছি|পেলাম|এসেছে|ঢুকেছে|পাওয়া|আয়|স্যালারি|বেতন)/i.test(normalized) ||
    /(?:मिले|मिला|आए|तनख्वाह|सैलरी)/i.test(normalized) ||
    /\b(?:received|got|earned|income|salary|credited|peyechi|pelam)\b/i.test(normalized);

  if (!isExpense && !isIncome) return null;
  const direction: 'INCOME' | 'EXPENSE' = isIncome && !isExpense ? 'INCOME' : 'EXPENSE';

  let personName: string | undefined;
  const bnPerson = originalText.match(/([^\s,।]+?)(?:ের|র)\s+কাছ\s+থেকে/);
  const hiPerson = originalText.match(/([^\s,।]+?)\s+से/);
  const enPerson = originalText.match(/\bfrom\s+([A-Za-z\u0980-\u09FF\u0900-\u097F]+(?:\s+[A-Za-z\u0980-\u09FF\u0900-\u097F]+)?)/i);
  if (bnPerson?.[1]) personName = bnPerson[1].trim();
  else if (hiPerson?.[1]) personName = hiPerson[1].trim();
  else if (enPerson?.[1]) personName = enPerson[1].trim();

  let paymentMode: ParsedFinanceNoteIntent['paymentMode'] = 'CASH';
  if (/\b(upi|gpay|phonepe|paytm|bhim)\b/i.test(normalized) || /(ইউপিআই|ফোনপে|জিপে|यूपीआई)/.test(normalized)) paymentMode = 'UPI';
  else if (/\b(bank|neft|imps|rtgs)\b/i.test(normalized) || /(ব্যাংক|অ্যাকাউন্ট|बैंक)/.test(normalized)) paymentMode = 'BANK';
  else if (/\b(card|debit|credit)\b/i.test(normalized) || /(কার্ড|कार्ड)/.test(normalized)) paymentMode = 'CARD';

  let categoryName = direction === 'INCOME' ? 'Gift & Refund' : 'Miscellaneous';
  if (direction === 'INCOME' && /(স্যালারি|বেতন|सैलरी|salary)/i.test(normalized)) categoryName = 'Salary';
  else if (/(চাল|ডাল|মুদি|বাজার|খাবার|সবজি|মাছ|মাংস|চা|মুড়ি|মুড়ি|चावल|सब्जी|राशन|खाना|grocery|groceries|rice|food|lunch|dinner|breakfast)/i.test(normalized))
    categoryName = 'Food & Grocery';
  else if (/(অটো|বাস|ট্রেন|মেট্রো|টোটো|ক্যাব|পেট্রোল|ভাড়া|ভাড়া|ऑटो|बस|मेट्रो|auto|bus|train|metro|cab|uber|ola|travel)/i.test(normalized))
    categoryName = 'Travel & Commute';
  else if (/(ওষুধ|ডাক্তার|মেডিকেল|दवाई|डॉक्टर|medicine|doctor|pharmacy)/i.test(normalized)) categoryName = 'Healthcare & Pharmacy';
  else if (/(বিল|ইলেকট্রিক|রিচার্জ|ইন্টারনেট|ওয়াইফাই|बिल|रिचार्ज|wifi|electricity|bill|recharge)/i.test(normalized)) categoryName = 'Bills & Recharge';
  else if (/(জামা|কাপড়|শপিং|कपड़े|शॉपिंग|shopping|amazon|flipkart|myntra)/i.test(normalized)) categoryName = 'Shopping & Household';

  return {
    direction,
    amount,
    title: originalText.slice(0, 190),
    originalText,
    categoryName,
    paymentMode,
    personName,
  };
}

/**
 * Extracts the exact message spoken AFTER the trigger word "রিমাইন্ডার" / "reminder" / "रिमाइंडर"
 * so Digidoost speaks and saves ONLY the clean message when the alarm rings!
 *
 * Examples:
 * - "এক মিনিট পর অ্যালার্ম দাও, রিমাইন্ডার ওষুধ খেতে হবে" -> { timePart: "এক মিনিট পর অ্যালার্ম দাও", spokenMessage: "ওষুধ খেতে হবে", explicit: true }
 * - "এক মাস পর অ্যালার্ম দিয়ে দাও, রিমাইন্ডার - বিদ্যুৎ বিল জমা" -> { timePart: "এক মাস পর অ্যালার্ম দিয়ে দাও", spokenMessage: "বিদ্যুৎ বিল জমা", explicit: true }
 * - "1 minute alarm reminder drink water" -> { timePart: "1 minute alarm", spokenMessage: "drink water", explicit: true }
 */
export function extractReminderSpokenMessage(originalText: string): {
  timePart: string;
  spokenMessage: string;
  explicit: boolean;
} {
  const triggerRx =
    /(?:[,;।\-—:\s]+|^)(রিমাইন্ডার|রিমেইন্ডার|রিমান্ডার|রিমাইন্ড|মনে\s*করি(?:য়ে|য়ে)\s*(?:দিও|দেবে|দাও|দিন)?|মনে\s*করে\s*(?:দিও|দেবে|দাও|দিন)|মনে\s*রাখ(?:বে|বেন|বি)|স্মরণ\s*(?:করি(?:য়ে|য়ে)\s*(?:দিও|দেবে|দাও|দিন)?)?|रिमाइंडर|रिमाईंडर|याद\s*दिला(?:ना|ओ|दो|देना|इये|इए)?|याद\s*रख(?:ना|ो)|reminder|remind\s+me(?:\s+(?:to|that|about))?)(?:[,;।\-—:\s]+(?:যে|বলবে|বলো|লিখো|कि|saying|that|to|about)?[,;।\-—:\s]*|[,;।\-—:\s]+)/i;

  const match = triggerRx.exec(originalText);
  if (!match) {
    return {
      timePart: originalText,
      spokenMessage: originalText.slice(0, 190),
      explicit: false,
    };
  }

  const before = originalText.slice(0, match.index).replace(/[,;।\-—:\s]+$/g, '').trim();
  const after = originalText
    .slice(match.index + match[0].length)
    .replace(/^[,;।\-—:\s]+/g, '')
    .replace(/[,;।\-—:\s]+$/g, '')
    .trim();

  // Handle "রিমাইন্ডার <message>" spoken right after the time/alarm phrase
  if (after && after.length >= 2) {
    // Strip trailing filler like "এটা বলে দিও" / "বলবে" / "অ্যালার্মে বলবে" only if at very end
    const cleanedAfter = after
      .replace(/\s*(?:এটা\s+অ্যালার্মে\s+বলবে|অ্যালার্মে\s+বলবে|এটা\s+বলবে|বলে\s+দিও|বলে\s+দেবে|বোলো|বলুন|बोल\s+देना|बोलना)$/i, '')
      .trim();
    return {
      timePart: before || originalText,
      spokenMessage: (cleanedAfter || after).slice(0, 190),
      explicit: true,
    };
  }

  return {
    timePart: originalText,
    spokenMessage: originalText.slice(0, 190),
    explicit: false,
  };
}

export function parseNaturalReminder(rawText: string, timezone: string): ParsedReminderIntent | null {
  const originalText = rawText.trim();
  const split = extractReminderSpokenMessage(originalText);

  if (
    !split.explicit &&
    (parseNaturalAlarmAction(originalText) ||
      parseNaturalWhatsAppOrCall(originalText) ||
      parseNaturalFinance(originalText) ||
      parseNaturalDebtObligation(originalText) ||
      parseNaturalTaskIntent(originalText, timezone))
  ) {
    return null;
  }

  const text = normalizeIndicDigits(originalText);

  const hasExplicitReminderTrigger =
    split.explicit ||
    /\b(remind|reminder|alarm|alert|notify|schedule)\b/i.test(text) ||
    /(রিমাইন্ড|মনে কর|মনে রাখ|অ্যালার্ম|এলার্ম|বলে দিও|ডেকে দিও|বাজাও)/i.test(text) ||
    /(अलार्म|रिमाइंडर|याद\s+दिला)/i.test(text);

  let recurrenceFrequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | undefined;
  if (/\b(every\s*day|daily|each\s*day)\b/i.test(text) || /(প্রতিদিন|রোজ|নিত্যদিন|रोज|हर\s*दिन)/.test(text))
    recurrenceFrequency = 'DAILY';
  else if (/\b(every\s*week|weekly)\b/i.test(text) || /(প্রতি\s*সপ্তাহ|সপ্তাহে|हर\s*सप्ताह)/.test(text))
    recurrenceFrequency = 'WEEKLY';
  else if (/\b(every\s*month|monthly)\b/i.test(text) || /(প্রতি\s*মাস|মাসে|हर\s*महीने)/.test(text))
    recurrenceFrequency = 'MONTHLY';
  else if (/\b(every\s*year|yearly|annual)\b/i.test(text) || /(প্রতি\s*বছর|हर\s*साल)/.test(text))
    recurrenceFrequency = 'YEARLY';

  // Resolve time from the BEFORE-"রিমাইন্ডার" part first so numbers inside the reminder note never confuse the alarm clock!
  let targetLocal =
    resolveDateTimeFromText(split.timePart, timezone) ||
    (split.explicit ? resolveDateTimeFromText(originalText, timezone) : null);

  if (!targetLocal && hasExplicitReminderTrigger) {
    targetLocal = DateTime.now().setZone(safeTimezone(timezone)).plus({ hours: 1 }).set({ second: 0, millisecond: 0 });
  }
  if (!targetLocal) return null;

  const finalTitle = (split.explicit ? split.spokenMessage : originalText).slice(0, 190);
  return {
    title: finalTitle,
    spokenMessage: split.spokenMessage.slice(0, 190),
    hasExplicitReminderMessage: split.explicit,
    originalText,
    scheduledAtUtc: targetLocal.toUTC().toISO() ?? new Date(Date.now() + 3600000).toISOString(),
    category: inferCategory(split.explicit ? split.spokenMessage : originalText),
    priority: inferPriority(originalText),
    recurrenceFrequency,
    humanScheduleDesc: targetLocal.setLocale('en-IN').toFormat('ccc, dd LLL • hh:mm a (ZZZZ)'),
  };
}
