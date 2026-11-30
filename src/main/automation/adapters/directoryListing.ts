import { AutomationFault, MAX_REQUEST_BYTES } from '../../../common/automation/protocol'

// Android and Harmony shells both provide POSIX test and printf. Delimit the
// entries with NUL so spaces, quotes and newlines in names remain data.
export async function listShellDirectory(params: Record<string, unknown>, read: (command: string) => Promise<string>, defaultPath = '/') {
  if (params.bundle !== undefined)
    throw new AutomationFault('INVALID_ARGUMENT', 'The bundle option selects an iOS file-sharing container')
  const path = params.path ?? defaultPath
  if (typeof path !== 'string' || !path.startsWith('/') || /[\p{Cc}]/u.test(path) ||
      path.split('/').some(part => part === '.' || part === '..'))
    throw new AutomationFault('INVALID_ARGUMENT', 'Choose an absolute device directory')
  const quoted = "'" + path.replace(/'/g, "'\"'\"'") + "'"
  const command = [
    `cd ${quoted} && [ -r . ] && [ -x . ] || exit 1`,
    'count=0',
    'for f in ./* ./.[!.]* ./..?*; do',
    '  [ -e "$f" ] || [ -L "$f" ] || continue',
    '  count=$((count + 1)); [ "$count" -le 10000 ] || exit 1',
    '  kind=f; if [ -d "$f" ]; then kind=d; fi',
    '  printf "%s\\0%s\\0" "$kind" "${f#./}"',
    'done',
    'printf "END"',
  ].join('\n')
  const fields = (await read(command)).split('\0')
  if (fields.pop() !== 'END' || fields.length % 2 || fields.length > 20000)
    throw new AutomationFault('UNAVAILABLE', 'Could not read a complete directory listing')
  const rows: { name: string; isDirectory: boolean }[] = []
  for (let i = 0; i < fields.length; i += 2) {
    if (!['f', 'd'].includes(fields[i]) || !fields[i + 1] || fields[i + 1].includes('/'))
      throw new AutomationFault('UNAVAILABLE', 'Invalid directory entry')
    rows.push({ name: fields[i + 1], isDirectory: fields[i] === 'd' })
  }
  if (Buffer.byteLength(JSON.stringify(rows)) > MAX_REQUEST_BYTES - 1024)
    throw new AutomationFault('UNAVAILABLE', 'Directory listing exceeds the result limit')
  return rows
}
