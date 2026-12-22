// SPDX-License-Identifier: MIT
// Run with Git history and built local dependencies. Pass --worktree for local edits.
// This reports provenance evidence. It cannot determine redistribution rights.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import * as simpleIcons from 'simple-icons'
import { build } from 'vite'
import { verifyIconSet } from './lib/app-icon-manifest.mjs'

const git = (...args) => execFileSync('git', args, { maxBuffer: 32 * 1024 * 1024 })
const echo = '2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b'
const imported = '3d0720b65ff2c9cfe3f507f88f0e0be1a0f021b2'
function blobs(ref, ...paths) {
  const lines = git('ls-tree', '-rz', ref, '--', ...paths).toString().split('\0')
  return new Map(lines.flatMap(line => {
    const match = line.match(/^\d+ blob (\w+)\t(.+)$/s)
    return match ? [[match[2], match[1]]] : []
  }))
}

const inputs = ['src', 'build', 'vendor/manifest.json', 'vite*.ts']
const tracked = blobs('HEAD')
const worktree = process.argv.includes('--worktree')
if (worktree) {
  // Include documentation, tests and other non-build copies in the snapshot check.
  const changed = git('diff', '--no-renames', '--name-only', '-z', 'HEAD')
  const added = git('ls-files', '--others', '--exclude-standard', '-z')
  const files = new Set(Buffer.concat([changed, added]).toString().split('\0').filter(Boolean))
  for (const file of files) {
    if (existsSync(file)) tracked.set(file, git('hash-object', '--', file).toString().trim())
    else tracked.delete(file)
  }
  console.log('Working tree paths compared with HEAD', files.size)
} else {
  git('diff', '--exit-code', '--quiet', 'HEAD', '--', ...inputs)
}
const shared = blobs(imported, 'src/share')
const icons = blobs(imported, 'src/renderer/icon')
const exact = new Set([...shared.values(), ...icons.values()])
const retained = new Set([...tracked].filter(([, id]) => exact.has(id)).map(([file]) => file))
console.log('HEAD', git('rev-parse', 'HEAD').toString().trim())
console.log('Snapshot file counts', { electronShare: shared.size, iconShare: icons.size })
console.log('Current files matching either snapshot by Git blob', retained)
const originals = new Map()
for (const file of ['build/icon.ico', 'build/icon.png', 'src/renderer/assets/icon.png', 'src/renderer/assets/default-icon.png']) {
  originals.set(file, git('show', echo + ':' + file))
}
const font = 'src/share/renderer/assets/MiSans-Regular.ttf'
originals.set(font, git('show', imported + ':' + font))
const oldCss = git('show', echo + ':src/renderer/icon.css').toString()
originals.set('Echo embedded WOFF', Buffer.from(oldCss.match(/base64,([\w+/=]+)/)[1], 'base64'))
for (const [file, data] of originals) console.log(file, createHash('sha256').update(data).digest('hex'))
await verifyIconSet(JSON.parse(readFileSync('build/mac-icon/manifest.json', 'utf8')))

// SVG Git blob IDs at simple-icons/simple-icons@1b5de1079691ffd4b0f59376f8d02d30a96203b9.
// Reconstruct each upstream SVG from the historical import, never from production inputs.
const brandBlobs = {
  Apple: 'de4b0d17b3335578db017fe2f6f803d417732906',
  ASUS: '18ef199da83bfee3366ba9abe6aece5139c823ac',
  Google: '2eaf9155437a3eceb2d445416bb7654a4b1ccaaf',
  Honor: 'dfe61e15f1d37a4a024aad0b4976e2f39c456f50',
  Huawei: '0c72bab82edfc97cb2e8b885c40b63910ffd3e61',
  Motorola: '3e744bda2836293f4f7610c70a134e13798da337',
  OnePlus: '11c3131adb7b4c5dd526f992741a88515151d6e1',
  OPPO: 'b886af3e7c4fa33feb731feb230b84da8f07a11d',
  Samsung: '627cbf2c117a399bd966bbaced725369bd5b392f',
  Sony: '38d17e13dc12ae86b00d3d72aee358bd4f0d5ef9',
  vivo: '0591ac42510c1c9e4ff7970e91cddb9813039080',
  Xiaomi: 'f08eae5bda750bd8d89fa629fd74598e6287151d',
}
const brandFile = 'src/renderer/main/components/devices/brandArtwork.ts'
const sources = JSON.parse(readFileSync('vendor/manifest.json', 'utf8')).sharedSources
const source = sources.find(item => item.path === brandFile)
assert.equal(source?.repository, 'https://github.com/simple-icons/simple-icons')
assert.equal(source.commit, '1b5de1079691ffd4b0f59376f8d02d30a96203b9')
assert.equal(source.scope, 'historical')
assert.match(source.license, /CC0-1\.0/)
assert.ok(source.license.includes(`${source.repository}/blob/${source.commit}/DISCLAIMER.md`), 'Missing per-icon terms')
assert.ok(!tracked.has(brandFile) && !existsSync(brandFile), 'Historical artwork restored: ' + brandFile)
const artwork = git('show', '89a3b7425a9ab36bb07343f7444c249e1e513a91:' + brandFile).toString()
const brands = [...artwork.matchAll(/(\w+): \{\s+color:.*?\s+path: '([^']+)'/g)]
assert.equal(brands.length, 12)
assert.deepEqual(brands.map(m => m[1]).sort(), Object.keys(brandBlobs).map(name => name.toLowerCase()).sort())
for (const [title, expected] of Object.entries(brandBlobs)) {
  const d = brands.find(m => m[1] === title.toLowerCase())[2]
  const svg = `<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>${title}</title><path d="${d}"/></svg>`
  assert.equal(createHash('sha1').update(`blob ${Buffer.byteLength(svg)}\0${svg}`).digest('hex'), expected, title)
}

// The current package shares some paths with the retired hand-copied table.
// Only accept them once, from a reviewed named export in a renderer chunk.
const approvedMarks = new Set([
  'acer', 'apple', 'asus', 'blackberry', 'fairphone', 'fujitsu', 'google', 'honor',
  'htc', 'huawei', 'kyocera', 'lenovo', 'lg', 'meizu', 'motorola', 'nokia',
  'oneplus', 'oppo', 'panasonic', 'razer', 'samsung', 'sony', 'vivo', 'xiaomi',
])
const bundledMarks = new Set()
function checkBrandPaths(entry, data, output) {
  const allowed = new Set()
  if (entry.type === 'chunk') {
    for (const [id, module] of Object.entries(entry.modules)) {
      if (!id.replaceAll('\\', '/').endsWith('/node_modules/simple-icons/index.mjs')) continue
      assert.ok(output.startsWith('renderer/'), 'Device artwork outside renderer: ' + output)
      for (const key of module.renderedExports) {
        const icon = simpleIcons[key]
        assert.ok(approvedMarks.has(icon?.slug) && !icon.license, 'Review mark and terms: ' + key)
        assert.ok(!bundledMarks.has(icon.slug), 'Duplicate brand import: ' + key)
        const offset = data.indexOf(icon.path)
        assert.ok(offset >= 0 && data.indexOf(icon.path, offset + 1) < 0, 'Missing or duplicate artwork: ' + key)
        allowed.add(icon.path)
        bundledMarks.add(icon.slug)
      }
    }
  }
  for (const [, name, d] of brands) {
    assert.ok(allowed.has(d) || !data.includes(d), name + ' artwork in ' + output)
    assert.ok(!data.includes(encodeURIComponent(d)), name + ' encoded artwork in ' + output)
  }
  if (!data.includes('data:image/svg+xml')) return
  for (const [, encoded] of data.toString().matchAll(/data:image\/svg\+xml(?:;charset=[\w-]+)?;base64,([\w+/=]+)/g)) {
    const svg = Buffer.from(encoded, 'base64')
    for (const [, name, d] of brands) assert.ok(!svg.includes(d), name + ' SVG in ' + output)
  }
}

// Vite can change whitespace and quote style in percent-encoded SVG data URLs.
const normalize = svg => svg.replaceAll("'", '"').replace(/\s+/g, ' ').replace(/> </g, '><').trim()
const masks = new Set()
const fallback = readFileSync('src/renderer/assets/default-icon.svg')
let fallbackFound = false
const configs = { main: 'vite.main.ts', preload: 'vite.preload.ts', renderer: 'vite.config.ts' }
const outputs = []
for (const [target, configFile] of Object.entries(configs)) {
  // Include modules dropped before chunk emission and styles loaded by preprocessors.
  const inputs = new Set()
  const result = await build({
    configFile, logLevel: 'error', build: { write: false },
    plugins: [{
      name: 'audit-shared-inputs',
      generateBundle() {
        for (const id of [...this.getModuleIds(), ...this.getWatchFiles()]) {
          const file = id.replace(/^\0/, '').split('?')[0]
          inputs.add(path.relative('.', file).split(path.sep).join('/'))
        }
      },
    }],
  })
  const paths = [...inputs].filter(file => file.startsWith('src/share/'))
  console.log(target, 'shared inputs', paths.length)
  for (const file of paths) {
    assert.doesNotMatch(file, /\/(?:components\/CopyButton|common\/types|terminal\/store)\.[jt]sx?$/i,
      'Unexpected shared runtime input in ' + target + ': ' + file)
  }
  const resolved = new Set()
  const rendered = new Set()
  for (const entry of [result].flat().flatMap(item => item.output)) {
    const output = target + '/' + entry.fileName
    const data = Buffer.from(entry.type === 'chunk' ? entry.code : entry.source)
    outputs.push(createHash('sha256').update(data).digest('hex') + '  ' + output)
    checkBrandPaths(entry, data, output)
    if (entry.fileName.endsWith('.map')) continue
    if (entry.type === 'chunk') {
      for (const [id, module] of Object.entries(entry.modules)) {
        const file = path.relative('.', id).split(path.sep).join('/')
        if (!shared.has(file) && !retained.has(file)) continue
        resolved.add(file)
        if (module.renderedLength > 0) {
          rendered.add(file)
          if (retained.has(file)) console.log('Snapshot input', file, output, module.renderedLength)
        }
      }
    }
    for (const [file, bytes] of originals) {
      assert.ok(!data.includes(bytes) && !data.includes(bytes.toString('base64')), file + ' in ' + output)
    }
    if (target !== 'renderer') continue
    if (data.equals(fallback)) fallbackFound = true
    if (!entry.fileName.endsWith('.css')) continue
    const rule = /\.icon-([\w-]+)\s*\{\s*--scrcpy-icon:\s*url\((["']?)data:image\/svg\+xml,(.*?)\2\)/gs
    for (const [, name, , url] of data.toString().matchAll(rule)) {
      const file = 'src/renderer/icon/' + name + '.svg'
      assert.equal(normalize(decodeURIComponent(url)), normalize(readFileSync(file, 'utf8')), file)
      masks.add(file)
    }
  }
  console.log(target, 'imported paths in emitted chunks', resolved.size, 'with rendered code', rendered.size)
  const hasMarker = file => readFileSync(file, 'utf8').includes('SPDX-License-Identifier: MIT')
  console.log('Changed paths without detected MIT marker', [...rendered].filter(file =>
    !retained.has(file) && !hasMarker(file) && !(tracked.has(file + '.license') && hasMarker(file + '.license'))))
}
const manifest = outputs.sort().join('\n') + '\n'
console.log('Production outputs', outputs.length, createHash('sha256').update(manifest).digest('hex'))
assert.deepEqual(masks, new Set([...tracked.keys()].filter(file => /^src\/renderer\/icon\/[^/]+\.svg$/.test(file))))
assert.ok(masks.has('src/renderer/icon/phone.svg'), 'Missing generic phone icon')
assert.ok(fallbackFound, 'Missing default application SVG')
assert.equal(retained.size, 0, 'Unchanged snapshot files: ' + [...retained].join(', '))
assert.deepEqual(bundledMarks, approvedMarks, 'Unexpected device artwork inventory')
console.log('Production inputs verified', { masks: masks.size, deviceMarks: bundledMarks.size, fallbackFound })
