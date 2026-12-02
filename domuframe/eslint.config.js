// ESLint flat config. Three separate targets with different language levels:
// backend/tests/scripts (modern Node ESM), the legacy display client (ES5
// scripts) and the admin client (modern browser).
import js from '@eslint/js';
import globals from 'globals';

const shared = {
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
  eqeqeq: ['error', 'always'],
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'prefer-const': 'error',
};

export default [
  { ignores: ['node_modules/**', '.dev-data/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js', 'scripts/**/*.js', 'tests/**/*.js', '*.config.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: { ...shared, 'no-control-regex': 'off' },
  },
  {
    files: ['public/display/**/*.js'],
    languageOptions: {
      ecmaVersion: 5,
      sourceType: 'script',
      globals: { ...globals.browser, DF: 'writable' },
    },
    rules: {
      ...shared,
      // ES5 has no optional catch binding; unused catch parameters are unavoidable.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-redeclare': ['error', { builtinGlobals: false }],
      'prefer-const': 'off',
      'no-var': 'off',
      'no-restricted-globals': ['error',
        { name: 'fetch', message: 'Use XMLHttpRequest (ADR 0002).' },
        { name: 'Promise', message: 'Promises are not guaranteed on legacy WebViews (ADR 0002).' },
        { name: 'requestAnimationFrame', message: 'Not needed; avoid animation APIs.' }],
      'no-restricted-properties': ['error',
        { property: 'classList', message: 'Use DF.setClass (ADR 0002).' },
        { property: 'dataset', message: 'Use getAttribute (ADR 0002).' },
        { property: 'insertAdjacentHTML', message: 'Only region replacement is allowed.' }],
    },
  },
  {
    // Code inside page.evaluate() runs in the browser.
    files: ['tests/e2e/**/*.js', 'scripts/screenshots.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['public/admin/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser } },
    rules: shared,
  },
];
