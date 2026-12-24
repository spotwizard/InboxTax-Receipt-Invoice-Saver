import { describe, expect, it } from 'vitest';
import { escapeCsvField, generateExpenseSummaryCsv, UTF8_BOM } from '../src/lib/csv';

describe('csv.ts', () => {
  it('prepends UTF-8 BOM and outputs enriched standard accountant columns', () => {
    const csv = generateExpenseSummaryCsv([
      {
        date: '2026-01-15',
        vendor: 'Uber',
        subject: 'Your trip receipt',
        category: 'Travel & Transport',
        subtotal: '16.50',
        taxAmount: '3.49',
        taxId: '',
        detectedAmount: '19.99',
        currency: 'USD',
        fileName: '2026-01-15_Uber_Your_trip_receipt.pdf',
        hasOriginalAttachment: false,
        gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/abc123',
      },
    ]);

    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'Date,Vendor,Subject,Category,Subtotal,Tax_Amount,Detected_Amount,Currency,Tax_ID,File_Name,Has_Original_Attachment,Gmail_URL'
    );
    expect(lines[1]).toBe(
      '2026-01-15,Uber,Your trip receipt,Travel & Transport,16.50,3.49,19.99,USD,,2026-01-15_Uber_Your_trip_receipt.pdf,No,https://mail.google.com/mail/u/0/#inbox/abc123'
    );
  });

  it('properly escapes commas, double quotes, and newlines per RFC 4180', () => {
    expect(escapeCsvField('Invoice, "Pro" Plan')).toBe('"Invoice, ""Pro"" Plan"');
    expect(escapeCsvField('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');

    const csv = generateExpenseSummaryCsv([
      {
        date: '2026-02-01',
        vendor: 'Acme, Inc.',
        subject: 'Receipt for "Annual" Plan, 2026',
        category: 'Software & SaaS',
        detectedAmount: '120.00',
        currency: 'USD',
        fileName: '2026-02-01_Acme_Inc_Receipt.pdf',
        hasOriginalAttachment: true,
        gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/xyz',
      },
    ]);

    expect(csv).toContain('"Acme, Inc."');
    expect(csv).toContain('"Receipt for ""Annual"" Plan, 2026"');
    expect(csv).toContain(',Yes,');
  });

  it('supports QuickBooks and Taiwan Tax CSV formats with UTF-8 BOM', () => {
    const row = {
      date: '2026-02-18',
      vendor: 'CloudHost Taiwan',
      subject: '雲端主機月費',
      category: 'Cloud & Hosting' as const,
      subtotal: '1190',
      taxAmount: '60',
      taxId: '24581920',
      detectedAmount: '1250',
      currency: 'TWD',
      fileName: '2026-02-18_CloudHost_Taiwan.pdf',
      hasOriginalAttachment: false,
      gmailUrl: 'https://mail.google.com/mail/u/0/#all/abc',
    };

    const qb = generateExpenseSummaryCsv([row], 'quickbooks');
    expect(qb.startsWith(UTF8_BOM)).toBe(true);
    expect(qb).toContain('Date,Description,Amount,Currency,Category,Vendor,Tax,File_Name');
    expect(qb).toContain('CloudHost Taiwan - 雲端主機月費,1250,TWD,Cloud & Hosting');

    const tw = generateExpenseSummaryCsv([row], 'taiwan_tax');
    expect(tw.startsWith(UTF8_BOM)).toBe(true);
    expect(tw).toContain('日期,廠商,統一編號,品名主旨,費用類別,未稅金額,稅額,總金額,幣別,檔案名稱,原始附件,Gmail連結');
    expect(tw).toContain('2026-02-18,CloudHost Taiwan,24581920,雲端主機月費,Cloud & Hosting,1190,60,1250,TWD');

    const basicFree = generateExpenseSummaryCsv([row], 'standard', false);
    expect(basicFree.startsWith(UTF8_BOM)).toBe(true);
    expect(basicFree).toContain(
      'Date,Vendor,Subject,Detected_Amount,Currency,File_Name,Has_Original_Attachment,Gmail_URL'
    );
    expect(basicFree).not.toContain('Cloud & Hosting');
    expect(basicFree).not.toContain('24581920');
  });
});
