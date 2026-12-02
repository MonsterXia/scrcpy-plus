// SPDX-License-Identifier: MIT
// Print the renderer-visible signatures for comparison between two revisions.
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile)
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'))
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options
const entryPath = path.join(root, 'src/preload/index.ts')
const program = ts.createProgram([entryPath], options)
const entry = program.getSourceFile(entryPath)
const checker = program.getTypeChecker()
const preloadDirectory = path.dirname(entryPath) + path.sep
const diagnostics = ts.getPreEmitDiagnostics(program).filter(issue =>
  issue.file && path.resolve(issue.file.fileName).startsWith(preloadDirectory),
)
if (diagnostics.length) {
  throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: name => name, getCurrentDirectory: () => root, getNewLine: () => '\n',
  }))
}

const surface = {}
for (const name of ['main', 'preload', 'node']) {
  const symbol = checker.resolveName(name, entry, ts.SymbolFlags.Value, false)
  const members = checker.getPropertiesOfType(checker.getTypeOfSymbolAtLocation(symbol, entry))
  const methods = {}
  for (const member of members.sort((a, b) => a.name.localeCompare(b.name))) {
    const method = checker.getTypeOfSymbolAtLocation(member, entry)
    methods[member.name] = method.getCallSignatures().map(signature =>
      checker.signatureToString(signature, entry, ts.TypeFormatFlags.NoTruncation),
    )
  }
  surface[name] = methods
}
console.log(JSON.stringify(surface, null, 2))
