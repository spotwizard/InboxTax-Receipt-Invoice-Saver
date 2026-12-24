import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { parseReceiptMetadata } from '../src/lib/parser';
import { UTF8_BOM } from '../src/lib/csv';
import { buildTaxPackZip } from '../src/lib/zip-builder';
import type { RawEmailInput, ZipReceiptInput } from '../src/lib/types';
import { renderTextFallbackPdf } from '../src/content/pdf-renderer';

function createSampleOriginalPdf(title: string, amount: string): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text(title, 20, 25);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(12);
  pdf.text(`Original PDF Attachment (Desensitized Fixture)`, 20, 38);
  pdf.text(`Total: ${amount}`, 20, 48);
  return new Uint8Array(pdf.output('arraybuffer'));
}

const FIXTURES: RawEmailInput[] = [
  {
    id: 'fixture-1',
    from: 'Uber Receipts <noreply@uber.com>',
    subject: 'Your Thursday afternoon trip with Uber',
    rawDate: 'Jan 15, 2026, 2:14 PM',
    bodyText: 'Thanks for riding, Alex.\nTrip fare: $16.50\nTip: $3.49\nTotal: $19.99',
    bodyHtml: '',
    gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/fixture-1',
    attachments: [],
  },
  {
    id: 'fixture-2',
    from: 'CloudHost Taiwan Billing <billing@cloudhost.tw>',
    subject: '2026年2月電子發票通知, "雲端主機方案"',
    rawDate: '2026年2月18日 上午10:05',
    bodyText: '親愛的客戶您好，\n賣方統編：24581920\n本期帳單明細：\n未稅金額：NT$1,190\n營業稅：NT$60\n實付金額：NT$1,250',
    bodyHtml:
      '<table><tr><th>項目</th><th>金額</th></tr><tr><td>主機月租費</td><td>NT$1,190</td></tr><tr><td>營業稅</td><td>NT$60</td></tr><tr><td><b>實付金額</b></td><td><b>NT$1,250</b></td></tr></table>',
    gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/fixture-2',
    attachments: [],
  },
  {
    id: 'fixture-3',
    from: 'Figma Billing <billing@figma.com>',
    subject: 'Invoice #EU-2026-0091: Professional Plan',
    rawDate: 'Thu, 5 Mar 2026 09:30:00 +0100',
    bodyText: 'Figma Europe Invoice\nVAT ID: IE9876543A\nSubtotal: €37,50\nVAT (20%): €7,50\nInvoice Total: €45,00',
    bodyHtml: '<div><h1>Figma Invoice</h1><p>Invoice Total: €45,00</p></div>',
    gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/fixture-3',
    attachments: [],
  },
  {
    id: 'fixture-4',
    from: 'Amazon.co.jp <no-reply@amazon.co.jp>',
    subject: '領収書 / Order Confirmation #503-112233',
    rawDate: '2026/03/22',
    bodyText: 'ご注文ありがとうございます。\n領収書を添付しております。\n合計 ¥3,200',
    bodyHtml: '<p>合計 ¥3,200</p>',
    gmailUrl: 'https://mail.google.com/mail/u/0/#inbox/fixture-4',
    attachments: [
      {
        fileName: 'amazon-jp-receipt-503.pdf',
        downloadUrl: 'https://mail.google.com/mail/u/0/?ui=2&view=att&th=fixture-4',
      },
    ],
  },
];

async function main() {
  const outDir = path.resolve(process.cwd(), 'verification-artifacts');
  const extractedDir = path.join(outDir, 'extracted');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(extractedDir, { recursive: true });

  const zipInputs: ZipReceiptInput[] = FIXTURES.map((raw) => {
    const metadata = parseReceiptMetadata(raw);
    const hasPdf = raw.attachments.some((a) => a.fileName.toLowerCase().endsWith('.pdf'));

    return {
      metadata,
      preferOriginalPdf: true,
      originalAttachments: hasPdf
        ? [
            {
              fileName: raw.attachments[0].fileName,
              bytes: createSampleOriginalPdf('Amazon.co.jp Receipt #503-112233', 'JPY 3,200'),
            },
          ]
        : [],
      renderedPdfBytes: hasPdf ? undefined : renderTextFallbackPdf(metadata, raw.bodyText),
    };
  });

  const result = await buildTaxPackZip(zipInputs, {
    exportDate: '2026-12-22',
  });

  const zipPath = path.join(outDir, result.zipFileName);
  fs.writeFileSync(zipPath, result.zipBytes);

  // Re-open ZIP to verify integrity and extract inspectable artifacts
  const loaded = await JSZip.loadAsync(result.zipBytes);
  const csv = await loaded.file('00_expense_summary.csv')?.async('string');
  if (!csv || !csv.startsWith(UTF8_BOM)) {
    throw new Error('Verification failed: 00_expense_summary.csv missing UTF-8 BOM.');
  }
  fs.writeFileSync(path.join(extractedDir, '00_expense_summary.csv'), csv, 'utf-8');

  const receiptsOut = path.join(extractedDir, 'receipts');
  fs.mkdirSync(receiptsOut, { recursive: true });

  for (const relPath of result.fileNames) {
    const pdfBytes = await loaded.file(relPath)?.async('uint8array');
    if (!pdfBytes || !new TextDecoder().decode(pdfBytes.subarray(0, 5)).startsWith('%PDF-')) {
      throw new Error(`Verification failed: ${relPath} is not a valid PDF.`);
    }
    fs.writeFileSync(path.join(extractedDir, relPath), pdfBytes);
  }

  console.log(`Verification artifacts generated successfully in: ${outDir}`);
  console.log(`- ZIP: ${result.zipFileName} (${result.zipBytes.byteLength} bytes)`);
  console.log(`- PDFs (${result.fileNames.length}):`);
  for (const f of result.fileNames) {
    console.log(`  * ${f}`);
  }
  console.log('\n--- 00_expense_summary.csv ---');
  console.log(csv.slice(1).trim());
}

void main();
