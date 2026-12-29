// SPDX-License-Identifier: MIT
import type { SavedWorkflow } from 'common/automation/desktopWorkflow'
import type { RegressionItem } from 'common/automation/regressionPlan'

export type PlanAction = 'add' | 'remove' | 'up' | 'down'

export function editSelection(items: RegressionItem[], item: RegressionItem, action: PlanAction) {
  const at = items.indexOf(item)
  if (action === 'add') return at < 0 ? [...items, item] : items
  if (at < 0) return items
  if (action === 'remove') return items.filter(row => row !== item)
  const to = at + (action === 'up' ? -1 : 1)
  if (!items[to]) return items
  const next = [...items]
  next.splice(at, 1)
  next.splice(to, 0, item)
  return next
}

// Use a fresh projection for both preview and copy. Even a script name
// can contain personal information. Only add names opted into individually.
export function regressionPayload(
  selected: RegressionItem[], saved: SavedWorkflow[], historyUsed: boolean, names: ReadonlySet<number>,
) {
  return JSON.stringify(selected.map(({ index, matches, current, previous, duplicate }, i) => ({
    order: i + 1,
    ...(names.has(index) && { name: saved[index].name }),
    steps: saved[index].script.steps.length,
    changeLines: [...new Set(matches.map(match => match.line))],
    historyUsed,
    failedRuns: current.filter(entry => entry.failed > 0).length,
    possibleEarlierFailedRuns: previous.filter(entry => entry.failed > 0).length,
    sharedContent: duplicate,
  })), null, 2)
}
