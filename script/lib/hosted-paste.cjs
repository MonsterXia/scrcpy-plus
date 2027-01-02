// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

// Only disposable runners can replace the system clipboard. Never read its
// previous contents, even when the test fails.
async function withHostedPaste(env, target, clipboard, text, check) {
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
    clipboard.writeText(text)
    await check()
  } finally {
    clipboard.clear()
  }
}

module.exports = { withHostedPaste }
