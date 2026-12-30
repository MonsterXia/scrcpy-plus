// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './phone'
import type { Workflow } from './workflow'
import type { SuiteItem, WorkflowSuite } from './workflowSuite'
import type { ProjectEnvironment } from './projectEnvironment'

export interface SuiteApp {
  device: string
  platform: PhonePlatform
  alias: string
  bundle: string
  version?: string
  androidUserId?: number
}

export interface SuiteChoice {
  item: SuiteItem
  index: number
  platform: PhonePlatform
  id?: string
  revision?: string
}

export interface SuiteSelection extends SuiteChoice {
  device: string
}

export interface EnvironmentCatalog {
  suite: WorkflowSuite
  cases: {
    item: SuiteItem
    script: Workflow
    effectiveVersion: string
    candidates: (Required<SuiteChoice> & { note: string })[]
  }[]
  choices: SuiteChoice[]
}

export interface EnvironmentReview {
  token: string
  apps: SuiteApp[]
  selections: SuiteSelection[]
}

export type EnvironmentCommand =
  | { command: 'environment-review-cancel'; token: string }
  | { command: 'environment-suite'; environment: ProjectEnvironment }
  | { command: 'environment-review'; environment: ProjectEnvironment; suite: WorkflowSuite
      devices: string[]; variableTargets: string[]; items: SuiteItem[]; choices: SuiteChoice[] }

export function sameItem(a: SuiteItem, b: SuiteItem) {
  return a.version === b.version && a.name === b.name && a.folder === b.folder
}
