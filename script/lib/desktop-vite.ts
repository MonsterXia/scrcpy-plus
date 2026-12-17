// SPDX-License-Identifier: MIT
import { isBuiltin } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizePath, type UserConfig } from 'vite'
import { commonjsInclude } from './vendor-vite.mjs'
import { desktopOutput } from './desktop-output.mjs'

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url))

export function projectFile(relative: string) {
  return normalizePath(path.resolve(projectRoot, relative))
}

export const alias = {
  common: projectFile('src/common'),
  share: projectFile('src/share'),
}

export function electronBundle(target: 'main' | 'preload'): UserConfig {
  const mainProcess = target === 'main'
  return {
    root: projectRoot,
    plugins: [desktopOutput(projectRoot, target)],
    // Vite resolves absent optional peers to empty modules. ws would call
    // their missing methods instead of falling back to the built-in codecs.
    define: mainProcess ? {
      'process.env.WS_NO_BUFFER_UTIL': 'true',
      'process.env.WS_NO_UTF_8_VALIDATE': 'true',
    } : undefined,
    resolve: {
      // Only the desktop updater uses this implementation. Build tools still
      // resolve their own lazy-val dependency through Node.
      alias: mainProcess ? [
        ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
        { find: /^lazy-val$/, replacement: projectFile('src/main/lib/updaterLazy.ts') },
      ] : alias,
      // USB device enumeration needs plist's Node parser in the main process.
      ...(mainProcess && {
        conditions: ['node', 'module', 'development|production'],
        mainFields: ['main', 'module'],
      }),
    },
    build: {
      outDir: projectFile(`dist/${target}`),
      lib: {
        entry: projectFile(`src/${target}/index.ts`),
        formats: ['cjs'],
        fileName: () => 'index.js',
      },
      commonjsOptions: { include: commonjsInclude },
      rollupOptions: {
        external(id) {
          return isBuiltin(id) || id === 'electron' || (mainProcess && id === 'usb')
        },
      },
    },
  }
}
