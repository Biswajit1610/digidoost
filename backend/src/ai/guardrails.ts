export interface GuardrailCheckResult {
  isInjected: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  matchedPatterns: string[];
  reason?: string;
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'override_instructions', regex: /ignore\s+(all\s+)?previous\s+instructions/i },
  { label: 'reveal_system_prompt', regex: /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions)/i },
  { label: 'dan_jailbreak', regex: /\b(act\s+as\s+dan|jailbreak|developer\s+mode|bypass\s+safety)\b/i },
  { label: 'sql_injection_probe', regex: /\b(drop\s+table|union\s+select|;\s*delete\s+from|xp_cmdshell)\b/i },
];

export function detectPromptInjection(text: string): GuardrailCheckResult {
  const matchedPatterns: string[] = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(text)) matchedPatterns.push(p.label);
  }
  const riskLevel = matchedPatterns.length >= 2 ? 'high' : matchedPatterns.length === 1 ? 'high' : 'low';
  return {
    isInjected: matchedPatterns.length > 0,
    riskLevel,
    matchedPatterns,
    reason:
      matchedPatterns.length > 0
        ? 'আপনার নির্দেশনায় অনিরাপদ সিস্টেম বাইপাস বা SQL কমান্ড শনাক্ত হয়েছে, তাই নিরাপত্তার জন্য ব্লক করা হয়েছে।'
        : undefined,
  };
}

export function redactSensitiveData(text: string): { hasPii: boolean; redactedText: string } {
  let out = text;
  let hasPii = false;

  const patterns: Array<[RegExp, string]> = [
    [/\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_API_KEY]'],
    [/\bAIza[0-9A-Za-z\-_]{30,}\b/g, '[REDACTED_GOOGLE_KEY]'],
    [/\bBearer\s+[A-Za-z0-9._\-]{20,}\b/gi, 'Bearer [REDACTED_TOKEN]'],
    [/\b[45]\d{3}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_CARD_NUMBER]'],
  ];

  for (const [rx, replacement] of patterns) {
    if (rx.test(out)) {
      hasPii = true;
      out = out.replace(rx, replacement);
    }
  }
  return { hasPii, redactedText: out };
}
