// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const { harmonyApplications } = require('../script/lib/application-probe-contract.cjs')

function page(main) {
  return {
    evaluate(fn, arg) {
      return vm.runInNewContext('(' + fn.toString() + ')(arg)', { main, arg })
    },
  }
}

test('application probes use one pinned Harmony connection for lists, metadata and sample cleanup', async () => {
  const target = { key: 'demo', state: 'ready', platform: 'harmony', connectionGeneration: 7 }
  const scope = { platform: 'harmony', connectionGeneration: 7 }
  const names = ['app.demo']
  const calls = []
  const main = {
    getDevices: async () => ({ targets: [target, { key: 'android:a', platform: 'android' }] }),
    getBundles: async (...args) => {
      calls.push(structuredClone(args))
      return { names, scope: { ...scope, connectionGeneration: target.connectionGeneration } }
    },
    getBundleInfos: async (...args) => {
      calls.push(structuredClone(args))
      return []
    },
    uninstallBundle: async (...args) => { calls.push(structuredClone(args)) },
  }
  const catalog = await harmonyApplications(page(main), 'demo')
  assert.deepEqual(await catalog.list(true), names)
  await catalog.info(names)
  await catalog.uninstallSample(names[0])
  assert.deepEqual(calls, [['demo', true, scope], ['demo', names, scope], ['demo', names[0], scope]])
  target.connectionGeneration++
  await assert.rejects(catalog.list(true), /changed connection/)
  assert.deepEqual(calls.at(-1), ['demo', true, scope])
  await assert.rejects(harmonyApplications(page(main), 'other'), /exactly one/)
  target.connectionGeneration = undefined
  await assert.rejects(harmonyApplications(page(main)), /unavailable/)
})

test('application probes support the historical preload that only lists Harmony targets', async () => {
  const calls = []
  const names = ['app.demo']
  const catalog = await harmonyApplications(page({
    getTargets: async () => [{ key: 'demo' }],
    getBundles: async (...args) => {
      calls.push(structuredClone(args))
      return names
    },
    getBundleInfos: async (...args) => { calls.push(structuredClone(args)) },
    uninstallBundle: async (...args) => { calls.push(structuredClone(args)) },
  }))
  assert.deepEqual(await catalog.list(false), names)
  await catalog.info(names)
  await catalog.uninstallSample(names[0])
  assert.deepEqual(calls, [['demo', false], ['demo', names], ['demo', names[0]]])
})
