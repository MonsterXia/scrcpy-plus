// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

// Separate from the operational download/notice pins. A routine update of
// those pins cannot extend the 2026-12-13 confirmation to other binaries.
// See docs/maintenance/harmony-native-audit.md#项目方确认.
const reviewed = {
  'harmony-host/members.json': '2e95cd3476f4316390f60e7b6353cb36068c6484bc87e851601d9e0533a4f1dc',
  'harmony-host/sdk.json': 'e436b36f845dab7567da27f6bfb097e02306900a0e9f83ee1378621c3f072ae9',
  'native-video/manifest.json': '2aa3d925be294c6a3b5d49d21c5fbe32eec87784d68d23b1d5752e18f004f120',
}

export async function isReviewedHarmonyRelease(root, hdc, agent) {
  const inputs = {}
  for (const [name, hash] of Object.entries(reviewed)) {
    const bytes = await readFile(path.join(root, 'vendor', name))
    if (createHash('sha256').update(bytes).digest('hex') !== hash) return false
    inputs[name] = JSON.parse(bytes)
  }
  const sdk = inputs['harmony-host/sdk.json']
  const { wheel } = inputs['native-video/manifest.json']
  return hdc.version === sdk.version && hdc.sha256 === sdk.targets[hdc.target]?.sha256 &&
    agent.version === '1.1.3' && agent.sha256 === wheel.sha256
}
