// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const ts = require('typescript')

test('desktop IPC accepts compatible calls and rejects mismatched payloads and responses', () => {
  const root = path.resolve(__dirname, '..')
  const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile)
  assert.equal(config.error, undefined)
  const { options, errors } = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, root)
  const program = ts.createProgram([path.join(__dirname, 'fixtures/shared-ipc.ts')], options)
  const diagnostics = [...errors, ...ts.getPreEmitDiagnostics(program)]
  assert.equal(ts.formatDiagnostics(diagnostics, ts.createCompilerHost(options)), '')
})
