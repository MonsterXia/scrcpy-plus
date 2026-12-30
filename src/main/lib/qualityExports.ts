// SPDX-License-Identifier: MIT
import { lstat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { QualityExport } from 'common/problemReport'
import type { ToolDocument } from './hdc/toolDocument'

type Source = QualityExport['source']
const recent: { source: Source; at: number; path: string; identity: Promise<string | undefined> }[] = []

// Do not follow links, read the file or propagate filesystem errors containing a path.
async function identity(path: string) {
  try {
    const info = await lstat(path, { bigint: true })
    if (info.isFile()) return [info.dev, info.ino, info.size, info.mtimeNs].join('/')
  } catch { /* The destination may already have moved or become inaccessible. */ }
}

// Called only after a successful native save. Never persist or broadcast these paths.
export function rememberQualityExport(source: Source, path: string) {
  if (!isAbsolute(path)) return
  const index = recent.findIndex(item => item.path === path)
  if (index >= 0) recent.splice(index, 1)
  recent.unshift({ source, at: Date.now(), path, identity: identity(path) })
  recent.splice(5)
}

export async function getQualityExports({ signal }: ToolDocument, ...args: unknown[]): Promise<QualityExport[]> {
  if (args.length) throw Error('Unexpected report query')
  signal.throwIfAborted()
  const items = await Promise.all(recent.map(async ({ source, at, path, identity: saved }) => {
    const expected = await saved
    const available = expected !== undefined && expected === await identity(path)
    return { source, at, available }
  }))
  signal.throwIfAborted()
  return items
}
