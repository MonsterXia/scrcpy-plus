// SPDX-License-Identifier: MIT
import type { PackageFile, PackageMetadata, PackageReport } from 'common/packageAnalysis'

type Change = 'added' | 'removed' | 'changed'
export interface FileChange {
  path: string
  change: Change
  before?: PackageFile
  after?: PackageFile
  delta: number
}

export interface DeclarationChange {
  name: string
  change: Change
  before?: string[]
  after?: string[]
}

function groupDeclarations(list: NonNullable<PackageMetadata['declarations']>) {
  const groups = new Map<string, string[]>()
  for (const { name, value } of list) {
    const items = groups.get(name) ?? []
    items.push(value ?? '')
    groups.set(name, items)
  }
  for (const values of groups.values()) values.sort()
  return groups
}

function equal(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

function compareDeclarations(left: PackageMetadata, right: PackageMetadata) {
  if (!left.declarations || !right.declarations) return
  const a = groupDeclarations(left.declarations)
  const b = groupDeclarations(right.declarations)
  const result: DeclarationChange[] = []
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const before = a.get(name)
    const after = b.get(name)
    if (!before || !after || !equal(before, after))
      result.push({ name, before, after, change: !before ? 'added' : !after ? 'removed' : 'changed' })
  }
  return result
}

function setChanges(before?: string[], after?: string[]) {
  if (!before || !after) return
  const a = new Set(before)
  const b = new Set(after)
  return [
    ...after.filter(name => !a.has(name)).map(name => ({ name, change: 'added' as const })),
    ...before.filter(name => !b.has(name)).map(name => ({ name, change: 'removed' as const })),
  ]
}

function contentGroups(files: PackageFile[]) {
  const groups = new Map<string, { paths: string[]; packed: number }>()
  for (const { path, digest, size, compressed } of files) {
    if (!size) continue
    const group = groups.get(digest) ?? { paths: [], packed: 0 }
    group.paths.push(path)
    group.packed += compressed
    groups.set(digest, group)
  }
  return groups
}

function duplicateChanges(left: PackageFile[], right: PackageFile[]) {
  const a = contentGroups(left)
  const b = contentGroups(right)
  const result: { digest: string; before: string[]; after: string[]; delta: number }[] = []
  for (const hash of new Set([...a.keys(), ...b.keys()])) {
    const before = a.get(hash)?.paths ?? []
    const after = b.get(hash)?.paths ?? []
    const delta = (b.get(hash)?.packed ?? 0) - (a.get(hash)?.packed ?? 0)
    if ((before.length > 1 || after.length > 1) && (!equal(before.sort(), after.sort()) || delta))
      result.push({ digest: hash, before, after, delta })
  }
  return result.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
}

export type DuplicateChange = ReturnType<typeof duplicateChanges>[number]

function fileChanges(left: PackageFile[], right: PackageFile[]) {
  const a = new Map(left.map(item => [item.path, item]))
  const b = new Map(right.map(item => [item.path, item]))
  const result: FileChange[] = []
  for (const path of new Set([...a.keys(), ...b.keys()])) {
    const before = a.get(path)
    const after = b.get(path)
    const delta = (after?.compressed ?? 0) - (before?.compressed ?? 0)
    if (!before || !after || delta || before.digest !== after.digest || before.size !== after.size)
      result.push({ path, before, after, delta, change: !before ? 'added' : !after ? 'removed' : 'changed' })
  }
  return result.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
}

// A missing extension plist cannot prove that the app stopped declaring any
// purpose. Compare only uniquely identified bundles on both sides.
function extensionChanges(left: PackageReport, right: PackageReport) {
  if (!left.extensions || !right.extensions) return
  const index = (items: NonNullable<PackageReport['extensions']>) => {
    const map = new Map<string, typeof items[number]>()
    for (const item of items) {
      const id = item.metadata.identifier
      if (!id || map.has(id)) return
      map.set(id, item)
    }
    return map
  }
  const a = index(left.extensions)
  const b = index(right.extensions)
  if (!a || !b) return
  return Array.from(new Set([...a.keys(), ...b.keys()]), identifier => {
    const before = a.get(identifier)
    const after = b.get(identifier)
    return {
      identifier, before, after,
      declarations: before && after ? compareDeclarations(before.metadata, after.metadata) : undefined,
      architectures: setChanges(before?.architectures, after?.architectures),
    }
  })
}

export function comparePackages(before: PackageReport, after: PackageReport) {
  if (before.format !== after.format) return { error: 'format' as const }
  if (!before.metadata.identifier || before.metadata.identifier !== after.metadata.identifier)
    return { error: 'identity' as const }
  if (before.format === 'hap' && before.metadata.module && after.metadata.module &&
      before.metadata.module !== after.metadata.module) return { error: 'module' as const }
  const files = fileChanges(before.files, after.files)
  const ipa = before.format === 'ipa'
  // APK and HAP architectures are a complete directory inventory. For IPA,
  // no readable header means unknown, not an empty set of architectures.
  const arch = (report: PackageReport) => ipa && !report.architectures.length ? undefined : report.architectures
  return {
    delta: after.size - before.size,
    packedDelta: files.reduce((sum, file) => sum + file.delta, 0),
    declarations: compareDeclarations(before.metadata, after.metadata),
    architectures: setChanges(arch(before), arch(after)),
    frameworks: setChanges(before.frameworks, after.frameworks),
    extensions: extensionChanges(before, after),
    files,
    duplicates: duplicateChanges(before.files, after.files),
  }
}
