// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

// Only disposable runners can replace the system clipboard. Never read its
// previous contents, even when the test fails.
async function withHostedPaste(env, target, clipboard, sample, check) {
  if (env.SCRCPY_PLUS_HOSTED_PASTE === undefined) return
  assert.equal(env.SCRCPY_PLUS_HOSTED_PASTE, '1')
  assert.equal(env.GITHUB_ACTIONS, 'true')
  assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted')
  assert.equal(env.GITHUB_WORKFLOW, 'CI')
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.equal(env.GITHUB_JOB, 'native-input')
  assert.ok(['win32-x64', 'darwin-arm64'].includes(target))
  assert.equal(env.SCRCPY_PLUS_INPUT_TARGET, target)
  try {
    for (const route of ['shortcut', 'edit', 'menu']) {
      // A late duplicate from a previous action must never satisfy this one.
      const text = sample + ' ' + route
      clipboard.writeText(text)
      const { inputs, otherCount, trusted } = await check(route)
      assert.equal(inputs.length, 1, route + ' should send exactly one request')
      const [input] = inputs
      assert.ok(input?.type === 'text' && input.paste === true && input.text === text,
        route + ' sent an unexpected clipboard payload')
      assert.equal(otherCount, 0, route + ' sent input to the other pane')
      assert.equal(trusted, route === 'menu' ? 0 : 1, route + ' trusted paste count')
    }
    return true
  } finally {
    clipboard.clear()
  }
}

module.exports = { withHostedPaste }
