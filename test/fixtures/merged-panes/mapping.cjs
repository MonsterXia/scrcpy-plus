// SPDX-License-Identifier: MIT
// Real merged views, key events, preload and mapping ownership. Only the
// foreground metadata and the last device dispatch are simulated.
const assert = require('node:assert/strict')
const { ipcMain } = require('electron')
const load = require('../../helpers/load-automation.cjs')
const tools = 'button[aria-controls$="-tools"]'
const edit = '[data-mapping-edit]'
const active = '[data-mapping-status][data-active="true"]'
const app = { name: 'org.example.demo', id: 'demo-process' }

module.exports = async function verifyMapping({ a, b, h, i, api, report, mouse, center, until, capturePane, labels }) {
  const initial = report.inputs.length
  const step = { name: 'map-keys', events: [], captures: [] }
  report.steps.push(step)
  const find = sender => [a, b, h, i].find(tile => tile.doc === sender)
  const { handleMappedKeys } = load('src/main/window/mappedKeys.ts', {
    'share/main/lib/window': { mirrorOwner: sender => find(sender)?.window },
    './mergedMirrors': api,
  })
  const channels = ['nativeMirrorMappedKeys', 'screencastMappedKeys']
  for (const channel of channels) ipcMain.handle(channel, (event, request) => {
    const tile = find(event.sender)
    assert.ok(tile && tile.frame === event.senderFrame)
    assert.equal(channel, channels[Number(tile === h)])
    return handleMappedKeys(event, request, display => {
      assert.deepEqual([display.width, display.height, display.rotation], [180, 320, 0])
      assert.equal(display.geometryEpoch, tile === h ? tile.generation : tile.sequence)
      let pressed = false
      return {
        current: () => true,
        foreground: async () => app,
        async down({ x, y }, signal, check) {
          signal.throwIfAborted()
          check()
          assert.ok(!pressed)
          pressed = true
          step.events.push([tile.deviceKey, 'down', x, y])
        },
        async release(cancel) {
          if (pressed) step.events.push([tile.deviceKey, cancel ? 'cancel' : 'up'])
          pressed = false
        },
      }
    })
  })
  const visible = async (tile, selector) => {
    await until(() => tile.read(`!!document.querySelector('${selector}')`), selector)
    await tile.read(`document.querySelector('${selector}').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  }
  const click = async (tile, selector, offset = 0) => {
    await visible(tile, selector)
    const { x, y } = await center(tile, selector)
    mouse(tile, 'mouseDown', x + offset, y)
    mouse(tile, 'mouseUp', x + offset, y)
  }
  const capture = async (tile, label) => {
    await tile.doc.capturePage()
    await tile.read('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
    step.captures.push(await capturePane(tile, label))
  }
  const key = (tile, type, keyCode) => tile.doc.sendInputEvent({ type, keyCode })
  try {
    for (const tile of [a, h, i]) {
      await tile.window.focusMirrorTile()
      await click(tile, tools)
      await until(() => tile.read(`getComputedStyle(document.querySelector('${edit}').closest('[data-visible]')).opacity === '1'`), 'mapping tools')
      await click(tile, edit)
      await visible(tile, '[data-mapping-stage]')
      assert.ok(await tile.read(`document.body.innerText.includes('${app.name}')`))
      if (tile === a) {
        // sendInputEvent queues the click. Don't change the selection or scroll its
        // target away until the editor has committed the preceding pointer action.
        const addKey = async () => {
          await click(a, '[data-mapping-add]')
          await until(() => a.read(`document.querySelector('[data-mapping-code]')?.value === 'KeyB'`), 'second mapping selected')
        }
        await click(a, '[data-mapping-stage]', 33)
        await until(() => a.read(`document.querySelector('[data-mapping-axis="x"]')?.valueAsNumber > 52`), 'first target moved')
        await addKey()
        await a.read(`(() => {
          const select = document.querySelector('[data-mapping-code]')
          select.value = 'KeyA'
          select.dispatchEvent(new Event('change', { bubbles: true }))
        })()`)
        await until(() => a.read(`!!document.querySelector('[data-mapping-enable]:disabled') &&
          document.body.innerText.includes(${JSON.stringify(labels.mirrorMappingConflict)})`), 'mapping conflict')
        await visible(a, '[data-shared-dialog] [role="alert"]')
        await capture(a, 'mapping-conflict')
        await click(a, '[data-mapping-remove]')
        await until(() => a.read(`!!document.querySelector('[data-mapping-remove]:disabled') &&
          !!document.querySelector('[data-mapping-enable]:enabled')`), 'single valid mapping restored')
        await addKey()
      }
      if (tile === i) assert.ok(await i.read(`document.body.innerText.includes(${JSON.stringify(labels.mirrorMappingIos)})`))
      await visible(tile, '[data-mapping-stage]')
      await capture(tile, 'mapping-' + tile.platform)
      await click(tile, '[data-mapping-enable]:enabled')
      await until(() => tile.read(`!!document.querySelector('${active}') && document.activeElement.tagName === 'TEXTAREA'`), 'mapping active')
      const first = step.events.length
      key(tile, 'keyDown', 'A')
      await until(() => step.events.length === first + 1, 'mapped press')
      const [source, action, x, y] = step.events[first]
      assert.equal(source, tile.deviceKey)
      assert.equal(action, 'down')
      assert.ok((tile === a ? x > .52 : Math.abs(x - .5) < .01) && Math.abs(y - .5) < .01)
      // Ordinary keys during a hold cannot reach the transport failure path.
      for (const code of ['Enter', 'Z']) {
        key(tile, 'keyDown', code)
        key(tile, 'keyUp', code)
      }
      await until(() => tile.read(`document.querySelector('${active}')?.textContent.includes(${JSON.stringify(labels.mirrorMappingBusy)})`), 'busy input')
      if (tile === a) {
        key(a, 'keyDown', 'B')
        key(a, 'keyUp', 'B')
        await until(() => a.read(`document.querySelector('${active}')?.textContent.includes(${JSON.stringify(labels.mirrorMappingBusy)})`), 'one contact')
        await capture(a, 'mapping-active')
      }
      key(tile, 'keyUp', 'A')
      await until(() => step.events.length === first + 2, 'mapped lift')
      assert.deepEqual(step.events[first + 1], [tile.deviceKey, 'up'])
      if (tile === a) {
        key(a, 'keyDown', 'B')
        await until(() => step.events.length === first + 3, 'second press')
        await b.window.focusMirrorTile()
        await until(() => step.events.length === first + 4, 'release on focus switch')
        assert.deepEqual(step.events[first + 3], [a.deviceKey, 'cancel'])
        await b.read("document.querySelector('textarea[data-mapping-input]').focus()")
        b.doc.sendInputEvent({ type: 'keyDown', keyCode: 'B', modifiers: ['isautorepeat'] })
        key(b, 'keyUp', 'B')
        await a.window.focusMirrorTile()
        await a.read("document.querySelector('textarea[data-mapping-input]').focus()")
        a.doc.sendInputEvent({ type: 'keyDown', keyCode: 'B', modifiers: ['isautorepeat'] })
        key(a, 'keyUp', 'B')
      } else {
        await click(tile, active)
      }
      await until(() => tile.read(`!!document.querySelector('[data-mapping-status][data-active="false"]')`), 'mapping stopped')
      await click(tile, '[data-mapping-status]')
      await until(() => tile.read("!document.querySelector('[data-mapping-status]')"), 'mapping dismissed')
    }
    assert.equal(report.inputs.length, initial)
    assert.equal(step.events.length, 8)
  } finally {
    for (const channel of channels) ipcMain.removeHandler(channel)
  }
}
