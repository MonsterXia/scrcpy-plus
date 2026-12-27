// SPDX-License-Identifier: MIT
import type { IBundleInfo } from '../../../common/types'

// The public apps.info v1 response calls this field mainAbility on both
// platforms. Only the protocol adapter translates the desktop launch entry.
export function automationAppInfo({ launchEntry, ...info }: IBundleInfo) {
  return launchEntry === undefined ? info : { ...info, mainAbility: launchEntry }
}
