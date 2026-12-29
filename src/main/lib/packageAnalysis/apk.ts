// SPDX-License-Identifier: MIT
import { androidNamespace, manifestAttributes, noIndex, parseManifest, stringPool } from '../deployment/apk'

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid or unsupported APK metadata')
}

function text(value: string) {
  return value.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) ? value : undefined
}

// Read a simple TYPE_STRING from a default (unqualified) ResTable_type.
// Do not select a locale, follow aliases or attempt to render styled resources.
function defaultEntry(chunk: Buffer, index: number) {
  const header = chunk.readUInt16LE(2)
  const flags = chunk.readUInt8(9)
  const count = chunk.readUInt32LE(12)
  const start = chunk.readUInt32LE(16)
  const configSize = chunk.readUInt32LE(20)
  check(configSize >= 4 && 20 + configSize <= header && header <= start && start <= chunk.length)
  if (chunk.subarray(24, 20 + configSize).some(Boolean)) return
  if (flags & 1) return // Sparse types need a separate offset lookup.
  const short = !!(flags & 2)
  const width = short ? 2 : 4
  check(header + count * width <= start)
  if (index >= count) return
  const offset = short ? chunk.readUInt16LE(header + index * width) : chunk.readUInt32LE(header + index * width)
  if (offset === (short ? 0xffff : noIndex)) return
  const entry = start + (short ? 4 * offset : offset)
  const entryFlags = chunk.readUInt16LE(entry + 2)
  if (entryFlags & 1) return // Complex entry
  if (entryFlags & 8) return (entryFlags >>> 8) === 3 ? chunk.readUInt32LE(entry + 4) : undefined
  const size = chunk.readUInt16LE(entry)
  const value = entry + size
  check(size >= 8 && chunk.readUInt16LE(value) === 8)
  if (chunk[value + 3] === 3) return chunk.readUInt32LE(value + 4)
}

function defaultResource(table: Buffer | undefined, id: number) {
  if (!table || table.length > 16 * 1024 * 1024) return
  let remaining = 32768
  function* children(parent: Buffer) {
    for (let offset = parent.readUInt16LE(2); offset < parent.length;) {
      const header = parent.readUInt16LE(offset + 2)
      const size = parent.readUInt32LE(offset + 4)
      check(--remaining >= 0 && header >= 8 && size >= header && offset + size <= parent.length)
      yield parent.subarray(offset, offset + size)
      offset += size
    }
  }
  try {
    check(table.readUInt16LE(0) === 2 && table.readUInt16LE(2) >= 12 && table.readUInt32LE(4) === table.length)
    let stringAt: ReturnType<typeof stringPool> | undefined
    let index: number | undefined
    for (const chunk of children(table)) {
      const type = chunk.readUInt16LE(0)
      if (type === 1) {
        check(!stringAt)
        stringAt = stringPool(chunk)
      } else if (type === 0x200 && chunk.readUInt32LE(8) === (id >>> 24)) {
        const header = chunk.readUInt16LE(2)
        check(header >= 284)
        const typeOffset = header >= 288 ? chunk.readUInt32LE(284) : 0
        for (const part of children(chunk)) {
          if (part.readUInt16LE(0) !== 0x201 || part[8] + typeOffset !== ((id >>> 16) & 255)) continue
          const found = defaultEntry(part, id & 0xffff)
          if (found !== undefined) {
            check(index === undefined)
            index = found
          }
        }
      }
    }
    if (index !== undefined && stringAt) return text(stringAt(index))
  } catch {
    // Optional resources cannot invalidate, or silently replace, manifest data.
    return undefined
  }
}

const permissionTags = ['uses-permission', 'uses-permission-sdk-23', 'uses-permission-sdk-m']
const qualifiers = ['maxSdkVersion', 'usesPermissionFlags', 'requiredFeature', 'requiredNotFeature']

export function parseApk(xml: Buffer, resources?: Buffer) {
  check(xml.length <= 4 * 1024 * 1024)
  const declarations: { name: string; value?: string }[] = []
  const stack: bigint[] = []
  let readable = true
  const singletons = new Set<string>()
  let permissions = 0
  let name: string | undefined
  let versionLabel: string | undefined
  let minimum: string | undefined
  let nodes = 0
  let attributes = 0
  let output = 0
  const meta = parseManifest(xml, (element, stringAt, depth, closing) => {
    // Match both namespace and element string-pool indices.
    const key = element.readBigUInt64LE(0)
    if (closing) {
      check(stack.pop() === key)
      return
    }
    check(++nodes <= 32768 && depth < 128)
    stack.push(key)
    if (depth > 1 || element.readUInt32LE(0) !== noIndex) return
    const tag = stringAt(element.readUInt32LE(4))
    const permission = permissionTags.includes(tag)
    if (permission) check(++permissions <= 1024)
    else if (tag === 'uses-sdk' || tag === 'application') {
      check(!singletons.has(tag))
      singletons.add(tag)
    } else if (depth) return
    const names = new Set<string>()
    const values = new Map<string, string>()
    for (const attr of manifestAttributes(element, stringAt)) {
      check(++attributes <= 16384 && attr.size === 8)
      if (attr.namespace === noIndex || stringAt(attr.namespace) !== androidNamespace) continue
      const { name: field, data, type } = attr
      check(!names.has(field))
      names.add(field)
      const literal = () => type === 3 ? text(stringAt(data)) : undefined
      const number = type === 0x10 || type === 0x11 ? String(data) : undefined
      if (!depth && field === 'versionName' && type === 1) versionLabel = defaultResource(resources, data)
      if (tag === 'application' && field === 'label') name = type === 1 ? defaultResource(resources, data) : literal()
      if (tag === 'uses-sdk' && field === 'minSdkVersion') minimum = number ?? literal()
      if (permission && (field === 'name' || qualifiers.includes(field))) {
        const value = literal() ?? (field === 'name' ? undefined : number)
        if (value) values.set(field, value)
        else readable = false
      }
    }
    if (permission) {
      const permissionName = values.get('name')
      if (!permissionName) readable = false
      else {
        const details = tag === 'uses-permission' ? [] : [tag]
        for (const key of qualifiers) if (values.has(key)) details.push(key + '=' + values.get(key))
        const value = details.join(', ')
        output += permissionName.length + value.length
        check(output <= 131072)
        declarations.push(value ? { name: permissionName, value } : { name: permissionName })
      }
    }
  })
  return {
    identifier: meta.identifier, version: meta.version || versionLabel, versionCode: meta.versionCode,
    minimum, name, declarations: readable ? declarations : undefined,
  }
}
