// SPDX-License-Identifier: MIT
// Run after build:vendor. Prints a per-package inventory for the current renderer.
import { localPackage } from './lib/local-packages.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => fs.readFileSync(file, 'utf8')
const manifest = JSON.parse(read(path.join(root, 'vendor/manifest.json')))
const packages = manifest.packages.map(localPackage).filter(pkg => pkg.folder.startsWith('ui-'))

function imports(file) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest)
  return source.statements.filter(ts.isImportDeclaration).map(node => node.moduleSpecifier.text)
}

const inventory = {}
for (const { name, folder, directory, version, gitHead } of packages) {
  const dir = path.join(root, directory)
  const pkg = JSON.parse(read(path.join(dir, 'package.json')))
  const source = path.join(dir, 'src')
  const files = fs.readdirSync(source, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry =>
      path.relative(source, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort()
  const dependencies = new Set()
  const utilities = { component: new Set(), shared: new Set() }
  for (const file of files.filter(file => /\.tsx?$/.test(file))) {
    for (const specifier of imports(path.join(source, file))) {
      const dependency = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')
      if (dependency !== name && dependency.startsWith('@scrcpy-plus/ui-')) dependencies.add(dependency)
      if (dependency === '@scrcpy-plus/utilities') {
        utilities[file.startsWith('share/') ? 'shared' : 'component'].add(specifier)
      }
    }
  }
  inventory[folder] = {
    name, version, gitHead, main: pkg.main, module: pkg.module, exports: pkg.exports,
    files, uiDependencies: [...dependencies].sort(),
    componentUtilities: [...utilities.component].sort(), sharedUtilities: [...utilities.shared].sort(),
    rendererJs: [], rendererCssInputs: [], rendererIconFonts: [],
  }
}

const outputs = await build({ root, logLevel: 'silent', build: { write: false }, plugins: [{
  name: 'inventory-ui-renderer',
  generateBundle(_, bundle) {
    for (const id of this.getModuleIds()) {
      const css = id.replaceAll('\\', '/').match(/\/vendor\/packages\/(ui-[\w-]+)\/([^/?]+\.css)$/)
      if (css) inventory[css[1]].rendererCssInputs.push(css[2])
    }
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue
      for (const [file, module] of Object.entries(chunk.modules)) {
        const match = file.replaceAll('\\', '/').match(/\/vendor\/packages\/(ui-[\w-]+)\/((?:cjs|esm)\/.+\.js)$/)
        if (match && module.renderedLength) inventory[match[1]].rendererJs.push(match[2])
      }
    }
  },
}] })
for (const { output } of [outputs].flat()) {
  for (const asset of output.filter(asset => asset.type === 'asset' && asset.fileName.endsWith('.css'))) {
    const css = String(asset.source)
    for (const font of css.matchAll(/@font-face\s*\{[^}]*?font-family:\s*["']?(ui-[\w-]+)-icon\b/gi)) {
      if (inventory[font[1]]) inventory[font[1]].rendererIconFonts.push(asset.fileName)
    }
  }
}
console.log(JSON.stringify(inventory, null, 2))
