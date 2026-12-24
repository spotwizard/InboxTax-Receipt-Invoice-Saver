import { describe, expect, it } from 'vitest';
import {
  buildReceiptAnalysisPrompt,
  extractTaxAndSubtotal,
  inferCategoryByRules,
  mergeReceiptAnalysis,
  parseLocalAiJsonResponse,
} from '../src/lib/analyzer';

describe('analyzer.ts', () => {
  describe('extractTaxAndSubtotal', () => {
    it('extracts English subtotal and sales tax', () => {
      const res = extractTaxAndSubtotal('Subtotal: $18.00\nSales Tax: $1.99\nTotal: $19.99', 'USD');
      expect(res).toEqual({ subtotal: '18.00', taxAmount: '1.99', taxId: '' });
    });

    it('extracts Taiwan subtotal, business tax, and 8-digit 統一編號', () => {
      const res = extractTaxAndSubtotal(
        '賣方統編：24581920\n未稅金額：NT$1,190\n營業稅：NT$60\n實付金額：NT$1,250',
        'TWD'
      );
      expect(res).toEqual({ subtotal: '1190', taxAmount: '60', taxId: '24581920' });
    });

    it('extracts European comma-decimal subtotal, VAT, and VAT ID', () => {
      const res = extractTaxAndSubtotal(
        'VAT ID: IE9876543A\nSubtotal: €37,50\nVAT (20%): €7,50\nTotal: €45,00',
        'EUR'
      );
      expect(res).toEqual({ subtotal: '37.50', taxAmount: '7.50', taxId: 'IE9876543A' });
    });

    it('returns empty strings when no tax/subtotal lines exist', () => {
      expect(extractTaxAndSubtotal('Thanks for your order!', 'USD')).toEqual({
        subtotal: '',
        taxAmount: '',
        taxId: '',
      });
    });
  });

  describe('inferCategoryByRules', () => {
    it('classifies common SaaS, cloud, travel, dining, and ads vendors accurately', () => {
      expect(inferCategoryByRules('AWS', 'Monthly invoice', 'EC2 hosting')).toBe('Cloud & Hosting');
      expect(inferCategoryByRules('Figma', 'Your Figma Invoice', 'Professional plan')).toBe(
        'Software & SaaS'
      );
      expect(inferCategoryByRules('Uber', 'Your Thursday trip', 'Ride fare')).toBe(
        'Travel & Transport'
      );
      expect(inferCategoryByRules('Uber Eats', 'Your lunch order', 'Delivery')).toBe(
        'Meals & Dining'
      );
      expect(inferCategoryByRules('Shutterstock', 'Subscription invoice', 'Stock assets')).toBe(
        'Marketing & Ads'
      );
      expect(
        inferCategoryByRules('Riley Zendars', '電子發票通知 - 2026年12月雲端主機帳單', '')
      ).toBe('Cloud & Hosting');
      expect(inferCategoryByRules('中華電信電子發票', '115年12月電子發票通知函', '')).toBe(
        'Utilities & Telecom'
      );
      expect(inferCategoryByRules('Random Shop', 'Thank you', 'Hello world')).toBe('Other');
    });
  });

  describe('parseLocalAiJsonResponse & mergeReceiptAnalysis', () => {
    it('parses fenced JSON and validates enum category and numbers', () => {
      const parsed = parseLocalAiJsonResponse(
        '```json\n{"category":"Software & SaaS","total":"19.99","subtotal":"18.00","tax":"1.99","currency":"USD","taxId":"12345678"}\n```'
      );
      expect(parsed).toEqual({
        category: 'Software & SaaS',
        total: '19.99',
        subtotal: '18.00',
        taxAmount: '1.99',
        currency: 'USD',
        taxId: '12345678',
      });
    });

    it('returns null safely for malformed output', () => {
      expect(parseLocalAiJsonResponse('not json at all')).toBeNull();
      expect(parseLocalAiJsonResponse('')).toBeNull();
    });

    it('merges local AI enrichment without clobbering valid regex fields', () => {
      const base = {
        id: '1',
        date: '2026-03-01',
        vendor: 'Unknown Co',
        subject: 'Invoice',
        detectedAmount: '100.00',
        subtotal: '',
        taxAmount: '',
        currency: 'USD',
        category: 'Other' as const,
        taxId: '',
        analysisSource: 'rules' as const,
        hasOriginalAttachment: false,
        gmailUrl: 'https://mail.google.com/mail/u/0/#all/abc',
      };

      const merged = mergeReceiptAnalysis(base, {
        category: 'Professional Services',
        subtotal: '90.00',
        taxAmount: '10.00',
      });

      expect(merged.detectedAmount).toBe('100.00');
      expect(merged.subtotal).toBe('90.00');
      expect(merged.taxAmount).toBe('10.00');
      expect(merged.category).toBe('Professional Services');
      expect(merged.analysisSource).toBe('local-ai');
    });

    it('builds a bounded prompt including vendor and subject', () => {
      const prompt = buildReceiptAnalysisPrompt({
        vendor: 'Figma',
        subject: 'Invoice #1',
        bodyText: 'A'.repeat(5000),
        detectedAmount: '15.00',
        currency: 'USD',
      });
      expect(prompt).toContain('Vendor: Figma');
      expect(prompt.length).toBeLessThan(3000);
    });
  });
});
