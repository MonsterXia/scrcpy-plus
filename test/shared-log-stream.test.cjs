const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')

const createRoot = setup()
const { act } = React
const animationFrames = new Map()
let frameId = 0
window.requestAnimationFrame = callback => {
  animationFrames.set(++frameId, callback)
  return frameId
}
window.cancelAnimationFrame = id => animationFrames.delete(id)

function deferred(id) {
  let resolve, reject
  const promise = new Promise((ok, bad) => { resolve = ok; reject = bad })
  return { id, promise, resolve, reject }
}

async function update(callback) {
  await act(async () => callback())
  await act(async () => {
    for (const [id, frame] of animationFrames) {
      animationFrames.delete(id)
      frame()
    }
  })
}

async function mount(t, useClipboardApi = true) {
  const subscriptions = new Map()
  const reads = [], clears = [], copies = [], exports = []
  const clipboard = useClipboardApi ? { writeText: async text => copies.push(text) } : undefined
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: clipboard })
  document.execCommand = command => {
    assert.equal(command, 'copy')
    copies.push(document.querySelector('textarea').value)
    return true
  }
  const Component = load('src/share/renderer/terminal/components/Terminal.tsx', {
    '../store': { theme: 'dark' },
    '../../../common/i18n': { t: key => key },
    '../../common/i18n': { t: key => key },
    'common/theme': { fontFamilyCode: 'monospace' },
  }, {
    navigator: window.navigator,
    main: {
      on(name, fn) { subscriptions.set(name, fn); return () => subscriptions.delete(name) },
      getLogs(id) { const req = deferred(id); reads.push(req); return req.promise },
      clearLogs(id) { const req = deferred(id); clears.push(req); return req.promise },
      async saveApplicationLogs(text) { exports.push(text); return true },
    },
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await update(() => root.render(React.createElement(Component)))
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
    delete window.navigator.clipboard
    delete document.execCommand
  })
  const click = name => update(() => {
    const button = [...host.querySelectorAll('button')].find(btn => btn.textContent === name)
    assert.ok(button, 'missing button ' + name)
    button.click()
  })
  const search = value => update(() => {
    const field = host.querySelector('input[type=search]')
    assert.ok(field, 'missing log search field')
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setValue.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  const filterLevel = value => update(() => {
    const select = host.querySelector('select[aria-label=applicationLogsLevelFilter]')
    assert.ok(select, 'missing log level filter')
    select.value = value
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  return {
    host, reads, clears, copies, exports, click, search, filterLevel,
    marker: id => update(() => subscriptions.get('terminalLogBoundary')(id)),
    log: value => update(() => subscriptions.get('addLog')(value)),
    output: () => host.querySelector('[aria-label=applicationLogsOutput] pre')?.textContent ?? '',
  }
}

for (const first of ['marker', 'reply']) {
  test('equal live chunks crossing snapshot, ' + first + ' arrives first', async t => {
    const f = await mount(t)
    const req = f.reads[0]
    await f.log('A')
    assert.equal(f.output(), 'A')
    if (first === 'marker') {
      await f.marker(req.id)
      await f.log('A')
      assert.equal(f.output(), 'AA')
      await update(() => req.resolve(['history', 'A']))
    } else {
      await update(() => req.resolve(['history', 'A', 'A']))
      assert.equal(f.output(), 'A', 'reply alone must not overwrite live output')
      await f.log('A')
      assert.equal(f.output(), 'AA')
      await f.marker(req.id)
    }
    assert.equal(f.output(), 'historyAA')
  })

  test('clear supersedes pending snapshot, ' + first + ' arrives first', async t => {
    const f = await mount(t)
    await f.log('A')
    await f.click('clear')
    assert.equal(f.clears.length, 0, 'clear waits for explicit confirmation')
    await f.click('applicationLogsConfirmClear')
    const req = f.clears[0]
    await f.log('A')
    if (first === 'marker') {
      await f.marker(req.id)
      await f.log('B')
      assert.equal(f.output(), 'AAB')
      await update(() => req.resolve(0))
    } else {
      await update(() => req.resolve(0))
      assert.equal(f.output(), 'AA', 'clear reply alone cannot erase output')
      await f.log('Z')
      await f.marker(req.id)
      await f.log('B')
    }
    await f.marker(f.reads[0].id)
    await update(() => f.reads[0].resolve(['STALE']))
    assert.equal(f.output(), 'B')
  })
}

test('filters literal text across split chunks and copies and saves only the filtered output', async t => {
  const f = await mount(t)
  await f.marker(f.reads[0].id)
  await update(() => f.reads[0].resolve([
    '01 I app: ready\r', '\n\x1b[', '31m02 E app: Retry [USB]\x1b[0m\n',
    '<img src=x onerror=alert(1)>',
  ]))
  assert.equal(f.output(), '01 I app: ready\n02 E app: Retry [USB]\n<img src=x onerror=alert(1)>')
  assert.equal(f.host.querySelector('img'), null)
  await f.search('[usb]')
  assert.equal(f.output(), '02 E app: Retry [USB]')
  await f.click('applicationLogsCopyResults')
  await f.click('applicationLogsSaveResults')
  assert.deepEqual(f.copies, ['02 E app: Retry [USB]'])
  assert.deepEqual(f.exports, ['02 E app: Retry [USB]'])
  await f.search('missing')
  assert.equal(f.output(), '')
  assert.match(f.host.textContent, /applicationLogsNoMatches/)
  assert.ok([...f.host.querySelectorAll('button')].find(btn => btn.textContent === 'applicationLogsSaveResults').disabled)
})

test('failed clear keeps the current text and a retry reads a new snapshot', async t => {
  const f = await mount(t)
  await f.marker(f.reads[0].id)
  await update(() => f.reads[0].resolve(['old\r', '\n']))
  await f.click('clear')
  await f.click('applicationLogsConfirmClear')
  await update(() => f.clears[0].reject(new Error('test')))
  assert.ok(f.host.querySelector('[role=alert]'))
  assert.equal(f.output(), 'old')
  await f.click('retry')
  await f.marker(f.clears[0].id)
  await f.marker(f.reads[1].id)
  await update(() => f.reads[1].resolve(['old\r\n', 'next\n']))
  assert.equal(f.host.querySelector('[role=alert]'), null)
  assert.equal(f.output(), 'old\nnext')
})

test('copies results when the window has no Web Clipboard API', async t => {
  const f = await mount(t, false)
  await f.marker(f.reads[0].id)
  await update(() => f.reads[0].resolve(['diagnostic\n']))
  await f.click('applicationLogsCopyResults')
  assert.deepEqual(f.copies, ['diagnostic'])
  assert.equal(f.host.querySelector('[role=status]').textContent, 'copied')
})

test('styles log prefixes and highlights a literal search across segment boundaries', async t => {
  const f = await mount(t)
  const warning = '12:00:00.000 W net: timeout'
  const error = '12:00:01.000 E hdc: A [USB] and [usb]'
  await f.marker(f.reads[0].id)
  await update(() => f.reads[0].resolve([warning + '\n', error + '\n', 'plain output']))
  const fragments = part => Array.from(f.host.querySelectorAll('[data-log-part=' + part + ']'), element => element.textContent)
  assert.deepEqual(fragments('time'), ['12:00:00.000', '12:00:01.000'])
  assert.deepEqual(fragments('level'), ['W', 'E'])
  assert.deepEqual(fragments('source'), ['net:', 'hdc:'])
  assert.equal(f.output(), warning + '\n' + error + '\nplain output')
  await f.search('e hdc:')
  assert.equal(f.output(), error)
  assert.equal(Array.from(f.host.querySelectorAll('mark'), element => element.textContent).join(''), 'E hdc:')
  await f.search('[usb]')
  assert.deepEqual(Array.from(f.host.querySelectorAll('mark'), element => element.textContent), ['[USB]', '[usb]'])
})

test('combines the level and text filters and keeps indented error details in copied results', async t => {
  const f = await mount(t)
  const error = '12:00:01.000 E hdc: USB failed'
  const stack = '    at connect (bridge.js:42)'
  await f.marker(f.reads[0].id)
  await update(() => f.reads[0].resolve([
    '12:00:00.000 I net: USB ready\n',
    error + '\n' + stack + '\n',
    '12:00:02.000 W hdc: USB retry\n',
    'output without a level\n',
  ]))
  await f.filterLevel('E')
  assert.equal(f.output(), error + '\n' + stack)
  await f.click('applicationLogsCopyResults')
  assert.deepEqual(f.copies, [error + '\n' + stack])
  await f.search('usb')
  assert.equal(f.output(), error)
  await f.filterLevel('W')
  assert.equal(f.output(), '12:00:02.000 W hdc: USB retry')
  await f.search('')
  await f.filterLevel('unknown')
  assert.equal(f.output(), 'output without a level')
})

test('live appends keep an existing selection in completed plain log lines', async t => {
  const f = await mount(t)
  await f.marker(f.reads[0].id)
  await update(() => f.reads[0].resolve(['first plain log\n']))
  await update(() => f.host.querySelector('input[type=checkbox]').click())
  const node = f.host.querySelector('pre').firstChild
  const range = document.createRange()
  range.setStart(node, 6)
  range.setEnd(node, 15)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
  assert.equal(selection.toString(), 'plain log')
  await f.log('another plain line\n')
  assert.equal(selection.toString(), 'plain log')
})

test('history rollover keeps the selection in a retained log line', async t => {
  const f = await mount(t)
  await f.marker(f.reads[0].id)
  const snapshot = ['\x1b[31mfirst log to evict\x1b[0m\r\n', 'keep plain selected text\n',
    ...Array.from({ length: 8190 }, (_, index) => 'ordinary output ' + index + '\n')]
  await update(() => f.reads[0].resolve(snapshot))
  await update(() => f.host.querySelector('input[type=checkbox]').click())
  const pre = f.host.querySelector('pre')
  const node = [...pre.childNodes].find(child => child.textContent.includes('keep plain selected text'))
  const index = node.textContent.indexOf('plain selected')
  const selection = window.getSelection()
  const range = document.createRange()
  range.setStart(node, index)
  range.setEnd(node, index + 'plain selected'.length)
  selection.removeAllRanges()
  selection.addRange(range)
  assert.equal(selection.toString(), 'plain selected')
  await f.log('new ordinary output\n')
  assert.ok(f.output().startsWith('keep plain selected text\n'))
  assert.equal(selection.toString(), 'plain selected')
})
