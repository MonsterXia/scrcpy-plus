// SPDX-License-Identifier: MIT
import type { Adb } from '@yume-chan/adb'
import { readAndroidShellOutput } from './androidShell'

// Use only system focus metadata. Do not dump a view hierarchy, read an
// editor's contents, or interpolate the requested package into a shell command.
const query = [
  "dumpsys input_method 2>/dev/null | grep -m 2 -A 1 -E 'mCurrentEditorInfo|mCurAttribute|mCurEditorInfo|mInputShown=' | grep -oE 'mInputShown=(true|false)|inputType=0x[[:xdigit:]]+'",
  "dumpsys window | grep -E '^[[:space:]]*(Display: mDisplayId|mCurrentFocus|mFocusedApp|mTopFocusedDisplayId)='",
  "printf '\\nSP_FOCUS_DONE\\n'",
].join('; ')

export async function androidMappingApp(adb: Adb, signal: AbortSignal) {
  const raw = (await readAndroidShellOutput(adb, query, 8192, 2000, signal)).toString('utf8')
  const values = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const screens = values.filter(line => line.startsWith('Display: mDisplayId='))
  const primary = screens.filter(line => /^Display: mDisplayId=0(\s|$)/.test(line))
  if (primary.length !== 1) throw Error('Missing Android main display')
  const start = values.indexOf(primary[0])
  const next = values.findIndex((line, i) => i > start && line.startsWith('Display: mDisplayId='))
  const screen = values.slice(start, next === -1 ? undefined : next)
  const get = (key: string, source = values) => {
    const lines = source.filter(line => line.startsWith(key + '='))
    if (lines.length === 1) return lines[0].slice(key.length + 1)
  }
  const display = get('mTopFocusedDisplayId')
  const focus = get('mCurrentFocus', screen)?.match(/^Window\{([\da-f]+) u(\d+) ([\w.]+)\/[\w.$]+\}$/i)
  const app = get('mFocusedApp', screen)?.match(/^ActivityRecord\{([\da-f]+) u(\d+) ([\w.]+)\/[\w.$]+\s/i)
  if (!raw.endsWith('\n') || values.at(-1) !== 'SP_FOCUS_DONE' || get('mInputShown') !== 'false' || !/^0x0+$/.test(get('inputType') ?? '') ||
      display !== '0' || !app || !focus || focus[2] !== app[2] || focus[3] !== app[3]) {
    throw Error('Android foreground is not available for mapped touch')
  }
  return { name: app[3], id: [app[2], app[1], focus[1]].join('/') }
}
