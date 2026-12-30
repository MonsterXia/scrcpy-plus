import type { Adb } from '@yume-chan/adb'
import { randomUUID } from 'node:crypto'
import { type AndroidTarget, withAndroidAdb } from './android'
import { readAndroidShellOutput } from './androidShell'

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const pngEnd = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])

export function captureAndroidPng(key: string, maxBytes = 64 * 1024 * 1024, signal?: AbortSignal, androidAttachment?: number) {
  const target = androidAttachment === undefined ? key : { key, androidAttachment }
  return withAndroidAdb(target, async (adb, lease) => {
    const bytes = await readAndroidShellOutput(adb, 'screencap -p', maxBytes, 20000, signal)
    if (androidAttachment !== undefined) lease.assertCurrent()
    if (!bytes.subarray(0, 8).equals(pngSignature) || !bytes.subarray(-12).equals(pngEnd)) {
      throw new Error('Android did not return a complete PNG capture')
    }
    return bytes
  })
}

export async function androidScreencap(key: string, attachment?: number) {
  return (await captureAndroidPng(key, undefined, undefined, attachment)).toString('base64')
}

export class AndroidHierarchyFileMissing extends Error {}

export function androidDumpLayout(key: AndroidTarget, maxBytes = 16 * 1024 * 1024, signal?: AbortSignal) {
  return withAndroidAdb(key, async adb => {
    const file = `/data/local/tmp/scrcpy-plus-ui-${randomUUID()}.xml`
    // Each invocation owns its temporary file, including concurrent captures.
    // Some OEM builds emit launcher/theme stack traces even on successful dumps.
    // Return only the captured XML and clean up on normal exit or interruption.
    const command = `trap 'rm -f ${file}' EXIT; uiautomator dump ${file} >/dev/null 2>&1 && cat ${file}`
    const raw = await readAndroidShellOutput(adb, command, maxBytes, 30000, signal)
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(raw).trim()
    // During an activity transition dump can exit successfully without writing its file.
    if (xml === `cat: ${file}: No such file or directory`) {
      throw new AndroidHierarchyFileMissing('Android did not return a UI Automator hierarchy')
    }
    if (!/^(?:<\?xml[^?]*\?>\s*)?<hierarchy\b/.test(xml) || !xml.endsWith('</hierarchy>')) {
      throw new Error('Android did not return a UI Automator hierarchy')
    }
    return xml
  }, signal)
}

export async function resumedActivity(adb: Adb, signal?: AbortSignal) {
  const activities = (await readAndroidShellOutput(adb,
    "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity|ResumedActivity:'", 1024 * 1024, 8000, signal)).toString()
  const records = activities.split('\n')
  const record = records.find(line => /topResumedActivity=ActivityRecord/.test(line))
    ?? records.find(line => /ResumedActivity[:=]\s*ActivityRecord/.test(line))
  const activity = record?.match(/ActivityRecord\{(\w+)\s+u(\d+)\s+([\w.]+)\/([\w.$]*)/)
  if (!activity) return
  const [, token, user, name, component] = activity
  return { token, user, name, component }
}

async function foregroundActivity(adb: Adb, signal?: AbortSignal, allowMissingProcesses = false) {
  const processes: { pid: number; uid: string; user: string; name: string; priority: number }[] = []
  const activity = await resumedActivity(adb, signal)
  if (!activity) return { name: '', processes }
  const { token, user, name } = activity
  // ActivityManager filters by the packages actually hosted in each process,
  // including custom process names and apps that share a UID. Filter the user
  // separately because this dump spans all profiles.
  const command = `dumpsys activity processes ${name} | grep -E '^[[:space:]]*[*](APP|PERS)[*] UID |^[[:space:]]*- ActivityRecord'`
  let list: string
  try {
    list = (await readAndroidShellOutput(adb, command, 1024 * 1024, 8000, signal)).toString()
  } catch (error) {
    if (allowMissingProcesses) return { name, processes }
    throw error
  }
  let current: typeof processes[number] | undefined
  for (const line of list.trim().split(/\r?\n/)) {
    const header = /^\s*\*(?:APP|PERS)\* UID (\d+) ProcessRecord\{\w+ (\d+):([^/\s]+)\//.exec(line)
    if (header) {
      const [, uid, pid, processName] = header
      current = undefined
      if (Number(pid) > 0 && Math.floor(Number(uid) / 100000) === Number(user)) {
        current = { pid: Number(pid), uid, user, name: processName, priority: processName === name ? 1 : 0 }
        processes.push(current)
      }
    } else if (current && line.trimStart().startsWith(`- ActivityRecord{${token} `) && line.trimEnd().endsWith('}')) {
      // Remote/embedded activity references carry trailing flags; only the
      // owning process lists the activity record itself here.
      current.priority = 2
    }
  }
  processes.sort((a, b) => b.priority - a.priority || a.pid - b.pid)
  return { name, processes }
}

export async function foregroundProcesses(adb: Adb, signal?: AbortSignal) {
  const { name, processes } = await foregroundActivity(adb, signal)
  return { name, pids: processes.map(process => process.pid) }
}

export async function foregroundSampleTarget(adb: Adb, generation: number, signal: AbortSignal) {
  const { name: bundle, processes } = await foregroundActivity(adb, signal, true)
  // A package can own several processes. Do not sample an arbitrary worker
  // if neither the activity owner nor a unique main process is identifiable.
  const [first, second] = processes
  if (!first?.priority || first.priority === second?.priority) return { bundle: bundle || undefined }
  const { pid, uid, user, name } = first
  return { bundle, target: { generation, pid, uid, user, name } }
}

export function androidGetTopBundle(key: AndroidTarget, signal?: AbortSignal) {
  return withAndroidAdb(key, async adb => {
    const { name, pids } = await foregroundProcesses(adb, signal)
    return { name, pid: pids[0] ?? 0 }
  }, signal)
}
