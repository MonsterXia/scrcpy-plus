const { test } = require('node:test')
const assert = require('node:assert/strict')
const { listShellDirectory } = require('./helpers/load-automation.cjs')('src/main/automation/adapters/directoryListing.ts')

test('directory listing keeps entry boundaries and refuses incomplete reads', async () => {
  const rows = await listShellDirectory({ path: "/folder's name" }, async command => {
    assert.ok(command.startsWith(`cd '/folder'"'"'s name'`))
    return ['d','one','f','a\nb','END'].join('\0')
  })
  assert.deepEqual(rows, [{name:'one',isDirectory:true},{name:'a\nb',isDirectory:false}])
  await assert.rejects(listShellDirectory({}, async () => 'Permission denied'), {code:'UNAVAILABLE'})
  await assert.rejects(listShellDirectory({path:'relative'}, assert.fail), {code:'INVALID_ARGUMENT'})
  await assert.rejects(listShellDirectory({bundle:'com.example'}, assert.fail), {code:'INVALID_ARGUMENT'})
})

test('Harmony directory listing defaults to its readable shell workspace and honors an explicit root', async () => {
  const { createDeviceToolHandlers } = require('./helpers/load-automation.cjs')('src/main/automation/adapters/harmonyTools.ts')
  const commands = []
  const handlers = createDeviceToolHandlers({
    bindRoute: () => ({ signal: new AbortController().signal, assertCurrent() {} }),
    discover: async () => ({ targets: [{ key: 'h', platform: 'harmony', state: 'ready' }], errors: [] }),
    shell: async (_key, command) => { commands.push(command); return 'END' },
  })
  const context = { clientId: 'test', deadline: Date.now() + 1000, signal: new AbortController().signal }
  await handlers['files.list']({ device: 'h' }, context)
  await handlers['files.list']({ device: 'h', path: '/' }, context)
  assert.ok(commands[0].startsWith("cd '/data/local/tmp'"))
  assert.ok(commands[1].startsWith("cd '/'"))
})
