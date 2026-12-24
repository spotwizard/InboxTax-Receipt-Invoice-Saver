import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { ParsedReceiptMetadata } from '../lib/types';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeEmailHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml || '', 'text/html');

  // Remove active/unsafe, style-leaking, or remote-tracking elements
  doc
    .querySelectorAll('script, iframe, object, embed, svg, style, link[rel="stylesheet"]')
    .forEach((el) => {
      el.remove();
    });

  // Strip inline event handlers (on*) and javascript:/vbscript: URLs on all elements
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'formaction') &&
        (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });

  // Neutralize remote 1x1 tracking pixels to avoid CORS/tainted canvas errors
  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    const w = Number(img.getAttribute('width') ?? '0');
    const h = Number(img.getAttribute('height') ?? '0');
    if ((w > 0 && w <= 2 && h > 0 && h <= 2) || src.startsWith('http://')) {
      img.remove();
    } else if (src.startsWith('https://')) {
      img.setAttribute('crossorigin', 'anonymous');
    }
  });

  return doc.body.innerHTML;
}

export function renderTextFallbackPdf(
  metadata: ParsedReceiptMetadata,
  bodyText: string
): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 15;
  const maxWidth = 180;
  let y = 18;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(metadata.vendor || 'Receipt', margin, y);
  y += 7;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  const metaLines = [
    `Subject: ${metadata.subject || '(No Subject)'}`,
    `Date: ${metadata.date || 'Unknown'}`,
    metadata.detectedAmount
      ? `Detected Amount: ${metadata.currency} ${metadata.detectedAmount}`
      : 'Detected Amount: (Not detected)',
    `Source: ${metadata.gmailUrl}`,
  ];

  for (const line of metaLines) {
    const wrapped = pdf.splitTextToSize(line, maxWidth);
    pdf.text(wrapped, margin, y);
    y += wrapped.length * 5;
  }

  y += 3;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(margin, y, margin + maxWidth, y);
  y += 7;

  pdf.setFontSize(9.5);
  const bodyLines = pdf.splitTextToSize(bodyText || '(Empty email body)', maxWidth);
  for (const line of bodyLines) {
    if (y > 280) {
      pdf.addPage();
      y = 18;
    }
    pdf.text(line, margin, y);
    y += 4.8;
  }

  const arrayBuffer = pdf.output('arraybuffer');
  return new Uint8Array(arrayBuffer);
}

export async function renderEmailToPdf(
  metadata: ParsedReceiptMetadata,
  bodyHtml: string,
  bodyText: string
): Promise<Uint8Array> {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-10000px';
  container.style.top = '0';
  container.style.width = '794px'; // A4 width at 96 DPI
  container.style.padding = '32px';
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#0f172a';
  container.style.fontFamily =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans TC", "Noto Sans JP", sans-serif';
  container.style.fontSize = '13px';
  container.style.lineHeight = '1.5';
  container.style.boxSizing = 'border-box';

  const safeBody = bodyHtml.trim()
    ? sanitizeEmailHtml(bodyHtml)
    : `<pre style="white-space:pre-wrap;font-family:inherit;margin:0;">${escapeHtml(bodyText)}</pre>`;

  const amountBadge = metadata.detectedAmount
    ? `<div style="font-size:13px;font-weight:600;color:#0f766e;margin-top:4px;">Amount: ${escapeHtml(metadata.currency)} ${escapeHtml(metadata.detectedAmount)}</div>`
    : '';

  container.innerHTML = `
    <div style="border-bottom:2px solid #e2e8f0;padding-bottom:14px;margin-bottom:18px;">
      <div style="font-size:18px;font-weight:700;color:#0f172a;">${escapeHtml(metadata.vendor)}</div>
      <div style="font-size:14px;color:#334155;margin-top:4px;">${escapeHtml(metadata.subject || '(No Subject)')}</div>
      <div style="font-size:12px;color:#64748b;margin-top:6px;">Date: ${escapeHtml(metadata.date || 'Undated')}</div>
      ${amountBadge}
    </div>
    <div class="receiptzip-body" style="overflow-wrap:anywhere;">${safeBody}</div>
  `;

  document.body.appendChild(container);

  try {
    const canvas = await html2canvas(container, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 794,
    });

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidthMm = 210;
    const pageHeightMm = 297;
    const marginMm = 10;
    const contentWidthMm = pageWidthMm - marginMm * 2;
    const contentHeightMm = pageHeightMm - marginMm * 2;

    const pxPerMm = canvas.width / contentWidthMm;
    const pageHeightPx = Math.floor(contentHeightMm * pxPerMm);
    const totalPages = Math.max(1, Math.ceil(canvas.height / pageHeightPx));

    for (let page = 0; page < totalPages; page++) {
      if (page > 0) {
        pdf.addPage();
      }
      const sliceY = page * pageHeightPx;
      const sliceHeightPx = Math.min(pageHeightPx, canvas.height - sliceY);

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = sliceHeightPx;
      const ctx = pageCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.drawImage(
          canvas,
          0,
          sliceY,
          canvas.width,
          sliceHeightPx,
          0,
          0,
          canvas.width,
          sliceHeightPx
        );
      }

      const imgData = pageCanvas.toDataURL('image/jpeg', 0.92);
      const renderedHeightMm = sliceHeightPx / pxPerMm;
      pdf.addImage(imgData, 'JPEG', marginMm, marginMm, contentWidthMm, renderedHeightMm);
    }

    const arrayBuffer = pdf.output('arraybuffer');
    return new Uint8Array(arrayBuffer);
  } catch {
    return renderTextFallbackPdf(metadata, bodyText);
  } finally {
    container.remove();
  }
}
