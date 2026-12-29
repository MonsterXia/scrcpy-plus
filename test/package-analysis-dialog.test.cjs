// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')

test('analysis traps drops, ignores late success after cancel and aborts on unmount', async t => {
  const root = setup()(document.body.appendChild(document.createElement('div')))
  const jobs = [], cancelled = []
  const main = {
    analyzePackage(id) {
      const job = { id, ...Promise.withResolvers() }
      jobs.push(job)
      return job.promise
    },
    async cancelPackageAnalysis(id) { cancelled.push(id) },
  }
  const Dialog = load('src/renderer/main/components/packages/PackageAnalysis.tsx',
    { 'common/util': { t: key => key } }, { main, crypto, getComputedStyle }).default
  const get = selector => document.querySelector(selector)
  await React.act(async () => root.render(React.createElement(Dialog, { close() {} })))
  const installer = event => assert.ok(event.defaultPrevented)
  document.addEventListener('drop', installer)
  t.after(() => document.removeEventListener('drop', installer))
  const drop = async target => React.act(async () => {
    const event = new window.Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { files: [new window.File(['sample'], 'fixture.apk')] } })
    target.dispatchEvent(event)
    assert.equal(event.defaultPrevented, true)
  })
  await drop(document.body)
  assert.equal(jobs.length, 0)
  await drop(get('[data-package="drop"]'))
  await React.act(async () => get('[data-action="package-cancel"]').click())
  await React.act(async () => jobs[0].resolve({ report: {} }))
  assert.ok(get('[data-package="cancelled"]'))
  assert.equal(get('[data-package="report"]'), null)
  assert.equal(document.activeElement, get('[data-action="package-pick"]'))
  await drop(get('[data-package="drop"]'))
  await React.act(async () => root.unmount())
  assert.deepEqual(cancelled, jobs.map(job => job.id))
  assert.equal(cancelled.length, 2)
  assert.notEqual(cancelled[0], cancelled[1])
  jobs[1].resolve({ report: {} })
})
