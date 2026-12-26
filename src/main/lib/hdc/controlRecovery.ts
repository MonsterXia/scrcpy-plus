import { checkIdleControlSocket, checkIdleNativeSocket } from './nativeVideoRecovery'

interface Identity { pid: string; started: string }
const READ_BOOT = 'cat /proc/sys/kernel/random/boot_id'
const BOOT_ID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const READ_UPTIME = 'uptime -s'

// Some production devices deny boot_id. uptime -s reports the device's
// local boot time at whole-second precision. Treat it as a wall-clock tuple
// (never interpret it in the desktop time zone) and allow one rounding tick.
function bootMarkers(value: string) {
  if (BOOT_ID.test(value)) return [value]
  if (!/^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return []
  const ms = Date.parse(value.replace(' ', 'T') + 'Z')
  if (!Number.isFinite(ms)) return []
  const format = (delta: number) => new Date(ms + delta).toISOString().slice(0, 19).replace('T', ' ')
  return format(0) === value ? [value, format(-1000), format(1000)] : []
}

// Check again on the device after HDC transport setup. A launch requires
// both an absent original PID and no replacement, even with the same name.
function restartGuard(boot: string, { pid }: Identity, launching: boolean) {
  const allowed = bootMarkers(boot).map(marker => "'" + marker + "'").join('|')
  if (!allowed) throw new Error('UITest device identity unconfirmed')
  return `${checkIdleNativeSocket}
${checkIdleControlSocket}
marker=$(${BOOT_ID.test(boot) ? READ_BOOT : READ_UPTIME}) || exit 1
case "$marker" in ${allowed}) ;; *) exit 1;; esac
processes=$(ps -ef) || exit 1
first=1; found=0
while read -r user pid ppid cpu stime tty time command; do
  if [ "$first" = 1 ]; then
    case "$user" in UID|USER) ;; *) exit 1;; esac
    [ "$pid $ppid" = 'PID PPID' ] || exit 1
    first=0; continue
  fi
  case "$pid" in ''|*[!0-9]*) exit 1;; esac
  case "$ppid" in ''|*[!0-9]*) exit 1;; esac
  [ -n "$command" ] || exit 1
  if [ "$pid" = '${pid}' ]; then
    case "$command" in 'uitest start-daemon singleness'|'/system/bin/uitest start-daemon singleness') ;; *) exit 1;; esac
    found=$((found + 1))
  else
    case "$command" in 'uitest start-daemon '*|'/system/bin/uitest start-daemon '*|'sh -c uitest start-daemon '*|'/system/bin/sh -c uitest start-daemon '*) exit 1;; esac
  fi
done <<CONTROL_PS
$processes
CONTROL_PS
[ "$first" = 0 ] && [ "$found" = ${launching ? 0 : 1} ] || exit 1
check_unix '' absent && check_tcp tcp 8 && check_tcp tcp6 32 || exit 1
`
}

// Recovery is only for the control daemon observed by this application. A new
// process, another native extension or another TCP client must not be stopped.
export class ControlRecovery {
  private identity?: Identity
  private bootId?: string
  constructor(private run: (command: string, beforeWrite?: () => void) => Promise<string>) {}
  private async readInventory(command: string, kind: string) {
    const output = (await this.run(`${command} && echo CONTROL_READ_COMPLETE`)).trim()
    const marker = '\nCONTROL_READ_COMPLETE'
    if (!output.endsWith(marker)) throw new Error(`Control ${kind} inventory unconfirmed`)
    return output.slice(0, -marker.length).trim()
  }
  private async inspect(exclusive = false, gonePid?: string): Promise<Identity | undefined> {
    const processes = await this.readInventory('ps -ef', 'process')
    const [header, ...entries] = processes.split(/\r?\n/)
    if (!/^\s*(UID|USER)\s+PID\s+PPID\b/.test(header) ||
      entries.some(line => !/^\S+\s+\d+\s+\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S/.test(line.trim()))) {
      throw new Error('Control process inventory unconfirmed')
    }
    const fields = entries.map(line => line.trim().split(/\s+/))
    if (gonePid && fields.some(row => row[1] === gonePid)) throw new Error('Control process stop unconfirmed')
    const commands = fields.map(row => row.slice(7).join(' '))
    const daemon = /^(?:\/system\/bin\/)?uitest start-daemon singleness$/
    const rows = entries.filter((_, index) => daemon.test(commands[index]))
    if (exclusive && commands.some(cmd => /(?:^|\s)(?:\/system\/bin\/)?uitest start-daemon\b/.test(cmd) && !daemon.test(cmd))) {
      throw new Error('Another UITest process is present')
    }
    if (!rows.length) return
    if (rows.length !== 1) throw new Error('Control process is ambiguous')
    const pid = rows[0].trim().split(/\s+/)[1]
    if (!/^[1-9]\d*$/.test(pid) || Number(pid) <= 1 || Number(pid) > 0x7fffffff) throw new Error('Invalid control process')
    const stat = await this.run(`cat /proc/${pid}/stat`)
    const started = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)[19]
    if (!stat.startsWith(exclusive ? `${pid} (uitest) ` : `${pid} (`) || !/^\d+$/.test(started || '')) {
      throw new Error('Control process identity unconfirmed')
    }
    return { pid, started }
  }
  private async pin() {
    const boot = await this.readInventory(READ_BOOT, 'boot').catch(() => '')
    if (BOOT_ID.test(boot)) return boot
    const time = await this.readInventory(READ_UPTIME, 'boot').catch(() => '')
    return !BOOT_ID.test(time) && bootMarkers(time).length ? time : undefined
  }
  private async sameBoot(boot: string) {
    const current = await this.readInventory(BOOT_ID.test(boot) ? READ_BOOT : READ_UPTIME, 'boot')
    return bootMarkers(boot).includes(current)
  }
  async remember(pinBoot = false) {
    const identity = await this.inspect()
    this.bootId = pinBoot && identity ? await this.pin() : undefined
    this.identity = identity
  }
  private async connections(requireIdle = false) {
    let count = 0
    // A readable IPv4 table cannot prove that an unreadable IPv6 table has
    // no peers. Require each complete table and fail closed on unknown rows.
    for (const file of ['tcp', 'tcp6']) {
      const sockets = await this.readInventory(`cat /proc/net/${file}`, 'socket')
      const [header, ...entries] = sockets.split(/\r?\n/)
      const address = file === 'tcp' ? /^[\da-f]{8}:[\da-f]{4}$/i : /^[\da-f]{32}:[\da-f]{4}$/i
      if (!/^\s*sl\s+local_address\s+(?:rem|remote)_address\s+st\b/.test(header)) throw new Error('Control socket inventory unconfirmed')
      for (const line of entries) {
        const columns = line.trim().split(/\s+/)
        if (!/^\d+:$/.test(columns[0]) || !address.test(columns[1] || '') ||
          !address.test(columns[2] || '') || !/^[\da-f]{2}$/i.test(columns[3] || '')) {
          throw new Error('Control socket inventory unconfirmed')
        }
        // An on-device forward can also expose the client half of our
        // established connection. Only test both ends when requiring zero.
        if (!/:1F4C$/i.test(columns[1]) && !(requireIdle && /:1F4C$/i.test(columns[2]))) continue
        if (!/^0[1-9a-c]$/i.test(columns[3]) || ['02', '03', '0C'].includes(columns[3].toUpperCase())) {
          throw new Error('Control socket inventory unconfirmed')
        }
        if (columns[3] === '01') {
          if (!/:1F4C$/i.test(columns[1])) throw new Error('Control socket inventory unconfirmed')
          count++
        }
      }
    }
    return count
  }
  async verifyCaptureOwner(previous: ControlRecovery, expectedConnections: 0 | 1 = 1) {
    const recorded = previous.identity
    const matches = (id?: Identity) => recorded && id && recorded.pid === id.pid && recorded.started === id.started
    // A retry may first need to reconnect. Require no peers before opening
    // the new channel and only our connection before a daemon-wide stop.
    const boot = previous.bootId
    // A PID/start time pair alone cannot identify a daemon across USB routes.
    if (!recorded || (previous !== this && (!boot || recorded.started === '0')) ||
        !matches(this.identity) || await this.connections(expectedConnections === 0) !== expectedConnections ||
        !matches(await this.inspect())) {
      throw new Error('Retired JPEG capture ownership unconfirmed')
    }
    if (boot && (!this.bootId || !bootMarkers(boot).includes(this.bootId) || !await this.sameBoot(boot))) {
      throw new Error('Retired JPEG capture ownership unconfirmed')
    }
  }
  async reset(check = () => {}) {
    await this.stopRecorded(check)
  }
  // Called only by a foreground mirror holding the retired JPEG lease. Use
  // the new route for all commands, but never adopt its process as our own.
  async restartRetired(previous: ControlRecovery, check: () => void, socketFree: () => Promise<boolean>, exited: () => void) {
    const boot = previous.bootId
    if (!boot || !previous.identity || !await this.sameBoot(boot)) {
      throw new Error('UITest device identity unconfirmed')
    }
    this.identity = previous.identity
    check()
    if (!await socketFree()) throw new Error('Control recovery blocked by another native capture')
    await this.stopRecorded(check, boot)
    if (!await this.sameBoot(boot)) throw new Error('UITest device identity changed')
    check()
    exited()
    check()
    // Only relaunch the already installed daemon. No settings changes,
    // agent installation, or fallback to a broad process stop.
    const reply = await this.run(restartGuard(boot, previous.identity, true) +
      'uitest start-daemon singleness && echo CONTROL_RESTARTED', check)
    if (!/(?:^|\n)CONTROL_RESTARTED$/.test(reply.trim()) || /\[fail\]|\[e[0-9]{6}\]|permission denied/i.test(reply)) {
      throw new Error('UITest restart unconfirmed')
    }
    const started = await this.inspect(true)
    if (!started || (started.pid === this.identity.pid && started.started === this.identity.started) ||
        !await this.sameBoot(boot)) {
      throw new Error('UITest replacement identity unconfirmed')
    }
    check()
    this.identity = started
    this.bootId = boot
  }
  private async stopRecorded(check: () => void, boot?: string) {
    const previous = this.identity
    if (!previous) throw new Error('Control recovery requires a recorded process')
    const current = await this.inspect(!!boot)
    if (boot && !current) throw new Error('Original UITest process missing')
    if (!current) return // Its death, not a missing RPC reply, confirms release.
    if (current.pid !== previous.pid || current.started !== previous.started ||
        (boot && (current.started === '0' || !await this.sameBoot(boot)))) {
      throw new Error('Control service changed; refusing to stop a replacement')
    }
    if (await this.connections(true)) throw new Error('Control service is in use by another connection')
    // Recheck start time on-device immediately before signalling; a recycled
    // PID must never be interpreted as the daemon we previously observed.
    check()
    const guard = boot ? restartGuard(boot, previous, false) : ''
    const result = await this.run(guard + `stat=$(cat /proc/${current.pid}/stat) || exit 1
${boot ? `case "$stat" in '${current.pid} (uitest) '*) ;; *) exit 1;; esac` : ''}
rest=\${stat##*) }
set -- $rest
shift 19 || exit 1
[ "$1" = "${current.started}" ] || exit 1
kill -9 ${current.pid} && echo stopped`, check)
    if (result.trim() !== 'stopped') throw new Error('Control process stop unconfirmed')
    if (await this.inspect(!!boot, boot ? current.pid : undefined)) throw new Error('Control process stop unconfirmed')
  }
}
