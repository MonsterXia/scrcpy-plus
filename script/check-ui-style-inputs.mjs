// Inspect the production Rollup inputs and the independent public-entry bundles.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { build as bundle } from 'esbuild'
import { build } from 'vite'
import postcss from 'postcss'

const require = createRequire(import.meta.url)
const packages = ['ui-tab', 'ui-command-palette', 'ui-setting']
const dir = path.resolve('.superpowers/style-inputs')
await mkdir(dir, { recursive: true })
const tabWoff = '834f45ad9227a14795a260580f1c0ca2ca394c6c4dbf8fc552607ad23393526e'
const report = { renderer: [], globalStyles: [], tabWoffOwners: [], entries: {} }
await build({ logLevel: 'warn', plugins: [{
  name: 'verify-ui-style-inputs',
  generateBundle(_, outputs) {
    const modules = new Set()
    const styles = []
    for (const out of Object.values(outputs)) {
      if (out.type === 'chunk') for (const key of Object.keys(out.modules)) modules.add(key.replaceAll('\\', '/'))
      if (out.type === 'asset' && out.fileName.endsWith('.css')) styles.push(String(out.source))
    }
    const css = styles.join('\n')
    // Vite folds the @imports from window-controls.css into a single Rollup module.
    const dependencies = new Set([...modules, ...this.getWatchFiles().map(file => file.replaceAll('\\', '/'))])
    for (const pkg of packages) {
      const inputs = [...dependencies].filter(key => key.includes('/vendor/packages/' + pkg + '/')).map(key => path.relative(process.cwd(), key).replaceAll('\\', '/'))
      assert.deepEqual(inputs, ['vendor/packages/' + pkg + '/' + pkg + '.css'])
      assert.ok(css.includes('.' + pkg))
      report.renderer.push(...inputs)
    }
    postcss.parse(css).walkAtRules('font-face', face => {
      const family = face.nodes.find(node => node.prop === 'font-family')?.value
      assert.ok(!family?.includes('ui-tab-icon'))
      for (const declaration of face.nodes.filter(node => node.prop === 'src')) {
        for (const match of declaration.value.matchAll(/;base64,([\w+/=]+)/gi)) {
          const digest = createHash('sha256').update(Buffer.from(match[1], 'base64')).digest('hex')
          if (digest === tabWoff) report.tabWoffOwners.push(family)
        }
      }
    })
    const excluded = ['/components/SettingPath.', '/test/fixtures/ui-styles/', '/node_modules/micromark/', '/vendor/ui-controls/']
    for (const key of dependencies) assert.ok(!excluded.some(part => key.includes(part)), key)
    report.globalStyles = [...modules].filter(key => key.endsWith('/renderer/widgets.scss')).map(key => path.relative(process.cwd(), key))
  },
}] })

for (const pkg of packages) {
  const packageName = '@scrcpy-plus/' + pkg
  const css = await readFile(require.resolve(packageName + '/css'))
  const fonts = []
  postcss.parse(css).walkAtRules('font-face', rule => fonts.push(rule.toString()))
  assert.deepEqual(fonts, [])
  const entries = {}
  const name = pkg.slice('ui-'.length)
  for (const [format, specifier] of Object.entries({
    esm: packageName, esmReact: packageName + '/react',
    cjs: './vendor/packages/' + pkg + '/cjs/' + name + '/index.js',
    cjsReact: './vendor/packages/' + pkg + '/cjs/' + name + '/react.js',
  })) {
    const inputs = await bundle({
      stdin: { contents: 'import * as entry from ' + JSON.stringify(specifier) + '; window.api = entry', resolveDir: process.cwd() },
      format: 'iife', bundle: true, write: false, metafile: true, platform: 'browser',
    })
    const files = [...new Set(Object.values(inputs.metafile.outputs).flatMap(output =>
      Object.entries(output.inputs).filter(([key, metrics]) => key !== '<stdin>' && metrics.bytesInOutput > 0).map(([key]) => key)
    ))].sort()
    assert.ok(!files.some(key => key.includes('/share/') || key.endsWith('/icon.css')))
    entries[format] = files
  }
  report.entries[pkg] = { entries, cssBytes: css.length, cssSha256: createHash('sha256').update(css).digest('hex') }
}
await writeFile(path.join(dir, 'inputs.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ renderer: report.renderer, globalStyles: report.globalStyles, tabWoffOwners: report.tabWoffOwners,
  packages: Object.keys(report.entries), inputReport: path.relative(process.cwd(), path.join(dir, 'inputs.json')) }))
