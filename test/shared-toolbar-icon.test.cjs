// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')

const createRoot = setup()
const ToolbarIcon = load('src/share/renderer/components/ToolbarIcon.tsx').default
const { act, createElement } = React

test('mirror toolbar icon updates native attributes and dispatches only enabled clicks', async t => {
  const form = document.body.appendChild(document.createElement('form'))
  let submits = 0
  form.addEventListener('submit', event => {
    event.preventDefault()
    submits++
  })
  const root = createRoot(form)
  t.after(async () => {
    await act(async () => root.unmount())
    form.remove()
  })

  const clicks = []
  const render = (props = {}) => act(async () => root.render(createElement(ToolbarIcon, {
    icon: 'pin', title: 'Always on top', onClick: event => clicks.push(event.currentTarget),
    ...props,
  })))
  await render()
  const wrapper = form.firstElementChild
  const button = wrapper.firstElementChild
  assert.ok(wrapper.matches('.luna-toolbar-item.luna-toolbar-item-button'))
  assert.ok(button.matches('button[type="button"]:enabled'))
  assert.equal(button.title, 'Always on top')
  assert.equal(button.getAttribute('aria-label'), button.title)
  assert.equal(button.hasAttribute('aria-pressed'), false)
  assert.ok(button.querySelector(':scope > .icon.toolbar-icon[aria-hidden="true"] > .icon-pin'))
  button.focus()
  assert.equal(document.activeElement, button)
  button.click()
  assert.deepEqual(clicks, [button])
  assert.equal(submits, 0)

  await render({ title: '置顶', className: 'wide selected', pressed: false, state: 'hover' })
  assert.equal(wrapper.firstElementChild, button)
  assert.equal(document.activeElement, button)
  assert.ok(wrapper.matches('.wide.selected'))
  assert.equal(button.title, '置顶')
  assert.equal(button.getAttribute('aria-label'), '置顶')
  assert.equal(button.getAttribute('aria-pressed'), 'false')
  assert.ok(button.matches('.luna-toolbar-hover'))

  await render({ icon: 'circle', pressed: true, state: 'active', disabled: true })
  assert.equal(button.getAttribute('aria-pressed'), 'true')
  assert.ok(button.querySelector('.icon-circle'))
  assert.equal(button.querySelector('.icon-pin'), null)
  assert.ok(button.matches(':disabled.luna-toolbar-active'))
  assert.equal(button.matches('.luna-toolbar-hover'), false)
  assert.ok(wrapper.matches('.luna-toolbar-disabled'))
  assert.equal(wrapper.matches('.wide'), false)
  button.click()
  assert.deepEqual(clicks, [button])

  await render({ state: '' })
  assert.equal(button.matches(':disabled,.luna-toolbar-active,.luna-toolbar-hover'), false)
  assert.equal(wrapper.matches('.luna-toolbar-disabled'), false)
  button.click()
  assert.deepEqual(clicks, [button, button])
})
