// SPDX-License-Identifier: MIT
export { getLastPid } from './serverPid'
export { readTargets } from './targetList'
import { readPorts as parseMappings } from './portMapping'

// The original deep entry permits callers to supply their own result typings.
export function readPorts(result: string, reverse = false): any {
  return parseMappings(result, reverse)
}
