// SPDX-License-Identifier: MIT
// Exercise the actual Playwright process signal handlers in an isolated Node
// process. A short-lived Node timer stands in for Electron. No device access.
import { createRequire } from 'node:module'
import { PassThrough } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { progress, summary, watchCancellation } from '../device-regression/result.mjs'

const { launchProcess } = createRequire(import.meta.url)('playwright-core/lib/coreBundle').utils
const [, , dir, mode] = process.argv
const report = { mode: 'live', steps: [], passed: false }
const record = progress(report, dir)
const input = Object.assign(new PassThrough(), { isTTY: true })
const stopWatching = watchCancellation(record, input)
const child = await launchProcess({
  command: process.execPath, args: ['-e', 'setTimeout(() => {}, 150)'], stdio: 'pipe',
  tempDirectories: [], log() {}, onExit() {}, async attemptToGracefullyClose() {},
  handleSIGINT: true, handleSIGTERM: true, handleSIGHUP: true,
})
try {
  await record.step('fixture', async () => {
    if (mode === 'interactive') input.write('q\r\n')
    else {
      process.emit('SIGINT')
      await delay(3000)
    }
  })
  await record.step('must not start', async () => {})
} catch (error) {
  report.errors = summary(error)
  process.exitCode = 1
} finally {
  await record.teardown('cleanup', child.gracefullyClose)
  stopWatching()
  record.finish()
}
