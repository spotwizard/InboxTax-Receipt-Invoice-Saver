import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  buildTaxPackZip,
  deduplicateFileName,
  formatReceiptBaseName,
  sanitizeFilenameSegment,
} from '../src/lib/zip-builder';
import { UTF8_BOM } from '../src/lib/csv';

describe('zip-builder.ts', () => {
  it('sanitizes Windows/macOS illegal characters and reserved device names', () => {
    expect(sanitizeFilenameSegment('Inv/2026\\01: *? "A" <B> | C')).toBe('Inv_2026_01_A_B_C');
    expect(sanitizeFilenameSegment('CON')).toBe('CON_file');
    expect(sanitizeFilenameSegment('   ...   ')).toBe('Untitled');
  });

  it('deduplicates colliding filenames case-insensitively with _2, _3 suffixes', () => {
    const used = new Set<string>();
    expect(deduplicateFileName('2026-01-15_Uber_Receipt.pdf', used)).toBe(
      '2026-01-15_Uber_Receipt.pdf'
    );
    expect(deduplicateFileName('2026-01-15_uber_receipt.pdf', used)).toBe(
      '2026-01-15_uber_receipt_2.pdf'
    );
    expect(deduplicateFileName('2026-01-15_Uber_Receipt.pdf', used)).toBe(
      '2026-01-15_Uber_Receipt_3.pdf'
    );
  });

  it('supports Pro custom filename templates', () => {
    const base = formatReceiptBaseName(
      {
        id: '1',
        date: '2026-03-20',
        vendor: 'Stripe',
        subject: 'March Invoice',
        detectedAmount: '49.00',
        currency: 'USD',
        hasOriginalAttachment: false,
        gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/1',
      },
      '{Vendor}_{YYYY-MM-DD}'
    );
    expect(base).toBe('Stripe_2026-03-20');
  });

  it('builds a valid ZIP with 00_expense_summary.csv, deduplicated PDFs, original PDF preference, and errors.txt', async () => {
    const fakePdfA = new TextEncoder().encode('%PDF-1.4 rendered A');
    const fakePdfOrig = new TextEncoder().encode('%PDF-1.4 original attachment');

    const result = await buildTaxPackZip(
      [
        {
          metadata: {
            id: '1',
            date: '2026-01-10',
            vendor: 'Uber',
            subject: 'Trip Receipt',
            detectedAmount: '19.99',
            currency: 'USD',
            hasOriginalAttachment: false,
            gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/1',
          },
          renderedPdfBytes: fakePdfA,
          preferOriginalPdf: true,
        },
        {
          metadata: {
            id: '2',
            date: '2026-01-10',
            vendor: 'Uber',
            subject: 'Trip Receipt',
            detectedAmount: '24.50',
            currency: 'USD',
            hasOriginalAttachment: true,
            gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/2',
          },
          renderedPdfBytes: fakePdfA,
          originalAttachments: [{ fileName: 'uber-receipt.pdf', bytes: fakePdfOrig }],
          preferOriginalPdf: true,
        },
      ],
      {
        exportDate: '2026-04-01',
        errors: ['[msg-9] Slow Receipt — Timeout after 8000ms'],
      }
    );

    expect(result.zipFileName).toBe('TaxPack_Gmail_2026-04-01.zip');

    const loaded = await JSZip.loadAsync(result.zipBytes);
    const csvText = await loaded.file('00_expense_summary.csv')?.async('string');
    expect(csvText?.startsWith(UTF8_BOM)).toBe(true);
    expect(csvText).toContain('2026-01-10_Uber_Trip_Receipt.pdf');
    expect(csvText).toContain('2026-01-10_Uber_Trip_Receipt_2.pdf');

    const secondPdfBytes = await loaded
      .file('receipts/2026-01-10_Uber_Trip_Receipt_2.pdf')
      ?.async('uint8array');
    expect(new TextDecoder().decode(secondPdfBytes)).toBe('%PDF-1.4 original attachment');

    const errText = await loaded.file('errors.txt')?.async('string');
    expect(errText).toContain('Timeout after 8000ms');
  });
});
