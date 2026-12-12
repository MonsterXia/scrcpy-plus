const assert = require('node:assert/strict')
const { test } = require('node:test')
const { DOMParser } = require('@xmldom/xmldom')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

function clipboardWrites(t) {
  const writes = []
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { async writeText(text) { writes.push(text) } },
  })
  t.after(() => { delete window.navigator.clipboard })
  return writes
}

test('layout properties expose literal attribute values through native copy controls', async (t) => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const copied = clipboardWrites(t)
  const node = new DOMParser().parseFromString(
    '<Node text="&lt;external&gt;" enabled="true" />',
    'text/xml',
  ).documentElement
  const Detail = load('src/renderer/main/components/layout/Detail.tsx', {
    'common/util': { t: (key) => key },
  }).default
  await act(async () =>
    root.render(React.createElement(Detail, { selected: node })),
  )
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  const value = [...host.querySelectorAll('button')].find(
    (button) => button.textContent === '<external>',
  )
  assert.ok(value, 'copying a property is a keyboard reachable native button')
  await act(async () => value.click())
  assert.deepEqual(copied, ['<external>'])
  assert.equal(host.querySelector('external'), null)
})

test('layout properties preserve bounds, booleans, empty selection and independent copy targets', async (t) => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const copies = clipboardWrites(t)
  const selected = new DOMParser().parseFromString(
    '<Node class="Title" x="-2" y="1" width="20" height="30" bounds="[-2,1][18,31]" clickable="false" enabled="true" text="payload" empty="" />',
    'text/xml',
  ).documentElement
  const Detail = load('src/renderer/main/components/layout/Detail.tsx', {
    'common/util': { t: (key) => key },
  }).default
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  await act(async () => root.render(React.createElement(Detail, { selected })))
  const rows = Object.fromEntries(
    [...host.querySelectorAll('tr')].map((row) => [
      row.cells[0].textContent,
      row.cells[1],
    ]),
  )
  for (const hidden of ['width', 'height', 'bounds', 'x', 'y', 'empty'])
    assert.equal(rows[hidden], undefined)
  assert.equal(
    rows.clickable.querySelector('[role="img"]').getAttribute('aria-label'),
    'no',
  )
  assert.equal(
    rows.enabled.querySelector('[role="img"]').getAttribute('aria-label'),
    'yes',
  )
  assert.match(host.textContent, /20\s*×\s*30/)
  assert.match(host.textContent, /18\s*31/)
  await act(async () => {
    host.querySelector('button[title="copy"]').click()
    rows.text.querySelector('button').click()
  })
  assert.deepEqual(copies, ['Title', 'payload'])
  const withoutClass = new DOMParser().parseFromString(
    '<Label />',
    'text/xml',
  ).documentElement
  await act(async () =>
    root.render(React.createElement(Detail, { selected: withoutClass })),
  )
  await act(async () => host.querySelector('button[title="copy"]').click())
  assert.deepEqual(copies, ['Title', 'payload', 'Label'])
  await act(async () =>
    root.render(React.createElement(Detail, { selected: null })),
  )
  assert.equal(host.textContent, 'componentNotSelected')
})
