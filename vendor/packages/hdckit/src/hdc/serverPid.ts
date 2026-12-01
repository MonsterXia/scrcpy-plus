// SPDX-License-Identifier: MIT
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function getLastPid(): Promise<number> {
  try {
    return Number(await readFile(join(tmpdir(), '.HDCServer.pid'), 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0
    throw error
  }
}
