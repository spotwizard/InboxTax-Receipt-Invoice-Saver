import { extractTaxAndSubtotal, inferCategoryByRules } from './analyzer';
import type {
  ParsedReceiptMetadata,
  RawEmailInput,
  SearchQueryOptions,
} from './types';

export const RECEIPT_BASE_TERMS =
  'receipt OR invoice OR billing OR statement OR "order confirmation" OR "payment confirmation" OR 發票 OR 收據 OR 帳單';

export const DEFAULT_RECEIPT_KEYWORDS = `subject:(${RECEIPT_BASE_TERMS})`;

function formatSlashDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

function isoToSlashDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  return `${match[1]}/${match[2]}/${match[3]}`;
}

export function buildGmailSearchQuery(options: SearchQueryOptions): string {
  const baseKeywords = options.keywords?.trim()
    ? options.keywords.trim()
    : options.searchFullBody
      ? `(${RECEIPT_BASE_TERMS})`
      : DEFAULT_RECEIPT_KEYWORDS;
  const now = options.now ?? new Date();

  let after = '';
  let before = '';

  switch (options.preset) {
    case '2026_full':
      after = '2026/01/01';
      before = '2027/01/01';
      break;
    case '2026_q4':
      after = '2026/10/01';
      before = '2027/01/01';
      break;
    case 'last_30_days': {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      start.setUTCDate(start.getUTCDate() - 30);
      after = formatSlashDate(start);
      before = formatSlashDate(end);
      break;
    }
    case 'custom': {
      const s = isoToSlashDate(options.customStart);
      const e = isoToSlashDate(options.customEnd);
      if (s) after = s;
      if (e) {
        // Gmail `before:` is exclusive, so advance custom end date by 1 day to make it inclusive
        const [yy, mm, dd] = e.split('/').map(Number);
        const endDate = new Date(Date.UTC(yy, mm - 1, dd + 1));
        before = formatSlashDate(endDate);
      }
      break;
    }
  }

  const extraTerms = (options.extraKeywords ?? '')
    .split(/[,，\n]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (/\s/.test(t) ? `"${t.replace(/"/g, '')}"` : t));

  const clauses: string[] = [baseKeywords];
  if (extraTerms.length > 0) {
    clauses.push(extraTerms.length === 1 ? extraTerms[0] : `(${extraTerms.join(' OR ')})`);
  }
  if (options.pdfAttachmentOnly) {
    clauses.push('has:attachment filename:pdf');
  }
  if (after) clauses.push(`after:${after}`);
  if (before) clauses.push(`before:${before}`);

  return `(${clauses.join(' ')})`;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function formatYmd(year: number, month: number, day: number): string {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return '';
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return '';
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseEmailDate(rawDate: string): string {
  const input = rawDate.trim();
  if (!input) return '';

  // 1. ISO or slash/CJK explicit YYYY-MM-DD / YYYY/MM/DD / YYYY年M月D日
  const ymdMatch = /(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/.exec(input);
  if (ymdMatch) {
    return formatYmd(Number(ymdMatch[1]), Number(ymdMatch[2]), Number(ymdMatch[3]));
  }

  // 2. English "Jan 15, 2026" or "January 15, 2026"
  const mdyText = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(input);
  if (mdyText) {
    const m = MONTH_MAP[mdyText[1].toLowerCase()];
    if (m) return formatYmd(Number(mdyText[3]), m, Number(mdyText[2]));
  }

  // 3. RFC-style "15 Jan 2026"
  const dmyText = /\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/.exec(input);
  if (dmyText) {
    const m = MONTH_MAP[dmyText[2].toLowerCase()];
    if (m) return formatYmd(Number(dmyText[3]), m, Number(dmyText[1]));
  }

  return '';
}

const VENDOR_NOISE_SUFFIXES =
  /\b(receipts?|billing|invoices?|payments?|support|team|notifications?|no-?reply|noreply|orders?|accounts?|store|inc|llc|ltd|corp|co|gmbh|s\.a\.r\.l)\.?(?=\s|$|[),])/gi;

export function extractVendor(fromHeader: string): string {
  const trimmed = fromHeader.trim();
  if (!trimmed) return 'Unknown';

  const angleMatch = /^(.*?)\s*<([^>]+)>$/.exec(trimmed);
  let displayName = angleMatch ? angleMatch[1].trim() : '';
  const email = angleMatch ? angleMatch[2].trim() : trimmed.includes('@') ? trimmed : '';

  displayName = displayName.replace(/^["']+|["']+$/g, '').trim();

  if (displayName && !displayName.includes('@')) {
    const cleaned = displayName
      .replace(VENDOR_NOISE_SUFFIXES, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[()[\],._\s-]+$/g, '')
      .trim();
    if (cleaned.length >= 2) {
      return cleaned;
    }
    return displayName;
  }

  if (email) {
    const domainPart = email.split('@')[1] ?? '';
    const segments = domainPart
      .toLowerCase()
      .split('.')
      .filter((s) => s && !['mail', 'email', 'mg', 'em', 'e', 'notify', 'notifications', 'noreply', 'com', 'net', 'org', 'io', 'co', 'uk', 'jp', 'tw', 'de', 'fr'].includes(s));
    const core = segments[0] ?? domainPart.split('.')[0] ?? '';
    if (core) {
      return core.charAt(0).toUpperCase() + core.slice(1);
    }
  }

  return trimmed.slice(0, 40) || 'Unknown';
}

interface AmountCandidate {
  amount: string;
  currency: string;
  score: number;
}

const TOTAL_LABEL_RE =
  /(grand\s*total|amount\s*paid|total\s*paid|total\s*charged|amount\s*due|balance\s*due|order\s*total|invoice\s*total|payment\s*amount|\btotal\b|實付金額|總計|總金額|合計|應付金額|刷卡金額|お支払い金額|ご請求金額)/i;

const NEGATIVE_LABEL_RE =
  /(subtotal|tax|vat|gst|discount|shipping|delivery|tip|credit|points|小計|稅額|運費|折扣|消費税)/i;

function normalizeNumericAmount(rawNum: string, currency: string): string {
  const cleaned = rawNum.trim().replace(/\s+/g, '');
  if (!cleaned) return '';

  // European decimal comma format: "45,00" or "1.234,56"
  if (/^\d{1,3}(?:\.\d{3})*,\d{2}$/.test(cleaned) || /^\d+,\d{2}$/.test(cleaned)) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? val.toFixed(2) : '';
  }

  // Standard comma thousands + optional decimal dot: "1,250" or "1,250.50" or "19.99"
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(cleaned) || /^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    const normalized = cleaned.replace(/,/g, '');
    const val = Number(normalized);
    if (!Number.isFinite(val)) return '';
    if (currency === 'JPY' || currency === 'TWD') {
      return Number.isInteger(val) ? String(val) : val.toFixed(2);
    }
    return normalized.includes('.') ? val.toFixed(2) : String(val);
  }

  return '';
}

interface CurrencyPattern {
  currency: string;
  regex: RegExp;
}

const AMOUNT_PATTERNS: CurrencyPattern[] = [
  // TWD / NT$ must be checked before plain $
  {
    currency: 'TWD',
    regex: /(?:NT\$|NTD|TWD)\s*([0-9][0-9,.]*[0-9]|[0-9])/gi,
  },
  // USD explicit or US$
  {
    currency: 'USD',
    regex: /(?:US\$|USD)\s*([0-9][0-9,.]*[0-9]|[0-9])/gi,
  },
  // EUR / €
  {
    currency: 'EUR',
    regex: /(?:EUR|€)\s*([0-9][0-9,.]*[0-9]|[0-9])|([0-9][0-9,.]*[0-9]|[0-9])\s*(?:€|EUR)\b/gi,
  },
  // GBP / £
  {
    currency: 'GBP',
    regex: /(?:GBP|£)\s*([0-9][0-9,.]*[0-9]|[0-9])/gi,
  },
  // JPY / ¥ / 円
  {
    currency: 'JPY',
    regex: /(?:JPY|¥|￥)\s*([0-9][0-9,]*[0-9]|[0-9])|([0-9][0-9,]*[0-9]|[0-9])\s*円/gi,
  },
  // Plain $ (not preceded by NT / US / CA / AU / HK / SG)
  {
    currency: 'USD',
    regex: /(?<![A-Z])\$\s*([0-9][0-9,.]*[0-9]|[0-9])/gi,
  },
  // Postfix USD / TWD / JPY / GBP
  {
    currency: 'USD',
    regex: /\b([0-9][0-9,.]*[0-9]|[0-9])\s*USD\b/gi,
  },
  {
    currency: 'TWD',
    regex: /\b([0-9][0-9,.]*[0-9]|[0-9])\s*(?:TWD|NTD)\b/gi,
  },
  {
    currency: 'JPY',
    regex: /\b([0-9][0-9,]*[0-9]|[0-9])\s*JPY\b/gi,
  },
];

export function extractAmountAndCurrency(text: string): {
  detectedAmount: string;
  currency: string;
} {
  if (!text || !text.trim()) {
    return { detectedAmount: '', currency: '' };
  }

  const lines = text.split(/\r?\n/);
  const candidates: AmountCandidate[] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx].trim();
    if (!line) continue;

    // Context window includes previous line in case label and value are on adjacent lines
    const prevLine = lineIdx > 0 ? lines[lineIdx - 1].trim() : '';
    const hasTotalLabel = TOTAL_LABEL_RE.test(line) || (prevLine.length < 40 && TOTAL_LABEL_RE.test(prevLine));
    const hasNegativeLabel = NEGATIVE_LABEL_RE.test(line) && !TOTAL_LABEL_RE.test(line);

    for (const pattern of AMOUNT_PATTERNS) {
      pattern.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.regex.exec(line)) !== null) {
        const rawNum = match[1] ?? match[2] ?? '';
        const normalized = normalizeNumericAmount(rawNum, pattern.currency);
        if (!normalized) continue;

        const numericVal = Number(normalized);
        if (!Number.isFinite(numericVal) || numericVal <= 0 || numericVal > 10_000_000) {
          continue;
        }

        let score = 10;
        if (hasTotalLabel) score += 50;
        if (hasNegativeLabel) score -= 25;
        // Prefer lines later in the receipt when scores tie (totals usually appear near the bottom)
        score += (lineIdx / Math.max(lines.length, 1)) * 5;

        candidates.push({
          amount: normalized,
          currency: pattern.currency,
          score,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return { detectedAmount: '', currency: '' };
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // Reject purely negative-labeled candidates (e.g. only "Shipping: $4.99" or "Discount: $5.00")
  if (best.score <= 0) {
    return { detectedAmount: '', currency: '' };
  }

  // If no total label was found AND there are conflicting distinct amounts, leave blank rather than guessing
  if (best.score < 50) {
    const distinctAmounts = new Set(candidates.map((c) => `${c.currency}:${c.amount}`));
    if (distinctAmounts.size > 1) {
      return { detectedAmount: '', currency: '' };
    }
  }

  return {
    detectedAmount: best.amount,
    currency: best.currency,
  };
}

export function normalizeGmailUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  const match = /^(https:\/\/mail\.google\.com\/mail\/u\/\d+\/)#[^/]+(?:\/[^/]+)*\/([A-Za-z0-9_-]{10,})$/.exec(
    trimmed
  );
  if (match) {
    return `${match[1]}#all/${match[2]}`;
  }
  return trimmed;
}

export function parseReceiptMetadata(input: RawEmailInput): ParsedReceiptMetadata {
  const date = parseEmailDate(input.rawDate);
  const vendor = extractVendor(input.from);
  const combinedText = `${input.subject}\n${input.bodyText}`;
  const { detectedAmount, currency } = extractAmountAndCurrency(combinedText);
  const { subtotal, taxAmount, taxId } = extractTaxAndSubtotal(combinedText, currency);
  const category = inferCategoryByRules(vendor, input.subject, input.bodyText);
  const hasOriginalAttachment = input.attachments.some((a) =>
    a.fileName.toLowerCase().endsWith('.pdf')
  );

  return {
    id: input.id,
    date,
    vendor,
    subject: input.subject.trim(),
    detectedAmount,
    subtotal,
    taxAmount,
    currency,
    category,
    taxId,
    analysisSource: 'rules',
    hasOriginalAttachment,
    gmailUrl: normalizeGmailUrl(input.gmailUrl),
  };
}
