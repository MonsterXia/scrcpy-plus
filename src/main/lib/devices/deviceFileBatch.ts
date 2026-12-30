// SPDX-License-Identifier: MIT
import type { BigIntStats } from 'node:fs'
import { lstat } from 'node:fs/promises'
import * as path from 'node:path'
import {
  deviceFilePath, isDeviceFileName, type DeviceFileBatch, type DeviceFileBatchItem,
  type DeviceFileBatchUpdate, type DeviceFileRequest, type DeviceFileResult,
} from '../../../common/deviceFiles'
import type { ITarget } from 'common/types'
import type { DeviceFileConnection } from './deviceFileTransport'
import {
  checkUploadDestination, DeviceFileFailure, downloadDeviceFile, listDeviceFiles, uploadDeviceFile,
} from './deviceFileOperations'

export type BatchRequest = Extract<DeviceFileRequest, { op: 'batchUpload' | 'batchDownload' }>
interface Context {
  media?: boolean
  target: ITarget
  connection: DeviceFileConnection
  signal: AbortSignal
  current: () => boolean
  stopping: () => boolean
  confirm: (batch: DeviceFileBatch) => Promise<void>
  update: (progress: Extract<DeviceFileBatchUpdate, { stage: 'progress' }>) => void
  recover: (error: Extract<DeviceFileResult, { status: 'error' }>) => void
}

export function saveName(name: string) {
  if (process.platform !== 'win32') return name
  const safe = name.replace(/[<>:"\\|?*]/g, '_').replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(safe) ? '_' + safe : safe || 'download'
}

async function mediaDestinationExists(context: Context, directory: string, name: string) {
  const timeout = AbortSignal.timeout(15000)
  const signal = AbortSignal.any([context.signal, timeout])
  const backend = context.connection.backend({ signal, deadline: Date.now() + 15000 })
  try {
    await checkUploadDestination(backend, directory, name)
    signal.throwIfAborted()
    return false
  } catch (cause) {
    context.signal.throwIfAborted()
    if (timeout.aborted) throw new DeviceFileFailure('timeout')
    if (cause instanceof DeviceFileFailure && cause.code === 'exists') return true
    throw cause
  }
}

async function prepare(request: BatchRequest, paths: string[], context: Context) {
  const { target, connection, signal } = context
  const batch: DeviceFileBatch = {
    direction: request.op === 'batchUpload' ? 'upload' : 'download',
    deviceKey: target.key, deviceLabel: target.name || target.key, path: request.path, items: [],
  }
  const sources = new Map<DeviceFileBatchItem, BigIntStats>()
  let destination: BigIntStats | undefined
  const unsupported = (local: string) => target.platform === 'harmony' && /["\p{Cc}]/u.test(request.path + local)
  if (request.op === 'batchUpload') {
    for (const local of paths) {
      signal.throwIfAborted()
      const name = path.basename(local)
      const item: DeviceFileBatchItem = { name, local, status: 'queued' }
      batch.items.push(item)
      try {
        if (!path.isAbsolute(local) || !isDeviceFileName(name)) throw new DeviceFileFailure('invalid')
        if (unsupported(local)) throw new DeviceFileFailure('transferPath')
        const source = await lstat(local, { bigint: true })
        if (!source.isFile()) throw new DeviceFileFailure('notFile')
        sources.set(item, source)
      } catch (cause) {
        item.status = 'skipped'
        item.error = cause instanceof DeviceFileFailure ? cause.code : 'permission'
      }
    }
    if (context.media) {
      const names = new Set<string>()
      for (const item of sources.keys()) {
        signal.throwIfAborted()
        if (!context.current()) throw new DeviceFileFailure('unavailable')
        if (names.has(item.name) || await mediaDestinationExists(context, request.path, item.name)) {
          item.status = 'skipped'
          item.error = 'exists'
        }
        names.add(item.name)
      }
    }
  } else {
    const [directory] = paths
    if (!path.isAbsolute(directory)) throw new DeviceFileFailure('invalid')
    destination = await lstat(directory, { bigint: true }).catch(() => undefined)
    if (!destination?.isDirectory()) throw new DeviceFileFailure('localFolderChanged')
    const backend = connection.backend({
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), deadline: Date.now() + 15000,
    })
    const entries = await listDeviceFiles(backend, request.path)
    const kinds = new Map(entries.map(entry => [entry.name, entry.kind]))
    for (const name of request.names) {
      // Device names must never escape the chosen directory or alias a Windows
      // device, alternate stream or another sanitized name.
      const safe = isDeviceFileName(name) && name === path.basename(name) && name === saveName(name)
      const local = safe ? path.join(directory, name) : directory
      const error = !safe ? 'invalid' : !kinds.has(name) ? 'missing' : kinds.get(name) !== 'file' ? 'notFile' :
        unsupported(local) ? 'transferPath' : undefined
      batch.items.push({ name, local, status: error ? 'skipped' : 'queued', error })
    }
  }
  return { batch, sources, destination }
}

// Keep one lease from the native picker through the last item's publication.
// Each item gets an independent deadline and uses the single-file staging path.
export async function runDeviceFileBatch(request: BatchRequest, paths: string[], context: Context): Promise<DeviceFileResult> {
  const { connection, signal, current, stopping } = context
  const { batch, sources, destination } = await prepare(request, paths, context)
  signal.throwIfAborted()
  if (!current()) throw new DeviceFileFailure('unavailable')
  if (batch.items.some(row => row.status === 'queued' || (context.media && row.error === 'exists'))) {
    await context.confirm(batch)
  }
  let disconnected = false
  for (const [index, item] of batch.items.entries()) {
    if (item.status !== 'queued') continue
    disconnected ||= signal.aborted || !current()
    if (stopping() || disconnected) {
      item.status = 'skipped'
      item.error = stopping() ? 'cancelled' : 'unavailable'
      continue
    }
    const timeout = AbortSignal.timeout(600000)
    const transfer = AbortSignal.any([signal, timeout])
    let committing = false
    const phase = (status: 'transfer' | 'committing') => {
      transfer.throwIfAborted()
      if (!current()) {
        disconnected = true
        throw new DeviceFileFailure('unavailable')
      }
      committing = status === 'committing'
      item.status = status
      context.update({ stage: 'progress', index, item: { ...item } })
    }
    try {
      phase('transfer')
      const backend = connection.backend({ signal: transfer, deadline: Date.now() + 600000 })
      const commit = () => phase('committing')
      if (request.op === 'batchUpload') {
        await uploadDeviceFile(backend, request.path, item.local, commit, sources.get(item), context.media ? current : undefined)
      } else {
        await downloadDeviceFile(backend, deviceFilePath(request.path, item.name), item.local, commit, destination)
      }
      item.status = 'done'
    } catch (cause) {
      const error = cause instanceof DeviceFileFailure ? cause : new DeviceFileFailure('failed')
      if (error.recoveryPath) {
        item.status = 'recovery'
        item.error = error.code
        item.recoveryPath = error.recoveryPath
        context.recover({ status: 'error', error: error.code, recoveryPath: error.recoveryPath })
      } else if (committing) {
        // A cancellation during publication cannot change its actual outcome.
        item.status = 'failed'
        item.error = error.code
      } else if (stopping()) {
        item.status = 'skipped'
        item.error = 'cancelled'
      } else {
        item.status = 'failed'
        item.error = signal.aborted ? 'unavailable' : timeout.aborted ? 'timeout' : error.code
      }
    }
    context.update({ stage: 'progress', index, item: { ...item } })
  }
  return { status: 'batch', batch }
}
