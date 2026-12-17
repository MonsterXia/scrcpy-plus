// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'

// Only checks with locally defined messages are suitable for a portable report.
// Playwright and SDK errors may contain serial numbers, device text or paths.
export class VerificationError extends Error {}

export function summary(error) {
  if (error instanceof AggregateError) return error.errors.flatMap(summary)
  if (error instanceof VerificationError) return [error.message]
  return ['Unexpected error (see local console)']
}

// Preserve the original assertion when cleanup fails too.
export async function withCleanup(execute, cleanup) {
  const errors = []
  try { await execute() } catch (e) { errors.push(e) }
  try { await cleanup() } catch (e) { errors.push(e) }
  if (errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, 'Verification and cleanup failed')
}

// Electron's Playwright launcher also handles process signals. It can exit
// before finally runs, so cooperative cancellation must not send a signal.
export function watchCancellation(record, input = process.stdin) {
  const interrupt = () => {
    record.cancel()
    console.error('Interrupted. Cleanup may be incomplete. Check the report and test devices.')
  }
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  let lines
  if (input.isTTY) {
    console.log('To cancel after the current step, enter q and press Enter. Ctrl+C may interrupt cleanup.')
    lines = createInterface({ input, terminal: false })
    lines.on('line', line => {
      if (line.trim() !== 'q') return
      record.cancel()
      lines.close()
      console.log('Cancellation requested. Waiting for the current step and cleanup.')
    })
  }
  return () => {
    lines?.close()
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}

// Write a complete snapshot before a step can touch a device. A hard stop
// leaves the previous JSON intact, with the active step explicitly unconfirmed.
export function progress(report, dir) {
  let file, lost = false
  if (dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    file = path.join(mkdtempSync(path.join(dir, report.mode + '-')), 'report.json')
  }
  function save() {
    if (!file) return
    try {
      writeFileSync(file + '.tmp', JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
      renameSync(file + '.tmp', file)
    } catch {
      lost = true // A failed checkpoint must never suppress cleanup.
    }
  }
  function checkActive() {
    if (lost) throw new VerificationError('Cannot save verification report')
    if (report.cancelled) throw new VerificationError('Verification cancelled')
  }
  report.finished = false
  save()
  checkActive()
  return {
    file,
    step: steps(report, save, checkActive),
    teardown: steps(report, save),
    cancel() {
      report.cancelled = true
      save()
    },
    finish() {
      report.finished = true
      report.passed = !report.errors && !report.cancelled && !lost
      save()
      if (!report.errors) checkActive()
    },
  }
}

export function steps(report, save = () => {}, checkActive = () => {}) {
  const step = async (name, fn) => {
    checkActive()
    const item = { name, passed: false, running: true }
    report.steps.push(item)
    save()
    console.log('Checking', name)
    const start = Date.now()
    try {
      checkActive()
      const result = await fn()
      item.passed = true
      return result
    } catch (error) {
      item.errors = summary(error)
      throw error
    } finally {
      item.running = false
      item.ms = Date.now() - start
      save()
    }
  }
  step.skip = (name, reason) => {
    report.steps.push({ name, skipped: true, reason })
    save()
    console.log('SKIP', name, reason)
  }
  return step
}
