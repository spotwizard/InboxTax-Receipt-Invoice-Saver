import {
  buildReceiptAnalysisPrompt,
  parseLocalAiJsonResponse,
  RECEIPT_AI_JSON_SCHEMA,
  type LocalAiEnrichment,
} from '../lib/analyzer';
import type { LocalAiAvailability } from '../lib/types';

interface ChromeLanguageModelSession {
  prompt: (
    input: string,
    options?: { responseConstraint?: unknown; signal?: AbortSignal }
  ) => Promise<string>;
  destroy: () => void;
}

interface ChromeLanguageModelStatic {
  availability: (options?: {
    expectedInputs?: Array<{ type: string; languages?: string[] }>;
    expectedOutputs?: Array<{ type: string; languages?: string[] }>;
  }) => Promise<string>;
  create: (options?: {
    temperature?: number;
    topK?: number;
    expectedInputs?: Array<{ type: string; languages?: string[] }>;
    expectedOutputs?: Array<{ type: string; languages?: string[] }>;
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  }) => Promise<ChromeLanguageModelSession>;
}

function getLanguageModelApi(): ChromeLanguageModelStatic | null {
  const api = (globalThis as { LanguageModel?: ChromeLanguageModelStatic }).LanguageModel;
  if (!api || typeof api.availability !== 'function' || typeof api.create !== 'function') {
    return null;
  }
  return api;
}

const EXPECTED_IO = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export async function getLocalAiAvailability(): Promise<LocalAiAvailability> {
  const api = getLanguageModelApi();
  if (!api) return 'unavailable';

  try {
    const status = await api.availability(EXPECTED_IO);
    if (status === 'available' || status === 'readily') return 'available';
    if (status === 'downloadable' || status === 'after-download') return 'downloadable';
    if (status === 'downloading') return 'downloading';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export interface LocalAiAnalyzePayload {
  vendor: string;
  subject: string;
  bodyText: string;
  detectedAmount: string;
  currency: string;
}

const LOCAL_AI_TIMEOUT_MS = 4000;

export async function analyzeReceiptWithLocalAi(
  payload: LocalAiAnalyzePayload
): Promise<LocalAiEnrichment | null> {
  const availability = await getLocalAiAvailability();
  if (availability !== 'available') {
    return null;
  }

  const api = getLanguageModelApi();
  if (!api) return null;

  let session: ChromeLanguageModelSession | null = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOCAL_AI_TIMEOUT_MS);

  try {
    session = await api.create({
      ...EXPECTED_IO,
      temperature: 0.1,
      topK: 1,
      initialPrompts: [
        {
          role: 'system',
          content:
            'You are a strict receipt bookkeeping parser. Output only valid JSON matching the requested schema. Never invent numbers.',
        },
      ],
    });

    const promptText = buildReceiptAnalysisPrompt(payload);
    let rawOutput = '';

    try {
      rawOutput = await session.prompt(promptText, {
        responseConstraint: RECEIPT_AI_JSON_SCHEMA,
        signal: controller.signal,
      });
    } catch {
      // Fallback without responseConstraint if Chrome build rejects schema option
      rawOutput = await session.prompt(promptText, { signal: controller.signal });
    }

    return parseLocalAiJsonResponse(rawOutput);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (session) {
      try {
        session.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
