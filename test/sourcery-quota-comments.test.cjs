const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const workflowPath = path.join(__dirname, '../.github/workflows/sourcery-quota-comments.yml')
const quotaBody = "Sorry @MonsterXia, you've used your own review budget of 250,000 diff characters for the last 7 days.\n\nYou can request another review in 6 days and 21 hours by commenting `@sourcery-ai review`. [Upgrade](https://app.sourcery.ai/dashboard/billing?connection=github&owner=MonsterXia&from_surface=github_bot&intent=rate_limit_hit) to get a review now."
const quotaBodyWithPlacement = quotaBody
  .replace('6 days and 21 hours', '1 day and 17 hours')
  .replace('intent=rate_limit_hit', 'intent=rate_limit_hit&placement=comment')

function fixture() {
  return {
    eventName: 'issue_comment',
    repo: { owner: 'MonsterXia', repo: 'scrcpy-harmony' },
    payload: {
      action: 'created',
      issue: { number: 31, pull_request: { url: 'https://api.github.com/repos/MonsterXia/scrcpy-harmony/pulls/31' } },
      comment: {
        id: 6342925060,
        user: { login: 'sourcery-ai[bot]', type: 'Bot' },
        body: quotaBody,
        issue_url: 'https://api.github.com/repos/MonsterXia/scrcpy-harmony/issues/31',
      },
    },
  }
}

const sizeLimitBody = 'Sorry @MonsterXia, your pull request is larger than the review limit of 150,000 diff characters'
const monthlyQuotaBody = "Sorry @MonsterXia, Sourcery didn't review this pull request. You've used all 10,000 of your reviewed lines for this month.\n\nReviews resume on 5 January 2027."
const openSourceBody = "Sorry @MonsterXia, Sourcery didn't review this pull request. You've used all 10,000 of your free open source reviewed lines for this month.\n\nIf you need more lines, [choose a plan](https://app.sourcery.ai/dashboard/billing?connection=github&owner=MonsterXia&from_surface=github_bot&intent=open_source_allowance_used&placement=comment&choose_plan=1), or wait until 1 January 2027."
const [openSourceReason, planOffer] = openSourceBody.split('\n\n')
const planLink = planOffer.match(/\[choose a plan\]\([^)]+\)/)[0]

for (const action of ['created', 'edited']) {
  test(`deletes the observed PR size-limit notice on ${action}`, async () => {
    const context = fixture()
    context.payload.action = action
    context.payload.comment.body = sizeLimitBody
    assert.deepEqual((await run(context)).map(([method]) => method), ['get', 'delete'])
  })

  test(`deletes the observed monthly line quota notice on ${action}`, async () => {
    const context = fixture()
    context.payload.action = action
    context.payload.comment.body = monthlyQuotaBody
    assert.deepEqual((await run(context)).map(([method]) => method), ['get', 'delete'])
  })

  test(`deletes the PR #375 open source allowance notice on ${action} unless edited into a review`, async () => {
    const context = fixture()
    context.payload.action = action
    context.payload.comment.body = openSourceBody
    assert.deepEqual((await run(context)).map(([method]) => method), ['get', 'delete'])
    const current = { ...context.payload.comment, body: openSourceBody + '\n\nHandle timeouts.' }
    assert.deepEqual((await run(context, { current })).map(([method]) => method), ['get'])
  })
}

test('manual cleanup applies the same full-body checks to a plan offer', async () => {
  const initial = { ...fixture().payload.comment, body: openSourceBody }
  const calls = await run(manualFixture(), { initial, current: initial })
  assert.deepEqual(calls.map(([method]) => method), ['get', 'issue', 'get', 'delete'])
  initial.body += '\n\n## Reviewer’s Guide\nCheck the fallback.'
  const kept = await run(manualFixture(), { initial, current: initial })
  assert.deepEqual(kept.map(([method]) => method), ['get', 'issue'])
})

test('manual cleanup accepts a different monthly line quota, resume date and CRLF', async () => {
  const comment = fixture().payload.comment
  comment.body = monthlyQuotaBody.replace('10,000', '25000')
    .replace('5 January 2027', '23 December 2028').replace(/\n/g, '\r\n')
  const calls = await run(manualFixture(), { initial: comment, current: comment })
  assert.deepEqual(calls.map(([method]) => method), ['get', 'issue', 'get', 'delete'])
})

for (const [name, body] of Object.entries({
  'daily review count and relative reset': "Sorry @MonsterXia, you've used all 50 of your code reviews for today. Reviews resume in 3 hours.",
  'weekly line count and US date': "Sorry @MonsterXia, Sourcery couldn't review this PR. You have used up all 2,500 of your reviewed lines for this week.\n\nReviews will resume on March 12, 2028.",
  'quarterly budget and ISO date': "Sorry @MonsterXia, you've used your review budget of 1,000,000 diff characters for this quarter.\n\nReviews resume on 2029-04-01.",
  'rolling window and upgrade link': quotaBodyWithPlacement.replace('250,000 diff characters for the last 7 days', '200 reviews for the past 30 days'),
  'standalone quota reached': "Sorry @MonsterXia, you've reached your monthly review limit.",
  'passive quota notice': 'Sorry @MonsterXia, your monthly review quota has been exhausted. Reviews resume on 2 June 2030.',
  'unquantified quota and short retry': "Sorry @MonsterXia, you've used all of your weekly review quota. You can request another review in 2 days.",
  'short usage and abbreviated month': "Sorry @MonsterXia, you've used all 10,000 reviewed lines for this month. Reviews resume on 5 Feb 2029.",
  'retry without an upgrade link': quotaBody.split(' [Upgrade]')[0],
  'yearly quota with reset': 'Sorry @MonsterXia, you have exhausted your annual review quota. Your quota resets on 1 January 2030.',
  'size limit measured in lines': 'Sorry @MonsterXia, your pull request exceeds the review limit of 4,000 changed lines.',
  'plan-qualified count without a follow-up': openSourceReason,
  'plan offer after a plain monthly count': openSourceBody.replace('free open source ', ''),
  'open source lines with a separate reset': openSourceReason + ' Reviews resume on January 1, 2027.',
  'different plan, amount, typography and period': openSourceReason.replace("You've used all 10,000 of your free open source reviewed lines for this month.", 'You’ve used up all **750** of your included code reviews this week!'),
  'passive allowance with the date before the plan link': `Sorry @MonsterXia, your monthly review allowance has been used up. Your allowance will reset on 2028-03-01. ${planLink}.`,
  'reordered billing parameters and a relative wait': openSourceBody
    .replace('connection=github&owner=MonsterXia', 'owner=MonsterXia&connection=github')
    .replace('&choose_plan=1', '')
    .replace('If you need more lines, [choose a plan]', 'For more reviews, [upgrade your plan]')
    .replace(', or wait until 1 January 2027.', ' or try again in 2 hours.'),
  'new plan and billing intent with a different date': openSourceBody
    .replace('free open source', 'trial')
    .replace('open_source_allowance_used', 'monthly_review_quota_exhausted')
    .replace('1 January 2027', 'March 23, 2029')
    .replace(/\n/g, '\r\n'),
  'a retry after an upgrade link': `${openSourceReason} ${planLink} to get more lines. You can request another review in 1 hour.`,
  'same sentence explaining a missed review': 'Sorry @MonsterXia, Sourcery could not review this PR because you have reached your free open-source review quota. Please try again in 3 days.',
  'plain plan offer with a reset date': openSourceBody.replace(planLink, 'choose a plan'),
  'new salutation and paragraph without punctuation': openSourceBody.replace('Sorry @MonsterXia,', 'Hi @MonsterXia!').replace('month.', 'month'),
  'direct mention and exhausted units': "@MonsterXia, you've run out of free reviewed lines for this month. Try again on 1 Apr 2030.",
  'quota and amount before a passive verb': 'Sorry @MonsterXia, your free review allowance of 500 reviews has been exhausted.',
  'review context in a skipped review preface': 'Sorry @MonsterXia, Sourcery was unable to review this PR. Your free open-source allowance is exhausted.',
})) {
  test(`deletes a pure quota notice with ${name} but keeps attached findings`, async () => {
    const context = fixture()
    context.payload.comment.body = body
    assert.deepEqual((await run(context)).map(([method]) => method), ['get', 'delete'])
    for (const separator of [' ', '\n\n']) {
      context.payload.comment.body = body + separator + 'Review: check the quota calculation.'
      assert.deepEqual(await run(context), [])
    }
  })
}

test('preserves a monthly quota notice edited into a review before deletion', async () => {
  const context = fixture()
  context.payload.comment.body = monthlyQuotaBody
  const current = structuredClone(context.payload.comment)
  current.body += '\n\nReview: close the socket.'
  assert.deepEqual((await run(context, { current })).map(([method]) => method), ['get'])
})

test('manual cleanup deletes the size-limit template with a different numeric limit', async () => {
  const comment = fixture().payload.comment
  comment.body = sizeLimitBody.replace('150,000', '200,000')
  assert.deepEqual((await run(manualFixture(), { initial: comment, current: comment })).map(([method]) => method), ['get', 'issue', 'get', 'delete'])
})

for (const [name, change] of Object.entries({
  'appended review': c => { c.body += '\n\nReview: fix the socket leak.' },
  'quoted notice': c => { c.body = 'Review context:\n' + c.body },
  'different recipient': c => { c.body = c.body.replace('@MonsterXia', '@someoneElse') },
  'human author': c => { c.user = { login: 'MonsterXia', type: 'User' } },
  'another bot': c => { c.user.login = 'other[bot]' },
})) {
  test(`preserves size-limit text with ${name}`, async () => {
    const context = fixture()
    context.payload.comment.body = sizeLimitBody
    change(context.payload.comment)
    assert.deepEqual(await run(context), [])
  })
}

test('preserves size-limit comment edited into a review before deletion', async () => {
  const context = fixture()
  context.payload.comment.body = sizeLimitBody
  const current = structuredClone(context.payload.comment)
  current.body += '\nReview finding: socket leak.'
  assert.deepEqual((await run(context, { current })).map(([method]) => method), ['get'])
})

async function run(context, options = {}) {
  // Execute the actual privileged workflow script, with only GitHub I/O replaced.
  const yaml = fs.readFileSync(workflowPath, 'utf8').replace(/\r\n/g, '\n')
  const parts = yaml.split('          script: |\n')
  assert.equal(parts.length, 2)
  const script = parts[1].split('\n').map(line => {
    assert.ok(!line || line.startsWith('            '))
    return line.slice(12)
  }).join('\n')
  assert.ok(!script.includes('${{'), 'untrusted event data must not be interpolated')
  const calls = []
  let reads = 0
  const github = { rest: { issues: {
    async getComment(args) {
      calls.push(['get', args])
      reads++
      if (options.getError) throw options.getError
      if (context.eventName === 'workflow_dispatch' && reads === 1) {
        return { data: options.initial || fixture().payload.comment }
      }
      return { data: options.current || structuredClone(context.payload.comment) }
    },
    async get(args) {
      calls.push(['issue', args])
      return { data: options.issue || fixture().payload.issue }
    },
    async deleteComment(args) {
      calls.push(['delete', args])
      if (options.deleteError) throw options.deleteError
    },
  } } }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  await new AsyncFunction('github', 'context', 'core', script)(github, context, { info() {} })
  return calls
}

test('PR comment deletion requests pull-requests write without other write scopes', () => {
  const yaml = fs.readFileSync(workflowPath, 'utf8').replace(/\r\n/g, '\n')
  const permissions = yaml.match(/^    permissions:\n((?:      .+\n)+)/m)?.[1]
  assert.equal(permissions, '      pull-requests: write\n')
  assert.match(yaml, /^permissions: \{\}$/m)
  assert.doesNotMatch(yaml, /actions\/checkout|\n  schedule:/)
  assert.match(yaml, /workflow_dispatch:/)
})

function manualFixture(input = '6342925060') {
  const context = fixture()
  context.eventName = 'workflow_dispatch'
  context.ref = 'refs/heads/master'
  context.payload = { repository: { default_branch: 'master' }, inputs: { comment_id: input } }
  return context
}

test('manual cleanup fetches one comment, verifies its PR, then rechecks before deletion', async () => {
  const comment = fixture().payload.comment
  assert.deepEqual(await run(manualFixture(), { current: comment }), [
    ['get', { owner: 'MonsterXia', repo: 'scrcpy-harmony', comment_id: comment.id }],
    ['issue', { owner: 'MonsterXia', repo: 'scrcpy-harmony', issue_number: 31 }],
    ['get', { owner: 'MonsterXia', repo: 'scrcpy-harmony', comment_id: comment.id }],
    ['delete', { owner: 'MonsterXia', repo: 'scrcpy-harmony', comment_id: comment.id }],
  ])
})

for (const input of ['', '0', '-1', '1e3', '1; echo injected', '9007199254740992']) {
  test(`manual cleanup rejects invalid ID ${JSON.stringify(input)}`, async () => {
    await assert.rejects(run(manualFixture(input)), /Invalid comment ID/)
  })
}

test('manual cleanup does not run from a non-default branch', async () => {
  const context = manualFixture()
  context.ref = 'refs/heads/untrusted'
  assert.deepEqual(await run(context), [])
})

for (const [name, change] of Object.entries({
  'normal review': c => { c.body = 'issue (bug_risk): Close the socket.' },
  'quota plus review': c => { c.body += '\nReview finding: socket leak.' },
  'human author': c => { c.user = { login: 'MonsterXia', type: 'User' } },
  'foreign repository': c => { c.issue_url = 'https://api.github.com/repos/other/repo/issues/31' },
})) {
  test(`manual cleanup preserves ${name}`, async () => {
    const initial = fixture().payload.comment
    change(initial)
    const calls = await run(manualFixture(), { initial, current: initial })
    assert.ok(calls.some(([method]) => method === 'get'))
    assert.ok(calls.every(([method]) => method !== 'delete'))
  })
}

test('manual cleanup preserves an ordinary Issue comment', async () => {
  const calls = await run(manualFixture(), { issue: { number: 31 } })
  assert.deepEqual(calls.map(([method]) => method), ['get', 'issue'])
})

test('manual cleanup preserves a comment changed after the initial read', async () => {
  const current = fixture().payload.comment
  current.body += '\nReview: actual finding.'
  const calls = await run(manualFixture(), { current })
  assert.deepEqual(calls.map(([method]) => method), ['get', 'issue', 'get'])
})

test('manual cleanup tolerates an already deleted comment', async () => {
  const calls = await run(manualFixture(), { getError: Object.assign(new Error('Not Found'), { status: 404 }) })
  assert.deepEqual(calls.map(([method]) => method), ['get'])
})

test('manual cleanup reports GitHub permission failures', async () => {
  await assert.rejects(run(manualFixture(), { getError: Object.assign(new Error('Forbidden'), { status: 403 }) }), /Forbidden/)
})

for (const action of ['created', 'edited']) {
  test(`deletes the observed quota-only template on ${action}`, async () => {
    const context = fixture()
    context.payload.action = action
    assert.deepEqual(await run(context), [
      ['get', { owner: 'MonsterXia', repo: 'scrcpy-harmony', comment_id: 6342925060 }],
      ['delete', { owner: 'MonsterXia', repo: 'scrcpy-harmony', comment_id: 6342925060 }],
    ])
  })
}

test('accepts another budget, wait duration and CRLF', async () => {
  const context = fixture()
  context.payload.comment.body = quotaBody.replace('250,000', '300,000').replace('6 days and 21 hours', '1 hour').replace(/\n/g, '\r\n')
  assert.equal((await run(context)).length, 2)
})

test('deletes the observed quota notice with a comment placement on creation and manual cleanup', async () => {
  const context = fixture()
  const comment = context.payload.comment
  comment.body = quotaBodyWithPlacement
  assert.deepEqual((await run(context)).map(([method]) => method), ['get', 'delete'])
  assert.deepEqual((await run(manualFixture(), { initial: comment, current: comment })).map(([method]) => method), ['get', 'issue', 'get', 'delete'])
})

const preserve = {
  'human author': c => { c.payload.comment.user = { login: 'MonsterXia', type: 'User' } },
  'another bot': c => { c.payload.comment.user.login = 'other[bot]' },
  'non-bot identity': c => { c.payload.comment.user.type = 'User' },
  'ordinary issue': c => { delete c.payload.issue.pull_request },
  'inline review event': c => { c.eventName = 'pull_request_review_comment' },
  'deleted event': c => { c.payload.action = 'deleted' },
  'normal review': c => { c.payload.comment.body = 'issue (bug_risk): Handle failed requests before reading data.' },
  'review guide': c => { c.payload.comment.body = '## Reviewer\'s Guide\n\nReview budget handling changed.' },
  'quota template quoted in review': c => { c.payload.comment.body = 'Review finding:\n' + quotaBody },
  'quota plus real review': c => { c.payload.comment.body += '\n\nissue (bug_risk): This leaks a socket.' },
  'unknown template': c => { c.payload.comment.body = 'Review budget exceeded. Please upgrade.' },
  'missing body': c => { delete c.payload.comment.body },
  'wrong recipient': c => { c.payload.comment.body = quotaBody.replace('@MonsterXia', '@someoneElse') },
  'untrusted billing host': c => { c.payload.comment.body = quotaBody.replace('https://app.sourcery.ai/', 'https://example.com/') },
  'wrong billing intent': c => { c.payload.comment.body = quotaBody.replace('rate_limit_hit', 'review_settings') },
  'wrong billing placement': c => { c.payload.comment.body = quotaBodyWithPlacement.replace('placement=comment', 'placement=dashboard') },
  'extra billing parameter': c => { c.payload.comment.body = quotaBodyWithPlacement.replace('placement=comment', 'placement=comment&extra=1') },
  'new quota template plus real review': c => { c.payload.comment.body = quotaBodyWithPlacement + '\n\nReview: close the socket.' },
  'monthly quota notice plus review': c => { c.payload.comment.body = monthlyQuotaBody + '\n\nReview: close the socket.' },
  'quoted monthly quota notice': c => { c.payload.comment.body = 'Review context:\n' + monthlyQuotaBody },
  'monthly quota for another recipient': c => { c.payload.comment.body = monthlyQuotaBody.replace('@MonsterXia', '@someoneElse') },
  'monthly quota with malformed count': c => { c.payload.comment.body = monthlyQuotaBody.replace('10,000', '10,,000') },
  'monthly quota with unknown month': c => { c.payload.comment.body = monthlyQuotaBody.replace('January', 'Example') },
  'incomplete reset sentence': c => { c.payload.comment.body = monthlyQuotaBody.replace('5 January 2027.', '') },
  'review between quota and reset': c => { c.payload.comment.body = monthlyQuotaBody.replace('Reviews resume', 'Handle the timeout. Reviews resume') },
  'plan offer without a quota reason': c => { c.payload.comment.body = 'Sorry @MonsterXia, ' + planOffer },
  'unrelated allowance with a review retry': c => { c.payload.comment.body = 'Sorry @MonsterXia, your free allowance is exhausted. You can request another review in 2 hours.' },
  'plain plan recommendation without a wait': c => { c.payload.comment.body = openSourceReason + ' Choose a plan.' },
  'a suggestion in the missed review preface': c => { c.payload.comment.body = openSourceBody.replace('pull request.', 'pull request, fix the tests.') },
  'wrong recipient in a direct mention': c => { c.payload.comment.body = openSourceBody.replace('Sorry @MonsterXia,', '@someoneElse,') },
  'quoted allowance notice': c => { c.payload.comment.body = '> ' + openSourceBody },
  'guide containing an allowance notice': c => { c.payload.comment.body = "## Reviewer's Guide\n\n" + openSourceBody },
  'finding within an allowance sentence': c => { c.payload.comment.body = openSourceBody.replace('for this month.', 'for this month, fix the date calculation.') },
  'finding before a plan offer': c => { c.payload.comment.body = openSourceBody.replace('If you need', 'Check the current behavior. If you need') },
  'finding in a plan offer': c => { c.payload.comment.body = openSourceBody.replace('or wait', 'fix the bug or wait') },
  'finding in a plan label': c => { c.payload.comment.body = openSourceBody.replace('choose a plan', 'choose a plan and close the socket') },
  'finding following a plan offer': c => { c.payload.comment.body = openSourceBody + ' Reset the budget in the handler.' },
  'different plan link host': c => { c.payload.comment.body = openSourceBody.replace('app.sourcery.ai/', 'app.sourcery.ai.example.com/') },
  'malformed plan query': c => { c.payload.comment.body = openSourceBody.replace('billing?', 'billing??') },
  'unexpected plan fragment': c => { c.payload.comment.body = openSourceBody.replace('choose_plan=1', 'choose_plan=1#other') },
  'empty plan fragment': c => { c.payload.comment.body = openSourceBody.replace('choose_plan=1', 'choose_plan=1#') },
  'different plan owner': c => { c.payload.comment.body = openSourceBody.replace('owner=MonsterXia', 'owner=other') },
  'duplicate plan link key': c => { c.payload.comment.body = openSourceBody.replace('owner=MonsterXia', 'owner=MonsterXia&owner=other') },
  'unrelated plan intent': c => { c.payload.comment.body = openSourceBody.replace('open_source_allowance_used', 'review_settings') },
  'unrelated limit in a plan intent': c => { c.payload.comment.body = openSourceBody.replace('open_source_allowance_used', 'api_limit_hit') },
  'extra plan parameter': c => { c.payload.comment.body = openSourceBody.replace('choose_plan=1', 'choose_plan=1&extra=1') },
  'invalid plan flag': c => { c.payload.comment.body = openSourceBody.replace('choose_plan=1', 'choose_plan=0') },
  'unknown plan date': c => { c.payload.comment.body = openSourceBody.replace('1 January 2027', 'the bug is fixed') },
  'unrelated limit': c => { c.payload.comment.body = "Sorry @MonsterXia, you've reached your monthly API limit." },
  'unrelated character count': c => { c.payload.comment.body = "Sorry @MonsterXia, you've used all 400 of your characters." },
  'review discussing a quota': c => { c.payload.comment.body = "Sorry @MonsterXia, you've reached your review limit because the counter is wrong." },
  'wrong billing owner': c => { c.payload.comment.body = quotaBody.replace('owner=MonsterXia', 'owner=someoneElse') },
  'wrong issue URL': c => { c.payload.comment.issue_url += '0' },
}

for (const [name, change] of Object.entries(preserve)) {
  test(`preserves ${name}`, async () => {
    const context = fixture()
    change(context)
    assert.deepEqual(await run(context), [])
  })
}

for (const [name, change] of Object.entries({
  'edited into review': c => { c.body = 'Please check the socket cleanup.' },
  'edited into another quota notice': c => { c.body = c.body.replace('21 hours', '20 hours') },
  'changed author': c => { c.user.login = 'other[bot]' },
  'different issue': c => { c.issue_url += '0' },
  'different comment ID': c => { c.id++ },
})) {
  test(`preserves freshly fetched comment ${name}`, async () => {
    const context = fixture()
    const current = structuredClone(context.payload.comment)
    change(current)
    assert.equal((await run(context, { current })).length, 1)
  })
}

for (const operation of ['getError', 'deleteError']) {
  test(`${operation}: already deleted is harmless`, async () => {
    const calls = await run(fixture(), { [operation]: Object.assign(new Error('Not Found'), { status: 404 }) })
    assert.deepEqual(calls.map(([method]) => method), operation === 'getError' ? ['get'] : ['get', 'delete'])
  })
  test(`${operation}: permission errors fail visibly`, async () => {
    await assert.rejects(run(fixture(), { [operation]: Object.assign(new Error('Forbidden'), { status: 403 }) }), /Forbidden/)
  })
}
