// SPDX-License-Identifier: MIT
import type { Adb } from '@yume-chan/adb'
import type { AndroidProcessSample, AndroidProcessTarget, NetworkSnapshot } from 'common/androidPerformance'
import { readAndroidShell } from './androidShell'

function counter(text: string) {
  const n = Number(text)
  return /^\d+$/.test(text) && Number.isSafeInteger(n) ? n : undefined
}

function stat(text: string, pid: number) {
  // comm may contain spaces and parentheses. The state after it is field 3.
  const end = text.lastIndexOf(')')
  if (!text.startsWith(pid + ' (') || end < 0) return
  const fields = text.slice(end + 1).trim().split(/\s+/)
  const user = counter(fields[11]), system = counter(fields[12])
  if (user === undefined || system === undefined || counter(fields[19]) === undefined) return
  return { start: fields[19], ticks: user + system, exited: /^[ZXx]$/.test(fields[0]) }
}

// Only the selected UID's byte counters may leave the device. Other netstats
// tables include interface totals, historical buckets and tagged subsets.
function networkCommand(dir: string, uid: string) {
  return `if grep -q '^Uid:[[:space:]]*${uid}[[:space:]]' ${dir}/status && command -v awk >/dev/null; then
    { dumpsys -t 1 netstats 2>&1 && echo SCRCPY_NET_END; } | awk -v uid=${uid} '
      /Permission Denial|Permission denied|SecurityException/ { denied=1 }
      /^SCRCPY_NET_END$/ { complete=1 }
      /^ *mAppUidStatsMap: *$/ { header=1; next }
      header {
        active=($1=="uid" && $2=="rxBytes" && $3=="rxPackets" && $4=="txBytes" && $5=="txPackets" && NF==5)
        header=0
        next
      }
      active {
        if ($1 !~ /^[0-9]+$/) { active=0; next }
        if ($1==uid) {
          count++
          if (NF==5 && $2 ~ /^[0-9]+$/ && $3 ~ /^[0-9]+$/ && $4 ~ /^[0-9]+$/ && $5 ~ /^[0-9]+$/)
            result=$1 " " $2 " " $4
        }
      }
      END {
        if (denied) print "denied"
        else if (complete && count==1 && result) print result
      }'
  fi`
}

function networkSnapshot(text: string, uid: string): NetworkSnapshot {
  if (text === 'denied') return { state: 'denied' }
  const match = /^(\d+) (\d+) (\d+)$/.exec(text)
  if (match?.[1] === uid) {
    const rx = counter(match[2]), tx = counter(match[3])
    if (rx !== undefined && tx !== undefined) return { state: 'ok', uid, rx, tx }
  }
  return { state: 'unavailable' }
}

export async function readProcessSample(adb: Adb, target: AndroidProcessTarget,
  signal: AbortSignal, network = false): Promise<AndroidProcessSample> {
  const { pid, uid, user, name } = target
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff ||
      typeof user !== 'string' || counter(user) === undefined ||
      typeof uid !== 'string' || counter(uid) === undefined || Math.floor(Number(uid) / 100000) !== Number(user) ||
      typeof name !== 'string' || !name || name.length > 512) throw Error('Invalid process sample')
  // One bounded, read-only shell. Never interpolate a package or process name.
  const dir = '/proc/' + pid
  const command = [
    'am get-current-user', 'getconf CLK_TCK 2>/dev/null', 'cat /proc/uptime',
    'cat ' + dir + '/stat', 'cat ' + dir + '/status',
    "tr '\\000' '\\n' < " + dir + '/cmdline | head -n 1',
    ...(network ? [networkCommand(dir, uid)] : []),
    'cat ' + dir + '/stat', 'am get-current-user',
  ].join("; printf '\\n#\\n'; ")
  const result = await readAndroidShell(adb, command, 65536, 3000, signal)
  const parts = result.replaceAll('\r\n', '\n').split('\n#\n').map(s => s.trim())
  if (parts.length !== (network ? 9 : 8)) return { state: 'unavailable' }
  const bytes = network ? networkSnapshot(parts.splice(6, 1)[0], uid) : undefined
  const [before, frequency, time, first, status, argv, last, after] = parts
  if (!/^\d+$/.test(before) || !/^\d+$/.test(after)) return { state: 'unavailable' }
  if (before !== user || after !== user) return { state: 'changed' }
  const a = stat(first, pid), b = stat(last, pid)
  if (a?.exited || b?.exited || /No such (file|process)/i.test(first + last)) return { state: 'gone' }
  const owner = /^Uid:\s+(\d+)\b/m.exec(status)?.[1]
  if (!a || !b || !owner || !argv || /permission denied/i.test(argv)) return { state: 'unavailable' }
  if (a.start !== b.start || owner !== uid || argv !== name) return { state: 'changed' }
  const uptime = Number(/^(\d+(?:\.\d+)?)\s/.exec(time)?.[1])
  const rss = counter(/^VmRSS:\s+(\d+)\s+kB$/m.exec(status)?.[1] ?? '')
  return {
    state: 'ok', start: a.start, ticks: a.ticks, rss,
    ...(bytes && { network: bytes }),
    hz: counter(frequency) || undefined, uptime: Number.isFinite(uptime) ? uptime : undefined,
  }
}
