// SPDX-License-Identifier: MIT
import { readPlistFields } from '../deployment/ipa'

const fields = new Set([
  'CFBundleIdentifier', 'CFBundleDisplayName', 'CFBundleName', 'CFBundleShortVersionString',
  'CFBundleVersion', 'MinimumOSVersion', 'CFBundleExecutable',
])
const usage = /^(?:NS[A-Za-z0-9]+|NFCReader)UsageDescription(?:-[A-Za-z0-9]+)?(?:~[A-Za-z0-9]+)?$/

function text(value?: string, length = 1024) {
  if (value && value.length <= length && value.trim() === value &&
      !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return value
}

function purposes(values: Map<string, string | undefined>) {
  const list: { name: string; value?: string }[] = []
  for (const [name, field] of values) {
    if (!usage.test(name)) continue
    // Human-readable purpose strings can contain ordinary line breaks and
    // tabs. Keep their exact text, while still rejecting invisible controls.
    if (!field?.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(field.replace(/[\n\r\t]/g, ''))) return
    list.push({ name, value: field })
  }
  return list
}

export function parseInfo(bytes: Buffer) {
  const values = readPlistFields(bytes, key => fields.has(key) || usage.test(key))
  const identifier = text(values.get('CFBundleIdentifier'), 255)
  const executable = text(values.get('CFBundleExecutable'), 255)
  return {
    identifier: identifier && /^[a-z0-9][a-z0-9.-]*$/i.test(identifier) &&
      !identifier.includes('..') && !identifier.endsWith('.') ? identifier : undefined,
    name: text(values.get('CFBundleDisplayName')) ?? text(values.get('CFBundleName')),
    version: text(values.get('CFBundleShortVersionString')),
    versionCode: text(values.get('CFBundleVersion')),
    minimum: text(values.get('MinimumOSVersion')),
    executable: executable && !/[\\/:]/.test(executable) && executable !== '.' && executable !== '..'
      ? executable : undefined,
    declarations: purposes(values),
  }
}
