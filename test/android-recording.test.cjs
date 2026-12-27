// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { AndroidRecording } = require('./helpers/load-automation.cjs')('src/main/lib/devices/androidRecording.ts')
const { H264Stream } = require('./helpers/load-automation.cjs')('src/main/lib/devices/media.ts')

const config = { config: true, geometryEpoch: 1, data: Buffer.from('000000016742001fce000000016811', 'hex') }
const video = (ms, idr = true) => ({
  geometryEpoch: 1, width: 320, height: 180, timestamp: 7400000000 + ms * 1000,
  data: Buffer.from([0, 0, 1, idr ? 0x65 : 0x41, 0x88, 0x99]),
})
async function fixture(t, create, now = () => 0) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'android-recording-'))
  const file = path.join(root, 'screen.mkv')
  const states = []
  const recorder = new AndroidRecording(status => states.push(status), create, now)
  t.after(async () => {
    await recorder.stop('closed')
    await fs.rm(root, { recursive: true, force: true })
  })
  recorder.frame(config)
  const start = signal => recorder.start(async () => file, signal)
  return { recorder, file, states, start, result: () => states.at(-1) }
}

test('silent MKV starts at the next IDR, preserves device time and seals at rotation', async t => {
  const { recorder, start, file, states, result } = await fixture(t)
  await start()
  recorder.frame(video(0, false))
  assert.equal(result().phase, 'waiting')
  recorder.frame(video(400))
  recorder.frame(video(440, false))
  recorder.frame(video(480, false))
  recorder.frame({ ...config, geometryEpoch: 2 })
  await recorder.stop('stop')
  assert.deepEqual(states.map(s => s.phase), ['choosing', 'waiting', 'recording', 'saving', 'finished'])
  assert.deepEqual(result(), { phase: 'finished', file, reason: 'changed', duration: 120 })
  const data = await fs.readFile(file)
  assert.equal(data.readUInt32BE(), 0x1a45dfa3)
  assert.ok(data.includes(Buffer.from('V_MPEG4/ISO/AVC')))
  assert.equal(data.includes(Buffer.from('A_')), false)
  const times = []
  for (let i = 0; (i = data.indexOf(Buffer.from('1f43b675', 'hex'), i)) >= 0; i += 4) times.push(data[i + 7])
  assert.deepEqual(times, [0, 40, 80])
  const duration = data.indexOf(Buffer.from('448988', 'hex'))
  assert.equal(data.readDoubleBE(duration + 3), 120)
  await start()
  recorder.frame({ ...video(1000), geometryEpoch: 2 })
  await recorder.stop('stop')
  assert.equal(result().reason, 'exists')
  assert.deepEqual(await fs.readFile(file), data)
})

test('Android recording reuses the changed inline SPS and cached PPS on the next IDR', async t => {
  const { recorder, start, file, result } = await fixture(t)
  const stream = new H264Stream()
  stream.inspect(config.data)
  const sps = Buffer.from(config.data.subarray(0, 9))
  sps[7]++
  const data = Buffer.concat([sps, video(0, false).data])
  recorder.frame({ ...video(0), data, h264: stream.inspect(data), geometryEpoch: 2 })
  await start()
  const idr = video(40)
  recorder.frame({ ...idr, h264: stream.inspect(idr.data), geometryEpoch: 2 })
  await recorder.stop('stop')
  assert.equal(result().reason, 'stop')
  assert.ok((await fs.readFile(file)).includes(sps.subarray(4)))
})

test('a final static frame lasts until stop, excluding the time needed to flush', async t => {
  let now = 3000
  const { recorder, start, file, result } = await fixture(t, undefined, () => now)
  await start()
  now += 5000
  recorder.frame(video(0))
  now += 10000
  const stopping = recorder.stop('stop')
  now += 2000
  await stopping
  assert.equal(result().duration, 10000)
  const data = await fs.readFile(file)
  assert.equal(data.readDoubleBE(data.indexOf(Buffer.from('448988', 'hex')) + 3), 10000)
  assert.equal(data.readUInt16BE(data.length - 6), 0x9b84)
  assert.equal(data.readUInt32BE(data.length - 4), 10000)
})

test('a stale save picker and a missing keyframe never create a movie', async t => {
  const { recorder, file, result, start } = await fixture(t)
  const dialog = Promise.withResolvers()
  const pending = recorder.start(() => dialog.promise)
  await assert.rejects(start(), /busy/)
  await recorder.stop('disconnected')
  dialog.resolve(file)
  await pending
  recorder.frame(video(0))
  assert.equal(result().phase, 'idle')
  await start()
  recorder.frame(video(30, false))
  await recorder.stop('closed')
  assert.equal(result().file, undefined)
  await assert.rejects(fs.stat(file), { code: 'ENOENT' })
})

test('disk full truncates only the incomplete cluster, closes once and preserves the first movie', async t => {
  let writes = 0, lastGood, closes = 0
  const { recorder, file, result, start } = await fixture(t, async path => {
    const handle = await fs.open(path, 'wx')
    return {
      async writeFile(chunk) {
        if (!writes++) {
          await handle.writeFile(chunk)
          lastGood = chunk.length
          return
        }
        await handle.writeFile(chunk.subarray(0, 5))
        throw Object.assign(Error('full'), { code: 'ENOSPC' })
      },
      write: handle.write.bind(handle), sync: handle.sync.bind(handle), truncate: handle.truncate.bind(handle),
      close: () => { closes++; return handle.close() },
    }
  })
  await start()
  for (let i = 0; i < 4; i++) recorder.frame(video(40 * i))
  await Promise.all([recorder.stop('stop'), recorder.stop('closed')])
  assert.equal(writes, 2)
  assert.equal(closes, 1)
  assert.equal(result().reason, 'write')
  assert.equal(result().file, file)
  assert.equal((await fs.stat(file)).size, lastGood)
})

test('the saved prefix never claims device sound after the first PCM write fails', async t => {
  const { recorder, start, result, file } = await fixture(t, async path => {
    const handle = await fs.open(path, 'wx')
    let written = false
    return {
      async writeFile(data) {
        if (written) throw Object.assign(Error('full'), { code: 'ENOSPC' })
        written = true
        await handle.writeFile(data)
      },
      write: handle.write.bind(handle), sync: handle.sync.bind(handle), truncate: handle.truncate.bind(handle),
      close: handle.close.bind(handle),
    }
  })
  await start(new AbortController().signal)
  recorder.frame(video(0))
  recorder.audio(pulse(0))
  await recorder.stop('stop')
  assert.equal(result().file, file)
  assert.equal(result().reason, 'write')
  assert.equal(result().audio, undefined)
})

test('recording backpressure is bounded independently of other mirrors', async t => {
  const a = await fixture(t), b = await fixture(t)
  await Promise.all([a.start(), b.start()])
  for (let i = 0; i < 280; i++) a.recorder.frame(video(i * 20))
  b.recorder.frame(video(0))
  b.recorder.frame(video(100))
  await Promise.all([a.recorder.stop('closed'), b.recorder.stop('disconnected')])
  assert.equal(a.result().reason, 'write')
  assert.equal(a.result().duration, 5120)
  assert.equal(b.result().duration, 200)
  assert.equal(b.result().reason, 'disconnected')
})

const pulse = (ms, value = 1) => ({ timestamp: video(ms).timestamp, data: Buffer.alloc(3840, value) })

test('device PCM shares the first video PTS, trims pre-roll and preserves pauses and the last sample', async t => {
  let now = 0
  const { recorder, file, result, start } = await fixture(t, undefined, () => now)
  const source = new AbortController()
  await start(source.signal)
  recorder.audio(pulse(50, 7))
  recorder.audio(pulse(90, 2))
  recorder.frame(video(100))
  assert.equal(result().audio, 'device')
  recorder.audio(pulse(110, 3))
  recorder.audio(pulse(210, 4))
  now = 500
  await recorder.stop('stop')
  assert.equal(source.signal.aborted, false)
  assert.equal(result().duration, 500)
  assert.equal(result().audio, 'device')
  const data = await fs.readFile(file)
  assert.ok(data.includes(Buffer.from('A_PCM/INT/LIT')))
  assert.ok(!data.includes(Buffer.alloc(64, 7)))
  assert.ok(data.includes(Buffer.alloc(1920, 2)))
  assert.ok(!data.includes(Buffer.alloc(1924, 2)))
  assert.ok(data.includes(Buffer.alloc(3840, 3)))
  assert.deepEqual(data.subarray(-19200), Buffer.concat([Buffer.alloc(15360), Buffer.alloc(3840, 4)]))
  assert.ok(data.includes(Buffer.from('9b84000001f4', 'hex')))
})

test('an interrupted audio generation cannot rejoin an active or pending take', async t => {
  const a = await fixture(t), b = await fixture(t)
  const source = new AbortController()
  await a.start(source.signal)
  const picker = Promise.withResolvers()
  const pending = b.recorder.start(() => picker.promise, source.signal)
  a.recorder.frame(video(0))
  a.recorder.audio(pulse(0))
  source.abort()
  picker.resolve(b.file)
  await pending
  for (const { recorder, result, file } of [a, b]) {
    assert.equal(result().audio, 'lost')
    recorder.frame(video(100))
    recorder.audio(pulse(100, 9))
    recorder.frame(video(200, false))
    recorder.frame({ ...config, geometryEpoch: 2 })
    await recorder.stop('closed')
    assert.equal(result().reason, 'changed')
    assert.equal(result().audio, 'lost')
    const data = await fs.readFile(file)
    assert.equal(data.includes(Buffer.alloc(64, 9)), false)
    assert.equal(data.includes(Buffer.from('A_PCM/INT/LIT')), file === a.file)
  }
})

test('silent samples and invalid clocks are reported independently of saved video', async t => {
  for (const mode of ['quiet', 'jump', 'backwards', 'silent']) {
    const { recorder, result, file, start } = await fixture(t)
    await start(mode === 'silent' ? undefined : new AbortController().signal)
    recorder.frame(video(0))
    recorder.audio(pulse(100, 0))
    if (mode !== 'quiet') recorder.audio(pulse(mode === 'jump' ? 120000 : 50))
    recorder.frame(video(200))
    await recorder.stop('disconnected')
    assert.equal(result().audio, mode === 'silent' ? undefined : mode === 'quiet' ? 'silent' : 'lost')
    assert.equal(result().reason, 'disconnected')
    assert.equal(result().file, file)
    assert.equal((await fs.readFile(file)).includes(Buffer.from('A_PCM')), mode !== 'silent')
  }
})

test('absolute PCM positions prevent rounding drift over ten minutes at 1024 samples per packet', () => {
  const { RecordingSound } = require('./helpers/load-automation.cjs')('src/main/lib/devices/recordingSound.ts')
  const data = Buffer.alloc(4096)
  let end = 0
  const track = new RecordingSound((chunk, ms) => {
    assert.ok(chunk.length >= data.length && chunk.length <= data.length + 32)
    end = ms
  })
  track.begin(1000000)
  for (let i = 0; i < 28125; ++i) {
    const timestamp = Math.round(i * 1024000 / 48)
    track.push({ timestamp: timestamp + 1000000, data }, timestamp / 1000)
  }
  assert.equal(end, 600000)
})
