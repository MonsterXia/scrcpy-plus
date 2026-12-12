const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup(), { act } = React

async function fixture(t) {
  const requests = [], cancelled = []
  const main = {
    runIosWorkspace(_key, request, id) {
      const pending = Promise.withResolvers()
      requests.push({ ...request, id, ...pending })
      return pending.promise
    },
    async cancelIosWorkspace(id) { cancelled.push(id) },
  }
  const Tools = load('src/renderer/main/components/ios/IosDeviceTools.tsx', {
    'common/util': { t: key => key }, '../workspace/ConfirmDialog': () => null,
  }, { main }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(Tools, { deviceKey: 'ios:test', panel: 'shell' })))
  const select = host.querySelector('select')
  const latest = op => requests.findLast(request => request.op === op)
  const click = label => act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === label).click())
  const choose = id => act(async () => {
    select.value = id
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  const list = (...ids) => act(async () => latest('apps').resolve(ids.map(bundleId => ({ bundleId, name: bundleId, fileSharing: true }))))
  const directory = (...names) => act(async () => latest('files').resolve(names.map(name => ({ name, isDirectory: true }))))
  await list('example.app', 'second.app')
  await directory()
  await choose('example.app')
  await directory('Documents')
  await click('Documents /')
  await directory('old')
  return { host, latest, click, choose, select, list, directory, cancelled }
}

for (const remaining of [[], ['second.app']]) {
  test(`a removed iPhone file-sharing app resets its subfolder and cancels the old read (${remaining.length} remaining)`, async t => {
    const f = await fixture(t)
    await f.click('refresh')
    const stale = f.latest('files')
    assert.equal(stale.path, '/Documents')
    assert.equal(stale.bundleId, 'example.app')
    await f.list(...remaining)
    assert.ok(f.cancelled.includes(stale.id))
    assert.equal(f.select.value, '')
    assert.equal(f.select.options.length, 1 + remaining.length)
    assert.equal(f.latest('files').path, '/')
    assert.equal(f.latest('files').bundleId, undefined)
    await f.directory('DCIM')
    await act(async () => stale.resolve([{ name: 'late', isDirectory: true }]))
    assert.match(f.host.textContent, /iosToolsLocationRemoved/)
    assert.match(f.host.textContent, /DCIM/)
    assert.doesNotMatch(f.host.textContent, /late|old|Documents/)
    await f.click('refresh')
    assert.equal(f.latest('files').bundleId, undefined)
    await f.list(...remaining)
    await f.directory('DCIM')
    if (remaining.length) {
      await f.choose('second.app')
      assert.equal(f.latest('files').bundleId, 'second.app')
      assert.doesNotMatch(f.host.textContent, /iosToolsLocationRemoved/)
    }
  })
}

test('a failed iPhone catalog refresh preserves the selected location and reports the actual error', async t => {
  const f = await fixture(t)
  await f.click('refresh')
  await act(async () => f.latest('apps').reject(Error('timeout')))
  await f.directory('fresh')
  assert.equal(f.select.value, 'example.app')
  assert.equal(f.host.querySelector('code').textContent, '/Documents')
  assert.match(f.host.textContent, /iosToolsTimeout/)
  assert.match(f.host.textContent, /fresh/)
  assert.doesNotMatch(f.host.textContent, /iosToolsLocationRemoved/)
})

test('the latest selection survives a delayed iPhone catalog refresh if the new app still shares files', async t => {
  const f = await fixture(t)
  await f.click('refresh')
  await f.choose('second.app')
  await f.list('second.app')
  await f.directory('selected')
  assert.equal(f.select.value, 'second.app')
  assert.equal(f.latest('files').bundleId, 'second.app')
  assert.match(f.host.textContent, /selected/)
  assert.doesNotMatch(f.host.textContent, /iosToolsLocationRemoved/)
})
