const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const root = path.resolve(__dirname, '..')
const selected = name => /^@scrcpy-plus\/(?:hdc-client|utilities|ui-.+)$/.test(name)

test('each private package resolves locally and retains its upstream attribution', async () => {
  const { localPackage } = await import('../script/lib/local-packages.mjs')
  const pkg = require('../package.json')
  const lock = require('../package-lock.json')
  const sources = require('../vendor/manifest.json').packages.map(localPackage)
  assert.equal(sources.length, 18)
  const expected = new Map(sources.map(item => [item.name, item.directory]))
  expected.set('@scrcpy-plus/ui-controls', 'vendor/ui-controls')
  assert.equal(expected.size, 19)
  assert.deepEqual(Object.keys(pkg.devDependencies).filter(selected).sort(), [...expected.keys()].sort())
  for (const { name, directory, version, upstreamName } of sources) {
    const original = require('../' + directory + '/upstream-package.json')
    assert.equal(original.name, upstreamName)
    assert.equal(original.version, version)
    assert.equal(require('../' + directory + '/package.json').name, name)
  }
  for (const [name, directory] of expected) {
    const local = require('../' + directory + '/package.json')
    assert.equal(local.private, true, name)
    assert.deepEqual(local.repository, { ...pkg.repository, directory }, name)
    assert.equal(local.bugs?.url, pkg.bugs.url, name)
    assert.equal(local.homepage, pkg.homepage, name)
    assert.equal(pkg.devDependencies[name], 'file:' + directory)
    assert.equal(fs.realpathSync(path.join(root, 'node_modules', name)),
      fs.realpathSync(path.join(root, directory)))
    assert.ok(fs.existsSync(path.join(root, directory, 'LICENSE')))
    assert.equal(lock.packages[directory].name, name)
    assert.equal(lock.packages['node_modules/' + name].resolved, directory)
  }
  for (const [key, entry] of Object.entries(lock.packages)) {
    const name = key.split('node_modules/').at(-1)
    assert.doesNotMatch(key, /(?:^|\/)(?:hdckit|licia|luna-[\w-]+)$/)
    if (!selected(name)) continue
    assert.ok(entry.link, 'remote selected package: ' + key)
    assert.equal(entry.resolved, expected.get(name))
  }
})

test('shared sources are available without a submodule checkout', () => {
  assert.equal(fs.existsSync(path.join(root, '.gitmodules')), false)
  for (const dir of ['src/share', 'src/renderer/icon']) {
    assert.equal(fs.existsSync(path.join(root, dir, '.git')), false)
  }
  for (const file of ['src/share/main/index.ts', 'src/share/renderer/main.ts', 'src/renderer/icon/add.svg']) {
    assert.ok(fs.statSync(path.join(root, file)).isFile(), file)
  }
})

test('local compiler emits callable HDC modules and rebuilds source edits', async (t) => {
  const { buildPackage } = await import('../script/lib/vendor-build.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor source & build '))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@scrcpy-plus/hdc-client' }))
  const input = path.join(dir, 'src/index.ts')
  fs.writeFileSync(input, 'export const value: number = 7')
  await buildPackage(dir)
  const output = path.join(dir, 'dist/index.js')
  assert.equal(require(output).value, 7)
  assert.ok(fs.existsSync(path.join(dir, 'dist/index.d.ts')))
  fs.writeFileSync(input, 'export const value: number = 9')
  await buildPackage(dir)
  delete require.cache[require.resolve(output)]
  assert.equal(require(output).value, 9)
  fs.writeFileSync(input, 'export const value: =')
  await assert.rejects(buildPackage(dir))
  delete require.cache[require.resolve(output)]
  assert.equal(require(output).value, 9, 'failed edits preserve the last valid output')
})

test('CSS scopes classes and IDs without changing attributes, URLs or keyframes', async () => {
  const { prefixSelectors } = await import('../script/lib/vendor-build.mjs')
  const input = '.selected:hover, #panel, .ui-menu-item, [title=".sample"] {background:url("icon.svg")} @keyframes spin {from {opacity:0} to {opacity:1}}'
  const output = prefixSelectors(input, 'ui-menu')
  assert.match(output, /\.ui-menu-selected:hover/)
  assert.match(output, /#ui-menu-panel/)
  assert.match(output, /\.ui-menu-item/)
  assert.doesNotMatch(output, /ui-menu-ui/)
  assert.match(output, /\[title="\.sample"\]/)
  assert.match(output, /url\("icon.svg"\)/)
  assert.match(output, /@keyframes spin/)
})

test('the entire Utilities compatibility package is generated from TypeScript', () => {
  const { execFileSync } = require('node:child_process')
  const status = JSON.parse(execFileSync(process.execPath, ['script/utilities-migration-status.mjs', '--json'], {
    cwd: root, encoding: 'utf8',
  }))
  assert.equal(status.total, 456)
  assert.equal(status.rewritten.length, status.total)
  assert.deepEqual(status.remaining, [])
  const utilities = path.join(root, 'vendor/packages/utilities')
  for (const name of status.rewritten) {
    for (const file of [`${name}.js`, `${name}.d.ts`, `test/${name}.js`]) {
      assert.ok(fs.statSync(path.join(utilities, file)).isFile(), file)
    }
  }
})

test('Utilities injects the TypeScript fallback flag in both modes without a runtime global', async (t) => {
  const { buildUtilities } = await import('../script/lib/utilities-build.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utilities fallback flag '))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const source = path.join(dir, 'src')
  fs.mkdirSync(source)
  fs.writeFileSync(path.join(source, 'hasFallback.ts'), 'declare const UTILITY_TEST_FALLBACK: boolean; function hasFallback(): boolean { return UTILITY_TEST_FALLBACK; } export = hasFallback;')
  for (const testMode of [false, true]) {
    buildUtilities(dir, { testMode })
    const output = path.join(dir, 'hasFallback.js')
    delete require.cache[require.resolve(output)]
    assert.doesNotMatch(fs.readFileSync(output, 'utf8'), /UTILITY_TEST_FALLBACK/)
    assert.equal(require(output)(), testMode)
  }
})

test('Utilities regenerates a mixed TypeScript and legacy package without publishing invalid edits', async (t) => {
  // Exercise mixed-source support using the fixture, even after all real inputs migrate.
  assert.ok(fs.existsSync(path.join(root, 'vendor/packages/utilities/test/cloneDeep.js')))
  const { buildPackage } = await import('../script/lib/vendor-build.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utilities source & build '))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@scrcpy-plus/utilities' }))
  const base = path.join(dir, 'src/base.ts')
  fs.writeFileSync(base, 'const base: number = 3; export = base;')
  const input = path.join(dir, 'src/double.js')
  fs.writeFileSync(input, "/* module\n * env: all\n */\n/* typescript\n * export declare function double(): number;\n */\n_('base');\nexports = () => base * 2;")
  const consumer = path.join(dir, 'src/consumer.ts')
  fs.writeFileSync(consumer, "import double = require('./double'); const value: number = double(); export = value;")
  await buildPackage(dir)
  const output = path.join(dir, 'double.js')
  assert.equal(require(output)(), 6)
  assert.equal(require(path.join(dir, 'consumer.js')), 6)
  assert.equal(require(path.join(dir, 'node.js')).base, 3)
  assert.match(fs.readFileSync(path.join(dir, 'base.d.ts'), 'utf8'), /declare const base: number/)
  fs.writeFileSync(base, 'const base: string = 3; export = base;')
  await assert.rejects(buildPackage(dir), /not assignable/)
  assert.match(fs.readFileSync(path.join(dir, 'base.d.ts'), 'utf8'), /declare const base: number/)
  fs.mkdirSync(path.join(dir, 'src/nested'))
  fs.writeFileSync(path.join(dir, 'src/nested/base.ts'), 'const value = 4; export = value;')
  fs.writeFileSync(base, "import nested = require('./nested/base'); export = nested;")
  await assert.rejects(buildPackage(dir), /Nested Utilities module output/)
  fs.writeFileSync(base, 'const base: number = 3; export = base;')
  fs.writeFileSync(path.join(dir, 'src/base.js'), '')
  await assert.rejects(buildPackage(dir), /Duplicate Utilities/)
  fs.unlinkSync(path.join(dir, 'src/base.js'))
  assert.match(fs.readFileSync(path.join(dir, 'double.d.ts'), 'utf8'), /declare function double\(\): number/)
  assert.match(fs.readFileSync(path.join(dir, 'browser.js'), 'utf8'), /exports.double/)
  fs.writeFileSync(input, fs.readFileSync(input, 'utf8').replace('base * 2', 'String(base)').replace('(): number', '(): string'))
  await assert.rejects(buildPackage(dir), /not assignable/)
  delete require.cache[require.resolve(output)]
  assert.equal(require(output)(), 6)
  assert.match(fs.readFileSync(path.join(dir, 'double.d.ts'), 'utf8'), /\(\): number/)
  fs.unlinkSync(consumer)
  await buildPackage(dir)
  delete require.cache[require.resolve(output)]
  assert.equal(require(output)(), '3')
  assert.match(fs.readFileSync(path.join(dir, 'double.d.ts'), 'utf8'), /\(\): string/)
  const valid = fs.readFileSync(input, 'utf8')
  fs.writeFileSync(input, valid.replace('(): string', '():'))
  await assert.rejects(buildPackage(dir), /Invalid Utilities declaration/)
  fs.writeFileSync(input, 'exports = ;')
  await assert.rejects(buildPackage(dir))
  assert.equal(require(output)(), '3')
  fs.unlinkSync(input)
  await buildPackage(dir)
  assert.equal(fs.existsSync(output), false)
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'node.js'), 'utf8'), /exports.double/)
})

test('all generated UI entry points and React wrappers bundle from local source', async () => {
  const { build } = require('esbuild')
  const manifest = require('../vendor/manifest.json')
  const { localPackage } = await import('../script/lib/local-packages.mjs')
  const widgets = manifest.packages.map(localPackage).filter(pkg => pkg.folder.startsWith('ui-'))
  assert.equal(widgets.length, 16)
  for (const { folder: name } of widgets) {
    const pkgDir = path.join(root, 'vendor/packages', name)
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json')))
    for (const entry of ['.', './react'].filter(e => pkg.exports[e])) {
      const result = await build({ entryPoints: [path.join(pkgDir, pkg.exports[entry].import ?? pkg.exports[entry])], bundle: true,
        write: false, platform: 'browser', format: 'esm', logLevel: 'silent' })
      assert.ok(result.outputFiles[0].contents.length)
    }
    const css = fs.readFileSync(path.join(pkgDir, name + '.css'), 'utf8')
    assert.ok(css.includes('.' + name), name)
    assert.ok(!css.includes('.' + name + '-' + name), name)
    if (fs.existsSync(path.join(pkgDir, 'src', name.slice('ui-'.length), 'icon.css'))) {
      const { JSDOM } = require('jsdom')
      const postcss = require('postcss')
      const document = new JSDOM(`<span class="${name}-icon-test"></span><span class="other ${name}-icon-test"></span><span class="icon-test"></span>`).window.document
      const fontRules = []
      postcss.parse(css).walkRules(rule => {
        if (rule.nodes.some(node => node.prop === 'font-family' && node.value.includes(name + '-icon'))) fontRules.push(rule.selector)
      })
      assert.ok(fontRules.length, name + ' defines its icon font')
      for (const selector of fontRules) {
        assert.equal(document.querySelectorAll(selector).length, 2, name + ' icon font matches only scoped icons')
      }
    }
  }
  assert.equal(typeof require('@scrcpy-plus/hdc-client').default.createClient, 'function')
  assert.equal(typeof require('@scrcpy-plus/hdc-client/dist/hdc/UiDriver').default, 'function')
})
