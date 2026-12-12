const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const root = path.resolve(__dirname, '..')

function python(...args) {
  return execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-B', ...args], {
    cwd: root, encoding: 'utf8', timeout: 90_000,
  })
}

test('Electron replacement probe matches both npm archives and all packaged materials', async () => {
  const { runtimeMaterials } = await import('../script/lib/electron-runtime-notices.mjs')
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
  const notes = readFileSync(path.join(root, 'vendor/electron-runtime/SOURCES.md'), 'utf8')
  for (const value of sources) assert.ok(notes.includes(value), `Missing source pin: ${value}`)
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
