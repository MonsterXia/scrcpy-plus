// SPDX-License-Identifier: MIT
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rmdir, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { writeFileAtomically } from '../main/lib/writeFileAtomically'

interface RendererSocket {
  on(event: string, handler: (...args: any[]) => void): void
  write(data: Uint8Array | string, done?: (error?: Error | null) => void): boolean
}

export default {
  createServer(connected: (client: RendererSocket) => void) {
    // contextBridge can proxy functions on plain objects across the isolated worlds.
    const server = createServer(socket => connected({
      on(event, handler) { socket.on(event, handler) },
      write(data, done) { return socket.write(data, done) },
    }))
    return {
      listen(port: number) { server.listen(port) },
      close() { server.close() },
    }
  },
  existsSync,
  isDir: async (file: string) => (await stat(file)).isDirectory(),
  isEmptyDir: async (directory: string) => (await readdir(directory)).length === 0,
  mkdir,
  readFile,
  rmdir,
  tmpdir,
  writeFile,
  writeFileAtomically: (path: string, bytes: Uint8Array) => writeFileAtomically(path, bytes),
}
