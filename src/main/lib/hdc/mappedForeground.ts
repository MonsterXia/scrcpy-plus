// SPDX-License-Identifier: MIT
import { waitForRead } from '../../automation/adapters/waitForRead'
import type { bindHdcRoute } from './base'
import type { CaptureUiDriver } from './captureDriver'
import { parseForegroundBundle, readForegroundBundle } from './foregroundBundle'
import { readHarmonyProcess } from './processPerformance'

type Route = ReturnType<typeof bindHdcRoute>

async function foreground(route: Route, signal: AbortSignal, recordsOnly = false) {
  let dump = ''
  const read = async (command: string) => {
    recordsOnly = command === 'aa dump -r'
    const reply = await route.shell(command + "; printf '\\nSCRCPY_TOP_EXIT:%s\\n' \"$?\"", signal)
    const exit = /\nSCRCPY_TOP_EXIT:0\s*$/.exec(reply)
    if (!exit) throw new Error('Foreground query failed')
    dump = reply.slice(0, exit.index)
    return dump
  }
  // Once this device proved that -a only lists missions, skip that dump
  // on every subsequent poll of the same route.
  const app = recordsOnly ? parseForegroundBundle(await read('aa dump -r')) : await readForegroundBundle(read)
  if (!app.pid || dump.match(/^[ \t]*state[ \t]+#FOREGROUND\b/gm)?.length !== 1)
    throw new Error('Foreground application is ambiguous')
  return { ...app, recordsOnly }
}

// Pin the first PID. Subsequent polls check UID and start time before
// rereading the foreground, since moving to the background need not exit.
export function bindMappedForeground(key: string, route: Route,
  driver: CaptureUiDriver, display: { width: number; height: number }) {
  let first: Awaited<ReturnType<typeof foreground>> | undefined
  return (cancel: AbortSignal, validate: () => void) => {
    const limit = 2500
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(limit)])
    const check = () => { signal.throwIfAborted(); validate() }
    return waitForRead({ clientId: 'mapped-keys', signal, deadline: Date.now() + limit }, async () => {
      check()
      const { name, pid, recordsOnly } = first ?? await foreground(route, signal)
      check()
      const process = await readHarmonyProcess(key, { generation: route.generation, bundle: name, name, pid }, signal)
      if (process.state !== 'ok') throw new Error('Foreground process is unavailable')
      check()
      const latest = await foreground(route, signal, recordsOnly)
      if (name !== latest.name || pid !== latest.pid) throw new Error('Foreground application changed')
      check()
      const size = await driver.getDisplaySize()
      check()
      if (size.width !== display.width || size.height !== display.height) throw new Error('Touch resolution changed')
      first ??= latest
      return { name, id: [name, pid, process.uid, process.start].join('/') }
    })
  }
}
