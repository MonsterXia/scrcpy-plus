// SPDX-License-Identifier: MIT
import type { HistoryEntry, SmokeRecord } from './workflowHistory'

export type VersionRun = HistoryEntry & { smoke: SmokeRecord[]; appDigest: string }
type Step = SmokeRecord['steps'][number]
export const changes = ['new', 'persistent', 'fixed', 'untested', 'passed'] as const
export type Change = typeof changes[number]

export function measured(row: SmokeRecord) {
  const { target, installed, reason, verdict } = row
  return !reason && verdict !== 'untested' && verdict !== 'notApplicable' &&
    !!target?.version && !!target.versionCode &&
    target.version === installed?.version && target.versionCode === installed.versionCode &&
    row.steps.some(step => step === 'passed' || step === 'failed')
}

export function versionRun(entry: HistoryEntry): entry is VersionRun {
  return !!entry.appDigest && !!entry.smoke?.some(measured)
}

export function canPair(left: SmokeRecord, right: SmokeRecord) {
  return left.platform === right.platform && measured(left) && measured(right) &&
    (left.installed?.version !== right.installed?.version ||
      left.installed?.versionCode !== right.installed?.versionCode)
}

export function comparable(base: VersionRun, next: VersionRun) {
  if (base.id === next.id || base.version !== next.version || base.appDigest !== next.appDigest ||
      base.steps !== next.steps || !versionRun(base) || !versionRun(next)) return false
  // Entirely disjoint platforms can only be reported as missing coverage.
  const shared = base.smoke.filter(a => measured(a) &&
    next.smoke.some(b => measured(b) && a.platform === b.platform))
  return !shared.length || shared.some(a => next.smoke.some(b => canPair(a, b)))
}

function change(old?: Step, current?: Step): Change {
  if (old === 'passed' && current === 'failed') return 'new'
  if (old === 'failed' && current === 'failed') return 'persistent'
  if (old === 'failed' && current === 'passed') return 'fixed'
  if (old === 'passed' && current === 'passed') return 'passed'
  return 'untested'
}

// Each position is local to its own deployment. Even equal row numbers or a
// single device on each side require a user's explicit one-to-one mapping.
export function compareRuns(base: VersionRun, next: VersionRun, matches: (number | undefined)[], confirmed: boolean) {
  if (!confirmed || !comparable(base, next) || matches.length !== base.smoke.length) return
  const used = new Set<number>()
  for (const [i, index] of matches.entries()) {
    if (index === undefined) continue
    if (!Number.isInteger(index) || used.has(index) || !next.smoke[index] ||
        !canPair(base.smoke[i], next.smoke[index])) return
    used.add(index)
  }
  const counts: Record<Change, number> = { new: 0, persistent: 0, fixed: 0, untested: 0, passed: 0 }
  const compare = (left?: SmokeRecord, right?: SmokeRecord) => ({
    left, right,
    steps: Array.from({ length: base.steps }, (_, i) => {
      const before = left?.steps[i]
      const after = right?.steps[i]
      const result = change(before, after)
      counts[result]++
      return { index: i + 1, before, after, result }
    }),
  })
  const rows = base.smoke.map((left, i) => {
    const match = matches[i]
    return compare(left, match === undefined ? undefined : next.smoke[match])
  })
  next.smoke.forEach((right, i) => {
    if (!used.has(i)) rows.push(compare(undefined, right))
  })
  return { rows, counts }
}
