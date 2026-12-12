// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { version } from 'vite'

const unique = entries => [...new Set(entries)].sort()
const style = /\.(?:css|scss|sass|less|styl|pcss)$/i
const resource = /\.(?:svg|png|jpe?g|webp|gif|ico|woff2?|otf|eot|ttf|wasm)$/i

// Keep the evidence outside the packaged directories. Rollup's module graph
// before rendering also contains imports removed by tree shaking.
/** @returns {import('vite').Plugin} */
export function desktopOutput(root, target) {
  function source(id) {
    const file = id.replace(/^\0/, '').split('?')[0]
    if (path.isAbsolute(file)) {
      const relative = path.relative(root, file).replaceAll('\\', '/')
      if (relative.startsWith('../') || path.isAbsolute(relative)) throw new Error('Unknown desktop input outside project: ' + id)
      return relative
    }
    if (/^(?:commonjsHelpers\.js|vite\/(?:modulepreload-polyfill|preload-helper)\.js|__vite-optional-peer-dep:[\w@:./-]+)$/.test(file)) {
      return 'virtual:' + file
    }
    throw new Error('Unresolved desktop input: ' + id)
  }
  return {
    name: 'desktop-delivery-' + target,
    apply: 'build',
    async writeBundle(options, bundle) {
      const outputs = []
      const included = new Set()
      for (const name of Object.keys(bundle).sort()) {
        const item = bundle[name]
        const chunk = item.type === 'chunk'
        const bytes = chunk ? item.code : item.source
        const files = []
        if (chunk) {
          for (const [id, info] of Object.entries(item.modules)) {
            // Styles are extracted and can have a zero-length JS stub.
            if (info.renderedLength || style.test(id.split('?')[0])) files.push(source(id))
          }
        } else {
          for (const file of item.originalFileNames) files.push(source(path.resolve(root, file)))
        }
        for (const file of files) included.add(file)
        outputs.push({
          name, sha256: createHash('sha256').update(bytes).digest('hex'),
          sources: unique(files),
          ...(chunk && {
            entry: item.isEntry, dynamic: item.isDynamicEntry,
            imports: unique(item.imports), dynamicImports: unique(item.dynamicImports),
            css: unique(item.viteMetadata.importedCss), assets: unique(item.viteMetadata.importedAssets),
            // createRequire(__filename)('usb') is invisible to Rollup imports.
            runtime: unique([...item.code.matchAll(/\bcreateRequire\(__filename\)\(["']([^"']+)["']\)/g)].map(match => match[1])),
          }),
        })
      }
      // Vite's CSS processor watches resolved @imports, Sass partials and
      // inlined url() inputs that never become standalone Rollup modules.
      const assets = unique(this.getWatchFiles().filter(id => path.isAbsolute(id) &&
        (style.test(id) || resource.test(id))).map(source).filter(file => !included.has(file)))
      const removed = unique([...this.getModuleIds()].filter(id => {
        const info = this.getModuleInfo(id)
        return !info.isExternal && path.isAbsolute(id) && !included.has(source(id)) && !assets.includes(source(id))
      }).map(source))
      const audit = path.resolve(options.dir, '../desktop-audit')
      await mkdir(audit, { recursive: true })
      await writeFile(path.join(audit, target + '.json'),
        JSON.stringify({ target, vite: version, outputs, assets, removed }, null, 2) + '\n')
    },
  }
}
