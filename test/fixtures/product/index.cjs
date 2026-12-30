// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const trail = require('./trail.cjs')

// A captured host without its WebContentsViews can be a valid, empty PNG.
// Require the two green status buttons and the amber one in the right panes.
function checkPanes(bytes) {
  const { data, width, height } = require('pngjs').PNG.sync.read(bytes)
  assert.ok(width >= 900 && height >= 600)
  const colors = [0, 0, 0]
  for (let y = Math.floor(height * .7); y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x)
      const pane = Math.floor(3 * x / width)
      const expected = pane === 2 ? [255, 223, 173] : [18, 101, 89]
      if (expected.every((v, c) => Math.abs(data[i + c] - v) < 15)) colors[pane]++
    }
  }
  assert.ok(colors.every(n => n > width * height / 300), 'Missing status in a mirror pane')
}

const has = feature => ['product-en', 'product-zh', 'product-film'].includes(feature)
const chinese = feature => feature !== 'product-en'
const appearance = feature => chinese(feature)
  ? { language: 'zh-CN', theme: 'light' } : { language: 'en-US', theme: 'dark' }

function targets(feature) {
  return ['android', 'harmony', 'ios'].map((platform, index) => {
    const connectionId = platform === 'ios' ? 'abcdabcdabcdabcd' : 'fixture-' + (index + 1)
    const key = platform === 'harmony' ? connectionId : platform + ':' + connectionId
    const name = (chinese(feature) ? '样机 ' : 'Demo ') + 'ABC'[index]
    return { key, name, model: name, platform, connectionId,
      transport: 'usb', state: 'ready', ...(index ? { connectionGeneration: 1 } : { androidAttachment: 1 }) }
  })
}

async function prepare(feature, profile, scratch) {
  await fs.mkdir(path.join(profile, 'data'))
  await fs.writeFile(path.join(profile, 'data', 'settings.json'), JSON.stringify(appearance(feature)))
  await require('esbuild').build({
    entryPoints: [path.join(__dirname, 'runner.ts')], outfile: path.join(scratch, 'runner.cjs'),
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'],
  })
}

function simulate(feature, devices, audit, scratch) {
  const settings = appearance(feature)
  const samples = new Map()
  globalThis.productFrames = frames => {
    assert.equal(samples.size, 0)
    assert.equal(frames.length, devices.length)
    frames.forEach(({ name, state, png }, i) => samples.set(devices[i].key, { name, state, png: Buffer.from(png, 'base64') }))
  }
  const panes = require('./panes.cjs')(devices, samples, settings)
  const sessions = new Map()
  let layout = 'independent'
  return {
    panes,
    deviceRequest: require(path.join(scratch, 'runner.cjs')).simulate(devices, samples, audit, scratch, settings.language),
    handlers: {
      getMirrorSessions: () => [...sessions.values()],
      getMirrorLayout: () => layout,
      showScreencast(_event, key) {
        const target = devices.find(d => d.key === key)
        assert.ok(target && samples.has(key) && !sessions.has(key))
        sessions.set(key, { ...target, deviceKey: key, id: key, state: 'running' })
        audit.commands.push(['start', key])
      },
      async applyMirrorLayout(_event, request) {
        assert.equal(request.layout, 'merged')
        assert.equal(sessions.size, 3)
        try { await panes.open() }
        catch (error) { audit.paneError = error.message; throw error }
        layout = request.layout
        audit.commands.push(['layout', layout])
      },
    },
  }
}

async function drive(context) {
  const { app, page, feature, audit, capture, waitFor, report, scratch, evidence } = context
  const film = feature === 'product-film' ? require('./record.cjs')(context) : undefined
  const act = film?.action ?? context.act
  const zh = chinese(feature)
  const name = zh ? '云杉湖步道' : 'Spruce Lake'
  const saved = zh ? '已离线保存' : 'Saved offline'
  const pending = zh ? '等待网络' : 'Waiting for network'
  const devices = targets(feature)
  function checkText(text) {
    for (const device of devices) assert.ok(!text.includes(device.connectionId))
    assert.ok(!text.includes(scratch) && !text.includes(evidence))
    assert.doesNotMatch(text, /@|[A-Z]:[\\/]|\/(Users|home)\//i)
  }
  const frames = []
  for (const { platform } of devices) {
    const ready = platform !== 'ios'
    const state = ready ? saved : pending
    frames.push({ name, state, png: await page.evaluate(trail, { name, state, ready, zh }) })
  }
  await app.evaluate((_, frames) => globalThis.productFrames(frames), frames)
  const main = await app.browserWindow(page)
  await main.evaluate(win => { win.setContentSize(1280, 860); win.center() })
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const field = name => flow.locator('[data-flow="' + name + '"]')
  const dialog = page.getByRole('dialog')
  const pause = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))
  const photo = async name => {
    await page.mouse.move(2, 2)
    await pause()
    checkText(await page.locator('body').innerText())
    await capture(name)
  }
  await page.locator('[data-workspace][data-theme="' + appearance(feature).theme + '"]').waitFor()
  for (const { key } of devices) await act(panel.locator('[data-device-row="' + key + '"] input'), 'check')
  await act(panel.locator('[data-action="start-selected"]'))
  await panel.locator('[data-session-row]').nth(2).waitFor()
  await act(panel.locator('[data-layout="merged"]'))
  await waitFor(async () => {
    const { paneError } = await audit()
    if (paneError) throw Error(paneError)
    return panel.locator('[data-layout="merged"][aria-pressed="true"]:enabled').isVisible()
  }, 'three live panes')
  const { png, snapshot } = await app.evaluate(() => globalThis.productCapture())
  const bytes = Buffer.from(png, 'base64')
  checkPanes(bytes)
  checkText(snapshot)
  await fs.writeFile(path.join(evidence, 'mirrors.png'), bytes)
  await fs.writeFile(path.join(evidence, 'mirrors.aria.txt'), snapshot)
  report.steps.push({ capture: 'mirrors', audit: await audit() })
  await main.evaluate(win => { win.show(); win.focus() })
  await act(panel.locator('[data-action="automation"]'))
  for (const { key } of devices) await act(flow.locator('[data-flow-device="' + key + '"]'), 'check')
  await film?.start()
  await act(field('parallelism'), 'selectOption', '3')
  const steps = [{ action: 'assert_text', text: name }, { action: 'pause', ms: 2500 }, { action: 'assert_text', text: saved }]
  await act(button('json'))
  const script = '{\n  "version": 1,\n  "steps": [\n    ' + steps.map(s => JSON.stringify(s)).join(',\n    ') + '\n  ]\n}'
  await act(field('json'), 'fill', script)
  await film?.mark('script')
  await act(button('apply'))
  await film?.mark('setup')
  await act(field('checkpoint'), 'selectOption', '2')
  await film?.mark('checkpoint')
  await act(button('run'))
  const count = async action => (await audit()).commands.filter(([key]) => key === action).length
  await flow.locator('progress[value="1"][max="3"]').nth(2).waitFor()
  await photo('running')
  await film?.mark('running')
  assert.equal(await count('sessions.release'), 0)
  const results = field('report')
  const failed = results.locator('[data-result="fail"]')
  await failed.waitFor()
  assert.equal(await results.locator('[data-result="pass"]').count(), 2)
  assert.ok((await failed.innerText()).includes(devices[2].name))
  assert.equal(await count('sessions.release'), 3)
  assert.equal(await count('checkpoint'), 3)
  await results.evaluate(el => el.scrollIntoView({ block: 'start' }))
  await photo('failure')
  await film?.mark('failure')
  await act(button('compare'))
  const images = dialog.locator('[data-result="captured"] img')
  await images.nth(2).waitFor()
  const sizes = await images.evaluateAll(list => Promise.all(list.map(async img => {
    await img.decode()
    return [img.naturalWidth, img.naturalHeight]
  })))
  assert.deepEqual(sizes, [[1080, 2400], [1080, 2400], [1080, 2400]])
  assert.deepEqual(await dialog.locator('[data-comparison]').evaluateAll(rows => rows.map(r => r.dataset.comparison)), devices.map(d => d.key))
  await photo('comparison')
  await film?.mark('comparison')
  await page.keyboard.press('Escape')
  await field('checkpoint-result').waitFor({ state: 'detached' })
  await film?.mark('problem')
  await act(failed.locator('[data-action="flow-issue"]'))
  await act(dialog.locator('[data-flow="issue"] textarea'), 'fill',
    zh ? 'iOS 一直显示“等待网络”，没有显示离线保存状态。' : 'On iOS, the trail still says “Waiting for network” instead of “Saved offline”.')
  await film?.mark('details')
  await act(dialog.locator('[data-action="flow-issue-preview"]'))
  const reproduction = dialog.locator('details[data-flow="reproduction"]')
  await act(reproduction.locator('summary'))
  for (const index of [1, 2, 3]) {
    await act(reproduction.locator('[data-repro-step="' + index + '"]'), 'check')
    if (index === 1) await film?.mark('choose')
  }
  const expected = JSON.parse(await reproduction.locator('[data-flow="repro-preview"]').innerText())
  assert.deepEqual(expected.steps, steps)
  assert.equal(expected.reproduction.platform, 'ios')
  checkText(JSON.stringify(expected))
  await film?.mark('save')
  await act(reproduction.locator('[data-action="flow-export-repro"]'))
  await reproduction.getByRole('status').waitFor()
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(scratch, 'sample.json'), 'utf8')), expected)
  await reproduction.evaluate(el => el.scrollIntoView({ block: 'start' }))
  await reproduction.locator('pre').evaluate(el => { el.scrollTop = el.scrollHeight })
  await photo('reproduction')
  await film?.mark('exported')
  await film?.finish()
  await app.evaluate(() => globalThis.productClose())
}

module.exports = { has, targets, prepare, simulate, drive }
