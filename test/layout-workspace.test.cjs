const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { buildSync } = require('esbuild')
const Module = require('node:module')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const h = React.createElement
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

window.matchMedia = () => ({
  matches: false,
  addListener() {},
  removeListener() {},
})
window.ResizeObserver = class {
  observe() {}
  unobserve() {}
}
const splitFilename = require.resolve('@scrcpy-plus/ui-split-pane/react')
const splitModule = new Module(splitFilename)
splitModule.paths = require.resolve.paths('react')
splitModule._compile(
  buildSync({
    entryPoints: [splitFilename],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    define: { module: 'undefined' },
    external: ['react', 'react/jsx-runtime'],
    write: false,
  }).outputFiles[0].text,
  splitFilename,
)

async function fixture(t, realSplit = false) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const captures = [],
    dumps = [],
    decodes = [],
    saves = []
  const store = observable({
    toolDevice: { key: 'a', name: 'Tools phone', platform: 'harmony', state: 'ready' },
    overviewTarget: { key: 'a', name: 'Tools phone', platform: 'harmony', state: 'ready' },
    panel: 'layout',
    layout: {
      weights: [30, 40, 30],
      attribute: false,
      border: true,
      set(key, value) {
        saves.push(value)
        this[key] = value
      },
    },
  })
  const copied = [], downloaded = []
  const previousCopyCommand = document.execCommand
  document.execCommand = () => {
    copied.push(document.querySelector('textarea').value)
    return true
  }
  t.after(() => { document.execCommand = previousCopyCommand })
  let resize, pane, tree, preview
  const Layout = load(
    'src/renderer/main/components/layout/Layout.tsx',
    {
      '../../store': store,
      '@scrcpy-plus/ui-toolbar/react': {
        __esModule: true,
        default: ({ children }) => h('div', null, children),
        UiToolbarButton: ({ children, ...props }) =>
          h('button', props, children),
        UiToolbarCheckbox: () => null,
        UiToolbarSeparator: () => null,
        UiToolbarSpace: () => null,
        UiToolbarText: () => null,
      },
      'share/renderer/components/ToolbarIcon': ({ title, disabled, onClick }) =>
        h('button', { disabled, onClick }, title),
      'common/util': { t: (key) => key },
      'share/renderer/lib/util': { notify() {} },
      '@scrcpy-plus/utilities/download': (...args) => downloaded.push(args),
      '@scrcpy-plus/utilities/loadImg': (url, callback) => decodes.push(callback),
      './Tree': (props) => {
        tree = props
        return h(
          'button',
          {
            onClick: () => props.onSelect(props.hierarchy?.documentElement),
            'data-tree': true,
          },
          'tree',
        )
      },
      './LayoutPreview': (props) => {
        preview = props
        return h('div', { 'data-preview': true })
      },
      './Detail': ({ selected }) =>
        h('div', { 'data-detail': true }, selected?.tagName),
      '@scrcpy-plus/ui-split-pane/react': realSplit
        ? splitModule.exports
        : {
            __esModule: true,
            default: (props) => {
              pane = props
              return h(
                'div',
                { 'data-panes': React.Children.toArray(props.children).length },
                props.children,
              )
            },
            UiSplitPaneItem: ({ children }) => h('div', null, children),
          },
    },
    {
      main: {
        screencap: (key) => {
          const d = { ...deferred(), key }
          captures.push(d)
          return d.promise
        },
        dumpLayout: (key) => {
          const d = { ...deferred(), key }
          dumps.push(d)
          return d.promise
        },
      },
      ResizeObserver: class {
        constructor(callback) {
          resize = callback
        }
        observe() {}
        disconnect() {}
      },
    },
    new Map(),
    true,
  ).default
  await act(async () => root.render(h(Layout)))
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  return {
    host,
    copied,
    downloaded,
    store,
    captures,
    dumps,
    decodes,
    saves,
    image: () => preview.image,
    preview: () => preview,
    tree: () => tree,
    resize: (width) => act(async () => resize([{ contentRect: { width } }])),
    split: (weights) => act(async () => pane.onResize(weights)),
    settle: (d, value, fail = false) =>
      act(async () => d[fail ? 'reject' : 'resolve'](value)),
    click: (label) =>
      act(async () =>
        [...host.querySelectorAll('button')]
          .find(
            (b) =>
              b.textContent === label || b.getAttribute('aria-label') === label,
          )
          .click(),
      ),
    decode: (error = null) =>
      act(async () =>
        decodes.at(-1)(error, error ? undefined : { width: 100, height: 200 }),
      ),
  }
}
async function complete(
  f,
  xml = '<Layout><Node bounds="[1,2][3,4]">existing text</Node></Layout>',
) {
  await f.settle(f.captures.at(-1), 'AA==')
  // Capture and hierarchy may be read serially; settle whichever stage is ready.
  if (f.decodes.length) await f.decode()
  await f.settle(f.dumps.at(-1), xml)
  if (!f.image().url) await f.decode()
  await f.settle(f.captures.at(-1), 'AA==')
}

test('layout does not publish a hierarchy while the underlying screen changes or rotates', async t => {
  const f = await fixture(t)
  await f.settle(f.captures.at(-1), 'AA==')
  await f.decode()
  await f.settle(f.dumps.at(-1), '<Layout><Node bounds="[120,10][175,90]"/></Layout>')
  assert.equal(f.tree().hierarchy, undefined)
  assert.equal(f.captures.length, 2)
  await f.settle(f.captures.at(-1), 'AQ==')
  assert.match(f.host.querySelector('[role="alert"]').textContent, /layoutChangedDuringCapture/)
  assert.equal(f.tree().hierarchy, undefined)
  await f.click('retry')
  await complete(f)
  assert.ok(f.tree().hierarchy)
})

test('inspection is scoped to the displayed pair, resets on refresh and never reads extra device data', async t => {
  const f = await fixture(t)
  const page = '<Layout bounds="[0,0][100,200]"><Node text="More…" bounds="[20,10][90,30]"/></Layout>'
  const button = () => f.host.querySelector('[data-layout-inspect]')
  const decision = () => f.host.querySelector('[data-inspect-decision]')
  assert.ok(button().disabled)
  await complete(f, page)
  await f.click('inspectTitle')
  assert.ok(f.host.querySelector('[data-inspect-kind="ellipsis"]'))
  await act(async () => {
    decision().value = 'ignored'
    decision().dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await f.click('inspectLocate')
  assert.equal(f.tree().selected, f.tree().hierarchy.documentElement.firstChild)
  assert.equal(f.preview().selected, f.tree().selected)
  await f.click('inspectTitle')
  assert.equal(decision().value, 'ignored')
  assert.equal(f.captures.length, 2)
  assert.equal(f.dumps.length, 1)
  await f.click('close')
  await f.click('refresh')
  assert.ok(button().disabled)
  await complete(f, page)
  await f.click('inspectTitle')
  assert.equal(decision().value, 'pending')
  await act(async () => runInAction(() => { f.store.toolDevice.connectionGeneration = 2 }))
  assert.equal(f.host.querySelector('[data-inspection]'), null)
  assert.ok(button().disabled)
  assert.equal(f.preview().selected, null)
  assert.deepEqual([f.saves, f.copied, f.downloaded], [[], [], []])
})

test('touch reviews use the supplied scale, stay separate from layout decisions and expire on refresh', async t => {
  const f = await fixture(t)
  const page = '<Layout bounds="[0,0][100,200]"><ImageButton clickable="true" accessibilityText="" ' +
    'bounds="[5,5][65,65]"/><Text text="More…" bounds="[0,100][60,150]"/></Layout>'
  const element = selector => f.host.querySelector(selector)
  const set = async (el, value) => act(async () => {
    const input = el.tagName === 'INPUT'
    const proto = input ? window.HTMLInputElement.prototype : window.HTMLSelectElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new window.Event(input ? 'input' : 'change', { bubbles: true }))
  })
  await complete(f, page)
  await f.click('inspectTitle')
  await set(element('select'), 'confirmed')
  await f.click('inspectAccess')
  assert.ok(element('[data-inspect-kind="unknownSize"]'))
  assert.ok(element('[data-inspect-kind="missingName"]'))
  const density = () => element('[data-inspect-density]')
  await set(density(), '0x2')
  assert.ok(element('[role="alert"]'))
  await set(density(), '2')
  assert.ok(element('[data-inspect-basis="manual"]'))
  assert.ok(element('[data-inspect-kind="small"]'))
  await set(element('[data-inspect-kind="small"] select'), 'exception')
  await f.click('inspectGeometry')
  assert.equal(element('select').value, 'confirmed')
  await f.click('inspectAccess')
  assert.equal(element('[data-inspect-kind="small"] select').value, 'exception')
  await set(density(), '1')
  assert.equal(element('[data-inspect-kind="small"]'), null)
  assert.equal(element('select').value, 'pending')
  await f.click('inspectLocate')
  assert.equal(f.tree().selected.tagName, 'ImageButton')
  assert.equal(f.captures.length, 2)
  await f.click('refresh')
  await complete(f, page)
  await f.click('inspectTitle')
  await f.click('inspectAccess')
  assert.equal(density().value, '')
  assert.ok(element('[data-inspect-kind="unknownSize"]'))
})

test('a language pair needs page confirmation, keeps manual matches separate and expires on reconnection', async t => {
  const f = await fixture(t)
  const page = (text, id) => `<Layout bounds="[0,0][100,200]" pageId="${id}">
    <Text inspectorKey="title" text="${text}" bounds="[10,10][90,30]"/>
    <Text password="true" text="NOT-FOR-REVIEW" bounds="[10,50][90,70]"/>
  </Layout>`
  const get = attr => f.host.querySelector('[data-local-' + attr + ']')
  const choose = (attr, value) => act(async () => {
    get(attr).value = value
    get(attr).dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await complete(f, page('Continue', 'cart'))
  await f.click('inspectTitle')
  await f.click('localCompare')
  await f.click('localPinEn')
  assert.equal(get('confirm'), null)
  await f.click('close')
  await f.click('refresh')
  await complete(f, page('继续…', 'checkout'))
  await f.click('inspectTitle')
  assert.match(f.host.querySelector('[role="alert"]').textContent, /localConflict/)
  assert.equal(get('result'), null)
  await f.click('localConfirm')
  assert.equal(get('second').value, '-1')
  assert.doesNotMatch(f.host.querySelector('[data-inspection]').textContent, /NOT-FOR-REVIEW/)
  await choose('second', '0')
  assert.equal(get('decision'), null)
  await f.click('localMatch')
  assert.equal(get('change').dataset.localChange, 'truncation')
  await choose('decision', 'ignored')
  await f.click('inspectGeometry')
  assert.equal(f.host.querySelector('[data-inspect-decision]').value, 'pending')
  await f.click('localCompare')
  assert.equal(get('decision').value, 'ignored')
  await f.click('localRelease')
  assert.equal(get('decision'), null)
  await choose('second', '0')
  await f.click('localMatch')
  assert.equal(get('decision').value, 'pending')
  await act(async () => runInAction(() => { f.store.toolDevice.connectionGeneration = 7 }))
  await complete(f, page('继续', 'cart'))
  await f.click('inspectTitle')
  await f.click('localCompare')
  assert.ok(get('pin'))
  assert.equal(get('confirm'), null)
  assert.deepEqual([f.saves, f.copied, f.downloaded, f.captures.length, f.dumps.length], [[], [], [], 6, 3])
})

test('mismatched screen geometry is refused even after two identical screenshot reads', async t => {
  const f = await fixture(t)
  await complete(f, '<Layout bounds="[0,0][200,100]"><Node text="Private…" bounds="[8,5][20,20]"/></Layout>')
  await f.click('inspectTitle')
  const dialog = f.host.querySelector('[data-inspection]')
  assert.match(dialog.textContent, /inspectMismatch/)
  assert.doesNotMatch(dialog.textContent, /Private/)
  assert.equal(dialog.querySelector('svg, select'), null)
})

test('layout IPC failure clears busy, shows retry and permits one new refresh', async (t) => {
  const f = await fixture(t)
  await f.settle(f.captures[0], new Error('offline'), true)
  assert.equal(f.host.querySelector('[aria-busy="true"]'), null)
  assert.ok(f.host.querySelector('[role="alert"]'))
  await f.click('retry')
  assert.equal(f.captures.length, 2)
  await complete(f)
  assert.equal(f.host.querySelector('[role="alert"]'), null)
  assert.equal(
    f.tree().hierarchy.documentElement.firstChild.getAttribute('width'),
    '2',
  )
})
test('layout decode failure is recoverable and never exposes a broken preview', async (t) => {
  const f = await fixture(t)
  await f.settle(f.captures[0], 'AA==')
  await f.decode(new Error('decode'))
  assert.ok(f.host.querySelector('[role="alert"]'))
  assert.equal(f.image().url, '')
  await f.click('retry')
  await complete(f)
  assert.ok(f.image().url)
})
test('layout refresh uses a synchronous single flight and discards stale target stages', async (t) => {
  const f = await fixture(t)
  await f.click('refresh')
  assert.equal(f.captures.length, 1)
  await act(async () =>
    runInAction(() => {
      f.store.toolDevice = { key: 'b' }
    }),
  )
  await f.settle(f.captures[0], 'AA==')
  assert.equal(f.decodes.length, 0)
  assert.equal(f.dumps.length, 0)
  await complete(f)
  assert.ok(f.image().url)
})
test('compact layout keeps three saved weights and exposes one properties drawer with focus return', async (t) => {
  const f = await fixture(t)
  await complete(f)
  await f.click('tree')
  const selected = f.tree().hierarchy.documentElement
  assert.equal(f.preview().selected, selected)
  await f.resize(1100)
  assert.equal(f.host.querySelector('[data-panes]').dataset.panes, '3')
  assert.equal(f.host.querySelector('[data-detail]').textContent, selected.tagName)
  await f.split([25, 45, 30])
  await f.resize(700)
  assert.equal(f.host.querySelector('[data-panes]').dataset.panes, '2')
  await f.split([55, 45])
  assert.deepEqual(Array.from(f.store.layout.weights), [25, 45, 30])
  assert.equal(f.host.querySelector('[data-detail]'), null)
  const opener = [...f.host.querySelectorAll('button')].find(
    (b) => b.textContent === 'layoutProperties',
  )
  opener.focus()
  await f.click('layoutProperties')
  const dialog = f.host.querySelector('[role="dialog"]')
  assert.equal(f.host.querySelectorAll('[data-detail]').length, 1)
  assert.ok(dialog.contains(document.activeElement))
  assert.equal(dialog.querySelector('[data-detail]').textContent, selected.tagName)
  assert.equal(f.tree().selected, selected)
  await act(async () =>
    dialog.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    ),
  )
  assert.equal(f.host.querySelector('[role="dialog"]'), null)
  assert.equal(document.activeElement, opener)
  await f.resize(1100)
  assert.equal(f.host.querySelectorAll('[data-detail]').length, 1)
  assert.deepEqual(Array.from(f.store.layout.weights), [25, 45, 30])
})

test('actual UI split pane mounts compact and wide without null child crashes', async (t) => {
  const f = await fixture(t, true)
  await complete(f)
  await f.resize(1100)
  assert.equal(f.host.querySelectorAll('[data-detail]').length, 1)
  await f.resize(700)
  assert.equal(f.host.querySelectorAll('[data-detail]').length, 0)
})

for (const failure of ['dump', 'xml']) {
  test(`layout ${failure} failure clears loading and can refresh again`, async (t) => {
    const f = await fixture(t)
    await f.settle(f.captures[0], 'AA==')
    await f.decode()
    await f.settle(
      f.dumps[0],
      failure === 'dump' ? new Error('dump') : '<Layout>',
      failure === 'dump',
    )
    assert.ok(f.host.querySelector('[role="alert"]'))
    assert.equal(f.host.querySelector('[aria-busy="true"]'), null)
    await f.click('retry')
    await complete(f)
    assert.equal(f.host.querySelector('[role="alert"]'), null)
  })
}

test('late layout image decode cannot request or replace a new device hierarchy', async (t) => {
  const f = await fixture(t)
  await f.settle(f.captures[0], 'AA==')
  const oldDecode = f.decodes[0]
  await act(async () =>
    runInAction(() => {
      f.store.toolDevice = { key: 'b' }
    }),
  )
  await complete(f)
  const currentImage = f.image()
  await act(async () => oldDecode(null, { width: 900, height: 900 }))
  assert.equal(f.dumps.length, 1)
  assert.equal(f.image(), currentImage)
})

test('Android UI Automator bounds preserve negative origins and exclusive right and bottom edges', async (t) => {
  const f = await fixture(t)
  await complete(f, '<hierarchy rotation="1"><node class="android.widget.TextView" bounds="[-4,20][316,68]"/></hierarchy>')
  const el = f.tree().hierarchy.documentElement.firstChild
  assert.deepEqual(['x', 'y', 'width', 'height'].map(name => el.getAttribute(name)), ['-4', '20', '320', '48'])
})

test('layout derives geometry and leaf labels while copying and saving the original XML', async t => {
  const f = await fixture(t)
  const xml = '<Root bounds="[-3,2][4,-1]" text="parent">' +
    '<A bounds="[1,2][3,4] extra" x="old" text="&amp;"/>' +
    '<B text="existing">body</B><C text="comment"><!--keep--></C></Root>'
  await complete(f, xml)
  const root = f.tree().hierarchy.documentElement
  assert.deepEqual(['x', 'y', 'width', 'height'].map(name => root.getAttribute(name)), ['-3', '2', '7', '-3'])
  assert.equal(root.childNodes.length, 3)
  const [a, b, c] = Array.from(root.childNodes)
  assert.equal(a.getAttribute('x'), 'old')
  assert.equal(a.hasAttribute('width'), false)
  assert.equal(a.firstChild.nodeValue, '&')
  assert.equal(b.textContent, 'body')
  assert.equal(c.childNodes.length, 1)
  assert.equal(c.firstChild.nodeType, 8)
  await f.click('copy')
  await f.click('save')
  assert.deepEqual(f.copied, [xml])
  assert.deepEqual(f.downloaded, [[xml, 'window_hierarchy.xml', 'text/xml']])
})

test('same-key unavailability retires the old XML capture and both export actions', async t => {
  const f = await fixture(t)
  const ready = { key: 'a', name: 'Tools phone', platform: 'harmony', state: 'ready' }
  await complete(f)
  await f.click('refresh')
  await f.settle(f.captures.at(-1), 'AA==')
  await f.decode()
  const staleXml = f.dumps[1]
  assert.ok(staleXml)
  const button = text => [...f.host.querySelectorAll('button')].find(b => b.textContent === text)
  await act(async () => {
    runInAction(() => { f.store.toolDevice = { ...ready, state: 'unavailable' } })
    button('copy').click()
    button('save').click()
  })
  assert.deepEqual(f.downloaded, [])
  assert.deepEqual(f.copied, [])
  for (const label of ['copy', 'save', 'refresh']) assert.equal(button(label).disabled, true)
  assert.equal(f.image().url, '')
  assert.equal(f.tree().hierarchy, undefined)
  await act(async () => runInAction(() => { f.store.toolDevice = ready }))
  assert.equal(f.captures.length, 4)
  const currentXml = '<Current/>'
  await complete(f, currentXml)
  await f.settle(staleXml, '<Obsolete/>')
  await f.click('copy')
  await f.click('save')
  assert.deepEqual(f.copied, [currentXml])
  assert.deepEqual(f.downloaded, [[currentXml, 'window_hierarchy.xml', 'text/xml']])
})

test('Layout identifies its physical tools device when Overview has a different choice', async t => {
  const f = await fixture(t)
  assert.equal(f.host.querySelector('[data-layout-target]'), null)
  await act(async () => runInAction(() => {
    f.store.overviewTarget = { key: 'other', name: 'Overview phone', platform: 'harmony', state: 'ready' }
  }))
  const label = f.host.querySelector('[data-layout-target]')
  assert.ok(label)
  assert.match(label.textContent, /Tools phone \(a\)/)
  assert.equal(f.captures.length, 1, 'Overview selection alone must not restart the Layout capture')
  await complete(f)
  await f.click('save')
  assert.equal(f.downloaded.length, 1)
  assert.deepEqual([f.captures[0].key, f.dumps[0].key], ['a', 'a'])
  assert.equal(f.store.overviewTarget.key, 'other')
  assert.equal(f.store.toolDevice.key, 'a')
})

test('a denied native XML copy cannot fall back after the Layout target retires', async t => {
  const f = await fixture(t)
  await complete(f, '<Prior/>')
  const nativeCopy = deferred()
  const priorClipboard = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText(text) {
      assert.equal(text, '<Prior/>')
      return nativeCopy.promise
    } },
  })
  t.after(() => {
    if (priorClipboard) Object.defineProperty(window.navigator, 'clipboard', priorClipboard)
    else delete window.navigator.clipboard
  })
  await f.click('copy')
  const ready = { ...f.store.toolDevice }
  await act(async () => runInAction(() => { f.store.toolDevice = { ...ready, state: 'unavailable' } }))
  await act(async () => runInAction(() => { f.store.toolDevice = ready }))
  await complete(f, '<Current/>')
  await f.settle(nativeCopy, new Error('clipboard unavailable'), true)
  assert.deepEqual(f.copied, [])
  assert.equal(f.tree().hierarchy.documentElement.tagName, 'Current')
})
