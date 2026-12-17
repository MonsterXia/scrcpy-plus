// SPDX-License-Identifier: MIT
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

export function steps(report) {
  const step = async (name, fn) => {
    const item = { name, passed: false }
    report.steps.push(item)
    console.log('Checking', name)
    const start = Date.now()
    try {
      const result = await fn()
      item.passed = true
      return result
    } catch (error) {
      item.errors = summary(error)
      throw error
    } finally {
      item.ms = Date.now() - start
    }
  }
  step.skip = (name, reason) => {
    report.steps.push({ name, skipped: true, reason })
    console.log('SKIP', name, reason)
  }
  return step
}
