const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load, setup, React } = require('./helpers/workspace-renderer.cjs')

test('window resize delivers the latest callback once and releases it on unmount', async () => {
  const createRoot = setup()
  const { useWindowResize } = load('src/share/renderer/lib/hooks.ts')
  const calls = []
  function View({ name }) {
    useWindowResize(() => calls.push(name))
    return null
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  function render(name) {
    return React.act(async () => root.render(
      React.createElement(React.StrictMode, null, React.createElement(View, { name })),
    ))
  }
  try {
    await render('initial')
    window.dispatchEvent(new window.Event('resize'))
    await render('updated')
    window.dispatchEvent(new window.Event('resize'))
  } finally {
    await React.act(async () => root.unmount())
  }
  window.dispatchEvent(new window.Event('resize'))
  assert.deepEqual(calls, ['initial', 'updated'])
})
