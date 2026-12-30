// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

test('a draft accepted outside the project refreshes the existing library only on return', async t => {
  const cache = new Map()
  const calls = []
  const saved = []
  const script = { version: 1, steps: [{ action: 'home' }] }
  const main = { phoneWorkflow: async request => {
    calls.push(request.command)
    return { folders: [], saved: saved.slice() }
  } }
  const source = name => load('src/renderer/main/components/devices/' + name,
    { 'common/util': { t: key => key } }, { main }, cache)
  const { WorkflowLibrary } = source('WorkflowLibrary.tsx')
  const { draftSaved } = source('draftLibrary.ts')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const display = active => act(async () => root.render(React.createElement(WorkflowLibrary, { active, script })))
  await display(true)
  const field = key => host.querySelector('[data-flow="' + key + '"]')
  async function fill(key, text) {
    await act(async () => {
      const input = field(key)
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  await fill('name', 'unfinished')
  await fill('search', 'new')
  await display(false)
  saved.push({ script, name: 'new draft' })
  await act(async () => draftSaved())
  assert.equal(field('saved'), null)
  assert.deepEqual(calls, ['list'])
  await display(true)
  assert.equal(field('saved').querySelector('strong').textContent, 'new draft')
  assert.equal(field('name').value, 'unfinished')
  assert.equal(field('search').value, 'new')
  await display(false)
  await display(true)
  assert.deepEqual(calls, ['list', 'list'])
})
