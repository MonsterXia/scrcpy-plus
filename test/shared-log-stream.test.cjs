const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const reset = '\x1bc'
const createRoot = setup()
const { act } = React
function deferred(id) {
  let resolve, reject
  const promise = new Promise((ok, bad) => { resolve = ok; reject = bad })
  return { id, promise, resolve, reject }
}
async function mount(t) {
  const subscriptions = new Map(), reads = [], clears = [], menus = [], copies = [], terms = []
  class Terminal {
    options = {}; unicode = {}; text = ''; selected = ''; dead = false; focuses = 0;
    constructor() { terms.push(this) }
    loadAddon() {}
    open() {}
    writes = []
    write(text) {
      assert.ok(!this.dead)
      this.writes.push(text)
      if (text.startsWith(reset)) this.text = text.slice(reset.length)
      else if (text.startsWith('\x1b[2J')) this.text = ''
      else this.text += text
    }
    clearSelection() { this.selected = ''; this.select?.() }
    onSelectionChange(cb) { this.select = cb; return { dispose() {} } }
    hasSelection() { assert.ok(!this.dead); return Boolean(this.selected) }
    getSelection() { assert.ok(!this.dead); return this.selected }
    selectAll() { assert.ok(!this.dead); this.selected = this.text; this.select?.() }
    focus() { assert.ok(!this.dead); this.focuses++ }
    dispose() { this.dead = true }
  }
  const Component = load('src/share/renderer/terminal/components/Terminal.tsx', {
    '@xterm/xterm': { Terminal }, '@xterm/addon-fit': { FitAddon: class { fit() {} } },
    '@xterm/addon-webgl': { WebglAddon: class {} }, '@xterm/addon-canvas': { CanvasAddon: class {} },
    '@xterm/addon-unicode11': { Unicode11Addon: class {} }, '@xterm/xterm/css/xterm.css': {},
    '../store': { theme: 'dark' }, '../../lib/contextMenu': (_, items) => menus.push(items),
    '../../../common/i18n': { t: key => key }, 'common/theme': {},
  }, {
    navigator: { clipboard: { writeText: async text => copies.push(text) } },
    main: {
      on: (name, fn) => { subscriptions.set(name, fn); return () => subscriptions.delete(name) },
      getLogs: (id) => { const req = deferred(id); reads.push(req); return req.promise },
      clearLogs: (id) => { const req = deferred(id); clears.push(req); return req.promise },
    },
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () => root.render(React.createElement(Component)))
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const click = async name => act(async () => [...host.querySelectorAll('button')].find(btn => btn.textContent === name).click())
  const marker = id => act(async () => subscriptions.get('terminalLogBoundary')(id))
  const log = value => act(async () => subscriptions.get('addLog')(value))
  return { host, reads, clears, terms, menus, copies, click, marker, log }
}
for (const first of ['marker', 'reply']) {
  test('equal live chunks crossing snapshot, ' + first + ' arrives first', async t => {
    const f = await mount(t)
    const req = f.reads[0]
    await f.log('A')
    const term = f.terms[0]
    if (first === 'marker') {
      await f.marker(req.id)
      await f.log('A')
      assert.equal(term.text, 'AA')
      await f.click('selectAll')
      await f.click('copy')
      assert.equal(f.copies.at(-1), 'AA')
      await act(async () => req.resolve(['history', 'A']))
    } else {
      await act(async () => req.resolve(['history', 'A', 'A']))
      assert.equal(term.text, 'A', 'reply alone must not replay or erase visible output')
      await f.log('A')
      await f.click('selectAll')
      await f.click('copy')
      assert.equal(f.copies.at(-1), 'AA', 'copy includes only real live output before marker')
      await f.marker(req.id)
    }
    assert.equal(term.writes.filter(chunk => chunk.startsWith(reset)).length, 1)
    assert.equal(f.terms[0].text, 'historyAA')
    await f.click('selectAll')
    await f.click('copy')
    assert.equal(f.copies.at(-1), 'historyAA')
    assert.equal(f.terms[0].focuses, 4)
  })
  test('clear supersedes pending snapshot, ' + first + ' arrives first', async t => {
    const f = await mount(t)
    await f.log('A')
    await f.click('clear')
    const req = f.clears[0]
    await f.log('A')
    if (first === 'marker') {
      await f.marker(req.id)
      await f.log('A')
      assert.equal(f.terms[0].text, 'AAA')
      await act(async () => req.resolve(0))
    } else {
      await act(async () => req.resolve(0))
      assert.equal(f.terms[0].text, 'AA', 'clear reply alone cannot replay or erase output')
      await f.log('Z')
      assert.equal(f.terms[0].text, 'AAZ')
      await f.marker(req.id)
      await f.log('A')
    }
    await f.marker(f.reads[0].id)
    await act(async () => f.reads[0].resolve(['STALE']))
    assert.equal(f.terms[0].text, 'A')
    assert.equal(f.terms[0].focuses, 1)
    assert.equal(f.terms[0].writes.filter(chunk => chunk.startsWith(reset)).length, 1)
  })
}
test('clear rejection preserves output, retry remount recovers with snapshot', async t => {
  const f = await mount(t)
  await f.marker(f.reads[0].id)
  await act(async () => f.reads[0].resolve(['old\r', '\n']))
  await f.click('clear')
  await act(async () => f.clears[0].reject(new Error('test')))
  assert.ok(f.host.querySelector('[role=alert]'))
  assert.equal(f.terms[0].text, 'old\r\n')
  await f.click('retry')
  await f.marker(f.clears[0].id)
  await f.marker(f.reads[1].id)
  await act(async () => f.reads[1].resolve(['old\r\n', 'next\n']))
  assert.equal(f.host.querySelector('[role=alert]'), null)
  assert.equal(f.terms[1].text, 'old\r\nnext\r\n')
  assert.equal(f.terms[0].dead, true)
})
