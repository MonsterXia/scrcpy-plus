// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { DevicePlayer } = load('src/renderer/native-mirror/DevicePlayer.ts')

function context() {
  const nodes = []
  return {
    state: 'running', currentTime: 1, nodes, destination: {},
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
  assert.equal(sample.target, first.destination)
  assert.equal(next.startTime, sample.startTime + .02)
  a.mute(true)
  a.play(stereo)
  assert.equal(first.nodes.length, 2)
  assert.ok(first.nodes.every(x => x.stopped && !x.target))
  assert.equal(second.nodes[0].target, second.destination)
  a.mute(false)
  first.currentTime = 6
  for (let n = 0; n < 10000; n++) a.play(stereo)
  assert.ok(first.nodes.filter(x => !x.stopped).length < 16)
  assert.ok(first.nodes.at(-1).startTime - first.currentTime <= .25)
  a.close()
  assert.equal(first.state, 'closed')
  assert.equal(second.state, 'running')
  second.state = 'suspended'
  assert.throws(() => b.play(stereo), /interrupted/)
  b.close()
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
