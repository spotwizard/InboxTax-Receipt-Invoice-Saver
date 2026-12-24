export type DateRangePreset = '2026_full' | '2026_q4' | 'last_30_days' | 'custom';

export type ExpenseCategory =
  | 'Software & SaaS'
  | 'Cloud & Hosting'
  | 'Travel & Transport'
  | 'Meals & Dining'
  | 'Office & Hardware'
  | 'Marketing & Ads'
  | 'Utilities & Telecom'
  | 'Professional Services'
  | 'Other';

export type CsvFormatPreset = 'standard' | 'quickbooks' | 'taiwan_tax';

export type LocalAiAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export interface SearchQueryOptions {
  preset: DateRangePreset;
  customStart?: string; // YYYY-MM-DD
  customEnd?: string;   // YYYY-MM-DD
  keywords?: string;
  extraKeywords?: string;       // Plain comma/space-separated vendor or terms (e.g. "Uber, AWS")
  pdfAttachmentOnly?: boolean;  // Appends has:attachment filename:pdf
  searchFullBody?: boolean;     // When false (default), scopes receipt terms to subject:
  now?: Date;
}

export interface ReceiptAttachmentMeta {
  fileName: string;
  downloadUrl: string;
  bytes?: Uint8Array;
}

export interface RawEmailInput {
  id: string;
  from: string;
  subject: string;
  rawDate: string;
  bodyText: string;
  bodyHtml: string;
  gmailUrl: string;
  attachments: ReceiptAttachmentMeta[];
}

export interface ParsedReceiptMetadata {
  id: string;
  date: string;           // YYYY-MM-DD or ''
  vendor: string;
  subject: string;
  detectedAmount: string; // normalized numeric string or ''
  subtotal?: string;      // normalized numeric string or ''
  taxAmount?: string;     // normalized numeric string or ''
  currency: string;       // USD | EUR | GBP | TWD | JPY | ''
  category?: ExpenseCategory;
  taxId?: string;         // Taiwan 8-digit 統一編號 or EU VAT ID
  analysisSource?: 'local-ai' | 'rules';
  hasOriginalAttachment: boolean;
  gmailUrl: string;
}

export interface CsvSummaryRow {
  date: string;
  vendor: string;
  subject: string;
  category?: ExpenseCategory;
  subtotal?: string;
  taxAmount?: string;
  taxId?: string;
  detectedAmount: string;
  currency: string;
  fileName: string;
  hasOriginalAttachment: boolean;
  gmailUrl: string;
}

export interface ZipReceiptInput {
  metadata: ParsedReceiptMetadata;
  renderedPdfBytes?: Uint8Array;
  originalAttachments?: Array<{
    fileName: string;
    bytes: Uint8Array;
  }>;
  preferOriginalPdf: boolean;
}

export interface BuildZipOptions {
  exportDate?: string;       // YYYY-MM-DD
  filenameTemplate?: string; // Pro custom template
  csvFormat?: CsvFormatPreset;
  includeProColumns?: boolean;
  errors?: string[];
}

export interface BuildZipResult {
  zipFileName: string;
  csvContent: string;
  fileNames: string[];
  zipBytes: Uint8Array;
}

export type QueueStatus = 'idle' | 'running' | 'paused' | 'cancelled' | 'completed';

export interface QueueErrorEntry {
  itemId: string;
  subject: string;
  reason: string;
}

export interface QueueProgress {
  status: QueueStatus;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentSubject: string;
  errors: QueueErrorEntry[];
}

export interface LicenseState {
  isPro: boolean;
  licenseKey: string;
  instanceId: string;
  verifiedAt: string;
}

export interface QuotaCheckResult {
  allowedCount: number;
  maxPerBatch: number;
  needsUpgrade: boolean;
  blocked: boolean;
}
