// SPDX-License-Identifier: MIT
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export async function writeFileAtomically(destination: string, data: string | Uint8Array, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const staging = await mkdtemp(path.join(path.dirname(destination), '.scrcpy-plus-export-'))
  try {
    const temporary = path.join(staging, 'export')
    await writeFile(temporary, data, { flag: 'wx', mode: 0o600, flush: true, signal })
    signal?.throwIfAborted()
    await rename(temporary, destination)
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}
