// SPDX-License-Identifier: MIT
// Trusted Chromium drops, production preload, renderer and file queue.
// No device discovery, package installation or physical transport.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const electron = require('electron')
const { app, BrowserWindow, ipcMain, nativeImage } = electron
const load = require('../../helpers/load-automation.cjs')
const locale = process.env.PANES_LOCALE
const evidence = process.env.PANES_EVIDENCE
const profile = process.env.SCRCPY_PLUS_PROFILE
const labels = require('../../../src/common/langs/' + locale + '.json')
const report = { locale, theme: locale === 'zh-CN' ? 'dark' : 'light', electron: process.versions.electron,
  pid: process.pid, steps: [], leases: [], confirmations: [], sent: [], verified: [], installs: [], inputs: [], errors: [], passed: false }

async function until(test, description) {
  const deadline = Date.now() + 5000
  while (!await test()) {
    assert.deepEqual(report.errors, [])
    assert.ok(Date.now() < deadline, 'Timeout waiting for ' + description)
    await delay(25)
  }
}

// Model each remote filesystem in memory. Inspect commands without executing them.
// Production code owns staging, hashing, publishing, verification and cleanup.
function files(tiles, sources) {
  const operations = load('src/main/lib/devices/deviceFileOperations.ts')
  const { initDeviceFiles } = load('src/main/lib/devices/deviceFiles.ts', {
    electron: { BrowserWindow, ipcMain: {
      handle(channel, handler) {
        ipcMain.handle(channel, (event, ...args) => {
          if (channel === 'confirmMirrorMedia') report.confirmations.push(owner(event.sender).deviceKey)
          return handler(event, ...args)
        })
      },
    } },
    'share/main/lib/util': { resolve: file => path.resolve('dist', file), getUserDataPath: file => path.join(profile, file) },
    'share/common/util': { isDev: () => false },
    './deviceFileOperations': operations,
    './deviceFileTransport': { withDeviceFileConnection },
  })
  const byKey = key => tiles.find(tile => tile.deviceKey === key)
  const owner = doc => tiles.find(tile => tile.doc === doc)
  function reportSource(event) {
    const tile = owner(event.sender)
    assert.equal(tile.frame, event.senderFrame)
    const { target, backend } = tile
    return { target, backend, connected: () => tile.backend === backend && tile.target === target }
  }
  const { mirrorMediaSource } = load('src/main/window/mirrorMedia.ts', {
    './nativeMirror': { nativeMirrors: { reportSource } },
    './screencast': { reportSource, isCaptureDocument: doc => owner(doc)?.platform === 'harmony' },
  })
  const workspace = new BrowserWindow({ show: false })
  return initDeviceFiles(workspace.webContents, key => byKey(key)?.target, undefined, mirrorMediaSource)

  function withDeviceFileConnection(target, _cancelled, work) {
    const tile = byKey(target.key)
    const generation = target.connectionGeneration
    report.leases.push([target.key, generation])
    assert.ok(tile && tile.platform !== 'ios' && tile.target.connectionGeneration === generation)
    const { remote, directory } = tile
    return work({
      generation, signal: new AbortController().signal,
      backend: ({ signal }) => operations.createDeviceFileBackend({
        signal,
        async send(local, destination) {
          assert.ok(sources.has(local))
          assert.equal(path.posix.dirname(path.posix.dirname(destination)), directory)
          assert.match(destination, /\/\.scrcpy-plus-[\da-f-]+\/upload$/)
          report.sent.push([target.key, path.basename(local)])
          await tile.hold?.promise
          signal.throwIfAborted()
          remote.set(destination, fs.readFileSync(local))
        },
        async shell(command) {
          const digest = /digest=\$\(sha256sum < '([^']+)'\)/.exec(command)
          if (digest) {
            const bytes = remote.get(digest[1])
            assert.ok(bytes)
            const hash = createHash('sha256').update(bytes).digest('hex')
            if (path.posix.dirname(digest[1]) === directory) report.verified.push([target.key, digest[1], hash])
            return 'SCRCPY_FILES:' + hash
          }
          const publish = /reply=\$\(publish '([^']+)' '([^']+)'/.exec(command)
          if (publish) {
            const [, from, to] = publish
            assert.ok(remote.has(from))
            if (remote.has(to)) return 'SCRCPY_FILES:exists'
            remote.set(to, remote.get(from))
            return 'SCRCPY_FILES:ok'
          }
          const remove = /rmdir '([^']+)'/.exec(command)
          if (remove) {
            remote.delete(remove[1] + '/upload')
            return 'SCRCPY_FILES:ok'
          }
          if (command.includes(`-w '${directory}'`)) {
            assert.ok(command.includes(`-d '${directory}'`) && command.includes(`-x '${directory}'`))
            if (tile.denied) return 'SCRCPY_FILES:permission'
          } else assert.ok(command.includes(`mkdir '${directory}/.scrcpy-plus-`))
          const destination = /\[ -L '([^']+)' \]/.exec(command)?.[1]
          assert.equal(path.posix.dirname(destination), directory)
          return remote.has(destination) ? 'SCRCPY_FILES:exists' : 'SCRCPY_FILES:ok'
        },
      }),
    })
  }
}

async function center(tile, selector) {
  const point = await tile.read(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    const rect = el?.getBoundingClientRect()
    if (!rect || rect.left < 0 || rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight) return null
    const x = Math.round(rect.x + rect.width / 2), y = Math.round(rect.y + rect.height / 2)
    return el.contains(document.elementFromPoint(x, y)) && { x, y }
  })()`)
  assert.ok(point, tile.deviceKey + ' cannot reach ' + selector)
  return point
}

async function drop(tile, ...files) {
  if (tile.window.mirrorHost) await tile.window.focusMirrorTile()
  else {
    tile.window.show()
    tile.doc.focus()
  }
  const point = await center(tile, 'canvas')
  const data = { items: [], files, dragOperationsMask: 1 }
  const cdp = tile.doc.debugger
  cdp.attach()
  try {
    for (const type of ['dragEnter', 'dragOver', 'drop'])
      await cdp.sendCommand('Input.dispatchDragEvent', { type, ...point, data })
  } finally { cdp.detach() }
}

async function click(tile, action) {
  const point = await center(tile, `button[data-media-upload="${action}"]:enabled`)
  for (const type of ['mouseDown', 'mouseUp']) {
    tile.doc.sendInputEvent({ type, ...point, button: 'left', clickCount: 1,
      modifiers: type === 'mouseUp' ? [] : ['leftbuttondown'] })
  }
}

const dialog = 'dialog[open]:has([data-media-stage])'
async function stage(tile, name, expected, ...texts) {
  const step = { name, expected, device: tile.deviceKey, merged: !!tile.window.mirrorHost }
  report.steps.push(step)
  await until(async () => {
    step.state = await tile.read(`(() => {
      const pane = document.querySelector('${dialog}')
      return pane && {
        stage: pane.querySelector('[data-media-stage]').dataset.mediaStage,
        text: pane.innerText,
        rows: [...pane.querySelectorAll('li[data-file-status]')].map(row => row.dataset.fileStatus),
        focus: pane.contains(document.activeElement),
        overflow: pane.scrollWidth > pane.clientWidth + 1,
      }
    })()`)
    return step.state?.stage === expected
  }, name)
  const { text, rows, overflow } = step.state
  assert.ok(!overflow)
  for (const message of [labels.mirrorMediaTitle, ...texts]) assert.ok(message && text.includes(message), `${name}: ${message} in ${text}`)
  await tile.read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
  const png = `${locale}-${name}.png`
  const image = await tile.doc.capturePage()
  assert.ok(!image.isEmpty())
  fs.writeFileSync(path.join(evidence, png), image.toPNG())
  step.captures = [png]
  return rows
}

async function dismiss(tile, action = 'close') {
  await click(tile, action)
  await until(() => tile.read(`!document.querySelector('${dialog}')`), 'dialog closed')
}

async function exercise() {
  assert.equal(path.resolve(app.getPath('userData')), path.resolve(profile))
  const sources = new Set()
  function source(name, data) {
    const file = path.join(profile, name)
    fs.writeFileSync(file, data, { flag: 'wx' })
    sources.add(file)
    return file
  }
  const photo = source('晴天 & 1.PNG', nativeImage.createFromBitmap(Buffer.alloc(16, 100), { width: 2, height: 2 }).toPNG())
  const other = source('other.jfif', nativeImage.createFromPath(photo).toJPEG(90))
  const unknown = source('unknown.mediafixture', fs.readFileSync(photo))
  const apk = source('app.apk', 'not an application')
  const hap = source('app.hap', 'not an application')
  const api = load('src/main/window/mergedMirrors.ts', {
    electron, 'share/main/lib/window': {
      create({ width, height, minWidth, minHeight, acceptFirstMouse }) {
        const host = new BrowserWindow({ show: false, width, height, minWidth, minHeight, acceptFirstMouse })
        host.setMenu(null)
        return host
      },
    },
  })
  ipcMain.handle('mergedPane', api.requestMergedPane)
  for (const channel of ['beginMirrorApkBatch', 'installMirrorApk', 'installBundle', 'android:installBundle', 'android:beginInstall']) {
    ipcMain.handle(channel, () => { report.installs.push(channel); throw Error('Unexpected install request') })
  }
  const { add, tiles } = require('./devices.cjs')(report)
  const a = add('android', 'Twins', [52, 143, 181])
  const b = add('android', 'Twins', [33, 146, 118])
  const h = add('harmony', 'Harmony', [193, 119, 42])
  const i = add('ios', 'iPhone', [137, 83, 164])
  const dispose = files(tiles, sources)
  await Promise.all(tiles.map(async (tile, index) => {
    tile.remote = new Map()
    tile.directory = tile === h ? '/data/local/tmp' : '/sdcard/Download'
    tile.target.connectionGeneration = index + 1
    if (tile.platform === 'android') {
      tile.target.androidAttachment = 10 + index
      tile.backend = { fileGeneration: tile.target.connectionGeneration }
    }
    const page = tile === h ? 'screencast' : 'native-mirror'
    tile.window.setMenu(null)
    tile.window.setPosition(index * 165, 50)
    tile.window.showInactive()
    await tile.doc.loadFile(path.resolve('dist/renderer/index.html'), { query: { page } })
    tile.frame = tile.doc.mainFrame
    tile.doc.on('did-start-navigation', () => report.errors.push('Unexpected navigation on ' + tile.deviceKey))
    await until(() => tile.window.mirrorRatio === 180 / 320 &&
      tile.read('document.querySelector("canvas")?.width === 180'), 'frame on ' + tile.deviceKey).catch(async error => {
      console.error(tile.deviceKey, tile.window.mirrorRatio, tile.generation, await tile.read('document.body.innerText'))
      throw error
    })
    assert.equal(await tile.read('document.documentElement.lang'), locale)
    assert.equal(await tile.read('document.body.classList.contains("-theme-with-dark-background")'), report.theme === 'dark')
    // An attachment alone allows media transfers, but cannot pin display power
    // when discovery did not establish the USB source.
    if (tile.platform === 'android')
      assert.equal(await tile.read('!!document.querySelector("[data-display-power]")'), false)
  }))

  // The two opaque synthetic canvases supply VP8 keyframes via Chromium's WebP encoder.
  const { SilentWebm, webmDuration } = load('src/common/silentWebm.ts')
  const writer = new SilentWebm(180, 320)
  const frames = []
  for (const tile of [a, h]) {
    const url = await tile.read(`document.querySelector('canvas').toDataURL('image/webp')`)
    const bytes = Buffer.from(url.split(',')[1], 'base64')
    const offset = bytes.indexOf('VP8 ')
    assert.ok(offset >= 12)
    frames.push(writer.frame(bytes.subarray(offset + 8, offset + 8 + bytes.readUInt32LE(offset + 4)), frames.length * 100, true))
  }
  const clip = Buffer.concat(frames)
  const duration = webmDuration(200)
  clip.set(duration.bytes, duration.offset)
  const video = source('clip.webm', clip)

  const forged = await a.read(`main.runMirrorMedia('forged', [${JSON.stringify(photo)}])`)
  assert.deepEqual(forged, { status: 'error', error: 'invalid' })
  assert.deepEqual(report.leases, [])
  report.steps.push({ name: 'untrusted-path', forged })

  async function preview(tile, name, candidates, expected, ...messages) {
    const before = report.sent.length
    const leases = report.leases.length
    await drop(tile, ...candidates)
    const actual = await stage(tile, name, 'confirm', tile.target.mirrorHeading.name, tile.deviceKey, tile.directory,
      ...candidates.map(file => path.basename(file)), ...messages)
    assert.deepEqual(actual, expected)
    assert.deepEqual(report.leases.slice(leases), [[tile.deviceKey, tile.target.connectionGeneration]])
    assert.equal(report.sent.length, before)
  }

  async function upload(tile, name, accepted, skipped = 0) {
    const before = report.sent.length
    await click(tile, 'confirm')
    if (tile.hold) {
      await until(() => report.sent.length > before, 'active transfer')
      const rows = await stage(tile, name + '-progress', 'progress')
      assert.ok(rows.includes('transfer'))
      tile.hold.resolve()
      tile.hold = undefined
    }
    const summary = labels.fileQueueSummary.replace('{{done}}', accepted.length).replace('{{skipped}}', skipped)
      .replace('{{failed}}', '0').replace('{{recovery}}', '0')
    const rows = await stage(tile, name, 'result', summary)
    assert.deepEqual(rows, [...accepted.map(() => 'done'), ...Array(skipped).fill('skipped')])
    assert.deepEqual(report.sent.slice(before), accepted.map(file => [tile.deviceKey, path.basename(file)]))
    assert.deepEqual(report.verified.slice(before), accepted.map(file => {
      const destination = tile.directory + '/' + path.basename(file)
      const bytes = fs.readFileSync(file)
      assert.deepEqual(tile.remote.get(destination), bytes)
      return [tile.deviceKey, destination, createHash('sha256').update(bytes).digest('hex')]
    }))
    await dismiss(tile)
  }

  await preview(a, 'android-alone-preview', [photo], ['queued'])
  await upload(a, 'android-alone-result', [photo])
  assert.equal(b.remote.size, 0)
  await preview(h, 'harmony-alone-preview', [video], ['queued'])
  await upload(h, 'harmony-alone-result', [video])

  api.showMergedMirrors(() => tiles)
  for (const tile of tiles) {
    await until(() => tile.read('document.getElementById("merged-mirror-label")?.dataset.count === "4"'), 'merged heading')
    assert.equal(api.mergedDeviceKey(tile.doc), tile.deviceKey)
    assert.equal(tile.doc.mainFrame, tile.frame)
  }
  b.hold = Promise.withResolvers()
  await preview(b, 'android-mixed', [video, photo, apk], ['queued', 'queued'], labels.mirrorMediaPackagesExcluded)
  await upload(b, 'android-merged', [video, photo])
  assert.equal(a.remote.size, 1)
  await preview(h, 'harmony-mixed', [photo, hap, video], ['queued', 'skipped'],
    labels.mirrorMediaPackagesExcluded, labels.deviceFilesExists)
  await upload(h, 'harmony-merged', [photo], 1)

  const sent = report.sent.length
  for (const [tile, pkg] of [[a, apk], [h, hap]]) {
    const leases = report.leases.length
    await drop(tile, pkg, unknown)
    await stage(tile, tile.platform + '-unknown', 'error', labels.mirrorMediaUnsupported,
      labels.mirrorMediaPackagesExcluded, path.basename(pkg), path.basename(unknown))
    await dismiss(tile)
    assert.equal(report.leases.length, leases)
    assert.deepEqual(report.installs, [])
  }
  await preview(a, 'all-conflicts', [photo], ['skipped'], labels.deviceFilesExists)
  assert.ok(await a.read(`!!document.querySelector('button[data-media-upload="confirm"]:disabled')`))
  await dismiss(a, 'cancel')
  await h.read(`void main.on('deviceFileBatch', id => { window.mediaId = id })`)
  await preview(h, 'cancel', [other, hap], ['queued'], labels.mirrorMediaPackagesExcluded)
  assert.ok(await h.read('window.mediaId'))
  await h.read('main.confirmMirrorMedia(window.mediaId)')
  assert.deepEqual(report.confirmations, [a.deviceKey, h.deviceKey, b.deviceKey, h.deviceKey])
  const press = keyCode => {
    for (const type of ['keyDown', 'keyUp']) h.doc.sendInputEvent({ type, keyCode })
  }
  assert.equal(await h.read('document.activeElement.dataset.mediaUpload'), 'cancel')
  press('Tab')
  await until(() => h.read('document.activeElement.dataset.mediaUpload === "confirm"'), 'Tab in media dialog')
  press('Escape')
  await until(() => h.read(`!document.querySelector('${dialog}')`), 'Escape cancelled preview')
  assert.equal(report.sent.length, sent)

  a.denied = true
  await drop(a, video)
  await stage(a, 'no-permission', 'error', labels.mirrorMediaNoWrite.replace('{{path}}', a.directory))
  await dismiss(a)
  await preview(b, 'before-reconnect', [other, apk], ['queued'], labels.mirrorMediaPackagesExcluded)
  b.backend.fileGeneration++
  await click(b, 'confirm')
  await stage(b, 'reconnected', 'error', labels.targetNotConnected)
  await dismiss(b)
  const leases = report.leases.length
  await drop(i, photo)
  await stage(i, 'ios-read-only', 'error', labels.mirrorMediaIos)
  await dismiss(i)
  assert.equal(report.leases.length, leases)
  assert.equal(report.sent.length, sent)
  assert.deepEqual(tiles.map(tile => tile.remote.size), [1, 2, 2, 0])
  assert.deepEqual(report.installs, [])
  assert.deepEqual(report.inputs, [])
  assert.deepEqual(report.errors, [])
  await dispose()
  api.closeMergedMirrors()
  for (const tile of tiles) tile.doc.close()
  await until(() => tiles.every(tile => tile.doc.isDestroyed()), 'closing owned views')
  report.passed = true
}

app.on('window-all-closed', () => {})
app.whenReady().then(exercise).catch(error => {
  report.error = error.stack
  console.error(error)
}).finally(() => {
  fs.writeFileSync(path.join(evidence, locale + '.json'), JSON.stringify(report, null, 2) + '\n')
  app.exit(report.passed ? 0 : 1)
})
