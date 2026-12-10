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
  const output = await read('bm dump -a')
  const bundles = output.trim().split('\n').slice(1).map(row => row.trim())
  return system ? bundles : bundles.filter(name => !isSystemBundle(name))
}
