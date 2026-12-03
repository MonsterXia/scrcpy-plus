// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

test('gen:theme reproduces both committed consumers from the palette alone', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-theme-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const script = 'script/generate-theme.mjs'
  const palette = 'src/common/theme.json'
  const outputs = ['src/common/theme.ts', 'src/renderer/theme.scss']
  for (const file of [script, palette, ...outputs]) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
  }
  for (const input of [script, palette]) {
    fs.copyFileSync(path.join(__dirname, '..', input), path.join(root, input))
  }
  execFileSync(process.execPath, [path.join(root, script)])
  for (const file of outputs) {
    const checkout = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
    // Git may convert the checkout to CRLF; generator output must still be LF.
    assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), checkout.replace(/\r\n/g, '\n'), file)
  }
})
