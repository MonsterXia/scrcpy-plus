import fs from 'node:fs'
import path from 'node:path'
import { localPackage } from './local-packages.mjs'

// npm file dependencies resolve outside node_modules; include their CJS sources.
export const commonjsInclude = [/node_modules/, /vendor[\\/]packages/]

export function browserVendorImports(root) {
  const dirs = ['src/renderer', 'src/common', 'src/share/renderer', 'src/share/common', 'vendor/ui-controls']
  // Renamed packages can leave ignored build outputs or old sources behind.
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'vendor/manifest.json'), 'utf8'))
  for (const { folder, directory } of manifest.packages.map(localPackage)) {
    if (folder.startsWith('ui-')) dirs.push(path.join(directory, 'src'))
  }
  const imports = new Set()
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(file)
      else if (/\.(ts|tsx|js)$/.test(file) && !file.endsWith('.d.ts')) {
        const source = fs.readFileSync(file, 'utf8')
        for (const match of source.matchAll(/(?:from\s*|import\s*\(|require\s*\()\s*['"](@scrcpy-plus\/utilities\/[^'"]+)['"]/g)) {
          imports.add(match[1])
        }
      }
    }
  }
  for (const dir of dirs) scan(path.join(root, dir))
  return [...imports].sort()
}

export function reloadVendor(root) {
  return {
    name: 'local-dependency-reload',
    configureServer(server) {
      let timer
      const stamp = path.join(root, 'vendor/.build-stamp')
      server.watcher.add(stamp)
      const changed = (file) => {
        const absolute = path.resolve(file)
        if (absolute !== stamp) return
        clearTimeout(timer)
        timer = setTimeout(() => server.restart(true).catch(server.config.logger.error), 200)
      }
      server.watcher.on('change', changed).on('add', changed).on('unlink', changed)
      server.httpServer?.once('close', () => {
        clearTimeout(timer)
        for (const event of ['change', 'add', 'unlink']) server.watcher.off(event, changed)
      })
    },
  }
}
