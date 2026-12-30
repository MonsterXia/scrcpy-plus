// SPDX-License-Identifier: MIT
// node script/render-product-demo.cjs .device-regression/evidence/product-film-XXXXXX
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { desktopProbeOptions } = require('./lib/desktop-probe-profile.cjs')
const { cues, chapters, length, timing, vtt, player } = require('../test/fixtures/product/timeline.cjs')
const root = path.resolve(__dirname, '..')
const showcase = path.join(root, 'docs/scrcpy-plus/showcase')
const hash = data => createHash('sha256').update(data).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))

function windowForFilm() {
  const { BrowserWindow } = require('electron')
  const win = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false,
  } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] },
    (_request, callback) => callback({ cancel: true }))
  return win
}

async function check(output, take) {
  const verify = require('../test/fixtures/product/verify-film.cjs')
  const win = windowForFilm()
  const subtitles = {}
  for (const name of ['zh', 'en', 'chapters']) {
    const file = fs.readFileSync(path.join(output, name + '.vtt'), 'utf8').replaceAll('\r\n', '\n')
    assert.equal(file, name === 'chapters' ? vtt(chapters, 1) : vtt(cues, name === 'zh' ? 2 : 3))
    subtitles[name] = file
  }
  await win.loadFile(path.join(output, 'watch.html'))
  const { source, build } = take ?? await win.webContents.executeJavaScript('JSON.parse(document.querySelector("#data").textContent)')
  assert.match(source, /^[a-f0-9]{40}$/)
  const config = { source, build, subtitles, duration: length / 10, chapters }
  const counts = await win.webContents.executeJavaScript('(' + verify.toString() + ')(' + JSON.stringify(config) + ')', true)
  assert.deepEqual(Array.from(counts), [cues.length, cues.length, chapters.length])
  win.destroy()
  console.log('PASS offline playback', source, counts)
}

async function render() {
  const { app } = require('electron')
  const profile = process.env.SCRCPY_PLUS_PROFILE
  assert.equal(app.getPath('userData'), profile)
  const input = process.env.PRODUCT_TAKE
  const output = process.env.PRODUCT_OUTPUT
  if (input === '--check') return check(showcase)
  const report = read(path.join(input, 'report.json'))
  assert.ok(report.feature === 'product-film' && report.passed && report.cleaned && report.unexpectedHdcCommands === 0)
  const take = read(path.join(input, 'take.json'))
  const plan = timing(take)
  const { SilentWebm, webmDuration } = require('../test/helpers/load-automation.cjs')('src/common/silentWebm.ts')
  const compositor = require('../test/fixtures/product/compositor.cjs')
  const win = windowForFilm()
  const html = path.join(profile, 'render.html')
  fs.writeFileSync(html, `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:">`)
  await win.loadFile(html)
  const config = { source: take.source.slice(0, 8), build: take.build, chapters, length }
  const run = js => win.webContents.executeJavaScript(js)
  await run('(' + compositor.toString() + ')(' + JSON.stringify(config) + ')')
  const mux = new SilentWebm(1440, 1080)
  const chunks = []
  let previous
  for (const [tick, item] of plan.entries()) {
    const { id } = item
    let image
    if (previous !== id) {
      const file = id === 'mirrors' ? 'mirrors.png' : path.join('frames', id + '.png')
      const data = fs.readFileSync(path.join(input, file))
      assert.equal(hash(data), id === 'mirrors' ? take.mirrors : id)
      image = data.toString('base64')
      previous = id
    }
    const { packet, poster } = await run('composite(' + JSON.stringify({ ...item, tick, image }) + ')')
    if (!tick) fs.writeFileSync(path.join(output, 'cover.png'), Buffer.from(poster, 'base64'), { flag: 'wx' })
    for (const { bytes, ms, key } of packet) {
      assert.equal(ms, chunks.length * 100, 'Encoder dropped a frame')
      if (cues.some(([at]) => at * 100 === ms)) assert.ok(key)
      chunks.push(mux.frame(bytes, ms, key))
    }
  }
  win.destroy()
  assert.equal(chunks.length, length)
  const video = Buffer.concat(chunks)
  const duration = webmDuration(length * 100)
  video.set(duration.bytes, duration.offset)
  fs.writeFileSync(path.join(output, 'walkthrough.webm'), video, { flag: 'wx' })
  const subtitles = { zh: vtt(cues, 2), en: vtt(cues, 3), chapters: vtt(chapters, 1) }
  for (const [file, text] of Object.entries(subtitles))
    fs.writeFileSync(path.join(output, file + '.vtt'), text, { flag: 'wx' })
  const template = fs.readFileSync(path.join(showcase, 'watch.html'), 'utf8')
  fs.writeFileSync(path.join(output, 'watch.html'), player(template, take, subtitles), { flag: 'wx' })
  console.log(JSON.stringify({ build: take.source, frames: chunks.length, ms: length * 100, bytes: video.length, sha256: hash(video) }))
  await check(output, take)
}

async function main() {
  assert.equal(process.argv.length, 3, 'Pass --check or one product-film evidence directory')
  const checking = process.argv[2] === '--check'
  const input = checking ? '--check' : fs.realpathSync(process.argv[2])
  if (!checking) {
    assert.equal(path.dirname(input), fs.realpathSync(path.join(root, '.device-regression/evidence')))
    assert.match(path.basename(input), /^product-film-[a-zA-Z0-9]{6}$/)
  }
  const output = checking ? showcase : fs.mkdtempSync(path.join(input, 'video-'))
  const profile = fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()), 'product-film-'))
  const { args, env } = desktopProbeOptions(profile, { args: [__filename] })
  delete env.ELECTRON_RUN_AS_NODE
  env.PRODUCT_TAKE = input
  env.PRODUCT_OUTPUT = output
  try {
    execFileSync(require('electron'), args, { cwd: root, env, windowsHide: true, stdio: 'inherit', timeout: 180000 })
    assert.ok(fs.statSync(path.join(output, 'walkthrough.webm')).size > 0)
  } finally {
    await fs.promises.rm(profile, { recursive: true, maxRetries: 6 })
    assert.ok(!fs.existsSync(profile))
  }
  console.log('Film:', output)
}

if (process.versions.electron) {
  const { app } = require('electron')
  app.on('window-all-closed', () => {})
  app.whenReady().then(render).then(() => app.exit(0), e => { console.error(e); app.exit(1) })
} else main().catch(e => { console.error(e); process.exitCode = 1 })
