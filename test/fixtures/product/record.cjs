// SPDX-License-Identifier: MIT
// Chromium supplies the main window's actual composited frames. Never record
// the monitor, other windows, audio, clipboard, tooltips or native file picker.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

// The preview and its JSON both contain the newly generated report ID.
// Only accept a settled view where both occurrences have scrolled out.
function safePreview() {
  const json = document.querySelector('[data-flow="repro-preview"]')
  const report = document.querySelector('[data-flow="issue"] > pre')
  if (!json || !report) return false
  const id = JSON.parse(json.innerText).reproduction.issueId
  if (!id) return false
  return [report, json].every(block => {
    const text = block.firstChild
    if (block.childNodes.length !== 1 || text.nodeType !== Node.TEXT_NODE) return false
    const start = text.data.indexOf(id)
    if (start < 0 || text.data.lastIndexOf(id) !== start) return false
    const range = document.createRange()
    range.setStart(text, start)
    range.setEnd(text, start + id.length)
    const bounds = range.getBoundingClientRect()
    for (let el = block; el; el = el.parentElement) {
      if (getComputedStyle(el).overflowY !== 'visible' &&
          bounds.bottom <= el.getBoundingClientRect().top + el.clientTop) return true
    }
    return false
  })
}

module.exports = function recorder({ page, evidence, act }) {
  const frames = [], marks = [], presses = []
  const images = new Map()
  const start = performance.now()
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  assert.match(source, /^[0-9a-f]{40}$/)
  execFileSync('git', ['diff', '--exit-code', 'HEAD', '--', 'src', 'package.json', 'package-lock.json'])
  const platform = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform] || process.platform
  const build = platform + ' ' + process.arch + ' · ' + require('../../../package.json').version + ' dev'
  const now = () => Math.round(performance.now() - start)
  let cdp, manual = false, paused = false, error
  function record(data) {
    if (paused || error) return
    const id = createHash('sha256').update(data).digest('hex')
    if (frames.at(-1)?.id === id) return
    assert.equal(data.readUInt32BE(16), 1280, 'Use 100% display scaling')
    assert.equal(data.readUInt32BE(20), 860)
    if (images.size >= 500) throw Error('Too many frames')
    images.set(id, data)
    frames.push({ at: now(), id })
  }
  async function still() {
    if (manual) assert.ok(await page.evaluate(safePreview), 'Preview contains a visible report ID')
    record(await page.screenshot({ type: 'png' }))
  }
  async function mark(name) {
    if (error) throw error
    await still()
    marks.push({ name, at: now() })
    await delay(360)
  }
  return {
    async start() {
      cdp = await page.context().newCDPSession(page)
      cdp.on('Page.screencastFrame', ({ sessionId, data }) => {
        cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
        if (!manual) {
          try { record(Buffer.from(data, 'base64')) } catch (e) { error = e }
        }
      })
      await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
      await mark('editor')
    },
    mark,
    async action(locator, action = 'click', value) {
      if (!cdp || (action === 'check' && await locator.isChecked())) return act(locator, action, value)
      await locator.hover()
      const { x, y, width, height } = await locator.boundingBox()
      await delay(200)
      if (!paused) presses.push({ at: now(), x: Math.round(x + width / 2), y: Math.round(y + height / 2) })
      // Ignore in-flight events and stop before the preview opens. Capture
      // the remaining steps explicitly, after checking the scroll position.
      const step = await locator.getAttribute('data-repro-step')
      if (await locator.getAttribute('data-action') === 'flow-issue-preview') {
        manual = true
        paused = true
        await cdp.send('Page.stopScreencast')
      }
      await act(locator, action, value)
      if (manual && step) {
        const block = page.locator('details[data-flow="reproduction"]')
        await block.evaluate(el => el.scrollIntoView({ block: 'start' }))
        const pre = block.locator('pre')
        if (step === '1') {
          await pre.evaluate(el => { el.scrollTop = 0 })
          assert.equal(await page.evaluate(safePreview), false, 'Unscrolled JSON should prevent capture')
        }
        await pre.evaluate(el => { el.scrollTop = el.scrollHeight })
        await delay(180)
        paused = false
      }
      await delay(200)
      if (!paused) await still()
    },
    async finish() {
      await cdp.detach()
      if (error) throw error
      assert.ok(frames.length > 18 && manual && !paused)
      const dir = path.join(evidence, 'frames')
      await fs.mkdir(dir)
      for (const [id, bytes] of images) await fs.writeFile(path.join(dir, id + '.png'), bytes, { flag: 'wx' })
      const mirrors = createHash('sha256').update(await fs.readFile(path.join(evidence, 'mirrors.png'))).digest('hex')
      const manifest = { source, build, mirrors, frames, marks, presses }
      await fs.writeFile(path.join(evidence, 'take.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
    },
  }
}
