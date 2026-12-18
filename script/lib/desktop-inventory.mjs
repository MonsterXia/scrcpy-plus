// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import path from 'node:path'
import { externalFiles } from './desktop-asar.mjs'

export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export const readJson = (root, file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'))
const unique = values => [...new Set(values)].sort()
const packageName = directory => directory.split('node_modules/').at(-1)
const modulePattern = /^(?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/?)+/

function checkPath(file) {
  assert.ok(file && !file.includes('\\') && !file.includes(':') && !file.startsWith('/') &&
    !file.split('/').some(part => !part || part === '.' || part === '..'), 'Invalid desktop path: ' + file)
}

// Walk the production install, including nested and hoisted dependencies.
// Never resolve back to the workspace node_modules when dist lacks a package.
function deployment(stage, lock) {
  const packages = new Map()
  const manifest = readJson(stage, 'package.json')
  assert.ok(manifest.license === 'MIT' && lock[''].license === 'MIT', 'Desktop package license must match the MIT lock entry')
  assert.deepEqual(manifest.dependencies, lock[''].dependencies, 'Staged dependencies differ from lock')
  function visit(parent, pkg) {
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies }).sort()) {
      checkPath(name)
      let base = parent
      let dir
      for (;;) {
        dir = (base ? base + '/' : '') + 'node_modules/' + name
        if (lstatSync(path.join(stage, dir, 'package.json'), { throwIfNoEntry: false })) break
        if (!base) {
          if (pkg.optionalDependencies?.[name] || pkg.peerDependenciesMeta?.[name]?.optional) {
            dir = null
            break
          }
          throw new Error('Missing external ' + name + '@' + (lock[dir]?.version ?? pkg.dependencies?.[name]) + ' from ' + (parent || 'dist/package.json'))
        }
        base = base.split('/node_modules/').slice(0, -1).join('/node_modules/')
      }
      if (!dir) continue
      const from = parent || 'dist/package.json'
      if (packages.has(dir)) {
        packages.get(dir).push(from)
        continue
      }
      const deployed = readJson(stage, dir + '/package.json')
      const pin = lock[dir]
      const label = deployed.name + '@' + deployed.version + ' at dist/' + dir
      assert.ok(pin && deployed.name === (pin.name ?? name) && pin.version === deployed.version, 'Unresolved external ' + label)
      assert.deepEqual(deployed.dependencies ?? {}, pin.dependencies ?? {}, 'Dependency drift: ' + label)
      packages.set(dir, [from])
      visit(dir, deployed)
    }
  }
  visit('', manifest)
  return packages
}

function outputGraph(stage, target, vite) {
  const graph = readJson(stage, 'desktop-audit/' + target + '.json')
  assert.ok(graph.target === target && graph.vite === vite && graph.outputs.some(o => o.entry), 'Missing or stale production graph: ' + target)
  const base = path.join(stage, target)
  const files = readdirSync(base, { recursive: true, withFileTypes: true }).filter(item => !item.isDirectory()).map(item => {
    assert.ok(item.isFile(), 'Unexpected link in ' + target + ': ' + item.name)
    return path.relative(base, path.join(item.parentPath, item.name)).replaceAll('\\', '/')
  })
  assert.deepEqual(graph.outputs.map(o => o.name).sort(), files.sort(), target + ' output set differs from Vite graph')
  for (const output of graph.outputs) {
    checkPath(output.name)
    assert.equal(digest(readFileSync(path.join(base, output.name))), output.sha256, 'Stale Vite output: ' + target + '/' + output.name)
    for (const resource of [...output.css ?? [], ...output.assets ?? []]) assert.ok(files.includes(resource), 'Missing Vite asset ' + resource)
  }
  return graph
}

export async function desktopInventory(root, stage, target) {
  assert.match(target, /^(?:win32-x64|darwin-(?:arm64|x64))$/)
  const lock = readJson(root, 'package-lock.json').packages
  const vite = lock['node_modules/vite'].version
  const deployed = deployment(stage, lock)
  const linked = Object.values(lock).filter(item => item.link).map(item => item.resolved).sort((a, b) => b.length - a.length)
  const uses = new Map()
  const runtime = new Set()
  const own = new Set()
  const icons = new Set()
  const outputs = []
  const removed = new Set()
  function add(directory, via, file) {
    if (!uses.has(directory)) uses.set(directory, { via: [], files: [] })
    const use = uses.get(directory)
    use.via.push(via)
    if (file) use.files.push(file)
  }
  function include(file, via) {
    if (/^virtual:(?:commonjsHelpers\.js|vite\/|__vite-optional-peer-dep:)/.test(file)) {
      add('node_modules/vite', via, file)
      return
    }
    checkPath(file)
    let directory = file.match(modulePattern)?.[0].replace(/\/$/, '') || linked.find(dir => file.startsWith(dir + '/'))
    if (directory) {
      if (lock[directory]?.link) directory = lock[directory].resolved
      assert.ok(lock[directory], 'Unknown package input ' + file + ' in ' + via)
      add(directory, via, file)
    } else if (/^src\/renderer\/(?:icon\.css|icon\/[\w-]+\.svg|assets\/default-icon\.svg)$/.test(file)) {
      icons.add(file)
    } else if (/^src\/renderer\/assets\/icon(?:-dark)?\.png$/.test(file)) {
      const hash = readJson(root, 'build/mac-icon/manifest.json')[file]
      assert.equal(digest(readFileSync(path.join(root, file))), hash, 'Unverified application artwork ' + file)
      own.add(file)
    } else if (/^(?:src\/|script\/|index\.html$|package\.json$|vendor\/native-video\/manifest\.json$)/.test(file)) {
      assert.match(file, /\.(?:[cm]?[jt]sx?|json|html|css|scss)$/, 'Unknown static asset attribution: ' + file)
      if (/\.(?:css|scss)$/.test(file)) {
        assert.doesNotMatch(readFileSync(path.join(root, file), 'utf8'), /@license|copyright|@preserve/i,
          'Review additional stylesheet attribution: ' + file)
      }
      own.add(file)
    } else throw new Error('Unknown desktop input ' + file + ' in ' + via)
  }
  for (const entry of ['main', 'preload', 'renderer']) {
    const graph = outputGraph(stage, entry, vite)
    for (const file of graph.assets) include(file, entry + ' styles/assets')
    for (const file of graph.removed) removed.add(file)
    for (const output of graph.outputs) {
      const via = entry + '/' + output.name
      outputs.push({ path: via, sha256: output.sha256, dynamic: output.dynamic })
      for (const file of output.sources) include(file, via)
      for (const id of [...output.imports ?? [], ...output.dynamicImports ?? [], ...output.runtime ?? []]) {
        if (graph.outputs.some(item => item.name === id)) continue
        if (id === 'electron' || isBuiltin(id)) runtime.add(id)
        else {
          const dir = 'node_modules/' + id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/')
          assert.ok(deployed.has(dir), 'Unresolved runtime import ' + id + ' from ' + via)
          add(dir, via)
        }
      }
    }
  }
  for (const [dir, parents] of deployed) for (const parent of parents) add(dir, 'external via ' + parent)
  const packages = []
  for (const directory of [...uses.keys()].sort()) {
    const pin = lock[directory]
    const { via, files } = uses.get(directory)
    const external = deployed.has(directory)
    const pkg = readJson(external ? stage : root, directory + '/package.json')
    const name = pin?.name ?? (directory.startsWith('node_modules/') ? packageName(directory) : path.posix.basename(directory))
    const label = name + '@' + pin?.version + ' from ' + directory
    assert.ok(pin?.version && pkg.version === pin.version && name === pkg.name,
      label + ' does not match ' + pkg.name + '@' + pkg.version)
    assert.ok(pkg.license && (!pin.license || pin.license === pkg.license), 'Missing or conflicting license: ' + label)
    if (directory.startsWith('node_modules/')) assert.ok(pin.resolved && pin.integrity, 'Missing lock provenance: ' + label)
    if (external) files.push(...await externalFiles(stage, directory, name, target))
    packages.push({ name, version: pkg.version, license: pkg.license, directory, external,
      source: pin.resolved || directory, integrity: pin.integrity, via: unique(via), files: unique(files) })
  }
  return {
    target, vite, electron: lock[''].devDependencies.electron, outputs, packages,
    electronRuntime: [...runtime].sort(), icons: [...icons].sort(), application: [...own].sort(),
    excluded: {
      noRenderedContribution: [...removed].sort(),
      noDesktopInput: Object.keys(lock).filter(key => key && !lock[key].link && !uses.has(key) && key !== 'node_modules/electron').sort(),
    },
  }
}
