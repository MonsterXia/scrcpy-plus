// SPDX-License-Identifier: MIT
// Local library references only. No script bodies, devices or run inputs.
export interface SuiteItem {
  folder: string
  name: string
  version: string
}

export interface WorkflowSuite {
  id: string
  name: string
  items: SuiteItem[]
}

export interface SuiteRun {
  id: string
  item: SuiteItem
  token?: string
  review?: string
  acknowledge?: true
}
