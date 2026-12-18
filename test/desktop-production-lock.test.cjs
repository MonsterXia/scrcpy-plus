const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const http = require('node:http')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { promisify } = require('node:util')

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
  assert.equal(staged.packages[''].license, 'MIT')
  assert.deepEqual(await fs.readFile(path.join(dist, 'LICENSE')), await fs.readFile(path.join(root, 'LICENSES/MIT.txt')))
  assert.deepEqual(staged.packages[''].dependencies, manifest.dependencies)
  assert.deepEqual(staged.packages[''].devDependencies, manifest.devDependencies)
  assert.deepEqual(staged.packages['node_modules/usb'], source.packages['node_modules/usb'])
  for (const dependency of Object.keys(source.packages['node_modules/usb'].dependencies)) {
    assert.deepEqual(staged.packages['node_modules/' + dependency], source.packages['node_modules/' + dependency])
  }
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dist, 'package.json'), 'utf8')), manifest)
  await assert.rejects(stageDesktopPackage(root, dist, { ...manifest, license: 'AGPL-3.0' }), /Desktop package license/)
  source.packages[''].license = 'AGPL-3.0'
  await fs.writeFile(path.join(dist, 'package-lock.json'), JSON.stringify(source))
  await assert.rejects(stageDesktopPackage(dist, dist, manifest), /Desktop package license/)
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
  await promisify(rimraf)(path.join(source, '*.asset'), options)
  assert.deepEqual(await fs.readdir(source), [])
  await fs.writeFile(path.join(source, 'cached.tmp'), '')
  rimraf.sync(path.join(source, '*.tmp'), options)
  assert.deepEqual(await fs.readdir(source), [])
})

test('the packaging node-gyp downloads Electron headers into an empty cache', async t => {
  const fromRebuild = createRequire(require.resolve('@electron/rebuild'))
  const gyp = fromRebuild.resolve('node-gyp/bin/node-gyp.js')
  const { create } = require('tar')
  const version = require('../package.json').devDependencies.electron
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'electron-headers-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))

  const prefix = `node-v${version}`
  const header = 'include/node/node.h'
  await fs.mkdir(path.join(directory, prefix, 'include', 'node'), { recursive: true })
  await fs.writeFile(path.join(directory, prefix, header), '/* test header */\n')
  const tarball = `${prefix}-headers.tar.gz`
  const file = path.join(directory, tarball)
  await create({ cwd: directory, file, gzip: true }, [prefix])

  const downloads = new Map([
    [tarball, await fs.readFile(file)],
    ['win-x64/node.lib', Buffer.from('test import library')],
  ])
  downloads.set('SHASUMS256.txt', [...downloads].map(([name, data]) =>
    `${createHash('sha256').update(data).digest('hex')}  ${name}\n`).join(''))
  const server = http.createServer((request, response) => {
    const body = downloads.get(request.url.slice(`/v${version}/`.length))
    response.writeHead(body === undefined ? 404 : 200).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))

  const cache = path.join(directory, 'cache')
  const mirror = `http://127.0.0.1:${server.address().port}`
  try {
    await promisify(execFile)(process.execPath, [gyp, 'install', version,
      `--devdir=${cache}`, `--dist-url=${mirror}`, '--arch=x64', '--noproxy=*'], { timeout: 15000 })
  } catch (error) {
    const diagnostic = (error.stderr || '').split('\n').filter(line => line.length < 500).join('\n')
    throw new Error(`node-gyp ${error.code || error.signal}\n${diagnostic}`)
  }
  assert.equal(await fs.readFile(path.join(cache, version, header), 'utf8'), '/* test header */\n')
  if (process.platform === 'win32') {
    assert.deepEqual(await fs.readFile(path.join(cache, version, 'x64', 'node.lib')), downloads.get('win-x64/node.lib'))
  }
})
