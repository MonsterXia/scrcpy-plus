// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { isBuiltin } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { compileFunction } = require('node:vm')

const root = path.resolve(__dirname, '..')

async function buildOutput(configFile, target, entry) {
  const { build } = await import('vite')
  const result = await build({
    configFile: path.join(root, configFile),
    logLevel: 'silent',
    build: { write: false, ...(entry && { lib: { entry } }) },
    plugins: [{
      name: 'check-desktop-output-directory',
      configResolved(config) {
        assert.equal(path.resolve(config.root, config.build.outDir), path.join(root, 'dist', target))
      },
    }],
  })
  return [result].flat().flatMap(bundle => bundle.output)
}

function hasModule(chunk, suffix) {
  return chunk.moduleIds.some(id => id.endsWith('/' + suffix))
}

for (const target of ['main', 'preload']) {
  test(`production ${target} loads as one Electron CommonJS entry`, async () => {
    const output = await buildOutput(`vite.${target}.ts`, target)
    assert.deepEqual(output.map(file => file.fileName), ['index.js'])
    const [entry] = output
    assert.ok(entry.isEntry && hasModule(entry, `src/${target}/index.ts`))
    assert.match(entry.code, /require\(["']electron["']\)/)
    assert.ok(entry.imports.includes('electron'))
    assert.ok(entry.imports.some(isBuiltin))
    assert.ok(entry.imports.every(id => isBuiltin(id) || id === 'electron' || (target === 'main' && id === 'usb')))
    if (target === 'main') {
      assert.ok(hasModule(entry, 'node_modules/electron-updater/out/AppUpdater.js'))
      assert.ok(Object.entries(entry.modules).some(([id, info]) =>
        id.endsWith('/vendor/tango/adb/esm/daemon/mod-inverse.js') && info.renderedLength > 0))
      assert.ok(Object.entries(entry.modules).some(([id, info]) =>
        id.endsWith('/src/main/lib/updaterLazy.ts') && info.renderedLength > 0))
      assert.ok(!entry.moduleIds.some(id => id.includes('/node_modules/lazy-val/')))
      assert.doesNotMatch(entry.code, /["']lazy-val(?:\/[^"']*)?["']/)
      for (const module of ['fs-extra/lib/fs/index.js', 'electron-updater/node_modules/fs-extra/lib/fs/index.js',
        'plist/dist/parse.js', '@xmldom/xmldom/lib/dom-parser.js']) {
        const input = path.join(root, 'node_modules', module).replaceAll('\\', '/')
        assert.ok(entry.modules[input]?.renderedLength > 0, 'No rendered code from ' + module)
      }
      assert.ok(hasModule(entry, 'node_modules/plist/dist/parse.js'))
      assert.ok(!hasModule(entry, 'node_modules/plist/dist/parse.browser.js'))
      assert.match(entry.code, /createRequire\(__filename\)\(["']usb["']\)/)
    } else {
      for (const module of ['src/preload/main.ts', 'src/share/preload/node.ts', 'src/share/preload/preload.ts']) {
        assert.ok(hasModule(entry, module), module)
      }
    }
  })
}

test('bundled AppUpdater shares concurrent config and rollout reads and reloads a changed config', async () => {
  // Direct Node imports bypass the desktop alias. Exercise the actual CJS consumer through Vite.
  const [entry] = await buildOutput('vite.main.ts', 'main', require.resolve('electron-updater/out/AppUpdater'))
  assert.ok(hasModule(entry, 'src/main/lib/updaterLazy.ts'))
  const mod = { exports: {} }
  const run = compileFunction(entry.code, ['module', 'exports', 'require', '__filename', '__dirname'])
  run(mod, mod.exports, id => id === 'electron' ? {} : require(id), __filename, __dirname)
  const updater = new mod.exports.AppUpdater(undefined, { version: '1.0.0', whenReady: async () => {} })
  let configs = 0, ids = 0
  class Provider {
    setRequestHeaders(headers) { this.headers = headers }
    async getLatestVersion() { return this.headers['x-user-staging-id'] }
  }
  updater.loadUpdateConfig = async () => {
    configs++
    return { provider: 'custom', updateProvider: Provider }
  }
  updater.getOrCreateStagingUserId = async () => 'user-' + ++ids
  assert.equal(updater.configOnDisk.hasValue, false)
  assert.equal(updater.stagingUserIdPromise.hasValue, false)
  const check = async () => (await updater.getUpdateInfoAndProvider()).info
  assert.deepEqual(await Promise.all([check(), check()]), ['user-1', 'user-1'])
  assert.equal(configs, 1)
  updater.updateConfigPath = 'changed.yml'
  assert.equal(updater.configOnDisk.hasValue, false)
  assert.equal(await check(), 'user-1')
  assert.equal(configs, 2)
  assert.equal(ids, 1)
})

test('production renderer loads its HTML, lazy pages and styles from local files', async () => {
  const output = await buildOutput('vite.config.ts', 'renderer')
  const byFile = new Map(output.map(asset => [asset.fileName, asset]))
  const html = byFile.get('index.html').source
  const [, script] = html.match(/src="\.\/([^"]+\.js)"/)
  const [, stylesheet] = html.match(/href="\.\/([^"]+\.css)"/)
  assert.ok(byFile.has(stylesheet))
  const entry = byFile.get(script)
  assert.ok(hasModule(entry, 'src/renderer/main.tsx'))
  const pages = entry.dynamicImports.map(file => byFile.get(file))
  assert.ok(pages.some(chunk => Object.entries(chunk.modules).some(([id, info]) =>
    id.endsWith('/node_modules/@xmldom/xmldom/lib/dom-parser.js') && info.renderedLength > 0)))
  for (const page of ['renderer/main', 'renderer/update', 'renderer/native-mirror', 'renderer/screencast',
    'share/renderer/video', 'share/renderer/terminal', 'share/renderer/process', 'share/renderer/about']) {
    assert.ok(pages.some(chunk => hasModule(chunk, `src/${page}/App.tsx`)), page)
  }
  const chunks = output.filter(file => file.type === 'chunk')
  assert.ok(chunks.some(chunk => hasModule(chunk, 'src/common/util.ts')))
  const { productName, version } = require('../package.json')
  const update = pages.find(chunk => hasModule(chunk, 'src/renderer/update/App.tsx'))
  assert.ok(update.code.includes(JSON.stringify(version)))
  assert.ok(entry.code.includes(JSON.stringify(productName)))
  for (const chunk of chunks) {
    for (const file of [...chunk.imports, ...chunk.dynamicImports, ...chunk.viteMetadata.importedCss]) {
      assert.ok(byFile.has(file), `${chunk.fileName} references missing ${file}`)
    }
  }
  const icon = output.find(asset => asset.type === 'asset' && asset.name === 'default-icon.svg')
  assert.deepEqual(Buffer.from(icon.source), fs.readFileSync(path.join(root, 'src/renderer/assets/default-icon.svg')))
})

test('renderer prebundling follows the manifest across UI package renames', async t => {
  const { browserVendorImports } = await import('../script/lib/vendor-vite.mjs')
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-imports-'))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  const write = (file, contents) => {
    const output = path.join(project, file)
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.writeFileSync(output, contents)
  }
  for (const dir of ['src/renderer', 'src/common', 'src/share/renderer', 'src/share/common', 'vendor/ui-controls']) {
    fs.mkdirSync(path.join(project, dir), { recursive: true })
  }
  const packages = [{ name: 'licia' }, { name: 'hdckit' }, { name: 'luna-logcat' }]
  write('vendor/manifest.json', JSON.stringify({ packages }))
  write('vendor/packages/ui-log-viewer/src/log-viewer/index.ts', "import trim from '@scrcpy-plus/utilities/trim'")
  write('vendor/packages/ui-logcat/cjs/index.js', "require('@scrcpy-plus/utilities/obsolete')")
  write('vendor/packages/ui-logcat/esm/index.js', "import old from '@scrcpy-plus/utilities/obsolete'")
  write('vendor/packages/ui-logcat/ui-logcat.css', '.old {}')

  await t.test('generated files left without a source directory do not block startup', () => {
    assert.deepEqual(browserVendorImports(project), ['@scrcpy-plus/utilities/trim'])
  })
  await t.test('unregistered source trees cannot contribute imports', () => {
    write('vendor/packages/ui-logcat/src/index.ts', "import old from '@scrcpy-plus/utilities/obsolete'")
    write('vendor/packages/ui-unrelated/src/index.js', "require('@scrcpy-plus/utilities/unrelated')")
    assert.deepEqual(browserVendorImports(project), ['@scrcpy-plus/utilities/trim'])
  })
  await t.test('missing sources in a registered package still fail', () => {
    packages.push({ name: 'luna-data-grid' })
    write('vendor/manifest.json', JSON.stringify({ packages }))
    const missing = { code: 'ENOENT', path: path.join(project, 'vendor/packages/ui-data-grid/src') }
    assert.throws(() => browserVendorImports(project), missing)
    write('vendor/packages/ui-data-grid/package.json', '{}')
    assert.throws(() => browserVendorImports(project), missing)
  })
})

test('renderer development prebundles linked packages and reloads on vendor builds', async () => {
  const { resolveConfig } = await import('vite')
  const config = await resolveConfig({ configFile: path.join(root, 'vite.config.ts') }, 'serve')
  assert.equal(config.server.port, 8080)
  assert.equal(config.server.hmr, false)
  assert.ok(config.plugins.some(plugin => plugin.name === 'local-dependency-reload'))
  assert.ok(config.optimizeDeps.include.includes('@scrcpy-plus/utilities/getUrlParam'))
})
