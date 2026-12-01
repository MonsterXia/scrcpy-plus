// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Client } from 'hdckit'

export type DeviceClient = Pick<Client, 'getTarget' | 'options'>

const execute = promisify(execFile)
const commandOptions = { timeout: 1800, maxBuffer: 8192, windowsHide: true }

// HDC records its server PID in the user's temp directory. The daemon's -s
// argument distinguishes its control socket from its device port forwards.
export function parseServerPort(command: string) {
  if (!/(?:^|\s)-m(?:\s|$)/.test(command)) return
  const address = /(?:^|\s)-s\s+"?([^"\s]+)"?(?=\s|$)/.exec(command)?.[1]
  if (!address) return
  const digits = address.replace(/^(?:127\.0\.0\.1|::ffff:127\.0\.0\.1|localhost|0\.0\.0\.0):/i, '')
  if (!/^\d{1,5}$/.test(digits)) return
  const port = Number(digits)
  if (port > 0 && port <= 65535) return port
}

let cached: { pid: string; port: number; checked: number } | undefined

export async function detectServerPort(): Promise<number | undefined> {
  try {
    const pid = (await readFile(path.join(os.tmpdir(), '.HDCServer.pid'), 'utf8')).trim()
    if (!/^[1-9]\d{0,9}$/.test(pid)) return
    if (pid === cached?.pid && Date.now() - cached.checked < 30_000) {
      process.kill(Number(pid), 0)
      return cached.port
    }
    let command: string
    if (process.platform === 'win32') {
      const script = [
        `$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid} AND Name = 'hdc.exe'"`,
        'if ($p -and (Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid).Sid -eq [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { $p.CommandLine }',
      ].join('\n')
      const result = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], commandOptions)
      command = result.stdout.trim()
    } else {
      const { stdout } = await execute('/bin/ps', ['-p', pid, '-o', 'uid=,ucomm=,args='], commandOptions)
      const row = /^(\d+)\s+hdc\s+(.+)$/.exec(stdout.trim())
      if (!row || Number(row[1]) !== process.getuid?.()) return
      command = row[2]
    }
    const port = parseServerPort(command)
    if (port) cached = { pid, port, checked: Date.now() }
    return port
  } catch {
    cached = undefined
    return undefined
  }
}
