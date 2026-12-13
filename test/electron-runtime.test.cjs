const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const { readFileSync } = fs
const { createHash } = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')

function python(...args) {
  return execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-B', ...args], {
    cwd: root, encoding: 'utf8', timeout: 90_000,
  })
}

test('Electron replacement probe matches both npm archives and all packaged materials', async () => {
  const { runtimeMaterials, d3dCompilerSha256 } = await import('../script/lib/electron-runtime-notices.mjs')
  const { version } = require('electron/package.json')
  const checksums = require('electron/checksums.json')
  const [release, archives, materials, sources] = JSON.parse(python('-c', `
import json, pathlib, runpy
probe = runpy.run_path('script/check-electron-replacement.py')
probe['verify_project'](pathlib.Path.cwd())
keys = ['FFMPEG_COMMIT', 'FFMPEG_TREE', 'D3D_SHA256', 'SDK_VERSION', 'D3D_REDIST']
print(json.dumps([probe['VERSION'], probe['ARCHIVES'], probe['MATERIALS'], [probe[key] for key in keys]]))
`))
  assert.equal(release, version)
  assert.deepEqual(archives, {
    'darwin-arm64': checksums[`electron-v${version}-darwin-arm64.zip`],
    'win32-x64': checksums[`electron-v${version}-win32-x64.zip`],
  })
  assert.deepEqual(Object.keys(materials).sort(), [...runtimeMaterials].sort())
  assert.equal(d3dCompilerSha256, sources[2])
  const notes = readFileSync(path.join(root, 'vendor/electron-runtime/SOURCES.md'), 'utf8')
  for (const value of sources) assert.ok(notes.includes(value), `Missing source pin: ${value}`)
})

test('Windows extraction excludes only the reviewed private x64 D3D compiler', async t => {
  const { excludeStagedD3DCompiler, retainElectronNotices } = await import('../script/lib/electron-runtime-notices.mjs')
  const { Arch } = require('electron-builder')
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'electron-d3d-'))
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }))
  const appOutDir = path.join(outDir, 'win-unpacked')
  const file = path.join(appOutDir, 'd3dcompiler_47.dll')
  const dev = path.join(outDir, 'development')
  const original = path.join(dev, 'd3dcompiler_47.dll')
  const input = Buffer.from('fixture DLL')
  const pin = createHash('sha256').update(input).digest('hex')
  const context = { appOutDir, outDir, arch: Arch.x64, electronPlatformName: 'win32',
    packager: { info: { framework: { version: require('electron/package.json').version } } } }
  fs.mkdirSync(dev)
  fs.writeFileSync(original, input)
  fs.mkdirSync(appOutDir)
  await assert.rejects(excludeStagedD3DCompiler(context, pin), { code: 'ENOENT' })
  await assert.rejects(excludeStagedD3DCompiler({ ...context, appOutDir: dev }, pin), /win-unpacked/)
  fs.copyFileSync(original, file)
  await assert.rejects(excludeStagedD3DCompiler({ ...context, arch: Arch.arm64 }, pin), /Windows x64/)
  await assert.rejects(retainElectronNotices(context), /d3dcompiler_47.dll/)
  assert.deepEqual(readFileSync(file), input)
  const other = path.join(appOutDir, 'dxcompiler.dll')
  fs.writeFileSync(other, 'independent component')
  await excludeStagedD3DCompiler(context, pin)
  assert.equal(fs.existsSync(file), false)
  assert.deepEqual(readFileSync(original), input)
  assert.equal(readFileSync(other, 'utf8'), 'independent component')
})

test('Windows extraction rejects a redirected output or shared compiler', async t => {
  const { excludeStagedD3DCompiler } = await import('../script/lib/electron-runtime-notices.mjs')
  const { Arch } = require('electron-builder')
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'electron-link-'))
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }))
  const appOutDir = path.join(outDir, 'win-unpacked')
  const context = { appOutDir, outDir, arch: Arch.x64 }
  const dev = path.join(outDir, 'development')
  fs.mkdirSync(dev)
  const source = path.join(dev, 'd3dcompiler_47.dll')
  const pin = createHash('sha256').update('original').digest('hex')
  fs.writeFileSync(source, 'original')
  try {
    fs.mkdirSync(appOutDir)
    const link = path.join(appOutDir, 'd3dcompiler_47.dll')
    fs.linkSync(source, link)
    await assert.rejects(excludeStagedD3DCompiler(context, pin), /d3dcompiler_47.dll/)
    fs.unlinkSync(link)
    fs.rmdirSync(appOutDir)
    fs.symlinkSync(dev, appOutDir, 'junction')
  } catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM' && ['link', 'symlink'].includes(error.syscall)) {
      return t.skip('Windows link creation denied')
    }
    throw error
  }
  await assert.rejects(excludeStagedD3DCompiler(context, pin), /win-unpacked/)
  assert.equal(readFileSync(source, 'utf8'), 'original')
})

test('Electron replacement workflow fetches the runtime and FFmpeg revision in the shipped instructions', () => {
  const sources = readFileSync(path.join(root, 'vendor/electron-runtime/SOURCES.md'), 'utf8')
  const workflow = readFileSync(path.join(root, '.github/workflows/electron-runtime-probe.yml'), 'utf8')
  const { version } = require('electron/package.json')
  assert.ok(sources.startsWith(`# Electron ${version} desktop runtime sources`))
  assert.ok(workflow.includes(`gh release download v${version} -R electron/electron`))
  assert.ok(workflow.includes(`electron-v${version}-$TARGET.zip`))
  const fetch = sources.match(/fetch --depth=1 https:\/\/chromium\.googlesource\.com\/chromium\/third_party\/ffmpeg [a-f0-9]{40}\b/)
  assert.ok(fetch && workflow.includes(fetch[0]), 'FFmpeg fetch differs from SOURCES.md')
})

test('Electron installation probe accepts matching files and rejects drift', () => {
  python('test/test_electron_runtime.py')
})
