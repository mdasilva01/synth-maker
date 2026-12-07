import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // data/ holds the sound check-up's record (its render harness is kept as it ran).
  globalIgnores(['dist', 'data']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    files: ['**/*.test.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/audio/worklets/**/*.js'],
    languageOptions: { globals: globals.audioWorklet },
  },
])
