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
