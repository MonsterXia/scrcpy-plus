// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { targets } = require('./comparison.cjs')

function simulate(audit) {
  const scratch = require('electron').app.getAppPath()
  const { MergedVideo } = require(path.join(scratch, 'merged-video.cjs'))
  const sessions = new Map()
  let layout = 'independent'
  audit.recordings = []
  const video = new MergedVideo({
    async choose() {
      // Per locale: cancel the first picker, save, then fail to open a missing directory.
      const n = audit.recordings.length
      if (n % 3 === 1) return undefined
      return path.join(scratch, n % 3 === 2 ? '' : 'missing', 'take-' + n + '.webm')
    },
    pin({ key, id }) {
      const device = sessions.get(key)
      assert.equal(device.id, id)
      assert.equal(layout, 'merged')
      const take = audit.recordings.at(-1)
      return {
        current: () => sessions.get(key) === device && !(device.platform === 'android' && take.times.length >= 3),
        indicate: active => take.indicators.push([key, active]),
        async read(signal) {
          signal.throwIfAborted()
          const n = take.reads[key] = (take.reads[key] || 0) + 1
          // Android changes every tick and disconnects after three writes.
          // iPhone holds each color for three ticks, Harmony stays static.
          const color = device.platform === 'android' ? [220, 20 * n, 25]
            : device.platform === 'harmony' ? [30, 200, 25]
            : [20, n <= 3 ? 25 : 190, 220]
          return Buffer.alloc(360 * 640 * 4, Buffer.from([...color, 255]))
        },
      }
    },
  })
  return {
    getMirrorSessions: () => [...sessions.values()],
    getMirrorLayout: () => layout,
    applyMirrorLayout(_, request) { layout = request.layout },
    showScreencast(_, key) {
      const target = targets.find(t => t.key === key)
      assert.ok(target)
      sessions.set(key, { ...target, deviceKey: key, id: 'mirror-' + key, state: 'running' })
    },
    syncTap(_, request) {
      assert.equal(layout, 'merged')
      assert.equal(request.command, 'choices')
      return { rows: [], choices: targets.map(t => ({ key: t.key, name: t.name + ' · ' + t.platform })) }
    },
    async mergedVideo(_, request) {
      if (request.command === 'start') audit.recordings.push({
        keys: request.columns.map(column => column.key), reads: {}, indicators: [], times: [],
      })
      const result = await video.handle(request)
      if (request.command === 'write') audit.recordings.at(-1).times.push(request.timestamp)
      if (request.command === 'finish') audit.recordings.at(-1).elapsed = request.elapsed
      return result
    },
  }
}

// Play the completed file through Chromium. Inspect decoded pixels, never the
// original canvas or a mock decoder. The output video stays in scratch.
async function play(base64) {
  const video = document.createElement('video')
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], { type: 'video/webm' }))
  video.muted = true
  let stream
  try {
    const wait = event => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Video timeout: ' + event)), 5000)
      video.onerror = () => { clearTimeout(timeout); reject(Error(video.error.message)) }
      video.addEventListener(event, () => { clearTimeout(timeout); resolve() }, { once: true })
    })
    const loaded = wait('loadeddata')
    video.src = url
    await loaded
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    function sample() {
      ctx.drawImage(video, 0, 0)
      return Array.from({ length: canvas.width / 360 }, (_, index) =>
        [...ctx.getImageData(index * 360 + 50, 120, 1, 1).data].slice(0, 3))
    }
    stream = video.captureStream()
    const presented = new Promise(resolve => video.requestVideoFrameCallback((_, metadata) => {
      resolve({ first: sample(), timestamp: metadata.mediaTime })
    }))
    await video.play()
    const { first, timestamp } = await presented
    const tracks = stream.getTracks().map(track => track.kind)
    if (!video.ended) await wait('ended')
    return { width: canvas.width, height: canvas.height, duration: video.duration, tracks, first, timestamp, last: sample() }
  } finally {
    stream?.getTracks().forEach(track => track.stop())
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

async function drive({ app, page, audit, act, capture, scratch }) {
  await capture('runtime', { encoders: await page.evaluate(() => ({
    webCodecs: typeof VideoEncoder, videoFrame: typeof VideoFrame, canvas: typeof OffscreenCanvas,
  })) })
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const record = panel.locator('[data-action="merged-video"]')
  const dialog = page.getByRole('dialog')
  const save = dialog.locator('footer [data-tone="primary"]')
  const [android, , ios] = targets
  async function select(columns) {
    await act(record)
    await dialog.getByRole('checkbox').nth(2).waitFor()
    assert.equal(await dialog.locator('input:checked').count(), 0)
    assert.ok(await save.isDisabled())
    await page.keyboard.press('Shift+Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
    for (const t of columns) {
      await act(dialog.getByRole('checkbox', { name: new RegExp(t.name) }), 'check')
      if (t === columns[0]) assert.ok(await save.isDisabled())
    }
    assert.ok(await save.isEnabled())
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  }
  async function close() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.ok(await record.evaluate(el => el === document.activeElement))
  }
  for (const [locale, theme, columns] of [['en-US', 'light', [android, ios]], ['zh-CN', 'dark', targets]]) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', locale)
    await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
    if (locale === 'en-US') {
      for (const t of targets) await act(panel.locator('[data-device-row="' + t.key + '"] input'), 'check')
      await act(panel.locator('[data-action="start-selected"]'))
      await act(panel.locator('[data-layout="merged"]'))
    } else await (await app.browserWindow(page)).evaluate(win => win.setSize(940, 690))
    await select(columns)
    await act(save)
    await dialog.locator('footer [data-tone="primary"]:enabled').waitFor()
    const cancelled = (await audit()).recordings.at(-1)
    assert.deepEqual(cancelled.reads, {})
    assert.ok(cancelled.indicators.every(([, active]) => !active))
    assert.equal(await dialog.locator('input:checked').count(), columns.length)
    await capture('cancelled-' + locale)
    await act(save)
    await dialog.locator('[data-video-recording]').waitFor()
    const finish = dialog.locator('[data-action="finish-video"]')
    await finish.waitFor()
    await capture('recording-' + locale)
    const deadline = Date.now() + 6000
    while ((await audit()).recordings.at(-1).times.length < 6) {
      assert.ok(Date.now() < deadline, 'No progress after disconnect')
      await page.waitForTimeout(50)
    }
    await act(finish)
    await dialog.locator('[data-video-saved]').waitFor()
    const { recordings } = await audit()
    const take = recordings.at(-1)
    const keys = columns.map(t => t.key)
    assert.deepEqual(take.keys, keys)
    assert.deepEqual(Object.keys(take.reads), keys)
    assert.equal(take.reads[android.key], 3)
    assert.ok(take.reads[ios.key] >= 6)
    for (const key of keys) assert.deepEqual(take.indicators.filter(([k]) => k === key).map(([, state]) => state), [true, false])
    const bytes = await fs.readFile(path.join(scratch, 'take-' + recordings.length + '.webm'))
    const movie = await page.evaluate(play, bytes.toString('base64'))
    await capture('saved-' + locale, { movie })
    assert.equal(movie.width, 360 * keys.length)
    assert.equal(movie.height, 640)
    assert.deepEqual(movie.tracks, ['video'])
    assert.ok(Math.abs(movie.duration * 1000 - Math.max(take.elapsed, take.times.at(-1) + 100)) < 2)
    const red = ([r, g, b]) => r > 160 && g < 100 && b < 80
    const green = ([r, g, b]) => r < 80 && g > 150 && b < 80
    assert.ok(red(movie.first[0]), JSON.stringify(movie))
    assert.ok(Math.max(...movie.last[0]) < 100, 'Disconnected column should be a dark placeholder')
    if (keys.length === 3) assert.ok(green(movie.first[1]) && green(movie.last[1]))
    assert.ok(movie.first.at(-1)[2] > 160 && movie.first.at(-1)[1] < 80)
    assert.ok(movie.last.at(-1)[2] > 160 && movie.last.at(-1)[1] > 140)
    await close()
    await select(columns)
    await act(save)
    await dialog.locator('[data-video-failed]').waitFor()
    assert.deepEqual((await audit()).recordings.at(-1).reads, {})
    await capture('failed-open-' + locale)
    await close()
  }
  const files = await fs.readdir(scratch)
  assert.deepEqual(files.filter(file => file.endsWith('.webm')).sort(), ['take-2.webm', 'take-5.webm'])
  assert.ok(!files.some(file => file.startsWith('.merged-')))
}

module.exports = { targets, simulate, drive }
