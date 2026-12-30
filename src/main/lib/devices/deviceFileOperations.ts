// SPDX-License-Identifier: MIT
import { createReadStream, type BigIntStats } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdtemp, rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { deviceFilePath, isDeviceFileName, type DeviceFileError, type DeviceFileRequest } from '../../../common/deviceFiles'
import { UnconfirmedProcessCleanup } from '../../../common/automation/protocol'
import { HostFilePublishError, publishDownloadedFile } from '../../../common/hostFilePublish'
import { listDeviceShellDirectory, ShellDirectoryFailure } from '../../automation/adapters/directoryListing'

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
  const { op, path: remote, name, newName, names } = input as Record<string, unknown>
  if (typeof remote !== 'string' || !remote.startsWith('/') || Buffer.byteLength(remote) > 4095 ||
      (remote !== '/' && !remote.slice(1).split('/').every(isDeviceFileName))) {
    throw new DeviceFileFailure('invalid')
  }
  if (op === 'list' || op === 'upload' || op === 'batchUpload') return { op, path: remote }
  if (op === 'batchDownload' && Array.isArray(names) && names.length && names.every(value => typeof value === 'string')) {
    return { op, path: remote, names }
  }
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
  if (value === 'ok' || (value && /^[a-f0-9]{64}$/.test(value))) return value
  if (value === 'exists' || value === 'permission' || value === 'missing' ||
      value === 'directoryMissing' || value === 'notDirectory' ||
      value === 'notFile' || value === 'notEmpty' || value === 'renameUnsupported' ||
      value === 'digestUnsupported' || value === 'cleanupFailed' || value === 'renameRecovery' || value === 'incomplete' ||
      value === 'publishUnsupported' || value === 'publishRecovery') throw new DeviceFileFailure(value)
  throw new DeviceFileFailure('failed')
}

// link(2) publishes atomically where available. Android shared storage can
// reject hard links. The shell's noclobber creates a new file exclusively;
// The open output descriptor keeps writes bound to this file if its name changes.
const publish = `fallback_available() {
  ( [ "$1" -ef /proc/self/fd/0 ] ) 2>/dev/null <"$1"
}
publish() {
  [ ! -L "$1" ] && [ -f "$1" ] || { printf notFile; return; }
  if ln -T "$1" "$2" 2>/dev/null; then printf ok; return; fi
  ${entryExists('"$2"')} && { printf exists; return; }
  # Some device shells cannot access descriptor identities. Check before
  # creating the requested name so an unsafe fallback leaves no file there.
  if ! fallback_available "$1"; then
    printf publishUnsupported; return
  fi
  (
    set -C || exit 3
    (
      outputFd=/proc/self/fd/1
      [ -f /proc/self/fd/1 ] || exit 5
      copied=0
      cat "$1" || copied=$?
      # Copying to an open descriptor can succeed even after another writer
      # replaces the pathname. Keep the source when the name cannot be verified.
      [ ! -L "$2" ] && [ "$2" -ef "$outputFd" ] || exit 5
      [ "$copied" -eq 0 ] && exit 0
      # Quarantine the partial output, then check its identity again. If
      # another writer replaced it in between, preserve that file as well.
      mv -T "$2" "$3" || exit 5
      [ ! -L "$3" ] && [ "$3" -ef "$outputFd" ] || exit 5
      rm -f "$3" || exit 5
      exit 4
    ) >"$2"
  ) 2>/dev/null
  case $? in
    0) printf ok ;;
    4) printf incomplete ;;
    5) printf publishRecovery ;;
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
        const stage = path.posix.dirname(source)
        const quarantine = quote(deviceFilePath(stage, 'partial'))
        try {
          await shellResult(transport, `${publish}
reply=$(publish ${from} ${to} ${quarantine})
${result('"$reply"')}`, AbortSignal.timeout(120000))
        } catch (error) {
          if (!(error instanceof DeviceFileFailure) || error.code === 'publishRecovery' || error.code === 'unavailable' || error.code === 'failed') {
            throw new DeviceFileFailure('publishRecovery', stage)
          }
          throw error
        }
        return
      }

      // Move into a private directory first. Removing the source after a copy
      // by its original name could otherwise remove a newly created file.
      const stage = deviceFilePath(path.posix.dirname(source), '.scrcpy-plus-rename-' + randomUUID())
      const staging = quote(stage)
      const saved = deviceFilePath(stage, 'original')
      const held = quote(saved)
      const quarantine = quote(deviceFilePath(stage, 'partial'))
      const restoreQuarantine = quote(deviceFilePath(stage, 'restore-partial'))
      const linkProbe = quote(deviceFilePath(stage, 'link-probe'))
      transport.signal.throwIfAborted()
      try {
        await shellResult(transport, `${publish}
${entryExists(from)} || ${fail('missing')}
[ ! -L ${from} ] && [ -f ${from} ] || ${fail('renameUnsupported')}
${entryExists(to)} && ${fail('exists')}
umask 077
mkdir ${staging} 2>/dev/null || ${fail('permission')}
if ! fallback_available ${from} &&
   ! (ln -T ${from} ${linkProbe} && rm -f ${linkProbe}) 2>/dev/null; then
  rmdir ${staging} 2>/dev/null
  ${fail('publishUnsupported')}
fi
if ! mv -T ${from} ${held} 2>/dev/null; then
  rmdir ${staging} 2>/dev/null
  ${fail('permission')}
fi
reply=$(publish ${held} ${to} ${quarantine})
if [ "$reply" = publishRecovery ] ||
   { [ "$reply" != ok ] && [ "$(publish ${held} ${from} ${restoreQuarantine})" != ok ]; }; then
  ${fail('renameRecovery')}
fi
rm -f ${held} && rmdir ${staging} 2>/dev/null || ${fail('cleanupFailed')}
${result('"$reply"')}`, AbortSignal.timeout(120000))
      } catch (error) {
        if (error instanceof DeviceFileFailure && error.code === 'cleanupFailed') throw new DeviceFileFailure('cleanupFailed', stage)
        // An interrupted shell may already have moved the file into staging.
        // Report the recovery location when the outcome cannot be confirmed.
        if (!(error instanceof DeviceFileFailure) || error.code === 'renameRecovery' || error.code === 'unavailable' || error.code === 'failed') {
          throw new DeviceFileFailure('renameRecovery', saved)
        }
        throw error
      }
    },
  }
}

export async function listDeviceFiles(backend: DeviceFileBackend, directory: string) {
  try {
    return await listDeviceShellDirectory(directory, command => backend.shell(command))
  } catch (error) {
    if (error instanceof ShellDirectoryFailure) throw new DeviceFileFailure(error.code)
    throw error
  }
}

export async function mutateDeviceFile(backend: DeviceFileBackend,
  request: Extract<DeviceFileRequest, { op: 'mkdir' | 'delete' | 'rename' }>, beginCommit = () => {}) {
  beginCommit()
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

function assertSource(expected: BigIntStats, actual: BigIntStats) {
  if (!actual.isFile() || expected.dev !== actual.dev || expected.ino !== actual.ino ||
      expected.ctimeNs !== actual.ctimeNs || expected.size !== actual.size) throw new DeviceFileFailure('incomplete')
}

// A preview must not create anything. The actual upload still checks for
// conflicts again at staging and uses exclusive publication after confirmation.
export async function checkUploadDestination(backend: DeviceFileBackend, directory: string, name: string) {
  const folder = quote(directory)
  const file = quote(deviceFilePath(directory, name))
  const status = await shellResult(backend, `[ -e ${folder} ] || ${fail('directoryMissing')}
[ -d ${folder} ] || ${fail('notDirectory')}
[ -w ${folder} ] && [ -x ${folder} ] || ${fail('permission')}
${entryExists(file)} && ${fail('exists')}
${result('ok')}`, backend.signal)
  if (status !== 'ok') throw new DeviceFileFailure('failed')
}

export async function uploadDeviceFile(backend: DeviceFileBackend, directory: string, local: string,
  beginCommit = () => {}, confirmed?: BigIntStats, mirrorCurrent?: () => boolean) {
  const name = path.basename(local)
  const source = await lstat(local, { bigint: true })
  if (!isDeviceFileName(name) || !source.isFile()) throw new DeviceFileFailure('invalid')
  if (confirmed) assertSource(confirmed, source)
  const destination = quote(deviceFilePath(directory, name))
  const stage = deviceFilePath(directory, '.scrcpy-plus-' + randomUUID())
  const payload = deviceFilePath(stage, 'upload')
  const staging = quote(stage)
  let created = false
  let failure: { error: unknown } | undefined
  backend.signal.throwIfAborted()
  try {
    await shellResult(backend, `${entryExists(destination)} && ${fail('exists')}
umask 077
mkdir ${staging} 2>/dev/null && ${result('ok')} || ${fail('permission')}`, AbortSignal.timeout(5000))
    created = true
    backend.signal.throwIfAborted()
    if (confirmed) assertSource(confirmed, await lstat(local, { bigint: true }))
    const digest = await localDigest(local, backend.signal)
    if (confirmed) assertSource(confirmed, await lstat(local, { bigint: true }))
    backend.signal.throwIfAborted()
    if (mirrorCurrent && !mirrorCurrent()) throw new DeviceFileFailure('unavailable')
    await backend.send(local, payload)
    backend.signal.throwIfAborted()
    assertSource(confirmed ?? source, await lstat(local, { bigint: true }))
    if (await deviceDigest(backend, quote(payload)) !== digest) throw new DeviceFileFailure('incomplete')
    beginCommit()
    await backend.moveWithoutReplacing(payload, deviceFilePath(directory, name), true)
    if (mirrorCurrent) {
      // A successful copy alone does not verify the contents at the final
      // pathname. Preserve staging if the published file cannot be confirmed.
      const published = await deviceDigest(backend, destination).catch(() => undefined)
      if (published !== digest) throw new DeviceFileFailure('publishRecovery', stage)
    }
  } catch (error) {
    if (error instanceof UnconfirmedProcessCleanup) throw new DeviceFileFailure('publishRecovery', stage)
    if (error instanceof DeviceFileFailure && (error.recoveryPath ||
        (!created && (error.code === 'exists' || error.code === 'permission')))) throw error
    failure = { error }
  }
  // If mkdir was interrupted before acknowledgement, remove only an empty
  // staging directory. Do not follow a replacement symlink during cleanup.
  const removePayload = created
    ? `[ -d ${staging} ] && [ ! -L ${staging} ] && rm -f ${quote(payload)} 2>/dev/null`
    : ''
  try {
    await shellResult(backend, `${removePayload}
rmdir ${staging} 2>/dev/null && { ${result('ok')}; exit; }
[ -r ${quote(directory)} ] && [ -x ${quote(directory)} ] || ${fail('permission')}
${entryExists(staging)} && ${fail('permission')}
${result('ok')}`, AbortSignal.timeout(5000))
  } catch {
    throw new DeviceFileFailure('cleanupFailed', stage)
  }
  if (failure) throw failure.error
}

async function localDigest(file: string, signal: AbortSignal) {
  const hash = createHash('sha256')
  const stream = createReadStream(file, { signal })
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

function deviceDigest(backend: DeviceFileBackend, file: string) {
  return shellResult(backend, `${entryExists(file)} || ${fail('missing')}
[ ! -L ${file} ] && [ -f ${file} ] || ${fail('notFile')}
[ -r ${file} ] || ${fail('permission')}
command -v sha256sum >/dev/null 2>&1 || ${fail('digestUnsupported')}
digest=$(sha256sum < ${file}) || ${fail('failed')}
${result('"${digest%% *}"')}`, backend.signal)
}

async function assertFolder(directory: string, expected: BigIntStats) {
  const current = await lstat(directory, { bigint: true }).catch(() => undefined)
  // Staging our own downloads changes the directory's ctime and size.
  if (!current?.isDirectory() || expected.dev !== current.dev || expected.ino !== current.ino ||
      expected.birthtimeNs !== current.birthtimeNs) throw new DeviceFileFailure('localFolderChanged')
}

export async function downloadDeviceFile(backend: DeviceFileBackend, remote: string, local: string,
  beginCommit = () => {}, confirmed?: BigIntStats) {
  const directory = path.dirname(local)
  if (confirmed) await assertFolder(directory, confirmed)
  const digest = await deviceDigest(backend, quote(remote))
  if (confirmed) await assertFolder(directory, confirmed)
  backend.signal.throwIfAborted()
  const temporary = await mkdtemp(path.join(directory, '.scrcpy-plus-'))
  const staging = path.join(temporary, 'download')
  const created = await lstat(temporary, { bigint: true }).catch(() => undefined)
  const verifyStage = async () => {
    // If the user moves the folder, the original path may now refer to a
    // different directory. Never publish from it or clean it up.
    try {
      if (!created?.isDirectory()) throw new DeviceFileFailure('localFolderChanged')
      if (confirmed) await assertFolder(directory, confirmed)
      await assertFolder(temporary, created)
    } catch { throw new DeviceFileFailure('downloadRecovery', temporary) }
  }
  let failure: { error: unknown } | undefined
  try {
    await verifyStage()
    backend.signal.throwIfAborted()
    await backend.receive(remote, staging)
    await verifyStage()
    const received = await lstat(staging, { bigint: true })
    backend.signal.throwIfAborted()
    if (!received.isFile() || await localDigest(staging, backend.signal) !== digest) throw new DeviceFileFailure('incomplete')
    const verifyPayload = async () => {
      await verifyStage()
      try { assertSource(received, await lstat(staging, { bigint: true })) }
      catch { throw new DeviceFileFailure('downloadRecovery', temporary) }
    }
    await verifyPayload()
    backend.signal.throwIfAborted()
    beginCommit()
    await publishDownloadedFile(staging, local, backend.signal, verifyPayload)
  } catch (error) {
    if (error instanceof DeviceFileFailure && error.recoveryPath) throw error
    if (error instanceof UnconfirmedProcessCleanup) throw new DeviceFileFailure('downloadRecovery', temporary)
    if (error instanceof HostFilePublishError) {
      if (error.code === 'downloadRecovery') throw new DeviceFileFailure('downloadRecovery', temporary)
      if (error.code === 'publishUnsupported') throw new DeviceFileFailure('downloadSaveUnsupported', staging)
      failure = { error: new DeviceFileFailure(error.code) }
    } else {
      failure = { error }
    }
  }
  await verifyStage()
  try {
    await rm(staging, { force: true })
    await rmdir(temporary)
  } catch {
    throw new DeviceFileFailure('cleanupFailed', temporary)
  }
  if (failure) throw failure.error
}
