// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { DevicePlayer } = load('src/renderer/native-mirror/DevicePlayer.ts')

function context() {
  const nodes = []
  return {
    state: 'running', currentTime: 1, nodes, destination: {},
    createGain() {
      return this.output = {
        gain: { value: 1 },
        connect(target) { this.target = target }, disconnect() { delete this.target },
      }
    },
    createBuffer(channels, frames, rate) {
      assert.equal(channels, 2)
      assert.equal(rate, 48000)
      const data = Array.from({ length: channels }, () => new Float32Array(frames))
      return { data, duration: frames / rate, getChannelData: i => data[i] }
    },
    createBufferSource() {
      const node = {
        connect(target) { this.target = target }, disconnect() { delete this.target },
        start(at) { this.startTime = at }, stop() { this.stopped = true },
      }
      nodes.push(node)
      return node
    },
    async close() { this.state = 'closed' },
  }
}

test('stereo S16LE playback is continuous and bounded, mute clears only this player', () => {
  const first = context(), second = context()
  const a = new DevicePlayer(first), b = new DevicePlayer(second)
  const stereo = Buffer.alloc(3844).subarray(4)
  stereo.writeInt16LE(-32768)
  stereo.writeInt16LE(16384, 2)
  a.play(stereo)
  a.play(stereo)
  b.play(stereo)
  const [sample, next] = first.nodes
  assert.deepEqual(sample.buffer.data.map(x => x[0]), [-1, .5])
  assert.equal(sample.target, first.output)
  assert.equal(first.output.target, first.destination)
  assert.equal(first.output.gain.value, 1)
  assert.equal(next.startTime, sample.startTime + .02)
  a.mute(true)
  a.play(stereo)
  assert.equal(first.nodes.length, 2)
  assert.ok(first.nodes.every(x => x.stopped && !x.target))
  assert.equal(second.nodes[0].target, second.output)
  assert.equal(second.output.target, second.destination)
  a.mute(false)
  first.currentTime = 6
  for (let n = 0; n < 10000; n++) a.play(stereo)
  assert.ok(first.nodes.filter(x => !x.stopped).length < 16)
  assert.ok(first.nodes.at(-1).startTime - first.currentTime <= .25)
  a.close()
  assert.equal(first.output.target, undefined)
  assert.equal(first.state, 'closed')
  assert.equal(second.state, 'running')
  second.state = 'suspended'
  assert.throws(() => b.play(stereo), /interrupted/)
  b.close()
})

test('local gain affects queued playback only and rejects invalid percentages', () => {
  const ctx = context(), player = new DevicePlayer(ctx)
  const pcm = Uint8Array.of(0, 64, 0, 128)
  player.play(pcm)
  for (const volume of [0, 25, 100]) {
    player.volume(volume)
    assert.equal(ctx.nodes[0].target.gain.value, volume / 100)
    assert.deepEqual(ctx.nodes[0].buffer.data.map(channel => channel[0]), [.5, -1])
  }
  for (const invalid of [-1, 101, 0.5, NaN, '50']) assert.throws(() => player.volume(invalid), RangeError)
  assert.equal(ctx.output.gain.value, 1)
  player.close()
})

test('two forwarded streams keep local levels independent and preserve recorded PCM through mute and disconnect', async t => {
  const feeds = new Map(), deviceKeys = []
  const { AndroidAudio } = load('src/main/lib/devices/androidAudio.ts', {
    './androidPlayback': { readPlayback: (mirror, signal, send) => {
      feeds.set(mirror, { signal, send })
      return new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    } },
  })
  function start() {
    const mirror = { input: key => deviceKeys.push(key) }
    const ctx = context(), player = new DevicePlayer(ctx), track = []
    const audio = new AndroidAudio(
      state => { if (state === 'interrupted') player.close() },
      data => player.play(data),
      packet => track.push(packet),
    )
    audio.start(mirror)
    t.after(() => audio.stop())
    return { ctx, player, track, audio, mirror }
  }
  const a = start(), b = start()
  await new Promise(setImmediate)
  const first = feeds.get(a.mirror), second = feeds.get(b.mirror)
  const left = Uint8Array.of(0, 64, 0, 0), right = Uint8Array.of(0, 0, 0, 128)
  a.player.volume(25)
  b.player.volume(80)
  first.send({ timestamp: 1, data: left })
  second.send({ timestamp: 2, data: right })
  a.player.mute(true)
  first.send({ timestamp: 3, data: right })
  assert.equal(a.ctx.nodes.length, 1)
  assert.ok(a.ctx.nodes[0].stopped)
  assert.equal(b.ctx.nodes[0].target.gain.value, .8)
  a.player.mute(false)
  first.send({ timestamp: 4, data: left })
  assert.equal(a.ctx.nodes[1].target.gain.value, .25)
  await a.audio.stop(true)
  assert.ok(first.signal.aborted && !second.signal.aborted)
  assert.equal(a.ctx.state, 'closed')
  assert.ok(a.ctx.nodes.every(node => node.stopped && !node.target))
  assert.equal(a.ctx.output.target, undefined)
  first.send({ timestamp: 5, data: right })
  second.send({ timestamp: 6, data: left })
  assert.equal(b.ctx.nodes[1].target.gain.value, .8)
  assert.deepEqual(a.track, [{ timestamp: 1, data: left }, { timestamp: 3, data: right }, { timestamp: 4, data: left }])
  assert.deepEqual(b.track, [{ timestamp: 2, data: right }, { timestamp: 6, data: left }])
  assert.deepEqual([...left, ...right], [0, 64, 0, 0, 0, 0, 0, 128])
  assert.deepEqual(deviceKeys, [])
  await b.audio.stop(true)
  assert.ok(second.signal.aborted)
  assert.equal(b.ctx.state, 'closed')
})

test('malformed sound ends only the audio generation and stale reports are ignored', async () => {
  const feeds = [], events = [], packets = []
  const { AndroidAudio } = load('src/main/lib/devices/androidAudio.ts', {
    './androidPlayback': { readPlayback: async (_mirror, signal, send) => {
      feeds.push({ signal, send })
      if (feeds.length === 1) send({ timestamp: 1, data: new Uint8Array(3) })
      else {
        send({ timestamp: 2, data: new Uint8Array([1, 0, 0, 0]) })
        await new Promise(resolve => signal.addEventListener('abort', resolve))
      }
    } },
  })
  const recorded = []
  const audio = new AndroidAudio(x => events.push(x), x => packets.push(x), packet => recorded.push(packet))
  assert.equal(audio.source, undefined)
  audio.start({})
  await new Promise(setImmediate)
  assert.deepEqual(events, ['starting', 'unavailable'])
  assert.equal(feeds[0].signal.aborted, true)
  audio.start({})
  await new Promise(setImmediate)
  feeds[0].send({ timestamp: 100, data: new Uint8Array(4) })
  assert.equal(packets.length, 1)
  assert.equal(events.at(-1), 'playing')
  assert.equal(audio.source, feeds[1].signal)
  for (let i = 0; i < 20; i++) feeds[1].send({ timestamp: i + 3, data: new Uint8Array(4) })
  assert.equal(packets.length, 8)
  assert.equal(recorded.length, 21)
  await audio.stop()
  assert.equal(audio.source, undefined)
  assert.equal(events.at(-1), 'off')
  assert.ok(feeds[1].signal.aborted)
})
