import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { decryptSecret, hashPassword } from '../../utils/crypto';
import { formatDecimalFixed, toDecimal, toPrismaDecimal } from '../../utils/decimal';

export interface PlanFeaturesMap {
  familyCare: boolean;
  elderCare: boolean;
  childCare: boolean;
  zeroUiLink: boolean;
  healthVault: boolean;
  circleCrm: boolean;
  wellness: boolean;
  finance: boolean;
  receiptUpload: boolean;
  whatsappTemplates: boolean;
  aiVoiceQuickAdd: boolean;
  aiChat: boolean;
  offlineSync: boolean;
  referralEligible: boolean;
}

export const ALL_TRUE_FEATURES: PlanFeaturesMap = {
  familyCare: true,
  elderCare: true,
  childCare: true,
  zeroUiLink: true,
  healthVault: true,
  circleCrm: true,
  wellness: true,
  finance: true,
  receiptUpload: true,
  whatsappTemplates: true,
  aiVoiceQuickAdd: true,
  aiChat: true,
  offlineSync: true,
  referralEligible: true,
};

export interface NavItemConfig {
  id: string;
  to: string;
  group: 'companion' | 'family' | 'circle' | 'wellness' | 'money' | 'system';
  labelEn: string;
  labelBn: string;
  labelHi: string;
  visible: boolean;
  pinMobile: boolean;
  requiredFeature?: keyof PlanFeaturesMap | null;
  sortOrder: number;
}

export const DEFAULT_NAV_CONFIG: NavItemConfig[] = [
  { id: 'dashboard', to: '/dashboard', group: 'companion', labelEn: 'Today Command Center', labelBn: 'আমার দিন (হোম)', labelHi: 'मेरा दिन (होम)', visible: true, pinMobile: true, requiredFeature: null, sortOrder: 1 },
  { id: 'notes', to: '/notes', group: 'companion', labelEn: 'Notes & Alarms Book', labelBn: 'নোটস ও অ্যালার্ম খাতা', labelHi: 'नोट्स व अलार्म खाता', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 2 },
  { id: 'reminders', to: '/reminders', group: 'companion', labelEn: 'Alarms & Reminders', labelBn: 'অ্যালার্ম ও রিমাইন্ডার', labelHi: 'अलार्म और रिमाइंडर', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 3 },
  { id: 'calendar', to: '/calendar', group: 'companion', labelEn: 'Calendar', labelBn: 'ক্যালেন্ডার', labelHi: 'कैलेंडर', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 4 },
  { id: 'tasks', to: '/tasks', group: 'companion', labelEn: 'Tasks', labelBn: 'কাজের তালিকা', labelHi: 'कार्य सूची', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 5 },
  { id: 'family-care', to: '/family-care', group: 'family', labelEn: 'Family, Elder & Child Care', labelBn: 'ফ্যামিলি, মা-বাবা ও শিশু', labelHi: 'परिवार, बुजुर्ग व बच्चे', visible: true, pinMobile: true, requiredFeature: 'familyCare', sortOrder: 6 },
  { id: 'circle', to: '/circle', group: 'circle', labelEn: 'Circle (Personal CRM)', labelBn: 'সার্কেল ও সম্পর্ক CRM', labelHi: 'सर्कल व रिश्ते CRM', visible: true, pinMobile: true, requiredFeature: 'circleCrm', sortOrder: 7 },
  { id: 'mobile-hub', to: '/mobile-hub', group: 'circle', labelEn: 'Mobile & Phonebook', labelBn: 'মোবাইল ও ফোনবুক', labelHi: 'मोबाइल और फोनबुक', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 8 },
  { id: 'wellness', to: '/wellness', group: 'wellness', labelEn: 'Wellness & Stress Balance', labelBn: 'সুস্থতা, ঘুম ও স্ট্রেস', labelHi: 'स्वास्थ्य, नींद व तनाव', visible: true, pinMobile: true, requiredFeature: 'wellness', sortOrder: 9 },
  { id: 'medicines', to: '/medicines', group: 'wellness', labelEn: 'Medicines & Dose Alarms', labelBn: 'ওষুধের খাতা ও অ্যালার্ম', labelHi: 'दवाई और अलार्म खाता', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 10 },
  { id: 'routines', to: '/routines', group: 'wellness', labelEn: 'Daily Routines', labelBn: 'দৈনন্দিন রুটিন', labelHi: 'दैनिक रूटीन', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 11 },
  { id: 'finance', to: '/finance', group: 'money', labelEn: 'Personal Finance (₹)', labelBn: 'আয়-খরচ খাতা (₹)', labelHi: 'हिसाब-किताब (₹)', visible: true, pinMobile: false, requiredFeature: 'finance', sortOrder: 12 },
  { id: 'debts', to: '/debts', group: 'money', labelEn: 'Debts & Ledger', labelBn: 'দেনা-পাওনা', labelHi: 'लेन-देन खाता', visible: true, pinMobile: false, requiredFeature: 'finance', sortOrder: 13 },
  { id: 'settings', to: '/settings', group: 'system', labelEn: 'Settings & Security', labelBn: 'সেটিংস ও নিরাপত্তা', labelHi: 'सेटिंग्स व सुरक्षा', visible: true, pinMobile: false, requiredFeature: null, sortOrder: 14 },
  { id: 'chat', to: '/chat', group: 'system', labelEn: 'Assistant Chat (Optional)', labelBn: 'সহায়ক চ্যাট (ঐচ্ছিক)', labelHi: 'सहायक चैट (वैकल्पिक)', visible: true, pinMobile: false, requiredFeature: 'aiChat', sortOrder: 15 },
];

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

export const DEFAULT_DASHBOARD_PHRASES: DashboardPhraseItem[] = [
  {
    id: 'phrase-1',
    textEn: 'Small daily habits quietly build a calm, stress-free, and well-organized life.',
    textBn: 'প্রতিদিনের ছোট ছোট ভালো অভ্যাসই তৈরি করে শান্ত, গোছানো ও চাপমুক্ত জীবন।',
    textHi: 'हर दिन की छोटी अच्छी आदतें ही एक शांत और व्यवस्थित जीवन बनाती हैं।',
    author: 'Daily Companion',
    tag: 'Habits',
    isActive: true,
  },
  {
    id: 'phrase-2',
    textEn: 'Every rupee written down today brings peace of mind at the end of the month.',
    textBn: 'আজকের লেখা প্রতিটি টাকার হিসাব মাসের শেষে আপনাকে এনে দেবে মানসিক শান্তি।',
    textHi: 'आज लिखा गया हर रुपये का हिसाब महीने के अंत में सुकून देता है।',
    author: 'Smart Money Tip',
    tag: 'Finance',
    isActive: true,
  },
  {
    id: 'phrase-3',
    textEn: 'Caring for parents, medicines on time, and a quick call to loved ones matter most.',
    textBn: 'সময়মতো ওষুধ, মা-বাবার যত্ন আর প্রিয়জনদের একটু খোঁজ নেওয়াই জীবনের আসল সম্পদ।',
    textHi: 'समय पर दवाई, माता-पिता की देखभाल और अपनों की खोज-खबर ही सबसे बड़ा धन है।',
    author: 'Family Care',
    tag: 'Family',
    isActive: true,
  },
  {
    id: 'phrase-4',
    textEn: 'Do not keep everything in your head — write it once and let your alarms remember for you.',
    textBn: 'সবকিছু মাথায় ধরে রাখার দরকার নেই — একবার লিখে রাখুন, বাকিটা অ্যালার্ম মনে করিয়ে দেবে।',
    author: 'Productivity',
    tag: 'Focus',
    textHi: 'सब कुछ दिमाग में रखने की ज़रूरत नहीं — एक बार लिखें, बाकी अलार्म याद दिला देगा।',
    isActive: true,
  },
  {
    id: 'phrase-5',
    textEn: 'Rest is productive too: drink water, take a 10-minute walk, and sleep on time tonight.',
    textBn: 'বিশ্রামও কাজেরই অংশ — পর্যাপ্ত জল পান করুন, ১০ মিনিট হাঁটুন ও রাতে সময়মতো ঘুমান।',
    textHi: 'आराम भी ज़रूरी है — पानी पिएं, 10 मिनट टहलें और रात को समय पर सोएं।',
    author: 'Wellness Check',
    tag: 'Wellness',
    isActive: true,
  },
];

export const DEFAULT_FEATURE_HIGHLIGHTS: FeatureHighlightItem[] = [
  {
    id: 'hub-notes',
    titleEn: 'Notes & Alarms Book',
    titleBn: 'নোটস ও অ্যালার্ম খাতা',
    titleHi: 'नोट्स व अलार्म खाता',
    descEn: 'Write anything by hand and attach an alarm instantly.',
    descBn: 'হাতে যা ইচ্ছা লিখে রাখুন এবং সাথে সাথে অ্যালার্ম দিন।',
    descHi: 'कुछ भी लिखें और तुरंत अलार्म जोड़ें।',
    to: '/notes',
    badge: 'Core',
    isActive: true,
  },
  {
    id: 'hub-reminders',
    titleEn: 'Multi-Date Alarms',
    titleBn: 'মাল্টি-ডেট অ্যালার্ম',
    titleHi: 'मल्टी-डेट अलार्म',
    descEn: 'Advance + event day reminders for bills, birthdays & tasks.',
    descBn: 'জন্মদিন, বিল বা জরুরি কাজের জন্য একাধিক দিনের অ্যালার্ম।',
    descHi: 'जन्मदिन, बिल और जरूरी कामों के लिए कई दिनों के अलार्म।',
    to: '/reminders',
    badge: 'Alarms',
    isActive: true,
  },
  {
    id: 'hub-medicines',
    titleEn: 'Medicine Tracker',
    titleBn: 'ওষুধের খাতা',
    titleHi: 'दवाई ट्रैकर',
    descEn: 'Morning, afternoon & night doses with 1-tap Taken tracking.',
    descBn: 'সকাল-দুপুর-রাতের ওষুধ ও এক ক্লিকে খাওয়ার হিসাব।',
    descHi: 'सुबह-दोपहर-रात की दवाई और 1-टैप ट्रैकिंग।',
    to: '/medicines',
    badge: 'Health',
    isActive: true,
  },
  {
    id: 'hub-finance',
    titleEn: 'Daily Khata & Budgets',
    titleBn: 'আয়-খরচ খাতা ও বাজেট',
    titleHi: 'हिसाब-किताब व बजट',
    descEn: 'Track cash/UPI, PAID/DUE bills, receipts & monthly limits.',
    descBn: 'মাসিক বাজেট, নগদ/UPI, বাকি বিল ও রিসিটসহ হিসাব।',
    descHi: 'मासिक बजट, नकद/UPI, बकाया बिल और रसीद ट्रैकिंग।',
    to: '/finance',
    badge: 'Money',
    isActive: true,
  },
  {
    id: 'hub-family',
    titleEn: 'Family & Elder Care',
    titleBn: 'পরিবার ও মা-বাবার যত্ন',
    titleHi: 'परिवार और बुजुर्ग देखभाल',
    descEn: 'Zero-UI one-tap links, SOS contacts & Encrypted Health Vault.',
    descBn: 'মা-বাবার জন্য সহজ ট্যাপ লিংক, SOS ও সুরক্ষিত হেলথ ভল্ট।',
    descHi: 'बुजुर्गों के लिए आसान टैप लिंक, SOS और हेल्थ वॉल्ट।',
    to: '/family-care',
    badge: 'Care',
    isActive: true,
  },
  {
    id: 'hub-circle',
    titleEn: 'Circle & Phonebook',
    titleBn: 'সার্কেল ও সম্পর্ক',
    titleHi: 'सर्कल और संपर्क',
    descEn: 'Never miss birthdays, catch-up reminders & WhatsApp templates.',
    descBn: 'জন্মদিন, যোগাযোগের রিমাইন্ডার ও WhatsApp টেমপ্লেট।',
    descHi: 'जन्मदिन, संपर्क रिमाइंडर और WhatsApp टेम्पलेट।',
    to: '/circle',
    badge: 'People',
    isActive: true,
  },
  {
    id: 'hub-wellness',
    titleEn: 'Wellness & Balance',
    titleBn: 'সুস্থতা ও স্ট্রেস ব্যালেন্স',
    titleHi: 'स्वास्थ्य व संतुलन',
    descEn: 'Log steps, water, sleep & spot work-vs-stress insights.',
    descBn: 'হাঁটা, জল, ঘুম ও কাজের চাপের সহজ হিসাব।',
    descHi: 'कदम, पानी, नींद और तनाव का आसान विश्लेषण।',
    to: '/wellness',
    badge: 'Self',
    isActive: true,
  },
  {
    id: 'hub-calendar',
    titleEn: 'Day-by-Day Calendar',
    titleBn: 'তারিখভিত্তিক ক্যালেন্ডার',
    titleHi: 'दिन-वार कैलेंडर',
    descEn: 'Tap any date to view your full morning-to-night timeline.',
    descBn: 'যেকোনো তারিখে চাপ দিলেই সেদিনের পুরো রুটিন দেখুন।',
    descHi: 'किसी भी तारीख पर टैप कर पूरे दिन का शेड्यूल देखें।',
    to: '/calendar',
    badge: 'Plan',
    isActive: true,
  },
];

export const DEFAULT_HERO_CONFIG: HeroConfig = {
  eyebrowEn: 'All-in-One Personal Life Companion',
  eyebrowBn: 'আপনার প্রতিদিনের স্মার্ট জীবনসঙ্গী',
  eyebrowHi: 'आपका ऑल-इन-वन स्मार्ट लाइफ साथी',
  titleEn: 'Everything for your day, calmly in one place.',
  titleBn: 'সারাদিনের সব হিসাব, অ্যালার্ম ও যত্ন — এখন এক জায়গায়।',
  titleHi: 'पूरे दिन का हिसाब, अलार्म और देखभाल — एक ही जगह।',
  subtitleEn: 'Write notes, track every rupee, remember medicines, care for family, and stay balanced — all within one tap.',
  subtitleBn: 'নোটস, টাকার খাতা, ওষুধ, পরিবারের যত্ন ও ক্যালেন্ডার — সবকিছু এখন হাতের নাগালে।',
  subtitleHi: 'नोट्स, पैसों का हिसाब, दवाई, परिवार और कैलेंडर — सब कुछ बस एक टैप में।',
  phrasesTitleEn: 'Daily Words & Practical Reminders',
  phrasesTitleBn: 'আজকের ভাবনা ও দরকারি কথা',
  phrasesTitleHi: 'आज के विचार और काम की बातें',
  quickHubTitleEn: 'Everything Within One Tap',
  quickHubTitleBn: 'সব ফিচার এক নজরে (১ ক্লিকে যান)',
  quickHubTitleHi: 'सभी सुविधाएं एक नज़र में',
};

export const DEFAULT_STARTER_CATEGORIES = [
  { name: 'Salary', type: 'INCOME', color: '#059669', icon: 'wallet' },
  { name: 'Business & Freelance', type: 'INCOME', color: '#0D9488', icon: 'briefcase' },
  { name: 'Gift & Refund', type: 'INCOME', color: '#10B981', icon: 'gift' },
  { name: 'Food & Grocery', type: 'EXPENSE', color: '#D97706', icon: 'utensils' },
  { name: 'Travel & Commute', type: 'EXPENSE', color: '#2563EB', icon: 'car' },
  { name: 'Bills & Recharge', type: 'EXPENSE', color: '#4F46E5', icon: 'zap' },
  { name: 'Healthcare & Pharmacy', type: 'EXPENSE', color: '#E11D48', icon: 'heart' },
  { name: 'Shopping & Household', type: 'EXPENSE', color: '#7C3AED', icon: 'shopping-bag' },
  { name: 'Family & Gifts', type: 'EXPENSE', color: '#EC4899', icon: 'users' },
  { name: 'Miscellaneous', type: 'BOTH', color: '#64748B', icon: 'layers' },
];

export const DEFAULT_PLANS_SEED = [
  {
    code: 'TRIAL',
    name: '30-Day Free Trial',
    tagline: 'Try core daily life tracking free for 30 days',
    priceInr: 0,
    durationMonths: 1,
    isLifetime: false,
    isTrial: true,
    isPopular: false,
    sortOrder: 0,
    maxAlarmDates: 2,
    maxFamilyProfiles: 2,
    maxShareMembers: 1,
    maxReceipts: 15,
    commissionRatePct: 0,
    features: {
      ...ALL_TRUE_FEATURES,
      healthVault: false,
      referralEligible: false,
    },
    highlights: [
      'Up to 2 alarm date slots per event',
      'Core daily notes, khata & medicine tracking',
      'Upgrade anytime via UPI / Admin approval',
    ],
  },
  {
    code: 'BASIC_3Y',
    name: 'Basic 3-Year Plan',
    tagline: 'Affordable long-term personal companion',
    priceInr: 1000,
    durationMonths: 36,
    isLifetime: false,
    isTrial: false,
    isPopular: false,
    sortOrder: 1,
    maxAlarmDates: 3,
    maxFamilyProfiles: 4,
    maxShareMembers: 2,
    maxReceipts: 100,
    commissionRatePct: 15,
    features: {
      ...ALL_TRUE_FEATURES,
      healthVault: true,
    },
    highlights: [
      'Up to 3 advance/event alarm dates per reminder',
      'Full Family Care, Circle CRM & Khata Budgets',
      'Eligible for 15% referral partner commission',
    ],
  },
  {
    code: 'STANDARD_7Y',
    name: 'Standard 7-Year Plan',
    tagline: 'Best value for growing families & daily life',
    priceInr: 2000,
    durationMonths: 84,
    isLifetime: false,
    isTrial: false,
    isPopular: true,
    sortOrder: 2,
    maxAlarmDates: 5,
    maxFamilyProfiles: 10,
    maxShareMembers: 5,
    maxReceipts: 500,
    commissionRatePct: 15,
    features: ALL_TRUE_FEATURES,
    highlights: [
      'Up to 5 advance/event alarm dates per reminder',
      'Priority updates, backup export & Encrypted Vault',
      'Eligible for 15% referral partner commission',
    ],
  },
  {
    code: 'UNLIMITED_LIFETIME',
    name: 'Unlimited Lifetime Plan',
    tagline: 'Pay once and keep Digidoost forever',
    priceInr: 3000,
    durationMonths: null,
    isLifetime: true,
    isTrial: false,
    isPopular: false,
    sortOrder: 3,
    maxAlarmDates: 7,
    maxFamilyProfiles: 50,
    maxShareMembers: 25,
    maxReceipts: 5000,
    commissionRatePct: 15,
    features: ALL_TRUE_FEATURES,
    highlights: [
      'Up to 7 advance/event alarm dates per reminder',
      'Lifetime updates & permanent feature access',
      'Full referral partner earnings unlocked',
    ],
  },
];

let initDone = false;
let initPromise: Promise<void> | null = null;

export async function ensureDefaultPlansAndSettings() {
  if (initDone) return;
  if (initPromise) return initPromise;
  initPromise = runDefaultInit()
    .then(() => {
      initDone = true;
    })
    .finally(() => {
      initPromise = null;
    });
  return initPromise;
}

async function runDefaultInit() {
  const existing = await prisma.siteSetting.findUnique({ where: { id: 'default' } });
  if (!existing) {
    await prisma.siteSetting.upsert({
      where: { id: 'default' },
      update: {},
      create: {
        id: 'default',
        appName: 'Digidoost',
        appBadge: 'Digidoost App',
        tagline: 'Your All-Day AI Friend & Personal Assistant Web App',
        footerText: 'Mobile & Desktop Web App • Private & Secure',
        primaryColor: '#4f46e5',
        secondaryColor: '#0d9488',
        defaultLocale: 'en',
        defaultTheme: 'light',
        supportEmail: 'support@digidoost.app',
        upiId: 'digidoost@upi',
        upiPayeeName: 'Digidoost Subscriptions',
        qrNote: 'Pay the final discounted amount via UPI (PhonePe / GPay / Paytm) and submit the 12-digit UTR number.',
        gracePeriodDays: 7,
        globalCommissionRatePct: toPrismaDecimal(15),
        allowDirectSelfUpgrade: false,
        maintenanceMode: false,
        navConfig: DEFAULT_NAV_CONFIG as unknown as Prisma.InputJsonValue,
        uiTextOverrides: { en: {}, bn: {}, hi: {} } as Prisma.InputJsonValue,
        starterCategories: DEFAULT_STARTER_CATEGORIES as unknown as Prisma.InputJsonValue,
        dashboardQuickChips: [
          'Give family medicine at 8 PM',
          'Spent 120 on groceries today',
          'Wish happy birthday tomorrow',
        ] as Prisma.InputJsonValue,
        dashboardPhrases: DEFAULT_DASHBOARD_PHRASES as unknown as Prisma.InputJsonValue,
        featureHighlights: DEFAULT_FEATURE_HIGHLIGHTS as unknown as Prisma.InputJsonValue,
        heroConfig: DEFAULT_HERO_CONFIG as unknown as Prisma.InputJsonValue,
      },
    });
  } else {
    const patch: Record<string, unknown> = {};
    if (!existing.dashboardPhrases) patch.dashboardPhrases = DEFAULT_DASHBOARD_PHRASES as unknown as Prisma.InputJsonValue;
    if (!existing.featureHighlights) patch.featureHighlights = DEFAULT_FEATURE_HIGHLIGHTS as unknown as Prisma.InputJsonValue;
    if (!existing.heroConfig) patch.heroConfig = DEFAULT_HERO_CONFIG as unknown as Prisma.InputJsonValue;
    if (Object.keys(patch).length > 0) {
      await prisma.siteSetting.update({ where: { id: 'default' }, data: patch });
    }
  }

  const planCount = await prisma.subscriptionPlanConfig.count();
  if (planCount === 0) {
    for (const p of DEFAULT_PLANS_SEED) {
      await prisma.subscriptionPlanConfig.upsert({
        where: { code: p.code },
        update: {},
        create: {
          code: p.code,
          name: p.name,
          tagline: p.tagline,
          priceInr: toPrismaDecimal(p.priceInr),
          durationMonths: p.durationMonths,
          isLifetime: p.isLifetime,
          isTrial: p.isTrial,
          isPopular: p.isPopular,
          sortOrder: p.sortOrder,
          maxAlarmDates: p.maxAlarmDates,
          maxFamilyProfiles: p.maxFamilyProfiles,
          maxShareMembers: p.maxShareMembers,
          maxReceipts: p.maxReceipts,
          commissionRatePct: toPrismaDecimal(p.commissionRatePct),
          features: p.features as unknown as Prisma.InputJsonValue,
          highlights: p.highlights as unknown as Prisma.InputJsonValue,
          isActive: true,
        },
      });
    }
  }

  const adminCount = await prisma.adminUser.count();
  if (adminCount === 0) {
    await prisma.adminUser.upsert({
      where: { email: 'admin@digidoost.app' },
      update: {},
      create: {
        email: 'admin@digidoost.app',
        passwordHash: await hashPassword('AdminPass123!'),
        displayName: 'Digidoost Owner',
        role: 'SUPER_ADMIN',
        isActive: true,
      },
    });
  }

  const couponCount = await prisma.coupon.count();
  if (couponCount === 0) {
    await prisma.coupon.upsert({
      where: { code: 'WELCOME20' },
      update: {},
      create: {
        code: 'WELCOME20',
        description: '20% launch offer on paid plans',
        discountType: 'PERCENT',
        discountValue: toPrismaDecimal(20),
        maxUses: 500,
        usedCount: 0,
        isActive: true,
      },
    });
  }
}

export interface GlobalAiProviderStored {
  id: string;
  provider: 'OPENAI' | 'ANTHROPIC' | 'GEMINI' | 'OLLAMA' | 'CUSTOM_OPENAI';
  label: string;
  modelName: string;
  baseUrl?: string | null;
  encryptedApiKey?: string | null;
  isEnabled: boolean;
  isDefault: boolean;
  priority: number;
  updatedAt: string;
}

export async function getRawGlobalAiProviders(): Promise<GlobalAiProviderStored[]> {
  const settings = await getSiteSettingsRecord();
  return Array.isArray(settings.globalAiProviders)
    ? (settings.globalAiProviders as unknown as GlobalAiProviderStored[])
    : [];
}

export async function getPublicActiveAiProviders() {
  const rows = await getRawGlobalAiProviders();
  const active = rows
    .filter((r) => r.isEnabled && (r.provider === 'OLLAMA' || Boolean(r.encryptedApiKey)))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || (a.priority ?? 1) - (b.priority ?? 1));
  return {
    configured: active.length > 0,
    defaultLabel: active[0]?.label || null,
    defaultModel: active[0]?.modelName || null,
    providers: active.map((r) => ({
      id: r.id,
      provider: r.provider,
      label: r.label,
      modelName: r.modelName,
      isDefault: r.isDefault,
    })),
  };
}

export async function getDecryptedGlobalAiProviders() {
  const rows = await getRawGlobalAiProviders();
  const out: Array<{
    id: string;
    provider: GlobalAiProviderStored['provider'];
    label: string;
    modelName: string;
    baseUrl?: string | null;
    apiKey: string | null;
    isDefault: boolean;
    priority: number;
  }> = [];
  for (const r of rows) {
    if (!r.isEnabled) continue;
    let apiKey: string | null = null;
    if (r.encryptedApiKey) {
      try {
        apiKey = decryptSecret(r.encryptedApiKey);
      } catch {
        apiKey = null;
      }
    }
    if (r.provider !== 'OLLAMA' && !apiKey) continue;
    out.push({
      id: r.id,
      provider: r.provider,
      label: r.label,
      modelName: r.modelName,
      baseUrl: r.baseUrl ?? null,
      apiKey,
      isDefault: r.isDefault,
      priority: r.priority ?? 1,
    });
  }
  return out.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.priority - b.priority);
}

export async function getSiteSettingsRecord() {
  if (!initDone) await ensureDefaultPlansAndSettings();
  const s = await prisma.siteSetting.findUnique({ where: { id: 'default' } });
  if (!s) {
    await ensureDefaultPlansAndSettings();
    return prisma.siteSetting.findUniqueOrThrow({ where: { id: 'default' } });
  }
  return s;
}

export async function getDynamicPlansList(includeInactive = false) {
  if (!initDone) await ensureDefaultPlansAndSettings();
  const rows = await prisma.subscriptionPlanConfig.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { priceInr: 'asc' }],
  });
  return rows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    tagline: p.tagline,
    priceInr: Number(p.priceInr),
    priceInrFormatted: formatDecimalFixed(p.priceInr, 2),
    durationMonths: p.durationMonths,
    durationYears: p.durationMonths && p.durationMonths % 12 === 0 ? p.durationMonths / 12 : null,
    durationLabel: p.isTrial
      ? '30 Days Free'
      : p.isLifetime
      ? 'One-time • Lifetime'
      : p.durationMonths && p.durationMonths % 12 === 0
      ? `One-time • ${p.durationMonths / 12} Year${p.durationMonths === 12 ? '' : 's'}`
      : `One-time • ${p.durationMonths || 1} Month(s)`,
    isLifetime: p.isLifetime,
    isTrial: p.isTrial,
    isPopular: p.isPopular,
    sortOrder: p.sortOrder,
    maxAlarmDates: p.maxAlarmDates,
    maxFamilyProfiles: p.maxFamilyProfiles,
    maxShareMembers: p.maxShareMembers,
    maxReceipts: p.maxReceipts,
    commissionRatePct: Number(p.commissionRatePct),
    features: { ...ALL_TRUE_FEATURES, ...((p.features as Partial<PlanFeaturesMap>) || {}) },
    highlights: Array.isArray(p.highlights) ? (p.highlights as string[]) : [],
    isActive: p.isActive,
  }));
}

export async function validateCouponForPlan(codeRaw: string, planCode: string) {
  const code = codeRaw.trim().toUpperCase();
  const plans = await getDynamicPlansList(true);
  const plan = plans.find((p) => p.code === planCode);
  if (!plan) return { valid: false, reason: 'Invalid subscription plan' };

  const original = toDecimal(plan.priceInr);
  const coupon = await prisma.coupon.findUnique({ where: { code } });
  if (!coupon || !coupon.isActive) return { valid: false, reason: 'Coupon code not found or inactive' };
  if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
    return { valid: false, reason: 'Coupon code has expired' };
  }
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, reason: 'Coupon usage limit reached' };
  }
  if (Array.isArray(coupon.applicablePlans) && coupon.applicablePlans.length > 0) {
    if (!(coupon.applicablePlans as string[]).includes(planCode)) {
      return { valid: false, reason: 'Coupon is not valid for this plan' };
    }
  }

  let discount = toDecimal(0);
  if (coupon.discountType === 'PERCENT') {
    discount = original.times(toDecimal(coupon.discountValue)).div(100);
  } else {
    discount = toDecimal(coupon.discountValue);
  }
  if (discount.gt(original)) discount = original;
  const finalAmount = original.minus(discount);

  return {
    valid: true,
    couponId: coupon.id,
    code: coupon.code,
    description: coupon.description,
    discountType: coupon.discountType,
    discountValue: Number(coupon.discountValue),
    originalAmount: formatDecimalFixed(original, 2),
    discountAmount: formatDecimalFixed(discount, 2),
    finalAmount: formatDecimalFixed(finalAmount, 2),
  };
}

export async function getEffectiveEntitlements(userId: string) {
  const [settings, sub, plans] = await Promise.all([
    getSiteSettingsRecord(),
    prisma.userSubscription.findUnique({ where: { userId } }),
    getDynamicPlansList(true),
  ]);

  const effectiveCode = sub?.planCode || sub?.plan || 'TRIAL';
  const matchedPlan = plans.find((p) => p.code === effectiveCode) || plans.find((p) => p.isTrial) || plans[0];
  const baseFeatures: PlanFeaturesMap = {
    ...ALL_TRUE_FEATURES,
    ...(matchedPlan?.features || {}),
  };

  const overrides = (sub?.customOverrides as {
    features?: Partial<PlanFeaturesMap>;
    maxAlarmDates?: number;
    maxFamilyProfiles?: number;
    maxShareMembers?: number;
    maxReceipts?: number;
  }) || {};

  const features: PlanFeaturesMap = {
    ...baseFeatures,
    ...(overrides.features || {}),
  };

  const now = Date.now();
  const isPaid = Boolean(sub && sub.paidAt && !matchedPlan?.isTrial && sub.planCode !== 'TRIAL');
  const endDate = isPaid ? sub?.expiresAt : sub?.trialEndsAt;
  const rawExpired = Boolean(endDate && endDate.getTime() < now);
  const graceMs = (settings.gracePeriodDays ?? 7) * 86400_000;
  const inGracePeriod = Boolean(rawExpired && endDate && endDate.getTime() + graceMs >= now);
  const isReadOnly = Boolean(sub?.status === 'EXPIRED' || sub?.status === 'CANCELLED' || (rawExpired && !inGracePeriod));
  const daysLeft = endDate ? Math.max(0, Math.ceil((endDate.getTime() - now) / 86400_000)) : null;

  return {
    planCode: effectiveCode,
    planName: matchedPlan?.name || effectiveCode,
    isPaid,
    isTrial: !isPaid,
    isExpired: rawExpired,
    inGracePeriod,
    isReadOnly,
    daysLeft,
    maxAlarmDates: overrides.maxAlarmDates ?? sub?.maxAlarmDates ?? matchedPlan?.maxAlarmDates ?? 2,
    maxFamilyProfiles: overrides.maxFamilyProfiles ?? matchedPlan?.maxFamilyProfiles ?? 4,
    maxShareMembers: overrides.maxShareMembers ?? matchedPlan?.maxShareMembers ?? 2,
    maxReceipts: overrides.maxReceipts ?? matchedPlan?.maxReceipts ?? 50,
    commissionRatePct: matchedPlan?.commissionRatePct ?? Number(settings.globalCommissionRatePct ?? 15),
    features,
    customOverrides: overrides,
  };
}
