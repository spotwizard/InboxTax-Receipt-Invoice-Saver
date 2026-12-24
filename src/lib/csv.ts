import type { CsvFormatPreset, CsvSummaryRow } from './types';

export const UTF8_BOM = '\uFEFF';

export const BASIC_CSV_HEADERS = [
  'Date',
  'Vendor',
  'Subject',
  'Detected_Amount',
  'Currency',
  'File_Name',
  'Has_Original_Attachment',
  'Gmail_URL',
] as const;

export const CSV_HEADERS = [
  'Date',
  'Vendor',
  'Subject',
  'Category',
  'Subtotal',
  'Tax_Amount',
  'Detected_Amount',
  'Currency',
  'Tax_ID',
  'File_Name',
  'Has_Original_Attachment',
  'Gmail_URL',
] as const;

export const QUICKBOOKS_CSV_HEADERS = [
  'Date',
  'Description',
  'Amount',
  'Currency',
  'Category',
  'Vendor',
  'Tax',
  'File_Name',
] as const;

export const TAIWAN_TAX_CSV_HEADERS = [
  '日期',
  '廠商',
  '統一編號',
  '品名主旨',
  '費用類別',
  '未稅金額',
  '稅額',
  '總金額',
  '幣別',
  '檔案名稱',
  '原始附件',
  'Gmail連結',
] as const;

export function escapeCsvField(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateExpenseSummaryCsv(
  rows: CsvSummaryRow[],
  format: CsvFormatPreset = 'standard',
  includeProColumns = true
): string {
  if (!includeProColumns) {
    const headerLine = BASIC_CSV_HEADERS.join(',');
    const dataLines = rows.map((row) =>
      [
        row.date,
        row.vendor,
        row.subject,
        row.detectedAmount,
        row.currency,
        row.fileName,
        row.hasOriginalAttachment ? 'Yes' : 'No',
        row.gmailUrl,
      ]
        .map(escapeCsvField)
        .join(',')
    );
    return UTF8_BOM + [headerLine, ...dataLines].join('\r\n') + '\r\n';
  }

  if (format === 'quickbooks') {
    const headerLine = QUICKBOOKS_CSV_HEADERS.join(',');
    const dataLines = rows.map((row) =>
      [
        row.date,
        `${row.vendor}${row.subject ? ` - ${row.subject}` : ''}`,
        row.detectedAmount,
        row.currency,
        row.category ?? 'Other',
        row.vendor,
        row.taxAmount ?? '',
        row.fileName,
      ]
        .map(escapeCsvField)
        .join(',')
    );
    return UTF8_BOM + [headerLine, ...dataLines].join('\r\n') + '\r\n';
  }

  if (format === 'taiwan_tax') {
    const headerLine = TAIWAN_TAX_CSV_HEADERS.join(',');
    const dataLines = rows.map((row) =>
      [
        row.date,
        row.vendor,
        row.taxId ?? '',
        row.subject,
        row.category ?? 'Other',
        row.subtotal ?? '',
        row.taxAmount ?? '',
        row.detectedAmount,
        row.currency,
        row.fileName,
        row.hasOriginalAttachment ? '是' : '否',
        row.gmailUrl,
      ]
        .map(escapeCsvField)
        .join(',')
    );
    return UTF8_BOM + [headerLine, ...dataLines].join('\r\n') + '\r\n';
  }

  const headerLine = CSV_HEADERS.join(',');
  const dataLines = rows.map((row) =>
    [
      row.date,
      row.vendor,
      row.subject,
      row.category ?? 'Other',
      row.subtotal ?? '',
      row.taxAmount ?? '',
      row.detectedAmount,
      row.currency,
      row.taxId ?? '',
      row.fileName,
      row.hasOriginalAttachment ? 'Yes' : 'No',
      row.gmailUrl,
    ]
      .map(escapeCsvField)
      .join(',')
  );

  return UTF8_BOM + [headerLine, ...dataLines].join('\r\n') + '\r\n';
}
