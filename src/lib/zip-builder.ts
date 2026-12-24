import JSZip from 'jszip';
import { generateExpenseSummaryCsv } from './csv';
import type {
  BuildZipOptions,
  BuildZipResult,
  CsvSummaryRow,
  ParsedReceiptMetadata,
  ZipReceiptInput,
} from './types';

export const DEFAULT_FILENAME_TEMPLATE = '{YYYY-MM-DD}_{Vendor}_{SanitizedSubject}';

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

export function sanitizeFilenameSegment(input: string, maxLength = 60): string {
  // Replace Windows & macOS illegal filename chars and control characters
  let cleaned = input
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._\s]+|[._\s]+$/g, '');

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).replace(/[._\s]+$/g, '');
  }

  if (!cleaned) {
    return 'Untitled';
  }

  if (WINDOWS_RESERVED_NAMES.has(cleaned.toUpperCase())) {
    return `${cleaned}_file`;
  }

  return cleaned;
}

export function formatReceiptBaseName(
  metadata: ParsedReceiptMetadata,
  template = DEFAULT_FILENAME_TEMPLATE
): string {
  const datePart = metadata.date || 'Undated';
  const vendorPart = sanitizeFilenameSegment(metadata.vendor || 'Unknown', 30);
  const subjectPart = sanitizeFilenameSegment(metadata.subject || 'Receipt', 60);

  const raw = template
    .replace(/\{YYYY-MM-DD\}/g, datePart)
    .replace(/\{Vendor\}/g, vendorPart)
    .replace(/\{SanitizedSubject\}/g, subjectPart);

  return sanitizeFilenameSegment(raw, 110);
}

export function deduplicateFileName(desiredName: string, usedLowerNames: Set<string>): string {
  const dotIdx = desiredName.lastIndexOf('.');
  const hasExt = dotIdx > 0;
  const stem = hasExt ? desiredName.slice(0, dotIdx) : desiredName;
  const ext = hasExt ? desiredName.slice(dotIdx) : '';

  let candidate = `${stem}${ext}`;
  let counter = 2;

  while (usedLowerNames.has(candidate.toLowerCase())) {
    candidate = `${stem}_${counter}${ext}`;
    counter += 1;
  }

  usedLowerNames.add(candidate.toLowerCase());
  return candidate;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function buildTaxPackZip(
  items: ZipReceiptInput[],
  options: BuildZipOptions = {}
): Promise<BuildZipResult> {
  const zip = new JSZip();
  const receiptsFolder = zip.folder('receipts');
  const usedLowerNames = new Set<string>();
  const csvRows: CsvSummaryRow[] = [];
  const fileNames: string[] = [];
  const template = options.filenameTemplate || DEFAULT_FILENAME_TEMPLATE;

  for (const item of items) {
    const baseName = formatReceiptBaseName(item.metadata, template);
    const validAttachments = (item.originalAttachments ?? []).filter(
      (att) => att.bytes && att.bytes.byteLength > 0
    );
    const useOriginal = item.preferOriginalPdf && validAttachments.length > 0;

    if (useOriginal) {
      const savedNames: string[] = [];
      for (const att of validAttachments) {
        const desired = `${baseName}.pdf`;
        const uniqueName = deduplicateFileName(desired, usedLowerNames);
        receiptsFolder?.file(uniqueName, att.bytes);
        savedNames.push(uniqueName);
        fileNames.push(`receipts/${uniqueName}`);
      }

      csvRows.push({
        date: item.metadata.date,
        vendor: item.metadata.vendor,
        subject: item.metadata.subject,
        category: item.metadata.category,
        subtotal: item.metadata.subtotal,
        taxAmount: item.metadata.taxAmount,
        taxId: item.metadata.taxId,
        detectedAmount: item.metadata.detectedAmount,
        currency: item.metadata.currency,
        fileName: savedNames.join('; '),
        hasOriginalAttachment: true,
        gmailUrl: item.metadata.gmailUrl,
      });
    } else if (item.renderedPdfBytes && item.renderedPdfBytes.byteLength > 0) {
      const uniqueName = deduplicateFileName(`${baseName}.pdf`, usedLowerNames);
      receiptsFolder?.file(uniqueName, item.renderedPdfBytes);
      fileNames.push(`receipts/${uniqueName}`);

      csvRows.push({
        date: item.metadata.date,
        vendor: item.metadata.vendor,
        subject: item.metadata.subject,
        category: item.metadata.category,
        subtotal: item.metadata.subtotal,
        taxAmount: item.metadata.taxAmount,
        taxId: item.metadata.taxId,
        detectedAmount: item.metadata.detectedAmount,
        currency: item.metadata.currency,
        fileName: uniqueName,
        hasOriginalAttachment: item.metadata.hasOriginalAttachment,
        gmailUrl: item.metadata.gmailUrl,
      });
    }
  }

  const csvContent = generateExpenseSummaryCsv(
    csvRows,
    options.csvFormat ?? 'standard',
    options.includeProColumns ?? true
  );
  zip.file('00_expense_summary.csv', csvContent);

  if (options.errors && options.errors.length > 0) {
    zip.file('errors.txt', options.errors.join('\r\n') + '\r\n');
  }

  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const exportDate = options.exportDate || getTodayIso();
  return {
    zipFileName: `TaxPack_Gmail_${exportDate}.zip`,
    csvContent,
    fileNames,
    zipBytes,
  };
}
