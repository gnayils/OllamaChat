import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

/**
 * Layers, bottom to top: types ← constants ← utils ← api/shared ← services ←
 * hooks ← components. A layer may only import itself and the layers to its
 * left; the worker (`background/`) may import the API layer, and `dev/` is a
 * development-only harness with no dependants. These rules make the dependency
 * direction machine-checked instead of a convention in a document.
 *
 * `types/index.ts` is also the one import surface for data shapes: a deep import
 * into a type module would give the same shape two paths, so every layer config
 * appends `typesBarrelOnly` below.
 */
const typesBarrelOnly = {
  group: ['**/types/**'],
  message: 'Import type shapes through the types/ barrel (`.../types`), not a module inside it.',
}

const layerBoundaries = [
  {
    files: ['src/types/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/constants/**', '**/utils/**', '**/api/**', '**/shared/**', '**/services/**', '**/hooks/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'types/ holds data shapes only: no dependency on runtime layers.',
        }],
      }],
    },
  },
  {
    files: ['src/constants/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/utils/**', '**/api/**', '**/shared/**', '**/services/**', '**/hooks/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'constants/ may depend only on types/ and other constants.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/utils/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/api/**', '**/shared/**', '**/services/**', '**/hooks/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'utils/ is the bottom runtime layer: it may depend only on types/, constants/ and utils.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/api/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/shared/**', '**/services/**', '**/hooks/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'api/ is fetch and parsing only: it may depend on types/, constants/ and utils.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/api/**', '**/services/**', '**/hooks/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'shared/ is the page↔worker protocol: it may depend on types/, constants/ and utils.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/services/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/api/**', '**/hooks/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'services/ is the page-side domain layer: HTTP belongs to api/ and the worker.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/hooks/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/api/**', '**/components/**', '**/background/**', '**/dev/**'],
          message: 'hooks/ own state over services: they may not reach into api/, components/ or the worker.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/api/**', '**/background/**', '**/dev/**'],
          message: 'components/ render state: network calls go through hooks/ and services/.',
        }, typesBarrelOnly],
      }],
    },
  },
  {
    files: ['src/background/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/hooks/**', '**/components/**', '**/dev/**'],
          message: 'the service worker may not depend on page-side React code.',
        }, typesBarrelOnly],
      }],
    },
  },
]

/**
 * Two properties the layering alone does not state: React belongs to the
 * interactive layers, and api/ is plain HTTP that could run outside an
 * extension. Both are conventions today; these rules make them fail lint.
 */
const frameworkFreeLayers = {
  files: ['src/{types,constants,utils,api,shared,services,background}/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-syntax': ['error', {
      selector: 'ImportDeclaration[source.value=/^react($|\\/)/]',
      message: 'React belongs to hooks/ and components/: lower layers stay framework-free.',
    }],
  },
}

const chromeFreeLayers = {
  files: ['src/api/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-globals': ['error', {
      name: 'chrome',
      message: 'api/ is pure HTTP: chrome.* belongs to background/, shared/, services/ or hooks/.',
    }],
  },
}

/**
 * Colour roles come from the semantic tokens in src/styles/globals.css, which
 * carry their own light and dark values (`tailwind.config.js` uses
 * `darkMode: 'media'`). The chips and links once grew a second scheme from raw
 * Tailwind palette classes plus hand-written `dark:` variants; these selectors
 * keep both out of the files that write class names.
 */
const PALETTE_COLORS =
  '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)'
const PALETTE_UTILITY =
  `(?:^|[\\s:\`])(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|placeholder|accent|caret)-${PALETTE_COLORS}-[0-9]{2,3}`
const paletteMessage =
  'Use a semantic colour token from globals.css (surface-*, text-*, border-*, status-*, link*, surface-destructive*) instead of a Tailwind palette colour.'
const darkVariantMessage =
  'Dark values belong to the CSS variables in globals.css (darkMode: media); do not hand-write `dark:` utility variants.'

const colourClassesOnly = {
  files: ['src/components/**/*.{ts,tsx}', 'src/assets/icons/**/*.{ts,tsx}', 'src/App.tsx'],
  rules: {
    'no-restricted-syntax': ['error',
      { selector: `Literal[value=/${PALETTE_UTILITY}/]`, message: paletteMessage },
      { selector: `TemplateElement[value.raw=/${PALETTE_UTILITY}/]`, message: paletteMessage },
      { selector: 'Literal[value=/\\bdark:/]', message: darkVariantMessage },
      { selector: 'TemplateElement[value.raw=/\\bdark:/]', message: darkVariantMessage },
    ],
  },
}

/** console.* is allowed only in the logger, so verbosity stays one switch. */
const loggerOnlyConsole = [
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: { 'no-console': 'error' },
  },
  {
    files: ['src/utils/logger.ts'],
    rules: { 'no-console': 'off' },
  },
]

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  ...layerBoundaries,
  frameworkFreeLayers,
  chromeFreeLayers,
  colourClassesOnly,
  ...loggerOnlyConsole,
])
