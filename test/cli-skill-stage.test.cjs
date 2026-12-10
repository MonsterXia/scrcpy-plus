const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

test('CLI clean and warm packaging include exactly the same installed skill files', async t => {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-cli-skill-stage-'))
  t.after(() => fs.rm(output, { recursive: true, force: true }))
  function build() {
    const result = spawnSync(process.execPath, ['script/build-cli.mjs', '--out', output], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  }
  async function members(relative = 'skills/scrcpy-plus-automation') {
    const entries = await fs.readdir(path.join(output, relative), { withFileTypes: true })
    const files = await Promise.all(entries.map(entry => {
      const name = relative + '/' + entry.name
      return entry.isDirectory() ? members(name) : [name]
    }))
    return files.flat().sort()
  }
  build()
  const clean = await members()
  assert.ok(clean.includes('skills/scrcpy-plus-automation/SKILL.md'))
  await fs.writeFile(path.join(output, 'skills/scrcpy-plus-automation/renamed-reference.md'), 'obsolete copy')
  build()
  assert.deepEqual(await members(), clean)
})
