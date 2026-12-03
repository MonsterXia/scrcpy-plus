// Launch this fixture with a disposable Electron distribution.
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')
const { app, BrowserWindow } = require('electron')

function pcmWave() {
  const frames = 8192
  const data = Buffer.alloc(44 + frames * 2)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(48000, 24)
  data.writeUInt32LE(96000, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(frames * 2, 40)
  for (let offset = 44; offset < data.length; offset += 2) data.writeInt16LE(2048, offset)
  return data
}

// The same constant-amplitude PCM encoded by macOS afconvert -f flac -d flac.
const flac = 'ZkxhQwAAACISABIAAAALAAANC7gA8AAAIAB1eGAoizTOax2+0E14kAxihAAANgUAAABBcHBsZQEAAAAlAAAAV0FWRUZPUk1BVEVYVEVOU0lCTEVfQ0hBTk5FTF9NQVNLPTB4NP/4WggAgQEAIatZ//h6CAEN/7YBACGEaA=='

async function decode(encoded) {
  const context = new OfflineAudioContext(1, 8192, 48000)
  try {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
    const audio = await context.decodeAudioData(bytes.buffer)
    return { frames: audio.length, channels: audio.numberOfChannels, firstSample: audio.getChannelData(0)[0] }
  } catch (error) {
    return { error: error.name }
  }
}

app.whenReady().then(async () => {
  assert.equal(process.versions.electron, '45.0.0')
  const variant = app.commandLine.getSwitchValue('probe-library')
  assert.ok(['official', 'rebuilt'].includes(variant))
  const window = new BrowserWindow({ show: false })
  await window.loadURL('about:blank')
  const results = {}
  for (const [format, encoded] of Object.entries({ wav: pcmWave().toString('base64'), flac })) {
    const result = await window.webContents.executeJavaScript(`(${decode})(${JSON.stringify(encoded)})`)
    results[format] = result
    if (format === 'flac' && variant === 'rebuilt') {
      assert.deepEqual(result, { error: 'EncodingError' })
    } else {
      assert.equal(result.channels, 1)
      assert.equal(result.frames, 8192)
      assert.ok(Math.abs(result.firstSample - 0.0625) < 0.00001)
    }
  }
  writeFileSync(app.commandLine.getSwitchValue('probe-report'), JSON.stringify({ variant, results }), { flag: 'wx' })
  app.quit()
}).catch(error => {
  console.error(error)
  app.exit(1)
})
