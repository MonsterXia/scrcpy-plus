import fs from 'node:fs/promises'
import path from 'node:path'

export async function vendorNotices(root) {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'vendor/manifest.json'), 'utf8'))
  const sections = ['Scrcpy Harmony — third-party source notices\n\nLocal modifications do not replace upstream authorship or licenses.']
  sections.push('Scrcpy Plus shared Electron preload, window manager, locale, logging, platform and appearance preferences\n' +
    'Scrcpy Plus shared dialogs (src/share/renderer/dialog/)\n' +
    'Scrcpy Plus screencast frame image loader (src/renderer/screencast/lib/util.ts)\n' +
    'Scrcpy Plus desktop application menu (src/main/lib/menu.ts)\n' +
    'Scrcpy Plus workspace panel preferences (src/renderer/main/store/application.ts, src/renderer/main/store/layout.ts, src/renderer/main/store/process.ts, src/renderer/main/store/panelPreferences.ts)\n' +
    'Scrcpy Plus desktop profile store registry (src/main/lib/store.ts)\n' +
    'Scrcpy Plus desktop startup and shutdown wiring (src/main/index.ts)\n' +
    await fs.readFile(path.join(root, 'LICENSES/MIT.txt'), 'utf8'))
  sections.push('custom-electron-titlebar\n' +
    await fs.readFile(path.join(root, 'node_modules/custom-electron-titlebar/LICENSE'), 'utf8'))
  for (const name of ['react', 'react-dom', 'scheduler', 'mobx', 'mobx-react-lite', 'use-sync-external-store']) {
    const license = await fs.readFile(path.join(root, 'node_modules', name, 'LICENSE'), 'utf8')
    sections.push(name + '\n' + license)
  }
  for (const pkg of manifest.packages) {
    const license = await fs.readFile(path.join(root, 'vendor/packages', pkg.name, 'LICENSE'), 'utf8')
    sections.push(`${pkg.name} ${pkg.version}\n${pkg.repository}\nSource commit: ${pkg.gitHead}\n\n${license}`)
  }
  for (const source of manifest.sharedSources) {
    sections.push(`${source.path}\n${source.repository}\nSource commit: ${source.commit}\n${source.license}`)
  }
  const sourceNotices = [
    'vendor/scrcpy-server/LICENSE', 'node_modules/node-addon-api/LICENSE.md',
    'node_modules/usb/LICENSE', 'node_modules/usb/libusb/COPYING', 'node_modules/ws/LICENSE',
  ]
  const tango = path.join(root, 'vendor/tango/SOURCE.json')
  try {
    const source = JSON.parse(await fs.readFile(tango, 'utf8'))
    for (const pkg of source.packages) {
      const name = pkg.name.split('/').at(-1)
      sections.push(`${pkg.name} ${pkg.version}\nVendored original TypeScript source from npm\n` + await fs.readFile(path.join(root, 'vendor/tango', name, 'LICENSE'), 'utf8'))
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  for (const file of sourceNotices) {
    try { sections.push(`${file}\n\n` + await fs.readFile(path.join(root, file), 'utf8')) }
    catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  return sections.join('\n\n' + '='.repeat(72) + '\n\n') + '\n'
}
