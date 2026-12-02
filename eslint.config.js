// SPDX-License-Identifier: MIT
const { defineConfig, globalIgnores } = require('eslint/config')
const javascript = require('@eslint/js')
const typescript = require('typescript-eslint')
const formatting = require('eslint-config-prettier/flat')
const { node } = require('globals')

module.exports = defineConfig(
  globalIgnores(['**/wire.d.ts']),
  {
    name: 'scrcpy-plus/source',
    extends: [javascript.configs.recommended, typescript.configs.recommended],
    languageOptions: { globals: node },
    rules: {
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  formatting
)
