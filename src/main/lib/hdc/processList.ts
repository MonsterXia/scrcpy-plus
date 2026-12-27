// SPDX-License-Identifier: MIT
import type { DeviceProcess } from 'common/types'

const snapshotCommand = 'top -b -n 1 -o pid -o %cpu -o time+ -o res -o user -o name -o args'

export async function readProcessList(run: (command: string) => Promise<string>) {
  const output = await run(snapshotCommand)
  const lines = output.split('\n')
  const header = lines.findIndex(line => line.trimStart().startsWith('PID'))
  // Headerless replies historically expose only their final physical line.
  const body = header < 0 ? lines.slice(-1) : lines.slice(header + 1)
  const rows: DeviceProcess[] = []
  for (const line of body) {
    const text = line.trim()
    if (!text) continue
    const [pid, cpu = '', time = '', res = '', user = '', name = '', ...words] = text.split(/\s+/)
    const args = words.join(' ')
    if (args !== snapshotCommand) rows.push({ pid, '%cpu': cpu, 'time+': time, res, user, name, args })
  }
  return rows
}
