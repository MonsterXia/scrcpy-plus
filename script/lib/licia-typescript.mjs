// SPDX-License-Identifier: MIT
import path from 'node:path'
import ts from 'typescript'

// Compile the maintained deep imports as a single program so cross-module
// types are checked before the caller publishes either JS or declarations.
export function compileLiciaTypescript(packageDir, files, legacyOutputs, testMode) {
  const outputs = new Map()
  if (!files.length) return outputs
  const rootDir = path.resolve(packageDir, 'src')
  const outDir = path.resolve(packageDir)
  const options = {
    rootDir, outDir, declaration: true,
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES5,
    ignoreDeprecations: '6.0', types: [], lib: ['lib.es5.d.ts', 'lib.dom.d.ts'],
    strict: true, skipLibCheck: true, noEmitOnError: true,
    newLine: ts.NewLineKind.LineFeed,
  }

  // Legacy JS declarations are generated in this build. Resolve them beside
  // TS source in memory, including on a clean install and in fallback builds.
  const declarations = new Map()
  for (const [name, content] of legacyOutputs) {
    if (name.endsWith('.d.ts')) declarations.set(path.join(rootDir, name), content)
  }
  // The const enum is inlined. Neither mode adds an entry or a runtime dependency.
  const modeDeclaration = path.join(rootDir, '.licia-build-mode.d.ts')
  declarations.set(modeDeclaration,
    `declare module 'licia:build-mode' { export const enum BuildMode { Fallback = ${testMode ? 1 : 0} } }`)
  const host = ts.createCompilerHost(options)
  const { fileExists, readFile } = host
  host.fileExists = file => declarations.has(path.normalize(file)) || fileExists(file)
  host.readFile = file => declarations.get(path.normalize(file)) ?? readFile(file)
  const sources = files.map(file => path.join(rootDir, file))
  const program = ts.createProgram([...sources, modeDeclaration], options, host)
  const result = program.emit(undefined, (file, code) => {
    if (path.dirname(path.resolve(file)) !== outDir) throw new Error('Nested Licia module output: ' + file)
    outputs.set(path.basename(file), code)
  })
  if (result.emitSkipped) {
    throw new Error(ts.formatDiagnostics(result.diagnostics, {
      getCanonicalFileName: file => file, getCurrentDirectory: () => rootDir, getNewLine: () => '\n',
    }))
  }
  return outputs
}
