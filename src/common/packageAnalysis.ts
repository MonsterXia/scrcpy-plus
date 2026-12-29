// SPDX-License-Identifier: MIT
export type PackageCategory = 'code' | 'library' | 'resources' | 'assets' | 'metadata' | 'other'

export interface PackageFile {
  path: string
  category: PackageCategory
  size: number
  compressed: number
  digest: string
  architectures?: string[]
}

export interface PackageMetadata {
  identifier?: string
  name?: string
  version?: string
  versionCode?: string
  minimum?: string
  target?: string
  module?: string
  moduleType?: string
  devices?: string[]
  executable?: string
  // Missing evidence is distinct from a parsed, empty list.
  declarations?: { name: string; value?: string }[]
}

export interface PackageReport {
  format: 'apk' | 'hap' | 'ipa'
  notice?: 'legacy' | 'missing' | 'incomplete' | 'ambiguous'
  appPath?: string
  extensions?: { path: string; metadata: PackageMetadata; architectures?: string[] }[]
  frameworks?: string[]
  metadata: PackageMetadata
  architectures: string[]
  size: number
  files: PackageFile[]
}

export type AnalysisError = 'invalid' | 'limit' | 'unsupported' | 'busy' | 'cancelled'
export type AnalysisResult = { report: PackageReport } | { error: AnalysisError }
export type AnalyzePackage<Source = File> = (id: string, file: Source) => Promise<AnalysisResult>
