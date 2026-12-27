// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const asar = require('@electron/asar')

const target = 'win32-x64'
const notice = 'THIRD_PARTY_NOTICES.txt'
const separator = '\n\n' + '='.repeat(72) + '\n\n'
const license = 'Copyright 2026 Fixture author\nPermission and all required terms.\nFinal line.\n'

async function fixture(t) {
  const { build, version } = await import('vite')
  const { desktopOutput } = await import('../script/lib/desktop-output.mjs')
  const { desktopInventory } = await import('../script/lib/desktop-inventory.mjs')
  const { desktopMaterials, materialPins } = await import('../script/lib/desktop-materials.mjs')
  const { writeDesktopNotices } = await import('../script/lib/desktop-notices.mjs')
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'desktop notices ')))
  const stage = path.join(root, 'dist')
  const resources = path.join(root, 'resources')
  const archive = path.join(resources, 'app.asar')
  t.after(() => {
    asar.uncache(archive)
    fs.rmSync(root, { recursive: true, force: true })
  })
  function write(file, value) {
    const full = path.join(root, file)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value))
  }
  const read = file => fs.readFileSync(path.join(root, file), 'utf8')
  for (const file of [
    'LICENSES/MIT.txt', 'LICENSES/AGPL-3.0.txt', 'src/renderer/icon/LICENSE',
    'vendor/scrcpy-server/LICENSE', 'vendor/scrcpy-server/ATTRIBUTION.txt',
    ...['members.json', 'sdk.json', 'notice-inputs.json', 'libusb-COPYING', 'libusb-AUTHORS', 'sdk-notices.txt',
      'hdc-sdk-reference-notices.txt',
      'hdc-reference-notices.txt', 'hdc-winpthreads-reference.txt', 'hypium-cjson-LICENSE'].map(name => 'vendor/harmony-host/' + name),
    ...['manifest.json', 'hoscrcpy-musl-COPYRIGHT', 'README.md', 'LICENSE', 'embedded-reference-notices.txt', 'xdevice-devicetest-LICENSE']
      .map(name => 'vendor/native-video/' + name),
  ]) write(file, fs.readFileSync(file))
  write('vendor/manifest.json', { packages: [], sharedSources: [] })
  write('vendor/tango/SOURCE.json', { packages: [] })
  const manifest = { name: 'demo', version: '1.0.0', license: 'MIT', dependencies: { outside: '1.0.0' }, devDependencies: { electron: '45.0.0' } }
  const packages = { '': manifest, 'node_modules/vite': { version } }
  function moduleAt(directory, name, revision, text, dependencies = {}) {
    const pkg = { name, version: revision, license: 'MIT', dependencies, type: 'module', main: 'index.js', sideEffects: false }
    const pin = { ...pkg, resolved: 'https://example.test/' + name + '-' + revision + '.tgz', integrity: 'fixture-' + revision }
    packages[directory] = pin
    for (const prefix of directory.startsWith('node_modules/outside') ? ['', 'dist/'] : ['']) {
      const folder = prefix + directory
      write(folder + '/package.json', pkg)
      write(folder + '/index.js', 'export default ' + JSON.stringify(directory))
      write(folder + '/LICENSE', text)
    }
  }
  for (const name of ['preload-only', 'shared', 'lazy', 'removed', 'build-only']) moduleAt('node_modules/' + name, name, '1.0.0', license)
  moduleAt('node_modules/lazy/node_modules/shared', 'shared', '2.0.0', 'Copyright Second author\nOther terms.')
  moduleAt('node_modules/preload-only/node_modules/shared', 'shared', '1.0.0', 'Copyright Alternate\nDifferent terms.')
  moduleAt('vendor/new-package', 'linked', '3.0.0', license)
  packages['node_modules/linked'] = { link: true, resolved: 'vendor/new-package' }
  moduleAt('node_modules/outside', 'outside', '1.0.0', license, { helper: '2.0.0' })
  moduleAt('node_modules/outside/node_modules/helper', 'helper', '2.0.0', license)
  for (const prefix of ['', 'dist/']) {
    write(prefix + 'node_modules/outside/lib/NOTICE.txt', 'Embedded dependency terms')
    write(prefix + 'node_modules/outside/theme.css', '/*! Copyright External stylesheet */\n.menu { color: blue }')
  }
  write('node_modules/preload-only/NOTICE', 'Upstream NOTICE\nAdditional terms')
  write('node_modules/preload-only/index.js', 'import s from "shared"; export default s + "preload only"')
  write('node_modules/lazy/index.js', 'import s from "shared"; export default s + "lazy"')
  write('vendor/new-package/widget.css', '/*! Copyright Independent styles, @license MIT */\n.widget { color: red }')
  write('src/main.js', 'import s from "shared"; import ext from "outside"; console.log(s, ext)')
  write('src/preload.js', 'import s from "shared"; import p from "preload-only"; console.log(p, s)')
  write('src/renderer.js', 'import unused from "removed"; import link from "linked/index.js"; import "linked/widget.css"; console.log(link, import("lazy"))')
  write('package.json', manifest)
  write('package-lock.json', { packages })
  write('dist/package.json', manifest)
  write('dist/LICENSE', read('LICENSES/MIT.txt'))
  for (const entry of ['main', 'preload', 'renderer']) {
    await build({
      root, configFile: false, logLevel: 'silent', publicDir: false,
      plugins: [desktopOutput(root, entry)],
      resolve: { alias: { linked: path.join(root, 'vendor/new-package').replaceAll('\\', '/') } },
      build: {
        outDir: path.join(stage, entry), minify: false, cssCodeSplit: true,
        lib: { entry: path.join(root, 'src', entry + '.js'), formats: ['es'], fileName: () => 'index.js', cssFileName: 'styles' },
        rollupOptions: { external: ['outside'] },
      },
    })
  }
  // The fixture uses library mode for its synthetic lazy entry. Include the
  // renderer HTML in the deployment, as the desktop ASAR contract requires.
  write('dist/renderer/index.html', 'demo')
  write('dist/cli/index.cjs', 'CLI')
  write('dist/cli/mcp.cjs', 'MCP')
  write('dist/cli/THIRD_PARTY_LICENSES.txt', 'MCP notices')
  const graph = JSON.parse(read('dist/desktop-audit/renderer.json'))
  graph.outputs.push({ name: 'index.html', sources: ['index.html'], sha256: require('node:crypto').createHash('sha256').update('demo').digest('hex') })
  write('dist/desktop-audit/renderer.json', graph)
  const inventory = await desktopInventory(root, stage, target)
  const pins = materialPins(desktopMaterials(root, stage, inventory))
  write('vendor/desktop-notices/reviewed.json', pins)
  const generate = () => writeDesktopNotices(root, stage, target, { isolated: true })
  await generate()
  const text = read('dist/' + notice)
  async function pack(content) {
    const input = path.join(root, 'payload')
    for (const dir of ['main', 'preload', 'renderer', 'node_modules', 'cli']) {
      fs.cpSync(path.join(stage, dir), path.join(input, dir), { recursive: true })
    }
    for (const file of ['LICENSE', 'package.json']) write('payload/' + file, read('dist/' + file))
    write('payload/' + notice, content)
    await asar.createPackage(input, archive)
  }
  return { root, stage, resources, read, write, text, inventory, generate, pack, pins }
}

test('Utilities supplemental notices follow the contributing modules and require review on changes', async t => {
  const { desktopMaterials, materialPins, verifyMaterials } = await import('../script/lib/desktop-materials.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'utilities-notices-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const directory = 'vendor/packages/utilities'
  const notices = 'vendor/desktop-notices/'
  const write = (name, text) => {
    const dest = path.join(root, name)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, text)
  }
  const pkg = { directory, name: '@scrcpy-plus/utilities', version: '1.49.0', license: 'MIT' }
  write('vendor/manifest.json', JSON.stringify({ packages: [{ ...pkg, name: 'licia', repository: 'licia', gitHead: 'fixture' }] }))
  write('vendor/tango/SOURCE.json', '{"packages":[]}')
  write(directory + '/LICENSE', license)
  const groups = { lodash: ['castPath', 'deburr'], utilities: ['ini', 'morphDom', 'isFullWidth', 'slugify'],
    browser: ['highlight', 'cssPriority', 'easing', 'wx', 'selector'] }
  const read = names => desktopMaterials(root, root, { packages: [
    { ...pkg, files: names.map(name => directory + '/' + name + '.js') },
  ] })
  write(directory + '/parseHtml.js', '/* local parser */')
  assert.deepEqual(Object.keys(read(['parseHtml'])[0].texts), ['LICENSE'])
  for (const [group, modules] of Object.entries(groups)) {
    const file = notices + 'licia-' + group + '.txt'
    for (const name of modules) write(directory + '/' + name + '.js', '/* local implementation */')
    assert.throws(() => read(modules), /ENOENT/)
    write(file, license)
    for (const name of modules) assert.deepEqual(Object.keys(read([name])[0].texts), ['LICENSE', file])
    write(notices + 'reviewed.json', JSON.stringify(materialPins(read(modules))))
    verifyMaterials(root, read(modules))
    write(file, 'incomplete')
    assert.throws(() => verifyMaterials(root, read(modules)), /missing, changed or unreviewed/)
  }
})

test('actual Vite contributions include preload, aliases, nested versions, style text and dynamic imports', async t => {
  const f = await fixture(t)
  const names = f.inventory.packages.map(pkg => pkg.name)
  assert.ok(names.includes('preload-only'))
  assert.ok(names.includes('linked'))
  assert.ok(names.includes('helper'))
  assert.ok(!names.includes('removed') && !names.includes('build-only'))
  assert.ok(f.inventory.excluded.noDesktopInput.includes('node_modules/build-only'))
  assert.ok(f.inventory.excluded.noRenderedContribution.includes('node_modules/removed/index.js'))
  const lazy = f.inventory.packages.find(pkg => pkg.name === 'lazy')
  assert.ok(f.inventory.outputs.some(output => output.dynamic && lazy.via.includes(output.path)))
  const shared = f.text.split(separator).filter(part => part.startsWith('shared '))
  assert.equal(shared.length, 3)
  assert.ok(shared.some(part => part.includes('main/index.js') && part.includes('preload/index.js')))
  assert.ok(shared.some(part => part.includes('Alternate')))
  assert.ok(shared.some(part => part.includes('Second author')))
  assert.ok(f.text.includes('Independent styles') && f.text.includes('Upstream NOTICE'))
  assert.ok(f.text.includes('Embedded dependency terms') && f.text.includes('External stylesheet'))
  assert.ok(!f.text.includes(f.root))
  const other = await fixture(t)
  assert.equal(other.text, f.text)
  const graphFile = 'dist/desktop-audit/renderer.json'
  const graph = JSON.parse(f.read(graphFile))
  graph.assets.push('src/renderer/unknown.woff2')
  f.write(graphFile, graph)
  await assert.rejects(f.generate(), /Unknown static asset attribution: src\/renderer\/unknown.woff2/)
})

test('required inputs fail closed on deletion, truncation, missing author, wrong revision and unreviewed packages', async t => {
  const f = await fixture(t)
  const base = 'node_modules/preload-only/'
  for (const [file, replacement, error] of [
    ['LICENSE', null, /Missing LICENSE/],
    ['LICENSE', license.slice(0, -10), /changed.*LICENSE/],
    ['LICENSE', license.split('\n').slice(1).join('\n'), /changed.*LICENSE/],
    ['NOTICE', null, /changed.*NOTICE/],
    ['package.json', { name: 'preload-only', version: '9.0.0' }, /does not match/],
  ]) {
    const original = f.read(base + file)
    if (replacement == null) fs.unlinkSync(path.join(f.root, base + file))
    else f.write(base + file, replacement)
    await assert.rejects(f.generate(), failure => {
      assert.match(failure.message, /preload-only@1\.0\.0 from node_modules\/preload-only/)
      assert.match(failure.message, error)
      return true
    })
    f.write(base + file, original)
  }
  delete f.pins['node_modules/preload-only']
  f.write('vendor/desktop-notices/reviewed.json', f.pins)
  await assert.rejects(f.generate(), /Unreviewed desktop package preload-only@1.0.0/)
})

test('desktop notices refuse a stale Tango crypto graph without the local inverse module', async t => {
  const { desktopMaterials } = await import('../script/lib/desktop-materials.mjs')
  const f = await fixture(t)
  const adb = require('../vendor/tango/SOURCE.json').packages.find(pkg => pkg.name === '@yume-chan/adb')
  f.write('vendor/tango/SOURCE.json', { packages: [adb] })
  const directory = 'vendor/tango/adb'
  const files = [directory + '/esm/daemon/crypto.js']
  const collect = () => desktopMaterials(f.root, f.stage, { packages: [{ ...adb, directory, files }] })
  assert.throws(collect, /Missing local modInverse/)
  files.push(directory + '/esm/daemon/mod-inverse.js')
  for (const file of [...files, directory + '/LICENSE']) f.write(file, fs.readFileSync(file))
  const [record] = collect()
  assert.match(record.pkg.modifications, /Scrcpy Plus implements modInverse .*mod-inverse\.ts/)
  assert.deepEqual(record.texts, { LICENSE: fs.readFileSync(directory + '/LICENSE', 'utf8') })
})

test('independent CLI rejects incomplete notices even when ASAR and staged copies agree', async t => {
  const f = await fixture(t)
  const run = () => spawnSync(process.execPath, [path.resolve('script/check-desktop-notices.mjs'), f.resources, target, f.stage, '--isolated'],
    { cwd: f.root, encoding: 'utf8' })
  await f.pack(f.text)
  const valid = run()
  assert.equal(valid.status, 0, valid.stderr)
  f.write('dist/LICENSE', f.read('LICENSES/AGPL-3.0.txt'))
  await f.pack(f.text)
  const stale = run()
  assert.notEqual(stale.status, 0)
  assert.match(stale.stderr, /Staged desktop LICENSE must match MIT/)
  f.write('dist/LICENSE', f.read('LICENSES/MIT.txt'))
  const incomplete = f.text.split(separator).filter(part => !part.startsWith('preload-only ')).join(separator)
  await f.pack(incomplete)
  const different = run()
  assert.notEqual(different.status, 0)
  assert.match(different.stderr, /differs from staging: THIRD_PARTY_NOTICES/)
  for (const [text, error] of [
    [incomplete, /Missing or duplicate desktop component: preload-only 1.0.0/],
    [f.text.replace('Upstream NOTICE', ''), /preload-only 1.0.0.*NOTICE/],
    [f.text.replace('Copyright Alternate', ''), /shared 1.0.0.*LICENSE/],
    [f.text.replace('Independent styles', ''), /linked 3.0.0.*widget.css/],
    [f.text.replace('Final line.', ''), /changed original LICENSE/],
    [f.text.replace('Zzzzzzzjk', ''), /Missing Scrcpy Plus MIT credit/],
    [f.text.replace('Scrcpy Plus desktop application — MIT', 'Scrcpy Plus desktop application — AGPL-3.0'), /Desktop license notice/],
    [f.text.replace('original Scrcpy Plus work', 'all bundled components'), /Desktop license notice/],
    [f.text + '\nThe desktop distribution remains under AGPL-3.0.', /Desktop license notice/],
    [f.text.replace('Echo by surunzi', 'Echo'), /Echo attribution/],
    [f.text.replace(f.read('LICENSES/AGPL-3.0.txt'), ''), /Echo attribution/],
    [f.text.replace('src/main/lib/updaterLazy.ts', ''), /Missing Scrcpy Plus MIT credit/],
    [f.text.replace('extract and ship this agent', ''), /scope for Hypium/],
    [f.text.replace(/The Scrcpy Plus maintainer .*this agent.*/, '$&\nPermission to redistribute this build and copy it to devices remains unverified.'), /scope for Hypium/],
    [f.text.replace(/The Scrcpy Plus maintainer .*six libraries.*/, '$&\n$&'), /scope for HOScrcpy/],
    [f.text.replace('The Scrcpy Plus maintainer separately confirmed', 'The supplier separately confirmed'), /scope for OpenHarmony/],
    [f.text.replace('replace libusb and re-sign HDC', ''), /scope for OpenHarmony/],
    [f.text.replace('extract and ship these six libraries', ''), /scope for HOScrcpy/],
    [f.text.replace('OpenHarmony 7.0 source references', ''), /hdc-sdk-reference-notices/],
    [f.text.replace('musl as a whole is licensed', ''), /hoscrcpy-musl-COPYRIGHT/],
    [f.text.replace('uitestkit_sdk/uitest_agent_v1.1.3.so SHA-256', 'other.so SHA-256'), /platform reference: uitestkit_sdk/],
    [f.text.replace('\nnative-video/libscrcpy', '\nwrong-directory/libscrcpy'), /platform reference: native-video/],
    [f.text.replace('Embedded dependency terms', ''), /outside 1.0.0.*NOTICE.txt/],
  ]) {
    f.write('dist/' + notice, text)
    await f.pack(text)
    const failed = run()
    assert.notEqual(failed.status, 0)
    assert.match(failed.stderr, error)
  }
})
