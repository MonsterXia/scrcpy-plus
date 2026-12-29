// SPDX-License-Identifier: MIT
import { extname, isAbsolute } from 'node:path'
import type { AnalysisResult, PackageCategory } from 'common/packageAnalysis'
import { scanArchive } from './archive'
import { parseApk } from './apk'

const native = /^lib\/([^/]+)\/[^/]+\.so$/

function category(path: string): PackageCategory {
  if (native.test(path)) return 'library'
  if (path.startsWith('res/') || path === 'resources.arsc') return 'resources'
  if (path.startsWith('assets/')) return 'assets'
  if (path === 'AndroidManifest.xml' || path.startsWith('META-INF/')) return 'metadata'
  if (/^classes\d*\.dex$/.test(path)) return 'code'
  return 'other'
}

function capture(path: string, size: number) {
  if (path === 'AndroidManifest.xml') {
    if (size > 4 * 1024 * 1024) throw Error('limit')
    return size
  }
  if (path === 'resources.arsc' && size <= 16 * 1024 * 1024) return size
  return 0
}

export async function analyzePackage(file: string, signal: AbortSignal): Promise<AnalysisResult> {
  if (typeof file !== 'string' || !isAbsolute(file) || /^[\\/]{2}/.test(file) || extname(file).toLowerCase() !== '.apk')
    return { error: 'unsupported' }
  try {
    const { size, entries } = await scanArchive(file, signal, capture)
    signal.throwIfAborted()
    const xml = entries.find(item => item.path === 'AndroidManifest.xml')?.bytes
    if (!xml) return { error: 'invalid' }
    const metadata = parseApk(xml, entries.find(item => item.path === 'resources.arsc')?.bytes)
    const architectures = new Set<string>()
    const files = entries.map(({ path, size, compressed, digest }) => {
      const arch = native.exec(path)?.[1]
      if (arch) architectures.add(arch)
      return { path, size, compressed, digest, category: category(path) }
    })
    return { report: { format: 'apk', metadata, size, files, architectures: [...architectures].sort() } }
  } catch (error) {
    if (signal.aborted) return { error: 'cancelled' }
    return { error: error instanceof Error && error.message === 'limit' ? 'limit' : 'invalid' }
  }
}
