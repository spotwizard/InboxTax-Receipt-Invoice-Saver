import { describe, expect, it } from 'vitest';
import {
  activateLicenseKey,
  checkBatchExportQuota,
  FREE_BATCH_LIMIT,
  GUMROAD_VERIFY_URL,
  LICENSE_REVALIDATE_INTERVAL_MS,
  MAX_LICENSE_ACTIVATIONS,
  shouldRevalidateLicense,
  validateLicenseKey,
} from '../src/lib/license';

describe('license.ts', () => {
  it('enforces the 5-receipt per-batch free cap and unlocks unlimited batches for Pro', () => {
    expect(FREE_BATCH_LIMIT).toBe(5);
    expect(checkBatchExportQuota(false, 3)).toEqual({
      allowedCount: 3,
      maxPerBatch: 5,
      needsUpgrade: false,
      blocked: false,
    });
    expect(checkBatchExportQuota(false, 12)).toEqual({
      allowedCount: 5,
      maxPerBatch: 5,
      needsUpgrade: true,
      blocked: false,
    });
    expect(checkBatchExportQuota(true, 80)).toEqual({
      allowedCount: 80,
      maxPerBatch: Number.POSITIVE_INFINITY,
      needsUpgrade: false,
      blocked: false,
    });
  });

  it('activates a valid Gumroad license key with increment_uses_count=true', async () => {
    let calledUrl = '';
    let sentBody = '';
    const res = await activateLicenseKey('GUMROAD-KEY-1234', 'prod_abc', async (url, init) => {
      calledUrl = url;
      sentBody = init?.body ?? '';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          uses: 1,
          purchase: { id: 'sale_01', refunded: false, chargebacked: false },
        }),
      };
    });

    expect(calledUrl).toBe(GUMROAD_VERIFY_URL);
    expect(sentBody).toContain('product_id=prod_abc');
    expect(sentBody).toContain('increment_uses_count=true');
    expect(res.ok).toBe(true);
    expect(res.state?.isPro).toBe(true);
    expect(res.state?.instanceId).toBe('sale_01');
  });

  it('rejects empty, invalid, refunded, or over-limit Gumroad keys', async () => {
    const shortRes = await activateLicenseKey('123');
    expect(shortRes.ok).toBe(false);

    const apiFail = await activateLicenseKey('INVALID-KEY-9999', 'prod_abc', async () => ({
      ok: false,
      status: 404,
      json: async () => ({ success: false, message: 'That license does not exist.' }),
    }));
    expect(apiFail).toEqual({ ok: false, error: 'That license does not exist.' });

    const refunded = await activateLicenseKey('REFUNDED-KEY-123', 'prod_abc', async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        uses: 1,
        purchase: { id: 'sale_02', refunded: true },
      }),
    }));
    expect(refunded.ok).toBe(false);

    const overLimit = await activateLicenseKey('OVERUSED-KEY-123', 'prod_abc', async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        uses: MAX_LICENSE_ACTIVATIONS + 1,
        purchase: { id: 'sale_03', refunded: false },
      }),
    }));
    expect(overLimit.ok).toBe(false);
    expect(overLimit.error).toContain(`max ${MAX_LICENSE_ACTIVATIONS}`);
  });

  it('determines when a cached Pro license needs 24h revalidation', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    expect(shouldRevalidateLicense(null, now)).toBe(false);
    expect(
      shouldRevalidateLicense(
        {
          isPro: true,
          licenseKey: 'PRO-KEY-1234',
          instanceId: 'sale_1',
          verifiedAt: new Date(now - LICENSE_REVALIDATE_INTERVAL_MS + 60_000).toISOString(),
        },
        now
      )
    ).toBe(false);
    expect(
      shouldRevalidateLicense(
        {
          isPro: true,
          licenseKey: 'PRO-KEY-1234',
          instanceId: 'sale_1',
          verifiedAt: new Date(now - LICENSE_REVALIDATE_INTERVAL_MS).toISOString(),
        },
        now
      )
    ).toBe(true);
  });

  it('revalidates keys via Gumroad with increment_uses_count=false and fails open only on network/5xx', async () => {
    let calledUrl = '';
    let sentBody = '';
    const validRes = await validateLicenseKey('PRO-KEY-123456', 'prod_abc', async (url, init) => {
      calledUrl = url;
      sentBody = init?.body ?? '';
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, purchase: { refunded: false } }),
      };
    });
    expect(calledUrl).toBe(GUMROAD_VERIFY_URL);
    expect(sentBody).toContain('increment_uses_count=false');
    expect(validRes).toEqual({ status: 'valid' });

    const refundedRes = await validateLicenseKey('PRO-KEY-123456', 'prod_abc', async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, purchase: { refunded: true } }),
    }));
    expect(refundedRes.status).toBe('invalid');

    const offlineRes = await validateLicenseKey('PRO-KEY-123456', 'prod_abc', async () => {
      throw new Error('Failed to fetch');
    });
    expect(offlineRes.status).toBe('network_error');

    const serverErrRes = await validateLicenseKey('PRO-KEY-123456', 'prod_abc', async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    }));
    expect(serverErrRes.status).toBe('network_error');
  });
});
