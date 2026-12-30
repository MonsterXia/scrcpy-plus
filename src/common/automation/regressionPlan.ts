// SPDX-License-Identifier: MIT
import type { SavedWorkflow } from './desktopWorkflow'
import type { WorkflowStep } from './workflow'
import { historyView, type HistoryAttempts, type HistoryEntry, type WorkflowHistory } from './workflowHistory'

export interface RegressionMatch {
  line: number
  term: string
  source: 'name' | 'app' | 'control' | 'label' | 'assertion'
  step?: number
}

export interface RegressionItem {
  index: number
  recommended: boolean
  matches: RegressionMatch[]
  current: HistoryEntry[]
  previous: HistoryEntry[]
  duplicate: boolean
}

// Common release-note and script vocabulary alone is weak evidence.
const generic = new Set((
  'a an the in and of to for with on or is are from at by as this that it when now not all after before ' +
  'new add added fix fixed fixes bug bugs issue issues change changes changed update updates updated support ' +
  'version release test tests case check smoke regression flow screen page button app android ios harmony ' +
  'com org net example id 新增 增加 修复 修正 更新 修改 支持 优化 变更 改版 版本 问题 异常 成功 失败 ' +
  '测试 检查 回归 用例 脚本 页面 界面 流程 功能 应用 按钮'
).split(' '))
const chinese = new Intl.Segmenter('zh', { granularity: 'word' })

function* words(text: string) {
  // Split aliases such as confirmOrder and XMLParser, but never match an
  // arbitrary substring like "pay" in "repayment".
  for (const [token] of text.matchAll(/\p{Script=Han}+|[a-zA-Z0-9]+/gu)) {
    if (/^[a-zA-Z0-9]/.test(token)) {
      if (!/[a-zA-Z]{2}/.test(token)) continue
      yield token
      const parts = token.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
      if (parts.length > 1) for (const part of parts) if (/[a-zA-Z]{2}/.test(part)) yield part
      continue
    }
    // Some two-character terms are segmented as adjacent single characters.
    let singles = ''
    for (const { segment } of chinese.segment(token)) {
      if ([...segment].length === 1) singles += segment
      else {
        if ([...singles].length > 1) yield singles
        singles = ''
        yield segment
      }
    }
    if ([...singles].length > 1) yield singles
  }
}

function changeTerms(summary: string) {
  const terms = new Map<string, Pick<RegressionMatch, 'term' | 'line'>>()
  summary.slice(0, 2000).split(/\r\n?|\n/).forEach((line, i) => {
    for (const term of words(line)) {
      const key = term.toLowerCase()
      if (term.length <= 64 && !generic.has(key) && !terms.has(key)) terms.set(key, { term, line: i + 1 })
    }
  })
  return terms
}

// Only inspect explicit targets and visible wording. Do not serialize a
// script or search variables, reproduction details, bindings or folders.
function target(step: WorkflowStep): [RegressionMatch['source'], string] | undefined {
  switch (step.action) {
    case 'open_app':
    case 'open_link':
    case 'assert_app':
      return ['app', 'app' in step ? step.app : step.name]
    case 'tap':
      if ('label' in step) return ['label', step.label]
      if ('control' in step) return ['control', step.control]
      if ('resourceId' in step) return ['control', step.resourceId.split('/').at(-1)!]
      return
    case 'wait':
    case 'wait_clickable':
    case 'wait_gone':
      return 'control' in step ? ['control', step.control] : ['label', step.text]
    case 'assert_text':
    case 'assert_not_text':
      return ['assertion', step.text]
  }
}

function evidence(saved: SavedWorkflow, terms: ReturnType<typeof changeTerms>) {
  const found = new Map<string, RegressionMatch>()
  const limit = Math.min(3, terms.size)
  function collect(source: RegressionMatch['source'], text: string, step?: number) {
    for (const token of words(text)) {
      const key = token.toLowerCase()
      const match = terms.get(key)
      if (match && !found.has(key)) found.set(key, { ...match, source, ...(step && { step }) })
      if (found.size === limit) break
    }
  }
  if (limit) collect('name', saved.name)
  for (let i = 0; found.size < limit && i < saved.script.steps.length; i++) {
    const field = target(saved.script.steps[i])
    if (field) collect(...field, i + 1)
  }
  return [...found.values()]
}

// Keep every saved script available for manual selection, including those
// with no usable history. A prior version's failures never become evidence
// that the current contents failed.
export function regressionPlan(
  saved: SavedWorkflow[], versions: string[], history: WorkflowHistory | undefined, summary: string,
  since: number, attempts: HistoryAttempts,
): RegressionItem[] {
  const rows = history?.limit ? historyView(history, '', since, attempts).rows : []
  const terms = changeTerms(summary)
  const failed = (row: HistoryEntry) => row.failed > 0
  return saved.map((script, index) => {
    const version = versions[index]
    const current = version ? rows.filter(row => row.version === version) : []
    const duplicate = !!version && versions.indexOf(version) !== versions.lastIndexOf(version)
    const previous = version && !duplicate ? rows.filter(row => row.version !== version && row.successor === version) : []
    const matches = evidence(script, terms)
    const priority = (current.some(failed) ? 4 : 0) + (matches.length ? 2 : 0) + (previous.some(failed) ? 1 : 0)
    return { priority, item: { index, recommended: priority > 0, matches, current, previous, duplicate } }
  }).sort((a, b) => b.priority - a.priority || a.item.index - b.item.index).map(row => row.item)
}
