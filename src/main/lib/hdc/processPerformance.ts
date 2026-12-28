// SPDX-License-Identifier: MIT
import type { HarmonyProcessSample, HarmonyProcessTarget } from 'common/harmonyPerformance'
import { bindHdcRoute, HdcConnectionChanged } from './base'
import { isHarmonyBundleName } from './bundleName'

function stat(text: string, pid: number) {
  // comm can contain spaces and ')'. The state is field 3, starttime field 22.
  const end = text.lastIndexOf(')')
  if (!text.startsWith(pid + ' (') || end < 0 || text.indexOf('\n') !== text.length - 1 ||
      !/^ [A-Za-z](?: -?\d+){19,}\n$/.test(text.slice(end + 1))) return
  const fields = text.slice(end + 2).split(' ')
  const start = fields[19].trimEnd()
  if (!/^\d+$/.test(start)) return
  return { start, exited: /^[ZXx]$/.test(fields[0]) }
}

function field(lines: string[], key: string) {
  const matches = lines.filter(line => line.startsWith(key + ':'))
  if (!matches.length) return
  return matches.length === 1 ? matches[0].slice(key.length + 1).trim() : ''
}

function parse(output: string, pid: number, name: string): HarmonyProcessSample {
  const parts = output.replaceAll('\r\n', '\n').split('\n#\n')
  const [first, status, argv, last, end] = parts
  if (parts.length !== 5 || end !== 'END') return { state: 'unavailable' }
  if (/(permission denied|operation not permitted)$/im.test(output)) return { state: 'denied' }
  // A device may hide status or cmdline while both stat reads still succeed.
  const missing = /no such (file or directory|process)$/im
  if (missing.test(first) || missing.test(last)) return { state: 'gone' }
  if (missing.test(status) || missing.test(argv)) return { state: 'unavailable' }
  const a = stat(first, pid), b = stat(last, pid)
  if (a?.exited || b?.exited) return { state: 'gone' }
  if (!a || !b || !/^[^\n]+\n$/.test(argv)) return { state: 'unavailable' }
  if (a.start !== b.start || argv !== name + '\n') return { state: 'changed' }

  const lines = status.split('\n')
  const tgid = field(lines, 'Tgid')
  if (field(lines, 'Pid') !== String(pid) || (tgid !== undefined && tgid !== String(pid))) return { state: 'unavailable' }
  const uid = /^(\d+)(?:[ \t]+\1){3}$/.exec(field(lines, 'Uid') ?? '')?.[1]
  const rss = /^(\d+)[ \t]+kB$/.exec(field(lines, 'VmRSS') ?? '')?.[1]
  if (!uid || Number(uid) > 0xffffffff || !rss || !Number.isSafeInteger(Number(rss))) return { state: 'unavailable' }
  return { state: 'ok', start: a.start, uid, rssKiB: Number(rss) }
}

export async function readHarmonyProcess(key: string, target: HarmonyProcessTarget,
  signal: AbortSignal): Promise<HarmonyProcessSample> {
  const { pid, name, bundle, generation } = target
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff ||
      !Number.isSafeInteger(generation) || generation <= 0 || !isHarmonyBundleName(bundle) ||
      typeof name !== 'string' || name.length > 512 ||
      (name !== bundle && !(name.startsWith(bundle + ':') && /^[\w.-]+$/.test(name.slice(bundle.length + 1))))) {
    return { state: 'unavailable' }
  }

  // Only a validated PID enters the shell. Keep other arguments on device,
  // replacing embedded newlines before turning the first NUL into a newline.
  const dir = '/proc/' + pid
  const command = [
    'cat ' + dir + '/stat 2>&1',
    'cat ' + dir + '/status 2>&1',
    '{ head -c 513 ' + dir + "/cmdline | tr '\\n\\r\\000' '??\\n' | head -n 1; } 2>&1",
    'cat ' + dir + '/stat 2>&1',
    'echo END',
  ].join("; printf '\\n#\\n'; ")
  try {
    const route = bindHdcRoute(key, generation)
    const output = await route.shell(command, signal)
    route.assertCurrent()
    signal.throwIfAborted()
    return parse(output, pid, name)
  } catch (error) {
    return { state: error instanceof HdcConnectionChanged ? 'changed' : 'unavailable' }
  }
}
