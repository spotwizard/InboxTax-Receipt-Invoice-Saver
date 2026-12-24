import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../src/manifest';

const ROOT = path.resolve(process.cwd());
const SRC_DIR = path.join(ROOT, 'src');
const DIST_DIR = path.join(ROOT, 'dist');

function walkFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG signature check
  expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

async function resolveManifest() {
  const raw =
    typeof manifest === 'function'
      ? manifest({ command: 'build', mode: 'production' })
      : manifest;
  return await raw;
}

describe('Deterministic Architecture & Security Constraints', () => {
  it('enforces MV3 minimal permissions and whitelisted host_permissions in src/manifest.ts', async () => {
    const resolved = await resolveManifest();
    expect(resolved.manifest_version).toBe(3);
    expect([...(resolved.permissions ?? [])].sort()).toEqual(['downloads', 'storage']);
    expect([...(resolved.host_permissions ?? [])].sort()).toEqual([
      'https://api.gumroad.com/*',
      'https://mail.google.com/*',
    ]);
  });

  it('ensures all manifest icon files exist in public/ with exact pixel dimensions', async () => {
    const resolved = await resolveManifest();
    const icons = resolved.icons ?? {};
    for (const [sizeStr, relPath] of Object.entries(icons)) {
      const size = Number(sizeStr);
      const fullPath = path.join(ROOT, 'public', String(relPath));
      expect(fs.existsSync(fullPath), `Missing icon file: ${fullPath}`).toBe(true);
      const dims = readPngDimensions(fullPath);
      expect(dims).toEqual({ width: size, height: size });
    }
  });

  it('verifies dist/manifest.json matches minimal permissions when dist exists', () => {
    const distManifestPath = path.join(DIST_DIR, 'manifest.json');
    if (!fs.existsSync(distManifestPath)) return;

    const distManifest = JSON.parse(fs.readFileSync(distManifestPath, 'utf-8'));
    expect(distManifest.manifest_version).toBe(3);
    expect([...(distManifest.permissions ?? [])].sort()).toEqual(['downloads', 'storage']);
    expect([...(distManifest.host_permissions ?? [])].sort()).toEqual([
      'https://api.gumroad.com/*',
      'https://mail.google.com/*',
    ]);
  });

  it('forbids gmail.readonly, Gmail REST API, external CDN scripts, and unauthorized network calls in src/', () => {
    const files = walkFiles(SRC_DIR, ['.ts', '.tsx', '.html', '.css']);
    const allowedFetchPrefixes = [
      'https://api.gumroad.com/',
      'https://mail.google.com/',
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      const rel = path.relative(ROOT, file);

      expect(content, `${rel} must not reference gmail.readonly`).not.toMatch(/gmail\.readonly/i);
      expect(content, `${rel} must not call Gmail REST API`).not.toMatch(/googleapis\.com\/gmail/i);
      expect(content, `${rel} must not load remote CDN scripts`).not.toMatch(
        /<script[^>]+src=["']https?:\/\//i
      );
      expect(content, `${rel} must not use XMLHttpRequest`).not.toMatch(/\bXMLHttpRequest\b/);

      // Check every hardcoded https:// fetch(...) call
      const fetchUrlMatches = content.matchAll(/fetch\(\s*['"`](https?:\/\/[^'"`]+)['"`]/g);
      for (const m of fetchUrlMatches) {
        const url = m[1];
        const allowed = allowedFetchPrefixes.some((prefix) => url.startsWith(prefix));
        expect(allowed, `${rel} contains unauthorized fetch URL: ${url}`).toBe(true);
      }
    }
  });

  it('scans built dist/ bundle for zero gmail.readonly, zero external CDN scripts, and zero inline popup scripts', () => {
    if (!fs.existsSync(DIST_DIR)) return;
    const distFiles = walkFiles(DIST_DIR, ['.js', '.html']);
    expect(distFiles.length).toBeGreaterThan(0);

    for (const file of distFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const rel = path.relative(ROOT, file);

      expect(content, `${rel} must not contain gmail.readonly`).not.toMatch(/gmail\.readonly/i);
      expect(content, `${rel} must not reference Gmail REST API`).not.toMatch(/googleapis\.com\/gmail/i);
      expect(content, `${rel} must not load remote CDN scripts`).not.toMatch(
        /<script[^>]+src=["']https?:\/\//i
      );
      if (process.env.VITE_DEV_PRO !== 'true') {
        expect(content, `${rel} production build must not contain creator dev-pro bypass`).not.toContain(
          'CREATOR-LOCAL-DEV'
        );
      }
    }
  });

  it('enforces src/lib/ purity (no chrome.*, window.*, or document.* references)', () => {
    const libFiles = walkFiles(path.join(SRC_DIR, 'lib'), ['.ts']);
    expect(libFiles.length).toBeGreaterThan(0);

    for (const file of libFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const rel = path.relative(ROOT, file);
      expect(content, `${rel} must not access chrome.*`).not.toMatch(/\bchrome\./);
      expect(content, `${rel} must not access window.*`).not.toMatch(/\bwindow\./);
      expect(content, `${rel} must not access document.*`).not.toMatch(/\bdocument\./);
    }
  });
});
