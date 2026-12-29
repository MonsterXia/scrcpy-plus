// SPDX-License-Identifier: MIT
import { extname, isAbsolute } from 'node:path'
import type { AnalysisResult, PackageCategory } from 'common/packageAnalysis'
import { scanArchive, type ScannedEntry } from './archive'
import { parseApk } from './apk'
import { hapCategory, parseHap } from './hap'
import { ipaCapture, ipaReport } from './ipa'

function apkCategory(path: string): PackageCategory {
  if (path.startsWith('res/') || path === 'resources.arsc') return 'resources'
  if (path.startsWith('assets/')) return 'assets'
  if (path === 'AndroidManifest.xml' || path.startsWith('META-INF/')) return 'metadata'
  if (/^classes\d*\.dex$/.test(path)) return 'code'
  return 'other'
}

function capture(format: string, path: string, size: number) {
  if (path === (format === 'apk' ? 'AndroidManifest.xml' : 'module.json')) {
    if (size > 4 * 1024 * 1024) throw Error('limit')
    return size
  }
  if (format === 'apk' && path === 'resources.arsc' && size <= 16 * 1024 * 1024) return size
  return 0
}

function apkDetails(entries: ScannedEntry[]) {
  const xml = entries.find(item => item.path === 'AndroidManifest.xml')?.bytes
  if (!xml) throw Error('Missing manifest')
  return { metadata: parseApk(xml, entries.find(item => item.path === 'resources.arsc')?.bytes) }
}

export async function analyzePackage(file: string, signal: AbortSignal): Promise<AnalysisResult> {
  if (typeof file !== 'string' || !isAbsolute(file) || /^[\\/]{2}/.test(file))
    return { error: 'unsupported' }
  const format = extname(file).slice(1).toLowerCase()
  if (format !== 'apk' && format !== 'hap' && format !== 'ipa') return { error: 'unsupported' }
  try {
    const { size, entries } = await scanArchive(file, signal,
      format === 'ipa' ? ipaCapture : (path, length) => capture(format, path, length))
    signal.throwIfAborted()
    if (format === 'ipa') return { report: await ipaReport(size, entries, signal) }
    const details = format === 'apk' ? apkDetails(entries) : parseHap(entries)
    const native = format === 'apk' ? /^lib\/([^/]+)\/[^/]+\.so$/ : /^libs\/([^/]+)\/[^/]+\.so$/
    const category = format === 'apk' ? apkCategory : hapCategory
    const architectures = new Set<string>()
    const files = entries.map(({ path, size, compressed, digest }) => {
      const arch = native.exec(path)?.[1]
      if (arch) architectures.add(arch)
      const kind: PackageCategory = arch ? 'library' : category(path)
      return { path, size, compressed, digest, category: kind }
    })
    return { report: { format, ...details, size, files, architectures: [...architectures].sort() } }
  } catch (error) {
    if (signal.aborted) return { error: 'cancelled' }
    return { error: error instanceof Error && error.message === 'limit' ? 'limit' : 'invalid' }
  }
}
