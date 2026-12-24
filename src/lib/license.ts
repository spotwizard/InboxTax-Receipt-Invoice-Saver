import type { LicenseState, QuotaCheckResult } from './types';

export const FREE_BATCH_LIMIT = 5;
export const MAX_LICENSE_ACTIVATIONS = 3;
export const GUMROAD_VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';
export const LICENSE_REVALIDATE_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

export const GUMROAD_PRODUCT_ID = '76m85RyUT9L5S4yjALMDFw==';

export function checkBatchExportQuota(
  isPro: boolean,
  requestedCount: number
): QuotaCheckResult {
  const safeRequested = Math.max(0, Math.floor(requestedCount));

  if (isPro) {
    return {
      allowedCount: safeRequested,
      maxPerBatch: Number.POSITIVE_INFINITY,
      needsUpgrade: false,
      blocked: false,
    };
  }

  const allowedCount = Math.min(safeRequested, FREE_BATCH_LIMIT);
  return {
    allowedCount,
    maxPerBatch: FREE_BATCH_LIMIT,
    needsUpgrade: safeRequested > FREE_BATCH_LIMIT,
    blocked: false,
  };
}

export interface LicenseActivationResult {
  ok: boolean;
  state?: LicenseState;
  error?: string;
}

type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

interface GumroadVerifyResponse {
  success?: boolean;
  uses?: number;
  message?: string;
  purchase?: {
    id?: string;
    refunded?: boolean;
    chargebacked?: boolean;
    disputed?: boolean;
    dispute_won?: boolean;
  };
}

function isPurchaseRevoked(purchase?: GumroadVerifyResponse['purchase']): boolean {
  if (!purchase) return false;
  if (purchase.refunded) return true;
  if (purchase.chargebacked) return true;
  if (purchase.disputed && !purchase.dispute_won) return true;
  return false;
}

export async function activateLicenseKey(
  rawLicenseKey: string,
  productId: string = GUMROAD_PRODUCT_ID,
  fetchImpl: FetchLike = fetch
): Promise<LicenseActivationResult> {
  const licenseKey = rawLicenseKey.trim();
  if (!licenseKey || licenseKey.length < 8) {
    return { ok: false, error: 'Please enter a valid Gumroad license key.' };
  }

  const params = new URLSearchParams({
    product_id: productId,
    license_key: licenseKey,
    increment_uses_count: 'true',
  });

  try {
    const response = await fetchImpl(GUMROAD_VERIFY_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    const data = (await response.json()) as GumroadVerifyResponse;

    if (!response.ok || !data.success) {
      return {
        ok: false,
        error: data.message || `License activation failed (HTTP ${response.status}).`,
      };
    }

    if (isPurchaseRevoked(data.purchase)) {
      return {
        ok: false,
        error: 'This license key is no longer valid (refunded or disputed).',
      };
    }

    if (typeof data.uses === 'number' && data.uses > MAX_LICENSE_ACTIVATIONS) {
      return {
        ok: false,
        error: `Activation limit reached (max ${MAX_LICENSE_ACTIVATIONS} devices per license).`,
      };
    }

    const state: LicenseState = {
      isPro: true,
      licenseKey,
      instanceId: data.purchase?.id || 'gumroad-verified',
      verifiedAt: new Date().toISOString(),
    };

    return { ok: true, state };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error during license activation.',
    };
  }
}

export function shouldRevalidateLicense(
  license: LicenseState | null,
  nowMs: number = Date.now()
): boolean {
  if (!license || !license.isPro) return false;
  const verifiedMs = Date.parse(license.verifiedAt);
  if (!Number.isFinite(verifiedMs)) return true;
  return nowMs - verifiedMs >= LICENSE_REVALIDATE_INTERVAL_MS;
}

export interface LicenseValidationResult {
  status: 'valid' | 'invalid' | 'network_error';
  reason?: string;
}

export async function validateLicenseKey(
  rawLicenseKey: string,
  productId: string = GUMROAD_PRODUCT_ID,
  fetchImpl: FetchLike = fetch
): Promise<LicenseValidationResult> {
  const licenseKey = rawLicenseKey.trim();
  if (!licenseKey || licenseKey.length < 8) {
    return { status: 'invalid', reason: 'Malformed license key.' };
  }

  const params = new URLSearchParams({
    product_id: productId,
    license_key: licenseKey,
    increment_uses_count: 'false',
  });

  try {
    const response = await fetchImpl(GUMROAD_VERIFY_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    if (response.status >= 500) {
      return { status: 'network_error', reason: `Upstream HTTP ${response.status}` };
    }

    const data = (await response.json()) as GumroadVerifyResponse;
    if (response.ok && data.success === true && !isPurchaseRevoked(data.purchase)) {
      return { status: 'valid' };
    }

    return {
      status: 'invalid',
      reason: data.message || `License invalid (HTTP ${response.status}).`,
    };
  } catch (err) {
    return {
      status: 'network_error',
      reason: err instanceof Error ? err.message : 'Network error during license validation.',
    };
  }
}
