// SPDX-License-Identifier: MIT
import { isHarmonyBundleName } from '../hdc/bundleName'
import { readPackageEntry } from './packageEntry'

// After validating the JSON syntax, reject duplicate keys. A device parser
// might otherwise select a different app from the one shown in the preview.
export function assertUniqueJsonKeys(json: string) {
  const scopes: Set<string>[] = []
  for (const match of json.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === '{') {
      if (scopes.length >= 64) throw Error('Excessive metadata nesting')
      scopes.push(new Set())
    } else if (match[0] === '}') scopes.pop()
    else if (match[1]) {
      const key = JSON.parse(match[0].slice(0, -match[1].length))
      const keys = scopes[scopes.length - 1]
      if (keys.has(key)) throw Error('Duplicate metadata key')
      keys.add(key)
    }
  }
}

// Stage-model HAPs carry the compiled profile in one root module.json.
export async function readHap(file: string) {
  const bytes = await readPackageEntry(file, name => name === 'module.json')
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const manifest = JSON.parse(json)
  assertUniqueJsonKeys(json)
  const { bundleName, versionName, versionCode } = manifest.app
  if (!isHarmonyBundleName(bundleName) || typeof versionName !== 'string' ||
      !versionName || versionName.length > 255 || versionName.trim() !== versionName ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(versionName) || !Number.isSafeInteger(versionCode) || versionCode < 0)
    throw Error('Invalid HAP metadata')
  return { identifier: bundleName, version: versionName, versionCode: String(versionCode) }
}
