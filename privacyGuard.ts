export type LeakCategory =
  | 'Email address'
  | 'Phone number'
  | 'ID or SSN number'
  | 'Payment card'
  | 'Secret key or token'
  | 'Password or PIN';

export interface LeakFinding {
  category: LeakCategory;
  maskedSample: string;
}

export interface LeakScanResult {
  hasLeak: boolean;
  findings: LeakFinding[];
  categoriesLabel: string;
  redactedText: string;
}

function maskValue(raw: string, category: LeakCategory): string {
  if (category === 'Password or PIN') return '********';
  const trimmed = raw.trim();
  if (trimmed.length <= 6) return '****';
  return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
}

function passesLuhn(digitsOnly: string, minLen = 13, maxLen = 19): boolean {
  if (digitsOnly.length < minLen || digitsOnly.length > maxLen) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digitsOnly.length - 1; i >= 0; i -= 1) {
    let d = Number(digitsOnly[i]);
    if (Number.isNaN(d)) return false;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function isValidSouthAfricanId(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false;
  const month = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  return passesLuhn(digits, 13, 13);
}

const RULES: Array<{
  category: LeakCategory;
  regex: RegExp;
  validator?: (match: string) => boolean;
}> = [
  {
    category: 'Secret key or token',
    regex:
      /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-proj-[0-9A-Za-z_-]{16,}|sk-(?:live|test)_[0-9A-Za-z]{16,}|sk-[0-9A-Za-z]{20,}|gh[pousr]_[0-9A-Za-z]{20,}|xox[baprs]-[0-9A-Za-z-]{16,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._-]{16,})\b|-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/g,
  },
  {
    category: 'Password or PIN',
    regex:
      /\b(?:password|passcode|pin|cvv|secret|otp)\s*[:=]\s*([^\s,;]{3,64})/gi,
  },
  {
    category: 'Email address',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    category: 'ID or SSN number',
    regex: /\b(?:\d{3}-\d{2}-\d{4}|\d{13})\b/g,
    validator: (match) => {
      const digits = match.replace(/\D/g, '');
      // 9-digit hyphenated SSN or 13-digit SA ID with Luhn checksum
      if (digits.length === 9) return true;
      if (digits.length === 13) return isValidSouthAfricanId(digits);
      return false;
    },
  },
  {
    category: 'Payment card',
    regex: /\b\d(?:[ -]?\d){12,18}\b/g,
    validator: (match) => {
      const digits = match.replace(/\D/g, '');
      return passesLuhn(digits, 13, 19);
    },
  },
  {
    category: 'Phone number',
    regex:
      /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\b0\d{2}|\b[2-9]\d{2})[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
    validator: (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15;
    },
  },
];

const MAX_SCAN_LENGTH = 50_000;

export function scanForPersonalInfoLeaks(input: string): LeakScanResult {
  if (!input || !input.trim()) {
    return {
      hasLeak: false,
      findings: [],
      categoriesLabel: '',
      redactedText: input,
    };
  }

  let redacted = input.length > MAX_SCAN_LENGTH ? input.slice(0, MAX_SCAN_LENGTH) : input;
  const suffix = input.length > MAX_SCAN_LENGTH ? input.slice(MAX_SCAN_LENGTH) : '';
  const findings: LeakFinding[] = [];
  const seenCategories = new Set<LeakCategory>();

  for (const rule of RULES) {
    rule.regex.lastIndex = 0;
    redacted = redacted.replace(rule.regex, (rawMatch, capturedSecret?: string) => {
      if (rule.validator && !rule.validator(rawMatch)) {
        return rawMatch;
      }
      if (!seenCategories.has(rule.category)) {
        seenCategories.add(rule.category);
        findings.push({
          category: rule.category,
          maskedSample: maskValue(rawMatch, rule.category),
        });
      }
      if (rule.category === 'Password or PIN' && typeof capturedSecret === 'string' && capturedSecret.length > 0) {
        const secretIdx = rawMatch.lastIndexOf(capturedSecret);
        if (secretIdx !== -1) {
          return (
            rawMatch.slice(0, secretIdx) +
            '[REDACTED]' +
            rawMatch.slice(secretIdx + capturedSecret.length)
          );
        }
      }
      return `[REDACTED ${rule.category.toUpperCase()}]`;
    });
  }

  return {
    hasLeak: findings.length > 0,
    findings,
    categoriesLabel: findings.map((f) => f.category).join(', '),
    redactedText: redacted + suffix,
  };
}
