import { createHash } from 'node:crypto'
import { extractPinnedMembers } from './pinned-zip.mjs'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
export function extractNativeLibraries(archive, manifest, { allowSdk = false } = {}) {
  const digest = sha256(archive)
  const matches = pin => archive.length === pin.size && digest === pin.sha256
  const wheel = manifest.wheel && matches(manifest.wheel)
  const sdk = (allowSdk || !manifest.wheel) && matches(manifest)
  if (!wheel && !sdk) throw new Error('Native archive integrity check failed')
  // Keep the SDK entries stable. The desktop hashes libraries for device preferences.
  const member = entry => wheel ? manifest.wheel.prefix + entry.file : entry.entry
  const wanted = new Map(manifest.libraries.map(entry => [member(entry), entry]))
  if (!wanted.size || wanted.size !== manifest.libraries.length ||
      new Set(manifest.libraries.map(entry => entry.file.toLowerCase())).size !== wanted.size) {
    throw new Error('Missing or duplicate native library pin')
  }
  for (const entry of wanted.values()) {
    if (!/^[a-zA-Z0-9_.-]+\.so$/.test(entry.file)) throw new Error('Invalid native filename')
    if (!Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > 4 * 1024 * 1024) throw new Error('Invalid native library size')
  }
  return extractPinnedMembers(archive, wanted)
}
