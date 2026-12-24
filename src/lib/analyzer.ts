import type { ExpenseCategory, ParsedReceiptMetadata } from './types';

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'Software & SaaS',
  'Cloud & Hosting',
  'Travel & Transport',
  'Meals & Dining',
  'Office & Hardware',
  'Marketing & Ads',
  'Utilities & Telecom',
  'Professional Services',
  'Other',
] as const;

export const RECEIPT_AI_JSON_SCHEMA = {
  type: 'object',
  properties: {
    category: {
      type: 'string',
      enum: [...EXPENSE_CATEGORIES],
    },
    total: { type: 'string' },
    subtotal: { type: 'string' },
    tax: { type: 'string' },
    currency: { type: 'string' },
    taxId: { type: 'string' },
  },
  required: ['category'],
  additionalProperties: false,
} as const;

export interface TaxBreakdownResult {
  subtotal: string;
  taxAmount: string;
  taxId: string;
}

export interface LocalAiEnrichment {
  category?: ExpenseCategory;
  total?: string;
  subtotal?: string;
  taxAmount?: string;
  currency?: string;
  taxId?: string;
}

const SUBTOTAL_LINE_RE = /(subtotal|sub-total|net\s*amount|小計|未稅金額|銷售額|税抜)/i;
const TAX_LINE_RE = /(sales\s*tax|\btax\b|\bvat\b|\bgst\b|營業稅|稅額|消費税)/i;
const TW_TAX_ID_RE = /(?:統一編號|統編|買受人統編|賣方統編)\s*[:：#]?\s*(\d{8})\b/;
const EU_VAT_ID_RE = /\bVAT(?:\s*ID|\s*No\.?|\s*Number)?\s*[:#]?\s*([A-Z]{2}[A-Z0-9]{8,12})\b/i;

const INLINE_AMOUNT_RE =
  /(?:NT\$|NTD|TWD|US\$|USD|EUR|€|GBP|£|JPY|¥|￥|\$)\s*([0-9][0-9,.]*[0-9]|[0-9])|([0-9][0-9,.]*[0-9]|[0-9])\s*(?:€|EUR|USD|TWD|NTD|JPY|円)\b/i;

function normalizeExtractedNumber(raw: string, currency: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return '';

  // European comma decimal: 37,50 or 1.234,56
  if (/^\d{1,3}(?:\.\d{3})*,\d{2}$/.test(cleaned) || /^\d+,\d{2}$/.test(cleaned)) {
    const num = Number(cleaned.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(num) && num >= 0 ? num.toFixed(2) : '';
  }

  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(cleaned) || /^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    const normalized = cleaned.replace(/,/g, '');
    const num = Number(normalized);
    if (!Number.isFinite(num) || num < 0) return '';
    if (currency === 'JPY' || currency === 'TWD') {
      return Number.isInteger(num) ? String(num) : num.toFixed(2);
    }
    return normalized.includes('.') ? num.toFixed(2) : String(num);
  }

  return '';
}

function extractFirstAmountFromLine(line: string, currency: string): string {
  const match = INLINE_AMOUNT_RE.exec(line);
  if (!match) return '';
  const rawNum = match[1] ?? match[2] ?? '';
  return normalizeExtractedNumber(rawNum, currency);
}

export function extractTaxAndSubtotal(text: string, currency = ''): TaxBreakdownResult {
  if (!text || !text.trim()) {
    return { subtotal: '', taxAmount: '', taxId: '' };
  }

  let subtotal = '';
  let taxAmount = '';

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!subtotal && SUBTOTAL_LINE_RE.test(line)) {
      const val = extractFirstAmountFromLine(line, currency);
      if (val) subtotal = val;
    }

    if (!taxAmount && TAX_LINE_RE.test(line) && !SUBTOTAL_LINE_RE.test(line)) {
      const val = extractFirstAmountFromLine(line, currency);
      if (val) taxAmount = val;
    }
  }

  let taxId = '';
  const twMatch = TW_TAX_ID_RE.exec(text);
  if (twMatch) {
    taxId = twMatch[1];
  } else {
    const euMatch = EU_VAT_ID_RE.exec(text);
    if (euMatch) taxId = euMatch[1].toUpperCase();
  }

  return { subtotal, taxAmount, taxId };
}

const CATEGORY_RULES: Array<{ category: ExpenseCategory; pattern: RegExp }> = [
  {
    category: 'Cloud & Hosting',
    pattern:
      /\b(aws|amazon web services|google cloud|gcp|azure|vercel|netlify|cloudflare|digitalocean|linode|heroku|supabase|fly\.io|render|godaddy|namecheap|cloudhost|hosting|server|domain)\b|雲端主機|主機月租|網域|雲端/i,
  },
  {
    category: 'Software & SaaS',
    pattern:
      /\b(figma|github|gitlab|notion|slack|linear|openai|anthropic|claude|cursor|adobe|dropbox|zoom|atlassian|jira|stripe|lemonsqueezy|1password|microsoft 365|google workspace|eleven\s*labs|subscription|saas|license|software)\b|軟體|訂閱/i,
  },
  {
    category: 'Travel & Transport',
    pattern:
      /\b(uber(?!\s*eats)|lyft|grab|airbnb|booking\.com|expedia|agoda|airline|flight|hotel|train|railway|trip|ride|parking|toll)\b|高鐵|台鐵|機票|飯店|住宿|車資|乘車/i,
  },
  {
    category: 'Meals & Dining',
    pattern:
      /\b(uber\s*eats|doordash|deliveroo|foodpanda|starbucks|cafe|coffee|restaurant|dining|bakery|lunch|dinner)\b|餐飲|餐廳|咖啡|外送/i,
  },
  {
    category: 'Marketing & Ads',
    pattern:
      /\b(google ads|meta ads|facebook ads|linkedin ads|shutterstock|getty|mailchimp|convertkit|hubspot|semrush|ahrefs|advertising|campaign)\b|廣告|行銷/i,
  },
  {
    category: 'Office & Hardware',
    pattern:
      /\b(apple store|amazon\.co|best buy|dell|lenovo|logitech|ikea|staples|office depot|hardware|laptop|monitor|keyboard|stationery|pchome|momo)\b|辦公|設備|硬體/i,
  },
  {
    category: 'Utilities & Telecom',
    pattern:
      /\b(at&t|verizon|t-mobile|vodafone|comcast|electric|water bill|internet bill|telecom|mobile plan)\b|中華電信|台灣大哥大|遠傳|電費|水費|網路費|電信/i,
  },
  {
    category: 'Professional Services',
    pattern:
      /\b(accounting|accountant|cpa|legal|attorney|lawyer|consulting|consultant|advisory|audit)\b|會計師|律師|顧問|法務/i,
  },
];

export function inferCategoryByRules(
  vendor: string,
  subject: string,
  bodyText: string
): ExpenseCategory {
  // Match vendor name first so generic words like "subscription" in subject don't override vendor category
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(vendor)) {
      return rule.category;
    }
  }
  const combined = `${subject}\n${bodyText.slice(0, 1000)}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(combined)) {
      return rule.category;
    }
  }
  return 'Other';
}

export function buildReceiptAnalysisPrompt(input: {
  vendor: string;
  subject: string;
  bodyText: string;
  detectedAmount: string;
  currency: string;
}): string {
  const snippet = input.bodyText.replace(/\s+/g, ' ').trim().slice(0, 2200);
  return [
    'Extract bookkeeping metadata from this receipt email as strict JSON.',
    `Allowed categories: ${EXPENSE_CATEGORIES.join(', ')}.`,
    'Rules: Return empty string "" for any numeric field or taxId you cannot verify in the text. Never guess numbers.',
    `Vendor: ${input.vendor}`,
    `Subject: ${input.subject}`,
    `Regex Hint: amount=${input.detectedAmount || 'none'}, currency=${input.currency || 'none'}`,
    `Body: ${snippet}`,
  ].join('\n');
}

const VALID_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'TWD', 'JPY']);

function sanitizeAiNumber(val: unknown, currency: string): string {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return currency === 'JPY' || currency === 'TWD' ? String(Math.round(val)) : val.toFixed(2);
  }
  if (typeof val !== 'string') return '';
  const stripped = val.replace(/[^0-9.,]/g, '');
  return normalizeExtractedNumber(stripped, currency);
}

export function parseLocalAiJsonResponse(rawText: string): LocalAiEnrichment | null {
  if (!rawText || !rawText.trim()) return null;

  // Strip optional markdown ```json ... ``` wrapper
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx === -1 || endIdx <= startIdx) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1)) as Record<string, unknown>;
    const currencyRaw = typeof parsed.currency === 'string' ? parsed.currency.trim().toUpperCase() : '';
    const currency = VALID_CURRENCIES.has(currencyRaw) ? currencyRaw : '';

    const categoryRaw = typeof parsed.category === 'string' ? parsed.category.trim() : '';
    const category = EXPENSE_CATEGORIES.find(
      (c) => c.toLowerCase() === categoryRaw.toLowerCase()
    );

    const total = sanitizeAiNumber(parsed.total, currency);
    const subtotal = sanitizeAiNumber(parsed.subtotal, currency);
    const taxAmount = sanitizeAiNumber(parsed.tax, currency);
    const taxId =
      typeof parsed.taxId === 'string' && /^[A-Z0-9-]{6,16}$/i.test(parsed.taxId.trim())
        ? parsed.taxId.trim().toUpperCase()
        : '';

    return {
      category,
      total: total || undefined,
      subtotal: subtotal || undefined,
      taxAmount: taxAmount || undefined,
      currency: currency || undefined,
      taxId: taxId || undefined,
    };
  } catch {
    return null;
  }
}

export function mergeReceiptAnalysis(
  base: ParsedReceiptMetadata,
  aiResult: LocalAiEnrichment | null
): ParsedReceiptMetadata {
  if (!aiResult) {
    return {
      ...base,
      analysisSource: base.analysisSource ?? 'rules',
    };
  }

  return {
    ...base,
    detectedAmount: base.detectedAmount || aiResult.total || '',
    currency: base.currency || aiResult.currency || '',
    subtotal: base.subtotal || aiResult.subtotal || '',
    taxAmount: base.taxAmount || aiResult.taxAmount || '',
    taxId: base.taxId || aiResult.taxId || '',
    category: aiResult.category && aiResult.category !== 'Other'
      ? aiResult.category
      : base.category ?? aiResult.category ?? 'Other',
    analysisSource: 'local-ai',
  };
}
