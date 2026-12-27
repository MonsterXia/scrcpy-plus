// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Client } from '@scrcpy-plus/hdc-client'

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

// Foreground servers can inherit the port from their own environment without
// putting it in argv. Inspect only listeners owned by that verified daemon.
async function listenerPorts(pid: string) {
  if (process.platform === 'win32') {
    const script = `Get-NetTCPConnection -State Listen -OwningProcess ${pid} | Where-Object { $_.LocalAddress -in '127.0.0.1', '::ffff:127.0.0.1', '0.0.0.0', '::' } | Select-Object -ExpandProperty LocalPort`
    const { stdout } = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], commandOptions)
    return stdout.trim().split(/\s+/).map(Number)
  }
  const { stdout } = await execute('/usr/sbin/lsof', ['-nP', '-a', '-p', pid, '-iTCP', '-sTCP:LISTEN', '-Fn'], commandOptions)
  return Array.from(stdout.matchAll(/^n(?:127\.0\.0\.1|\[::ffff:127\.0\.0\.1\]|\*):(\d+)$/gmi), match => Number(match[1]))
}

// A control socket sends a framed HDC greeting before the client writes.
// Device forwards can listen under the same PID. Never send them a command.
export function hasServerGreeting(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port })
    const timeout = setTimeout(() => finish(false), 400)
    function finish(matches: boolean) {
      clearTimeout(timeout)
      socket.destroy()
      resolve(matches)
    }
    socket.once('error', () => finish(false))
    socket.once('close', () => finish(false))
    socket.on('readable', () => {
      const prefix = socket.read(12)
      if (prefix) finish(prefix.length === 12 && [16, 44].includes(prefix.readUInt32BE(0)) && prefix.toString('utf8', 4) === 'OHOS HDC')
    })
  })
}

export async function resolveServerPort(command: string, listeners: () => Promise<number[]>) {
  if (!/(?:^|\s)-m(?:\s|$)/.test(command) || /(?:^|\s)-s(?:\s|$)/.test(command)) return parseServerPort(command)
  const ports = [...new Set(await listeners())].filter(port => Number.isInteger(port) && port > 0 && port <= 65535)
  const matches = await Promise.all(ports.map(hasServerGreeting))
  const servers = ports.filter((_, index) => matches[index])
  return servers.length === 1 ? servers[0] : undefined
}

interface ServiceIdentity {
  pid: string
  port: number
  checked: number
}

let cached: ServiceIdentity | undefined
let verified: ServiceIdentity | undefined

async function findLocalHdcServer(allowCache: boolean): Promise<ServiceIdentity | undefined> {
  try {
    const pid = (await readFile(path.join(os.tmpdir(), '.HDCServer.pid'), 'utf8')).trim()
    if (!/^[1-9]\d{0,9}$/.test(pid) || Number(pid) > 0x7fffffff) return
    if (allowCache && pid === cached?.pid && Date.now() - cached.checked < 30_000) {
      process.kill(Number(pid), 0)
      return cached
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
    const port = await resolveServerPort(command, () => listenerPorts(pid))
    if (port) return cached = { pid, port, checked: Date.now() }
  } catch {
    cached = undefined
  }
}

export async function detectServerPort(onServer?: (pid: string) => void) {
  const selected = await findLocalHdcServer(true)
  if (selected && onServer) {
    try {
      const recent = selected.pid === verified?.pid && selected.port === verified.port && Date.now() - verified.checked < 30000
      if (recent || ((await listenerPorts(selected.pid)).includes(selected.port) && await hasServerGreeting(selected.port))) {
        if (!recent) verified = { ...selected, checked: Date.now() }
        onServer(selected.pid)
      }
    } catch { /* Port selection can still work when the owner cannot be verified. */ }
  }
  return selected?.port
}

export async function stopLocalHdcServer(expectedPort: number) {
  // The PID file is shared by HDC services. Check its current owner and port,
  // bypassing discovery's cache, and signal only the PID that was checked.
  const selected = await findLocalHdcServer(false)
  if (selected?.port !== expectedPort) return false
  const listeners = await listenerPorts(selected.pid)
  if (!listeners.includes(expectedPort) || !(await hasServerGreeting(expectedPort))) return false
  try {
    process.kill(Number(selected.pid), 'SIGKILL')
    cached = undefined
    verified = undefined
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    return false
  }
}
