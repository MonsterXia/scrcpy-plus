// SPDX-License-Identifier: MIT
import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import { shell } from './base'

const systemPrefixes = ['com.huawei.hmos', 'com.huawei.hms', 'com.huawei.msdp', 'com.ohos']
const systemNames = new Set([
  'ohos.global.systemres',
  'com.huawei.associateassistant',
  'com.huawei.batterycare',
  'com.huawei.shell_assistant',
  'com.usb.right',
])

export function isSystemBundle(name: string): boolean {
  return systemNames.has(name) || systemPrefixes.some(prefix => name.startsWith(prefix))
}

export async function getBundles(
  connectKey: string,
  system = true,
  context?: DeviceOperationContext,
  read = (command: string) => shell(connectKey, command, context),
): Promise<string[]> {
  const output = await read(`bm dump -a; printf '\\nSCRCPY_APP_EXIT:%s\\n' "$?"`)
  const status = /\nSCRCPY_APP_EXIT:0\r?\n?$/.exec(output)
  const listing = status && output.slice(0, status.index).trim()
  if (!listing ||
      /^\s*(?:\[Fail\]|\[E\d{6}\]|error:|failed(?:\s|$)|SCRCPY_APP_EXIT:)/im.test(listing)) {
    throw new Error('HarmonyOS application inventory was not confirmed')
  }
  const bundles = listing.split('\n').slice(1).map(row => row.trim())
  return system ? bundles : bundles.filter(name => !isSystemBundle(name))
}
