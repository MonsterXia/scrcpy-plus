// SPDX-License-Identifier: MIT
import type { ITarget } from '../types'
import type { Workflow } from './workflow'

export type Platform = ITarget['platform']
export type PackageMetadata = { identifier: string; version: string; versionCode?: string }
export type InstallResult = 'success' | 'rejected' | 'signature' | 'unknown' | 'disconnected' | 'user-changed'
  | 'cancelled' | 'trust' | 'unavailable' | 'busy'
export interface DeploymentRow {
  key: string
  platform: Platform
  expected?: string
  file?: string
  metadata?: PackageMetadata
  installed?: PackageMetadata
  user?: string
  status: InstallResult | 'missing' | 'unsupported' | 'mismatch' | 'changed' | 'invalid' | 'ready' | 'installing'
  cleanupFailed?: boolean
}
export interface DeploymentPreview {
  id: string
  rows: DeploymentRow[]
  state: 'preview' | 'running' | 'finished'
}
interface DeploymentSelection {
  targets: ITarget[]
  project: NonNullable<Workflow['project']>
  app: string
}
export type DeploymentCommand =
  | (DeploymentSelection & { command: 'restore'; environment: string })
  | (DeploymentSelection & { command: 'choose'; platform: Platform; environment?: string })
  | { command: 'choose'; platform: Platform; id: string }
  | { command: 'confirm' | 'status' | 'cancel' | 'discard'; id: string }
export type DeploymentResponse = { preview?: DeploymentPreview; error?: 'invalid' | 'expired' }
export type IpcProjectDeployment = (value: DeploymentCommand) => Promise<DeploymentResponse>
