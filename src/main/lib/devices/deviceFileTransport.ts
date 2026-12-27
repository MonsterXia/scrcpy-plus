// SPDX-License-Identifier: MIT
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import type { Adb, AdbSync } from '@yume-chan/adb'
import { ReadableStream } from '@yume-chan/stream-extra'
import { UnconfirmedProcessCleanup } from 'common/automation/protocol'
import type { ITarget } from 'common/types'
import { bindHdcRoute } from '../hdc/base'
import { runFiniteShell } from '../hdc/finiteShell'
import { runHostCommand } from '../hdc/hostCommand'
import { AndroidConnectionChanged, withAndroidAdb } from './android'
import { onAndroidDisconnect } from './androidDisconnect'
import { closeAndroidChannel, readAndroidShell, waitForAndroidOperation } from './androidShell'
import { createDeviceFileBackend, DeviceFileFailure, type DeviceFileBackend } from './deviceFileOperations'

async function withSync(adb: Adb, signal: AbortSignal, transfer: (sync: AdbSync) => Promise<void>) {
  signal.throwIfAborted()
  const opening = adb.sync()
  let transferring: Promise<void> | undefined
  try {
    await waitForAndroidOperation(signal, () => {
      transferring = opening.then(sync => {
        signal.throwIfAborted()
        return transfer(sync)
      })
      return transferring
    })
  } finally {
    await closeAndroidChannel(async () => {
      await opening.then(sync => sync.dispose(), () => {})
      // Also wait for stream teardown before the caller removes staging.
      if (transferring) await transferring.catch(() => {})
    }).catch(() => {
      throw new UnconfirmedProcessCleanup('Android file transfer cleanup was not confirmed')
    })
  }
}

function androidBackend(adb: Adb, signal: AbortSignal, lifetime: AbortSignal): DeviceFileBackend {
  return createDeviceFileBackend({
    signal,
    shell: (command, scope) => readAndroidShell(adb, command, 1024 * 1024, scope === signal ? 600000 : scope ? 120000 : 12000,
      scope ? AbortSignal.any([scope, lifetime]) : signal),
    send: (local, remote) => withSync(adb, signal, async sync => {
      const source = createReadStream(local, { signal })
      try {
        await Promise.race([
          new Promise<never>((_resolve, reject) => source.once('error', reject)),
          sync.write({ filename: remote, permission: 0o644, file: ReadableStream.from<Uint8Array>(source) }),
        ])
      } finally {
        source.destroy()
      }
    }),
    receive: (remote, local) => withSync(adb, signal, sync =>
      pipeline(sync.read(remote), createWriteStream(local, { flags: 'wx', mode: 0o600, signal }), { signal })),
  })
}

interface TransferScope {
  signal: AbortSignal
  deadline: number
}

export interface DeviceFileConnection {
  generation?: number
  signal: AbortSignal
  backend(scope: TransferScope): DeviceFileBackend
}

export function withDeviceFileConnection<T>(
  target: ITarget, cancelled: AbortSignal, work: (connection: DeviceFileConnection) => Promise<T>,
) {
  if (target.platform === 'android') {
    const selected = target.connectionGeneration === undefined ? target.key :
      { key: target.key, connectionGeneration: target.connectionGeneration }
    return withAndroidAdb(selected, async (adb, lease) => {
      const disconnected = new AbortController()
      const release = onAndroidDisconnect(adb, () => disconnected.abort(new DeviceFileFailure('unavailable')))
      try {
        return await work({
          generation: lease.generation,
          signal: disconnected.signal,
          backend: request => androidBackend(adb,
            AbortSignal.any([request.signal, disconnected.signal]), disconnected.signal),
        })
      } finally {
        release()
      }
    }, cancelled, error => console.warn('Android file transport cleanup unconfirmed', error)).catch(error => {
      if (error instanceof AndroidConnectionChanged) throw new DeviceFileFailure('unavailable')
      throw error
    })
  }

  const route = target.connectionGeneration === undefined
    ? bindHdcRoute(target.key)
    : bindHdcRoute(target.key, target.connectionGeneration)
  return work({
    signal: route.signal,
    backend(request) {
      const signal = AbortSignal.any([route.signal, request.signal])
      const transfer = async (args: string[]) => {
        route.assertCurrent()
        // HDC joins argv into a string and reparses it. These path characters
        // cannot be represented reliably by every supported HDC client.
        if (args.some(argument => /["\p{Cc}]/u.test(argument))) throw new DeviceFileFailure('transferPath')
        const output = await runHostCommand(route.endpoint, target.key, ['file', ...args],
          { ...request, signal, clientId: 'desktop-files' })
        if (output.includes('E005008')) throw new DeviceFileFailure('permission')
        if (/\[Fail\]/i.test(output) || !/\bFileTransfer finish\b/i.test(output)) {
          throw new DeviceFileFailure('incomplete')
        }
        route.assertCurrent()
      }
      return createDeviceFileBackend({
        signal,
        shell(command, scope) {
          route.assertCurrent()
          return runFiniteShell(target.key, command, {
            ...route.endpoint,
            timeoutMs: scope === signal ? 600000 : scope ? 120000 : 12000,
            signal: scope ? AbortSignal.any([route.signal, scope]) : signal,
          })
        },
        send: (local, remote) => transfer(['send', local, remote]),
        receive: (remote, local) => transfer(['recv', remote, local]),
      })
    },
  })
}
