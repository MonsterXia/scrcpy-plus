// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { checkpointIdentity, scriptVersion } from '../../automation/baselineFile'
import { createPhoneIdentity } from '../../automation/clientIdentity'
import type { PhoneRequest } from '../../automation/phoneSession'
import { sameItem, type EnvironmentCatalog, type EnvironmentReview, type SuiteChoice,
  type SuiteSelection } from '../../common/automation/environmentSuite'
import { appliesTo, phonePlatforms, type PhonePlatform } from '../../common/automation/phone'
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { parseEnvironment, resolveEnvironment, type ProjectEnvironment } from '../../common/automation/projectEnvironment'
import { parseDevices, type WorkflowRun } from '../../common/automation/workflow'
import { variableTarget } from '../../common/automation/workflowRetry'
import type { CheckpointBaselines } from './checkpointBaselines'
import { projectEnvironments } from './projectEnvironments'
import { suiteAppVersions } from './suiteAppVersions'
import type { LibraryStore } from './workflowLibrary'
import { suiteId, workflowSuites } from './workflowSuites'

function stale(): never {
  throw new AutomationFault('NOT_FOUND', 'Review the environment suite again')
}

function context(signal: AbortSignal) {
  return { ...createPhoneIdentity('workflow'), signal, deadline: Date.now() + 30000 }
}

function key(profile: ProjectEnvironment) {
  return 'suite-checks-' + profile.id
}

function resolve(store: LibraryStore, profile: ProjectEnvironment) {
  const current = projectEnvironments(store, { command: 'environment-list' }).environments.find(p => p.id === profile.id)
  if (!current || !equal(profile, current)) stale()
  const { suites, saved, versions } = workflowSuites(store, { command: 'suite-list' })
  const suite = suites.find(s => s.id === profile.suiteId)
  if (!suite) stale()
  const cases = suite.items.map(item => {
    const i = saved.findIndex(s => s.name === item.name && (s.folder ?? '') === item.folder)
    if (versions[i] !== item.version) stale()
    const source = saved[i].script
    if (!source.project && source.steps.some(step => 'resourceId' in step || 'name' in step)) invalid()
    return { item, script: source.project ? resolveEnvironment(source, profile) : source }
  })
  return { suite, cases }
}

function choicesFor(raw: unknown, cases: EnvironmentCatalog['cases']): SuiteChoice[] {
  const limit = cases.reduce((count, entry) => count + entry.script.steps.length * phonePlatforms.length, 0)
  if (!Array.isArray(raw) || raw.length > limit) invalid()
  const used = new Set<string>()
  return Array.from(raw, value => {
    if (!isRecord(value) || Object.keys(value).some(k => !['item', 'platform', 'index', 'id', 'revision'].includes(k))) invalid()
    const entry = cases.find(row => equal(value.item, row.item))
    const platform = phonePlatforms.find(p => p === value.platform)
    const index = value.index
    if (!entry || !platform || typeof index !== 'number' || !Number.isSafeInteger(index) ||
        index < 1 || index > entry.script.steps.length || !appliesTo(entry.script.steps[index - 1], platform)) invalid()
    const slot = cases.indexOf(entry) + platform + index
    if (used.has(slot)) invalid()
    used.add(slot)
    const choice = { item: entry.item, index, platform }
    if (value.id === undefined && value.revision === undefined) return choice
    const candidate = entry.candidates.find(c => c.platform === platform && c.index === index &&
      c.id === value.id && c.revision === value.revision)
    if (!candidate) stale()
    return { ...choice, id: candidate.id, revision: candidate.revision }
  })
}

interface Grant {
  profile: ProjectEnvironment
  snapshot: ReturnType<typeof resolve>
  devices: string[]
  targets: string[]
  review: EnvironmentReview
  pending: ReturnType<typeof resolve>['cases']
}

// An environment run uses a one-shot, ordered selection. Only an explicit
// review may associate an image. Store no device keys, variables or results.
export class EnvironmentSuites {
  private grant?: Grant
  private generation = 0

  constructor(private store: LibraryStore, private call: PhoneRequest, private baselines?: CheckpointBaselines) {}

  reset() {
    this.grant = undefined
    this.generation++
  }

  cancel(token: unknown) {
    if (suiteId(token) === this.grant?.review.token) this.reset()
  }

  async catalog(profile: ProjectEnvironment): Promise<EnvironmentCatalog> {
    const headers = await this.baselines?.headers() ?? []
    const { suite, cases } = resolve(this.store, profile)
    const entries = cases.map(({ item, script }) => ({
      item, script, effectiveVersion: scriptVersion(script),
      candidates: headers.flatMap(({ id, info, revision }) => {
        if (!info || !revision || info.index > script.steps.length ||
            !appliesTo(script.steps[info.index - 1], info.platform) ||
            checkpointIdentity(script, info.index) !== info.identity) return []
        return [{ item, id, revision, note: info.note, platform: info.platform, index: info.index }]
      }),
    }))
    const raw = this.store.get(key(profile))
    const choices: SuiteChoice[] = []
    if (isRecord(raw) && raw.suiteId === suite.id && Array.isArray(raw.choices)) {
      const sameMapping = equal(raw.apps, profile.apps)
      for (const value of raw.choices) {
        // A removed/replaced image must leave a visible, unbound step. A
        // surviving sibling checkpoint must not silently narrow coverage.
        if (!isRecord(value) || !isRecord(value.item)) continue
        const { item, index } = value
        const platform = phonePlatforms.find(p => p === value.platform)
        const entry = entries.find(row => row.item.name === item.name && row.item.folder === item.folder)
        if (!entry || !platform || typeof index !== 'number' ||
            !Number.isSafeInteger(index) || index < 1 || index > entry.script.steps.length ||
            !appliesTo(entry.script.steps[index - 1], platform)) continue
        const pinned = sameMapping && equal(item, entry.item) && entry.candidates.find(candidate =>
          candidate.index === index && candidate.platform === platform &&
          candidate.id === value.id && candidate.revision === value.revision)
        choices.push({ item: entry.item, index, platform,
          ...(pinned && { id: pinned.id, revision: pinned.revision }) })
      }
    }
    return { suite, cases: entries, choices }
  }

  private async images(choices: SuiteChoice[]) {
    for (const { id, revision } of choices) {
      if (id && (await this.baselines?.read(id).catch(() => undefined))?.revision !== revision) stale()
    }
  }

  async review(value: Record<string, unknown>, ready: () => Promise<boolean>): Promise<EnvironmentReview> {
    this.reset()
    const generation = this.generation
    const profile = parseEnvironment(value.environment)
    const devices = parseDevices(value.devices)
    if (!Array.isArray(value.variableTargets) || value.variableTargets.length !== devices.length) invalid()
    const targets = Array.from(value.variableTargets, id => typeof id === 'string' && id ? id : invalid())
    const catalog = await this.catalog(profile)
    const { suite, cases } = catalog
    const items = value.items
    if (!equal(value.suite, suite)) stale()
    if (!Array.isArray(items) || !items.length || items.length > cases.length) invalid()
    const selected = cases.filter(entry => items.some(item => equal(item, entry.item)))
    if (!equal(items, selected.map(entry => entry.item))) invalid()
    const choices = choicesFor(value.choices, cases)
    // Scripts share the foreground. A later checkpoint could still show
    // values sent to an earlier link. Never issue a grant for that mix.
    if (choices.some(c => c.id) && selected.some(row => row.script.steps.some(s => s.action === 'open_link'))) invalid()
    if (!(await ready())) throw new AutomationFault('UNAVAILABLE', 'Service offline')
    if (generation !== this.generation) stale()
    const session = context(new AbortController().signal)
    const inventory = await this.call('devices.list', {}, session)
    if (!isRecord(inventory) || !Array.isArray(inventory.devices)) stale()
    const rows = inventory.devices
    const selections: SuiteSelection[] = devices.flatMap((device, i) => {
      if (variableTarget(rows, device) !== targets[i]) stale()
      const platform: PhonePlatform = rows.find(row => row.key === device).platform
      return selected.flatMap(({ item, script }) => {
        if (!script.steps.some(s => appliesTo(s, platform))) return []
        const matches = choices.filter(c => c.platform === platform && sameItem(item, c.item))
        if (!matches.length) invalid()
        return matches.map(c => ({ ...c, device }))
      })
    })
    if (!selections.length || choices.some(c => !selections.some(s => s.platform === c.platform && sameItem(s.item, c.item)))) invalid()
    const pending = selected.map(({ item, script }) => ({ item, script }))
    const apps = await suiteAppVersions(this.call, session, pending.map(entry => entry.script), devices, targets)
    await this.images(choices)
    const snapshot = resolve(this.store, profile)
    if (generation !== this.generation || !equal(snapshot.suite, suite)) stale()
    const review = { token: randomUUID(), apps, selections }
    if (apps.some(app => !app.version)) return review
    const saved = catalog.choices.filter(old => !choices.some(c => c.platform === old.platform && sameItem(c.item, old.item)))
    this.store.set(key(profile), { suiteId: suite.id, apps: profile.apps, choices: [...saved, ...choices] })
    this.grant = { profile, snapshot, devices, targets, review: structuredClone(review), pending }
    return review
  }

  take(value: Record<string, unknown>, run: WorkflowRun, targets: unknown, indices: number[]) {
    if (Object.keys(value).some(k => !['review', 'id', 'item', 'token', 'acknowledge'].includes(k))) invalid()
    const token = suiteId(value.token)
    const grant = this.grant
    if (!grant || value.review !== grant.review.token) stale()
    const { profile, snapshot, devices, review, pending } = grant
    const entry = pending[0]
    if (!entry || value.id !== snapshot.suite.id || !equal(entry.item, value.item) ||
        scriptVersion(entry.script) !== scriptVersion(run.script) || !equal(devices, run.devices) ||
        !equal(grant.targets, targets) || (review.selections.some(c => !c.id) && value.acknowledge !== true)) stale()
    const choices = review.selections.filter(c => sameItem(entry.item, c.item))
    if (!equal(indices, [...new Set(choices.filter(c => c.id).map(c => c.index))].sort((a, b) => a - b))) stale()
    pending.shift()
    // Consume the grant while validating. A stale item cannot be bypassed
    // by proceeding to another script from the same preview.
    this.grant = undefined
    const generation = this.generation
    const capture = (device: string, index: number) => choices.some(c => c.device === device && c.index === index && c.id)
    return { token, capture, check: async (signal: AbortSignal) => {
      const scripts = snapshot.cases.filter(row => review.selections.some(c => sameItem(c.item, row.item)))
      const apps = await suiteAppVersions(this.call, context(signal), scripts.map(row => row.script), devices, grant.targets)
      if (!equal(review.apps, apps)) stale()
      await this.images(choices)
      if (generation !== this.generation || signal.aborted || !equal(resolve(this.store, profile), snapshot)) stale()
      if (pending.length) this.grant = grant
    } }
  }
}
