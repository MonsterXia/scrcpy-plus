// SPDX-License-Identifier: MIT
// Run after build:vendor. Reports static deep imports, including each locked
// Luna source tree, separately from the complete public package indexes.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { liciaSourceFiles } from './lib/licia-build.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const packages = path.join(root, 'vendor/packages')
const licia = path.join(packages, 'licia')
const modules = liciaSourceFiles(path.join(licia, 'src')).map(file => file.slice(0, -3))

function imports(source) {
  return ts.preProcessFile(source, true, true).importedFiles.map(entry => entry.fileName)
}

function moduleGraph(extension) {
  const names = [...modules, 'browser', 'node']
  if (extension === '.d.ts') names.push('index')
  return new Map(names.map(name => {
    const source = fs.readFileSync(path.join(licia, name + extension), 'utf8')
    const edges = imports(source).filter(spec => spec.startsWith('./')).map(spec => spec.slice(2))
    return [name, edges]
  }))
}

function closure(direct, graph) {
  const reached = new Set(direct)
  for (const name of reached) {
    if (!graph.has(name)) throw new Error('Unknown Licia deep import: ' + name)
    for (const dependency of graph.get(name)) reached.add(dependency)
  }
  return [...reached].sort()
}

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(file)
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [file] : []
  })
}

const runtime = moduleGraph('.js')
const declarations = moduleGraph('.d.ts')
const groups = {
  app: sourceFiles(path.join(root, 'src')),
  tooling: [...sourceFiles(path.join(root, 'script')), ...fs.readdirSync(root)
    .filter(file => /^vite.*\.ts$/.test(file)).map(file => path.join(root, file))],
}
for (const name of fs.readdirSync(packages).filter(name => name !== 'licia')) {
  groups[name] = sourceFiles(path.join(packages, name, 'src'))
}

const callers = {}
const used = new Set()
const typed = new Set()
function deepImports(source) {
  return imports(source).filter(spec => spec === 'licia' || spec.startsWith('licia/'))
    .map(spec => spec === 'licia' ? 'node' : spec.slice(6).replace(/\.js$/, ''))
}
for (const [name, files] of Object.entries(groups)) {
  const direct = new Set()
  const signatures = new Set()
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8')
    if (!source.includes('licia')) continue
    for (const dependency of deepImports(source)) signatures.add(dependency)
    if (file.endsWith('.d.ts')) continue
    const js = /\.[cm]?tsx?$/.test(file)
      ? ts.transpileModule(source, { fileName: file, compilerOptions: {
        module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve,
      } }).outputText : source
    for (const dependency of deepImports(js)) direct.add(dependency)
  }
  const runtimeClosure = closure(direct, runtime)
  const typeClosure = closure(signatures, declarations)
  for (const dependency of runtimeClosure) used.add(dependency)
  for (const dependency of typeClosure) typed.add(dependency)
  callers[name] = { direct: [...direct].sort(), runtimeClosure, typeClosure }
}
console.log(JSON.stringify({
  callers,
  runtime: [...used].sort(),
  declarationsOnly: [...typed].filter(name => !used.has(name)).sort(),
  outsideCallerClosures: modules.filter(name => !used.has(name) && !typed.has(name)),
  nodeIndex: runtime.get('node'), browserIndex: runtime.get('browser'),
}, null, 2))
