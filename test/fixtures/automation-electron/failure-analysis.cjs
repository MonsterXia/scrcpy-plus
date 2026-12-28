// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function analysis({ page, app, act, capture, audit }, withLogs) {
  const commands = (await audit()).commands
  const client = params => app.evaluate((_, input) => globalThis.simulatedAnalysis(input), params)
  const action = name => page.locator('[data-action="flow-analysis-' + name + '"]')
  const name = withLogs ? 'zh' : 'en'
  const step = withLogs ? 1 : 4
  const code = (await client({ command: 'pair' })).code
  const failure = page.locator('[data-result="fail"]')
  const open = failure.locator('[data-action="flow-issue"]')
  if (!await open.isVisible()) await act(failure.locator('summary'))
  await act(open)
  const draft = page.locator('[data-flow="issue"]')
  if (withLogs) {
    const logs = draft.locator('[data-flow="issue-logs"]')
    await act(logs.getByRole('checkbox'), 'check')
    await logs.locator('textarea').waitFor()
  }
  await act(page.locator('[data-action="flow-analysis"]'))
  await act(action('code'), 'fill', code)
  assert.ok(await action('preview').isDisabled())
  const chosen = page.locator('[data-action="flow-analysis-step"][data-index="' + step + '"]')
  await act(chosen, 'check')
  assert.equal(await action('logs').isChecked(), false)
  if (withLogs) {
    await act(action('logs'), 'check')
    assert.ok(await action('preview').isDisabled())
    await act(action('line').first(), 'check')
    await act(action('line').nth(2), 'check')
  }
  await act(action('preview'))
  const preview = page.locator('[data-flow="analysis-preview"]')
  const evidence = JSON.parse(await preview.innerText())
  assert.deepEqual(evidence.map(row => row.id), withLogs ? ['step:1', 'log:1', 'log:2'] : ['step:4'])
  assert.equal(evidence[0].ok, false)
  assert.doesNotMatch(JSON.stringify(evidence), /Unselected|owner|private|@|fixture|demo-binding|android:|ios:|0123456789/)
  if (withLogs) {
    assert.match(evidence[1].text, /No matching view/)
    assert.match(evidence[2].text, /tap PAY/)
  }
  assert.ok(await action('share').isDisabled())
  await assert.rejects(client({ command: 'read' }))
  await capture('analysis-preview-' + name)
  await act(action('trust'), 'check')
  await act(action('share'))
  await action('result').waitFor()
  const { analysisId, evidence: sent } = await client({ command: 'read' })
  assert.deepEqual(sent, evidence)
  await assert.rejects(client({ command: 'read' }))
  const data = withLogs ? {
    facts: [{ text: '未找到点击目标', source: 'step:1' }],
    hypotheses: [{ text: '目标可能尚未显示', source: 'log:1' }],
    suggestions: [{ text: '请人工核对控件名称与页面状态', source: 'step:1' }],
    insufficient: '',
  } : {
    facts: [{ text: 'The text assertion failed.', source: 'step:4' }],
    hypotheses: [], suggestions: [], insufficient: 'No log excerpt was shared.',
  }
  await client({ command: 'submit', analysisId, analysis: JSON.stringify(data) })
  await act(action('result'))
  const result = page.locator('[data-flow="analysis-result"]')
  const text = await result.innerText()
  assert.ok(text.includes(data.facts[0].text))
  assert.ok(text.includes(withLogs ? 'No matching view' : data.insufficient))
  assert.equal(await result.locator('[data-source]').count(), withLogs ? 3 : 1)
  await capture('analysis-result-' + name)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.matches('[data-action="flow-analysis"]'))
  await page.keyboard.press('Escape')
  await draft.waitFor({ state: 'detached' })
  assert.deepEqual((await audit()).commands, commands)
}
