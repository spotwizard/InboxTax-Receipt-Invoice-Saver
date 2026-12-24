import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'verification-artifacts/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'src/**/*.tsx', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Deterministic boundary guardrail: src/lib/ must remain 100% pure (no chrome.* or DOM APIs)
    files: ['src/lib/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'chrome', message: 'src/lib/ must be pure and cannot use chrome.* APIs.' },
        { name: 'window', message: 'src/lib/ must be pure and cannot use DOM window.' },
        { name: 'document', message: 'src/lib/ must be pure and cannot use DOM document.' },
        { name: 'navigator', message: 'src/lib/ must be pure and cannot use browser navigator.' },
        { name: 'location', message: 'src/lib/ must be pure and cannot use browser location.' },
        { name: 'HTMLElement', message: 'src/lib/ must be pure and cannot use DOM types.' },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../content/*', '../background/*', '../popup/*'],
              message: 'src/lib/ cannot import from browser-coupled layers.',
            },
          ],
        },
      ],
    },
  }
);
