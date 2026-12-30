// SPDX-License-Identifier: MIT
import type { HomeProject } from 'common/automation/desktopWorkflow'
import type { ITarget } from 'common/types'
import { deviceId } from 'common/deviceIdentity'
import { originalName } from '../devices/deviceProfiles'

export interface RecentDevice { id: string; name: string; mirroredAt?: number }
export interface Recents { devices: RecentDevice[]; projects: HomeProject[] }
const limit = 8
const key = 'homeRecents'
let writes = Promise.resolve()

export function sameProject(a: HomeProject, b: HomeProject) {
  return a.folder === b.folder && a.name === b.name
}

async function read(): Promise<Recents> {
  const saved = await main.getMainStore(key)
  const devices: RecentDevice[] = [], projects: HomeProject[] = []
  for (const item of Array.isArray(saved?.devices) ? saved.devices : []) {
    if (typeof item?.id === 'string' && /^(?:android\/android:|ios\/ios:|harmony\/)[\w.-]{1,128}$/.test(item.id) &&
        typeof item.name === 'string' && item.name.length <= 100 && !devices.some(row => row.id === item.id)) {
      const entry: RecentDevice = { id: item.id, name: item.name }
      if (Number.isSafeInteger(item.mirroredAt) && item.mirroredAt > 0) entry.mirroredAt = item.mirroredAt
      devices.push(entry)
    }
    if (devices.length === limit) break
  }
  for (const item of Array.isArray(saved?.projects) ? saved.projects : []) {
    if (typeof item?.name === 'string' && item.name && item.name.length <= 64 &&
        typeof item.folder === 'string' && item.folder.length <= 128 &&
        typeof item.version === 'string' && /^[a-f0-9]{64}$/.test(item.version) &&
        !projects.some(row => sameProject(row, item))) {
      projects.push({ name: item.name, folder: item.folder, version: item.version })
    }
    if (projects.length === limit) break
  }
  return { devices, projects }
}

// One main window owns the history. Serialize clicks and wait for earlier
// saves before opening Home, without ever using a failed read as empty history.
export async function readRecents() {
  await writes
  return read()
}

export function editRecents(edit: (old: Recents) => Recents) {
  const result = writes.then(async () => {
    const next = edit(await read())
    await main.setMainStore(key, next)
    return next
  })
  writes = result.then(() => {}, () => {})
  return result
}

export function rememberDevice(device: ITarget | undefined, targets: ITarget[] = [], mirrored = false) {
  if (!device || device.state !== 'ready') return
  const id = deviceId(device, targets)
  if (!id) return
  const entry: RecentDevice = { id, name: originalName(device).slice(0, 100) }
  void editRecents(old => {
    const time = mirrored ? Date.now() : old.devices.find(row => row.id === id)?.mirroredAt
    if (time) entry.mirroredAt = time
    return { ...old, devices: [entry, ...old.devices.filter(row => row.id !== id)].slice(0, limit) }
  }).catch(() => console.warn('Could not save recent device'))
}

export function rememberProject({ folder, name, version }: HomeProject) {
  const entry = { folder, name, version }
  void editRecents(old => ({
    ...old, projects: [entry, ...old.projects.filter(row => !sameProject(row, entry))].slice(0, limit),
  })).catch(() => console.warn('Could not save recent project'))
}
