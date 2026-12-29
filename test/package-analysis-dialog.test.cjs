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

test('a failed or cancelled second selection retains the original report and never reuses an earlier comparison', async t => {
  const root = setup()(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const jobs = []
  const main = {
    analyzePackage() {
      const job = Promise.withResolvers()
      jobs.push(job)
      return job.promise
    },
    async cancelPackageAnalysis() {},
  }
  const Dialog = load('src/renderer/main/components/packages/PackageAnalysis.tsx',
    { 'common/util': { t: key => key } }, { main, crypto, getComputedStyle })
  const find = key => document.querySelector('[data-package="' + key + '"]')
  const choose = selector => React.act(async () => {
    const input = find(selector)
    Object.defineProperty(input, 'files', { value: [new window.File(['sample'], 'fixture.apk')], configurable: true })
    input.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  const finish = (version, identifier = 'org.example.app') => React.act(async () => {
    jobs.at(-1).resolve({ report: { format: 'apk', metadata: { identifier, version },
      files: [], size: 1024, architectures: [] } })
  })
  await React.act(async () => root.render(React.createElement(Dialog.default, { close() {} })))
  await choose('file')
  await finish('1.0')
  await choose('file-next')
  await finish('2.0')
  assert.match(find('comparison').textContent, /2\.0/)
  await choose('file-next')
  assert.equal(find('comparison'), null)
  await finish('3.0', 'org.other')
  assert.equal(find('comparison-error').textContent, 'pkgIdentityMismatch')
  assert.match(find('report').textContent, /1\.0/)
  assert.doesNotMatch(find('report').textContent, /org.other|2\.0|3\.0/)
  await choose('file-next')
  await React.act(async () => document.querySelector('[data-action="package-cancel"]').click())
  await finish('4.0')
  assert.ok(find('cancelled'))
  assert.equal(find('comparison'), null)
  assert.equal(find('comparison-error'), null)
  assert.match(find('report').textContent, /1\.0/)
})
