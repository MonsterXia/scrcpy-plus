// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

test('an old clipboard rejection cannot copy a removed selection or update a dismissed preview', async t => {
  const { setup, load: renderer, React } = require('./helpers/workspace-renderer.cjs')
  const root = setup()(document.body.appendChild(document.createElement('div')))
  t.after(() => window.close())
  const Templates = renderer('src/renderer/components/IssueTemplates.tsx', {
    'common/util': { t: key => key },
  }).default
  const writes = []
  const fallback = []
  Object.defineProperty(window.navigator, 'clipboard', { value: {
    writeText(text) {
      const operation = Promise.withResolvers()
      writes.push({ text, ...operation })
      return operation.promise
    },
  } })
  document.execCommand = command => { fallback.push(command); return false }
  const render = hasLogs => React.act(async () => {
    root.render(React.createElement(Templates, { source: hasLogs === undefined ? undefined : { steps: 'test', hasLogs } }))
  })
  await render(true)
  await React.act(async () => {
    const details = document.querySelector('details')
    details.open = true
    details.dispatchEvent(new window.Event('toggle'))
  })
  const copy = () => React.act(async () => document.querySelector('[data-copy-issue]').click())
  await copy()
  assert.match(writes[0].text, /issueLogs/)
  await render(false)
  await React.act(async () => writes[0].reject(Error('late')))
  assert.equal(document.querySelector('[role=alert]'), null)
  assert.deepEqual(fallback, [])
  await copy()
  assert.doesNotMatch(writes[1].text, /issueLogs/)
  await React.act(async () => writes[1].reject(Error('unavailable')))
  assert.equal(document.querySelector('[role=alert]').textContent, 'issueCopyFailed')
  await copy()
  await render(undefined)
  assert.equal(document.querySelector('details'), null)
  await React.act(async () => writes[2].reject(Error('editing')))
  assert.deepEqual(fallback, ['copy'])
  await render(false)
  await copy()
  await React.act(async () => root.unmount())
  await React.act(async () => writes[3].reject(Error('dismissed')))
  assert.deepEqual(fallback, ['copy'])
})

for (const locale of ['en-US', 'zh-CN']) {
  const labels = require('../src/common/langs/' + locale + '.json')
  const { issueTemplate } = load('src/renderer/components/issueTemplate.ts', {
    'common/util': { t: key => labels[key] },
  })
  const formats = [
    ['github', '## ' + labels.issueSummary],
    ['jira', 'h2. ' + labels.issueSummary],
    ['zentao', '[' + labels.issueSummary + ']'],
  ]
  const draft = Object.freeze({
    title: 'A & B <sample>',
    steps: '1. 启动\n   - item\n2. Type ' + '```' + '\n{noformat}\n# heading',
    expected: 'one\n\ntwo',
    actual: '  first\n  #second\nstatus==ready && token===null\nx => x < 3',
    environment: Object.freeze(['Example OS · 1']),
    hasLogs: true,
    editedImage: true,
    screenshot: 'data:image/png;base64,ORIGINAL',
    logs: { text: 'unreviewed log' },
    variables: { password: 'variable-value' },
    device: 'device-serial',
  })

  test(locale + ' templates preserve literal fields and list only selected attachments', () => {
    const original = issueTemplate('github', draft)
    for (const [format, heading] of formats) {
      const text = issueTemplate(format, draft)
      assert.ok(text.startsWith(heading + '\n'))
      for (const expected of [draft.title, draft.steps, draft.expected, draft.actual, draft.environment[0],
        labels.reportSteps, labels.issueExpected, labels.issueActual, labels.issueAttachments,
        labels.issueLogs, labels.issueImage]) assert.ok(text.includes(expected), expected)
      assert.doesNotMatch(text, /data:image|ORIGINAL|unreviewed log|variable-value|device-serial/)
      if (format === 'github') assert.ok(text.includes('````\n' + draft.steps + '\n````'))
    }
    assert.equal(issueTemplate('github', draft), original)
  })

  test(locale + ' missing fields stay visible and no unselected metadata or attachments appear', () => {
    for (const [format] of formats) {
      const empty = issueTemplate(format, { steps: ' ', title: '', expected: '\n', actual: '' })
      assert.equal(empty.split(labels.issueMissing).length - 1, 4)
      assert.ok(empty.includes(labels.issueNoAttachments))
      for (const label of [labels.issueContext, labels.issueImage, labels.issueLogs]) assert.ok(!empty.includes(label))
    }
  })

  test(locale + ' lists only a confirmed rewind by name, never its source bytes', () => {
    for (const [format] of formats) {
      for (const hasRewind of [false, true]) {
        const text = issueTemplate(format, { title: 'Report', steps: 'Replay', expected: 'OK',
          hasRewind, actual: 'data:video/webm;base64,ORIGINAL', rewind: { token: 'private-session' } })
        assert.equal(text.includes(labels.issueRewind), hasRewind)
        assert.equal(text.includes(labels.issueNoAttachments), !hasRewind)
        assert.doesNotMatch(text, /data:video|ORIGINAL|private-session/)
      }
    }
  })

  test(locale + ' reviewed failure context stays separate from raw arguments, paths and images', () => {
    for (const [format] of formats) {
      const text = issueTemplate(format, {
        ...draft, editedImage: false, hasLogs: false, environment: [],
        failure: 'Run 7\nASSERTION_FAILED · step 2',
        steps: '1. open C:\\Users\\Example Person\\private.txt\n2. /home/demo/profile\n3. \\\\server\\share\\private',
        expected: 'SCREEN_NAME=private-value\nfile:///Users/demo/file.png\n~/Downloads/user\nx=private\ninput1 = private',
        actual: 'token: hidden\n/Users/demo/project\n  - keep this',
      })
      assert.ok(text.includes('Run 7\nASSERTION_FAILED · step 2'))
      assert.ok(text.includes('  - keep this'))
      assert.ok(text.includes(labels.issueRedacted))
      assert.doesNotMatch(text, /Example Person|private|server|demo|Downloads|hidden|Example OS|variable-value|ORIGINAL/)
    }
  })
}
