const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const locales = ['en-US', 'zh-CN']

for (const locale of locales) {
  test(`iOS capture switches device, highlights screen-point bounds and saves the displayed PNG (${locale})`, async () => {
    const calls = [], cancelled = [], files = []
    const dictionary = require(`../src/common/langs/${locale}.json`)
    const t = (key, params = {}) => dictionary[key]?.replace(/{{(\w+)}}/g, (_, k) => params[k]) || key
    const main = {
      iosWdaSnapshot(key, panel, id) { return new Promise(resolve => calls.push({ key, panel, id, resolve })) },
      cancelIosWdaSnapshot: async id => { cancelled.push(id) },
      saveIosWdaScreenshot: async png => { files.push(png); return true },
    }
    const View = load('src/renderer/main/components/ios/IosWdaTools.tsx', {
      '../../../components/ScreenshotEditor': ({ source }) => React.createElement('span', { 'data-editor': source }),
      'common/util': { t }, '../common/loading': { PanelLoading: () => null },
    }, { main, crypto: { randomUUID } }).default
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host)
    const render = (deviceKey, panel) => act(() => root.render(React.createElement(View, { deviceKey, panel })))
    const snapshot = { png: 'aGVsbG8=', width: 800, height: 1200, screenWidth: 400, screenHeight: 600 }
    try {
      await render('ios:A', 'layout')
      await render('ios:B', 'layout')
      assert.deepEqual(cancelled, [calls[0].id])
      await act(() => calls[0].resolve({ ...snapshot, elements: [{ name: 'Old phone', type: 'Application', depth: 0 }] }))
      assert.ok(!host.textContent.includes('Old phone'))
      const rect = { x: 12, y: 40, width: 100, height: 32 }
      await act(() => calls[1].resolve({ ...snapshot, elements: [
        { type: 'Application', depth: 0, rect: { x: 0, y: 0, width: 400, height: 600 } },
        { name: 'Continue', type: 'Button', depth: 1, rect },
      ] }))
      await act(() => host.querySelectorAll('button[aria-pressed]')[1].click())
      assert.equal(host.querySelector('svg').getAttribute('viewBox'), '0 0 400 600')
      assert.equal(host.querySelector('rect').getAttribute('width'), '100')
      assert.ok(host.textContent.includes(t('iosLayoutBounds', rect)))
      await act(() => host.querySelector('[data-layout-inspect]').click())
      assert.ok(host.textContent.includes(t('inspectEmpty')))
      await act(() => host.querySelector('[data-inspect-access]').click())
      assert.ok(host.querySelector('[data-inspect-kind="small"]'))
      assert.ok(host.querySelector('[data-inspect-basis="points"]'))
      assert.ok(host.textContent.includes('44 × 44 pt'))
      assert.ok(host.textContent.includes('100.00 × 32.00 pt'))
      assert.equal(host.querySelector('[data-inspect-density]'), null)
      await render('ios:B', 'screenshot')
      await act(() => calls[2].resolve(snapshot))
      const button = Array.from(host.querySelectorAll('button')).find(el => el.textContent === t('save'))
      await act(() => button.click())
      assert.deepEqual(files, [snapshot.png])
      await act(() => host.querySelector('[data-action="annotate"]').click())
      assert.equal(host.querySelector('[data-editor]').getAttribute('data-editor'), 'data:image/png;base64,' + snapshot.png)
      await render('ios:A', 'screenshot')
      assert.equal(host.querySelector('[data-editor]'), null)
    } finally {
      await act(() => root.unmount())
      host.remove()
    }
  })
}

test('iOS layout drops the pinned language when the same key has a new connection', async () => {
  const frames = []
  const View = load('src/renderer/main/components/ios/IosWdaTools.tsx', {
    'common/util': { t: key => key }, '../common/loading': { PanelLoading: () => null },
  }, { main: {
    iosWdaSnapshot: async (_key, _panel, _id, generation) => {
      frames.push(generation)
      return { png: 'aGVsbG8=', width: 800, height: 1200, screenWidth: 400, screenHeight: 600, elements: [
        { type: 'Application', depth: 0, rect: { x: 0, y: 0, width: 400, height: 600 } },
        { label: 'Continue', type: 'Button', depth: 1, rect: { x: 10, y: 20, width: 100, height: 48 } },
      ] }
    },
  }, crypto: { randomUUID } }).default
  const host = document.body.appendChild(document.createElement('div')), root = createRoot(host)
  const click = attr => act(async () => host.querySelector('[' + attr + ']').click())
  try {
    for (const generation of [2, 3]) {
      await act(async () => root.render(React.createElement(View, { deviceKey: 'ios:A', panel: 'layout', generation })))
      await click('data-layout-inspect')
      await click('data-inspect-localization')
      await click('data-local-pin="en"')
      assert.ok(host.querySelector('[data-local-clear]'))
      assert.equal(host.querySelector('[data-local-confirm]'), null)
    }
    assert.deepEqual(frames, [2, 3])
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

test('iOS uses screen points and preserves each row for the local inspection overlay', () => {
  const { iosInspection } = load('src/renderer/main/lib/iosInspection.ts')
  const { inspectLayout } = load('src/renderer/main/lib/layoutInspection.ts')
  const snapshot = {
    width: 1200, height: 1800, screenWidth: 400, screenHeight: 600, png: 'test',
    elements: [
      { type: 'Application', depth: 0, rect: { x: 0, y: 0, width: 400, height: 600 } },
      { type: 'StaticText', depth: 1, label: 'Heading…', rect: { x: 10.5, y: 40, width: 58, height: 30 } },
      { type: 'SecureTextField', depth: 1, label: 'Private…', rect: { x: 10, y: 120, width: 100, height: 30 } },
    ],
  }
  const { doc, image, rows } = iosInspection({ ...snapshot, rotation: 180 })
  assert.equal(doc.documentElement.getAttribute('rotation'), '180')
  const report = inspectLayout(doc, image)
  assert.equal(report.findings.length, 1)
  assert.equal(report.findings[0].box[0], 10.5)
  assert.equal(rows.get(report.findings[0].element), 1)
  assert.ok(!doc.toString().includes('Private'))
  assert.equal(iosInspection({ ...snapshot, width: 1800 }), undefined)
  assert.equal(iosInspection({ ...snapshot, elements: [{ ...snapshot.elements[0], depth: 2 }] }), undefined)
})

test('empty XCTest labels stay distinguishable from missing semantics after both conversions', () => {
  const { parseIosLayout } = load('src/main/lib/devices/ios-layout.ts')
  const { iosInspection } = load('src/renderer/main/lib/iosInspection.ts')
  const { inspectAccessibility } = load('src/renderer/main/lib/layoutAccessibility.ts')
  const elements = parseIosLayout({
    type: 'Application', rect: { x: 0, y: 0, width: 390, height: 844 },
    children: ['', undefined, 'Save'].map((label, i) => ({
      type: 'Button', label, name: 'id-' + i, rect: { x: 80 * i, y: 20, width: 48, height: 48 },
    })),
  })
  const { doc, image } = iosInspection({ elements, width: 1170, height: 2532, screenWidth: 390, screenHeight: 844 })
  const report = inspectAccessibility(doc, image, 'ios')
  assert.deepEqual(Array.from(report.findings, finding => finding.kind), ['missingName', 'unknownName'])
})

test('a stale landscape XCTest root cannot be paired with an unchanged portrait PNG', () => {
  const { iosInspection } = load('src/renderer/main/lib/iosInspection.ts')
  const { parseIosLayout } = load('src/main/lib/devices/ios-layout.ts')
  const snapshot = { width: 1170, height: 2532, screenWidth: 390, screenHeight: 844, png: 'test' }
  const convert = rect => iosInspection({ ...snapshot, elements: parseIosLayout({
    type: 'XCUIElementTypeApplication', rect,
    children: [300, 370].map(x => ({ type: 'Button', rect: { x, y: 180, width: 120, height: 36 } })),
  }) })
  assert.ok(!convert({ x: 0, y: 0, width: 844, height: 390 }))
  assert.ok(!convert(undefined))
  assert.ok(convert({ x: 0, y: 0, width: 390, height: 844 }))
})
