// SPDX-License-Identifier: MIT
import { access, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function getLastPid(): Promise<number> {
  const file = join(tmpdir(), '.HDCServer.pid')
  try {
    await access(file)
  } catch {
    // Native HDC has no discoverable PID record at this location.
    return 0
  }
  try {
    return Number(await readFile(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0
    throw error
  }
}
