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
const packages = ['luna-tab', 'luna-command-palette', 'luna-setting']
const dir = path.resolve('.superpowers/style-inputs')
await mkdir(dir, { recursive: true })
const report = { renderer: [], globalStyles: [], entries: {} }
await build({ logLevel: 'warn', plugins: [{
  name: 'verify-luna-style-inputs',
  generateBundle(_, outputs) {
    const modules = new Set()
    const styles = []
    for (const out of Object.values(outputs)) {
      if (out.type === 'chunk') for (const key of Object.keys(out.modules)) modules.add(key.replaceAll('\\', '/'))
      if (out.type === 'asset' && out.fileName.endsWith('.css')) styles.push(String(out.source))
    }
    const css = styles.join('\n')
    for (const pkg of packages) {
      const inputs = [...modules].filter(key => key.includes('/vendor/packages/' + pkg + '/')).map(key => path.relative(process.cwd(), key).replaceAll('\\', '/'))
      assert.deepEqual(inputs, ['vendor/packages/' + pkg + '/' + pkg + '.css'])
      assert.ok(css.includes('.' + pkg))
      report.renderer.push(...inputs)
    }
    assert.doesNotMatch(css, /font-family:\s*["']?luna-tab-icon/)
    assert.ok(![...modules].some(key => key.includes('/components/SettingPath.') || key.includes('/node_modules/micromark/') || key.includes('/vendor/luna-controls/')))
    report.globalStyles = [...modules].filter(key => key.endsWith('/renderer/luna.scss')).map(key => path.relative(process.cwd(), key))
  },
}] })

for (const pkg of packages) {
  const css = await readFile(require.resolve(pkg + '/css'))
  const fonts = []
  postcss.parse(css).walkAtRules('font-face', rule => fonts.push(rule.toString()))
  assert.deepEqual(fonts, [])
  const entries = {}
  const name = pkg.slice(5)
  for (const [format, specifier] of Object.entries({
    esm: pkg, esmReact: pkg + '/react',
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
console.log(JSON.stringify({ renderer: report.renderer, globalStyles: report.globalStyles,
  packages: Object.keys(report.entries), inputReport: path.relative(process.cwd(), path.join(dir, 'inputs.json')) }))

