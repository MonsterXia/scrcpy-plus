// SPDX-License-Identifier: MIT
// Compare the installed ASAR with the renderer and notices from the same build.
import { desktopCliFiles } from './lib/desktop-files.mjs'
import { localPackage } from './lib/local-packages.mjs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import asar from '@electron/asar'

const [resources, stage = 'dist'] = process.argv.slice(2)
assert.ok(resources, 'Pass the installed resources directory and optionally the build staging directory')
const archive = path.join(resources, 'app.asar')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

// Decoded WOFF data URLs in the six UI icon.css files at 87e36e54.
// Modal and Tab used the same font. The 12-byte WOFF header includes its length.
const originalFonts = [
  [1180, 'c2ad64d7c756f6a611c47585d74c3e2a510d797f6efb74297c5417b181311458'],
  [1212, '97480a007b9f7baec04d4ea78aec6f91fc622f6fba8ce6e264a34ff0791f9509'],
  [1184, 'dfb7f781f4cec2146bda6810b40012a2e5daa73ca210862a28f32158f8f50a18'],
  [1072, '834f45ad9227a14795a260580f1c0ca2ca394c6c4dbf8fc552607ad23393526e'],
  [1620, '4dc3f74e87fc7d2ee27d8dba5c9dacfa94cee4d0a05819f48bd0c46b842f2ac7'],
]
const signatures = originalFonts.flatMap(([length, hash]) => {
  const header = Buffer.from('774f46460001000000000000', 'hex')
  header.writeUInt32BE(length, 8)
  return [
    { prefix: header, length, hash, base64: false },
    { prefix: Buffer.from(header.toString('base64')), length: Math.ceil(length / 3) * 4, hash, base64: true },
  ]
})
const fontFiles = []
function inspect(file, bytes) {
  for (const { prefix, length, hash, base64 } of signatures) {
    for (let i = bytes.indexOf(prefix); i !== -1; i = bytes.indexOf(prefix, i + 1)) {
      const candidate = bytes.subarray(i, i + length)
      assert.notEqual(sha256(base64 ? Buffer.from(candidate.toString('ascii'), 'base64') : candidate),
        hash, 'Original UI font in ' + file)
    }
  }
  if (/\.(woff2?|ttf|otf|ttc)$/i.test(file)) fontFiles.push({ file, sha256: sha256(bytes) })
}

async function filesUnder(directory, rejectLinks = false) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true })
  if (rejectLinks) assert.ok(!entries.some(entry => entry.isSymbolicLink()), 'Unexpected renderer symlink in staging')
  return entries.filter(entry => entry.isFile()).map(entry =>
    path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')).sort()
}
const installedRenderer = new Map()
const installedCli = new Set()
const entries = asar.listPackage(archive)
// Old display fixtures and local diagnostics must never accompany the renderer.
const roots = new Set(entries.map(entry => entry.slice(1).split(path.sep)[0]))
assert.deepEqual(roots, new Set([
  'main', 'preload', 'renderer', 'cli', 'node_modules', 'package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.txt',
]), 'Unexpected desktop ASAR contents')
for (const entry of entries) {
  const file = entry.slice(1).split(path.sep).join('/')
  const stat = asar.statFile(archive, entry.slice(1), false)
  if (file.startsWith('cli/')) assert.ok(desktopCliFiles.includes(file), 'Unexpected CLI file: ' + file)
  if (file.startsWith('renderer/') || file.startsWith('cli/')) {
    assert.ok(!('link' in stat), 'Unexpected application link: ' + file)
  }
  if (!('size' in stat)) continue
  if (stat.unpacked && !file.startsWith('renderer/')) continue // Read the physical tree below.
  const bytes = asar.extractFile(archive, entry.slice(1))
  inspect('app.asar/' + file, bytes)
  if (file.startsWith('cli/')) {
    assert.ok(bytes.equals(await readFile(path.join(stage, file))), 'Installed CLI differs: ' + file)
    installedCli.add(file)
  }
  if (file.startsWith('renderer/')) {
    assert.ok(bytes.equals(await readFile(path.join(stage, file))), 'Installed renderer differs: ' + file)
    installedRenderer.set(file, sha256(bytes))
  }
}
assert.deepEqual(installedCli, new Set(desktopCliFiles), 'Incomplete CLI in desktop archive')
const rendererPaths = [...installedRenderer.keys()].sort()
const expectedRenderer = await filesUnder(path.join(stage, 'renderer'), true)
assert.ok(expectedRenderer.includes('index.html') && expectedRenderer.some(file => file.endsWith('.css')))
assert.deepEqual(rendererPaths, expectedRenderer.map(file => 'renderer/' + file))

const looseFiles = await filesUnder(resources)
const unpackedFiles = looseFiles.filter(file => file.startsWith('app.asar.unpacked/')).length
assert.ok(unpackedFiles, 'Installed unpacked tree is empty')
for (const file of looseFiles) {
  if (file !== 'app.asar') inspect(file, await readFile(path.join(resources, file)))
}
const notice = asar.extractFile(archive, 'THIRD_PARTY_NOTICES.txt')
assert.ok(notice.equals(await readFile(path.join(stage, 'THIRD_PARTY_NOTICES.txt'))), 'Installed notices differ')
const text = notice.toString().replaceAll('\r\n', '\n')
const manifest = JSON.parse(await readFile('vendor/manifest.json', 'utf8'))
const packages = manifest.packages.map(localPackage).filter(pkg => pkg.folder.startsWith('ui-'))
assert.equal(packages.length, 16)
const mitText = (await readFile('LICENSES/MIT.txt', 'utf8')).trim().replaceAll('\r\n', '\n')
const mitSection = text.split(/\n={72}\n/).find(section =>
  section.includes('Scrcpy Plus shared Electron preload') && section.includes(mitText))
assert.ok(mitSection, 'Missing Scrcpy Plus implementation notices and MIT license')
const implementations = new Set()
for (const match of mitSection.matchAll(/vendor\/packages\/ui-(?:\{([\w,-]+)\}|([\w-]+))\/src\//g)) {
  for (const name of (match[1] ?? match[2]).split(',')) implementations.add('ui-' + name)
}
for (const pkg of packages) {
  const license = (await readFile(path.join(pkg.directory, 'LICENSE'), 'utf8')).replaceAll('\r\n', '\n')
  assert.ok(text.includes(pkg.name + ' ' + pkg.version + '\n' + pkg.repository + '\nSource commit: ' + pkg.gitHead + '\n\n' + license), 'Missing notice for ' + pkg.name)
  // Modal and toolbar carry the replacement author's MIT notice inside the package license.
  assert.ok(implementations.has(pkg.folder) || license.includes('Scrcpy Plus contributors (replacement implementation)'),
    'Missing MIT implementation notice for ' + pkg.name)
}
console.log(JSON.stringify({ renderer: Object.fromEntries(rendererPaths.map(file => [file, installedRenderer.get(file)])),
  fontFiles, unpackedFiles, resourcesFiles: looseFiles.length,
  noticesSha256: sha256(notice), historicalPackages: packages.length, originalUiFonts: 0 }))
