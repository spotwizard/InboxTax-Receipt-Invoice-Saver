import type {
  CsvFormatPreset,
  LicenseState,
  LocalAiAvailability,
  QueueProgress,
} from '../lib/types';
import type { LocalAiAnalyzePayload } from '../background/local-ai';

export interface StoredAppState {
  license: LicenseState | null;
  freeExportsUsed: number;
  lastProgress: QueueProgress | null;
}

export interface GmailListStatus {
  isGmail: boolean;
  visibleCount: number;
  selectedCount: number;
  isThreadView: boolean;
  progress: QueueProgress | null;
}

export type ExtensionMessage =
  | { type: 'PING' }
  | { type: 'RUN_SEARCH'; query: string }
  | { type: 'GET_LIST_STATUS' }
  | { type: 'SELECT_ALL_VISIBLE' }
  | {
      type: 'START_EXPORT';
      preferOriginalPdf: boolean;
      filenameTemplate: string;
      csvFormat: CsvFormatPreset;
      useLocalAi: boolean;
    }
  | { type: 'PAUSE_EXPORT' }
  | { type: 'RESUME_EXPORT' }
  | { type: 'CANCEL_EXPORT' }
  | { type: 'EXPORT_PROGRESS'; progress: QueueProgress | null }
  | { type: 'EXPORT_FINISHED'; freeExportsUsed?: number; error?: string }
  | { type: 'CLEAR_STALE_PROGRESS' }
  | { type: 'DOWNLOAD_ZIP'; filename: string; dataUrl: string }
  | { type: 'ACTIVATE_LICENSE'; licenseKey: string }
  | { type: 'GET_STORAGE_STATE' }
  | { type: 'RECORD_EXPORTED_COUNT'; count: number }
  | { type: 'GET_LOCAL_AI_STATUS' }
  | { type: 'ANALYZE_RECEIPT_LOCAL_AI'; payload: LocalAiAnalyzePayload };

export type { LocalAiAvailability };

export const STORAGE_KEYS = {
  LICENSE: 'receiptzip_license',
  FREE_USED: 'receiptzip_free_exports_used',
  LAST_PROGRESS: 'receiptzip_last_progress',
} as const;
