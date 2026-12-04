// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { mock, test } = require('node:test')
const { load, setup } = require('./helpers/workspace-renderer.cjs')

function fixture() {
  setup()
  const handlers = new Map()
  const windows = new Map()
  const mirrors = new Map()
  const popups = []
  load('src/share/main/lib/ipc.ts', {
    electron: {
      ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
      BrowserWindow: { fromWebContents: page => windows.get(page) },
      Menu: { buildFromTemplate: items => ({ popup: options => popups.push({ items, options }) }) },
    },
    './window': { mirrorOwner: page => mirrors.get(page) },
    './store': { getMemStore: () => ({ on() {} }) },
    './util': { handleEvent() {} },
    '../../common/log': () => ({ info() {} }),
    '../window/terminal': {}, '../window/video': {}, '../window/process': {},
    'node:process': { platform: 'win32' },
    '../../common/util': { isDev: () => false },
    './fileIcon': { getFileIcon() {} },
  }).init()
  const open = (page, items, x = 10.6, y = 20.2) => handlers.get('showContextMenu')({ sender: page }, x, y, items)
  return { windows, mirrors, popups, open }
}

const page = () => ({ send: mock.fn(), isDestroyed: () => false })
const window = () => ({ focus: mock.fn(), isDestroyed: () => false })

test('ordinary window focuses and displays native coordinates and item properties', () => {
  const { windows, popups, open } = fixture()
  const sender = page(), owner = window()
  windows.set(sender, owner)
  open(sender, [{ label: '复制', enabled: false, click: 'copy' }, { type: 'separator' },
    { type: 'checkbox', checked: true, label: 'Wrap' }])
  assert.equal(owner.focus.mock.callCount(), 1)
  const { options, items } = popups[0]
  assert.equal(options.window, owner)
  assert.deepEqual([options.x, options.y], [11, 20])
  assert.deepEqual([items[0].label, items[0].enabled, items[1].type, items[2].checked], ['复制', false, 'separator', true])
  assert.equal(sender.send.mock.callCount(), 0)
})

test('detached and merged views use their own origin and the visible host', () => {
  const { mirrors, popups, open } = fixture()
  const sender = page(), owner = window(), host = window()
  owner.mirrorView = { getBounds: () => ({ x: 41, y: 19 }) }
  mirrors.set(sender, owner)
  open(sender, [])
  owner.mirrorHost = host
  open(sender, [])
  assert.deepEqual(popups.map(({ options }) => [options.window, options.x, options.y]),
    [[owner, 52, 39], [host, 52, 39]])
  assert.equal(owner.focus.mock.callCount(), 1)
  assert.equal(host.focus.mock.callCount(), 1)
})

test('nested actions return to their sender across overlapping menus and page destruction', () => {
  const { windows, popups, open } = fixture()
  const first = page(), second = page()
  for (const sender of [first, second]) {
    windows.set(sender, window())
    open(sender, [{ label: 'Actions', submenu: [{ label: 'Copy', click: 'same-id' }] }])
  }
  const select = index => popups[index].items[0].submenu[0].click()
  select(1)
  assert.equal(first.send.mock.callCount(), 0)
  assert.deepEqual([...second.send.mock.calls[0].arguments], ['clickContextMenu', 'same-id'])
  select(0)
  first.isDestroyed = () => true
  select(0)
  assert.equal(first.send.mock.callCount(), 1)
  assert.deepEqual([...first.send.mock.calls[0].arguments], ['clickContextMenu', 'same-id'])
})

test('a sender without a window opens no popup', () => {
  const { popups, open } = fixture()
  open(page(), [{ label: 'Select', click: 'id' }])
  assert.equal(popups.length, 0)
})

test('a closed merge host is ignored while the mirror owner is still live', () => {
  const { mirrors, popups, open } = fixture()
  const sender = page(), owner = window(), host = window()
  host.isDestroyed = () => true
  owner.mirrorHost = host
  mirrors.set(sender, owner)
  open(sender, [])
  assert.equal(host.focus.mock.callCount(), 0)
  assert.equal(popups.length, 0)
})
