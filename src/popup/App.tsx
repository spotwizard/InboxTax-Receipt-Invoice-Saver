import { useEffect, useState } from 'preact/hooks';
import { FREE_BATCH_LIMIT } from '../lib/license';
import { buildGmailSearchQuery } from '../lib/parser';
import type {
  CsvFormatPreset,
  DateRangePreset,
  LicenseState,
  LocalAiAvailability,
  QueueProgress,
} from '../lib/types';
import { DEFAULT_FILENAME_TEMPLATE } from '../lib/zip-builder';
import type { ExtensionMessage, GmailListStatus, StoredAppState } from '../shared/messages';

type TabKey = 'export' | 'pro';

const PRESET_OPTIONS: Array<{ key: DateRangePreset; label: string }> = [
  { key: '2026_full', label: '2026 Full' },
  { key: '2026_q4', label: '2026 Q4' },
  { key: 'last_30_days', label: 'Last 30d' },
  { key: 'custom', label: 'Custom' },
];

const FILENAME_TEMPLATES = [
  { value: DEFAULT_FILENAME_TEMPLATE, label: 'Date_Vendor_Subject', proOnly: false },
  { value: '{YYYY-MM-DD}_{Vendor}', label: 'Date_Vendor (Pro)', proOnly: true },
  { value: '{Vendor}_{YYYY-MM-DD}', label: 'Vendor_Date (Pro)', proOnly: true },
];

const CSV_FORMAT_OPTIONS: Array<{ value: CsvFormatPreset; label: string; proOnly: boolean }> = [
  { value: 'standard', label: 'Standard CSV', proOnly: false },
  { value: 'quickbooks', label: 'QuickBooks / Xero (Pro)', proOnly: true },
  { value: 'taiwan_tax', label: '台灣報帳・統編/營業稅 (Pro)', proOnly: true },
];

const IS_DEV_PRO = import.meta.env.VITE_DEV_PRO === 'true';

const PRO_CHECKOUT_URL = 'https://kansolabs.gumroad.com/l/receiptzip';

async function getActiveGmailTabId(): Promise<number | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  // With host_permissions on mail.google.com, tab.url is populated only on Gmail tabs
  if (tab.url && tab.url.startsWith('https://mail.google.com/')) {
    return tab.id;
  }
  return null;
}

async function sendToGmailTab<T>(tabId: number, message: ExtensionMessage): Promise<T | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch {
    return null;
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('export');
  const [gmailTabId, setGmailTabId] = useState<number | null>(null);
  const [gmailStatus, setGmailStatus] = useState<GmailListStatus | null>(null);
  const [license, setLicense] = useState<LicenseState | null>(null);

  // Search controls
  const [preset, setPreset] = useState<DateRangePreset>('2026_full');
  const [customStart, setCustomStart] = useState<string>('2026-01-01');
  const [customEnd, setCustomEnd] = useState<string>('2026-12-31');
  const [extraKeywords, setExtraKeywords] = useState<string>('');
  const [pdfAttachmentOnly, setPdfAttachmentOnly] = useState<boolean>(false);
  const [searchFullBody, setSearchFullBody] = useState<boolean>(false);
  const [showFilters, setShowFilters] = useState<boolean>(false);

  // Export controls
  const [preferOriginalPdf, setPreferOriginalPdf] = useState<boolean>(true);
  const [useLocalAi, setUseLocalAi] = useState<boolean>(true);
  const [localAiStatus, setLocalAiStatus] = useState<LocalAiAvailability>('unavailable');
  const [csvFormat, setCsvFormat] = useState<CsvFormatPreset>('standard');
  const [filenameTemplate, setFilenameTemplate] = useState<string>(DEFAULT_FILENAME_TEMPLATE);
  const [progress, setProgress] = useState<QueueProgress | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'error' | 'success'; text: string } | null>(null);

  // Pro license activation
  const [licenseInput, setLicenseInput] = useState<string>('');
  const [activating, setActivating] = useState<boolean>(false);

  const isPro = Boolean(license?.isPro) || IS_DEV_PRO;

  async function refreshState() {
    const storageRes = (await chrome.runtime.sendMessage({
      type: 'GET_STORAGE_STATE',
    } satisfies ExtensionMessage)) as { ok: boolean; state?: StoredAppState };

    let storedProgress: QueueProgress | null = null;
    if (storageRes?.ok && storageRes.state) {
      setLicense(storageRes.state.license);
      storedProgress = storageRes.state.lastProgress;
      setProgress(storedProgress);
    }

    const aiRes = (await chrome.runtime.sendMessage({
      type: 'GET_LOCAL_AI_STATUS',
    } satisfies ExtensionMessage)) as { ok?: boolean; availability?: LocalAiAvailability } | undefined;
    if (aiRes?.ok && aiRes.availability) {
      setLocalAiStatus(aiRes.availability);
    }

    const tabId = await getActiveGmailTabId();
    setGmailTabId(tabId);
    if (tabId !== null) {
      const listRes = await sendToGmailTab<{ ok: boolean; status?: GmailListStatus }>(tabId, {
        type: 'GET_LIST_STATUS',
      });
      if (listRes?.ok && listRes.status) {
        setGmailStatus(listRes.status);
        if (listRes.status.progress) {
          setProgress(listRes.status.progress);
        } else if (storedProgress?.status === 'running' || storedProgress?.status === 'paused') {
          // Content script was reloaded/reset; clear stale busy state so UI never deadlocks
          setProgress(null);
          await chrome.runtime.sendMessage({
            type: 'CLEAR_STALE_PROGRESS',
          } satisfies ExtensionMessage);
        }
      }
    }
  }

  useEffect(() => {
    void refreshState();

    const listener = (message: ExtensionMessage) => {
      if (message.type === 'EXPORT_PROGRESS') {
        setProgress(message.progress);
      } else if (message.type === 'EXPORT_FINISHED') {
        if (message.error) {
          setFeedback({ kind: 'error', text: `Export failed: ${message.error}` });
        }
        void refreshState();
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, []);

  async function handleFindReceipts() {
    if (gmailTabId === null) return;
    setFeedback(null);
    const query = buildGmailSearchQuery({
      preset,
      customStart,
      customEnd,
      extraKeywords,
      pdfAttachmentOnly,
      searchFullBody,
    });
    const res = await sendToGmailTab<{ ok: boolean }>(gmailTabId, {
      type: 'RUN_SEARCH',
      query,
    });
    if (res?.ok) {
      setFeedback({ kind: 'success', text: 'Gmail search applied. Select receipts to export.' });
      setTimeout(() => void refreshState(), 700);
      setTimeout(() => void refreshState(), 1800);
    } else {
      setFeedback({ kind: 'error', text: 'Could not reach Gmail tab. Try refreshing Gmail.' });
    }
  }

  async function handleSelectAllVisible() {
    if (gmailTabId === null) return;
    setFeedback(null);
    const res = await sendToGmailTab<{ ok: boolean; selectedCount?: number }>(gmailTabId, {
      type: 'SELECT_ALL_VISIBLE',
    });
    if (res?.ok) {
      setFeedback({
        kind: 'info',
        text: `Selected ${res.selectedCount ?? 0} visible email(s).`,
      });
      void refreshState();
    }
  }

  async function handleStartExport() {
    if (gmailTabId === null) return;
    setFeedback(null);
    const res = await sendToGmailTab<{ ok: boolean; error?: string; needsUpgrade?: boolean }>(
      gmailTabId,
      {
        type: 'START_EXPORT',
        preferOriginalPdf,
        filenameTemplate: isPro ? filenameTemplate : DEFAULT_FILENAME_TEMPLATE,
        csvFormat,
        useLocalAi,
      }
    );

    if (!res) {
      setFeedback({ kind: 'error', text: 'Could not communicate with Gmail tab. Reload Gmail and retry.' });
      return;
    }

    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error || 'Export could not start.' });
      if (res.needsUpgrade) {
        setActiveTab('pro');
      }
      return;
    }

    if (res.needsUpgrade) {
      setFeedback({
        kind: 'info',
        text: `Free plan exports up to ${FREE_BATCH_LIMIT} receipts per batch. Unlock Pro for unlimited batches.`,
      });
    }
  }

  async function handleQueueControl(type: 'PAUSE_EXPORT' | 'RESUME_EXPORT' | 'CANCEL_EXPORT') {
    if (gmailTabId === null) return;
    await sendToGmailTab(gmailTabId, { type });
    void refreshState();
  }

  async function handleActivateLicense(e: Event) {
    e.preventDefault();
    setFeedback(null);
    setActivating(true);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'ACTIVATE_LICENSE',
        licenseKey: licenseInput,
      } satisfies ExtensionMessage)) as { ok: boolean; state?: LicenseState; error?: string };

      if (res?.ok && res.state) {
        setLicense(res.state);
        setLicenseInput('');
        setFeedback({ kind: 'success', text: 'ReceiptZIP Pro unlocked! Unlimited exports enabled.' });
      } else {
        setFeedback({ kind: 'error', text: res?.error || 'Invalid license key.' });
      }
    } finally {
      setActivating(false);
    }
  }

  const isRunning = progress?.status === 'running';
  const isPaused = progress?.status === 'paused';
  const isBusy = isRunning || isPaused;
  const pct =
    progress && progress.total > 0
      ? Math.round((progress.processed / progress.total) * 100)
      : 0;

  return (
    <div class="flex flex-col bg-slate-50 text-slate-900">
      {/* Header */}
      <header class="flex items-center justify-between px-4 py-2.5 bg-teal-700 text-white">
        <div class="flex items-baseline gap-2">
          <h1 class="text-[15px] font-bold tracking-tight">ReceiptZIP</h1>
          <p class="text-xs text-teal-100">100% Local Gmail Exporter</p>
        </div>
        <span
          class={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
            isPro ? 'bg-amber-400 text-slate-900' : 'bg-teal-900/60 text-teal-50'
          }`}
        >
          {IS_DEV_PRO ? 'DEV PRO' : isPro ? 'PRO' : `Free (${FREE_BATCH_LIMIT}/batch)`}
        </span>
      </header>

      {/* Tabs */}
      <nav class="grid grid-cols-2 border-b border-slate-200 bg-white text-[13px] font-medium">
        <button
          type="button"
          onClick={() => setActiveTab('export')}
          class={`py-2 border-b-2 transition-colors ${
            activeTab === 'export'
              ? 'border-teal-600 text-teal-700'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Export Receipts
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('pro')}
          class={`py-2 border-b-2 transition-colors ${
            activeTab === 'pro'
              ? 'border-teal-600 text-teal-700'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          {isPro ? 'Pro License' : 'Unlock Pro'}
        </button>
      </nav>

      {/* Body */}
      <main class="p-3 space-y-2.5">
        {feedback && (
          <div
            class={`flex items-center justify-between gap-2 rounded px-3 py-1.5 text-xs border ${
              feedback.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : feedback.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            <span class="truncate">{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              class="text-sm text-current opacity-60 hover:opacity-100 leading-none"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {activeTab === 'export' ? (
          gmailTabId === null ? (
            <div class="rounded-lg border border-slate-200 bg-white p-4 text-center space-y-2">
              <p class="text-sm font-semibold text-slate-800">Open Gmail to Get Started</p>
              <p class="text-xs text-slate-500">
                ReceiptZIP runs 100% locally inside your active Gmail tab—no OAuth or server uploads.
              </p>
              <a
                href="https://mail.google.com/"
                target="_blank"
                rel="noreferrer"
                class="inline-block mt-1 px-3.5 py-1.5 rounded-md bg-teal-600 text-white text-[13px] font-medium hover:bg-teal-700"
              >
                Open mail.google.com
              </a>
            </div>
          ) : (
            <>
              {/* Step 1: Smart Receipt Search */}
              <section class="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                <div class="flex items-center justify-between">
                  <h2 class="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    1. Smart Receipt Search
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowFilters(!showFilters)}
                    class="text-xs font-medium text-teal-700 hover:underline"
                  >
                    {showFilters ? 'Hide filters' : 'More filters'}
                  </button>
                </div>

                <div class="grid grid-cols-4 gap-1.5">
                  {PRESET_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPreset(opt.key)}
                      class={`px-2 py-1.5 rounded text-xs font-medium border transition-colors ${
                        preset === opt.key
                          ? 'bg-teal-50 border-teal-600 text-teal-800'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {preset === 'custom' && (
                  <div class="grid grid-cols-2 gap-2">
                    <label class="text-xs text-slate-600 flex items-center gap-1.5">
                      <span>Start</span>
                      <input
                        type="date"
                        value={customStart}
                        onInput={(e) => setCustomStart((e.target as HTMLInputElement).value)}
                        class="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                    </label>
                    <label class="text-xs text-slate-600 flex items-center gap-1.5">
                      <span>End</span>
                      <input
                        type="date"
                        value={customEnd}
                        onInput={(e) => setCustomEnd((e.target as HTMLInputElement).value)}
                        class="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                    </label>
                  </div>
                )}

                {showFilters && (
                  <div class="space-y-1.5 pt-0.5">
                    <input
                      type="text"
                      value={extraKeywords}
                      onInput={(e) => setExtraKeywords((e.target as HTMLInputElement).value)}
                      placeholder="Filter by vendor or keyword (e.g. Uber, AWS, 高鐵)"
                      class="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400"
                    />
                    <div class="flex items-center gap-4 text-xs text-slate-700">
                      <label class="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pdfAttachmentOnly}
                          onChange={(e) =>
                            setPdfAttachmentOnly((e.target as HTMLInputElement).checked)
                          }
                          class="rounded border-slate-300 text-teal-600"
                        />
                        <span>PDF attachment only</span>
                      </label>
                      <label class="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={searchFullBody}
                          onChange={(e) =>
                            setSearchFullBody((e.target as HTMLInputElement).checked)
                          }
                          class="rounded border-slate-300 text-teal-600"
                        />
                        <span>Search email body too</span>
                      </label>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleFindReceipts()}
                  disabled={isBusy}
                  class="w-full py-2 rounded-md bg-slate-800 text-white text-[13px] font-semibold hover:bg-slate-900 disabled:opacity-50"
                >
                  Find Receipts in Gmail
                </button>
              </section>

              {/* Step 2: Batch Export */}
              <section class="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                <div class="flex items-center justify-between">
                  <h2 class="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    2. Batch Export (.ZIP)
                  </h2>
                  <span class="text-xs text-slate-500">
                    {gmailStatus?.isThreadView && (gmailStatus.selectedCount ?? 0) === 0
                      ? 'Open email ready'
                      : `${gmailStatus?.selectedCount ?? 0} selected / ${gmailStatus?.visibleCount ?? 0} visible`}
                  </span>
                </div>

                <div class="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSelectAllVisible()}
                    disabled={isBusy}
                    class="flex-1 py-1.5 rounded border border-slate-300 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Select All Visible
                  </button>
                  <button
                    type="button"
                    onClick={() => void refreshState()}
                    class="px-3 py-1.5 rounded border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Refresh
                  </button>
                </div>

                <div class="grid grid-cols-2 gap-2">
                  <label class="flex items-center justify-between gap-1 text-xs text-slate-700 cursor-pointer rounded border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
                    <span class="flex items-center gap-1.5 truncate">
                      <input
                        type="checkbox"
                        checked={isPro && preferOriginalPdf}
                        onChange={(e) => {
                          if (!isPro) {
                            setActiveTab('pro');
                            return;
                          }
                          setPreferOriginalPdf((e.target as HTMLInputElement).checked);
                        }}
                        class="rounded border-slate-300 text-teal-600"
                      />
                      <span class="truncate">Original PDFs</span>
                    </span>
                    {!isPro && (
                      <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                        Pro
                      </span>
                    )}
                  </label>

                  <label class="flex items-center justify-between gap-1 text-xs text-slate-700 cursor-pointer rounded border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
                    <span class="flex items-center gap-1.5 truncate">
                      <input
                        type="checkbox"
                        checked={isPro && useLocalAi}
                        onChange={(e) => {
                          if (!isPro) {
                            setActiveTab('pro');
                            return;
                          }
                          setUseLocalAi((e.target as HTMLInputElement).checked);
                        }}
                        class="rounded border-slate-300 text-teal-600"
                      />
                      <span class="truncate">AI Category &amp; Tax</span>
                    </span>
                    <span
                      class={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                        !isPro
                          ? 'bg-amber-100 text-amber-800 font-semibold'
                          : localAiStatus === 'available'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {!isPro ? 'Pro' : localAiStatus === 'available' ? 'Nano' : 'Rules'}
                    </span>
                  </label>
                </div>

                <div class="grid grid-cols-2 gap-2">
                  <label class="block text-xs font-medium text-slate-600">
                    CSV Format
                    <select
                      value={isPro ? csvFormat : 'standard'}
                      onChange={(e) => {
                        const val = (e.target as HTMLSelectElement).value as CsvFormatPreset;
                        const chosen = CSV_FORMAT_OPTIONS.find((o) => o.value === val);
                        if (chosen?.proOnly && !isPro) {
                          setActiveTab('pro');
                          return;
                        }
                        setCsvFormat(val);
                      }}
                      class="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-800"
                    >
                      {CSV_FORMAT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label class="block text-xs font-medium text-slate-600">
                    Filename Template
                    <select
                      value={filenameTemplate}
                      onChange={(e) => {
                        const val = (e.target as HTMLSelectElement).value;
                        const chosen = FILENAME_TEMPLATES.find((t) => t.value === val);
                        if (chosen?.proOnly && !isPro) {
                          setActiveTab('pro');
                          return;
                        }
                        setFilenameTemplate(val);
                      }}
                      class="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-800"
                    >
                      {FILENAME_TEMPLATES.map((tpl) => (
                        <option key={tpl.value} value={tpl.value}>
                          {tpl.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {progress && progress.total > 0 && (
                  <div class="rounded bg-slate-50 border border-slate-200 px-2.5 py-1.5 space-y-1">
                    <div class="flex items-center justify-between text-xs font-medium text-slate-700">
                      <span>
                        {progress.status === 'running'
                          ? `Processing ${progress.processed} / ${progress.total}...`
                          : progress.status === 'paused'
                            ? `Paused (${progress.processed} / ${progress.total})`
                            : progress.status === 'cancelled'
                              ? `Stopped (${progress.succeeded} exported)`
                              : `Done (${progress.succeeded} exported${progress.failed > 0 ? `, ${progress.failed} skipped` : ''})`}
                      </span>
                      <span>{pct}%</span>
                    </div>
                    <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        class="h-full bg-teal-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {progress.currentSubject && isBusy && (
                      <p class="text-xs text-slate-500 truncate">{progress.currentSubject}</p>
                    )}
                    {isBusy && (
                      <div class="flex gap-2 pt-0.5">
                        {isRunning ? (
                          <button
                            type="button"
                            onClick={() => void handleQueueControl('PAUSE_EXPORT')}
                            class="flex-1 py-1 rounded border border-amber-300 bg-amber-50 text-amber-800 text-xs font-medium"
                          >
                            Pause
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleQueueControl('RESUME_EXPORT')}
                            class="flex-1 py-1 rounded border border-teal-300 bg-teal-50 text-teal-800 text-xs font-medium"
                          >
                            Resume
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleQueueControl('CANCEL_EXPORT')}
                          class="flex-1 py-1 rounded border border-red-200 bg-red-50 text-red-700 text-xs font-medium"
                        >
                          Stop &amp; Save
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleStartExport()}
                  disabled={isBusy}
                  class="w-full py-2 rounded-md bg-teal-600 text-white text-[13px] font-semibold hover:bg-teal-700 disabled:opacity-50"
                >
                  {isBusy ? 'Export in Progress...' : 'Export Tax Pack (.ZIP)'}
                </button>
              </section>
            </>
          )
        ) : (
          /* Unlock Pro Tab */
          <section class="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            {isPro ? (
              <div class="space-y-2">
                <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold">
                  ReceiptZIP Pro Active
                </div>
                <p class="text-xs text-slate-600">
                  Unlimited receipt exports and custom filename templates are unlocked on this browser.
                </p>
                <div class="rounded bg-slate-50 border border-slate-200 p-2 text-[11px] text-slate-500 font-mono">
                  <div>Key: {license?.licenseKey.slice(0, 6)}••••••</div>
                  <div>Verified: {license?.verifiedAt.slice(0, 10)}</div>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <h2 class="text-sm font-bold text-slate-900">Unlock ReceiptZIP Pro</h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    One-time $14.99 USD — no subscription, 100% local privacy.
                  </p>
                </div>

                <ul class="text-xs text-slate-700 space-y-1 list-disc pl-4">
                  <li>Unlimited receipts per batch (Free: {FREE_BATCH_LIMIT}/batch)</li>
                  <li>On-device AI Expense Category, Tax &amp; Tax ID breakdown</li>
                  <li>QuickBooks / Xero &amp; Taiwan Tax CSV export formats</li>
                  <li>Keep original PDF attachments &amp; custom filename templates</li>
                </ul>

                <a
                  href={PRO_CHECKOUT_URL}
                  target="_blank"
                  rel="noreferrer"
                  class="block w-full text-center py-2 rounded-md bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                >
                  Get Pro License Key ($14.99 One-Time)
                </a>

                <form onSubmit={(e) => void handleActivateLicense(e)} class="space-y-2 pt-2 border-t border-slate-200">
                  <label class="block text-xs font-medium text-slate-700">
                    Already have a License Key?
                    <input
                      type="text"
                      value={licenseInput}
                      onInput={(e) => setLicenseInput((e.target as HTMLInputElement).value)}
                      placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
                      class="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={activating || !licenseInput.trim()}
                    class="w-full py-2 rounded-md bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50"
                  >
                    {activating ? 'Activating...' : 'Activate License'}
                  </button>
                </form>
              </>
            )}
          </section>
        )}
      </main>

      {/* Footer */}
      <footer class="px-4 py-2 border-t border-slate-200 bg-white text-[10px] text-slate-400 flex justify-between">
        <span>Zero servers • Local browser only</span>
        <span>v1.0.0</span>
      </footer>
    </div>
  );
}
