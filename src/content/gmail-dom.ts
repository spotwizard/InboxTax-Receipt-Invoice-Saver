import { mergeReceiptAnalysis, type LocalAiEnrichment } from '../lib/analyzer';
import { checkBatchExportQuota } from '../lib/license';
import { parseReceiptMetadata } from '../lib/parser';
import { BatchExtractionQueue, formatErrorsLog } from '../lib/queue';
import type {
  CsvFormatPreset,
  LicenseState,
  QueueProgress,
  RawEmailInput,
  ReceiptAttachmentMeta,
  ZipReceiptInput,
} from '../lib/types';
import { buildTaxPackZip } from '../lib/zip-builder';
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type GmailListStatus,
} from '../shared/messages';
import { renderEmailToPdf } from './pdf-renderer';

interface SelectedRowDescriptor {
  id: string;
  subject: string;
  rowIndex: number;
}

let activeQueue: BatchExtractionQueue<SelectedRowDescriptor, ZipReceiptInput> | null = null;
let latestProgress: QueueProgress | null = null;

function isElementVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getVisibleRows(): HTMLElement[] {
  // Query Gmail email rows across both Inbox (tr.zA) and Search results (tr.zA / [role="row"])
  const primary = Array.from(document.querySelectorAll<HTMLElement>('tr.zA')).filter(
    (row) => isElementVisible(row) && Boolean(row.querySelector('[role="checkbox"]'))
  );
  if (primary.length > 0) return primary;

  return Array.from(document.querySelectorAll<HTMLElement>('[role="main"] [role="row"]')).filter(
    (row) => isElementVisible(row) && Boolean(row.querySelector('[role="checkbox"]'))
  );
}

function getSelectedRows(): SelectedRowDescriptor[] {
  const rows = getVisibleRows();
  const selected: SelectedRowDescriptor[] = [];

  rows.forEach((row, index) => {
    const checkbox = row.querySelector<HTMLElement>('[role="checkbox"]');
    if (checkbox?.getAttribute('aria-checked') === 'true') {
      const subjectEl = row.querySelector<HTMLElement>('.bog, .y6 span, [data-thread-id]');
      const subject = subjectEl?.textContent?.trim() || `Email #${index + 1}`;
      const id = row.getAttribute('id') || `row-${index + 1}`;
      selected.push({ id, subject, rowIndex: index });
    }
  });

  return selected;
}

function findVisibleElement<T extends HTMLElement>(selector: string): T | null {
  const candidates = Array.from(document.querySelectorAll<T>(selector));
  return candidates.find((el) => isElementVisible(el)) ?? null;
}

function isInThreadView(): boolean {
  return Boolean(findVisibleElement('.a3s'));
}

async function selectAllVisibleRows(): Promise<number> {
  const rows = getVisibleRows();
  const toClick: HTMLElement[] = [];

  for (const row of rows) {
    const checkbox = row.querySelector<HTMLElement>('[role="checkbox"]');
    if (checkbox && checkbox.getAttribute('aria-checked') !== 'true') {
      toClick.push(checkbox);
    }
  }

  // Batch DOM clicks with requestAnimationFrame to keep Gmail responsive
  const BATCH = 15;
  for (let i = 0; i < toClick.length; i += BATCH) {
    const slice = toClick.slice(i, i + BATCH);
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        slice.forEach((cb) => cb.click());
        resolve();
      });
    });
  }

  return getSelectedRows().length;
}

function runGmailSearch(query: string): void {
  const searchInput = document.querySelector<HTMLInputElement>('input[name="q"]');
  if (searchInput) {
    searchInput.value = query;
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const encoded = encodeURIComponent(query);
  window.location.hash = `#search/${encoded}`;
}

async function waitForCondition<T>(
  predicate: () => T | null | false | undefined,
  timeoutMs = 7500,
  label = 'condition'
): Promise<T> {
  const initial = predicate();
  if (initial) return initial;

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poller);
      observer.disconnect();
      resolve(value);
    };

    const check = () => {
      const result = predicate();
      if (result) finish(result);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearInterval(poller);
      observer.disconnect();
      reject(new Error(`Timed out waiting for ${label}`));
    }, timeoutMs);

    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    const poller = setInterval(check, 100);
  });
}

function extractCurrentThreadFromDom(fallbackId: string, fallbackSubject: string): RawEmailInput {
  const subjectEl = findVisibleElement<HTMLElement>('h2.hP');
  const senderEl = findVisibleElement<HTMLElement>('.gD');
  const dateEl = findVisibleElement<HTMLElement>('.g3');
  const bodyEl =
    findVisibleElement<HTMLElement>('.a3s.aiL') ?? findVisibleElement<HTMLElement>('.a3s');

  const senderName = senderEl?.getAttribute('name') || senderEl?.textContent?.trim() || '';
  const senderEmail = senderEl?.getAttribute('email') || '';
  const from =
    senderName && senderEmail
      ? `${senderName} <${senderEmail}>`
      : senderEmail || senderName || 'Unknown';

  const rawDate = dateEl?.getAttribute('title') || dateEl?.textContent?.trim() || '';
  const subject = subjectEl?.textContent?.trim() || fallbackSubject;
  const bodyText = bodyEl?.innerText || bodyEl?.textContent || '';
  const bodyHtml = bodyEl?.innerHTML || '';

  const attachments: ReceiptAttachmentMeta[] = [];
  const attNodes = document.querySelectorAll<HTMLElement>('.aQH .aZo, a[download_url], a[href*="view=att"]');
  const seenUrls = new Set<string>();

  attNodes.forEach((node) => {
    const downloadAttr = node.getAttribute('download_url');
    let fileName = '';
    let downloadUrl = '';

    if (downloadAttr) {
      // Gmail download_url format: "application/pdf:filename.pdf:https://mail.google.com/..."
      const parts = downloadAttr.split(':');
      if (parts.length >= 3) {
        fileName = parts[1];
        downloadUrl = parts.slice(2).join(':');
      }
    } else if (node instanceof HTMLAnchorElement && node.href) {
      downloadUrl = node.href;
      fileName = node.getAttribute('download') || node.textContent?.trim() || 'attachment.pdf';
    } else {
      const link = node.querySelector<HTMLAnchorElement>('a[href]');
      const nameEl = node.querySelector<HTMLElement>('.aV3');
      fileName = nameEl?.textContent?.trim() || '';
      downloadUrl = link?.href || '';
    }

    if (
      fileName.toLowerCase().endsWith('.pdf') &&
      downloadUrl.startsWith('https://mail.google.com/') &&
      !seenUrls.has(downloadUrl)
    ) {
      seenUrls.add(downloadUrl);
      attachments.push({ fileName, downloadUrl });
    }
  });

  return {
    id: fallbackId,
    from,
    subject,
    rawDate,
    bodyText,
    bodyHtml,
    gmailUrl: window.location.href,
    attachments,
  };
}

async function fetchSameOriginPdfAttachment(url: string): Promise<Uint8Array | null> {
  if (!url.startsWith('https://mail.google.com/')) {
    return null;
  }
  try {
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) return null;
    const buf = await resp.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

function uint8ArrayToBase64DataUrl(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:application/zip;base64,${btoa(binary)}`;
}

async function broadcastProgress(progress: QueueProgress): Promise<void> {
  latestProgress = progress;
  try {
    await chrome.runtime.sendMessage({
      type: 'EXPORT_PROGRESS',
      progress,
    } satisfies ExtensionMessage);
  } catch {
    // Popup may be closed; state is still persisted via service worker
  }
}

const IS_DEV_PRO = import.meta.env.VITE_DEV_PRO === 'true';

async function readQuotaState(): Promise<{ isPro: boolean }> {
  if (IS_DEV_PRO) {
    return { isPro: true };
  }
  const stored = await chrome.storage.local.get([STORAGE_KEYS.LICENSE]);
  const license = stored[STORAGE_KEYS.LICENSE] as LicenseState | undefined;
  return {
    isPro: Boolean(license?.isPro),
  };
}

function triggerDirectBlobDownload(filename: string, zipBytes: Uint8Array): void {
  const safeCopy = new Uint8Array(zipBytes.byteLength);
  safeCopy.set(zipBytes);
  const blob = new Blob([safeCopy], { type: 'application/zip' });
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
}

const MAX_IPC_ZIP_BYTES = 20 * 1024 * 1024; // 20 MB safe ceiling for base64 chrome.runtime IPC

async function downloadTaxPack(filename: string, zipBytes: Uint8Array): Promise<void> {
  if (zipBytes.byteLength > MAX_IPC_ZIP_BYTES) {
    triggerDirectBlobDownload(filename, zipBytes);
    return;
  }

  const dataUrl = uint8ArrayToBase64DataUrl(zipBytes);
  const res = (await chrome.runtime.sendMessage({
    type: 'DOWNLOAD_ZIP',
    filename,
    dataUrl,
  } satisfies ExtensionMessage)) as { ok?: boolean } | undefined;

  if (!res?.ok) {
    triggerDirectBlobDownload(filename, zipBytes);
  }
}

async function ensureListView(listHash: string): Promise<void> {
  if (window.location.hash !== listHash || getVisibleRows().length === 0) {
    window.location.hash = listHash;
    await waitForCondition(
      () => (getVisibleRows().length > 0 ? true : false),
      7000,
      'Gmail list view'
    );
  }
}

async function startBatchExport(
  preferOriginalPdf: boolean,
  filenameTemplate: string,
  csvFormat: CsvFormatPreset,
  useLocalAi: boolean
): Promise<{ ok: boolean; error?: string; needsUpgrade?: boolean }> {
  if (activeQueue && (activeQueue.getStatus() === 'running' || activeQueue.getStatus() === 'paused')) {
    return { ok: false, error: 'An export is already in progress.' };
  }

  const selected = getSelectedRows();
  const singleOpenThread = selected.length === 0 && isInThreadView();

  if (selected.length === 0 && !singleOpenThread) {
    return { ok: false, error: 'Select at least one email in Gmail (or open a receipt email) first.' };
  }

  const quotaState = await readQuotaState();
  const isPro = quotaState.isPro;
  const requestedCount = singleOpenThread ? 1 : selected.length;
  const quota = checkBatchExportQuota(isPro, requestedCount);

  const effectivePreferOriginalPdf = isPro && preferOriginalPdf;
  const effectiveUseLocalAi = isPro && useLocalAi;
  const effectiveCsvFormat: CsvFormatPreset = isPro ? csvFormat : 'standard';

  const targetItems: SelectedRowDescriptor[] = singleOpenThread
    ? [{ id: 'open-thread', subject: findVisibleElement('h2.hP')?.textContent?.trim() || 'Current Email', rowIndex: -1 }]
    : selected.slice(0, quota.allowedCount);

  const listHash = window.location.hash;
  const queue = new BatchExtractionQueue<SelectedRowDescriptor, ZipReceiptInput>();
  activeQueue = queue;

  // Run export asynchronously so the popup receives immediate acknowledgment
  void (async () => {
    try {
      const outcome = await queue.run({
        items: targetItems,
        getItemId: (item) => item.id,
        getItemSubject: (item) => item.subject,
        onProgress: (progress) => {
          void broadcastProgress(progress);
        },
        processItem: async (item) => {
          if (item.rowIndex >= 0) {
            await ensureListView(listHash);
            const rows = getVisibleRows();
            const row = rows[item.rowIndex];
            if (!row) {
              throw new Error('Email row no longer visible in Gmail list.');
            }
            row.click();
            await waitForCondition(
              () =>
                window.location.hash !== listHash && findVisibleElement('.a3s')
                  ? findVisibleElement('.a3s')
                  : null,
              7000,
              'visible email body'
            );
          }

          try {
            const raw = extractCurrentThreadFromDom(item.id, item.subject);
            let metadata = parseReceiptMetadata(raw);

            if (effectiveUseLocalAi) {
              try {
                const aiRes = (await chrome.runtime.sendMessage({
                  type: 'ANALYZE_RECEIPT_LOCAL_AI',
                  payload: {
                    vendor: metadata.vendor,
                    subject: metadata.subject,
                    bodyText: raw.bodyText,
                    detectedAmount: metadata.detectedAmount,
                    currency: metadata.currency,
                  },
                } satisfies ExtensionMessage)) as
                  | { ok?: boolean; enrichment?: LocalAiEnrichment | null }
                  | undefined;
                if (aiRes?.ok && aiRes.enrichment) {
                  metadata = mergeReceiptAnalysis(metadata, aiRes.enrichment);
                }
              } catch {
                // Gracefully keep deterministic rules analysis on any local AI error
              }
            }

            const originalAttachments: Array<{ fileName: string; bytes: Uint8Array }> = [];
            if (effectivePreferOriginalPdf && raw.attachments.length > 0) {
              for (const att of raw.attachments) {
                const bytes = await fetchSameOriginPdfAttachment(att.downloadUrl);
                if (bytes && bytes.byteLength > 0) {
                  originalAttachments.push({ fileName: att.fileName, bytes });
                }
              }
            }

            const renderedPdfBytes =
              originalAttachments.length === 0
                ? await renderEmailToPdf(metadata, raw.bodyHtml, raw.bodyText)
                : undefined;

            return {
              metadata,
              renderedPdfBytes,
              originalAttachments,
              preferOriginalPdf: effectivePreferOriginalPdf,
            };
          } finally {
            if (item.rowIndex >= 0) {
              window.location.hash = listHash;
              try {
                await waitForCondition(
                  () => (getVisibleRows().length > 0 ? true : false),
                  5000,
                  'Gmail list restoration'
                );
              } catch {
                // Next item will retry via ensureListView
              }
            }
          }
        },
      });

      let updatedFreeUsed: number | undefined;
      if (outcome.results.length > 0 || outcome.errors.length > 0) {
        const zipResult = await buildTaxPackZip(outcome.results, {
          filenameTemplate: isPro ? filenameTemplate : undefined,
          csvFormat: effectiveCsvFormat,
          includeProColumns: isPro,
          errors: formatErrorsLog(outcome.errors),
        });

        await downloadTaxPack(zipResult.zipFileName, zipResult.zipBytes);

        if (outcome.results.length > 0) {
          const rec = (await chrome.runtime.sendMessage({
            type: 'RECORD_EXPORTED_COUNT',
            count: outcome.results.length,
          } satisfies ExtensionMessage)) as { ok?: boolean; freeExportsUsed?: number } | undefined;
          updatedFreeUsed = rec?.freeExportsUsed;
        }
      }

      try {
        await chrome.runtime.sendMessage({
          type: 'EXPORT_FINISHED',
          freeExportsUsed: updatedFreeUsed,
        } satisfies ExtensionMessage);
      } catch {
        // Popup may be closed
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      try {
        await chrome.runtime.sendMessage({
          type: 'EXPORT_FINISHED',
          error: errorMsg,
        } satisfies ExtensionMessage);
      } catch {
        // Popup may be closed
      }
    } finally {
      activeQueue = null;
    }
  })();

  return {
    ok: true,
    needsUpgrade: quota.needsUpgrade,
  };
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case 'PING': {
          sendResponse({ ok: true });
          return;
        }

        case 'RUN_SEARCH': {
          runGmailSearch(message.query);
          sendResponse({ ok: true });
          return;
        }

        case 'GET_LIST_STATUS': {
          const status: GmailListStatus = {
            isGmail: true,
            visibleCount: getVisibleRows().length,
            selectedCount: getSelectedRows().length,
            isThreadView: isInThreadView(),
            progress: latestProgress,
          };
          sendResponse({ ok: true, status });
          return;
        }

        case 'SELECT_ALL_VISIBLE': {
          const selectedCount = await selectAllVisibleRows();
          sendResponse({ ok: true, selectedCount });
          return;
        }

        case 'START_EXPORT': {
          const res = await startBatchExport(
            message.preferOriginalPdf,
            message.filenameTemplate,
            message.csvFormat ?? 'standard',
            message.useLocalAi ?? true
          );
          sendResponse(res);
          return;
        }

        case 'PAUSE_EXPORT': {
          activeQueue?.pause();
          sendResponse({ ok: true, status: activeQueue?.getStatus() ?? 'idle' });
          return;
        }

        case 'RESUME_EXPORT': {
          activeQueue?.resume();
          sendResponse({ ok: true, status: activeQueue?.getStatus() ?? 'idle' });
          return;
        }

        case 'CANCEL_EXPORT': {
          activeQueue?.cancel();
          sendResponse({ ok: true, status: activeQueue?.getStatus() ?? 'idle' });
          return;
        }

        default:
          sendResponse({ ok: false, error: 'Unhandled message in content script.' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  })();

  return true;
});
