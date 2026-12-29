// SPDX-License-Identifier: MIT
import type { PackageCategory, PackageFile } from 'common/packageAnalysis'

export function summarize(files: PackageFile[]) {
  const categories = new Map<PackageCategory, { size: number; compressed: number; count: number }>()
  const groups = new Map<string, PackageFile[]>()
  const largest = [...files].sort((a, b) => b.size - a.size || b.compressed - a.compressed)
  for (const file of largest) {
    const total = categories.get(file.category) ?? { size: 0, compressed: 0, count: 0 }
    total.size += file.size
    total.compressed += file.compressed
    total.count++
    categories.set(file.category, total)
    if (!file.size) continue
    const group = groups.get(file.digest)
    if (group) group.push(file)
    else groups.set(file.digest, [file])
  }
  const duplicates = [...groups.values()].filter(group => group.length > 1)
    .flatMap((group, i) => group.map(file => ({ file, number: i + 1 })))
  return {
    categories: [...categories].sort(([, a], [, b]) => b.size - a.size),
    libraries: largest.filter(file => file.category === 'library'),
    largest, duplicates,
  }
}
