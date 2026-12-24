import {
  activateLicenseKey,
  shouldRevalidateLicense,
  validateLicenseKey,
} from '../lib/license';
import type { LicenseState, QueueProgress } from '../lib/types';
import { STORAGE_KEYS, type ExtensionMessage, type StoredAppState } from '../shared/messages';
import { analyzeReceiptWithLocalAi, getLocalAiAvailability } from './local-ai';

const IS_DEV_PRO = import.meta.env.VITE_DEV_PRO === 'true';

async function readAppState(): Promise<StoredAppState> {
  const result = await chrome.storage.local.get([
    STORAGE_KEYS.LICENSE,
    STORAGE_KEYS.FREE_USED,
    STORAGE_KEYS.LAST_PROGRESS,
  ]);
  const storedLicense = (result[STORAGE_KEYS.LICENSE] as LicenseState | undefined) ?? null;
  const license: LicenseState | null =
    storedLicense ??
    (IS_DEV_PRO
      ? {
          isPro: true,
          licenseKey: 'CREATOR-LOCAL-DEV',
          instanceId: 'local-dev',
          verifiedAt: new Date().toISOString(),
        }
      : null);

  return {
    license,
    freeExportsUsed: Number(result[STORAGE_KEYS.FREE_USED] ?? 0),
    lastProgress: (result[STORAGE_KEYS.LAST_PROGRESS] as QueueProgress | undefined) ?? null,
  };
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case 'GET_STORAGE_STATE': {
          const state = await readAppState();
          if (!IS_DEV_PRO && state.license && shouldRevalidateLicense(state.license)) {
            const check = await validateLicenseKey(state.license.licenseKey);
            if (check.status === 'valid') {
              const refreshed: LicenseState = {
                ...state.license,
                verifiedAt: new Date().toISOString(),
              };
              await chrome.storage.local.set({ [STORAGE_KEYS.LICENSE]: refreshed });
              state.license = refreshed;
            } else if (check.status === 'invalid') {
              await chrome.storage.local.remove(STORAGE_KEYS.LICENSE);
              state.license = null;
            }
            // On 'network_error', keep cached license so offline Pro users are not locked out
          }
          sendResponse({ ok: true, state });
          return;
        }

        case 'RECORD_EXPORTED_COUNT': {
          const state = await readAppState();
          if (!state.license?.isPro && message.count > 0) {
            const nextUsed = state.freeExportsUsed + message.count;
            await chrome.storage.local.set({ [STORAGE_KEYS.FREE_USED]: nextUsed });
            sendResponse({ ok: true, freeExportsUsed: nextUsed });
            return;
          }
          sendResponse({ ok: true, freeExportsUsed: state.freeExportsUsed });
          return;
        }

        case 'ACTIVATE_LICENSE': {
          const activation = await activateLicenseKey(message.licenseKey);
          if (activation.ok && activation.state) {
            await chrome.storage.local.set({
              [STORAGE_KEYS.LICENSE]: activation.state,
            });
          }
          sendResponse(activation);
          return;
        }

        case 'DOWNLOAD_ZIP': {
          const downloadId = await chrome.downloads.download({
            url: message.dataUrl,
            filename: message.filename,
            saveAs: false,
          });
          sendResponse({ ok: true, downloadId });
          return;
        }

        case 'EXPORT_PROGRESS': {
          await chrome.storage.local.set({
            [STORAGE_KEYS.LAST_PROGRESS]: message.progress,
          });
          sendResponse({ ok: true });
          return;
        }

        case 'CLEAR_STALE_PROGRESS': {
          await chrome.storage.local.remove(STORAGE_KEYS.LAST_PROGRESS);
          sendResponse({ ok: true });
          return;
        }

        case 'EXPORT_FINISHED': {
          sendResponse({ ok: true });
          return;
        }

        case 'GET_LOCAL_AI_STATUS': {
          const availability = await getLocalAiAvailability();
          sendResponse({ ok: true, availability });
          return;
        }

        case 'ANALYZE_RECEIPT_LOCAL_AI': {
          const enrichment = await analyzeReceiptWithLocalAi(message.payload);
          sendResponse({ ok: true, enrichment });
          return;
        }

        default:
          sendResponse({ ok: false, error: 'Unsupported message type in service worker.' });
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      sendResponse({ ok: false, error: errorMsg });
    }
  })();

  return true;
});
