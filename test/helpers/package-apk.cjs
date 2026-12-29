// SPDX-License-Identifier: MIT
// Synthetic Android binary XML and a minimal default string resource.
const u16 = n => Buffer.from([n, n >>> 8])
const u32 = n => Buffer.from([n, n >>> 8, n >>> 16, n >>> 24])
const join = (...parts) => Buffer.concat(parts)
const empty = Buffer.alloc(0)
function chunk(type, header, ...body) {
  const bytes = join(header, ...body)
  return join(u16(type), u16(8 + header.length), u32(8 + bytes.length), bytes)
}

function pool(strings) {
  let size = 0
  const offsets = []
  const data = strings.map(value => {
    const entry = join(u16(value.length), Buffer.from(value, 'utf16le'), u16(0))
    offsets.push(u32(size))
    size += entry.length
    return entry
  })
  return chunk(1, join(u32(strings.length), u32(0), u32(0), u32(28 + strings.length * 4), u32(0)),
    ...offsets, ...data, Buffer.alloc((4 - size % 4) % 4))
}

function apkManifest({
  identifier = 'org.example.offline', version = '1.2', versionCode = 12,
  name = 'Demo', minimum = 24, permissions = ['android.permission.CAMERA'],
} = {}) {
  const strings = new Map()
  const ref = value => {
    if (!strings.has(value)) strings.set(value, strings.size)
    return u32(strings.get(value))
  }
  const android = ref('http://schemas.android.com/apk/res/android')
  function attribute(key, value) {
    const type = typeof value === 'string' ? 3 : typeof value === 'number' ? 0x10 : 1
    return join(key === 'package' ? u32(-1) : android, ref(key), u32(-1), u16(8), Buffer.from([0, type]),
      type === 3 ? ref(value) : u32(value.id ?? value))
  }
  const node = join(u32(1), u32(-1))
  function tag(name, fields, children = []) {
    const root = join(u32(-1), ref(name))
    const attrs = Object.entries(fields).filter(([, value]) => value != null).map(([k, v]) => attribute(k, v))
    return join(chunk(0x102, node, root, u16(20), u16(20), u16(attrs.length), Buffer.alloc(6), ...attrs),
      ...children, chunk(0x103, node, root))
  }
  const root = tag('manifest', { package: identifier, versionName: version, versionCode }, [
    tag('uses-sdk', { minSdkVersion: minimum }),
    ...permissions.map(value => {
      const { tag: type = 'uses-permission', ...attrs } = typeof value === 'string' ? { name: value } : value
      return tag(type, attrs)
    }),
    tag('application', { label: name }),
  ])
  const namespace = join(ref('android'), android)
  return chunk(3, empty, pool([...strings.keys()]), chunk(0x100, node, namespace), root, chunk(0x101, node, namespace))
}

function apkResources(label, { locale = 0, compact = false } = {}) {
  const entry = compact ? join(u16(0), u16(0x308), u32(0)) :
    join(u16(8), u16(0), u32(0), u16(8), Buffer.from([0, 3]), u32(0))
  const type = chunk(0x201, join(u32(1), u32(1), u32(36), u32(12), u32(0), u32(locale)), u32(0), entry)
  const app = chunk(0x200, join(u32(0x7f), Buffer.alloc(276)), type)
  return chunk(2, u32(1), pool([label]), app)
}
module.exports = { apkManifest, apkResources }
