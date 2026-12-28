// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function review({ page, app, act, button, audit, capture, copy }, missing = false) {
  const client = params => app.evaluate((_, input) => globalThis.simulatedReview(input), params)
  const commands = (await audit()).commands
  const dialog = page.getByRole('dialog')
  const open = button('review')
  const action = name => dialog.locator('[data-action="review-' + name + '"]')
  const row = index => dialog.locator('[data-review-row="' + index + '"]')
  const next = action('next')
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement?.matches('[data-action="flow-review"]'))
  }
  await act(open)
  await row(0).waitFor()
  if (missing) {
    assert.equal(await row(1).isDisabled(), true)
    assert.equal(await next.isDisabled(), true)
    await capture('review-missing-zh')
    await close()
    return
  }
  const { code } = await client({ command: 'pair' })
  await act(row(0), 'check')
  const checks = ['Primary button color', 'Secondary button']
  await act(dialog.locator('[data-review-checks]'), 'fill', checks.join('\n'))
  await act(dialog.locator('[data-review-code]'), 'fill', code)
  assert.ok(await next.isDisabled())
  await act(row(1), 'check')
  await act(next)
  await dialog.locator('canvas').waitFor()
  const field = key => dialog.locator('[data-mask-field="' + key + '"]')
  await act(field('width'), 'fill', '1080')
  assert.ok(await next.isDisabled())
  await act(field('height'), 'fill', '300')
  await act(action('mask-add'))
  await dialog.locator('canvas').scrollIntoViewIfNeeded()
  await capture('review-mask-en')
  await act(next)
  await dialog.locator('canvas').waitFor()
  await act(next)
  const confirm = dialog.locator('[data-review-confirm]')
  await confirm.nth(1).waitFor()
  await act(confirm.first(), 'check')
  assert.ok(await action('share').isDisabled())
  await assert.rejects(client({ command: 'read', frame: 1 }))
  await act(confirm.nth(1), 'check')
  await capture('review-preview-en')
  await act(action('share'))
  await action('result').waitFor()
  const first = await client({ command: 'read', frame: 1 })
  const second = await client({ command: 'read', frame: 2 })
  assert.deepEqual(first.checks, checks)
  assert.equal(first.reviewId, second.reviewId)
  assert.equal(first.topLeft, 0x000000ff)
  assert.equal(second.topLeft, 0xffffffff)
  assert.deepEqual([first.frame.platform, second.frame.platform], ['android', 'ios'])
  const findings = [1, 2].flatMap(check => [1, 2].map(frame => ({
    frame, check, verdict: frame === 1 ? 'match' : 'uncertain',
    location: check === 1 ? 'Lower middle' : 'Below the primary button',
    evidence: check === 1 ? 'Blue button' : 'Gray button', doubt: frame === 2 ? 'Check platform style' : '',
  })))
  await client({ command: 'submit', reviewId: first.reviewId, findings: JSON.stringify(findings) })
  await act(action('result'))
  const target = dialog.locator('[data-finding="1"]')
  await act(target.locator('select'), 'selectOption', 'expected')
  await act(target.locator('textarea'), 'fill', 'Approved iOS style')
  await target.scrollIntoViewIfNeeded()
  await capture('review-human-en')
  await close()
  await act(open)
  const text = await copy(action('copy'))
  assert.doesNotMatch(text, /png|demo-binding|ios:|android:|nonce|reviewId/)
  assert.equal(JSON.parse(text).length, 4)
  assert.deepEqual(JSON.parse(text)[1], {
    check: checks[0], platform: 'ios', ai: findings[1], human: { verdict: 'expected', note: 'Approved iOS style' },
  })
  await close()
  assert.deepEqual((await audit()).commands, commands)
}
