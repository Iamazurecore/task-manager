// ESLint setup (issue: lint in CI). Checks the app code and tests for real
// mistakes (undefined names, unused variables, unreachable code) and fails
// CI if any function becomes too complex to read and test safely.
import js from '@eslint/js';
import globals from 'globals';

// The app has no build step: each js/*.js file is a plain <script>, and the
// files share these names through the page (see the order in index.html).
const sharedAppNames = {
  // utils.js
  generateId: 'readonly', nowISO: 'readonly', debounce: 'readonly', capitalize: 'readonly',
  formatDate: 'readonly', formatCreatedDate: 'readonly', isOverdue: 'readonly',
  parseLocalDate: 'readonly', nextDueDate: 'readonly',
  createNextOccurrence: 'readonly', reorderVisibleIds: 'readonly', moveIdToIndex: 'readonly',
  // validation.js
  isValidDateOnly: 'readonly',
  // storage.js / auth.js / ui.js / sync.js / account.js
  TaskStorage: 'readonly', StorageError: 'readonly', AuthService: 'readonly',
  friendlyAuthError: 'readonly', initialsFor: 'readonly', validateCredentials: 'readonly',
  TaskUI: 'readonly', SyncService: 'readonly', AccountPanel: 'readonly',
};

export default [
  { ignores: ['js/vendor/**', 'coverage/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    files: ['js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...sharedAppNames, module: 'readonly', require: 'readonly' },
    },
    rules: {
      // Quality gate: a function with more than 15 independent paths fails CI
      // (15 is also lizard's warning limit, used in the report's metrics).
      complexity: ['error', { max: 15 }],
      // Each file defines names that other files use, so "unused" top-level
      // definitions are expected here; unused local variables are still errors.
      'no-unused-vars': ['error', { vars: 'local', args: 'after-used', caughtErrors: 'none' }],
      // Shared names are declared once in their own file and listed above for the others.
      'no-redeclare': ['error', { builtinGlobals: false }],
    },
  },
  {
    // PWA service worker (issue #27): runs in its own worker scope.
    files: ['sw.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.serviceworker, module: 'readonly' },
    },
    rules: { complexity: ['error', { max: 15 }] },
  },
  {
    files: ['tests/**/*.js', '*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
  },
];
