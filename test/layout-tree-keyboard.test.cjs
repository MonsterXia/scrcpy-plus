const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')
const { observable, runInAction } = require('mobx')
const { DOMParser } = require('@xmldom/xmldom')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
window.matchMedia = () => ({
  matches: false,
  addListener() {},
  removeListener() {},
})
global.Node = window.Node
global.ShadowRoot = window.ShadowRoot
const filename = path.resolve(
  'node_modules/luna-dom-viewer/esm/dom-viewer/react.js',
)
const moduleCode = buildSync({
  entryPoints: [filename],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
  define: { module: 'undefined' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
}).outputFiles[0].text
const widgetModule = new Module(filename)
widgetModule.paths = require.resolve.paths('react')
widgetModule._compile(moduleCode, filename)

test('layout tree exposes a keyboard entry point and retains Luna arrow selection', async (t) => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const selections = []
  const store = { theme: 'light', layout: { attribute: true } }
  const hierarchy = new DOMParser().parseFromString(
    '<Layout><Node text="hello" /></Layout>',
    'text/xml',
  )
  const Tree = load('src/renderer/main/components/layout/Tree.tsx', {
    '../../store': store,
    'common/util': { t: (key) => key },
    '../../lib/util': { copyPanelText: () => {} },
    'share/renderer/components/CopyButton': () => null,
    'luna-dom-viewer/react': widgetModule.exports,
    '../common/loading': { PannelLoading: () => null },
  }).default
  await act(async () =>
    root.render(
      React.createElement(Tree, {
        hierarchy,
        isLoading: false,
        onDomViewerCreate: (viewer) => viewer.expand(),
        selected: null,
        onSelect: (node) => selections.push(node),
      }),
    ),
  )
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  const entry = host.querySelector('[role="tree"]')
  assert.ok(entry)
  assert.equal(entry.tabIndex, 0)
  await act(async () => entry.focus())
  assert.equal(selections.at(-1), hierarchy.documentElement)
  assert.ok(host.contains(document.activeElement))
  await act(async () =>
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', {
        key: 'ArrowDown',
        keyCode: 40,
        bubbles: true,
        cancelable: true,
      }),
    ),
  )
  assert.equal(selections.at(-1), hierarchy.documentElement.firstChild)
  const focused = document.activeElement
  await act(async () =>
    root.render(
      React.createElement(Tree, {
        hierarchy,
        isLoading: false,
        onDomViewerCreate: (viewer) => viewer.expand(),
        selected: hierarchy.documentElement.firstChild,
        onSelect: (node) => selections.push(node),
      }),
    ),
  )
  assert.equal(document.activeElement, focused)
  store.layout.attribute = false
  await act(async () =>
    root.render(
      React.createElement(Tree, {
        hierarchy,
        isLoading: false,
        onDomViewerCreate: (viewer) => viewer.expand(),
        selected: hierarchy.documentElement.firstChild,
        onSelect: (node) => selections.push(node),
      }),
    ),
  )
  assert.equal(
    host.querySelectorAll('.luna-dom-viewer-selected').length,
    1,
    'selected component remains highlighted after toggling attributes',
  )
})

test('layout tree projects XML text and metadata while retaining focus and XPath copy', async (t) => {
  const host = document.body.appendChild(document.createElement('div'))
  const toggle = document.body.appendChild(document.createElement('input'))
  toggle.type = 'checkbox'
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
    toggle.remove()
  })
  const store = observable({ theme: 'light', layout: { attribute: false } })
  const copied = []
  const selections = []
  const Tree = load('src/renderer/main/components/layout/Tree.tsx', {
    '../../store': store,
    'common/util': { t: (key) => key },
    '../../lib/util': { copyPanelText: (value) => copied.push(value) },
    'luna-dom-viewer/react': widgetModule.exports,
  }).default
  const { parseLayoutXml, prepareLayoutElements } = load(
    'src/renderer/main/lib/layoutHierarchy.ts',
  )
  const hierarchy = parseLayoutXml(
    '<Layout><Label/><Label text="&lt;literal&gt;" bounds="[-2,1][18,31]" enabled="true" class="Example" empty=""/></Layout>',
  )
  prepareLayoutElements(hierarchy)
  const element = hierarchy.documentElement.lastChild
  const render = async (selected, document = hierarchy) =>
    act(async () =>
      root.render(
        React.createElement(Tree, {
          hierarchy: document,
          selected,
          onSelect: (node) => selections.push(node),
          onDomViewerCreate: (viewer) => viewer.expand(true),
        }),
      ),
    )
  const attributes = () =>
    [...host.querySelectorAll('.luna-dom-viewer-attribute-name')].map(
      (name) => name.textContent,
    )
  const copyButton = () => host.querySelector('button[aria-label="copy"]')

  await render(null)
  assert.deepEqual(attributes(), ['class'])
  assert.equal(copyButton().disabled, true)
  const text = host.querySelector('.luna-dom-viewer-text')
  assert.equal(text.textContent, '<literal>')
  assert.equal(host.querySelector('literal'), null)
  await act(async () => text.click())
  assert.equal(selections.at(-1), element)

  await render(element)
  toggle.focus()
  await act(async () =>
    runInAction(() => {
      store.layout.attribute = true
    }),
  )
  assert.equal(document.activeElement, toggle)
  assert.deepEqual(attributes(), ['bounds', 'enabled', 'class'])
  const highlighted = host.querySelectorAll('[aria-selected="true"]')
  assert.equal(highlighted.length, 1)
  assert.match(highlighted[0].textContent, /^<Label /)
  await act(async () => copyButton().click())
  assert.deepEqual(copied, ['/Layout/Label[2]'])

  const replacement = parseLayoutXml('<Layout><Replacement /></Layout>')
  await render(null, replacement)
  assert.match(host.textContent, /Replacement/)
  assert.equal(host.textContent.includes('<literal>'), false)
  assert.equal(copyButton().disabled, true)
  assert.equal(document.activeElement, toggle)
})
