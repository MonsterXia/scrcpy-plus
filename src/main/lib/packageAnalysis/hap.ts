// SPDX-License-Identifier: MIT
import type { PackageMetadata, PackageReport } from 'common/packageAnalysis'
import { assertUniqueJsonKeys } from '../deployment/hap'
import { isHarmonyBundleName } from '../hdc/bundleName'
import type { ScannedEntry } from './archive'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) && value.trim() === value
}

function number(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value)
  if (text(value) && /^\d{1,16}$/.test(value)) return value
}

function list(value: unknown): string[] | undefined {
  if (Array.isArray(value) && value.length <= 64 && value.every(text)) return value
}

// Keep the declaration's scope. A missing or unreadable list must never
// turn into evidence that a permission was removed in a later build.
function permissions(value: unknown): PackageMetadata['declarations'] {
  if (!Array.isArray(value)) return
  if (value.length > 1024) throw Error('limit')
  const result: NonNullable<PackageMetadata['declarations']> = []
  let length = 0
  for (const item of value) {
    if (!record(item) || !text(item.name)) return
    const details: string[] = []
    if (item.reason !== undefined) {
      if (!text(item.reason)) return
      details.push('reason=' + item.reason)
    }
    const scene = item.usedScene
    if (scene !== undefined) {
      if (!record(scene)) return
      if (scene.abilities !== undefined) {
        const abilities = list(scene.abilities)
        if (!abilities) return
        details.push('abilities=' + [...abilities].sort().join(', '))
      }
      if (scene.when !== undefined) {
        if (!text(scene.when)) return
        details.push('when=' + scene.when)
      }
    }
    const detail = details.join(' · ')
    length += item.name.length + detail.length
    if (length > 131072 || detail.length > 4096) throw Error('limit')
    result.push(detail ? { name: item.name, value: detail } : { name: item.name })
  }
  return result
}

export function parseHap(entries: ScannedEntry[]): Pick<PackageReport, 'metadata' | 'notice'> {
  const profile = entries.find(file => file.path === 'module.json')
  if (!profile) return {
    metadata: {}, notice: entries.some(file => file.path === 'config.json') ? 'legacy' : 'missing',
  }
  if (!profile.bytes) throw Error('Invalid HAP profile')
  const json = new TextDecoder('utf-8', { fatal: true }).decode(profile.bytes)
  const manifest: unknown = JSON.parse(json)
  assertUniqueJsonKeys(json)
  if (!record(manifest)) throw Error('Invalid HAP profile')
  const app = record(manifest.app) ? manifest.app : {}
  const module = record(manifest.module) ? manifest.module : {}
  const metadata: PackageMetadata = {
    identifier: isHarmonyBundleName(app.bundleName) ? app.bundleName : undefined,
    name: text(app.label) && !app.label.startsWith('$') ? app.label : undefined,
    version: text(app.versionName) ? app.versionName : undefined,
    versionCode: number(app.versionCode),
    minimum: number(app.minAPIVersion),
    target: number(app.targetAPIVersion),
    module: text(module.name) ? module.name : undefined,
    moduleType: text(module.type) ? module.type : undefined,
    devices: list(module.deviceTypes),
    declarations: permissions(module.requestPermissions),
  }
  return { metadata, notice: metadata.identifier && metadata.module ? undefined : 'incomplete' }
}

export function hapCategory(path: string) {
  if (path === 'resources.index' || path.startsWith('resources/')) return 'resources'
  if (path === 'module.json' || path === 'config.json' || path.startsWith('META-INF/')) return 'metadata'
  if (path.endsWith('.abc') || path.endsWith('.dex')) return 'code'
  if (path.startsWith('assets/')) return 'assets'
  return 'other'
}
