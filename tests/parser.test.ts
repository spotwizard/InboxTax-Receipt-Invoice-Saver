import { describe, expect, it } from 'vitest';
import {
  buildGmailSearchQuery,
  extractAmountAndCurrency,
  extractVendor,
  normalizeGmailUrl,
  parseEmailDate,
  parseReceiptMetadata,
} from '../src/lib/parser';

describe('parser.ts', () => {
  describe('buildGmailSearchQuery', () => {
    it('builds 2026 Full Year query with subject-scoped multilingual keywords', () => {
      const q = buildGmailSearchQuery({ preset: '2026_full' });
      expect(q).toContain('subject:(receipt OR invoice');
      expect(q).toContain('發票 OR 收據 OR 帳單');
      expect(q).toContain('after:2026/01/01 before:2027/01/01');
    });

    it('builds 2026 Q4 query', () => {
      const q = buildGmailSearchQuery({ preset: '2026_q4' });
      expect(q).toContain('after:2026/10/01 before:2027/01/01');
    });

    it('builds Last 30 Days query deterministically from provided clock', () => {
      const q = buildGmailSearchQuery({
        preset: 'last_30_days',
        now: new Date('2026-04-15T10:00:00Z'),
      });
      expect(q).toContain('after:2026/03/16 before:2026/04/16');
    });

    it('builds inclusive Custom Range query', () => {
      const q = buildGmailSearchQuery({
        preset: 'custom',
        customStart: '2026-01-01',
        customEnd: '2026-01-31',
        keywords: 'invoice OR 發票',
      });
      expect(q).toBe('(invoice OR 發票 after:2026/01/01 before:2026/02/01)');
    });

    it('supports plain-language vendor filter, PDF-only toggle, and full-body toggle', () => {
      const q = buildGmailSearchQuery({
        preset: '2026_full',
        extraKeywords: 'Uber, Amazon Web Services, 高鐵',
        pdfAttachmentOnly: true,
        searchFullBody: true,
      });
      expect(q).not.toContain('subject:(');
      expect(q).toContain('(Uber OR "Amazon Web Services" OR 高鐵)');
      expect(q).toContain('has:attachment filename:pdf');
    });
  });

  describe('parseEmailDate', () => {
    it('parses English, RFC, ISO, and CJK date strings into YYYY-MM-DD', () => {
      expect(parseEmailDate('Jan 15, 2026, 9:41 AM')).toBe('2026-01-15');
      expect(parseEmailDate('Thu, 5 Mar 2026 14:22:00 +0800')).toBe('2026-03-05');
      expect(parseEmailDate('2026-11-08T12:00:00Z')).toBe('2026-11-08');
      expect(parseEmailDate('2026年2月9日 下午3:10')).toBe('2026-02-09');
      expect(parseEmailDate('2026/12/22')).toBe('2026-12-22');
    });

    it('returns empty string for invalid or unparseable dates without guessing', () => {
      expect(parseEmailDate('')).toBe('');
      expect(parseEmailDate('Yesterday')).toBe('');
      expect(parseEmailDate('2026-02-30')).toBe('');
    });
  });

  describe('extractVendor', () => {
    it('cleans noisy sender display names', () => {
      expect(extractVendor('Uber Receipts <noreply@uber.com>')).toBe('Uber');
      expect(extractVendor('"Stripe Billing" <billing@stripe.com>')).toBe('Stripe');
      expect(extractVendor('Amazon Web Services, Inc. <no-reply@aws.amazon.com>')).toBe(
        'Amazon Web Services'
      );
    });

    it('falls back to capitalized domain when display name is missing', () => {
      expect(extractVendor('noreply@mail.figma.com')).toBe('Figma');
      expect(extractVendor('<invoices@vercel.com>')).toBe('Vercel');
    });
  });

  describe('extractAmountAndCurrency', () => {
    it('extracts USD amount with $ symbol', () => {
      const res = extractAmountAndCurrency('Subtotal: $18.00\nTax: $1.99\nTotal: $19.99');
      expect(res).toEqual({ detectedAmount: '19.99', currency: 'USD' });
    });

    it('extracts TWD amount with NT$ symbol', () => {
      const res = extractAmountAndCurrency('電子發票通知\n實付金額：NT$1,250');
      expect(res).toEqual({ detectedAmount: '1250', currency: 'TWD' });
    });

    it('extracts EUR amount with European decimal comma (€45,00)', () => {
      const res = extractAmountAndCurrency('Rechnung Nr. 1042\nTotal: €45,00');
      expect(res).toEqual({ detectedAmount: '45.00', currency: 'EUR' });
    });

    it('extracts explicit USD prefix (USD 120.00)', () => {
      const res = extractAmountAndCurrency('Invoice #889\nAmount Paid: USD 120.00');
      expect(res).toEqual({ detectedAmount: '120.00', currency: 'USD' });
    });

    it('extracts Japanese Yen receipt amount (¥3,200)', () => {
      const res = extractAmountAndCurrency('領収書\n合計 ¥3,200');
      expect(res).toEqual({ detectedAmount: '3200', currency: 'JPY' });
    });

    it('leaves amount blank when multiple ambiguous prices appear with no total label', () => {
      const res = extractAmountAndCurrency('Plan A is $10.00 and Plan B is $29.00');
      expect(res).toEqual({ detectedAmount: '', currency: '' });
    });

    it('leaves amount blank when only negative-labeled amounts appear (e.g. Shipping or Discount)', () => {
      expect(extractAmountAndCurrency('Shipping: $4.99')).toEqual({
        detectedAmount: '',
        currency: '',
      });
      expect(extractAmountAndCurrency('運費：NT$60')).toEqual({
        detectedAmount: '',
        currency: '',
      });
    });

    it('returns empty strings when no amount exists', () => {
      expect(extractAmountAndCurrency('Thank you for verifying your email.')).toEqual({
        detectedAmount: '',
        currency: '',
      });
    });
  });

  describe('normalizeGmailUrl', () => {
    it('shortens long Gmail search thread URLs to canonical #all/<threadId> links', () => {
      const longUrl =
        'https://mail.google.com/mail/u/0/#search/((receipt+OR+invoice)+after%3A2026%2F01%2F01)/FMfcgzQhVrDsCZsrMpvZzxwWGLqsWbSD';
      expect(normalizeGmailUrl(longUrl)).toBe(
        'https://mail.google.com/mail/u/0/#all/FMfcgzQhVrDsCZsrMpvZzxwWGLqsWbSD'
      );
    });

    it('preserves non-matching URLs unchanged', () => {
      expect(normalizeGmailUrl('https://mail.google.com/mail/u/0/#inbox/msg-1')).toBe(
        'https://mail.google.com/mail/u/0/#inbox/msg-1'
      );
    });
  });

  describe('parseReceiptMetadata', () => {
    it('combines all fields and detects PDF attachment flag', () => {
      const meta = parseReceiptMetadata({
        id: 'msg-1',
        from: 'Figma Billing <billing@figma.com>',
        subject: 'Your Figma Invoice #1234',
        rawDate: 'Feb 10, 2026, 8:00 AM',
        bodyText: 'Thank you!\nAmount Paid: $15.00',
        bodyHtml: '<p>Amount Paid: $15.00</p>',
        gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/msg-1',
        attachments: [{ fileName: 'Invoice-1234.PDF', downloadUrl: 'https://mail.google.com/a' }],
      });

      expect(meta).toEqual({
        id: 'msg-1',
        date: '2026-02-10',
        vendor: 'Figma',
        subject: 'Your Figma Invoice #1234',
        detectedAmount: '15.00',
        subtotal: '',
        taxAmount: '',
        currency: 'USD',
        category: 'Software & SaaS',
        taxId: '',
        analysisSource: 'rules',
        hasOriginalAttachment: true,
        gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/msg-1',
      });
    });
  });
});
