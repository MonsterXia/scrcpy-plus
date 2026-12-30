// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { parseEnvironment, resolveEnvironment } = load('src/common/automation/projectEnvironment.ts')
const { projectEnvironments } = load('src/main/automation/projectEnvironments.ts')
const { workflowRequirements } = load('src/common/automation/workflowProject.ts')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { workflowLibrary } = load('src/main/automation/workflowLibrary.ts')

const check = { android: 'com.demo.base', ios: 'demo.base', harmony: 'demo.base' }
const resourceId = 'com.demo.base:id/go'
const script = {
  version: 1,
  project: {
    apps: { check },
    controls: { go: { android: { resourceId }, ios: { label: 'Go' } } },
  },
  steps: [
    { action: 'open_app', app: 'check' },
    { action: 'assert_app', app: 'check' },
    { action: 'tap', resourceId, platform: 'android' },
    { action: 'tap', control: 'go', platform: 'android' },
  ],
}
const dev = { id: randomUUID(), name: 'Development', apps: { check: { android: 'com.demo.dev', harmony: 'demo.dev' } } }
const stage = { id: randomUUID(), name: '预发布', apps: { check: { android: 'com.demo.stage', ios: 'demo.stage' } } }

test('a confirmed mapping replaces whole platforms and both Android selectors, preserving the source', () => {
  const original = structuredClone(script)
  for (const profile of [dev, stage, dev]) {
    const effective = resolveEnvironment(script, profile)
    assert.deepEqual(parseWorkflow(effective), effective)
    assert.deepEqual(effective.project.apps, profile.apps)
    assert.equal(effective.project.controls.go.android.resourceId, profile.apps.check.android + ':id/go')
    assert.equal(effective.steps[2].resourceId, effective.project.controls.go.android.resourceId)
    assert.deepEqual(effective.project.controls.go.ios, { label: 'Go' })
    assert.deepEqual(workflowRequirements(effective, 'a', 'android'), [])
    assert.deepEqual(workflowRequirements(effective, 'i', 'ios'), profile === stage
      ? [] : [{ device: 'i', key: 'check', reason: 'missing-app' }])
    assert.deepEqual(script, original)
  }
})

test('missing or ambiguous ownership and display-name launch never fall back to the original', () => {
  const clone = structuredClone(script)
  clone.project.apps.other = check
  assert.throws(() => resolveEnvironment(clone, { ...dev, apps: { ...dev.apps, other: check } }))
  for (const step of [
    { action: 'open_app', name: 'Demo' }, { action: 'assert_app', name: 'Demo' },
    { action: 'tap', resourceId: 'com.demo.base2:id/go' },
  ]) assert.throws(() => resolveEnvironment({ ...script, steps: [step] }, dev))
  for (const apps of [{ other: check }, { check: { ios: 'demo.only' } }])
    assert.throws(() => resolveEnvironment(script, { ...dev, apps }))
})

test('the local profile store checks revisions and names and never changes the portable library', () => {
  const store = new Map()
  const original = workflowLibrary(store, { command: 'save', name: 'demo', script })
  const save = (environment, previous) => projectEnvironments(store, { command: 'environment-save', environment, previous })
  save(dev)
  save(stage)
  assert.throws(() => save({ ...stage, name: dev.name }, stage), { code: 'BUSY' })
  const rename = { ...stage, name: 'Staging' }
  save(rename, stage)
  assert.throws(() => save(stage, stage), { code: 'BUSY' })
  assert.deepEqual(projectEnvironments(store, { command: 'environment-list' }).environments, [dev, rename])
  assert.deepEqual(workflowLibrary(store, { command: 'list' }), original)
  assert.throws(() => parseWorkflow({ ...script, environment: dev }))
  for (const extra of [{ id: 'path' }, { name: ' ' }, { path: 'private.apk' }, { variables: {} },
    { apps: { check: { android: 'a/b' } } }, { apps: {} }])
    assert.throws(() => parseEnvironment({ ...dev, ...extra }))
})
