// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, link, lstat, mkdtemp, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { deviceFilePath, isDeviceFileName, type DeviceFileError, type DeviceFileRequest } from '../../../common/deviceFiles'
import { UnconfirmedProcessCleanup } from '../../../common/automation/protocol'
import { listShellDirectory } from '../../automation/adapters/directoryListing'

interface DeviceFileTransport {
  signal: AbortSignal
  shell: (command: string, signal?: AbortSignal) => Promise<string>
  send: (local: string, remote: string) => Promise<void>
  receive: (remote: string, local: string) => Promise<void>
}

export interface DeviceFileBackend extends DeviceFileTransport {
  moveWithoutReplacing(source: string, destination: string, staged?: boolean): Promise<void>
}

export class DeviceFileFailure extends Error {
  constructor(readonly code: DeviceFileError, readonly recoveryPath?: string) {
    super(code)
  }
}

export function validateDeviceFileRequest(input: unknown): DeviceFileRequest {
  if (!input || typeof input !== 'object') throw new DeviceFileFailure('invalid')
  const { op, path: remote, name, newName } = input as Record<string, unknown>
  if (typeof remote !== 'string' || !remote.startsWith('/') || Buffer.byteLength(remote) > 4095 ||
      (remote !== '/' && !remote.slice(1).split('/').every(isDeviceFileName))) {
    throw new DeviceFileFailure('invalid')
  }
  if (op === 'list' || op === 'upload') return { op, path: remote }
  if (isDeviceFileName(name)) {
    if (op === 'download' || op === 'delete' || op === 'mkdir') return { op, path: remote, name }
    if (op === 'rename' && isDeviceFileName(newName)) return { op, path: remote, name, newName }
  }
  throw new DeviceFileFailure('invalid')
}

function quote(value: string) {
  return "'" + value.replace(/'/g, "'\"'\"'") + "'"
}

function entryExists(quoted: string) {
  return `{ [ -e ${quoted} ] || [ -L ${quoted} ]; }`
}

const result = (value: string) => `printf 'SCRCPY_FILES:%s' ${value}`
const fail = (code: DeviceFileError) => `{ ${result(code)}; exit; }`

async function shellResult(backend: DeviceFileTransport, command: string, signal?: AbortSignal) {
  const output = (await backend.shell(command, signal)).trim()
  const value = /^SCRCPY_FILES:(\w+)$/.exec(output)?.[1]
  if (value === 'ok' || (value && /^\d+$/.test(value))) return value
  if (value === 'exists' || value === 'permission' || value === 'missing' ||
      value === 'notFile' || value === 'notEmpty' || value === 'renameUnsupported' ||
      value === 'renameRecovery' || value === 'incomplete') throw new DeviceFileFailure(value)
  throw new DeviceFileFailure('failed')
}

// link(2) publishes atomically where available. Android shared storage can
// reject hard links. The shell's noclobber creates a new file exclusively;
// FD 3 keeps writes bound to that file even if its pathname is later changed.
const publish = `publish() {
  [ ! -L "$1" ] && [ -f "$1" ] || { printf notFile; return; }
  if ln -T "$1" "$2" 2>/dev/null; then printf ok; return; fi
  ${entryExists('"$2"')} && { printf exists; return; }
  (
    set -C || exit 3
    (
      [ -f /proc/self/fd/3 ] || exit 3
      cat "$1" >&3 || exit 4
    ) 3>"$2"
  ) 2>/dev/null
  case $? in
    0) printf ok ;;
    4) printf incomplete ;;
    *) if ${entryExists('"$2"')}; then printf exists; else printf permission; fi ;;
  esac
}`

export function createDeviceFileBackend(transport: DeviceFileTransport): DeviceFileBackend {
  return {
    ...transport,
    async moveWithoutReplacing(source, destination, staged) {
      const from = quote(source)
      const to = quote(destination)
      if (staged) {
        transport.signal.throwIfAborted()
        await shellResult(transport, `${publish}
reply=$(publish ${from} ${to})
${result('"$reply"')}`, AbortSignal.timeout(120000))
        return
      }

      // Move into a private directory first. Removing the source after a copy
      // by its original name could otherwise remove a newly created file.
      const stage = deviceFilePath(path.posix.dirname(source), '.scrcpy-plus-rename-' + randomUUID())
      const staging = quote(stage)
      const saved = deviceFilePath(stage, 'original')
      const held = quote(saved)
      transport.signal.throwIfAborted()
      try {
        await shellResult(transport, `${publish}
${entryExists(from)} || ${fail('missing')}
[ ! -L ${from} ] && [ -f ${from} ] || ${fail('renameUnsupported')}
${entryExists(to)} && ${fail('exists')}
umask 077
mkdir ${staging} 2>/dev/null || ${fail('permission')}
if ! mv -T ${from} ${held} 2>/dev/null; then
  rmdir ${staging} 2>/dev/null
  ${fail('permission')}
fi
reply=$(publish ${held} ${to})
if [ "$reply" != ok ] && [ "$(publish ${held} ${from})" != ok ]; then
  ${fail('renameRecovery')}
fi
rm -f ${held}
rmdir ${staging} 2>/dev/null
${result('"$reply"')}`, AbortSignal.timeout(120000))
      } catch (error) {
        // An interrupted shell may already have moved the file into staging.
        // Report the recovery location when the outcome cannot be confirmed.
        if (!(error instanceof DeviceFileFailure) || error.code === 'renameRecovery' || error.code === 'failed') {
          throw new DeviceFileFailure('renameRecovery', saved)
        }
        throw error
      }
    },
  }
}

export function listDeviceFiles(backend: DeviceFileBackend, directory: string) {
  return listShellDirectory({ path: directory }, command => backend.shell(command))
}

export async function mutateDeviceFile(backend: DeviceFileBackend,
  request: Extract<DeviceFileRequest, { op: 'mkdir' | 'delete' | 'rename' }>) {
  const file = quote(deviceFilePath(request.path, request.name))
  if (request.op === 'rename') {
    await backend.moveWithoutReplacing(deviceFilePath(request.path, request.name), deviceFilePath(request.path, request.newName))
  } else if (request.op === 'mkdir') {
    await shellResult(backend, `${entryExists(file)} && ${fail('exists')}
mkdir ${file} 2>/dev/null && ${result('ok')} || ${fail('permission')}`)
  } else if (request.op === 'delete') {
    await shellResult(backend, `${entryExists(file)} || ${fail('missing')}
if [ -L ${file} ] || [ -f ${file} ]; then
  rm ${file} 2>/dev/null || ${fail('permission')}
elif [ -d ${file} ]; then
  for child in ${file}/* ${file}/.[!.]* ${file}/..?*; do
    ${entryExists('"$child"')} && ${fail('notEmpty')}
  done
  rmdir ${file} 2>/dev/null || ${fail('permission')}
else
  ${fail('notFile')}
fi
${result('ok')}`)
  }
}

export async function uploadDeviceFile(backend: DeviceFileBackend, directory: string, local: string) {
  const name = path.basename(local)
  const source = await stat(local, { bigint: true })
  if (!isDeviceFileName(name) || !source.isFile()) throw new DeviceFileFailure('invalid')
  const destination = quote(deviceFilePath(directory, name))
  const stage = deviceFilePath(directory, '.scrcpy-plus-' + randomUUID())
  const payload = deviceFilePath(stage, 'upload')
  const staging = quote(stage)
  let created = false
  let unconfirmed = false
  try {
    await shellResult(backend, `${entryExists(destination)} && ${fail('exists')}
umask 077
mkdir ${staging} 2>/dev/null && ${result('ok')} || ${fail('permission')}`, AbortSignal.timeout(5000))
    created = true
    backend.signal.throwIfAborted()
    await backend.send(local, payload)
    backend.signal.throwIfAborted()
    if (await regularFileSize(backend, quote(payload)) !== source.size.toString()) {
      throw new DeviceFileFailure('incomplete')
    }
    await backend.moveWithoutReplacing(payload, deviceFilePath(directory, name), true)
  } catch (error) {
    unconfirmed = error instanceof UnconfirmedProcessCleanup
    throw error
  } finally {
    // A failed transfer can leave bytes only under this request's staging directory.
    if (!unconfirmed) {
      const cleanup = created ? `rm -f ${quote(payload)}; rmdir ${staging}` : `rmdir ${staging}`
      await backend.shell(cleanup, AbortSignal.timeout(5000)).catch(() => {})
    }
  }
}

function regularFileSize(backend: DeviceFileBackend, file: string) {
  return shellResult(backend, `${entryExists(file)} || ${fail('missing')}
[ ! -L ${file} ] && [ -f ${file} ] || ${fail('notFile')}
[ -r ${file} ] || ${fail('permission')}
size=$(stat -c %s ${file}) || ${fail('failed')}
${result('"$size"')}`)
}

export async function downloadDeviceFile(backend: DeviceFileBackend, remote: string, local: string) {
  const size = await regularFileSize(backend, quote(remote))
  const temporary = await mkdtemp(path.join(path.dirname(local), '.scrcpy-plus-'))
  const staging = path.join(temporary, 'download')
  let unconfirmed = false
  try {
    await backend.receive(remote, staging)
    const received = await lstat(staging, { bigint: true })
    backend.signal.throwIfAborted()
    if (!received.isFile() || received.size.toString() !== size) throw new DeviceFileFailure('incomplete')
    try {
      await link(staging, local)
    } catch (error) {
      // Some writable volumes (including exFAT and FAT32) lack hard links.
      // COPYFILE_EXCL reserves the destination without replacing existing data.
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOTSUP' && code !== 'EOPNOTSUPP' && code !== 'ENOSYS' &&
          code !== 'EPERM' && code !== 'EXDEV' && code !== 'EINVAL') throw error
      backend.signal.throwIfAborted()
      await copyFile(staging, local, constants.COPYFILE_EXCL)
    }
  } catch (error) {
    unconfirmed = error instanceof UnconfirmedProcessCleanup
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new DeviceFileFailure('exists')
    throw error
  } finally {
    if (!unconfirmed) await rm(temporary, { recursive: true, force: true }).catch(() => {})
  }
}
