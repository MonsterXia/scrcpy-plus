import { AutomationFault, MAX_REQUEST_BYTES } from '../../../common/automation/protocol'
import type { DeviceFileEntry } from '../../../common/deviceFiles'

type ReadShell = (command: string) => Promise<string>

export class ShellDirectoryFailure extends Error {
  constructor(readonly code: 'directoryMissing' | 'notDirectory' | 'directoryPermission' | 'directoryIncomplete', message: string) {
    super(message)
  }
}

const entryKinds = new Map<string, DeviceFileEntry['kind']>([
  ['d', 'directory'], ['f', 'file'], ['l', 'symlink'], ['s', 'symlink'], ['o', 'other'],
])

// NUL separators preserve spaces, quotes and newlines in entry names.
async function readShellDirectory(path: unknown, read: ReadShell) {
  if (typeof path !== 'string' || !path.startsWith('/') || /[\p{Cc}]/u.test(path) ||
      path.split('/').some(part => part === '.' || part === '..'))
    throw new AutomationFault('INVALID_ARGUMENT', 'Choose an absolute device directory')
  const quoted = "'" + path.replace(/'/g, "'\"'\"'") + "'"
  const command = [
    `cd ${quoted} 2>/dev/null || {`,
    `  requested=${quoted}`,
    '  candidate=$requested',
    // When a path is inaccessible, test may fail to see it. Walk to a visible
    // parent so a missing path and a path behind a denied directory differ.
    '  while [ -n "$candidate" ]; do',
    '    if [ -d "$candidate" ]; then',
    '      if [ "$candidate" = "$requested" ] || [ ! -x "$candidate" ]; then',
    '        printf "DENIED"; exit 0',
    '      fi',
    '      break',
    '    fi',
    '    if [ -e "$candidate" ] || [ -L "$candidate" ]; then',
    '      printf "NOT_DIRECTORY"; exit 0',
    '    fi',
    '    candidate=${candidate%/*}',
    '  done',
    '  printf "MISSING"; exit 0',
    '}',
    '[ -r . ] && [ -x . ] || { printf "DENIED"; exit 0; }',
    'count=0',
    'for f in ./* ./.[!.]* ./..?*; do',
    '  [ -e "$f" ] || [ -L "$f" ] || continue',
    '  count=$((count + 1)); [ "$count" -le 10000 ] || { printf "LIMIT"; exit 0; }',
    '  if [ -L "$f" ]; then',
    '    if [ -d "$f" ]; then kind=s; else kind=l; fi',
    '  elif [ -d "$f" ]; then kind=d',
    '  elif [ -f "$f" ]; then kind=f',
    '  else kind=o; fi',
    '  printf "%s\\0%s\\0" "$kind" "${f#./}"',
    'done',
    'printf "END"',
  ].join('\n')
  const output = await read(command)
  if (output === 'MISSING') throw new ShellDirectoryFailure('directoryMissing', 'Device directory does not exist')
  if (output === 'NOT_DIRECTORY') throw new ShellDirectoryFailure('notDirectory', 'Device path is not a directory')
  if (output === 'DENIED') throw new ShellDirectoryFailure('directoryPermission', 'Device directory is not readable')
  const fields = output.split('\0')
  if (fields.pop() !== 'END' || fields.length % 2 || fields.length > 20000)
    throw new ShellDirectoryFailure('directoryIncomplete', 'Could not read a complete directory listing')
  const rows: DeviceFileEntry[] = []
  for (let i = 0; i < fields.length; i += 2) {
    const type = fields[i]
    const name = fields[i + 1]
    const kind = entryKinds.get(type)
    if (!kind || !name || name.includes('/'))
      throw new ShellDirectoryFailure('directoryIncomplete', 'Invalid directory entry')
    rows.push({ name, kind, isDirectory: type === 'd' || type === 's' })
  }
  return rows
}

function boundedRows<T>(rows: T[]) {
  if (Buffer.byteLength(JSON.stringify(rows)) > MAX_REQUEST_BYTES - 1024)
    throw new ShellDirectoryFailure('directoryIncomplete', 'Directory listing exceeds the result limit')
  return rows
}

export async function listDeviceShellDirectory(path: string, read: ReadShell) {
  return boundedRows(await readShellDirectory(path, read))
}

export async function listShellDirectory(params: Record<string, unknown>, read: ReadShell, defaultPath = '/') {
  if (params.bundle !== undefined)
    throw new AutomationFault('INVALID_ARGUMENT', 'The bundle option selects an iOS file-sharing container')
  try {
    const rows = await readShellDirectory(params.path ?? defaultPath, read)
    return boundedRows(rows.map(({ name, isDirectory }) => ({ name, isDirectory })))
  } catch (error) {
    if (error instanceof ShellDirectoryFailure) throw new AutomationFault('UNAVAILABLE', error.message)
    throw error
  }
}
