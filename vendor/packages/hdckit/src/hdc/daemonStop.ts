// SPDX-License-Identifier: MIT
import { readDaemonPids } from './daemonInventory'

export async function stopDaemon(run: (command: string) => Promise<string>): Promise<void> {
  const pids = await readDaemonPids(run)
  if (!pids.length) return
  await run(`kill -9 ${pids.join(' ')}`)
}
