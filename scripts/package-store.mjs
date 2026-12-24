import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const version = pkg.version || '1.0.0';

// 1. Clean production build (explicitly unset VITE_DEV_PRO)
const prodEnv = { ...process.env };
delete prodEnv.VITE_DEV_PRO;

console.log('1/3 Running clean production build (VITE_DEV_PRO unset)...');
execSync('npm run build', { stdio: 'inherit', env: prodEnv });

// 2. Run lint & all deterministic constraint tests against the built dist/
console.log('2/3 Running lint and security/constraint tests...');
execSync('npm run lint && npm test', { stdio: 'inherit', env: prodEnv });

// 3. Zip ONLY dist/ into release/receiptzip-v<version>.zip
const releaseDir = path.join(ROOT, 'release');
fs.mkdirSync(releaseDir, { recursive: true });
const outZip = path.join(releaseDir, `receiptzip-v${version}.zip`);
if (fs.existsSync(outZip)) {
  fs.rmSync(outZip);
}

console.log(`3/3 Packaging dist/ -> ${path.relative(ROOT, outZip)}...`);
execSync(`cd "${path.join(ROOT, 'dist')}" && zip -r "${outZip}" . -x "*.DS_Store"`, {
  stdio: 'inherit',
});

const stats = fs.statSync(outZip);
console.log(
  `\nStore package ready: ${path.relative(ROOT, outZip)} (${(stats.size / 1024).toFixed(1)} KB)`
);
