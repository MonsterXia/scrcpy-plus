// SPDX-License-Identifier: MIT
const maxPid = 0x7fffffff // Linux pid_t is signed; out-of-range values are not process IDs.

export async function readDaemonPids(run: (command: string) => Promise<string>): Promise<string[]> {
  const output = (await run('pidof uitest')).trim()
  if (!output) return []

  const pids = output.split(/\s+/)
  if (pids.some(pid => !/^[1-9][0-9]*$/.test(pid) || Number(pid) > maxPid)) {
    throw new Error('UITest process inventory unconfirmed')
  }
  return pids
}
