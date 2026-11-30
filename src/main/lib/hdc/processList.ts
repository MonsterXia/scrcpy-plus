// SPDX-License-Identifier: MIT

export async function readProcessList(run: (command: string) => Promise<string>) {
  const output = await run('top -b -n 1 -o pid -o %cpu -o time+ -o res -o user -o name -o args')
  const lines = output.split('\n')
  const header = lines.findIndex(line => line.trimStart().startsWith('PID'))
  // Headerless replies historically expose only their final physical line.
  const body = header < 0 ? lines.slice(-1) : lines.slice(header + 1)
  const rows = []
  for (const line of body) {
    const text = line.trim()
    if (!text) continue
    const [pid, cpu = '', time = '', res = '', user = '', name = '', ...args] = text.split(/\s+/)
    rows.push({ pid, '%cpu': cpu, 'time+': time, res, user, name, args: args.join(' ') })
  }
  return rows
}
