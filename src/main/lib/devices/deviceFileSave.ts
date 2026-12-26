// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { link, lstat } from 'node:fs/promises'
import path from 'node:path'
import { getSystemErrorName, promisify } from 'node:util'

type HostFilePublishErrorCode = 'exists' | 'publishUnsupported' | 'downloadRecovery'

export class HostFilePublishError extends Error {
  constructor(readonly code: HostFilePublishErrorCode, cause?: unknown) {
    super(code, { cause })
  }
}

const execute = promisify(execFile)
const unsupportedFileOperation = new Set(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM', 'EXDEV', 'EINVAL'])

// RENAME_EXCL is 4 on Darwin. JXA can call the system function without Xcode.
const macRename = `
function run(args) {
  try {
    ObjC.bindFunction('renamex_np', ['int', ['char *', 'char *', 'unsigned int']]);
    ObjC.bindFunction('__error', ['int *', []]);
  } catch (error) {
    return 'unsupported';
  }
  var errno = $.__error();
  var result = $.renamex_np(args[0], args[1], 4);
  return result === 0 ? 'success' : 'errno:' + errno[0];
}`

// Use MoveFileExW without either REPLACE_EXISTING or COPY_ALLOWED.
const windowsRename = `
$ErrorActionPreference = 'Stop'
try {
  Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;

public static class ScrcpyFileSave {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
  private static extern bool MoveFileExW(string source, string destination, uint flags);

  public static int Move(string source, string destination) {
    return MoveFileExW(source, destination, 0) ? 0 : Marshal.GetLastWin32Error();
  }
}
'@
} catch {
  [Console]::WriteLine('unsupported')
  exit 0
}
$result = [ScrcpyFileSave]::Move($env:SCRCPY_PLUS_DOWNLOAD_STAGE, $env:SCRCPY_PLUS_DOWNLOAD_DESTINATION)
if ($result -eq 0) { [Console]::WriteLine('success') }
else { [Console]::WriteLine('errno:' + $result) }
`

// RENAME_NOREPLACE is 1 on Linux. Older C libraries may lack renameat2.
const linuxRename = `
import os
import sys

try:
    import ctypes
    rename = ctypes.CDLL(None, use_errno=True).renameat2
except (ImportError, AttributeError):
    print('unsupported')
    sys.exit(0)

rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
result = rename(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 1)
print('success' if result == 0 else 'errno:' + str(ctypes.get_errno()))
`

function nativeRename(staged: string, destination: string) {
  if (process.platform === 'darwin') {
    return { executable: '/usr/bin/osascript', arguments: ['-l', 'JavaScript', '-e', macRename, '--', staged, destination] }
  }
  if (process.platform === 'linux') {
    return { executable: '/usr/bin/python3', arguments: ['-I', '-S', '-c', linuxRename, staged, destination] }
  }
  if (process.platform === 'win32' && process.env.SystemRoot) {
    return {
      executable: path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      arguments: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(windowsRename, 'utf16le').toString('base64')],
      env: {
        ...process.env,
        SCRCPY_PLUS_DOWNLOAD_STAGE: path.toNamespacedPath(staged),
        SCRCPY_PLUS_DOWNLOAD_DESTINATION: path.toNamespacedPath(destination),
      },
    }
  }
}

async function renameError(errno: number, destination: string) {
  if (process.platform === 'win32') {
    // Windows can report ERROR_ACCESS_DENIED for an existing directory.
    if (errno === 80 || errno === 183 || (errno === 5 && await lstat(destination).catch(() => undefined))) {
      return new HostFilePublishError('exists')
    }
    if ([1, 17, 50, 120].includes(errno)) return new HostFilePublishError('publishUnsupported')
    return new Error(`MoveFileExW failed with Windows error ${errno}`)
  }
  const code = getSystemErrorName(-errno)
  if (code === 'EEXIST' || code === 'ENOTEMPTY') return new HostFilePublishError('exists')
  if (unsupportedFileOperation.has(code)) return new HostFilePublishError('publishUnsupported')
  return Object.assign(new Error(`Exclusive rename failed with ${code}`), { code })
}

// The caller provides a verified stage beneath the destination directory.
export async function publishDownloadedFile(staged: string, destination: string, signal: AbortSignal,
  verifyStage?: () => Promise<void>) {
  signal.throwIfAborted()
  try {
    await link(staged, destination)
    return
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'EEXIST') throw new HostFilePublishError('exists', error)
    if (!code || !unsupportedFileOperation.has(code)) throw error
  }

  if (verifyStage) await verifyStage()
  signal.throwIfAborted()
  const command = nativeRename(path.resolve(staged), path.resolve(destination))
  if (!command) throw new HostFilePublishError('publishUnsupported')
  let output: string
  try {
    // Once launched, await the rename outcome even if the operation is cancelled.
    const { stdout } = await execute(command.executable, command.arguments, {
      env: command.env,
      timeout: 15_000,
      windowsHide: true,
    })
    output = stdout.trim()
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'ENOENT' || code === 'EACCES') throw new HostFilePublishError('publishUnsupported', error)
    throw new HostFilePublishError('downloadRecovery', error)
  }
  if (output === 'success') return
  if (output === 'unsupported') throw new HostFilePublishError('publishUnsupported')
  const errno = /^errno:([1-9][0-9]{0,4})$/.exec(output)?.[1]
  if (!errno) throw new HostFilePublishError('downloadRecovery')
  throw await renameError(Number(errno), destination)
}
