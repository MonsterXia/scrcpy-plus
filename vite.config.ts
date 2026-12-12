// SPDX-License-Identifier: MIT
import react from '@vitejs/plugin-react'
import { defineConfig, normalizePath } from 'vite'
import { productName, version } from './package.json'
import { alias, projectFile, projectRoot } from './script/lib/desktop-vite'
import { desktopOutput } from './script/lib/desktop-output.mjs'
import { browserVendorImports, commonjsInclude, reloadVendor } from './script/lib/vendor-vite.mjs'

export { alias, commonjsInclude }

const fallbackIcon = projectFile('src/renderer/assets/default-icon.svg')

export default defineConfig(({ command }) => ({
  root: projectRoot,
  base: './',
  resolve: { alias },
  define: {
    VERSION: JSON.stringify(version),
    PRODUCT_NAME: JSON.stringify(productName),
  },
  css: {
    modules: { localsConvention: 'camelCaseOnly' },
    preprocessorOptions: { scss: { api: 'modern' } },
  },
  plugins: [react(), reloadVendor(projectRoot), desktopOutput(projectRoot, 'renderer')],
  server: { port: 8080, hmr: false },
  optimizeDeps: command === 'serve' ? { include: browserVendorImports(projectRoot) } : {},
  build: {
    outDir: projectFile('dist/renderer'),
    rollupOptions: { input: { app: projectFile('index.html') } },
    commonjsOptions: { include: commonjsInclude },
    // Diagnostics read this SVG from disk and compare it with the source bytes.
    assetsInlineLimit(file) {
      if (normalizePath(file) === fallbackIcon) return false
    },
  },
}))
