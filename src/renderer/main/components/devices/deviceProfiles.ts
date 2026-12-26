// SPDX-License-Identifier: MIT
import { observable, runInAction } from 'mobx'
import type { ITarget } from 'common/types'
import { t } from 'common/util'
import { deviceId } from 'common/deviceIdentity'

export { deviceId }

export const aliasLength = 40
export interface Profile {
  id: string
  alias: string
  favorite: boolean
}

export function originalName(device: ITarget) {
  const platform = (device.platform || 'harmony').toLowerCase()
  const fallback = device.platform === 'android'
    ? /^usb:(.+):[^:]+:[^:]+$/.exec(device.connectionId ?? '')?.[1] : undefined
  for (const value of [device.name, device.model]) {
    const name = value?.trim()
    if (name && name !== device.key && name !== device.connectionId && name !== fallback && (platform === 'harmony' || name !== device.key.slice(platform.length + 1)) &&
        name.toLowerCase() !== (platform === 'harmony' ? 'harmonyos' : platform)) return name
  }
  return t('workspaceUnnamedDevice')
}

const profiles = observable.box<Profile[]>([], { deep: false })
let loaded: Promise<void> | undefined

export function loadProfiles() {
  return loaded ??= (async () => {
    const data = await main.getMainStore('deviceProfiles')
    if (!Array.isArray(data)) return
    const valid = data.filter(p => p && typeof p.id === 'string' && typeof p.alias === 'string' &&
      p.alias.length <= aliasLength && typeof p.favorite === 'boolean')
    runInAction(() => profiles.set(valid.map(({ id, alias, favorite }) => ({ id, alias, favorite }))))
  })().catch(error => { loaded = undefined; throw error })
}

export async function saveProfile(profile: Profile) {
  await loadProfiles()
  const next = profiles.get().filter(p => p.id !== profile.id)
  const alias = profile.alias.trim()
  if (alias.length > aliasLength) throw Error('Alias too long')
  if (alias || profile.favorite) next.push({ id: profile.id, alias, favorite: profile.favorite })
  await main.setMainStore('deviceProfiles', next)
  runInAction(() => profiles.set(next))
}

export function deviceLabels(targets: ITarget[]) {
  const items = targets.map(device => {
    const id = deviceId(device, targets)
    const profile = id ? profiles.get().find(p => p.id === id) : undefined
    const original = originalName(device)
    const alias = profile?.alias || ''
    return { device, id, original, alias, favorite: !!profile?.favorite, name: alias || original }
  })
  const used = new Set<string>()
  const visible = (value: string) => value.trim().replace(/\s+/g, ' ')
  return new Map(items.sort((a, b) => a.device.key < b.device.key ? -1 : a.device.key === b.device.key ? 0 : 1).map(item => {
    const { device, name, alias, original } = item
    const same = items.filter(i => i.device.platform === device.platform && visible(i.name) === visible(name))
    let number = same.length > 1 ? same.indexOf(item) + 1 : 0
    let label: string, detail: string
    const scope = device.platform + '/'
    do {
      label = number ? name + ' · ' + number : name
      detail = alias ? label + ' — ' + original : label
      number++
    } while (used.has(scope + visible(detail)))
    used.add(scope + visible(detail))
    return [device.key, { ...item, label, detail, duplicate: number > 1 }]
  }))
}
