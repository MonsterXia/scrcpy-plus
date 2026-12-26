// SPDX-License-Identifier: MIT
import { randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy'
import { ReadableStream, WritableStream } from '@yume-chan/stream-extra'
import type { DeviceSoundPacket } from 'common/androidAudio'
import { resolveResources } from 'share/main/lib/util'
import { AndroidMirrorAdb, type AndroidMirror } from './android'
import { closeAndroidChannel, readAndroidShellOutput, waitForAndroidOperation } from './androidShell'

// Own only the audio server and its sockets. The video backend retains the ADB lease.
export async function readPlayback(mirror: AndroidMirror, signal: AbortSignal,
  packet: (value: DeviceSoundPacket) => void) {
  const shared = mirror.playbackAdb()
  const sdk = Number((await readAndroidShellOutput(shared, 'getprop ro.build.version.sdk', 64, 5000, signal)).toString().trim())
  if (!Number.isInteger(sdk) || sdk < 33) return 'unsupported'
  const adb = new AndroidMirrorAdb(shared, signal)
  const scid = randomInt(0x80000000).toString(16)
  const path = `/data/local/tmp/scrcpy-plus-audio-${scid}.jar`
  let client: AdbScrcpyClient<AdbScrcpyOptions3_3_3<false>> | undefined
  let staged = false
  const run = <T>(task: () => Promise<T>) => waitForAndroidOperation(signal, task)
  try {
    const server = await run(() => readFile(resolveResources('android/scrcpy-server')))
    staged = true
    await run(() => AdbScrcpyClient.pushServer(adb, new ReadableStream({
      start(controller) { controller.enqueue(server); controller.close() },
    }), path))
    const options = new AdbScrcpyOptions3_3_3({
      scid, video: false, control: false, audio: true, audioCodec: 'raw',
      audioSource: 'playback', audioDup: true, tunnelForward: true,
      sendDeviceMeta: false, powerOn: false, stayAwake: false, cleanup: true,
    })
    const streamClient = await run(() => AdbScrcpyClient.start(adb, path, options).then(async opened => {
      void opened.audioStream?.catch(() => {})
      if (signal.aborted) await opened.close()
      return opened
    }))
    client = streamClient
    void streamClient.output.pipeTo(new WritableStream({ write() {} })).catch(() => {})
    const audio = await run(async () => streamClient.audioStream)
    if (audio?.type !== 'success' || audio.codec.optionValue !== 'raw') return 'unavailable'
    staged = false
    const reader = audio.stream.getReader()
    try {
      for (;;) {
        const next = await run(() => reader.read())
        if (next.done) return 'interrupted'
        if (next.value.type !== 'data' || next.value.pts === undefined) throw Error('Unexpected audio packet')
        packet({ data: next.value.data, timestamp: Number(next.value.pts) })
      }
    } finally { void reader.cancel().catch(() => {}) }
  } finally {
    await closeAndroidChannel(async () => {
      await Promise.allSettled([client?.close(), adb.close()])
    }).catch(() => console.warn('Android playback cleanup timed out'))
    if (staged) await readAndroidShellOutput(shared, `rm -f ${path}`, 4096, 1500)
      .catch(() => console.warn('Could not clean up playback server'))
  }
}
