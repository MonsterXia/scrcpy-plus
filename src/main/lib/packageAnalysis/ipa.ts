// SPDX-License-Identifier: MIT
import { setImmediate } from 'node:timers/promises'
import type { PackageFile, PackageMetadata, PackageReport } from 'common/packageAnalysis'
import type { ScannedEntry } from './archive'
import { parseInfo } from './plist'
import { architectures } from './mach'

const appRoot = /^(Payload\/[^/]+\.app)\//i
const extensionRoot = /^(Payload\/[^/]+\.app\/PlugIns\/[^/]+\.appex)\//
const bundleFile = /^Payload\/[^/]+\.app\/(?:PlugIns\/[^/]+\.appex\/)?[^/]+$/
const framework = /^(Payload\/[^/]+\.app\/(?:PlugIns\/[^/]+\.appex\/)?Frameworks\/([^/]+)\.framework)\/(.+)$/

function library(path: string) {
  const match = framework.exec(path)
  return !!(match && match[2] === match[3]) || path.endsWith('.dylib')
}

// Only read prefixes into memory. The external executable name is known only
// after parsing the plist, which can be physically after the binary in the ZIP.
export function ipaCapture(path: string, size: number) {
  if (bundleFile.test(path)) {
    if (path.endsWith('/Info.plist')) return size <= 512 * 1024 ? size : 0
    return 4096
  }
  return library(path) ? 4096 : 0
}

export async function ipaReport(size: number, entries: ScannedEntry[], signal: AbortSignal): Promise<PackageReport> {
  const apps = new Set<string>()
  const plugins = new Set<string>()
  const frameworks = new Set<string>()
  const contents = new Map<string, ScannedEntry>()
  const executables = new Set<string>()
  for (const entry of entries) {
    contents.set(entry.path, entry)
    const app = appRoot.exec(entry.path)?.[1]
    const plugin = extensionRoot.exec(entry.path)?.[1]
    const folder = framework.exec(entry.path)?.[1]
    if (app) apps.add(app)
    if (plugin) plugins.add(plugin)
    if (folder) frameworks.add(folder)
  }
  if (plugins.size > 64) throw Error('limit')

  function bundle(path: string) {
    const bytes = contents.get(path + '/Info.plist')?.bytes
    let metadata: PackageMetadata = {}
    if (bytes) {
      try { metadata = parseInfo(bytes) }
      catch { /* A broken plist cannot supply evidence for this bundle. */ }
    }
    const name = metadata.executable
    const binary = name && contents.get(path + '/' + name)
    if (binary) executables.add(binary.path)
    return { path, metadata, architectures: binary ? architectures(binary.bytes, binary.size) : undefined }
  }

  const [candidate] = apps
  // Count directories, not just valid plists. A second incomplete app must
  // never turn the first app into an unambiguous comparison candidate.
  const app = apps.size === 1 && /^Payload\/[^/]+\.app$/.test(candidate) ? bundle(candidate) : undefined
  const extensions: NonNullable<PackageReport['extensions']> = []
  if (app) for (const path of plugins) {
    await setImmediate()
    signal.throwIfAborted()
    extensions.push(bundle(path))
  }
  const files = entries.map(({ path, size, compressed, digest, bytes }): PackageFile => {
    const item = { path, size, compressed, digest }
    if (executables.has(path)) return { ...item, category: 'code' }
    if (library(path)) return { ...item, category: 'library', architectures: architectures(bytes, size) }
    if (path.endsWith('/Info.plist') || path.endsWith('.mobileprovision') || path.includes('/_CodeSignature/'))
      return { ...item, category: 'metadata' }
    return { ...item, category: appRoot.test(path) ? 'resources' : 'other' }
  })
  const notice = apps.size > 1 ? 'ambiguous' : !app ? 'missing' :
    !app.metadata.identifier || !app.architectures ? 'incomplete' : undefined
  return {
    format: 'ipa', size, files, notice, appPath: app?.path, metadata: app?.metadata ?? {},
    architectures: app?.architectures ?? [], extensions: app ? extensions : undefined, frameworks: [...frameworks].sort(),
  }
}
