// SPDX-License-Identifier: MIT
import { createServer, type AddressInfo } from 'node:net'
import type Target from './Target'
import type { IForward } from './command/forward'

export type ControlForward = (local: string, remote: string, check: () => void) => Promise<void>

export async function controlPort(
  target: Target, remotePort: number, check?: () => void, forward?: ControlForward,
): Promise<number> {
  const remote = 'tcp:' + remotePort
  const mappings: IForward[] = await target.listForwards()
  check?.()
  const existing = mappings.find(row => row.remote === remote)
  if (existing) {
    const digits = /^tcp:(\d+)$/.exec(existing.local)
    const port = digits ? Number(digits[1]) : 0
    if (port < 1 || port > 65535) throw new Error('Invalid UITest host port mapping')
    return port
  }

  // HDC must bind the port itself. Release our ephemeral socket before
  // publishing the mapping and propagate HDC's result if another owner wins.
  const port = await new Promise<number>((resolve, reject) => {
    const reservation = createServer()
    reservation.once('error', reject)
    reservation.listen(0, '127.0.0.1', () => {
      const { port } = reservation.address() as AddressInfo
      reservation.close(error => error ? reject(error) : resolve(port))
    })
  })
  check?.()
  const local = 'tcp:' + port
  if (forward && check) await forward(local, remote, check)
  else await target.forward(local, remote, check)
  check?.()
  return port
}
