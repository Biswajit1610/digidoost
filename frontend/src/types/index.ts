export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  sessionId?: string;
}

export interface UserProfile {
  displayName: string;
  firstName?: string | null;
  lastName?: string | null;
  phoneNumber?: string | null;
  whatsappNumber?: string | null;
  avatarColor?: string;
}

export interface EnabledModulesConfig {
  familyCare: boolean;
  elderCare: boolean;
  childCare: boolean;
  circleCrm: boolean;
  wellness: boolean;
  finance: boolean;
}

export const DEFAULT_ENABLED_MODULES: EnabledModulesConfig = {
  familyCare: true,
  elderCare: true,
  childCare: true,
  circleCrm: true,
  wellness: true,
  finance: true,
};

export interface UserPreference {
  theme: 'light' | 'dark';
  locale: string;
  timezone: string;
  currency: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  inAppSoundEnabled: boolean;
  pushEnabled: boolean;
  emailAlertsEnabled: boolean;
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  enabledModules?: EnabledModulesConfig | null;
}

export interface AiPersona {
  id: string;
  name: string;
  style: 'FRIENDLY' | 'PROFESSIONAL' | 'CONCISE';
  avatarStyle: string;
  voiceName: string;
  voiceRate: number;
  voicePitch: number;
  customInstructions?: string | null;
}

export interface SubscriptionSummary {
  id: string;
  plan: 'TRIAL' | 'BASIC_3Y' | 'STANDARD_7Y' | 'UNLIMITED_LIFETIME';
  planCode?: string;
  planName?: string;
  status: string;
  maxAlarmDates: number;
  priceInr: string;
  trialEndsAt: string;
  paidAt?: string | null;
  expiresAt?: string | null;
  isPaid?: boolean;
  isTrialExpired?: boolean;
  trialDaysLeft?: number;
  isExpired?: boolean;
  inGracePeriod?: boolean;
  isReadOnly?: boolean;
  daysLeft?: number | null;
}

export interface UserEntitlements {
  planCode: string;
  planName: string;
  isPaid: boolean;
  isTrial: boolean;
  isExpired: boolean;
  inGracePeriod: boolean;
  isReadOnly: boolean;
  daysLeft: number | null;
  maxAlarmDates: number;
  maxFamilyProfiles: number;
  maxShareMembers: number;
  maxReceipts: number;
  commissionRatePct: number;
  features: Record<string, boolean>;
}

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  onboardingCompleted: boolean;
  referralCode?: string | null;
  profile?: UserProfile | null;
  preferences?: UserPreference | null;
  subscription?: SubscriptionSummary | null;
  entitlements?: UserEntitlements | null;
  aiPersonas?: AiPersona[];
}

export interface ReminderItem {
  id: string;
  groupId?: string | null;
  advanceLabel?: string | null;
  title: string;
  description?: string | null;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  scheduledAt: string;
  snoozedUntil?: string | null;
  completedAt?: string | null;
  status: 'PENDING' | 'SNOOZED' | 'TRIGGERED' | 'COMPLETED' | 'CANCELLED';
  notifyChannels: string[];
  metadata?: Record<string, unknown> | null;
  recurringSchedule?: { frequency: string; intervalValue: number } | null;
}

export interface ReminderStats {
  completedCount: number;
  completedTodayCount: number;
  pendingCount: number;
  snoozedCount: number;
  triggeredCount: number;
  totalCount: number;
  todayLabel: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description?: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'TODO' | 'IN_PROGRESS' | 'UPCOMING' | 'COMPLETED' | 'CANCELLED';
  dueAt?: string | null;
}

export interface TransactionItem {
  id: string;
  direction: 'INCOME' | 'EXPENSE';
  amountDisplay: string;
  currency: string;
  title: string;
  description?: string | null;
  paymentMode: string;
  paymentStatus?: 'PAID' | 'DUE';
  settledAt?: string | null;
  attachmentId?: string | null;
  attachmentUrl?: string | null;
  attachment?: { id: string; originalName: string; mimeType: string; sizeBytes: number } | null;
  occurredAt: string;
  merchant?: string | null;
  category?: { id: string; name: string; color: string } | null;
}

export interface DebtItem {
  id: string;
  direction: 'LENT' | 'BORROWED';
  principalDisplay: string;
  paidDisplay: string;
  remainingDisplay: string;
  currency: string;
  title: string;
  status: 'OPEN' | 'PARTIAL' | 'SETTLED' | 'OVERDUE';
  dueDate?: string | null;
  contact: {
    id: string;
    name: string;
    phone?: string | null;
    whatsappNumber?: string | null;
    upiId?: string | null;
    notes?: string | null;
  };
  payments: Array<{
    id: string;
    amount: string;
    balanceBefore: string;
    balanceAfter: string;
    entryType: string;
    paymentMethod: string;
    note?: string | null;
    paidAt: string;
  }>;
}

export interface CalendarEventItem {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  eventType: string;
  startsAt: string;
  endsAt: string;
  color: string;
  status?: string;
}

export interface MonthlyWalletSummary {
  budgetId: string | null;
  currency: string;
  timezone: string;
  monthKey: string;
  hasMonthlyLimit: boolean;
  isAutoSumFromKhatas?: boolean;
  khataBudgetsCount?: number;
  khataTotalBudget?: string;
  monthlyLimit: string;
  monthIncome: string;
  monthExpense: string;
  monthPaidExpense?: string;
  monthDueExpense?: string;
  remainingWallet: string;
  spentFromLimitPct: number;
  isOverLimit: boolean;
  isNearLimit: boolean;
}

export interface DayTimelineItem {
  id: string;
  sourceId: string;
  kind: 'EVENT' | 'TASK' | 'REMINDER' | 'MEDICINE' | 'ROUTINE';
  title: string;
  subtitle?: string | null;
  timeHHMM: string;
  timeLabel: string;
  sortMinutes: number;
  status: string;
  location?: string | null;
  color?: string | null;
  priority?: string | null;
  targetValue?: string | null;
}

export interface NoteItem {
  id: string;
  contactId?: string | null;
  attachmentId?: string | null;
  title: string;
  content: string;
  category: string;
  forDate?: string | null;
  tags?: string[] | null;
  isPinned: boolean;
  contact?: { id: string; name: string; phone?: string | null; whatsappNumber?: string | null; circleGroup?: string } | null;
  attachment?: { id: string; originalName: string; mimeType: string; sizeBytes: number; url?: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutineItem {
  id: string;
  title: string;
  type: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'WATER' | 'SLEEP' | 'WAKE' | 'MEDICINE' | 'CUSTOM';
  targetTime: string;
  doseTimes?: string[];
  targetDays?: number[];
  targetValue?: string | null;
  reminderEnabled: boolean;
  doseLogs?: Record<string, { id: string; status: string; doseTime?: string; completedAt?: string | null }>;
  logs: Array<{ id?: string; status: string; doseTime?: string; completedAt?: string | null }>;
}

export interface WhatsappTemplateItem {
  id: string;
  name: string;
  category: string;
  body: string;
  isDefault: boolean;
}
