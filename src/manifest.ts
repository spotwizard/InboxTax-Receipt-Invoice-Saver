import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'ReceiptZIP — Gmail Receipt & Invoice Saver',
  version: '1.0.0',
  description:
    'Export Gmail receipts and invoices into an accountant-ready ZIP with UTF-8 CSV summary and clean A4 PDFs — 100% locally in your browser.',
  icons: {
    16: 'icons/icon-16.png',
    48: 'icons/icon-48.png',
    128: 'icons/icon-128.png',
  },
  action: {
    default_title: 'ReceiptZIP',
    default_popup: 'src/popup/index.html',
    default_icon: {
      16: 'icons/icon-16.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
  },
  permissions: ['storage', 'downloads'],
  host_permissions: [
    'https://mail.google.com/*',
    'https://api.gumroad.com/*',
  ],
  background: {
    service_worker: 'src/background/service-worker.ts',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['https://mail.google.com/*'],
      js: ['src/content/gmail-dom.ts'],
      run_at: 'document_idle',
    },
  ],
});
