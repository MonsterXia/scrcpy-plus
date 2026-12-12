// SPDX-License-Identifier: MIT
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { desktopInventory } from './desktop-inventory.mjs'
import { desktopMaterials, verifyMaterials } from './desktop-materials.mjs'
import { harmonyNativeNotices } from './harmony-native-notices.mjs'
import { vendorNotices } from './vendor-notices.mjs'
import { checkDesktopNotices } from './desktop-notice-check.mjs'

function groupRecords(records) {
  const groups = new Map()
  for (const { pkg, texts } of records) {
    const { name, version, license, source, integrity, modifications } = pkg
    const key = JSON.stringify([name, version, license, source, integrity, modifications, texts])
    if (!groups.has(key)) groups.set(key, { pkg: { ...pkg, locations: [], via: [] }, texts })
    const item = groups.get(key).pkg
    item.locations.push(pkg.directory)
    item.via = [...new Set([...item.via, ...pkg.via])].sort()
  }
  return [...groups.keys()].sort().map(key => groups.get(key))
}

export async function writeDesktopNotices(root, stage, target, { isolated = false } = {}) {
  const inventory = await desktopInventory(root, stage, target)
  const records = desktopMaterials(root, stage, inventory)
  verifyMaterials(root, records)
  const vendor = await vendorNotices(root, inventory, groupRecords(records))
  const native = await harmonyNativeNotices(root, ...target.split('-'))
  await writeFile(path.join(stage, 'THIRD_PARTY_NOTICES.txt'), vendor + '\n' + native)
  return checkDesktopNotices({ root, stage, target, isolated })
}
