import assert from 'node:assert/strict'
import net from 'node:net'
import { once } from 'node:events'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import { closeOwnedApplication, runLiveProbe } from './live-probe-lifecycle.mjs'

const { Hdc } = createRequire(import.meta.url)('@scrcpy-plus/hdc-client')
const host = '127.0.0.1'
export const overviewCommands = ['shell param get', 'shell SP_daemon -deviceinfo', 'shell uname -a',
  'shell cat /proc/meminfo', 'shell hidumper -s RenderService -a screen']

// Pin every read to the same existing loopback server. The proxy never launches
// HDC. The empty binary also disables executable-based native capture warmup.
export async function openDiscoveryProxy(profile, report, upstreamPort = Number(process.env.OHOS_HDC_SERVER_PORT || 8710), { overview = false, observe } = {}) {
  assert.ok(Number.isInteger(upstreamPort) && upstreamPort > 0 && upstreamPort < 65536)
  await mkdir(path.join(profile, 'data'), { recursive: true })
  // Install the requested detail routing before opening the device picker.
  await writeFile(path.join(profile, 'data/main.json'), JSON.stringify({ panel: 'settings' }))
  const forbiddenBin = path.join(profile, 'forbidden-hdc.exe')
  // Existing empty file prevents fallback to bundled HDC and cannot start a server.
  await writeFile(forbiddenBin, '')
  await writeFile(path.join(profile, 'data/settings.json'), JSON.stringify({
    hdcPath: forbiddenBin, killHdcWhenExit: false, theme: 'light', language: 'zh-CN',
  }))
  const sockets = new Set()
  let fault
  report.blockedCommandCount = 0
  const commands = new Set(['alive', 'list targets', 'shell echo ready\n', 'shell param get'])
  const detailCommands = new Set(['shell echo ready\n', ...overviewCommands])
  const overviewRequests = []
  const allowed = overview ? [...commands, ...detailCommands] : [...commands]
  report.commands = Object.fromEntries(allowed.map(command => [command.trim(), 0]))
  function forward(downstream, detail) {
    const upstream = net.connect({ host, port: upstreamPort })
    const onCommand = observe?.({ downstream, upstream, detail })
    for (const socket of [downstream, upstream]) {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
      socket.on('error', () => { downstream.destroy(); upstream.destroy() })
    }
    downstream.on('close', () => upstream.destroy())
    upstream.pipe(downstream)
    let buffer = Buffer.alloc(0)
    let handshake = true
    let tracker = false
    downstream.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      while (buffer.length >= 4) {
        const length = buffer.readUInt32BE(0)
        if (length > 4096) {
          report.blockedCommandCount++
          downstream.destroy(); upstream.destroy(); return
        }
        if (buffer.length < length + 4) return
        const frame = buffer.subarray(0, length + 4)
        const body = frame.subarray(4)
        buffer = buffer.subarray(length + 4)
        if (handshake) {
          if (length !== 44 || body.subarray(0, 8).toString() !== 'OHOS HDC') {
            report.blockedCommandCount++
            downstream.destroy(); upstream.destroy(); return
          }
          handshake = false
          upstream.write(frame)
          continue
        }
        const command = body.toString()
        if (!(detail ? detailCommands : commands).has(command)) {
          // Never log an unapproved request or its possible private arguments.
          report.blockedCommandCount++
          downstream.destroy(); upstream.destroy(); return
        }
        report.commands[command.trim()]++
        if (command === 'alive') tracker = true
        onCommand?.(command, tracker)
        if (detail && overviewCommands.includes(command)) overviewRequests.push(command)
        const inject = detail ? fault?.command === command :
          !tracker && ((fault === 'enumeration' && command === 'list targets') ||
            (fault === 'parameters' && command === 'shell param get'))
        if (inject) {
          report.syntheticFault = true
          upstream.unpipe(downstream)
          upstream.destroy()
          if (detail) {
            const active = fault
            active.hits++
            downstream.once('close', () => { active.closed++ })
            // Leave this channel open until the production read times out.
            if (active.mode === 'stall') return
          }
          if (detail || fault === 'parameters') {
            const text = Buffer.from('[Fail]Failed to communicate with daemon.\n')
            const size = Buffer.alloc(4)
            size.writeUInt32BE(text.length)
            downstream.end(Buffer.concat([size, text]))
          } else downstream.end()
          return
        }
        upstream.write(frame)
      }
    })
  }
  const server = net.createServer(socket => forward(socket, false))
  const details = overview ? net.createServer(socket => forward(socket, true)) : undefined
  const servers = details ? [server, details] : [server]
  async function close() {
    const closed = [...sockets].map(socket => new Promise(resolve => {
      socket.once('close', resolve)
      socket.destroy()
    }))
    await Promise.all([...closed, ...servers.map(listener => new Promise(resolve => listener.close(resolve)))])
  }
  try {
    for (const listener of servers) {
      listener.listen(0, host)
      await once(listener, 'listening')
      assert.notEqual(listener.address().port, upstreamPort)
    }
  } catch (error) {
    await close()
    throw error
  }
  const port = server.address().port
  return {
    env: { ...process.env, SCRCPY_PLUS_PROFILE: profile, OHOS_HDC_SERVER_PORT: String(port) },
    overviewPort: details?.address().port, overviewRequests,
    inject(value) { fault = value },
    async parameters(key) {
      // Independent of the application's target parser. The client only needs
      // the same two read-only shell requests used by the application's scan.
      const target = Hdc.createClient({ host, port, bin: forbiddenBin }).getTarget(key)
      let timer
      try {
        const values = await Promise.race([
          target.getParameters(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Parameter verification timed out')), 15_000)
          }),
        ])
        const param = name => {
          assert.equal(typeof values[name], 'string', 'Missing target parameter ' + name)
          return values[name].trim()
        }
        return { name: param('const.product.name'), model: values['const.product.model']?.trim() || undefined,
          software: param('const.product.software.version'), api: param('const.ohos.apiversion') }
      } finally { clearTimeout(timer) }
    },
    close,
  }
}

export async function isolateOverview(application, page) {
  await page.locator('#panel-settings[aria-hidden="false"]').waitFor({ state: 'visible' })
  // Reading overview details would require commands outside the allowlist.
  // Discovery, the picker, selection persistence and target IPC remain real.
  await application.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('getDeviceOverview')
    ipcMain.handle('getDeviceOverview', () => ({}))
  })
}

export async function runDiscoveryProbe(report, launch, verify, timeoutMs = 60_000, options) {
  const parent = await realpath(os.tmpdir())
  let safeToRemove = true
  const result = await runLiveProbe({
    timeoutMs,
    async verify({ acquire, step }) {
      const profile = await acquire(() => mkdtemp(path.join(parent, 'scrcpy-targets-')), async directory => {
        assert.equal(path.dirname(directory), parent)
        if (!safeToRemove) {
          report.retainedProfile = true
          return
        }
        await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      })
      // Release in reverse order. Account for requests made during shutdown
      // before deciding whether the read-only verification succeeded.
      const proxy = await acquire(() => openDiscoveryProxy(profile, report, undefined, options), async current => {
        await current.close()
        assert.equal(report.blockedCommandCount, 0)
      })
      const application = await acquire(() => {
        safeToRemove = false
        return launch(profile, proxy.env)
      }, async owned => {
        // Playwright can dispose its process mapping as soon as close resolves.
        const child = owned.process()
        await closeOwnedApplication(owned)
        assert.equal(child.exitCode, 0)
        safeToRemove = true
      })
      await step(() => verify(application, proxy))
    },
  })
  if (!result.passed) throw result.errors[0]
}
