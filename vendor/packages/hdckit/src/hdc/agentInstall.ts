// SPDX-License-Identifier: MIT
import type Target from './Target'
import { agentFile } from './agentCompatibility'

export async function replaceAgentFile(
  target: Pick<Target, 'sendFile'>,
  source: string,
  run: (command: string) => Promise<unknown>,
): Promise<void> {
  await run(`rm ${agentFile}`)
  await target.sendFile(source, agentFile)
}
