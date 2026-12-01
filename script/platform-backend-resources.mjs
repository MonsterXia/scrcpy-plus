import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
export async function validatePlatformBackends(directory) {
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'platform-backends.json'), 'utf8'))
  if (manifest.android?.version !== '3.3.3' || Object.keys(manifest).length !== 1)
    throw new Error('Unexpected platform backend manifest')
  const bytes = await fs.readFile(path.join(directory, 'android/scrcpy-server'))
  if (bytes.length !== manifest.android.size || createHash('sha256').update(bytes).digest('hex') !== manifest.android.sha256)
    throw new Error('Platform backend integrity failed: android')
  return manifest
}
