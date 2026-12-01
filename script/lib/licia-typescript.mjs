// SPDX-License-Identifier: MIT
import path from 'node:path'
import ts from 'typescript'

// Compile the maintained deep imports as a single program so cross-module
// types are checked before the caller publishes either JS or declarations.
export function compileLiciaTypescript(packageDir, files) {
  const outputs = new Map()
  if (!files.length) return outputs
  const rootDir = path.resolve(packageDir, 'src')
  const outDir = path.resolve(packageDir)
  const program = ts.createProgram(files.map(file => path.join(rootDir, file)), {
    rootDir, outDir, declaration: true,
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES5,
    ignoreDeprecations: '6.0', types: [], lib: ['lib.es5.d.ts', 'lib.dom.d.ts'],
    strict: true, skipLibCheck: true, noEmitOnError: true,
    newLine: ts.NewLineKind.LineFeed,
  })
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
