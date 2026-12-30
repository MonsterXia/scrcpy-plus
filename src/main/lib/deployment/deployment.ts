// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { basename } from 'node:path'
import type { ITarget } from '../../../common/types'
import type {
  DeploymentPreview, DeploymentResponse, DeploymentRow, InstallResult, PackageMetadata, Platform,
} from '../../../common/automation/deployment'
import { invalid, isRecord } from '../../../common/automation/protocol'
import { parseDevices, type WorkflowRun } from '../../../common/automation/workflow'
import { smokeEvidence, smokeMatches } from '../../../common/automation/smoke'
import { workflowConnection } from '../../../common/automation/workflowRetry'
import { mappedApp, parseProject } from '../../../common/automation/workflowProject'
import { isEnvironmentId } from '../../../common/automation/projectEnvironment'
import { withInstallationSource } from '../../automation/adapters/installSource'
import type JsonFileStore from '../JsonFileStore'

export interface InstallRequest {
  target: ITarget
  source: string
  metadata: PackageMetadata
  user?: string
  check(): void
  cancelled(): boolean
}
export interface DeploymentAdapter {
  extension: '.apk' | '.hap' | '.ipa'
  read(file: string): Promise<PackageMetadata>
  inspect(target: ITarget, metadata: PackageMetadata): Promise<{ user?: string; status?: 'trust' | 'unavailable' }>
  readInstalled(target: ITarget, metadata: PackageMetadata, user?: string): Promise<{
    installed?: PackageMetadata; userChanged?: boolean
  }>
  install(request: InstallRequest): Promise<InstallResult>
}
interface Dependencies {
  current(key: string): ITarget | undefined
  choose(platform: Platform): Promise<string | undefined>
  adapters: Partial<Record<Platform, DeploymentAdapter>>
  packages?: JsonFileStore
}
interface Plan {
  app: string
  environment?: string
  view: DeploymentPreview
  targets: ITarget[]
  files: Map<Platform, { path: string; digest: string }>
  cancelled: boolean
}

function packageKey(plan: Plan, platform: Platform) {
  const expected = plan.view.rows.find(row => row.platform === platform)?.expected
  if (plan.environment && expected) return JSON.stringify([plan.environment, plan.app, platform, expected])
}

async function digest(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function stage<T>(path: string, adapter: DeploymentAdapter, run: (source: string) => Promise<T>) {
  return withInstallationSource(path, {
    clientId: 'project-deployment', deadline: Date.now() + 120000, signal: AbortSignal.timeout(120000),
  }, run, adapter.extension)
}

export class ProjectDeployment {
  private plan?: Plan
  private selecting = false
  constructor(private readonly deps: Dependencies) {}

  reset() {
    if (this.plan) this.plan.cancelled = true
    this.plan = undefined
  }

  private create(value: Record<string, unknown>): Plan {
    const project = parseProject(value.project)
    const app = value.app
    let environment: string | undefined
    if (value.command === 'restore' || value.environment !== undefined) {
      if (!isEnvironmentId(value.environment) || !this.deps.packages) invalid('Invalid environment')
      environment = value.environment
    }
    if (!project || typeof app !== 'string' || !Object.hasOwn(project.apps, app) || !Array.isArray(value.targets))
      throw Error('Invalid project')
    const targets: ITarget[] = structuredClone(value.targets)
    parseDevices(targets.map(target => target.key))
    const rows: DeploymentRow[] = targets.map(({ key, platform }) => {
      if (!['android', 'harmony', 'ios'].includes(platform)) throw Error('Invalid platform')
      const expected = mappedApp(project, app, platform)
      return { key, platform, expected, status: this.deps.adapters[platform] ? 'missing' : 'unsupported' }
    })
    return { app, environment, view: { id: randomUUID(), rows, state: 'preview' }, targets, files: new Map(), cancelled: false }
  }

  private check(target: ITarget) {
    const current = this.deps.current(target.key)
    const connection = workflowConnection([target], target.key)
    if (!current || !connection || connection.status === 'conflict' || current.ambiguousIdentity ||
        workflowConnection([current], target.key)?.connection !== connection.connection)
      throw Error('Device changed')
  }

  private async readBack(target: ITarget, row: DeploymentRow): Promise<DeploymentRow> {
    const adapter = this.deps.adapters[row.platform]!
    const generation = target.platform === 'android' ? target.androidAttachment : target.connectionGeneration
    try {
      this.check(target)
      if (!generation || generation < 1 || !Number.isSafeInteger(generation)) throw Error('Missing generation')
      const result = await adapter.readInstalled(target, row.metadata!, row.user).catch(() => undefined)
      this.check(target)
      return { ...row, installed: result?.installed, status: result?.userChanged ? 'user-changed' : row.status }
    } catch {
      return { ...row, installed: undefined, status: 'disconnected' }
    }
  }

  // Consume the completed plan once. The renderer can narrow the selection,
  // but cannot supply versions, substitute a target or promote a failed install.
  takeSmoke(id: unknown, run: WorkflowRun) {
    const plan = this.plan
    if (!plan || plan.view.id !== id || plan.view.state !== 'finished' || this.selecting) invalid()
    const { rows } = plan.view
    for (const key of run.devices) {
      const row = rows.find(item => item.key === key)
      if (!row || smokeEvidence(row).reason || !smokeMatches(run.script, plan.app, row)) invalid()
    }
    this.plan = undefined
    return {
      targets: plan.targets,
      app: plan.app,
      rows: rows.map((row, index) => ({
        key: row.key, user: row.user, evidence: { ...smokeEvidence(row), slot: index + 1 },
      })),
      check: async (key: string) => {
        const index = plan.targets.findIndex(target => target.key === key)
        if (index < 0 || smokeEvidence(rows[index]).reason) invalid()
        return { ...smokeEvidence(await this.readBack(plan.targets[index], rows[index])), slot: index + 1 }
      },
    }
  }

  private async restore(plan: Plan) {
    for (const platform of new Set(plan.targets.map(target => target.platform))) {
      if (this.plan !== plan) return
      const adapter = this.deps.adapters[platform]
      const key = packageKey(plan, platform)
      if (!adapter || !key) continue
      const file = this.deps.packages?.get<unknown>(key)
      if (isRecord(file) && typeof file.path === 'string' && typeof file.digest === 'string' &&
          /^[a-f0-9]{64}$/.test(file.digest))
        await this.previewPackage(plan, platform, adapter, file.path, file.digest)
    }
  }

  private async previewPackage(
    plan: Plan, platform: Platform, adapter: DeploymentAdapter, path: string, savedDigest?: string,
  ) {
    plan.files.delete(platform)
    plan.view.id = randomUUID()
    let metadata: PackageMetadata | undefined
    let cleanupFailed = false
    try {
      const staged = await stage(path, adapter, async source => {
        const hash = await digest(source)
        if (savedDigest && hash !== savedDigest) return
        return { metadata: await adapter.read(source), digest: hash }
      })
      cleanupFailed = !staged.cleanupConfirmed
      if (staged.value) {
        metadata = staged.value.metadata
        plan.files.set(platform, { path, digest: staged.value.digest })
      }
    } catch { /* Unreadable or ambiguous package. Other platforms keep their previews. */ }
    if (this.plan !== plan) return
    const key = packageKey(plan, platform)
    if (key && !savedDigest) {
      const matches = metadata && metadata.identifier === plan.view.rows.find(row => row.platform === platform)?.expected
      this.deps.packages!.set(key, matches ? plan.files.get(platform) : null)
    }
    for (const [index, row] of plan.view.rows.entries()) {
      if (row.platform !== platform || this.plan !== plan) continue
      row.file = basename(path)
      row.metadata = metadata
      row.cleanupFailed = cleanupFailed
      row.user = undefined
      const target = plan.targets[index]
      if (!metadata) row.status = savedDigest ? 'changed' : 'invalid'
      else if (!row.expected || metadata.identifier !== row.expected) row.status = 'mismatch'
      else {
        try {
          this.check(target)
          const inspection = await adapter.inspect(target, metadata)
          this.check(target)
          row.user = inspection.user
          row.status = inspection.status ?? 'ready'
        } catch {
          row.status = 'disconnected'
        }
      }
    }
  }

  private async run(plan: Plan) {
    plan.view.state = 'running'
    for (const [index, row] of plan.view.rows.entries()) {
      if (row.status !== 'ready') continue
      if (plan.cancelled) { row.status = 'cancelled'; continue }
      row.status = 'installing'
      const target = plan.targets[index]
      const adapter = this.deps.adapters[row.platform]!
      const file = plan.files.get(row.platform)!
      const metadata = row.metadata!
      try {
        const result = await stage<DeploymentRow['status']>(file.path, adapter, async source => {
          if (await digest(source) !== file.digest || metadata.identifier !== row.expected) return 'changed'
          const check = () => {
            if (plan.cancelled) throw Error('Deployment cancelled')
            this.check(target)
          }
          try { check() } catch { return plan.cancelled ? 'cancelled' : 'disconnected' }
          try {
            return await adapter.install({ target, source, metadata, user: row.user, check, cancelled: () => plan.cancelled })
          }
          catch { return 'unknown' }
        })
        row.status = result.value
        if (row.status === 'success' || row.status === 'unknown') {
          const checked = await this.readBack(target, row)
          row.installed = checked.installed
          if (row.status === 'success') row.status = checked.status
        }
        row.cleanupFailed ||= !result.cleanupConfirmed
      } catch { row.status = 'changed' }
    }
    plan.files.clear()
    plan.view.state = 'finished'
  }

  async handle(value: unknown): Promise<DeploymentResponse> {
    if (!isRecord(value)) return { error: 'invalid' }
    const plan = this.plan
    if (value.command === 'choose' || value.command === 'restore') {
      if (this.selecting || plan?.view.state === 'running') return { error: 'invalid' }
      this.selecting = true
      try {
        if (value.command === 'restore') {
          const next = this.create(value)
          this.plan = next
          await this.restore(next)
          return this.plan === next ? { preview: structuredClone(next.view) } : { error: 'expired' }
        }
        const platform = value.platform
        if (platform !== 'android' && platform !== 'harmony' && platform !== 'ios') return { error: 'invalid' }
        const adapter = this.deps.adapters[platform]
        const next = value.id === undefined ? this.create(value) : plan
        if (!next || (value.id !== undefined && value.id !== next.view.id) || next.view.state !== 'preview' ||
            !adapter || !next.targets.some(t => t.platform === platform)) return { error: 'invalid' }
        this.plan = next
        const path = await this.deps.choose(platform)
        if (path && this.plan === next) await this.previewPackage(next, platform, adapter, path)
        return this.plan === next ? { preview: structuredClone(next.view) } : { error: 'expired' }
      } catch { return { error: 'invalid' } }
      finally { this.selecting = false }
    }
    if (!plan || value.id !== plan.view.id || this.selecting) return { error: 'expired' }
    switch (value.command) {
      case 'confirm':
        if (plan.view.state !== 'preview' || !plan.view.rows.some(row => row.status === 'ready'))
          return { error: 'expired' }
        await this.run(plan)
        break
      case 'status': break
      case 'cancel':
        if (plan.view.state === 'running') plan.cancelled = true
        break
      case 'discard':
        this.reset()
        return {}
      default: return { error: 'invalid' }
    }
    return { preview: structuredClone(plan.view) }
  }
}
