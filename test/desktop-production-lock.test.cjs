const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

test('desktop staging refreshes its old lock from the reviewed production resolutions', async t => {
  const { readDesktopManifest, stageDesktopPackage } = await import('../script/lib/desktop-distribution.mjs')
  const dist = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-production-lock-'))
  t.after(() => fs.rm(dist, { recursive: true, force: true }))
  await fs.writeFile(path.join(dist, 'package-lock.json'), '{"version":"old local staging"}')

  const root = path.resolve(__dirname, '..')
  const manifest = await readDesktopManifest(root)
  assert.equal(manifest.overrides, undefined)
  await stageDesktopPackage(root, dist, manifest)
  const source = JSON.parse(await fs.readFile(path.join(root, 'package-lock.json'), 'utf8'))
  const staged = JSON.parse(await fs.readFile(path.join(dist, 'package-lock.json'), 'utf8'))
  assert.deepEqual(staged.packages[''].dependencies, manifest.dependencies)
  assert.deepEqual(staged.packages[''].devDependencies, manifest.devDependencies)
  assert.deepEqual(staged.packages['node_modules/usb'], source.packages['node_modules/usb'])
  for (const dependency of Object.keys(source.packages['node_modules/usb'].dependencies)) {
    assert.deepEqual(staged.packages['node_modules/' + dependency], source.packages['node_modules/' + dependency])
  }
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dist, 'package.json'), 'utf8')), manifest)
})

test('ASAR creation and legacy cleanup use the patched glob implementation', async t => {
  const asar = require('@electron/asar')
  const rimraf = require('rimraf')
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'asar glob '))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const source = path.join(directory, 'input')
  const archive = path.join(directory, 'app.asar')
  await fs.mkdir(source)
  await fs.writeFile(path.join(source, '.asset'), 'packed')
  await fs.writeFile(path.join(source, 'z.asset'), '')
  await fs.writeFile(path.join(source, 'a.asset'), '')
  await asar.createPackage(source, archive)
  assert.equal(asar.extractFile(archive, '.asset').toString(), 'packed')
  assert.deepEqual(asar.listPackage(archive).map(file => path.basename(file)), ['.asset', 'a.asset', 'z.asset'])

  const options = { glob: { dot: true } }
  await require('node:util').promisify(rimraf)(path.join(source, '*.asset'), options)
  assert.deepEqual(await fs.readdir(source), [])
  await fs.writeFile(path.join(source, 'cached.tmp'), '')
  rimraf.sync(path.join(source, '*.tmp'), options)
  assert.deepEqual(await fs.readdir(source), [])
})
